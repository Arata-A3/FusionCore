// --- 定数・設定 (数値詳細化) ---

const ELEMENTS = {
    NORMAL: 'normal',
    FIRE: 'fire',
    WATER: 'water',
    EARTH: 'earth',
    WIND: 'wind',
    ALL: 'all'
};

const ELEMENT_INFO = {
    [ELEMENTS.NORMAL]: { name: '無', color: '#ffffff', icon: 'zap' },
    [ELEMENTS.FIRE]: { name: '火', color: '#ff4d4d', icon: 'flame', desc: '基礎生産量 +5 / 個' },
    [ELEMENTS.WATER]: { name: '水', color: '#4d94ff', icon: 'droplet', desc: '共鳴ボーナス係数 x1.2 / 個' },
    [ELEMENTS.EARTH]: { name: '地', color: '#bf9b30', icon: 'mountain', desc: '等級ボーナス上昇率 +10% (通常20%→30%)' },
    [ELEMENTS.WIND]: { name: '風', color: '#4dff94', icon: 'wind', desc: '潜在能力「加速」の基底倍率 x1.3' },
    [ELEMENTS.ALL]: {
        name: '極', color: '#f472b6', icon: 'crown',
        desc: '全属性の完全上位互換 (火+50, 水x2.0, 地+50%, 風x2.0)'
    }
};

const POTENTIALS = {
    SPEED: { name: '加速', baseDesc: '生産効率 x1.5 / Lv', icon: 'zap-fast', calc: (lv) => Math.pow(1.5, Number(lv) || 0) },
    POWER: { name: '剛力', baseDesc: '生産量 +10 (固定値) / Lv', icon: 'shield-plus', calc: (lv) => (Number(lv) || 0) * 10 },
    LUCKY: { name: '強運', baseDesc: '合成時の等級上昇量 +1 / Lv', icon: 'clover', calc: (lv) => (Number(lv) || 0) },
    SHINY: { name: '輝光', baseDesc: '最終出力 x2.0 / Lv', icon: 'sparkles', calc: (lv) => Math.pow(2, Number(lv) || 0) }
};

// --- ゲーム状態 ---

const INITIAL_STATE = {
    points: 0,
    cards: [],
    selectedCardIds: [],
    cardBuyCost: 10, // 100から引き下げ
    specialCardBuyCost: 10000,
    prestigePoints: 0,
    transcendencePoints: 0,
    totalClicks: 0,
    lastUpdate: Date.now(),
    autoFusionEnabled: false, // 自動合成フラグ
    stats: {
        totalPointsEarned: 0,
        fusionsPerformed: 0,
        prestigeCount: 0
    }
};

let state = JSON.parse(JSON.stringify(INITIAL_STATE));

const SAVE_KEY = 'FUSION_CORE_SAVE_DATA_v5.1';

// --- ヘルパー: 数値の正常化 & フォーマット ---
function safeNum(val, def = 0) {
    const n = Number(val);
    return (isNaN(n) || !isFinite(n)) ? def : n;
}

function formatNum(val) {
    const n = safeNum(val);
    if (n >= 1e6) {
        return n.toExponential(2).replace(/\+/, "");
    }
    return Math.floor(n).toLocaleString();
}

// --- セーブ・ロード・リセット ---

function saveGame() {
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
    showSaveIndicator();
}

