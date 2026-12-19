// セーブを消えにくくする保存の仕組み。
// - localStorage（主）と IndexedDB（副）の2か所に同じセーブを書く。読むときは主を先に見て、無い・壊れているときだけ副や予備から戻す
// - 5分おきに予備を3世代残す（主・副の両方に）。版が上がったときは、上がる前のセーブを別に残す
// - navigator.storage.persist() で、容量が足りないときにブラウザが勝手に消さないよう頼む
// - 書き出し・読み込み用の文字列（セーブコード）を作る・読む
// ブラウザの設定で「サイトのデータ」を消すと、どちらの保存先も消える。それに備えるのが書き出し。
(function () {
  'use strict';

  const MAIN_KEY = 'FUSION_CORE_SAVE_DATA_v5.1';
  const BACKUP_KEYS = ['FUSION_CORE_SAVE_DATA_v5.1_bak1', 'FUSION_CORE_SAVE_DATA_v5.1_bak2', 'FUSION_CORE_SAVE_DATA_v5.1_bak3'];
  const PREUPDATE_KEY = 'FUSION_CORE_SAVE_DATA_v5.1_preupdate';
  const CORRUPT_KEY = 'FUSION_CORE_SAVE_DATA_v5.1_corrupted';
  const BACKUP_TIME_KEY = 'FUSION_CORE_SAVE_DATA_v5.1_bak_at';
  const BACKUP_INTERVAL = 5 * 60 * 1000;
  const OLD_KEYS = ['FUSION_CORE_SAVE_DATA_v5', 'FUSION_CORE_SAVE_DATA_v4.1'];
  const DB_NAME = 'fusioncore';
  const STORE = 'saves';
  const CODE_PREFIX = 'FCORE1:';

  let dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      try {
        if (!('indexedDB' in window)) { resolve(null); return; }
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
        // 開けないまま止まる環境（プライベートモードなど）では、待たずに諦める
        setTimeout(() => resolve(null), 1500);
      } catch (e) {
        resolve(null);
      }
    });
    return dbPromise;
  }

  async function idbGet(key) {
    const db = await openDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
        req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
        req.onerror = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
  }

  async function idbSet(key, value) {
    const db = await openDb();
    if (!db) return;
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, key);
    } catch (e) { /* 副の保存先に書けなくても、主には書けている */ }
  }

  async function idbDelete(keys) {
    const db = await openDb();
    if (!db) return;
    try {
      const tx = db.transaction(STORE, 'readwrite');
      keys.forEach((k) => tx.objectStore(STORE).delete(k));
      await new Promise((r) => { tx.oncomplete = r; tx.onerror = r; tx.onabort = r; });
    } catch (e) { /* 消せなくても先へ進む */ }
  }

  function lsGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }

  function lsSet(key, value) {
    try { localStorage.setItem(key, value); return true; } catch (e) { return false; }
  }

  // セーブとして読めるか（JSON で、ゲームの中身がある）
  function isValid(raw) {
    if (!raw) return false;
    try {
      const o = JSON.parse(raw);
      // 足りない項目は読み込むときに初期値で補うので、エネルギーかコアの一覧があれば読めるものとする
      return !!(o && typeof o === 'object' && !Array.isArray(o) && (o.points !== undefined || Array.isArray(o.cards)));
    } catch (e) {
      return false;
    }
  }

  // 読み込み: 主 → 古い版の主 → 副 → 予備（新しい順）の順に、読めるものを返す
  // 返り値: { raw, source: 'main' | 'old' | 'idb' | 'backup' | 'none', corruptRaw }
  async function load() {
    const main = lsGet(MAIN_KEY);
    if (isValid(main)) return { raw: main, source: 'main', corruptRaw: null };
    const corruptRaw = main || null;
    if (!main) {
      for (const k of OLD_KEYS) {
        const o = lsGet(k);
        if (isValid(o)) return { raw: o, source: 'old', corruptRaw: null };
      }
    }
    const fromIdb = await idbGet(MAIN_KEY);
    if (isValid(fromIdb)) return { raw: fromIdb, source: 'idb', corruptRaw };
    for (const k of BACKUP_KEYS) {
      const b = lsGet(k);
      if (isValid(b)) return { raw: b, source: 'backup', corruptRaw };
      const bi = await idbGet(k);
      if (isValid(bi)) return { raw: bi, source: 'backup', corruptRaw };
    }
    return { raw: null, source: 'none', corruptRaw };
  }

  // 書き込み: 主と副へ。5分おきに予備を1世代ずらして残す
  function save(raw) {
    const ok = lsSet(MAIN_KEY, raw);
    idbSet(MAIN_KEY, raw);
    const now = Date.now();
    const last = Number(lsGet(BACKUP_TIME_KEY)) || 0;
    if (now - last >= BACKUP_INTERVAL) {
      for (let i = BACKUP_KEYS.length - 1; i > 0; i--) {
        const prev = lsGet(BACKUP_KEYS[i - 1]);
        if (prev) { lsSet(BACKUP_KEYS[i], prev); idbSet(BACKUP_KEYS[i], prev); }
      }
      lsSet(BACKUP_KEYS[0], raw);
      idbSet(BACKUP_KEYS[0], raw);
      lsSet(BACKUP_TIME_KEY, String(now));
    }
    return ok;
  }

  // 版が上がる前のセーブを別に残す
  function keepPreUpdate(raw) {
    lsSet(PREUPDATE_KEY, raw);
    idbSet(PREUPDATE_KEY, raw);
  }

  function keepCorrupt(raw) {
    if (raw) lsSet(CORRUPT_KEY, raw);
  }

  // 最初からやり直す: このゲームの保存だけを消す（同じ場所のほかのアプリの保存は消さない）
  async function clearAll() {
    const keys = [MAIN_KEY, ...BACKUP_KEYS, PREUPDATE_KEY, CORRUPT_KEY, BACKUP_TIME_KEY, ...OLD_KEYS];
    keys.forEach((k) => { try { localStorage.removeItem(k); } catch (e) { /* 先へ */ } });
    await idbDelete(keys);
  }

  // 容量が足りないときに消さないよう、ブラウザに頼む（受け付けられたかを返す）
  async function requestPersist() {
    try {
      if (!navigator.storage || !navigator.storage.persist) return false;
      if (navigator.storage.persisted && await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    } catch (e) {
      return false;
    }
  }

  // セーブコード: 「FCORE1:」のあとに、セーブ（UTF-8）を Base64 にしたもの
  function toCode(raw) {
    const bytes = new TextEncoder().encode(raw);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return CODE_PREFIX + btoa(bin);
  }

  // セーブコード（または書き出したファイルの中身）から、セーブを取り出す。読めなければ null
  function fromCode(text) {
    try {
      const t = String(text || '').trim().replace(/\s+/g, '');
      const body = t.startsWith(CODE_PREFIX) ? t.slice(CODE_PREFIX.length) : t;
      const bin = atob(body);
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      const raw = new TextDecoder().decode(bytes);
      return isValid(raw) ? raw : null;
    } catch (e) {
      return null;
    }
  }

  window.SaveStore = { load, save, keepPreUpdate, keepCorrupt, clearAll, requestPersist, toCode, fromCode, isValid, MAIN_KEY, BACKUP_KEYS, PREUPDATE_KEY, CORRUPT_KEY };
})();
