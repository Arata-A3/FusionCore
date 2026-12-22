// --- 版 ---
const APP_VERSION = '5.3';

// --- 定数・設定 ---

const ELEMENTS = {
    NORMAL: 'normal',
    FIRE: 'fire',
    WATER: 'water',
    EARTH: 'earth',
    WIND: 'wind',
    ALL: 'all'
};
const ELEMENT_POOL = [ELEMENTS.FIRE, ELEMENTS.WATER, ELEMENTS.EARTH, ELEMENTS.WIND];

const ELEMENT_INFO = {
    [ELEMENTS.NORMAL]: { name: '無', color: 'var(--el-normal)', icon: 'zap' },
    [ELEMENTS.FIRE]: { name: '火', color: 'var(--el-fire)', icon: 'flame', desc: '基礎生産量 +5' },
    [ELEMENTS.WATER]: { name: '水', color: 'var(--el-water)', icon: 'droplet', desc: '全体の出力 x1.2' },
    [ELEMENTS.EARTH]: { name: '地', color: 'var(--el-earth)', icon: 'mountain', desc: '等級ボーナス 1 等級あたり 20%→30%' },
    [ELEMENTS.WIND]: { name: '風', color: 'var(--el-wind)', icon: 'wind', desc: '潜在能力「加速」の倍率 x1.3' },
    [ELEMENTS.ALL]: { name: '極', color: 'var(--el-all)', icon: 'crown', desc: '火+50・水x2.0・地50%・風x2.0 の全属性上位' }
};

const POTENTIALS = {
    SPEED: { name: '加速', icon: 'gauge' },
    POWER: { name: '剛力', icon: 'shield-plus' },
    LUCKY: { name: '強運', icon: 'clover' },
    SHINY: { name: '輝光', icon: 'sparkles' }
};
const POTENTIAL_KEYS = Object.keys(POTENTIALS);

// 釣り合いの定数
const CARD_COST_START = 10;
const CARD_COST_GROWTH = 1.6;
const SPECIAL_COST_START = 1e4;
const SPECIAL_COST_GROWTH = 2.0;
const PRESTIGE_DIVISOR = 1e4;      // 昇華エッセンス = floor(sqrt(この周回の獲得エネルギー / これ))
const TRANSCEND_DIVISOR = 1000;    // 超越の欠片 = floor(sqrt(昇華エッセンス / これ))
const ALTAR_UNLOCK = 1000;         // この周回で獲得したエネルギーがこれを超えると祭壇が開く
const VOID_UNLOCK = 1000;          // 昇華エッセンスがこれ以上で門が開く
const AUTO_FUSION_INTERVAL = 3;    // 自動合成の間隔（秒）
const AUTO_FUSION_MIN_CARDS = 5;   // これ未満の枚数では自動合成しない
const CATCHUP_MAX_SEC = 3600;      // 裏に回っていた間の自動合成をまとめて進める上限（秒）
const ESSENCE_PROD_BONUS = 0.2;    // 獲得したエッセンス 1 あたりの出力の増え方（使っても減らない）
const ESSENCE_CLICK_BONUS = 10;    // 獲得したエッセンス 1 あたりのクリックの増え方
const ACHIEVEMENT_BONUS = 0.05;    // 実績 1 つあたりの出力の増え方
const BASE_ELEMENT_CHANCE = 0.15;  // 通常製造で属性が付く確率
const BASE_POTENTIAL_CHANCE = 0.05; // 通常製造で潜在能力が付く確率
const CRIT_CHANCE = 0.1;           // 合成が大成功になる確率
const CRIT_LEVEL_BONUS = 2;        // 大成功で等級がさらに上がる量
const CRIT_BASE_MULT = 2;          // 大成功で基礎生産にさらにかける倍率

// 永久強化（昇華エッセンスで買う。昇華・超越でも消えない）
// 値段 = cost × growth^今の Lv
const UPGRADES = [
    { id: 'discount', name: '製造費の割引', icon: 'coins', max: 10, cost: 1, growth: 3, desc: lv => `製造の値段 x${(0.93 ** lv).toFixed(2)}` },
    { id: 'click', name: '励起の強化', icon: 'zap', max: 15, cost: 1, growth: 2.5, desc: lv => `クリック x${formatNum(2 ** lv)}` },
    { id: 'luck', name: '素材の選別', icon: 'clover', max: 8, cost: 2, growth: 3, desc: lv => `属性 ${Math.round(elementChance(lv) * 100)}%・潜在能力 ${Math.round(potentialChance(lv) * 100)}%` },
    { id: 'start', name: '初期コア', icon: 'layers', max: 10, cost: 3, growth: 2.5, desc: lv => `周回の始めにコア ${lv} 個` },
    { id: 'auto', name: '自動合成の加速', icon: 'gauge', max: 8, cost: 5, growth: 3, desc: lv => `自動合成 ${autoFusionInterval(lv).toFixed(1)} 秒ごと` }
];

// 実績（1 つごとに出力 +ACHIEVEMENT_BONUS）
const maxCardLevel = () => state.cards.reduce((m, c) => Math.max(m, c.level), 0);
const maxTraitLevel = () => state.cards.reduce((m, c) => Math.max(m, ...Object.values(c.traits), 0), 0);
const ACHIEVEMENTS = [
    { id: 'buy1', name: '最初の核', desc: 'コアを製造する', check: () => state.stats.cardsBought >= 1 },
    { id: 'click100', name: '励起の手', desc: 'コアを 100 回叩く', check: () => state.totalClicks >= 100 },
    { id: 'click1000', name: '止まらない手', desc: 'コアを 1,000 回叩く', check: () => state.totalClicks >= 1000 },
    { id: 'click10000', name: '鉄の指', desc: 'コアを 10,000 回叩く', check: () => state.totalClicks >= 10000 },
    { id: 'fuse1', name: '最初の合成', desc: 'コアを合成する', check: () => state.stats.fusionsPerformed >= 1 },
    { id: 'fuse100', name: '合成の徒弟', desc: '合成 100 回', check: () => state.stats.fusionsPerformed >= 100 },
    { id: 'fuse1000', name: '合成の匠', desc: '合成 1,000 回', check: () => state.stats.fusionsPerformed >= 1000 },
    { id: 'crit10', name: '会心の合成', desc: '合成の大成功 10 回', check: () => state.stats.critFusions >= 10 },
    { id: 'cards30', name: '大所帯', desc: 'コアを 30 個同時に持つ', check: () => state.cards.length >= 30 },
    { id: 'level10', name: '高位の核', desc: '等級 10 のコアを作る', check: () => state.stats.maxLevel >= 10 },
    { id: 'level50', name: '至高の核', desc: '等級 50 のコアを作る', check: () => state.stats.maxLevel >= 50 },
    { id: 'all', name: '四元の統合', desc: '極のコアを作る', check: () => state.stats.madeAll },
    { id: 'trait5', name: '潜在の覚醒', desc: '潜在能力 Lv5 のコアを持つ', check: () => maxTraitLevel() >= 5 },
    { id: 'e6', name: '百万の灯', desc: '累計エネルギー 1e6', check: () => state.stats.totalPointsEarned.gte(1e6) },
    { id: 'e12', name: '恒星の熱', desc: '累計エネルギー 1e12', check: () => state.stats.totalPointsEarned.gte(1e12) },
    { id: 'e30', name: '銀河の炉', desc: '累計エネルギー 1e30', check: () => state.stats.totalPointsEarned.gte(1e30) },
    { id: 'e100', name: '宇宙の果て', desc: '累計エネルギー 1e100', check: () => state.stats.totalPointsEarned.gte('1e100') },
    { id: 'e308', name: '無限の向こう', desc: '累計エネルギー 1e308', check: () => state.stats.totalPointsEarned.gte('1e308') },
    { id: 'prestige1', name: '世界の再構築', desc: '昇華する', check: () => state.stats.prestigeCount >= 1 },
    { id: 'prestige10', name: '巡る世界', desc: '昇華 10 回', check: () => state.stats.prestigeCount >= 10 },
    { id: 'upgrade1', name: '恒久の礎', desc: '永久強化を買う', check: () => Object.values(state.upgrades).some(v => v > 0) },
    { id: 'transcend1', name: '法則の外へ', desc: '超越する', check: () => state.stats.transcendCount >= 1 }
];