function loadGame() {
    const keys = [SAVE_KEY, 'FUSION_CORE_SAVE_DATA_v5', 'FUSION_CORE_SAVE_DATA_v4.1'];
    let savedData = null;
    for (const k of keys) {
        const data = localStorage.getItem(k);
        if (data) {
            try { savedData = JSON.parse(data); if (savedData) break; } catch (e) { }
        }
    }

    if (savedData) {
        state.points = safeNum(savedData.points, 0);
        state.cardBuyCost = safeNum(savedData.cardBuyCost, 10);
        state.specialCardBuyCost = safeNum(savedData.specialCardBuyCost, 10000);
        state.prestigePoints = safeNum(savedData.prestigePoints, 0);
        state.transcendencePoints = safeNum(savedData.transcendencePoints, 0);
        state.totalClicks = safeNum(savedData.totalClicks, 0);
        state.autoFusionEnabled = !!savedData.autoFusionEnabled;

        if (savedData.stats) {
            state.stats.totalPointsEarned = safeNum(savedData.stats.totalPointsEarned, state.points);
            state.stats.fusionsPerformed = safeNum(savedData.stats.fusionsPerformed, 0);
            state.stats.prestigeCount = safeNum(savedData.stats.prestigeCount, 0);
        }

        if (Array.isArray(savedData.cards)) {
            state.cards = savedData.cards.map(c => {
                c.level = safeNum(c.level, 1);
                c.baseProduction = safeNum(c.baseProduction, 1);
                c.traits = c.traits || {};
                const cleanTraits = {};
                Object.entries(c.traits).forEach(([k, v]) => {
                    const key = k.replace('POTENTIAL_', '');
                    cleanTraits[key] = safeNum(v, 0);
                });
                c.traits = cleanTraits;

                // 属性情報の補完（レンダリングエラー防止）
                if (!c.elements || !Array.isArray(c.elements) || c.elements.length === 0) {
                    c.elements = [ELEMENTS.NORMAL];
                }
                return c;
            });
        }
        state.selectedCardIds = []; // ロード時は選択状態をリセット
    }
}

function hardReset() {
    if (confirm("【警告】すべてのセーブデータを消去し、最初からやり直しますか？\nこの操作は取り消せません。")) {
        localStorage.clear();
        state = JSON.parse(JSON.stringify(INITIAL_STATE));
        location.reload();
    }
}

function showSaveIndicator() {
    const indicator = document.getElementById('save-indicator');
    if (indicator) {
        indicator.textContent = '同期完了';
        indicator.classList.add('visible');
        setTimeout(() => indicator.classList.remove('visible'), 2000);
    }
}

// --- コアロジック ---

function getClickValue() {
    let val = 1 + (safeNum(state.prestigePoints) * 10);
    if (state.transcendencePoints > 0) val *= Math.pow(10, state.transcendencePoints);
    return val;
}

function calculateProduction() {
    let baseTotal = 0;
    let globalMult = 1.0 + (safeNum(state.prestigePoints) * 0.2);

    state.cards.forEach(card => {
        const elements = card.elements || [ELEMENTS.NORMAL];
        const isAll = elements.length >= 4;

        let fireBonus = elements.includes(ELEMENTS.FIRE) ? 5 : 0;
        let waterBoost = elements.includes(ELEMENTS.WATER) ? 1.2 : 1.0;
        let earthBoost = elements.includes(ELEMENTS.EARTH) ? 0.3 : 0.2;
        let windBoost = elements.includes(ELEMENTS.WIND) ? 1.3 : 1.0;

        if (isAll) { fireBonus = 50; waterBoost = 2.0; earthBoost = 0.5; windBoost = 2.0; }

        const levelBonusMult = 1 + (safeNum(card.level, 1) - 1) * earthBoost;
        let cardOutput = (safeNum(card.baseProduction, 1) + fireBonus) * levelBonusMult;

        let cardMult = 1.0;
        const traits = card.traits || {};

        if (traits.POWER) cardOutput += POTENTIALS.POWER.calc(traits.POWER);
        if (traits.SPEED) cardMult *= Math.pow(1.5 * windBoost, safeNum(traits.SPEED));
        if (traits.SHINY) cardMult *= POTENTIALS.SHINY.calc(traits.SHINY);

        baseTotal += (cardOutput * cardMult);
        if (elements.includes(ELEMENTS.WATER)) globalMult *= waterBoost;
    });

    const typeCounts = { [ELEMENTS.NORMAL]: 0, [ELEMENTS.FIRE]: 0, [ELEMENTS.WATER]: 0, [ELEMENTS.EARTH]: 0, [ELEMENTS.WIND]: 0 };
    state.cards.forEach(c => {
        (c.elements || [ELEMENTS.NORMAL]).forEach(e => { if (typeCounts[e] !== undefined) typeCounts[e]++; });
    });
    Object.entries(typeCounts).forEach(([type, count]) => {
        if (count >= 3 && type !== ELEMENTS.NORMAL) globalMult *= (1 + (count * 0.1));
    });

    if (state.transcendencePoints > 0) globalMult *= Math.pow(100, state.transcendencePoints);

    return safeNum(baseTotal * globalMult, 0);
}

