// --- 版 ---
const APP_VERSION = '4.5';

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
    [ELEMENTS.NORMAL]: { name: '無', color: '#ffffff', icon: 'zap' },
    [ELEMENTS.FIRE]: { name: '火', color: '#ff4d4d', icon: 'flame', desc: '基礎生産量 +5' },
    [ELEMENTS.WATER]: { name: '水', color: '#4d94ff', icon: 'droplet', desc: '全体の出力 x1.2' },
    [ELEMENTS.EARTH]: { name: '地', color: '#bf9b30', icon: 'mountain', desc: '等級ボーナス 1 等級あたり 20%→30%' },
    [ELEMENTS.WIND]: { name: '風', color: '#4dff94', icon: 'wind', desc: '潜在能力「加速」の倍率 x1.3' },
    [ELEMENTS.ALL]: { name: '極', color: '#f472b6', icon: 'crown', desc: '火+50・水x2.0・地50%・風x2.0 の全属性上位' }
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

const SAVE_KEY = 'FUSION_CORE_SAVE_DATA_v5.1';
const OLD_SAVE_KEYS = ['FUSION_CORE_SAVE_DATA_v5', 'FUSION_CORE_SAVE_DATA_v4.1'];
const CORRUPT_KEY = SAVE_KEY + '_corrupted';
const SAVE_VERSION = 2;