// --- 大きな数 ---

function D(x) { return x instanceof Decimal ? x : new Decimal(x); }
function toDec(v) {
    try {
        const d = D(v === undefined || v === null || v === '' ? 0 : v);
        return (Number.isFinite(d.mantissa) && Number.isFinite(d.exponent)) ? d : D(0);
    } catch (e) { return D(0); }
}
function safeInt(v, def = 0) {
    const n = Number(v);
    return Number.isFinite(n) ? n : def;
}

const SUFFIXES = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];

// 整数として表示する
function formatNum(x) {
    const d = toDec(x);
    if (d.lt(1e5)) return Math.floor(d.toNumber()).toLocaleString();
    if (state.notation === 'suffix') {
        let tier = Math.floor(d.exponent / 3);
        if (tier < SUFFIXES.length) {
            let v = d.div(D(10).pow(tier * 3)).toNumber();
            if (Number(v.toFixed(2)) >= 1000 && tier + 1 < SUFFIXES.length) { tier += 1; v /= 1000; }
            if (Number(v.toFixed(2)) < 1000) return v.toFixed(2) + SUFFIXES[tier];
        }
    }
    let m = d.mantissa, e = d.exponent;
    if (Number(m.toFixed(2)) >= 10) { m /= 10; e += 1; }
    return e < 1e6 ? `${m.toFixed(2)}e${e}` : `e${formatNum(e)}`;
}
// 倍率など小数を含む表示
function formatMult(x) {
    const d = toDec(x);
    return d.lt(1000) ? d.toNumber().toFixed(2) : formatNum(d);
}

// --- ゲーム状態 ---

const SAVE_VERSION = 3;

function makeDefaultState() {
    return {
        saveVersion: SAVE_VERSION,
        appVersion: APP_VERSION,
        points: D(0),
        runEarned: D(0),
        cards: [],
        selectedCardIds: [],
        cardBuyCost: D(CARD_COST_START),
        specialCardBuyCost: D(SPECIAL_COST_START),
        prestigePoints: D(0),       // 今持っている昇華エッセンス（お店で使うと減る）
        essenceEarned: D(0),        // 前の超越から獲得したエッセンスの合計（出力・クリックの強化と超越はこちらで決まる）
        transcendencePoints: D(0),
        upgrades: Object.fromEntries(UPGRADES.map(u => [u.id, 0])),
        achievements: {},
        totalClicks: 0,
        autoFusionEnabled: false,
        notation: 'sci',
        sortMode: 'new',
        lastUpdate: Date.now(),
        stats: {
            totalPointsEarned: D(0),
            essenceLifetime: D(0),
            fusionsPerformed: 0,
            critFusions: 0,
            cardsBought: 0,
            maxLevel: 0,
            madeAll: false,
            prestigeCount: 0,
            transcendCount: 0,
            playTime: 0,
            startedAt: Date.now()
        }
    };
}

let state = makeDefaultState();
let resetting = false;
let cardSeq = 0;
let autoFusionTimer = 0;

function newId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

// --- セーブ・ロード・リセット ---

function saveGame(showNotify = false) {
    if (resetting) return;
    tick();
    state.appVersion = APP_VERSION;
    const ok = SaveStore.save(JSON.stringify(state));
    if (showNotify) showSaveIndicator(ok ? '保存しました' : '保存できませんでした');
}

function sanitizeCard(c, i) {
    if (!c || typeof c !== 'object') return null;
    const traits = {};
    Object.entries(c.traits || {}).forEach(([k, v]) => {
        const key = k.replace('POTENTIAL_', '');
        const lv = Math.max(0, Math.floor(safeInt(v, 0)));
        if (POTENTIALS[key] && lv > 0) traits[key] = lv;
    });
    let elements = Array.isArray(c.elements) ? c.elements.filter(e => ELEMENT_INFO[e] && e !== ELEMENTS.ALL) : [];
    if (elements.length === 0) elements = [ELEMENTS.NORMAL];
    return {
        id: typeof c.id === 'string' && c.id ? c.id : newId(),
        elements,
        level: Math.max(1, Math.floor(safeInt(c.level, 1))),
        baseProduction: toDec(c.baseProduction === undefined ? 1 : c.baseProduction),
        traits,
        born: safeInt(c.born, i)
    };
}