function handleFusion() {
    if (state.selectedCardIds.length !== 2) return;
    const cardA = state.cards.find(c => c.id === state.selectedCardIds[0]);
    const cardB = state.cards.find(c => c.id === state.selectedCardIds[1]);
    if (!cardA || !cardB) {
        state.selectedCardIds = [];
        render();
        return;
    }

    fuseTwoCards(cardA, cardB);
    state.selectedCardIds = [];
    render();
}

function fuseTwoCards(cardA, cardB) {
    const newElements = mixElements(cardA.elements || [ELEMENTS.NORMAL], cardB.elements || [ELEMENTS.NORMAL]);
    let newLevel = Math.max(safeNum(cardA.level, 1), safeNum(cardB.level, 1)) + 1;
    let newTraits = {};
    const allKeys = new Set([...Object.keys(cardA.traits || {}), ...Object.keys(cardB.traits || {})]);

    allKeys.forEach(k => {
        const la = safeNum((cardA.traits || {})[k]);
        const lb = safeNum((cardB.traits || {})[k]);
        if (la > 0 && lb > 0 && la === lb) newTraits[k] = la + 1;
        else newTraits[k] = Math.max(la, lb);
    });
    newLevel += safeNum(newTraits.LUCKY);

    const fused = {
        id: crypto.randomUUID(),
        elements: newElements,
        level: newLevel,
        baseProduction: Math.floor((safeNum(cardA.baseProduction, 1) + safeNum(cardB.baseProduction, 1)) * 2.0),
        traits: newTraits
    };

    state.cards = state.cards.filter(c => c.id !== cardA.id && c.id !== cardB.id);
    state.cards.push(fused);
    state.stats.fusionsPerformed++;
}

function mixElements(elA, elB) {
    const fa = elA.filter(e => e !== ELEMENTS.NORMAL);
    const fb = elB.filter(e => e !== ELEMENTS.NORMAL);
    if (fa.length === 0 && fb.length === 0) return [ELEMENTS.NORMAL];
    const combined = Array.from(new Set([...fa, ...fb]));
    if (combined.length >= 4) return [ELEMENTS.FIRE, ELEMENTS.WATER, ELEMENTS.EARTH, ELEMENTS.WIND];
    return combined;
}

function runAutoFusion() {
    if (!state.autoFusionEnabled || state.cards.length < 5) return;
    // 優先度: レベルの低いもの同士、かつ属性が少ないもの同士
    const sorted = [...state.cards].sort((a, b) => {
        const scoreA = a.level + (a.elements.length * 10);
        const scoreB = b.level + (b.elements.length * 10);
        return scoreA - scoreB;
    });

    // 最もスコアの低い2枚を合成
    fuseTwoCards(sorted[0], sorted[1]);
    render();
}

// --- ショップハンドラー ---

function handleBuyCard() {
    if (state.points < state.cardBuyCost) return;
    state.points -= state.cardBuyCost;

    let t = {};
    if (Math.random() > 0.95) t[Object.keys(POTENTIALS)[Math.floor(Math.random() * 4)]] = 1;
    const pool = [ELEMENTS.FIRE, ELEMENTS.WATER, ELEMENTS.EARTH, ELEMENTS.WIND];
    const elements = Math.random() > 0.85 ? [pool[Math.floor(Math.random() * 4)]] : [ELEMENTS.NORMAL];

    state.cards.push({ id: crypto.randomUUID(), elements, level: 1, baseProduction: 10, traits: t });
    state.cardBuyCost *= 1.6; // 加速度的な上昇
    render();
}