function makeDefaultState() {
    return {
        saveVersion: SAVE_VERSION,
        points: D(0),
        runEarned: D(0),
        cards: [],
        selectedCardIds: [],
        cardBuyCost: D(CARD_COST_START),
        specialCardBuyCost: D(SPECIAL_COST_START),
        prestigePoints: D(0),
        transcendencePoints: D(0),
        totalClicks: 0,
        autoFusionEnabled: false,
        notation: 'sci',
        sortMode: 'new',
        lastUpdate: Date.now(),
        stats: {
            totalPointsEarned: D(0),
            fusionsPerformed: 0,
            prestigeCount: 0,
            transcendCount: 0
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
    try {
        localStorage.setItem(SAVE_KEY, JSON.stringify(state));
        if (showNotify) showSaveIndicator('保存しました');
    } catch (err) {
        console.error(err);
        if (showNotify) showSaveIndicator('保存できませんでした');
    }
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

function loadGame() {
    state = makeDefaultState();
    let raw = null, fromKey = null;
    try {
        for (const k of [SAVE_KEY, ...OLD_SAVE_KEYS]) {
            raw = localStorage.getItem(k);
            if (raw) { fromKey = k; break; }
        }
    } catch (err) { console.error(err); }
    if (!raw) return;

    let p;
    try {
        p = JSON.parse(raw);
        if (!p || typeof p !== 'object') throw new Error('invalid save');
    } catch (err) {
        try { localStorage.setItem(CORRUPT_KEY, raw); } catch (e) { }
        setTimeout(() => showSaveIndicator('セーブデータが壊れていたため初めから始めます'), 0);
        return;
    }

    state.points = toDec(p.points);
    state.cardBuyCost = toDec(p.cardBuyCost ?? CARD_COST_START);
    state.specialCardBuyCost = toDec(p.specialCardBuyCost ?? SPECIAL_COST_START);
    if (state.cardBuyCost.lt(CARD_COST_START)) state.cardBuyCost = D(CARD_COST_START);
    if (state.specialCardBuyCost.lt(SPECIAL_COST_START)) state.specialCardBuyCost = D(SPECIAL_COST_START);
    state.prestigePoints = toDec(p.prestigePoints);
    state.transcendencePoints = toDec(p.transcendencePoints);
    // 古いセーブには周回の獲得量が無いので、今の所持分から始める
    state.runEarned = p.runEarned !== undefined ? toDec(p.runEarned) : state.points;
    state.totalClicks = safeInt(p.totalClicks, 0);
    state.autoFusionEnabled = !!p.autoFusionEnabled;
    state.notation = p.notation === 'suffix' ? 'suffix' : 'sci';
    state.sortMode = ['new', 'level', 'output'].includes(p.sortMode) ? p.sortMode : 'new';

    const s = p.stats || {};
    state.stats.totalPointsEarned = s.totalPointsEarned !== undefined ? toDec(s.totalPointsEarned) : state.points;
    state.stats.fusionsPerformed = safeInt(s.fusionsPerformed, 0);
    state.stats.prestigeCount = safeInt(s.prestigeCount, 0);
    state.stats.transcendCount = safeInt(s.transcendCount, 0);

    if (Array.isArray(p.cards)) state.cards = p.cards.map(sanitizeCard).filter(Boolean);
    cardSeq = state.cards.reduce((m, c) => Math.max(m, c.born + 1), 0);
    state.selectedCardIds = [];
    state.lastUpdate = Date.now();

    // 古いキーから読んだときは新しいキーへ移す
    if (fromKey !== SAVE_KEY) saveGame();
}

function hardReset() {
    if (!confirm('【警告】すべてのセーブデータを消去し、最初からやり直しますか？\nこの操作は取り消せません。')) return;
    resetting = true;
    [SAVE_KEY, CORRUPT_KEY, ...OLD_SAVE_KEYS].forEach(k => { try { localStorage.removeItem(k); } catch (e) { } });
    location.reload();
}

let saveIndicatorTimer = null;
function showSaveIndicator(text) {
    const indicator = document.getElementById('save-indicator');
    if (!indicator) return;
    indicator.textContent = text;
    indicator.classList.add('visible');
    clearTimeout(saveIndicatorTimer);
    saveIndicatorTimer = setTimeout(() => indicator.classList.remove('visible'), 2500);
}

// --- コアロジック ---

function earn(amount) {
    state.points = state.points.add(amount);
    state.runEarned = state.runEarned.add(amount);
    state.stats.totalPointsEarned = state.stats.totalPointsEarned.add(amount);
}

function getClickValue() {
    let val = state.prestigePoints.mul(10).add(1);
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
    let mult = state.prestigePoints.mul(0.2).add(1);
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
    return state.prestigePoints.div(TRANSCEND_DIVISOR).sqrt().floor();
}

function handleFusion() {
    if (state.selectedCardIds.length !== 2) return;
    const cardA = state.cards.find(c => c.id === state.selectedCardIds[0]);
    const cardB = state.cards.find(c => c.id === state.selectedCardIds[1]);
    state.selectedCardIds = [];
    if (cardA && cardB) {
        const fused = fuseTwoCards(cardA, cardB);
        showTraitDetails(fused);
    }
    render();
}

function fuseTwoCards(cardA, cardB) {
    const newElements = mixElements(cardA.elements, cardB.elements);
    let newLevel = Math.max(cardA.level, cardB.level) + 1;
    const newTraits = {};
    new Set([...Object.keys(cardA.traits), ...Object.keys(cardB.traits)]).forEach(k => {
        const la = cardA.traits[k] || 0;
        const lb = cardB.traits[k] || 0;
        newTraits[k] = (la > 0 && la === lb) ? la + 1 : Math.max(la, lb);
    });
    newLevel += newTraits.LUCKY || 0;

    const fused = {
        id: newId(),
        elements: newElements,
        level: newLevel,
        baseProduction: cardA.baseProduction.add(cardB.baseProduction).mul(2).floor(),
        traits: newTraits,
        born: cardSeq++
    };

    state.cards = state.cards.filter(c => c.id !== cardA.id && c.id !== cardB.id);
    state.selectedCardIds = state.selectedCardIds.filter(id => id !== cardA.id && id !== cardB.id);
    state.cards.push(fused);
    state.stats.fusionsPerformed++;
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
    return state.prestigePoints.gt(0) || state.transcendencePoints.gt(0);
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

function handleBuyCard() {
    if (state.points.lt(state.cardBuyCost)) return;
    state.points = state.points.sub(state.cardBuyCost);
    const traits = {};
    if (Math.random() > 0.95) traits[randomPotential()] = 1;
    const elements = Math.random() > 0.85 ? [randomElement()] : [ELEMENTS.NORMAL];
    state.cards.push({ id: newId(), elements, level: 1, baseProduction: D(10), traits, born: cardSeq++ });
    state.cardBuyCost = state.cardBuyCost.mul(CARD_COST_GROWTH);
    invalidateProduction();
    render();
}

function handleBuySpecialCard() {
    if (state.points.lt(state.specialCardBuyCost)) return;
    state.points = state.points.sub(state.specialCardBuyCost);
    const traits = { [randomPotential()]: Math.floor(Math.random() * 4) + 2 };
    state.cards.push({ id: newId(), elements: [randomElement()], level: 10, baseProduction: D(300), traits, born: cardSeq++ });
    state.specialCardBuyCost = state.specialCardBuyCost.mul(SPECIAL_COST_GROWTH);
    invalidateProduction();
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
        el.setAttribute('aria-pressed', isSel ? 'true' : 'false');
        const theme = themeOf(card);
        const traitsHtml = Object.entries(card.traits).filter(([, v]) => v > 0)
            .map(([k, v]) => `<span class="trait-badge" title="${POTENTIALS[k].name} Lv.${v}">${icon(POTENTIALS[k].icon)}${v}</span>`).join('');
        el.innerHTML = `
            <div class="card-header"><div class="card-level">L${card.level}</div><div class="card-traits">${traitsHtml}</div></div>
            <div class="card-type" style="color: ${theme.color}">${card.elements.map(e => ELEMENT_INFO[e].name).join('･')}</div>
            <div class="card-icon" style="color: ${theme.color}">${icon(theme.icon)}</div>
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
    const notationBtn = $('notation-btn');
    if (notationBtn) notationBtn.textContent = state.notation === 'suffix' ? '1.2K' : '1.2e3';
}

// 毎フレーム変わる数値とボタンの状態
function renderStats() {
    if (pointsDisplay) pointsDisplay.textContent = formatNum(state.points);
    if (rateDisplay) rateDisplay.textContent = formatNum(calculateProduction());

    const pp = state.prestigePoints, tp = state.transcendencePoints;
    $('essence-counter').classList.toggle('hidden', !pp.gt(0));
    $('essence-display').textContent = formatNum(pp);
    $('void-counter').classList.toggle('hidden', !tp.gt(0));
    $('void-display').textContent = formatNum(tp);

    $('auto-fusion-container').classList.toggle('hidden', !autoFusionUnlocked());
    $('auto-fusion-checkbox').checked = !!state.autoFusionEnabled;

    $('buy-cost-display').textContent = formatNum(state.cardBuyCost);
    $('special-buy-cost-display').textContent = formatNum(state.specialCardBuyCost);
    $('buy-card-btn').disabled = state.points.lt(state.cardBuyCost);
    $('buy-special-btn').disabled = state.points.lt(state.specialCardBuyCost);
    $('fuse-btn').disabled = state.selectedCardIds.length !== 2;

    const pr = prestigeReward();
    $('prestige-reward-val').textContent = formatNum(pr);
    $('prestige-btn').disabled = pr.lt(1);
    const tr = transcendReward();
    $('transcend-reward-val').textContent = formatNum(tr);
    $('transcendence-btn').disabled = tr.lt(1);

    $('altar-section').classList.toggle('locked', !(state.runEarned.gt(ALTAR_UNLOCK) || pp.gt(0) || tp.gt(0)));
    $('void-section').classList.toggle('locked', !(pp.gte(VOID_UNLOCK) || tp.gt(0)));
}

function showTraitDetails(card) {
    const area = $('trait-details');
    if (!card) {
        area.innerHTML = '<p class="description-placeholder">コアに触れて解析を開始してください</p>';
        return;
    }
    const b = elementBoosts(card);
    let html = `<div class="trait-desc-item"><span class="trait-desc-title">等級 ${card.level}</span><span class="trait-desc-body">等級ボーナス <b>x${(1 + (card.level - 1) * b.earth).toFixed(2)}</b>・出力 <b class="num">${formatNum(cardOutput(card))}</b></span></div>`;
    const els = b.isAll ? [ELEMENTS.ALL] : card.elements.filter(e => e !== ELEMENTS.NORMAL);
    els.forEach(e => {
        html += `<div class="trait-desc-item"><span class="trait-desc-title" style="color: ${ELEMENT_INFO[e].color}">${ELEMENT_INFO[e].name}</span><span class="trait-desc-body">${ELEMENT_INFO[e].desc}</span></div>`;
    });
    Object.entries(card.traits).forEach(([k, v]) => {
        if (v <= 0) return;
        let body = '';
        if (k === 'SPEED') body = `生産速度 <b>x${formatMult(Decimal.pow(1.5 * b.wind, v))}</b>`;
        else if (k === 'POWER') body = `基礎生産 <b>+${formatNum(v * 10)}</b>`;
        else if (k === 'LUCKY') body = `合成時の等級 <b>+${v}</b>`;
        else if (k === 'SHINY') body = `最終出力 <b>x${formatMult(Decimal.pow(2, v))}</b>`;
        html += `<div class="trait-desc-item"><span class="trait-desc-title">${POTENTIALS[k].name} Lv.${v}</span><span class="trait-desc-body">${body}</span></div>`;
    });
    area.innerHTML = html;
}

function updateSlot(el, id) {
    if (!el) return;
    const c = state.cards.find(x => x.id === id);
    if (!c) { el.innerHTML = ''; el.style.borderColor = ''; el.style.backgroundColor = ''; el.classList.remove('filled'); return; }
    const theme = themeOf(c);
    el.innerHTML = `<span class="slot-icon" style="color: ${theme.color}">${icon(theme.icon)}</span><span class="slot-level">L${c.level}</span>`;
    el.style.borderColor = theme.color;
    el.style.backgroundColor = `${theme.color}22`;
    el.classList.add('filled');
}

function handleSelectCard(id) {
    const card = state.cards.find(c => c.id === id);
    if (state.selectedCardIds.includes(id)) state.selectedCardIds = state.selectedCardIds.filter(i => i !== id);
    else if (state.selectedCardIds.length < 2) state.selectedCardIds.push(id);
    else state.selectedCardIds[1] = id;
    // タップでも詳細が見えるように
    showTraitDetails(card);
    render();
}

// 経過時間ぶん生産を進める
function tick() {
    const now = Date.now();
    const dt = (now - state.lastUpdate) / 1000;
    state.lastUpdate = now;
    if (dt > 0) earn(calculateProduction().mul(dt));
    return dt > 0 ? dt : 0;
}

function gameLoop() {
    const dt = tick();

    // 自動合成は経過時間で数える。裏に回っていた分もまとめて進める（上限あり）
    if (state.autoFusionEnabled && autoFusionUnlocked()) {
        autoFusionTimer += Math.min(dt, CATCHUP_MAX_SEC);
        let fused = false;
        while (autoFusionTimer >= AUTO_FUSION_INTERVAL) {
            autoFusionTimer -= AUTO_FUSION_INTERVAL;
            if (!runAutoFusion()) { autoFusionTimer = 0; break; }
            fused = true;
        }
        if (fused) render();
    } else {
        autoFusionTimer = 0;
    }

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
    invalidateProduction();
    showTraitDetails(null);
}

function handlePrestige() {
    tick();
    const r = prestigeReward();
    if (r.lt(1)) return;
    if (!confirm(`【世界再構築】を執行しますか？\n獲得エッセンス: ${formatNum(r)}`)) return;
    state.prestigePoints = state.prestigePoints.add(r);
    state.stats.prestigeCount++;
    resetRun();
    saveGame(); render();
}

function handleTranscendence() {
    tick();
    const r = transcendReward();
    if (r.lt(1)) return;
    if (!confirm(`【法則改変】を執行しますか？\n昇華エッセンスも失われます。\n獲得する超越の欠片: ${formatNum(r)}`)) return;
    state.transcendencePoints = state.transcendencePoints.add(r);
    state.prestigePoints = D(0);
    state.stats.transcendCount++;
    resetRun();
    saveGame(); render();
}

// --- 初期化 ---

function init() {
    loadGame();
    if (window.fillIcons) fillIcons();

    const core = $('core-hub');
    core.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        earn(getClickValue());
        state.totalClicks++;
        const r = document.createElement('div');
        r.className = 'click-ripple'; r.style.left = `${e.clientX}px`; r.style.top = `${e.clientY}px`;
        document.body.appendChild(r); setTimeout(() => r.remove(), 600);
    });
    core.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!e.repeat) { earn(getClickValue()); state.totalClicks++; } }
    });
    core.addEventListener('contextmenu', (e) => e.preventDefault());

    const handlers = {
        'buy-card-btn': handleBuyCard,
        'buy-special-btn': handleBuySpecialCard,
        'fuse-btn': handleFusion,
        'prestige-btn': handlePrestige,
        'transcendence-btn': handleTranscendence,
        'save-btn': () => saveGame(true),
        'reset-btn': hardReset,
        'notation-btn': () => {
            state.notation = state.notation === 'suffix' ? 'sci' : 'suffix';
            saveGame(); render();
        }
    };
    Object.entries(handlers).forEach(([id, handler]) => {
        const el = $(id);
        if (el) el.addEventListener('click', handler);
    });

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

    render();
    requestAnimationFrame(gameLoop);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