// 読み込んだセーブ（オブジェクト）を初期値に重ねて state にする
function applySave(p) {
    state = makeDefaultState();
    state.points = toDec(p.points);
    state.cardBuyCost = toDec(p.cardBuyCost ?? CARD_COST_START);
    state.specialCardBuyCost = toDec(p.specialCardBuyCost ?? SPECIAL_COST_START);
    if (state.cardBuyCost.lt(CARD_COST_START)) state.cardBuyCost = D(CARD_COST_START);
    if (state.specialCardBuyCost.lt(SPECIAL_COST_START)) state.specialCardBuyCost = D(SPECIAL_COST_START);
    state.prestigePoints = toDec(p.prestigePoints);
    // 古いセーブには獲得の合計が無いので、今の所持分から始める
    state.essenceEarned = Decimal.max(toDec(p.essenceEarned), state.prestigePoints);
    state.transcendencePoints = toDec(p.transcendencePoints);
    // 古いセーブには周回の獲得量が無いので、今の所持分から始める
    state.runEarned = p.runEarned !== undefined ? toDec(p.runEarned) : state.points;
    state.totalClicks = safeInt(p.totalClicks, 0);
    state.autoFusionEnabled = !!p.autoFusionEnabled;
    state.notation = p.notation === 'suffix' ? 'suffix' : 'sci';
    state.sortMode = ['new', 'level', 'output'].includes(p.sortMode) ? p.sortMode : 'new';

    const up = p.upgrades || {};
    UPGRADES.forEach(u => { state.upgrades[u.id] = Math.min(u.max, Math.max(0, Math.floor(safeInt(up[u.id], 0)))); });
    if (p.achievements && typeof p.achievements === 'object') {
        ACHIEVEMENTS.forEach(a => { if (p.achievements[a.id]) state.achievements[a.id] = safeInt(p.achievements[a.id], Date.now()); });
    }

    const s = p.stats || {};
    state.stats.totalPointsEarned = s.totalPointsEarned !== undefined ? toDec(s.totalPointsEarned) : state.points;
    state.stats.essenceLifetime = Decimal.max(toDec(s.essenceLifetime), state.essenceEarned);
    state.stats.fusionsPerformed = safeInt(s.fusionsPerformed, 0);
    state.stats.critFusions = safeInt(s.critFusions, 0);
    state.stats.cardsBought = safeInt(s.cardsBought, 0);
    state.stats.prestigeCount = safeInt(s.prestigeCount, 0);
    state.stats.transcendCount = safeInt(s.transcendCount, 0);
    state.stats.playTime = Math.max(0, safeInt(s.playTime, 0));
    state.stats.startedAt = safeInt(s.startedAt, Date.now());
    state.stats.madeAll = !!s.madeAll;

    if (Array.isArray(p.cards)) state.cards = p.cards.map(sanitizeCard).filter(Boolean);
    state.stats.maxLevel = Math.max(safeInt(s.maxLevel, 0), maxCardLevel());
    if (state.cards.some(c => c.elements.length >= 4)) state.stats.madeAll = true;
    if (state.stats.cardsBought === 0 && state.cards.length > 0) state.stats.cardsBought = state.cards.length;
    cardSeq = state.cards.reduce((m, c) => Math.max(m, c.born + 1), 0);
    state.selectedCardIds = [];
    state.lastUpdate = Date.now();
    invalidateProduction();
}

async function loadGame() {
    state = makeDefaultState();
    const { raw, source, corruptRaw } = await SaveStore.load();
    if (corruptRaw) SaveStore.keepCorrupt(corruptRaw);
    if (!raw) {
        if (corruptRaw) setTimeout(() => showSaveIndicator('セーブデータが壊れていたため初めから始めます'), 0);
        return;
    }
    const p = JSON.parse(raw);
    // 版が上がって初めて読んだときは、上がる前のセーブを残しておく
    if (p.appVersion !== APP_VERSION) SaveStore.keepPreUpdate(raw);
    applySave(p);
    if (source === 'idb' || source === 'backup') setTimeout(() => showSaveIndicator('予備のデータから戻しました'), 0);
    // 主以外から読んだときは、すぐ主に書き戻す
    if (source !== 'main') saveGame();
}

async function hardReset() {
    if (!confirm('【警告】すべてのセーブデータを消去し、最初からやり直しますか？\nこの操作は取り消せません。')) return;
    resetting = true;
    await SaveStore.clearAll();
    location.reload();
}

// --- 書き出し・読み込み ---

function exportCode() {
    saveGame();
    return SaveStore.toCode(JSON.stringify(state));
}

function exportFile() {
    const blob = new Blob([exportCode()], { type: 'text/plain' });
    const a = document.createElement('a');
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    a.href = URL.createObjectURL(blob);
    a.download = `fusioncore-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.txt`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    showSaveIndicator('書き出しました');
}

async function copyCode() {
    const code = exportCode();
    try {
        await navigator.clipboard.writeText(code);
        showSaveIndicator('セーブコードをコピーしました');
    } catch (e) {
        const box = $('import-text');
        box.value = code; box.focus(); box.select();
        showSaveIndicator('コピーできなかったので欄に出しました');
    }
}

// セーブコードかファイルの中身で今のデータを置き換える。失敗したら元に戻す
function importSave(text) {
    const raw = SaveStore.fromCode(text);
    if (!raw) { showSaveIndicator('読み込めないデータです'); return false; }
    if (!confirm('今のデータを、読み込んだデータで置き換えますか？\n今のデータは消えます。')) return false;
    saveGame();
    const before = JSON.stringify(state);
    try {
        applySave(JSON.parse(raw));
        if (!SaveStore.save(JSON.stringify(state))) throw new Error('save failed');
    } catch (e) {
        console.error(e);
        applySave(JSON.parse(before));
        SaveStore.save(before);
        showSaveIndicator('読み込めませんでした');
        render();
        return false;
    }
    showTraitDetails(null);
    closeDialogs();
    render();
    showSaveIndicator('読み込みました');
    return true;
}

let saveIndicatorTimer = null;
// 上の帯と、開いている画面の中の両方に知らせを出す
function showSaveIndicator(text) {
    const els = document.querySelectorAll('.save-status');
    els.forEach(el => { el.textContent = text; el.classList.add('visible'); });
    clearTimeout(saveIndicatorTimer);
    saveIndicatorTimer = setTimeout(() => els.forEach(el => el.classList.remove('visible')), 2500);
}

// --- コアロジック ---

function earn(amount) {
    state.points = state.points.add(amount);
    state.runEarned = state.runEarned.add(amount);
    state.stats.totalPointsEarned = state.stats.totalPointsEarned.add(amount);
}

// --- 永久強化・実績の効き目 ---

const upLv = id => state.upgrades[id] || 0;
function elementChance(lv = upLv('luck')) { return BASE_ELEMENT_CHANCE + 0.05 * lv; }
function potentialChance(lv = upLv('luck')) { return BASE_POTENTIAL_CHANCE + 0.03 * lv; }
function autoFusionInterval(lv = upLv('auto')) { return AUTO_FUSION_INTERVAL * 0.85 ** lv; }
function costMult() { return 0.93 ** upLv('discount'); }
function cardCost() { return Decimal.max(1, state.cardBuyCost.mul(costMult()).round()); }
function specialCost() { return Decimal.max(1, state.specialCardBuyCost.mul(costMult()).round()); }
function upgradeCost(u) { return D(u.growth).pow(upLv(u.id)).mul(u.cost).floor(); }
function achievementCount() { return Object.keys(state.achievements).length; }
function achievementMult() { return 1 + achievementCount() * ACHIEVEMENT_BONUS; }
function essenceMult() { return state.essenceEarned.mul(ESSENCE_PROD_BONUS).add(1); }