function handleBuySpecialCard() {
    if (state.points < state.specialCardBuyCost) return;
    state.points -= state.specialCardBuyCost;

    const t = { [Object.keys(POTENTIALS)[Math.floor(Math.random() * 4)]]: Math.floor(Math.random() * 4) + 2 };
    const pool = [ELEMENTS.FIRE, ELEMENTS.WATER, ELEMENTS.EARTH, ELEMENTS.WIND];
    state.cards.push({ id: crypto.randomUUID(), elements: [pool[Math.floor(Math.random() * 4)]], level: 10, baseProduction: 300, traits: t });
    state.specialCardBuyCost *= 2.0;
    render();
}

// --- DOM・UI ---

const pointsDisplay = document.getElementById('points-display');
const rateDisplay = document.getElementById('rate-display');
const essenceDisplay = document.getElementById('essence-display');
const voidDisplay = document.getElementById('void-display');
const cardInventory = document.getElementById('card-inventory');
const buyCostDisplay = document.getElementById('buy-cost-display');
const specialBuyCostDisplay = document.getElementById('special-buy-cost-display');

function render() {
    if (pointsDisplay) pointsDisplay.textContent = formatNum(state.points);
    if (rateDisplay) rateDisplay.textContent = formatNum(calculateProduction());

    // 通貨表示制御
    const eCount = document.getElementById('essence-counter');
    if (eCount) {
        if (state.prestigePoints > 0) {
            eCount.classList.remove('hidden');
            if (essenceDisplay) essenceDisplay.textContent = formatNum(state.prestigePoints);
        } else eCount.classList.add('hidden');
    }
    const vCount = document.getElementById('void-counter');
    if (vCount) {
        if (state.transcendencePoints > 0) {
            vCount.classList.remove('hidden');
            if (voidDisplay) voidDisplay.textContent = formatNum(state.transcendencePoints);
        } else vCount.classList.add('hidden');
    }

    // 自動合成スイッチ制御
    const autoCont = document.getElementById('auto-fusion-container');
    if (autoCont) {
        if (state.prestigePoints > 0) autoCont.classList.remove('hidden');
        else autoCont.classList.add('hidden');
    }
    const autoCheck = document.getElementById('auto-fusion-checkbox');
    if (autoCheck) autoCheck.checked = !!state.autoFusionEnabled;

    if (buyCostDisplay) buyCostDisplay.textContent = formatNum(state.cardBuyCost);
    if (specialBuyCostDisplay) specialBuyCostDisplay.textContent = formatNum(state.specialCardBuyCost);

    if (cardInventory) {
        cardInventory.innerHTML = '';
        state.cards.forEach(card => {
            const isSel = (state.selectedCardIds || []).includes(card.id);
            const el = document.createElement('div');
            el.className = `game-card ${isSel ? 'selected' : ''}`;
            const theme = ELEMENT_INFO[card.elements.length >= 4 ? ELEMENTS.ALL : (card.elements[0] || ELEMENTS.NORMAL)];
            let traitsHtml = Object.entries(card.traits || {}).filter(([k, v]) => v > 0).map(([k, v]) => `<div class="trait-badge">${v}</div>`).join('');
            el.innerHTML = `
                <div class="card-header"><div class="card-level">L${card.level}</div><div class="card-traits">${traitsHtml}</div></div>
                <div class="card-type" style="color: ${theme.color}">${card.elements.map(e => (ELEMENT_INFO[e] || { name: '?' }).name).join('･')}</div>
                <div class="card-icon" style="color: ${theme.color}"><i data-lucide="${theme.icon}"></i></div>
                <div class="card-production"><span>基礎</span><span>${formatNum(card.baseProduction)}/s</span></div>
            `;
            el.onclick = () => handleSelectCard(card.id);
            el.onmouseenter = () => showTraitDetails(card);
            cardInventory.appendChild(el);
        });
    }
    updateSlot(document.getElementById('slot-a'), state.selectedCardIds[0]);
    updateSlot(document.getElementById('slot-b'), state.selectedCardIds[1]);
    if (window.lucide) lucide.createIcons();
}

