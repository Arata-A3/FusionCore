// FUSION CORE の自動テスト。
// 使い方: node tests/run.mjs              （すべて）
//         node tests/run.mjs セーブ 実績   （名前に含まれる語で絞り込み）
// 必要なもの: Node 22 以上（WebSocket が標準で使える）と Google Chrome。
// Chrome の場所が違うときは、環境変数 CHROME_PATH で指定する。
//
// 仕組み: リポジトリを小さな HTTP サーバーで配信し、ヘッドレス Chrome を DevTools プロトコルで操作する。
// テストはページの中で動く JS で、失敗すると例外を投げる（ok / eq）。アプリの関数や state はそのまま呼べる。
import http from 'node:http';
import { spawn } from 'node:child_process';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const filters = process.argv.slice(2);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ---------- 配信 ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const server = http.createServer(async (req, res) => {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = normalize(join(ROOT, path));
    if (!file.startsWith(normalize(ROOT))) { res.writeHead(403).end(); return; }
    try {
        const body = await readFile(file);
        res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
        res.end(body);
    } catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const URL0 = ORIGIN + '/index.html';

// ---------- Chrome ----------
const CHROME = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(p => p && existsSync(p));
if (!CHROME) { console.error('Chrome が見つかりません。環境変数 CHROME_PATH で場所を指定してください。'); process.exit(2); }
const profile = await mkdtemp(join(tmpdir(), 'fc-test-'));
const DPORT = 9400 + Math.floor(Math.random() * 500);
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DPORT}`, `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
let targets;
for (let i = 0; i < 100; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${DPORT}/json/list`)).json(); if (targets.some(t => t.type === 'page')) break; } catch { }
    await sleep(100);
}
const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let msgId = 0;
const waits = new Map(), listeners = [];
ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && waits.has(m.id)) { waits.get(m.id)(m); waits.delete(m.id); }
    else if (m.method) listeners.forEach(fn => fn(m));
});
const send = (method, params = {}) => new Promise(r => { const i = ++msgId; waits.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const pageErrors = [];
listeners.push((m) => {
    if (m.method === 'Runtime.exceptionThrown') pageErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') pageErrors.push(m.params.args.map(a => a.value ?? a.description).join(' '));
});
const waitEvent = (name, ms = 8000) => new Promise((resolve) => {
    const t = setTimeout(() => { listeners.splice(listeners.indexOf(fn), 1); resolve(null); }, ms);
    const fn = (m) => { if (m.method === name) { clearTimeout(t); listeners.splice(listeners.indexOf(fn), 1); resolve(m); } };
    listeners.push(fn);
});
await send('Runtime.enable');
await send('Page.enable');

// ページの中で使う道具
const PRELUDE = `
const ok = (c, m) => { if (!c) throw new Error(m); };
const eq = (a, b, m) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(m + ': ' + x + ' !== ' + y); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const rect = (e) => e.getBoundingClientRect();
const MAIN = SaveStore.MAIN_KEY;
const idbRead = (key) => new Promise((res) => { const r = indexedDB.open('fusioncore', 1); r.onupgradeneeded = () => r.result.createObjectStore('saves'); r.onsuccess = () => { const q = r.result.transaction('saves').objectStore('saves').get(key); q.onsuccess = () => { res(q.result ?? null); r.result.close(); }; q.onerror = () => res(null); }; r.onerror = () => res(null); });
const noOverflow = (tag) => { const W = document.documentElement.clientWidth; ok(document.documentElement.scrollWidth <= W, tag + ': 横にはみ出している (' + document.documentElement.scrollWidth + ' > ' + W + ')'); };
`;
async function run(body) {
    const r = await send('Runtime.evaluate', { expression: `(async () => { ${PRELUDE}\n${body}\n})()`, awaitPromise: true, returnByValue: true });
    if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description?.split('\n')[0] || r.result.exceptionDetails.text);
    return r.result.result.value;
}
async function open({ width = 390, height = 844, hash = '', fresh = true, before = '' } = {}) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 769 });
    // 消すときは、前のページの自動保存を止めてから移る（副への書き込みが消したあとに届かないように）
    if (fresh) await send('Runtime.evaluate', { expression: 'try { resetting = true; } catch (e) {}' });
    // 先に空のページへ移る（閉じる直前の自動保存が済んでから消すため）
    const blank = waitEvent('Page.loadEventFired');
    await send('Page.navigate', { url: 'about:blank' });
    await blank;
    if (fresh === true) await send('Storage.clearDataForOrigin', { origin: ORIGIN, storageTypes: 'local_storage,indexeddb,service_workers,cache_storage' });
    else if (fresh) await send('Storage.clearDataForOrigin', { origin: ORIGIN, storageTypes: fresh });
    // before: ページのスクリプトより先に動かす JS（作ったセーブを入れるなど）
    let sid = null;
    if (before) sid = (await send('Page.addScriptToEvaluateOnNewDocument', { source: before })).result.identifier;
    const loaded = waitEvent('Page.loadEventFired');
    await send('Page.navigate', { url: URL0 + (hash ? '#' + hash : '') });
    await loaded;
    if (sid) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: sid });
    await run(`for (let i = 0; i < 100 && !window.gameReady; i++) await sleep(30); ok(window.gameReady, '起動が終わらない');`);
    await sleep(150);
}
// 本物のマウスで要素の中央を押す
async function clickEl(selector) {
    const p = await run(`const r = rect(document.querySelector(${JSON.stringify(selector)})); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };`);
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
}
const setLS = (key, value) => `try { localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(value)}); } catch (e) {}`;
const MAIN_KEY = 'FUSION_CORE_SAVE_DATA_v5.1';

// ---------- テスト ----------
const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('起動: エラーなく開き、版がそろっている', async () => {
    await open();
    await run(`
        eq($('app-version').textContent, 'v' + APP_VERSION, '画面の版');
        const vs = [...document.querySelectorAll('script[src*="?v="], link[href*="?v="]')].map(e => (e.src || e.href).split('?v=')[1]);
        ok(vs.length >= 5, '?v= の数'); vs.forEach(v => eq(v, APP_VERSION, '?v='));
        const vj = await (await fetch('version.json', { cache: 'no-store' })).json();
        eq(vj.version, APP_VERSION, 'version.json');
    `);
});

test('絵文字: 画面とコードに絵文字がない', async () => {
    await open();
    await run(`
        for (const id of ['shop-dialog', 'achievements-dialog', 'stats-dialog', 'data-dialog', 'settings-dialog']) { openDialog(id); closeDialogs(); }
        const texts = [document.body.innerText, ...await Promise.all(['index.html', 'script.js', 'icons.js', 'version.json'].map(async f => (await fetch(f)).text()))];
        const found = [...new Set(texts.join('').match(/\\p{Extended_Pictographic}/gu) || [])];
        eq(found.join(''), '', '絵文字');
    `);
});

test('OGP: 説明が meta・manifest・OGP でそろい、画像がある', async () => {
    await open();
    await run(`
        const d = document.querySelector('meta[name="description"]').content;
        eq(document.querySelector('meta[property="og:description"]').content, d, 'og:description');
        eq((await (await fetch('manifest.webmanifest')).json()).description, d, 'manifest');
        ok((await fetch('og-image.png')).ok, 'og-image.png');
    `);
});

test('クリック: エネルギーが増え、数字が浮かぶ', async () => {
    await open();
    await clickEl('#core-hub');
    await run(`
        ok(state.points.gte(1), 'エネルギーが増える'); eq(state.totalClicks, 1, 'クリック数');
        ok(document.querySelectorAll('.float-num').length >= 1, '浮かぶ数字');
    `);
});

test('製造と合成: 合成で光り、実績が付く', async () => {
    await open();
    await run(`
        state.points = D(1000); render();
        $('buy-card-btn').click(); $('buy-card-btn').click();
        eq(state.cards.length, 2, '2 個製造'); eq(state.stats.cardsBought, 2, '製造数');
        rollCrit = () => false; // 大成功は起こさない
        state.cards.forEach(c => { c.traits = {}; }); // 強運で等級が変わらないように
        handleSelectCard(state.cards[0].id); handleSelectCard(state.cards[1].id);
        $('fuse-btn').click();
        eq(state.cards.length, 1, '合成で 1 個'); eq(state.cards[0].level, 2, '等級');
        ok(document.querySelector('.game-card.just-fused'), '合成したコアが光る');
        ok(state.achievements.buy1 && state.achievements.fuse1, '実績');
        ok(achievementMult() > 1, '実績で出力が上がる');
    `);
});

test('合成の予測と大成功: 予測どおりにでき、大成功は等級と基礎生産が上がる', async () => {
    await open();
    await run(`
        state.cards = [makeNormalCard(), makeNormalCard(), makeNormalCard(), makeNormalCard()]; render();
        const [a, b] = state.cards;
        handleSelectCard(a.id); handleSelectCard(b.id);
        ok($('trait-details').textContent.includes('合成の予測'), '予測が出る');
        const normal = fusionResult(a, b), crit = fusionResult(a, b, true);
        eq(crit.level, normal.level + CRIT_LEVEL_BONUS, '大成功の等級');
        ok(crit.baseProduction.eq(normal.baseProduction.mul(CRIT_BASE_MULT)), '大成功の基礎生産');
        const f = fuseTwoCards(a, b, true);
        eq(f.level, crit.level, 'できたコアの等級'); eq(state.stats.critFusions, 1, '大成功の回数');
        fuseTwoCards(state.cards[0], state.cards[1], false);
        eq(state.stats.critFusions, 1, '普通の合成では増えない');
        state.stats.critFusions = 10; checkAchievements(); ok(state.achievements.crit10, '大成功の実績');
        playFusionEffect(f.id, true); ok(document.querySelector('.crit-text'), '大成功の文字');
    `);
});

test('まとめて合成: 同じ等級どうしだけを合成し、選択中のコアは使わない', async () => {
    await open();
    await run(`
        const mk = (lv) => ({ ...makeNormalCard(), level: lv });
        state.cards = [mk(1), mk(1), mk(1), mk(2), mk(2), mk(3)];
        const keep = state.cards[0]; state.selectedCardIds = [keep.id]; render();
        ok(!$('bulk-fuse-btn').disabled, 'ボタンが押せる');
        const before = state.stats.fusionsPerformed;
        $('bulk-fuse-btn').click();
        eq(state.stats.fusionsPerformed - before, 2, '2 回合成');
        eq(state.cards.length, 4, '残りの数');
        ok(state.cards.some(c => c.id === keep.id), '選択中のコアは残る');
        ok($('trait-details').textContent.includes('まとめて合成'), '結果が出る');
        state.cards = [mk(1), mk(2)]; state.selectedCardIds = []; render();
        ok($('bulk-fuse-btn').disabled, '組がなければ押せない');
    `);
});

test('永久強化: エッセンスを使っても出力の強化は減らない', async () => {
    await open();
    await run(`
        state.prestigePoints = D(100); state.essenceEarned = D(100); state.stats.prestigeCount = 1; state.cardBuyCost = D(1000); render();
        ok(!$('shop-btn').classList.contains('hidden'), 'お店のボタンが出る');
        const m0 = essenceMult().toNumber(), c0 = getClickValue().toNumber(), cost0 = cardCost().toNumber();
        openDialog('shop-dialog'); ok($('shop-dialog').open, 'お店が開く');
        document.querySelector('[data-up="discount"]').click();
        eq(state.upgrades.discount, 1, 'Lv が上がる'); eq(state.prestigePoints.toNumber(), 99, 'エッセンスが減る');
        eq(essenceMult().toNumber(), m0, '出力の強化は同じ'); eq(getClickValue().toNumber(), c0, 'クリックも同じ');
        ok(cardCost().toNumber() < cost0, '製造が安くなる');
        document.querySelector('[data-up="click"]').click(); eq(getClickValue().toNumber(), c0 * 2, 'クリック強化');
        state.upgrades.start = 3; resetRun(); eq(state.cards.length, 3, '初期コア');
        state.upgrades.auto = 2; ok(autoFusionInterval() < AUTO_FUSION_INTERVAL, '自動合成が速くなる');
        state.prestigePoints = D(0); render();
        ok(document.querySelector('[data-up="luck"]').disabled, '足りないと買えない');
        closeDialogs();
    `);
});

test('昇華と超越: 獲得の合計で超越が決まり、永久強化は残る', async () => {
    await open();
    await run(`
        window.confirm = () => true;
        state.runEarned = D(1e10); handlePrestige();
        eq(state.prestigePoints.toNumber(), 1000, 'エッセンス'); eq(state.essenceEarned.toNumber(), 1000, '獲得の合計');
        state.prestigePoints = D(0); render();
        eq(transcendReward().toNumber(), 1, '使っても超越の欠片は減らない');
        ok(!$('void-section').classList.contains('locked'), '門が開いたまま');
        state.upgrades.discount = 2; handleTranscendence();
        eq(state.essenceEarned.toNumber(), 0, '超越で獲得の合計が戻る'); eq(state.upgrades.discount, 2, '永久強化は残る');
        ok(state.achievements.transcend1, '超越の実績');
    `);
});

test('統計: 画面が出て、プレイ時間が進む', async () => {
    await open();
    await run(`
        const t0 = state.stats.playTime; await sleep(600); tick();
        ok(state.stats.playTime > t0 + 0.3, 'プレイ時間');
        openDialog('stats-dialog');
        ok($('stats-list').children.length >= 10, '統計の行'); closeDialogs();
        openDialog('achievements-dialog'); eq($('ach-list').children.length, ACHIEVEMENTS.length, '実績の一覧'); closeDialogs();
    `);
});

test('セーブ: 開き直しても続きから', async () => {
    await open();
    await run(`state.points = D('1e400'); state.upgrades.luck = 2; state.achievements.fuse1 = 1; saveGame(); await sleep(200);`);
    await open({ fresh: false });
    await run(`
        ok(state.points.gte('1e400'), '大きな数'); eq(state.upgrades.luck, 2, '永久強化'); ok(state.achievements.fuse1, '実績');
        ok(await idbRead(MAIN), '副にも書かれている');
    `);
});

test('セーブ: 主が消えたら副から戻る', async () => {
    await open();
    await run(`state.points = D(12345); saveGame(); await sleep(300);`);
    await open({ fresh: 'local_storage' });
    await run(`
        eq(state.points.floor().toNumber() >= 12345, true, '副から戻る');
        ok(localStorage.getItem(MAIN), '主に書き戻す');
    `);
});

test('セーブ: 主が壊れていたら副から戻り、壊れた分も残る', async () => {
    await open();
    await run(`state.points = D(777); saveGame(); await sleep(300);`);
    await open({ fresh: false, before: setLS(MAIN_KEY, '{broken') });
    await run(`
        ok(state.points.gte(777), '副から戻る');
        eq(localStorage.getItem(SaveStore.CORRUPT_KEY), '{broken', '壊れた分が残る');
    `);
});

test('セーブ: 版が上がったら上がる前の記録を残す・古いキーから移す', async () => {
    await open({ before: setLS('FUSION_CORE_SAVE_DATA_v5', JSON.stringify({ points: '5000', prestigePoints: '7', cards: [{ elements: ['fire'], level: 3, baseProduction: 40, traits: { SPEED: 1 } }] })) });
    await run(`
        eq(state.points.toNumber() >= 5000, true, '古いキーから読む');
        eq(state.essenceEarned.toNumber(), 7, '獲得の合計を所持分から始める');
        eq(state.stats.maxLevel, 3, '最高の等級');
        ok(localStorage.getItem(SaveStore.PREUPDATE_KEY), '更新前の記録');
        eq(JSON.parse(localStorage.getItem(MAIN)).appVersion, APP_VERSION, '新しいキーに今の版で書く');
    `);
});

test('書き出しと読み込み: コードで戻せる・読めないものは断る', async () => {
    await open();
    await run(`
        window.confirm = () => true;
        state.points = D(4242); state.cards.push(makeNormalCard()); state.stats.fusionsPerformed = 9;
        const code = exportCode(); ok(code.startsWith('FCORE1:'), '接頭辞');
        state.points = D(1); state.cards = []; state.stats.fusionsPerformed = 0;
        ok(importSave(code), '読み込める');
        ok(state.points.gte(4242), 'エネルギー'); eq(state.cards.length, 1, 'コア'); eq(state.stats.fusionsPerformed, 9, '統計');
        ok(!importSave('FCORE1:@@@'), '壊れたコードは断る'); ok(state.points.gte(4242), '断ったら元のまま');
        ok(!importSave(btoa('{"foo":1}')), 'ゲームのデータでないものは断る');
    `);
});

test('初期化: 主・副・予備をすべて消す', async () => {
    await open();
    await run(`state.points = D(999); saveGame(); await sleep(300); ok(localStorage.getItem(SaveStore.BACKUP_KEYS[0]), '予備がある');`);
    const loaded = waitEvent('Page.loadEventFired');
    await run(`window.confirm = () => true; localStorage.setItem('OTHER_GAME', 'x'); hardReset();`);
    await loaded;
    await run(`
        for (let i = 0; i < 100 && !window.gameReady; i++) await sleep(30);
        ok(state.points.lt(999), '最初から');
        ok(!localStorage.getItem(SaveStore.BACKUP_KEYS[0]), '予備も消える');
        eq(await idbRead(SaveStore.BACKUP_KEYS[0]), null, '副の予備も消える');
        eq(localStorage.getItem('OTHER_GAME'), 'x', 'ほかのゲームのデータは残る');
    `);
});

test('設定: 本物のマウスで明るさと数の表記を選べ、開き直しても残る', async () => {
    await open();
    await clickEl('#settings-btn');
    await run(`ok($('settings-dialog').open, '設定が開く'); eq(document.querySelector('[data-notation="sci"]').getAttribute('aria-pressed'), 'true', '最初は指数');`);
    await clickEl('[data-notation="suffix"]');
    await clickEl('[data-theme-choice="light"]');
    await run(`
        eq(state.notation, 'suffix', '単位の表記になる');
        eq(document.querySelector('[data-notation="suffix"]').getAttribute('aria-pressed'), 'true', '単位が選ばれた形');
        eq(document.documentElement.dataset.theme, 'light', 'ライトになる');
        eq(document.querySelector('meta[name="theme-color"]').content, '#e9ebf5', 'theme-color');
        eq(getComputedStyle(document.body).backgroundColor, 'rgb(233, 235, 245)', '背景が明るい');
        state.points = D(1.5e15); render(); eq($('points-display').textContent, '1.50Qa', '単位で出る');
        saveGame();
    `);
    await open({ fresh: false });
    await run(`eq(document.documentElement.dataset.theme, 'light', '開き直してもライト'); eq(state.notation, 'suffix', '開き直しても単位');`);
    await clickEl('#settings-btn');
    await clickEl('[data-theme-choice="dark"]');
    await run(`eq(document.documentElement.dataset.theme, 'dark', 'ダークに戻る'); eq(getComputedStyle(document.body).backgroundColor, 'rgb(5, 5, 8)', '背景が暗い');`);
});

test('明るさの初め: 初めての人は端末に合わせ、前から遊んでいる人はダーク', async () => {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    try {
        await open();
        await run(`eq(document.documentElement.dataset.theme, 'light', '端末がライトならライト'); eq(themeChoice(), 'system', '端末に合わせる'); saveGame(); localStorage.removeItem('FUSION_CORE_THEME');`);
        // 明るさを選ぶ前の版から遊んでいる人
        await open({ fresh: false });
        await run(`eq(document.documentElement.dataset.theme, 'dark', '前からの人はダーク'); eq(localStorage.getItem('FUSION_CORE_THEME'), 'dark', 'ダークを覚える');`);
        await run(`setTheme('system');`);
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
        await sleep(100);
        await run(`eq(document.documentElement.dataset.theme, 'dark', '端末の切り替えについていく');`);
    } finally {
        await send('Emulation.setEmulatedMedia', { features: [] });
    }
});

for (const [w, h] of [[2560, 1305], [1366, 768], [390, 844]]) {
    test(`コアの札とコアの枠が欠けない: ${w}x${h}`, async () => {
        await open({ width: w, height: h });
        await run(`
            state.cards = [{ ...makeNormalCard(), level: 300, elements: ['fire', 'water', 'wind'], traits: { POWER: 13, LUCKY: 13, SHINY: 15, SPEED: 12 } }];
            invalidateProduction(); render();
            const card = rect(document.querySelector('.game-card'));
            ok(document.querySelectorAll('.game-card .card-trait').length === 4, '潜在能力が 4 行ある');
            ok(document.querySelector('.game-card').innerText.includes('輝光'), '潜在能力の名前が出る');
            document.querySelectorAll('.game-card .card-trait, .game-card .card-level, .game-card .card-production').forEach(b => {
                const r = rect(b); ok(r.left >= card.left && r.right <= card.right + 0.5 && r.bottom <= card.bottom, '札がコアからはみ出す ' + b.textContent);
            });
        `);
        // 本物のマウスでコアを指したときに、枠が欠けたり横にスクロールしたりしない
        const p = await run(`const r = rect($('core-hub')); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };`);
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
        await sleep(350);
        await run(`
            const lp = document.querySelector('.left-panel');
            ok(lp.scrollWidth <= lp.clientWidth, '左の欄が横にスクロールする ' + lp.scrollWidth + ' > ' + lp.clientWidth);
            const c = rect($('core-hub')), l = rect(lp);
            ok(c.left >= l.left - 0.5 && c.right <= l.right + 0.5 && c.top >= l.top - 0.5, 'コアの枠が左の欄で欠ける');
        `);
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
    });
}

for (const [w, h] of [[1366, 768], [390, 844], [360, 740], [667, 375]]) {
    test(`数字の枠が動かない: ${w}x${h}`, async () => {
        await open({ width: w, height: h });
        await run(`
            state.prestigePoints = D(1); state.essenceEarned = D(1); state.stats.prestigeCount = 1; state.stats.transcendCount = 1;
            for (let i = 0; i < 6; i++) state.cards.push(makeNormalCard());
            const sel = ['.stats-container', '#points-display', '#rate-display', '#buy-card-btn', '#buy-special-btn', '#card-inventory', '#fuse-btn'];
            const snap = () => sel.map(q => { const e = document.querySelector(q); if (!e) return q + ':none'; const r = rect(e.closest('.stat-glass') || e); return q + ':' + [r.left, r.top, r.width, r.height].map(Math.round).join(','); });
            let base = null;
            for (const n of ['sci', 'suffix']) {
                state.notation = n;
                for (const v of ['0', '7', '999', '1234', '123456', '9.99e14', '1.23e15', '4.56e45', '9.99e99', '1.23e308', '5e1234']) {
                    state.points = D(v); state.prestigePoints = D(v); state.transcendencePoints = D(v).add(1); invalidateProduction(); render();
                    const s = snap(); if (!base) base = s;
                    eq(s, base, n + ' ' + v + ' で枠が動く ' + $('rate-display').textContent + ' ' + $('essence-display').textContent + ' ' + $('void-display').textContent);
                }
            }
        `);
    });
}

for (const [w, h] of [[360, 740], [390, 844], [1366, 768]]) {
    test(`横はみ出しと文字の大きさ: 幅 ${w}px（本体と各画面）`, async () => {
        await open({ width: w, height: h });
        await run(`
            state.prestigePoints = D(1e6); state.essenceEarned = D(1e6); state.stats.prestigeCount = 1;
            state.points = D('1.23e45'); for (let i = 0; i < 12; i++) state.cards.push(makeNormalCard());
            invalidateProduction(); render();
            // 見えている文字で 12px 未満のものがないか
            const small = () => [...document.querySelectorAll('body *')].filter(e => {
                if (![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) return false;
                const r = rect(e); if (!r.width || !r.height) return false;
                return parseFloat(getComputedStyle(e).fontSize) < (window.MIN_FONT || 11.9);
            }).map(e => (e.id || e.className || e.tagName) + ':' + getComputedStyle(e).fontSize + ':' + e.textContent.trim().slice(0, 10));
            noOverflow('本体'); eq(small(), [], '小さすぎる文字');
            for (const id of ['shop-dialog', 'achievements-dialog', 'stats-dialog', 'data-dialog', 'settings-dialog']) {
                openDialog(id); noOverflow(id);
                const d = rect($(id)); ok(d.right <= innerWidth && d.left >= 0, id + ' が画面に収まる');
                eq(small(), [], id + ' の小さすぎる文字');
                closeDialogs();
            }
        `);
    });
}

for (const [w, h] of [[1920, 1080], [1366, 768], [1280, 720], [1024, 768], [390, 844], [360, 740]]) {
    test(`最初の画面がスクロールしない: ${w}x${h}`, async () => {
        await open({ width: w, height: h });
        const H = `document.documentElement.scrollHeight`;
        await run(`ok(${H} <= innerHeight, '最初の画面の高さ ' + ${H} + ' > ' + innerHeight);`);
        if (w > 900) await run(`
            // PC はコアや祭壇・門が出ても、ページはスクロールせず中だけスクロールする
            state.points = D(1e9); state.runEarned = D(1e9); state.essenceEarned = D(2000); state.prestigePoints = D(2000);
            for (let i = 0; i < 40; i++) state.cards.push(makeNormalCard());
            invalidateProduction(); render(); await sleep(100);
            ok(${H} <= innerHeight, 'コアが増えたときの高さ ' + ${H} + ' > ' + innerHeight);
            const g = $('card-inventory'); ok(g.scrollHeight > g.clientHeight, '目録の中がスクロールする');
            const f = rect($('fuse-btn')); ok(f.bottom <= innerHeight && f.height > 20, '合成のボタンが見えている');
            const c = rect($('core-hub')); ok(c.bottom <= innerHeight, 'コアが見えている');
            // 合成の予測を出しても、合成のボタンが隠れない
            handleSelectCard(state.cards[0].id); handleSelectCard(state.cards[1].id); await sleep(50);
            for (const id of ['fuse-btn', 'bulk-fuse-btn']) {
                const b = rect($(id)); const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
                ok(hit && hit.closest('#' + id), id + ' が予測を出しても見えている');
            }
        `);
    });
}

test('オフライン: 一度開けば通信なしで開ける', async () => {
    await open();
    await run(`
        await navigator.serviceWorker.ready;
        for (let i = 0; i < 50 && !navigator.serviceWorker.controller; i++) await sleep(100);
        await sleep(800);
    `);
    await send('Network.enable');
    await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    try {
        await open({ fresh: false });
        await run(`eq(document.title, 'FUSION CORE', 'オフラインで開ける'); ok(typeof SaveStore === 'object', 'JS が読み込まれる');`);
    } finally {
        await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    }
});

// ---------- 実行 ----------
let pass = 0, fail = 0;
const selected = tests.filter(t => !filters.length || filters.some(f => t.name.includes(f)));
for (const t of selected) {
    pageErrors.length = 0;
    const t0 = Date.now();
    try {
        const note = await t.fn();
        if (pageErrors.length) throw new Error('ページでエラー: ' + pageErrors.join(' / '));
        pass++;
        console.log(`  ok  ${t.name}${note ? `（${note}）` : ''}  ${Date.now() - t0}ms`);
    } catch (e) {
        fail++;
        console.log(`  NG  ${t.name}\n      ${e.message}`);
    }
}
console.log(`\n${pass} 件成功、${fail} 件失敗（${selected.length} 件中）`);
ws.close(); chrome.kill(); server.close();
await sleep(300);
await rm(profile, { recursive: true, force: true }).catch(() => { });
process.exit(fail ? 1 : 0);