function buyUpgrade(id) {
    const u = UPGRADES.find(x => x.id === id);
    if (!u || upLv(id) >= u.max) return;
    const cost = upgradeCost(u);
    if (state.prestigePoints.lt(cost)) return;
    state.prestigePoints = state.prestigePoints.sub(cost);
    state.upgrades[id]++;
    invalidateProduction();
    checkAchievements();
    saveGame();
    render();
}

// 達成した実績を記録して知らせる
function checkAchievements() {
    const got = [];
    ACHIEVEMENTS.forEach(a => {
        if (!state.achievements[a.id] && a.check()) { state.achievements[a.id] = Date.now(); got.push(a); }
    });
    if (got.length) {
        invalidateProduction();
        showSaveIndicator(got.length === 1 ? `実績を達成: ${got[0].name}` : `実績を ${got.length} 個達成`);
        if (dialogOpen('achievements-dialog')) renderAchievements();
    }
}

function getClickValue() {
    let val = state.essenceEarned.mul(ESSENCE_CLICK_BONUS).add(1);
    if (upLv('click') > 0) val = val.mul(Decimal.pow(2, upLv('click')));
    if (state.transcendencePoints.gt(0)) val = val.mul(Decimal.pow(10, state.transcendencePoints));
    return val;
}

function elementBoosts(card) {
    const els = card.elements;
    if (els.length >= 4) return { fire: 50, water: 2.0, earth: 0.5, wind: 2.0, isAll: true };
    return {
        fire: els.includes(ELEMENTS.FIRE) ? 5 : 0,
        water: els.includes(ELEMENTS.WATER) ? 1.2 : 1.0,
        earth: els.includes(ELEMENTS.EARTH) ? 0.3 : 0.2,
        wind: els.includes(ELEMENTS.WIND) ? 1.3 : 1.0,
        isAll: false
    };
}

// 1 枚のコアの出力（全体の倍率をかける前）
function cardOutput(card) {
    const b = elementBoosts(card);
    const levelBonusMult = 1 + (card.level - 1) * b.earth;
    let out = card.baseProduction.add(b.fire).mul(levelBonusMult);
    const t = card.traits;
    if (t.POWER) out = out.add(t.POWER * 10);
    if (t.SPEED) out = out.mul(Decimal.pow(1.5 * b.wind, t.SPEED));
    if (t.SHINY) out = out.mul(Decimal.pow(2, t.SHINY));
    return out;
}

function globalMultiplier() {
    let mult = essenceMult().mul(achievementMult());
    const typeCounts = { [ELEMENTS.FIRE]: 0, [ELEMENTS.WATER]: 0, [ELEMENTS.EARTH]: 0, [ELEMENTS.WIND]: 0 };
    let waterMult = D(1);
    state.cards.forEach(c => {
        if (c.elements.includes(ELEMENTS.WATER)) waterMult = waterMult.mul(elementBoosts(c).water);
        c.elements.forEach(e => { if (typeCounts[e] !== undefined) typeCounts[e]++; });
    });
    mult = mult.mul(waterMult);
    Object.values(typeCounts).forEach(count => {
        if (count >= 3) mult = mult.mul(1 + count * 0.1);
    });
    if (state.transcendencePoints.gt(0)) mult = mult.mul(Decimal.pow(100, state.transcendencePoints));
    return mult;
}

let productionCache = null;
function invalidateProduction() { productionCache = null; }
function calculateProduction() {
    if (productionCache) return productionCache;
    let base = D(0);
    state.cards.forEach(c => { base = base.add(cardOutput(c)); });
    productionCache = toDec(base.mul(globalMultiplier()));
    return productionCache;
}

function prestigeReward() {
    return state.runEarned.div(PRESTIGE_DIVISOR).sqrt().floor();
}
function transcendReward() {
    return state.essenceEarned.div(TRANSCEND_DIVISOR).sqrt().floor();
}

function handleFusion() {
    if (state.selectedCardIds.length !== 2) return;
    const cardA = state.cards.find(c => c.id === state.selectedCardIds[0]);
    const cardB = state.cards.find(c => c.id === state.selectedCardIds[1]);
    state.selectedCardIds = [];
    if (cardA && cardB) {
        const crit = rollCrit();
        const fused = fuseTwoCards(cardA, cardB, crit);
        checkAchievements();
        showTraitDetails(fused, crit);
        render();
        playFusionEffect(fused.id, crit);
        return;
    }
    render();
}

// 同じ等級のコアどうしの組（選択中のコアは使わない）。等級の低いほうから、取得順に 2 つずつ
function sameLevelPairs() {
    const byLevel = new Map();
    state.cards.filter(c => !state.selectedCardIds.includes(c.id))
        .sort((a, b) => a.level - b.level || a.born - b.born)
        .forEach(c => {
            if (!byLevel.has(c.level)) byLevel.set(c.level, []);
            byLevel.get(c.level).push(c);
        });
    const pairs = [];
    byLevel.forEach(list => { for (let i = 0; i + 1 < list.length; i += 2) pairs.push([list[i], list[i + 1]]); });
    return pairs;
}

// 同じ等級のコアをまとめて合成する（できたコアは同じ回ではもう合成しない）
function handleBulkFusion() {
    const pairs = sameLevelPairs();
    if (pairs.length === 0) return;
    let crits = 0, last = null, lastCrit = false;
    pairs.forEach(([a, b]) => {
        const crit = rollCrit();
        if (crit) crits++;
        last = fuseTwoCards(a, b, crit);
        lastCrit = lastCrit || crit;
    });
    checkAchievements();
    showBulkResult(pairs.length, crits);
    render();
    playFusionEffect(last.id, lastCrit);
}

// --- 演出 ---

const reduceMotion = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

// 叩いたところに増えた量を浮かべる
function spawnFloatNum(x, y, amount) {
    if (reduceMotion()) return;
    const layer = $('fx-layer');
    if (!layer || layer.childElementCount > 40) return;
    const el = document.createElement('div');
    el.className = 'float-num';
    el.textContent = '+' + formatNum(amount);
    el.style.left = `${x + (Math.random() * 30 - 15)}px`;
    el.style.top = `${y - 10}px`;
    layer.appendChild(el);
    setTimeout(() => el.remove(), 900);
}