function showTraitDetails(card) {
    if (!card) {
        document.getElementById('trait-details').innerHTML = '<p class="description-placeholder">コア解析待機中...</p>';
        return;
    }
    const isAll = card.elements.length >= 4;
    const earthBoost = isAll ? 0.5 : (card.elements.includes(ELEMENTS.EARTH) ? 0.3 : 0.2);
    let html = `<div class="trait-desc-item"><span class="trait-desc-title">品質 (等級 ${card.level})</span><span class="trait-desc-body">ボーナス: <b>x${(1 + (card.level - 1) * earthBoost).toFixed(2)}</b></span></div>`;
    card.elements.forEach(e => {
        if (e !== ELEMENTS.NORMAL) html += `<div class="trait-desc-item"><span class="trait-desc-title" style="color: ${ELEMENT_INFO[e].color}">${ELEMENT_INFO[e].name}</span><span class="trait-desc-body">${ELEMENT_INFO[e].desc}</span></div>`;
    });
    Object.entries(card.traits).forEach(([k, v]) => {
        if (v > 0) {
            const wind = isAll ? 2.0 : (card.elements.includes(ELEMENTS.WIND) ? 1.3 : 1.0);
            const info = POTENTIALS[k] || { name: k, baseDesc: '', calc: (v) => v };
            let valStr = "";

            if (k === 'SPEED') {
                valStr = `x${Math.pow(1.5 * wind, v).toPrecision(3)} (生産速度)`;
            } else if (k === 'POWER') {
                valStr = `+${formatNum(info.calc(v))} (基礎生産加算)`;
            } else if (k === 'LUCKY') {
                valStr = `+${v} (合成時等級ボーナス)`;
            } else if (k === 'SHINY') {
                valStr = `x${info.calc(v).toExponential(2)} (最終出力倍率)`;
            } else {
                valStr = formatNum(info.calc(v));
            }

            html += `<div class="trait-desc-item"><span class="trait-desc-title">${info.name} Lv.${v}</span><span class="trait-desc-body">解析結果: <b>${valStr}</b></span></div>`;
        }
    });
    document.getElementById('trait-details').innerHTML = html;
}

function updateSlot(el, id) {
    if (!el) return;
    const c = state.cards.find(x => x.id === id);
    if (!c) { el.innerHTML = ''; el.style.borderColor = ''; el.style.backgroundColor = ''; return; }
    const theme = ELEMENT_INFO[c.elements.length >= 4 ? ELEMENTS.ALL : (c.elements[0] || ELEMENTS.NORMAL)];
    el.innerHTML = `<i data-lucide="${theme.icon}" style="color: ${theme.color}; scale: 1.2;"></i>`;
    el.style.borderColor = theme.color;
    el.style.backgroundColor = `${theme.color}22`;
}

function handleSelectCard(id) {
    if ((state.selectedCardIds || []).includes(id)) state.selectedCardIds = state.selectedCardIds.filter(i => i !== id);
    else {
        if (!state.selectedCardIds) state.selectedCardIds = [];
        if (state.selectedCardIds.length < 2) state.selectedCardIds.push(id);
        else state.selectedCardIds[1] = id;
    }
    render();
}

const buyCardBtn = document.getElementById('buy-card-btn');
const buySpecialBtn = document.getElementById('buy-special-btn');
const fuseBtn = document.getElementById('fuse-btn');