// 合成でできたコアと合成の部屋を光らせる。大成功なら色を変えて文字を出す
function playFusionEffect(id, crit = false) {
    if (reduceMotion()) return;
    const card = cardInventory && cardInventory.querySelector(`[data-id="${id}"]`);
    if (card) card.classList.add('just-fused');
    const chamber = document.querySelector('.fusion-chamber-glass');
    if (!chamber) return;
    chamber.classList.remove('fusion-flash', 'crit-flash');
    void chamber.offsetWidth;
    chamber.classList.add(crit ? 'crit-flash' : 'fusion-flash');
    if (crit) {
        const el = document.createElement('div');
        el.className = 'crit-text';
        el.textContent = '大成功';
        chamber.appendChild(el);
        setTimeout(() => el.remove(), 1200);
    }
}

function rollCrit() { return Math.random() < CRIT_CHANCE; }

// 2 つのコアを合成してできるコア（id は付けない。state は変えない）
function fusionResult(cardA, cardB, crit = false) {
    const elements = mixElements(cardA.elements, cardB.elements);
    let level = Math.max(cardA.level, cardB.level) + 1;
    const traits = {};
    new Set([...Object.keys(cardA.traits), ...Object.keys(cardB.traits)]).forEach(k => {
        const la = cardA.traits[k] || 0;
        const lb = cardB.traits[k] || 0;
        traits[k] = (la > 0 && la === lb) ? la + 1 : Math.max(la, lb);
    });
    level += traits.LUCKY || 0;
    let baseProduction = cardA.baseProduction.add(cardB.baseProduction).mul(2);
    if (crit) {
        level += CRIT_LEVEL_BONUS;
        baseProduction = baseProduction.mul(CRIT_BASE_MULT);
    }
    return { elements, level, baseProduction: baseProduction.floor(), traits };
}

function fuseTwoCards(cardA, cardB, crit = rollCrit()) {
    const fused = { id: newId(), ...fusionResult(cardA, cardB, crit), born: cardSeq++ };
    state.cards = state.cards.filter(c => c.id !== cardA.id && c.id !== cardB.id);
    state.selectedCardIds = state.selectedCardIds.filter(id => id !== cardA.id && id !== cardB.id);
    state.cards.push(fused);
    state.stats.fusionsPerformed++;
    if (crit) state.stats.critFusions++;
    state.stats.maxLevel = Math.max(state.stats.maxLevel, fused.level);
    if (fused.elements.length >= 4) state.stats.madeAll = true;
    invalidateProduction();
    return fused;
}

function mixElements(elA, elB) {
    const combined = Array.from(new Set([...elA, ...elB].filter(e => e !== ELEMENTS.NORMAL)));
    if (combined.length === 0) return [ELEMENTS.NORMAL];
    if (combined.length >= 4) return [...ELEMENT_POOL];
    return combined;
}

function autoFusionUnlocked() {
    return state.essenceEarned.gt(0) || state.transcendencePoints.gt(0) || state.stats.prestigeCount > 0;
}

// 自動合成を 1 回行う。行えたら true
function runAutoFusion() {
    if (!state.autoFusionEnabled || !autoFusionUnlocked() || state.cards.length < AUTO_FUSION_MIN_CARDS) return false;
    // 選択中のコアは使わない。等級が低く属性の少ないもの同士を優先する
    const sorted = state.cards
        .filter(c => !state.selectedCardIds.includes(c.id))
        .sort((a, b) => (a.level + a.elements.length * 10) - (b.level + b.elements.length * 10));
    if (sorted.length < 2) return false;
    fuseTwoCards(sorted[0], sorted[1]);
    return true;
}

// --- ショップ ---

function randomPotential() { return POTENTIAL_KEYS[Math.floor(Math.random() * POTENTIAL_KEYS.length)]; }
function randomElement() { return ELEMENT_POOL[Math.floor(Math.random() * ELEMENT_POOL.length)]; }

function makeNormalCard() {
    const traits = {};
    if (Math.random() < potentialChance()) traits[randomPotential()] = 1;
    const elements = Math.random() < elementChance() ? [randomElement()] : [ELEMENTS.NORMAL];
    return { id: newId(), elements, level: 1, baseProduction: D(10), traits, born: cardSeq++ };
}

function handleBuyCard() {
    const cost = cardCost();
    if (state.points.lt(cost)) return;
    state.points = state.points.sub(cost);
    state.cards.push(makeNormalCard());
    state.cardBuyCost = state.cardBuyCost.mul(CARD_COST_GROWTH);
    state.stats.cardsBought++;
    state.stats.maxLevel = Math.max(state.stats.maxLevel, 1);
    invalidateProduction();
    checkAchievements();
    render();
}

function handleBuySpecialCard() {
    const cost = specialCost();
    if (state.points.lt(cost)) return;
    state.points = state.points.sub(cost);
    const traits = { [randomPotential()]: Math.floor(Math.random() * 4) + 2 };
    state.cards.push({ id: newId(), elements: [randomElement()], level: 10, baseProduction: D(300), traits, born: cardSeq++ });
    state.specialCardBuyCost = state.specialCardBuyCost.mul(SPECIAL_COST_GROWTH);
    state.stats.cardsBought++;
    state.stats.maxLevel = Math.max(state.stats.maxLevel, 10);
    invalidateProduction();
    checkAchievements();
    render();
}

// --- DOM・UI ---

const $ = (id) => document.getElementById(id);
const pointsDisplay = $('points-display');
const rateDisplay = $('rate-display');
const cardInventory = $('card-inventory');

function themeOf(card) {
    return ELEMENT_INFO[card.elements.length >= 4 ? ELEMENTS.ALL : (card.elements[0] || ELEMENTS.NORMAL)];
}

function sortedCards() {
    const list = [...state.cards];
    if (state.sortMode === 'level') list.sort((a, b) => b.level - a.level || b.born - a.born);
    else if (state.sortMode === 'output') {
        const out = new Map(list.map(c => [c.id, cardOutput(c)]));
        list.sort((a, b) => out.get(b.id).cmp(out.get(a.id)) || b.born - a.born);
    } else list.sort((a, b) => a.born - b.born);
    return list;
}

function renderCards() {
    if (!cardInventory) return;
    cardInventory.innerHTML = '';
    if (state.cards.length === 0) {
        cardInventory.innerHTML = `<div class="empty-state">${icon('info')}<p class="empty-title">魔導コア未検出</p><p>エネルギーを消費して最初の核を製造してください</p></div>`;
        return;
    }
    const frag = document.createDocumentFragment();
    sortedCards().forEach(card => {
        const isSel = state.selectedCardIds.includes(card.id);
        const el = document.createElement('button');
        el.type = 'button';
        el.className = `game-card ${isSel ? 'selected' : ''}`;
        el.dataset.id = card.id;
        el.setAttribute('aria-pressed', isSel ? 'true' : 'false');
        const theme = themeOf(card);
        // 潜在能力があれば、属性の絵の代わりに名前と Lv の一覧を出す
        const traits = Object.entries(card.traits).filter(([, v]) => v > 0);
        const middle = traits.length
            ? `<div class="card-traits">${traits.map(([k, v]) => `<div class="card-trait">${icon(POTENTIALS[k].icon)}<span>${POTENTIALS[k].name}</span><b class="num">Lv.${v}</b></div>`).join('')}</div>`
            : `<div class="card-icon" style="color: ${theme.color}">${icon(theme.icon)}</div>`;
        el.innerHTML = `
            <div class="card-header"><div class="card-level">L${card.level}</div></div>
            <div class="card-type" style="color: ${theme.color}">${card.elements.map(e => ELEMENT_INFO[e].name).join('･')}</div>
            ${middle}
            <div class="card-production"><span>出力</span><span class="num">${formatNum(cardOutput(card))}</span></div>
        `;
        el.addEventListener('click', () => handleSelectCard(card.id));
        el.addEventListener('mouseenter', () => showTraitDetails(card));
        frag.appendChild(el);
    });
    cardInventory.appendChild(frag);
}

function render() {
    renderStats();
    renderCards();
    const count = $('card-count');
    if (count) count.textContent = `${state.cards.length} 個`;
    const sortSel = $('sort-select');
    if (sortSel) sortSel.value = state.sortMode;
    updateSlot($('slot-a'), state.selectedCardIds[0]);
    updateSlot($('slot-b'), state.selectedCardIds[1]);
    if (dialogOpen('settings-dialog')) renderSettings();
    const bulk = $('bulk-fuse-btn');
    if (bulk) bulk.disabled = sameLevelPairs().length === 0;
    if (dialogOpen('shop-dialog')) renderShop();
}

// 毎フレーム変わる数値とボタンの状態
function renderStats() {
    if (pointsDisplay) pointsDisplay.textContent = formatNum(state.points);
    if (rateDisplay) rateDisplay.textContent = formatNum(calculateProduction());

    const pp = state.prestigePoints, tp = state.transcendencePoints;
    const shopOpen = state.essenceEarned.gt(0) || tp.gt(0) || state.stats.prestigeCount > 0;
    $('essence-counter').classList.toggle('hidden', !shopOpen);
    $('shop-btn').classList.toggle('hidden', !shopOpen);
    $('essence-display').textContent = formatNum(pp);
    $('void-counter').classList.toggle('hidden', !tp.gt(0));
    $('void-display').textContent = formatNum(tp);

    $('auto-fusion-container').classList.toggle('hidden', !autoFusionUnlocked());
    $('auto-fusion-checkbox').checked = !!state.autoFusionEnabled;

    const cc = cardCost(), sc = specialCost();
    $('buy-cost-display').textContent = formatNum(cc);
    $('special-buy-cost-display').textContent = formatNum(sc);
    $('buy-card-btn').disabled = state.points.lt(cc);
    $('buy-special-btn').disabled = state.points.lt(sc);
    $('fuse-btn').disabled = state.selectedCardIds.length !== 2;

    const pr = prestigeReward();
    $('prestige-reward-val').textContent = formatNum(pr);
    $('prestige-btn').disabled = pr.lt(1);
    const tr = transcendReward();
    $('transcend-reward-val').textContent = formatNum(tr);
    $('transcendence-btn').disabled = tr.lt(1);

    $('altar-section').classList.toggle('locked', !(state.runEarned.gt(ALTAR_UNLOCK) || pp.gt(0) || tp.gt(0)));
    $('void-section').classList.toggle('locked', !(state.essenceEarned.gte(VOID_UNLOCK) || tp.gt(0)));
}

// --- 明るさ ---