function gameLoop() {
    const now = Date.now();
    const dt = (now - state.lastUpdate) / 1000;
    state.lastUpdate = now;
    // 別のタブや最小化で止まっていた間の分も、戻ったときにまとめて進める（このページを開いている間だけ）
    if (dt > 0) {
        const rate = calculateProduction();
        state.points += rate * dt;
        state.stats.totalPointsEarned += rate * dt;
    }
    if (pointsDisplay) pointsDisplay.textContent = formatNum(state.points);
    if (rateDisplay) rateDisplay.textContent = formatNum(calculateProduction());

    // ボタンの有効/無効制御
    if (buyCardBtn) buyCardBtn.disabled = state.points < state.cardBuyCost;
    if (buySpecialBtn) buySpecialBtn.disabled = state.points < state.specialCardBuyCost;
    if (fuseBtn) fuseBtn.disabled = (state.selectedCardIds || []).length !== 2;

    // 自動合成の実行判定（約3秒に1回）
    if (state.autoFusionEnabled && Math.random() > 0.99) runAutoFusion();

    const pr = Math.floor(Math.sqrt(state.points / 10000));
    const pBtn = document.getElementById('prestige-btn');
    if (pBtn) {
        const pVal = document.getElementById('prestige-reward-val');
        if (pVal) pVal.textContent = formatNum(pr);
        pBtn.disabled = pr < 1;
    }

    // セクションのロック解除
    const altar = document.getElementById('altar-section');
    if (altar && (state.points > 1000 || state.prestigePoints > 0)) altar.classList.remove('locked');
    const voidGate = document.getElementById('void-section');
    if (voidGate && (state.prestigePoints >= 1000 || state.transcendencePoints > 0)) voidGate.classList.remove('locked');

    requestAnimationFrame(gameLoop);
}

// --- プレステージロジック ---

function handlePrestige() {
    const r = Math.floor(Math.sqrt(safeNum(state.points) / 10000));
    if (r < 1) return;
    if (confirm(`【世界再構築】を執行しますか？\n獲得エッセンス: ${formatNum(r)}`)) {
        state.prestigePoints += r;
        state.points = 0; state.cards = []; state.selectedCardIds = []; state.cardBuyCost = 10;
        saveGame(); render();
    }
}

function handleTranscendence() {
    const r = Math.floor(Math.sqrt(safeNum(state.prestigePoints) / 1000));
    if (r < 1) return;
    if (confirm(`【法則改変】を執行しますか？\n獲得超越の欠片: ${formatNum(r)}`)) {
        state.transcendencePoints += r;
        state.prestigePoints = 0; state.points = 0; state.cards = []; state.cardBuyCost = 10;
        saveGame(); render();
    }
}

// --- 初期化 & イベントリスナー ---

function init() {
    loadGame();

    const elements = {
        'core-hub': (e) => {
            state.points += getClickValue();
            const r = document.createElement('div');
            r.className = 'click-ripple'; r.style.left = `${e.clientX}px`; r.style.top = `${e.clientY}px`;
            document.body.appendChild(r); setTimeout(() => r.remove(), 600);
        },
        'buy-card-btn': handleBuyCard,
        'buy-special-btn': handleBuySpecialCard,
        'fuse-btn': handleFusion,
        'prestige-btn': handlePrestige,
        'transcendence-btn': handleTranscendence,
        'save-btn': saveGame,
        'reset-btn': hardReset
    };

    Object.entries(elements).forEach(([id, handler]) => {
        const el = document.getElementById(id);
        if (el) el.onclick = handler;
    });

    const autoCheck = document.getElementById('auto-fusion-checkbox');
    if (autoCheck) {
        autoCheck.onchange = (e) => {
            state.autoFusionEnabled = e.target.checked;
            saveGame();
        };
    }

    render();
    gameLoop();
}

// DOM構築後に実行
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}

setInterval(saveGame, 30000);