// 明るさの選択はセーブとは別に残す。初めの値は index.html の先頭で決める
const THEME_KEY = 'FUSION_CORE_THEME';
const THEMES = ['system', 'light', 'dark'];
function themeChoice() {
    let v = null;
    try { v = localStorage.getItem(THEME_KEY); } catch (e) { }
    return THEMES.includes(v) ? v : 'system';
}
function applyTheme() {
    const c = themeChoice();
    const light = c === 'light' || (c === 'system' && window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches);
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = light ? '#e9ebf5' : '#07070f';
}
function setTheme(c) {
    if (!THEMES.includes(c)) return;
    try { localStorage.setItem(THEME_KEY, c); } catch (e) { }
    applyTheme();
    renderSettings();
}
function renderSettings() {
    const c = themeChoice();
    document.querySelectorAll('[data-theme-choice]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.themeChoice === c)));
    document.querySelectorAll('[data-notation]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.notation === state.notation)));
}

// --- お店・実績・統計・データの画面 ---

const dialogOpen = id => { const d = $(id); return !!(d && d.open); };
function openDialog(id) {
    const d = $(id);
    if (!d) return;
    if (id === 'shop-dialog') renderShop();
    if (id === 'achievements-dialog') renderAchievements();
    if (id === 'stats-dialog') renderStatsPanel();
    if (id === 'settings-dialog') renderSettings();
    if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', '');
}
function closeDialogs() {
    document.querySelectorAll('dialog[open]').forEach(d => { if (d.close) d.close(); else d.removeAttribute('open'); });
}

function renderShop() {
    $('shop-essence').textContent = formatNum(state.prestigePoints);
    $('shop-passive').textContent = `出力 x${formatMult(essenceMult())}・クリック +${formatNum(state.essenceEarned.mul(ESSENCE_CLICK_BONUS))}`;
    const list = $('shop-list');
    list.innerHTML = UPGRADES.map(u => {
        const lv = upLv(u.id), maxed = lv >= u.max;
        const cost = upgradeCost(u);
        const can = !maxed && state.prestigePoints.gte(cost);
        return `<div class="up-row">
            <span class="up-icon">${icon(u.icon)}</span>
            <div class="up-text"><div class="up-name">${u.name} <span class="up-lv num">Lv ${lv}/${u.max}</span></div>
            <div class="up-desc">${u.desc(lv)}${maxed ? '' : ` → ${u.desc(lv + 1)}`}</div></div>
            <button type="button" class="btn-up" data-up="${u.id}" ${can ? '' : 'disabled'}>${maxed ? '最大' : `${icon('flame')}<span class="num">${formatNum(cost)}</span>`}</button>
        </div>`;
    }).join('');
}

function renderAchievements() {
    const n = achievementCount();
    $('ach-summary').textContent = `${n} / ${ACHIEVEMENTS.length}・出力 x${(achievementMult()).toFixed(2)}`;
    $('ach-list').innerHTML = ACHIEVEMENTS.map(a => {
        const got = !!state.achievements[a.id];
        return `<div class="ach-item ${got ? 'got' : ''}">
            <span class="ach-icon">${icon(got ? 'trophy' : 'lock')}</span>
            <div><div class="ach-name">${a.name}</div><div class="ach-desc">${a.desc}</div></div>
        </div>`;
    }).join('');
}

function formatDuration(sec) {
    sec = Math.floor(sec);
    const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    return h > 0 ? `${h} 時間 ${m} 分` : m > 0 ? `${m} 分 ${s} 秒` : `${s} 秒`;
}

function renderStatsPanel() {
    tick();
    const st = state.stats;
    const d = new Date(st.startedAt);
    const rows = [
        ['プレイ時間', formatDuration(st.playTime)],
        ['始めた日', `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`],
        ['累計エネルギー', formatNum(st.totalPointsEarned)],
        ['この周回のエネルギー', formatNum(state.runEarned)],
        ['全体の倍率', 'x' + formatMult(globalMultiplier())],
        ['1 回のクリック', formatNum(getClickValue())],
        ['コアを叩いた回数', state.totalClicks.toLocaleString()],
        ['製造したコア', st.cardsBought.toLocaleString()],
        ['合成した回数', st.fusionsPerformed.toLocaleString()],
        ['大成功した回数', st.critFusions.toLocaleString()],
        ['最高の等級', st.maxLevel.toLocaleString()],
        ['昇華した回数', st.prestigeCount.toLocaleString()],
        ['累計エッセンス', formatNum(st.essenceLifetime)],
        ['超越した回数', st.transcendCount.toLocaleString()],
        ['実績', `${achievementCount()} / ${ACHIEVEMENTS.length}`]
    ];
    $('stats-list').innerHTML = rows.map(([k, v]) => `<div class="stat-row"><span>${k}</span><span class="num">${v}</span></div>`).join('');
}

function traitBody(k, v, b) {
    if (k === 'SPEED') return `生産速度 <b>x${formatMult(Decimal.pow(1.5 * b.wind, v))}</b>`;
    if (k === 'POWER') return `基礎生産 <b>+${formatNum(v * 10)}</b>`;
    if (k === 'LUCKY') return `合成時の等級 <b>+${v}</b>`;
    if (k === 'SHINY') return `最終出力 <b>x${formatMult(Decimal.pow(2, v))}</b>`;
    return '';
}

const descItem = (title, body, color) =>
    `<div class="trait-desc-item"><span class="trait-desc-title"${color ? ` style="color: ${color}"` : ''}>${title}</span><span class="trait-desc-body">${body}</span></div>`;

function showTraitDetails(card, crit = false) {
    const area = $('trait-details');
    if (!card) {
        area.innerHTML = '<p class="description-placeholder">コアに触れて解析を開始してください</p>';
        return;
    }
    const b = elementBoosts(card);
    let html = crit ? descItem('大成功', `等級 <b>+${CRIT_LEVEL_BONUS}</b>・基礎生産 <b>x${CRIT_BASE_MULT}</b>`, 'var(--crit)') : '';
    html += `<div class="trait-desc-item"><span class="trait-desc-title">等級 ${card.level}</span><span class="trait-desc-body">等級ボーナス <b>x${(1 + (card.level - 1) * b.earth).toFixed(2)}</b>・出力 <b class="num">${formatNum(cardOutput(card))}</b></span></div>`;
    const els = b.isAll ? [ELEMENTS.ALL] : card.elements.filter(e => e !== ELEMENTS.NORMAL);
    els.forEach(e => {
        html += `<div class="trait-desc-item"><span class="trait-desc-title" style="color: ${ELEMENT_INFO[e].color}">${ELEMENT_INFO[e].name}</span><span class="trait-desc-body">${ELEMENT_INFO[e].desc}</span></div>`;
    });
    Object.entries(card.traits).forEach(([k, v]) => {
        if (v > 0) html += descItem(`${POTENTIALS[k].name} Lv.${v}`, traitBody(k, v, b));
    });
    area.innerHTML = html;
}

// 選んだ 2 つを合成するとどうなるかを出す
function showFusionPreview(cardA, cardB) {
    const r = fusionResult(cardA, cardB);
    const rc = fusionResult(cardA, cardB, true);
    const theme = themeOf(r);
    const before = cardOutput(cardA).add(cardOutput(cardB));
    let html = descItem('合成の予測', `等級 <b>${cardA.level}</b> + <b>${cardB.level}</b> → <b>${r.level}</b>`, 'var(--purple-400)');
    html += descItem('属性', r.elements.map(e => ELEMENT_INFO[e].name).join('･'), theme.color);
    const traits = Object.entries(r.traits).filter(([, v]) => v > 0);
    if (traits.length) html += descItem('潜在能力', traits.map(([k, v]) => `${POTENTIALS[k].name} Lv.${v}`).join('・'));
    html += descItem('出力', `<b class="num">${formatNum(before)}</b> → <b class="num">${formatNum(cardOutput(r))}</b>`);
    html += descItem(`大成功 ${Math.round(CRIT_CHANCE * 100)}%`, `等級 <b>${rc.level}</b>・出力 <b class="num">${formatNum(cardOutput(rc))}</b>`, 'var(--crit)');
    $('trait-details').innerHTML = html;
}

function showBulkResult(count, crits) {
    let html = descItem('まとめて合成', `<b>${count}</b> 回合成しました`, 'var(--purple-400)');
    if (crits > 0) html += descItem('大成功', `<b>${crits}</b> 回`, 'var(--crit)');
    $('trait-details').innerHTML = html;
}

function updateSlot(el, id) {
    if (!el) return;
    const c = state.cards.find(x => x.id === id);
    if (!c) { el.innerHTML = ''; el.style.borderColor = ''; el.style.backgroundColor = ''; el.classList.remove('filled'); return; }
    const theme = themeOf(c);
    el.innerHTML = `<span class="slot-icon" style="color: ${theme.color}">${icon(theme.icon)}</span><span class="slot-level">L${c.level}</span>`;
    el.style.borderColor = theme.color;
    el.style.backgroundColor = `color-mix(in srgb, ${theme.color} 13%, transparent)`;
    el.classList.add('filled');
}

function handleSelectCard(id) {
    const card = state.cards.find(c => c.id === id);
    if (state.selectedCardIds.includes(id)) state.selectedCardIds = state.selectedCardIds.filter(i => i !== id);
    else if (state.selectedCardIds.length < 2) state.selectedCardIds.push(id);
    else state.selectedCardIds[1] = id;
    // タップでも詳細が見えるように。2 つそろったら合成の予測を出す
    const [a, b] = state.selectedCardIds.map(i => state.cards.find(c => c.id === i));
    if (a && b) showFusionPreview(a, b);
    else showTraitDetails(card);
    render();
}

// 経過時間ぶん生産を進める
function tick() {
    const now = Date.now();
    const dt = (now - state.lastUpdate) / 1000;
    state.lastUpdate = now;
    if (dt > 0) {
        earn(calculateProduction().mul(dt));
        state.stats.playTime += dt;
    }
    return dt > 0 ? dt : 0;
}

let achCheckTimer = 0;
function gameLoop() {
    const dt = tick();

    // 自動合成は経過時間で数える。裏に回っていた分もまとめて進める（上限あり）
    if (state.autoFusionEnabled && autoFusionUnlocked()) {
        autoFusionTimer += Math.min(dt, CATCHUP_MAX_SEC);
        const interval = autoFusionInterval();
        let fused = false;
        while (autoFusionTimer >= interval) {
            autoFusionTimer -= interval;
            if (!runAutoFusion()) { autoFusionTimer = 0; break; }
            fused = true;
        }
        if (fused) { checkAchievements(); render(); }
    } else {
        autoFusionTimer = 0;
    }

    // 実績は 1 秒ごとに確かめる
    achCheckTimer += dt;
    if (achCheckTimer >= 1) { achCheckTimer = 0; checkAchievements(); }

    renderStats();
    requestAnimationFrame(gameLoop);
}

// --- 昇華・超越 ---

function resetRun() {
    state.points = D(0);
    state.runEarned = D(0);
    state.cards = [];
    state.selectedCardIds = [];
    state.cardBuyCost = D(CARD_COST_START);
    state.specialCardBuyCost = D(SPECIAL_COST_START);
    for (let i = 0; i < upLv('start'); i++) state.cards.push(makeNormalCard());
    invalidateProduction();
    showTraitDetails(null);
}

function handlePrestige() {
    tick();
    const r = prestigeReward();
    if (r.lt(1)) return;
    if (!confirm(`【世界再構築】を執行しますか？\n獲得エッセンス: ${formatNum(r)}`)) return;
    state.prestigePoints = state.prestigePoints.add(r);
    state.essenceEarned = state.essenceEarned.add(r);
    state.stats.essenceLifetime = state.stats.essenceLifetime.add(r);
    state.stats.prestigeCount++;
    resetRun();
    checkAchievements();
    saveGame(); render();
}

function handleTranscendence() {
    tick();
    const r = transcendReward();
    if (r.lt(1)) return;
    if (!confirm(`【法則改変】を執行しますか？\n昇華エッセンスも失われます。\n獲得する超越の欠片: ${formatNum(r)}`)) return;
    state.transcendencePoints = state.transcendencePoints.add(r);
    state.prestigePoints = D(0);
    state.essenceEarned = D(0);
    state.stats.transcendCount++;
    resetRun();
    checkAchievements();
    saveGame(); render();
}

// --- 初期化 ---

async function init() {
    if (window.fillIcons) fillIcons();
    await loadGame();
    SaveStore.requestPersist();

    const tap = (x, y) => {
        const v = getClickValue();
        earn(v);
        state.totalClicks++;
        return v;
    };
    const core = $('core-hub');
    core.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        const v = tap();
        spawnFloatNum(e.clientX, e.clientY, v);
        if (reduceMotion()) return;
        const r = document.createElement('div');
        r.className = 'click-ripple'; r.style.left = `${e.clientX}px`; r.style.top = `${e.clientY}px`;
        document.body.appendChild(r); setTimeout(() => r.remove(), 600);
    });
    core.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (e.repeat) return;
            const v = tap();
            const rc = core.getBoundingClientRect();
            spawnFloatNum(rc.left + rc.width / 2, rc.top + rc.height / 3, v);
        }
    });
    core.addEventListener('contextmenu', (e) => e.preventDefault());

    const handlers = {
        'buy-card-btn': handleBuyCard,
        'buy-special-btn': handleBuySpecialCard,
        'fuse-btn': handleFusion,
        'bulk-fuse-btn': handleBulkFusion,
        'prestige-btn': handlePrestige,
        'transcendence-btn': handleTranscendence,
        'save-btn': () => saveGame(true),
        'reset-btn': hardReset,
        'shop-btn': () => openDialog('shop-dialog'),
        'achievements-btn': () => openDialog('achievements-dialog'),
        'stats-btn': () => openDialog('stats-dialog'),
        'data-btn': () => openDialog('data-dialog'),
        'export-file-btn': exportFile,
        'copy-code-btn': copyCode,
        'import-code-btn': () => importSave($('import-text').value),
        'import-file-btn': () => $('import-file').click(),
        'settings-btn': () => openDialog('settings-dialog')
    };
    Object.entries(handlers).forEach(([id, handler]) => {
        const el = $(id);
        if (el) el.addEventListener('click', handler);
    });

    $('import-file').addEventListener('change', async (e) => {
        const f = e.target.files && e.target.files[0];
        e.target.value = '';
        if (f) importSave(await f.text());
    });
    $('notation-choices').addEventListener('click', (e) => {
        const b = e.target.closest('[data-notation]');
        if (!b) return;
        state.notation = b.dataset.notation === 'suffix' ? 'suffix' : 'sci';
        saveGame(); render();
    });
    $('theme-choices').addEventListener('click', (e) => {
        const b = e.target.closest('[data-theme-choice]');
        if (b) setTheme(b.dataset.themeChoice);
    });
    if (window.matchMedia) {
        const mq = matchMedia('(prefers-color-scheme: light)');
        if (mq.addEventListener) mq.addEventListener('change', applyTheme);
    }
    $('shop-list').addEventListener('click', (e) => {
        const b = e.target.closest('[data-up]');
        if (b) buyUpgrade(b.dataset.up);
    });
    document.querySelectorAll('dialog').forEach(d => {
        // 外側を押したら閉じる
        d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
    });
    document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeDialogs));

    $('auto-fusion-checkbox').addEventListener('change', (e) => {
        state.autoFusionEnabled = e.target.checked;
        autoFusionTimer = 0;
        saveGame();
    });
    $('sort-select').addEventListener('change', (e) => {
        state.sortMode = e.target.value;
        saveGame(); render();
    });

    window.addEventListener('beforeunload', () => saveGame());
    document.addEventListener('visibilitychange', () => { if (document.hidden) saveGame(); });
    setInterval(() => saveGame(), 10000);

    checkAchievements();
    render();
    window.gameReady = true;
    requestAnimationFrame(gameLoop);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
