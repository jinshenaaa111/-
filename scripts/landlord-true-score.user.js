// ==UserScript==
// @name         斗地主真实匹配分角标
// @namespace    jinnangmiaoji.landlord-true-score
// @author       沉沦
// @version      1.1.40
// @updateURL    https://ghfast.top/https://raw.githubusercontent.com/jinshenaaa111/-/main/scripts/landlord-true-score.user.js
// @downloadURL  https://ghfast.top/https://raw.githubusercontent.com/jinshenaaa111/-/main/scripts/landlord-true-score.user.js
// @description  内置 2026年11月斗地主胜率表（支持切换普通班国护+ / 尖子班前500 / 普通班120+），展示真实匹配分、权重与胜率，支持排序、身份学习、将池分数权重统计与方案级对手均分统计
// @match        https://web.sanguosha.com/10/pc/*
// @match        *://web.sanguosha.com/10/pc/*
// @match        https://web.sanguosha.com/*
// @match        *://*.sanguosha.com/*
// @grant        GM_getValue
// @grant        GM_setValue
// @run-at       document-idle
// ==/UserScript==

(() => {
  'use strict';

  if (window.__JND_LANDLORD_TRUE_SCORE_LOADED) return;
  window.__JND_LANDLORD_TRUE_SCORE_LOADED = true;

  const DB_NAME = 'jnd-stargazer-v1';
  const DB_STORE = 'state';
  const STORAGE_KEY_ENABLED = 'ddz_true_score_enabled';
  const STORAGE_KEY_ONLY_DIFF = 'ddz_true_score_only_diff';
  const STORAGE_KEY_SORT_MODE = 'ddz_true_score_sort_mode';
  const STORAGE_KEY_OWNED_FIRST = 'ddz_true_score_owned_first';
  const STORAGE_KEY_SHOW_WINRATE = 'ddz_true_score_show_winrate';
  const STORAGE_KEY_SHOW_PROB = 'ddz_true_score_show_prob';
  const STORAGE_KEY_WINRATE_TIER = 'ddz_true_score_winrate_tier';
  const STORAGE_KEY_LEARNED_ROLES = 'ddz_true_score_learned_roles_v1';
  const STORAGE_KEY_POOL_SNAPSHOT = 'ddz_true_score_pool_snapshot_v1';
  const STORAGE_KEY_OPPONENT_STATS = 'ddz_true_score_opponent_stats_v1';
  const STORAGE_KEY_OPPONENT_STATS_BY_PLAN = 'ddz_true_score_opponent_stats_by_plan_v1';
  const TAG_PREFIX = '__jnd_ddz_score_badge__';
  const WINRATE_TAG_PREFIX = '__jnd_ddz_winrate_badge__';
  const PROB_TAG_PREFIX = '__jnd_ddz_prob_badge__';
  const STAGE_OVERLAY_NAME = '__jnd_ddz_stage_overlay__';
  const SCAN_INTERVAL_MS = 350;
  const SCAN_INTERVAL_IDLE_MS = 1800;
  const SCAN_INTERVAL_BATTLE_DONE_MS = 2600;
  const STORAGE_KEY_PANEL_POS = 'ddz_true_score_panel_pos_v1';

  const state = {
    enabled: safeGetBool(STORAGE_KEY_ENABLED, true),
    onlyDiff: safeGetBool(STORAGE_KEY_ONLY_DIFF, false),
    sortMode: safeGetStr(STORAGE_KEY_SORT_MODE, 'none'), // 'none' | 'desc' | 'asc' | 'landlord_desc' | 'landlord_asc' | 'farmer_desc' | 'farmer_asc' | 'prob_desc' | 'prob_asc'
    ownedFirst: safeGetBool(STORAGE_KEY_OWNED_FIRST, true), // 未拥有武将沉底
    showWinrate: safeGetBool(STORAGE_KEY_SHOW_WINRATE, true),
    winrateTier: safeGetStr(STORAGE_KEY_WINRATE_TIER, 'normal'), // 'normal' | 'elite' | 'normal120' // 卡片右下角/下方显示全服胜率
    showProb: safeGetBool(STORAGE_KEY_SHOW_PROB, true), // 禁将卡片左上角显示 FightLandlordProb 权重
    byId: new Map(),      // generalId -> { id, name, rawName, canonicalName, displayScore, matchScore1, matchScore2, matchScore, scoreDiffers }
    byName: new Map(),    // normalized name -> best entry (规范名优先，裸名仅做非冲突兜底)
    byNameAll: new Map(), // normalized name -> entry[] (保留全部重名候选供消歧)
    winrateById: new Map(), // generalId -> { landlordRate, farmerRate, pos2Rate, pos3Rate, rows }
    probById: new Map(),  // generalId -> { prob: number, raw: string } (AthleticGeneralConf.FightLandlordProb)
    probMax: 0,
    probLoading: false,
    probLastTryAt: 0,
    probError: '',
    winrateTotalGames: 0,
    builtinNov2026Matched: 0,
    detectedRole: 'auto', // 'landlord' | 'farmer' | 'auto'（选将/对局阶段识别到的当前身份）
    roleSource: '',       // 识别来源说明
    inBattle: false,      // 是否处于正式对局牌桌中
    battleMode: 'unknown', // 'ddz' | 'non_ddz' | 'unknown'（当前牌桌是否为斗地主模式）
    battleModeReason: '',  // 模式判定依据
    battleRoleLearned: false, // 本局进游戏选完后是否已完成身份学习
    battleSeatRef: null,  // 当前对局缓存的自己座位节点引用，避免对局中反复全量遍历 Laya 舞台树
    lastBattleScanAt: 0,
    learnedRoles: safeGetJson(STORAGE_KEY_LEARNED_ROLES, {
      propValues: {},     // `${key}=${val}` -> { landlord: n, farmer: n }
      skinTokens: {},     // token -> { landlord: n, farmer: n }
      history: { landlord: 0, farmer: 0 },
    }),
    poolSnapshot: safeGetJson(STORAGE_KEY_POOL_SNAPSHOT, null),
    opponentStats: safeGetJson(STORAGE_KEY_OPPONENT_STATS, null),
    opponentStatsByPlan: safeGetJson(STORAGE_KEY_OPPONENT_STATS_BY_PLAN, {}),
    battleRecordedSig: '',
    lastRecordedMatchSig: '',
    lastRecordedMatchAt: 0,
    battleMissingSeatCount: 0,
    lastPoolSyncAt: 0,
    activeTab: 'settings', // 'settings' | 'pool' | 'opponents'
    loadedAt: 0,
    sourceKey: '',
    lastError: '',
    matchedCards: 0,
    lastSortedCount: 0,
    lastProbeInfo: null,
    panelOpen: false,
  };

  function safeGetJson(key, fallback) {
    try {
      const raw = safeGetStr(key, '');
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function safeSetJson(key, val) {
    try {
      safeSetStr(key, JSON.stringify(val));
    } catch (_) {}
  }

  function safeGetStr(key, fallback) {
    try {
      if (typeof GM_getValue === 'function') {
        const v = GM_getValue(key, fallback);
        return typeof v === 'string' ? v : fallback;
      }
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : raw;
    } catch (_) {
      return fallback;
    }
  }

  function safeSetStr(key, val) {
    try {
      if (typeof GM_setValue === 'function') GM_setValue(key, String(val));
      else localStorage.setItem(key, String(val));
    } catch (_) {}
  }

  function safeGetBool(key, fallback) {
    try {
      if (typeof GM_getValue === 'function') {
        const v = GM_getValue(key, fallback);
        return typeof v === 'boolean' ? v : fallback;
      }
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : raw === '1';
    } catch (_) {
      return fallback;
    }
  }

  function safeSetBool(key, val) {
    try {
      if (typeof GM_setValue === 'function') GM_setValue(key, Boolean(val));
      else localStorage.setItem(key, val ? '1' : '0');
    } catch (_) {}
  }

  function normalizeName(s) {
    return String(s || '')
      .replace(/<[^>]*>/g, '')
      .replace(/[\s·・•\-_（）()【】\[\]]+/g, '')
      .trim()
      .toUpperCase();
  }

  function cleanConfigText(s) {
    return String(s == null ? '' : s)
      .replace(/<[^>]*>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const NAME_PREFIX_RE = /^(?:界SP|SP|界|神|谋|星|威|乐|武|文|族|势|友|玄|幻|魔|旧|老|新|一测|二测|三测|四测)/i;

  function hasNamePrefix(name) {
    return NAME_PREFIX_RE.test(String(name || '').trim());
  }

  function isTrialOrTestName(name) {
    return /(?:体验|测试|试玩|试用)/.test(String(name || ''));
  }

  // 解析观星快照的 aliases（格式为 `${rawName} ${canonicalName}`）及 entry.name/rawName，提取规范名与裸名
  function extractCanonicalAndRawNames(r) {
    const rawFromField = cleanConfigText(r.rawName || '');
    const nameFromField = cleanConfigText(r.name || '');
    const aliasTokens = typeof r.aliases === 'string'
      ? r.aliases.split(/\s+/).map(cleanConfigText).filter(Boolean)
      : [];
    const aliasRaw = aliasTokens.length >= 1 ? aliasTokens[0] : '';
    const aliasCanonical = aliasTokens.length >= 2 ? aliasTokens[aliasTokens.length - 1] : (aliasTokens[0] || '');

    // 规范名优先级：带前缀（SP/界SP/界/谋/神等）的名称 > aliasCanonical > nameFromField > rawFromField
    // 观星 landlord 行里 name 来自 FightLandlordConfig.GeneralName（可能省略 SP/界 前缀），
    // 而 aliases 后半段来自 diSCArdzone（ItemName + NamePrefix）才包含完整 SP/界SP 规范名。
    let canonicalName = '';
    const candidates = [aliasCanonical, nameFromField, rawFromField].filter(Boolean);
    const prefixed = candidates.find(c => hasNamePrefix(c) && !/^未公开姓名/.test(c));
    if (prefixed) {
      canonicalName = prefixed;
    } else {
      canonicalName = candidates.find(c => !/^未公开姓名/.test(c)) || candidates[0] || '';
    }
    const rawName = rawFromField || aliasRaw || nameFromField || canonicalName;
    const altNames = [];
    for (const c of [nameFromField, aliasCanonical, rawFromField, aliasRaw]) {
      if (c && !/^未公开姓名/.test(c) && !altNames.includes(c)) altNames.push(c);
    }
    return { canonicalName, rawName, altNames };
  }

  // ---------- 1. 从 IndexedDB (jnd-stargazer-v1) 读取真实匹配分 ----------

  function isGzipBytes(u8) {
    return u8 && u8.length >= 2 && u8[0] === 0x1f && u8[1] === 0x8b;
  }

  async function gunzipToString(u8) {
    if (typeof DecompressionStream !== 'function') {
      throw new Error('当前环境不支持 DecompressionStream，无法解压观星快照');
    }
    const ds = new DecompressionStream('gzip');
    const stream = new Blob([u8]).stream().pipeThrough(ds);
    return await new Response(stream).text();
  }

  async function decodeSnapshotValue(raw) {
    if (!raw) return null;
    if (raw instanceof Uint8Array || ArrayBuffer.isView(raw) || raw instanceof ArrayBuffer) {
      const u8 = raw instanceof ArrayBuffer ? new Uint8Array(raw) : new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
      const text = isGzipBytes(u8) ? await gunzipToString(u8) : new TextDecoder('utf-8').decode(u8);
      return JSON.parse(text);
    }
    if (typeof raw === 'string') {
      try { return JSON.parse(raw); } catch (_) { return null; }
    }
    if (typeof raw === 'object') return raw;
    return null;
  }

  function findLandlordArray(obj, depth = 0, seen = new WeakSet()) {
    if (!obj || typeof obj !== 'object' || depth > 7) return null;
    if (seen.has(obj)) return null;
    seen.add(obj);

    if (Array.isArray(obj)) {
      if (obj.length >= 10 && obj[0] && typeof obj[0] === 'object' && ('matchScore' in obj[0] || 'displayScore' in obj[0]) && ('id' in obj[0])) {
        return obj;
      }
      return null;
    }

    if (Array.isArray(obj.landlord) && obj.landlord.length > 0) {
      const first = obj.landlord[0];
      if (first && typeof first === 'object' && ('matchScore' in first || 'displayScore' in first)) {
        return obj.landlord;
      }
    }

    const priorityKeys = ['generalIntelligence', 'intelligence', 'generalIntel', 'snapshot', 'report', 'data', 'payload'];
    for (const k of priorityKeys) {
      if (k in obj) {
        const hit = findLandlordArray(obj[k], depth + 1, seen);
        if (hit) return hit;
      }
    }
    for (const k of Object.keys(obj)) {
      if (priorityKeys.includes(k)) continue;
      const v = obj[k];
      if (v && typeof v === 'object') {
        const hit = findLandlordArray(v, depth + 1, seen);
        if (hit) return hit;
      }
    }
    return null;
  }

  function readAllStargazerEntries() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('IndexedDB 不可用'));
        return;
      }
      const req = indexedDB.open(DB_NAME);
      req.onerror = () => reject(req.error || new Error('打开观星数据库失败'));
      req.onupgradeneeded = () => {
        // 数据库尚不存在时避免新建空库破坏结构
        try { req.transaction && req.transaction.abort(); } catch (_) {}
      };
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          db.close();
          resolve([]);
          return;
        }
        const tx = db.transaction(DB_STORE, 'readonly');
        const store = tx.objectStore(DB_STORE);
        const out = [];
        const curReq = store.openCursor();
        curReq.onsuccess = () => {
          const cur = curReq.result;
          if (cur) {
            out.push({ key: String(cur.key), value: cur.value });
            cur.continue();
          } else {
            db.close();
            resolve(out);
          }
        };
        curReq.onerror = () => {
          db.close();
          reject(curReq.error || new Error('读取观星数据失败'));
        };
      };
    });
  }

  function pickPreferredNameEntry(list, targetNorm) {
    if (!Array.isArray(list) || list.length === 0) return null;
    if (list.length === 1) return list[0];
    // 重名消歧优先级：
    // 1) 规范名严格等于目标名（例如查「赵云」优先 canonicalName === '赵云'，避免被 canonicalName === 'SP赵云' 抢占）
    // 2) 非体验/测试版优先于体验/测试版（如 SP赵云 > SP赵云·体验）
    // 3) 较小的正式 GeneralID 优先（同规范名时老/正式 ID 优先于临时衍生 ID）
    const scored = list.map(item => {
      const cNorm = normalizeName(item.canonicalName || item.name);
      const exactCanonical = cNorm === targetNorm ? 1 : 0;
      const nonTrial = isTrialOrTestName(item.canonicalName || item.name) ? 0 : 1;
      return { item, exactCanonical, nonTrial };
    });
    scored.sort((a, b) => {
      if (b.exactCanonical !== a.exactCanonical) return b.exactCanonical - a.exactCanonical;
      if (b.nonTrial !== a.nonTrial) return b.nonTrial - a.nonTrial;
      return a.item.id - b.item.id;
    });
    return scored[0].item;
  }

  function indexLandlordRows(rows) {
    state.byId.clear();
    state.byName.clear();
    state.byNameAll.clear();

    const canonicalBucket = new Map(); // norm -> entry[]
    const fallbackBucket = new Map();  // norm -> entry[]

    for (const r of rows) {
      const id = Number(r.id);
      const displayScore = r.displayScore != null && Number.isFinite(Number(r.displayScore)) ? Number(r.displayScore) : null;
      const matchScore1 = r.matchScore1 != null && Number.isFinite(Number(r.matchScore1)) ? Number(r.matchScore1) : null;
      const matchScore2 = r.matchScore2 != null && Number.isFinite(Number(r.matchScore2)) ? Number(r.matchScore2) : null;
      const matchScore = r.matchScore != null && Number.isFinite(Number(r.matchScore))
        ? Number(r.matchScore)
        : (matchScore2 ?? matchScore1);
      if (!Number.isFinite(id) || id <= 0 || matchScore === null) continue;
      const { canonicalName, rawName, altNames } = extractCanonicalAndRawNames(r);
      const entry = {
        id,
        name: canonicalName || cleanConfigText(r.name || ''),
        canonicalName,
        rawName,
        aliases: typeof r.aliases === 'string' ? r.aliases : '',
        displayScore,
        matchScore1,
        matchScore2,
        matchScore,
        scoreDiffers: Boolean(r.scoreDiffers) || (displayScore !== null && matchScore !== displayScore),
      };
      state.byId.set(id, entry);

      const cNorm = normalizeName(entry.canonicalName);
      if (cNorm) {
        if (!canonicalBucket.has(cNorm)) canonicalBucket.set(cNorm, []);
        canonicalBucket.get(cNorm).push(entry);
      }
      for (const alt of altNames) {
        const aNorm = normalizeName(alt);
        if (!aNorm) continue;
        if (!fallbackBucket.has(aNorm)) fallbackBucket.set(aNorm, []);
        const list = fallbackBucket.get(aNorm);
        if (!list.includes(entry)) list.push(entry);
      }
    }

    // 1) 先写入全部规范全名（如 SP赵云 / 界SP太史慈 / 赵云），规范名永不被带前缀武将的裸名覆盖
    for (const [norm, list] of canonicalBucket.entries()) {
      state.byNameAll.set(norm, list.slice());
      const best = pickPreferredNameEntry(list, norm);
      if (best) state.byName.set(norm, best);
    }
    // 2) 再补录仅存在于别名/裸名中的条目（不覆盖已有规范名）
    for (const [norm, list] of fallbackBucket.entries()) {
      if (!state.byNameAll.has(norm)) {
        state.byNameAll.set(norm, list.slice());
      } else {
        const existing = state.byNameAll.get(norm);
        for (const e of list) {
          if (!existing.includes(e)) existing.push(e);
        }
      }
      if (!state.byName.has(norm)) {
        const best = pickPreferredNameEntry(list, norm);
        if (best) state.byName.set(norm, best);
      }
    }

    applyBuiltinNov2026Winrates();
  }

  async function loadLandlordScores() {
    state.lastError = '';
    try {
      const entries = await readAllStargazerEntries();
      // 优先检查 source:* 记录
      entries.sort((a, b) => {
        const as = a.key.startsWith('source:') ? 0 : 1;
        const bs = b.key.startsWith('source:') ? 0 : 1;
        return as - bs;
      });
      for (const item of entries) {
        const v = item.value;
        if (!v || typeof v !== 'object') continue;
        // 依次尝试 report / snapshot / history[0].snapshot / 顶层对象
        const candidates = [v.report, v.snapshot, v.history && v.history[0] && v.history[0].snapshot, v];
        for (const cand of candidates) {
          if (!cand) continue;
          let decoded = null;
          try { decoded = await decodeSnapshotValue(cand); } catch (_) { continue; }
          const rows = findLandlordArray(decoded);
          if (rows && rows.length > 0) {
            indexLandlordRows(rows);
            state.loadedAt = Date.now();
            state.sourceKey = item.key;
            updateControlPanel();
            return true;
          }
        }
      }
      if (state.byId.size === 0) {
        state.lastError = '正在自动读取游戏配置…（如长时间未就绪可点一次「自助观星」或点刷新）';
      }
    } catch (err) {
      state.lastError = String(err && err.message ? err.message : err);
    }
    updateControlPanel();
    return false;
  }

  // ---------- 1.5. 抓取官方 AthleticGeneralConf.FightLandlordProb 斗地主权重 ----------

  async function inflateRawBytes(u8) {
    if (typeof DecompressionStream !== 'function') {
      throw new Error('不支持 DecompressionStream');
    }
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([u8]).stream().pipeThrough(ds);
    const ab = await new Response(stream).arrayBuffer();
    return new Uint8Array(ab);
  }

  async function extractZipEntryBytes(zipU8, targetName) {
    const view = new DataView(zipU8.buffer, zipU8.byteOffset, zipU8.byteLength);
    let eocd = -1;
    const minPos = Math.max(0, zipU8.byteLength - 65557);
    for (let i = zipU8.byteLength - 22; i >= minPos; i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Config.sgs 不是有效 ZIP 包');
    const cdOffset = view.getUint32(eocd + 16, true);
    const total = view.getUint16(eocd + 10, true);
    let pos = cdOffset;
    const decoder = new TextDecoder('utf-8');
    for (let i = 0; i < total; i++) {
      if (pos + 46 > zipU8.byteLength || view.getUint32(pos, true) !== 0x02014b50) break;
      const method = view.getUint16(pos + 10, true);
      const compSize = view.getUint32(pos + 20, true);
      const nameLen = view.getUint16(pos + 28, true);
      const extraLen = view.getUint16(pos + 30, true);
      const commentLen = view.getUint16(pos + 32, true);
      const localOff = view.getUint32(pos + 42, true);
      const name = decoder.decode(zipU8.subarray(pos + 46, pos + 46 + nameLen));
      if (name === targetName) {
        const lNameLen = view.getUint16(localOff + 26, true);
        const lExtraLen = view.getUint16(localOff + 28, true);
        const dataStart = localOff + 30 + lNameLen + lExtraLen;
        const raw = zipU8.subarray(dataStart, dataStart + compSize);
        if (method === 0) return raw;
        if (method === 8) return await inflateRawBytes(raw);
        throw new Error(`不支持的压缩方式: ${method}`);
      }
      pos += 46 + nameLen + extraLen + commentLen;
    }
    return null;
  }

  function findCtrDecoder() {
    const wins = [window, window.unsafeWindow].filter(Boolean);
    for (const w of wins) {
      try {
        if (w.CtrUtil && w.CtrUtil.Ctr && typeof w.CtrUtil.Ctr.Ofb_Dec === 'function') {
          return w.CtrUtil.Ctr;
        }
        if (w.ctr && typeof w.ctr.Ofb_Dec === 'function') {
          return w.ctr;
        }
      } catch (_) {}
    }
    // 游戏里 CtrUtil 常以顶层词法声明(let/class)存在，不挂在 window 属性上
    try {
      const mod = new Function('return typeof CtrUtil === "undefined" ? null : CtrUtil')();
      if (mod && mod.Ctr && typeof mod.Ctr.Ofb_Dec === 'function') return mod.Ctr;
    } catch (_) {}
    for (const w of wins) {
      try {
        if (typeof w.eval === 'function') {
          const mod = w.eval('typeof CtrUtil === "undefined" ? null : CtrUtil');
          if (mod && mod.Ctr && typeof mod.Ctr.Ofb_Dec === 'function') return mod.Ctr;
        }
      } catch (_) {}
    }
    return null;
  }

  function parseAthleticProbRows(rows) {
    if (!Array.isArray(rows) || rows.length === 0) return 0;
    state.probById.clear();
    let maxVal = 0;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r || typeof r !== 'object') continue;
      const gid = Number(r.GeneralID ?? r.generalID ?? r.generalId ?? r.ID ?? r.id);
      if (!Number.isInteger(gid) || gid <= 0) continue;
      const rawVal = r.FightLandlordProb ?? r.fightLandlordProb;
      if (rawVal === undefined || rawVal === null || rawVal === '') continue;
      const num = Number(rawVal);
      if (!Number.isFinite(num)) continue;
      if (num > maxVal) maxVal = num;
      state.probById.set(gid, { prob: num, raw: String(rawVal) });
    }
    state.probMax = maxVal;
    return state.probById.size;
  }

  function toUint8(data) {
    if (!data) return null;
    if (data instanceof Uint8Array) return data;
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (Array.isArray(data)) return new Uint8Array(data);
    return null;
  }

  async function decodeSgsBytes(sgsBytes, ctr) {
    const tryParseBytes = async (bytes) => {
      if (!bytes || bytes.byteLength === 0) return null;
      let text = '';
      if (isGzipBytes(bytes)) {
        text = await gunzipToString(bytes);
      } else {
        text = new TextDecoder('utf-8').decode(bytes);
      }
      const trimmed = text.trim();
      if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[')) return null;
      return JSON.parse(trimmed);
    };

    // 1. 若本身已明文或直接是 gzip，先尝试直接解析
    try {
      const direct = await tryParseBytes(sgsBytes);
      if (direct) return direct;
    } catch (_) {}

    // 2. 官方调用方式：传入精确切片的 ArrayBuffer 给 CtrUtil.Ctr.Ofb_Dec
    let lastErr = null;
    try {
      const sliceAb = sgsBytes.buffer.slice(sgsBytes.byteOffset, sgsBytes.byteOffset + sgsBytes.byteLength);
      const decOut = ctr.Ofb_Dec(sliceAb);
      const bytes = toUint8(decOut);
      const parsed = await tryParseBytes(bytes);
      if (parsed) return parsed;
    } catch (e) {
      lastErr = e;
    }

    // 3. 兜底：部分版本接受 Uint8Array 原地或返回解密结果
    try {
      const copy = new Uint8Array(sgsBytes);
      const decOut = ctr.Ofb_Dec(copy);
      const bytes = toUint8(decOut) || copy;
      const parsed = await tryParseBytes(bytes);
      if (parsed) return parsed;
    } catch (e) {
      lastErr = e;
    }

    throw lastErr || new Error('AthleticsSeasonConf.sgs 解密后无法解析为 JSON');
  }

  function toFiniteNum(v) {
    if (v === undefined || v === null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  function buildGeneralNameTablesFromConfig(generalConfRows, itemConfRows, characterRows) {
    const generalById = new Map();
    if (Array.isArray(generalConfRows)) {
      for (let i = 0; i < generalConfRows.length; i++) {
        const g = generalConfRows[i];
        if (!g || typeof g !== 'object') continue;
        const id = Number(g.GeneralID ?? g.generalID ?? g.generalId);
        if (Number.isInteger(id) && id > 0) generalById.set(id, g);
      }
    }
    const charById = new Map();
    if (Array.isArray(characterRows)) {
      for (let i = 0; i < characterRows.length; i++) {
        const c = characterRows[i];
        if (!c || typeof c !== 'object') continue;
        const id = Number(c.CharacterId ?? c.characterId ?? c.GeneralID ?? c.ID);
        if (Number.isInteger(id) && id > 0) charById.set(id, c);
      }
    }
    const itemById = new Map();
    const itemsByGeneralId = new Map();
    if (Array.isArray(itemConfRows)) {
      for (let i = 0; i < itemConfRows.length; i++) {
        const it = itemConfRows[i];
        if (!it || typeof it !== 'object') continue;
        const itemId = Number(it.ItemID ?? it.itemID ?? it.itemId);
        if (Number.isInteger(itemId) && itemId > 0) itemById.set(itemId, it);
        const itemType = Number(it.ItemType ?? it.itemType);
        const gid = Number(it.GeneralID ?? it.generalID ?? it.generalId);
        if (itemType === 4 && Number.isInteger(gid) && gid > 0) {
          if (!itemsByGeneralId.has(gid)) itemsByGeneralId.set(gid, []);
          itemsByGeneralId.get(gid).push(it);
        }
      }
    }
    return { generalById, charById, itemById, itemsByGeneralId };
  }

  // 与观星 diSCArdzone(generalId) 完全一致的武将规范名组装逻辑：
  // 1) ItemConf.ItemName (优先 GeneralItemId，其次 ItemType===4 且永久道具) > GeneralConf.GeneralName > Character.Name > 首个武将道具名
  // 2) 若 GeneralConf.NamePrefix 拼接后非空且名称未以该前缀开头，则拼上 NamePrefix（如 SP、界SP、界、谋、神、星等）
  function resolveStargazerGeneralName(generalId, tables) {
    if (!tables) return { name: '', rawName: '' };
    const g = tables.generalById.get(generalId) || {};
    const c = tables.charById.get(generalId) || {};
    const gItems = tables.itemsByGeneralId.get(generalId) || [];
    const generalItemId = Number(g.GeneralItemId ?? g.generalItemId);
    const permItem = (Number.isInteger(generalItemId) && generalItemId > 0 ? tables.itemById.get(generalItemId) : null)
      || gItems.find(it => !Number(it.IsLimit) && !Number(it.ValidPeriod))
      || null;

    let fullName = cleanConfigText(
      (permItem && (permItem.ItemName ?? permItem.itemName))
      || g.GeneralName
      || g.generalName
      || c.Name
      || c.name
      || (gItems[0] && (gItems[0].ItemName ?? gItems[0].itemName))
      || ''
    );

    const rawPrefixArr = Array.isArray(g.NamePrefix) ? g.NamePrefix : (Array.isArray(g.namePrefix) ? g.namePrefix : []);
    const prefix = rawPrefixArr.map(cleanConfigText).join('');
    if (prefix && fullName && !fullName.startsWith(prefix) && !fullName.startsWith('未公开姓名')) {
      fullName = prefix + fullName;
    }

    const rawName = cleanConfigText(g.GeneralName || g.generalName || c.Name || c.name || '');
    return { name: fullName, rawName };
  }

  function buildLandlordRowsFromConfig(fightLordRows, athleticRows, nameTables) {
    const athleticMap = new Map();
    if (Array.isArray(athleticRows)) {
      for (let i = 0; i < athleticRows.length; i++) {
        const r = athleticRows[i];
        if (!r || typeof r !== 'object') continue;
        const id = Number(r.GeneralID ?? r.generalID ?? r.generalId ?? r.ID ?? r.id);
        if (Number.isInteger(id) && id > 0) athleticMap.set(id, r);
      }
    }
    const out = [];
    const seen = new Set();
    if (Array.isArray(fightLordRows)) {
      for (let i = 0; i < fightLordRows.length; i++) {
        const r = fightLordRows[i];
        if (!r || typeof r !== 'object') continue;
        const id = Number(r.GeneralID ?? r.generalID ?? r.generalId ?? r.ID ?? r.id);
        if (!Number.isInteger(id) || id <= 0) continue;
        seen.add(id);
        const ath = athleticMap.get(id);
        const displayScore = toFiniteNum(r.GeneralScore ?? r.generalScore);
        const matchScore1 = toFiniteNum(r.GeneralMatchScore ?? r.generalMatchScore);
        const matchScore2 = ath ? toFiniteNum(ath.FightLandlordMatchScore ?? ath.fightLandlordMatchScore) : null;
        const matchScore = matchScore2 ?? matchScore1 ?? displayScore;
        if (matchScore === null) continue;
        const flName = cleanConfigText(r.GeneralName ?? r.generalName ?? (ath && (ath.GeneralName ?? ath.generalName)) ?? '');
        const sgInfo = resolveStargazerGeneralName(id, nameTables);
        const canonicalName = sgInfo.name || flName;
        const rawName = sgInfo.rawName || flName;
        out.push({
          id,
          name: canonicalName,
          rawName,
          aliases: [rawName, canonicalName, flName].filter(Boolean).join(' '),
          displayScore,
          matchScore1,
          matchScore2,
          matchScore,
          scoreDiffers: (matchScore1 !== null && matchScore2 !== null && matchScore1 !== matchScore2)
            || (displayScore !== null && matchScore !== displayScore),
        });
      }
    }
    // 若仅有 AthleticGeneralConf（如 FightLandlordConfig 缺失），也兜底建表
    for (const [id, ath] of athleticMap.entries()) {
      if (seen.has(id)) continue;
      const matchScore2 = toFiniteNum(ath.FightLandlordMatchScore ?? ath.fightLandlordMatchScore);
      if (matchScore2 === null) continue;
      const flName = cleanConfigText(ath.GeneralName ?? ath.generalName ?? '');
      const sgInfo = resolveStargazerGeneralName(id, nameTables);
      const canonicalName = sgInfo.name || flName;
      const rawName = sgInfo.rawName || flName;
      out.push({
        id,
        name: canonicalName,
        rawName,
        aliases: [rawName, canonicalName, flName].filter(Boolean).join(' '),
        displayScore: null,
        matchScore1: null,
        matchScore2,
        matchScore: matchScore2,
        scoreDiffers: false,
      });
    }
    return out;
  }

  async function tryDecodeZipTable(zipBytes, entryName, ctr, arrayKeys) {
    try {
      const bytes = await extractZipEntryBytes(zipBytes, entryName);
      if (!bytes || bytes.byteLength === 0) return [];
      const parsed = await decodeSgsBytes(bytes, ctr);
      if (!parsed || typeof parsed !== 'object') return [];
      for (const k of arrayKeys) {
        if (Array.isArray(parsed[k])) return parsed[k];
      }
    } catch (_) {}
    return [];
  }

  async function loadFightLandlordProb(force = false) {
    if (state.probLoading) return state.probById.size > 0;
    if (!force && state.probById.size > 0 && state.byId.size > 0) return true;
    state.probLoading = true;
    state.probLastTryAt = Date.now();
    state.probError = '';
    try {
      const ctr = findCtrDecoder();
      if (!ctr) {
        state.probError = '等待游戏解码器就绪';
        return false;
      }
      const url = `${location.origin}/10/pc/res/config/Config.sgs`;
      const resp = await fetch(url, { credentials: 'same-origin', cache: 'force-cache' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const ab = await resp.arrayBuffer();
      const zipBytes = new Uint8Array(ab);

      const sgsBytes = await extractZipEntryBytes(zipBytes, 'AthleticsSeasonConf.sgs');
      if (!sgsBytes || sgsBytes.byteLength === 0) throw new Error('未找到 AthleticsSeasonConf.sgs');

      const parsed = await decodeSgsBytes(sgsBytes, ctr);
      const rows = (parsed && (parsed.AthleticGeneralConf || parsed.athleticGeneralConf)) || [];
      const count = parseAthleticProbRows(rows);

      // 直连兜底：若观星缓存中还没有斗地主真分，直接用同一次 Config.sgs 按观星同款规则解析真实匹配分与完整武将名（含 SP/界SP/NamePrefix/ItemName）
      if (state.byId.size === 0 || force) {
        try {
          const [flRows, generalConfRows, itemConfRows, characterRows] = await Promise.all([
            tryDecodeZipTable(zipBytes, 'FightLandlordConfig.sgs', ctr, ['GameFightLord2022GeneralConf', 'gameFightLord2022GeneralConf']),
            tryDecodeZipTable(zipBytes, 'GameGeneralConfig.sgs', ctr, ['GeneralConf', 'generalConf']),
            tryDecodeZipTable(zipBytes, 'GameItemConfig.sgs', ctr, ['ItemConf', 'itemConf']),
            tryDecodeZipTable(zipBytes, 'GeneralCards.sgs', ctr, ['Character', 'character']),
          ]);
          const nameTables = buildGeneralNameTablesFromConfig(generalConfRows, itemConfRows, characterRows);
          const directRows = buildLandlordRowsFromConfig(flRows, rows, nameTables);
          if (directRows.length > 0 && (state.byId.size === 0 || state.sourceKey === 'config:Config.sgs')) {
            indexLandlordRows(directRows);
            state.loadedAt = Date.now();
            state.sourceKey = 'config:Config.sgs';
            state.lastError = '';
          }
        } catch (_) {}
      }

      if (count > 0 || state.byId.size > 0) {
        updateControlPanel();
        return true;
      }
      const sampleKeys = Array.isArray(rows) && rows[0] ? Object.keys(rows[0]).slice(0, 8).join(',') : Object.keys(parsed || {}).slice(0, 6).join(',');
      state.probError = `未找到 FightLandlordProb(${sampleKeys})`;
    } catch (err) {
      state.probError = String(err && err.message ? err.message : err);
    } finally {
      state.probLoading = false;
    }
    updateControlPanel();
    return false;
  }

  // ---------- 2. 探测 Laya 禁将/武将卡片并挂载真实匹配分角标 ----------

  function getLaya() {
    return window.Laya || (window.unsafeWindow && window.unsafeWindow.Laya) || null;
  }

  function getChildren(node) {
    if (!node) return [];
    if (Array.isArray(node._children)) return node._children;
    if (Array.isArray(node._childs)) return node._childs;
    const count = Number(node.numChildren) || 0;
    if (count > 0 && typeof node.getChildAt === 'function') {
      const arr = [];
      for (let i = 0; i < count; i++) arr.push(node.getChildAt(i));
      return arr;
    }
    return [];
  }

  function extractGeneralIdFromObj(obj, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 3) return null;
    const directKeys = [
      'generalId', 'generalID', 'GeneralID', 'GeneralId', 'general_id',
      '_generalId', '_generalID', 'heroId', 'HeroId', 'heroID',
      'cardGeneralId', 'skinGeneralId', 'wujiangId', 'wjId', 'gid', 'gId',
      'modelId', 'modelID', 'ModelID', 'ModelId', 'generalModelId',
    ];
    for (const k of directKeys) {
      let val;
      try { val = Number(obj[k]); } catch (_) { continue; }
      if (Number.isInteger(val) && val > 0 && state.byId.has(val)) return val;
    }
    // 对 GeneralCard / skinBaseVO 等武将数据对象，优先尝试 ID / id / _id（支持原型 getter）
    const isCardData = depth > 0 || obj._generalClassName === 'GeneralCard' || 'BaseGeneralID' in obj || 'searchkey' in obj;
    if (isCardData) {
      for (const k of ['ID', 'id', 'Id', '_id', '_ID', 'cardId', 'CardID']) {
        let val;
        try { val = Number(obj[k]); } catch (_) { continue; }
        if (Number.isInteger(val) && val > 0 && state.byId.has(val)) return val;
      }
      // 通过 GeneralCard.searchkey（例如 "鲍三娘*蜀国*baosanniang" / "何太后*群*hetaihou"）精准反查武将
      try {
        if (typeof obj.searchkey === 'string' && obj.searchkey) {
          const nm = obj.searchkey.split('*')[0].trim();
          const hit = state.byName.get(normalizeName(nm));
          if (hit) return hit.id;
        }
      } catch (_) {}
      // 通过通用名称字段反查
      for (const nk of ['generalName', 'GeneralName', 'Name', 'name', 'title', 'fullName']) {
        try {
          const raw = obj[nk];
          if (typeof raw === 'string' && raw.length >= 2 && raw.length <= 12) {
            const hit = state.byName.get(normalizeName(raw));
            if (hit) return hit.id;
          }
        } catch (_) {}
      }
    }
    const nestedKeys = [
      'generalCard', 'skinBaseVO', 'generalVO', 'cardVO', 'seatData', 'playerData',
      'clientGeneral', 'generalConfig', 'baseVO', 'cfgData',
      'rendererData', 'dataSource', '_dataSource', 'data', '_data',
      'sourceData', 'info', '_info', 'vo', '_vo',
      'generalInfo', 'generalData', 'cfg', 'config', 'itemData',
    ];
    for (const k of nestedKeys) {
      let sub;
      try { sub = obj[k]; } catch (_) { continue; }
      if (sub == null) continue;
      if (typeof sub === 'number' && state.byId.has(sub)) return sub;
      if (typeof sub === 'object') {
        const hit = extractGeneralIdFromObj(sub, depth + 1);
        if (hit) return hit;
      }
    }
    // 兜底：若对象自身只有 BaseGeneralID（非 0），最后再回退它
    try {
      const baseId = Number(obj.BaseGeneralID ?? obj.baseGeneralId);
      if (Number.isInteger(baseId) && baseId > 0 && state.byId.has(baseId)) return baseId;
    } catch (_) {}
    return null;
  }

  function extractGeneralIdFromSkinUrl(url) {
    if (typeof url !== 'string' || !url) return null;
    const m = url.match(/(?:general|hero|head|portrait|card|wujiang|ban|seat)[/_-]?(\d{1,5})(?:[._-]|$)/i);
    if (m) {
      const id = Number(m[1]);
      if (state.byId.has(id)) return id;
    }
    // 纯数字文件名如 .../1234.png
    const m2 = url.match(/\/(\d{2,5})\.(?:png|jpg|jpeg|webp)$/i);
    if (m2) {
      const id = Number(m2[1]);
      if (state.byId.has(id)) return id;
    }
    return null;
  }

  function inspectCardSubtree(node, maxDepth = 4) {
    let foundId = extractGeneralIdFromObj(node, 0);
    let scoreTextNode = null;
    let foundNameEntry = null;

    const stack = [{ n: node, d: 0 }];
    let visited = 0;
    while (stack.length && visited < 50) {
      const { n, d } = stack.pop();
      visited++;
      if (!n || n.visible === false || n.destroyed) continue;

      if (!foundId && d > 0) {
        foundId = extractGeneralIdFromObj(n, 0);
      }
      if (!foundId) {
        const skin = n.skin || n._skin || (n.texture && n.texture.url);
        const bySkin = extractGeneralIdFromSkinUrl(skin);
        if (bySkin) foundId = bySkin;
      }

      const txt = typeof n.text === 'string' ? n.text.replace(/\s+/g, '').trim() : '';
      if (txt) {
        if (!foundNameEntry && txt.length >= 2 && txt.length <= 10) {
          const entry = state.byName.get(normalizeName(txt));
          if (entry) foundNameEntry = entry;
        }
        if (!scoreTextNode && /^(?:[5-9]|10)$/.test(txt)) {
          scoreTextNode = n;
        }
      }

      if (d < maxDepth) {
        const children = getChildren(n);
        for (let i = 0; i < children.length; i++) {
          const c = children[i];
          if (c && c.name !== TAG_PREFIX) stack.push({ n: c, d: d + 1 });
        }
      }
    }

    const entry = foundId ? state.byId.get(foundId) : foundNameEntry;
    return { entry: entry || null, scoreTextNode };
  }

  function getNodeSize(node) {
    let w = Number(node.width) || 0;
    let h = Number(node.height) || 0;
    if ((w === 0 || h === 0) && typeof node.getBounds === 'function') {
      try {
        const b = node.getBounds();
        if (b) {
          w = w || Number(b.width) || 0;
          h = h || Number(b.height) || 0;
        }
      } catch (_) {}
    }
    return { w, h };
  }

  function isLikelyGeneralCard(node) {
    if (!node || !node.visible || node.destroyed) return false;
    const children = getChildren(node);
    if (children.length < 1 || children.length > 45) return false;
    const { w, h } = getNodeSize(node);
    if (w > 0 && h > 0) {
      if (w < 45 || w > 340 || h < 45 || h > 420) return false;
    }
    return true;
  }

  function isOwnOverlayNode(node) {
    if (!node) return false;
    const nm = node.name;
    return nm === TAG_PREFIX || nm === WINRATE_TAG_PREFIX || nm === PROB_TAG_PREFIX || nm === STAGE_OVERLAY_NAME;
  }

  function isSeatSubtreeNode(node) {
    const cls = String((node && node.constructor && node.constructor.name) || '');
    const nm = String((node && node.name) || '');
    return /SeatUIContainer|TableSelfSeatUI|TableSeatUI|SeatView|PlayerSeat|GameSeat|seatAvatarSprite|seatBaseSprite|BattleSeat|FightSeat|RoleSeat|TablePlayer|HpBar|BloodBar/i.test(cls + ' ' + nm);
  }

  function hasSeatAncestor(node) {
    let cur = node;
    let steps = 0;
    while (cur && steps < 12) {
      if (isSeatSubtreeNode(cur)) return true;
      cur = cur.parent;
      steps++;
    }
    return false;
  }

  function isStageDisplayed(node, stage) {
    let cur = node;
    let steps = 0;
    while (cur && steps < 24) {
      if (cur.destroyed || cur.visible === false) return false;
      if (typeof cur.alpha === 'number' && cur.alpha <= 0.01) return false;
      if (cur === stage) return true;
      cur = cur.parent;
      steps++;
    }
    return false;
  }

  function getCardStageRect(Laya, card, stage) {
    if (!card || !stage || !isStageDisplayed(card, stage)) return null;
    const { w, h } = getNodeSize(card);
    if (w < 45 || h < 45) return null;
    try {
      if (typeof card.localToGlobal === 'function' && Laya && Laya.Point) {
        const p0 = card.localToGlobal(new Laya.Point(0, 0), false);
        const p1 = card.localToGlobal(new Laya.Point(w, h), false);
        if (p0 && p1 && Number.isFinite(p0.x) && Number.isFinite(p0.y) && Number.isFinite(p1.x) && Number.isFinite(p1.y)) {
          const rw = Math.abs(p1.x - p0.x);
          const rh = Math.abs(p1.y - p0.y);
          if (rw >= 40 && rh >= 40) {
            return {
              x: Math.min(p0.x, p1.x),
              y: Math.min(p0.y, p1.y),
              w: rw,
              h: rh,
            };
          }
        }
      }
    } catch (_) {}
    // 兜底：沿 parent 累加坐标与缩放
    let gx = 0;
    let gy = 0;
    let sx = 1;
    let sy = 1;
    let cur = card;
    let steps = 0;
    while (cur && cur !== stage && steps < 24) {
      const cx = Number(cur.x) || 0;
      const cy = Number(cur.y) || 0;
      const pivotX = Number(cur.pivotX) || 0;
      const pivotY = Number(cur.pivotY) || 0;
      const scx = Number.isFinite(Number(cur.scaleX)) ? Number(cur.scaleX) : 1;
      const scy = Number.isFinite(Number(cur.scaleY)) ? Number(cur.scaleY) : 1;
      gx = (gx - pivotX) * scx + cx;
      gy = (gy - pivotY) * scy + cy;
      sx *= scx;
      sy *= scy;
      cur = cur.parent;
      steps++;
    }
    const rw = Math.abs(w * sx);
    const rh = Math.abs(h * sy);
    if (rw < 40 || rh < 40) return null;
    return { x: gx, y: gy, w: rw, h: rh };
  }

  function isMatchSceneNode(node) {
    // 仅匹配选将/叫地主阶段弹窗，不再匹配正式对局中的座位（进游戏打牌后自动隐藏角标）
    const cls = String((node && node.constructor && node.constructor.name) || '');
    const nm = String((node && node.name) || '');
    const txt = typeof (node && node.text) === 'string' ? node.text : '';
    return (
      /SelectGeneral|ChooseGeneral|PickGeneral|FightLordSelect|GeneralChoose|GeneralSelect|NSSelectGeneralCountDownUI/i.test(cls + ' ' + nm) ||
      /请选择武将|选将阶段|选将倒计时|换将卡|抢地主|不抢|叫地主/.test(txt)
    );
  }

  function findTargetRoots(stage) {
    // 同时定位：1) 斗地主禁将弹窗；2) 匹配进游戏后的选将框 / 对局座位容器
    const banRoots = new Set();
    const matchRoots = new Set();
    const stack = [{ n: stage, ancestors: [] }];
    let visited = 0;
    while (stack.length && visited < 5500) {
      const { n, ancestors } = stack.pop();
      visited++;
      if (!n || !n.visible || n.destroyed) continue;
      if (isOwnOverlayNode(n)) continue;

      const txt = typeof n.text === 'string' ? n.text : '';
      const cls = String((n.constructor && n.constructor.name) || '');
      const nm = String(n.name || '');

      // 剪枝：对局牌桌底座/特效/手牌层内部不含禁将弹窗，且在非选将时无需深入遍历上千个战斗节点
      if (/Effect|Particle|Spine|Skeleton|Animation|HandCard|PlayCard|Discard|BattleEffect/i.test(cls + ' ' + nm)) {
        continue;
      }

      const isBan =
        /AutoPrisonFightLordPoolWindow|FightLordPoolWindow|BanGeneral|GeneralBan|FightLord.*Ban|Landlord.*Ban/i.test(cls + ' ' + nm) ||
        /禁用武将数量|禁将方案|智能禁将|屏蔽武将|设置禁将/.test(txt);

      if (isBan) {
        let target = n;
        for (let i = ancestors.length - 1; i >= 0; i--) {
          const anc = ancestors[i];
          if (anc === stage) break;
          const { w, h } = getNodeSize(anc);
          if (w >= 500 && h >= 350) {
            target = anc;
            break;
          }
        }
        banRoots.add(target);
      } else if (isMatchSceneNode(n)) {
        // 选将倒计时条(如 NSSelectGeneralCountDownUI)本身不含武将卡，需向上取包含武将卡的父容器
        const isCountDown = /CountDown|Progress|Timer/i.test(cls + ' ' + nm);
        const { w, h } = getNodeSize(n);
        if (!isCountDown && w >= 120 && h >= 120) {
          matchRoots.add(n);
        } else {
          let target = n.parent && n.parent !== stage ? n.parent : null;
          for (let i = ancestors.length - 1; i >= 0; i--) {
            const anc = ancestors[i];
            if (anc === stage) break;
            const sz = getNodeSize(anc);
            const chLen = getChildren(anc).length;
            if ((sz.w >= 360 && sz.h >= 200) || (chLen >= 3 && i >= ancestors.length - 2)) {
              target = anc;
              break;
            }
          }
          if (target) matchRoots.add(target);
        }
      }

      const children = getChildren(n);
      if (children.length) {
        const nextAnc = ancestors.length < 18 ? ancestors.concat(n) : ancestors;
        for (let i = 0; i < children.length; i++) {
          stack.push({ n: children[i], ancestors: nextAnc });
        }
      }
    }
    return {
      banRoots: Array.from(banRoots),
      matchRoots: Array.from(matchRoots),
    };
  }

  function findBanDialogRoots(stage) {
    return findTargetRoots(stage).banRoots;
  }

  function removeBadge(card) {
    const children = getChildren(card);
    for (let i = children.length - 1; i >= 0; i--) {
      const c = children[i];
      if (c && (c.name === TAG_PREFIX || c.name === WINRATE_TAG_PREFIX)) {
        try { card.removeChild(c); c.destroy && c.destroy(true); } catch (_) {}
      }
    }
  }

  // ---------- 1.5 全服胜率模型（读取微端内置 window.__JND_QIAZHI_DATA__） ----------

  function sigmoid(x) {
    return 1 / (1 + Math.exp(-x));
  }

  function getQiazhiData() {
    if (window.__JND_QIAZHI_DATA__) return window.__JND_QIAZHI_DATA__;
    try {
      if (window.unsafeWindow && window.unsafeWindow.__JND_QIAZHI_DATA__) {
        return window.unsafeWindow.__JND_QIAZHI_DATA__;
      }
    } catch (_) {}
    return null;
  }

  function loadWinrateData() {
    const q = getQiazhiData();
    if (!q || !q.winprob || !q.winprob.coef) { const applied = applyBuiltinNov2026Winrates(); return applied > 0; }
    const coef = q.winprob.coef;
    const pos1 = Number(coef.pos1) || 0;
    const pos2 = Number(coef.pos2) || 0;
    const pos3 = Number(coef.pos3) || 0;

    const rowsById = new Map();
    if (Array.isArray(q.pool)) {
      for (const item of q.pool) {
        if (!item) continue;
        const id = Number(item.id);
        if (Number.isInteger(id) && id > 0) rowsById.set(id, Number(item.rows) || 0);
      }
    }

    const idSet = new Set();
    for (const key of Object.keys(coef)) {
      if (key.startsWith('self@1:') || key.startsWith('self@2:') || key.startsWith('self@3:')) {
        const id = Number(key.slice(7));
        if (Number.isInteger(id) && id > 0) idSet.add(id);
      }
    }

    const nextMap = new Map();
    for (const id of idSet) {
      const c1 = coef[`self@1:${id}`];
      const c2 = coef[`self@2:${id}`];
      const c3 = coef[`self@3:${id}`];
      const landlordRate = typeof c1 === 'number' ? +(sigmoid(pos1 + c1) * 100).toFixed(1) : null;
      const pos2Rate = typeof c2 === 'number' ? +(sigmoid(pos2 + c2) * 100).toFixed(1) : null;
      const pos3Rate = typeof c3 === 'number' ? +(sigmoid(pos3 + c3) * 100).toFixed(1) : null;
      let farmerRate = null;
      if (pos2Rate !== null && pos3Rate !== null) farmerRate = +((pos2Rate + pos3Rate) / 2).toFixed(1);
      else if (pos2Rate !== null) farmerRate = pos2Rate;
      else if (pos3Rate !== null) farmerRate = pos3Rate;
      if (landlordRate === null && farmerRate === null) continue;
      nextMap.set(id, {
        landlordRate,
        farmerRate,
        pos2Rate,
        pos3Rate,
        rows: rowsById.get(id) || 0,
      });
    }

    if (nextMap.size > 0) {
      state.winrateById = nextMap;
      state.winrateTotalGames = Number(q.source && q.source.games) || 0;
    }
    const applied = applyBuiltinNov2026Winrates();
    return applied > 0 || nextMap.size > 0;
  }

  // 内置 2026年11月斗地主多档位胜率表（2026-11-01 ~ 2026-11-30）
  // normal: 普通班（国护+，样本<300回退120+）；elite: 尖子班（前500名）；normal120: 普通班（等级120+）
  // 格式：name: [landlordRate, farmerRate, pos2Rate, pos3Rate, totalGames]
  const BUILTIN_NOV2026_WINRATES_BY_TIER = {"normal":{"SP关羽":[26.9,45.3,47.0,43.6,2341],"SP太史慈":[15.5,36.4,29.3,42.3,599],"SP姜维":[20.3,43.5,42.9,44.0,2500],"SP孙尚香":[12.3,36.7,39.1,34.5,324],"SP孙策":[34.7,47.4,56.2,39.0,671],"SP孟获":[27.0,42.9,43.2,42.5,1393],"SP庞德":[7.1,38.0,40.3,36.2,783],"SP庞统":[14.5,33.6,33.6,33.5,862],"SP徐庶":[3.4,36.1,35.6,36.5,1589],"SP甄姬":[26.2,43.9,44.7,43.1,1656],"SP祝融":[49.5,56.2,56.0,56.3,5260],"SP蔡文姬":[13.4,37.3,40.3,34.5,1049],"SP贾诩":[19.8,40.0,43.2,36.2,572],"SP赵云":[48.3,50.1,50.2,50.0,86263],"SP马超":[21.5,46.6,45.9,47.4,3253],"SP黄月英":[19.6,40.2,40.9,39.7,11189],"一测体验三号":[65.1,60.9,61.0,60.8,9631],"一测体验四号":[69.6,72.0,72.6,71.4,13301],"一测向宠改":[35.5,58.9,58.5,59.4,6987],"一测星李儒":[9.8,46.2,46.9,45.7,4755],"一测谋刘表":[82.0,74.9,75.0,74.7,17837],"一测谋孔融":[26.7,48.5,48.0,49.1,8141],"一测谋孟获":[59.9,59.2,60.0,58.4,765],"一测谋陆逊改":[46.2,60.6,61.2,60.1,11746],"一测郑玄":[45.7,56.0,57.4,54.6,11166],"一测颜良":[69.5,70.4,70.4,70.4,11964],"一测鲍信":[40.8,69.1,69.4,68.8,9445],"丁原":[37.2,52.1,55.1,49.1,5464],"丁奉":[21.8,31.9,33.5,30.3,1918],"丁尚涴":[13.5,49.4,49.3,49.5,33341],"万年公主":[28.3,42.0,43.0,40.8,2786],"丘力居":[26.5,35.1,32.9,37.2,1217],"严夫人":[9.5,47.8,48.1,47.2,4194],"严畯":[19.3,40.9,40.0,41.6,383],"严白虎":[9.1,39.0,33.3,47.1,63],"严颜":[18.2,41.1,40.4,41.7,932],"乐周妃":[1.1,50.5,51.2,49.7,410],"乐周瑜":[41.6,33.0,31.7,34.4,7483],"乐大乔":[61.2,52.7,51.9,53.6,134275],"乐小乔":[43.7,45.4,46.1,44.7,80362],"乐就":[20.3,41.9,42.6,41.3,1673],"乐曹植":[84.1,44.9,44.2,45.6,283262],"乐祢衡":[45.5,46.3,45.7,46.8,29381],"乐綝":[7.9,33.9,38.6,30.4,1218],"乐蔡文姬":[41.3,57.3,57.3,57.2,174796],"乐蔡邕":[51.9,51.5,51.6,51.5,132727],"乐诸葛果":[51.4,37.0,37.2,36.7,15586],"乐貂蝉":[55.1,38.9,38.4,39.4,52600],"乐进":[8.8,40.3,42.6,38.3,1018],"乐邹氏":[47.2,48.0,49.9,46.0,9930],"二测张昭":[55.0,73.2,73.4,73.1,8479],"二测星李儒":[24.4,55.4,56.7,54.1,4053],"二测李娴":[47.1,50.8,52.1,49.6,9993],"二测神貂蝉":[42.3,69.0,69.1,68.9,12023],"二测谋兀突骨":[46.8,58.4,58.6,58.2,6224],"二测谋孔融":[48.1,56.1,55.8,56.3,6038],"于吉":[7.3,30.0,34.4,26.1,1240],"于毒":[46.7,50.5,51.3,49.5,5331],"于禁":[7.2,36.0,32.8,39.1,452],"令狐愚":[19.1,43.7,46.2,41.0,887],"任婉":[46.7,51.6,53.1,48.7,110414],"伊籍":[0.0,47.3,43.2,53.3,81],"伍孚":[50.0,45.5,44.8,46.3,125370],"伏完":[24.0,38.3,43.7,33.0,475],"伏皇后":[20.8,34.6,37.0,32.7,661],"何太后":[10.9,32.9,34.5,31.5,1099],"何晏":[31.7,48.9,50.1,47.6,4426],"何进":[16.2,38.7,34.1,42.8,698],"侯成":[31.9,52.0,53.6,50.4,7021],"侯昭宁":[36.0,43.3,43.0,43.4,5407],"傅干":[40.4,47.3,48.3,46.3,7490],"傅肜傅佥":[41.7,53.4,51.1,56.2,175],"兀突骨":[13.0,38.2,32.2,44.2,343],"全惠解":[34.3,42.2,38.2,46.0,1535],"全琮":[16.9,41.2,41.7,40.9,516],"公孙修":[24.0,54.0,60.0,49.2,188],"公孙度":[29.2,41.1,42.8,39.5,780],"公孙渊":[13.2,36.7,37.1,36.3,625],"公孙瓒":[14.2,36.5,40.6,33.2,1041],"关兴张苞":[19.3,41.7,40.6,42.5,2487],"关宁":[53.5,48.7,48.5,48.9,13993],"关平":[17.0,38.8,38.8,38.7,4792],"关樾":[41.1,45.8,50.0,41.4,478],"关索":[18.2,38.0,40.2,35.9,516],"关羽":[7.9,30.7,33.3,28.1,252],"关银屏":[14.5,31.4,32.2,30.7,731],"典韦":[6.8,35.0,37.0,33.0,331],"冯妤":[34.1,42.1,47.2,33.9,377],"冯方":[39.5,50.8,51.9,49.6,6678],"冯熙":[19.8,45.6,45.2,46.0,10270],"凌操":[42.3,54.7,54.2,55.1,90760],"凌烈":[54.1,48.7,48.1,49.3,85640],"凌统":[21.8,42.0,42.5,41.6,2520],"刘协":[0.0,33.1,32.9,33.5,545],"刘备":[0.0,37.1,38.4,35.5,426],"刘宏":[28.4,41.1,44.3,37.7,1283],"刘宠骆俊":[0.0,34.5,33.7,35.4,258],"刘封":[18.1,41.8,43.5,40.4,819],"刘巴":[15.4,53.8,54.7,52.9,75690],"刘徽":[50.0,0.0,0.0,0.0,6],"刘懿君":[49.7,58.0,58.4,57.6,40335],"刘晔":[51.5,44.5,44.8,44.3,142512],"刘永":[15.3,49.8,50.2,49.0,15919],"刘焉":[31.6,38.7,38.1,39.3,19610],"刘理":[39.8,44.1,46.3,41.8,1053],"刘琦":[22.6,36.1,39.1,33.5,818],"刘璿":[48.0,56.0,56.9,54.2,55230],"刘禅":[3.0,37.0,35.7,38.4,1369],"刘繇":[20.1,39.1,37.4,40.9,1011],"刘虞":[8.7,40.4,41.5,39.4,702],"刘表":[10.4,33.9,36.2,31.4,496],"刘衿刘佩":[37.2,48.8,47.5,50.0,17605],"刘谌":[17.0,43.7,44.1,43.4,2409],"刘辟":[26.8,49.2,50.0,48.4,184],"刘辩":[37.2,42.9,40.3,45.4,454],"华佗":[12.9,41.1,43.5,38.8,571],"华歆":[18.9,45.5,44.5,46.5,1332],"华雄":[6.5,26.7,23.7,28.8,121],"卑弥呼":[14.4,38.9,38.8,38.9,653],"南华老仙":[30.0,50.0,49.0,51.3,944],"卞喜":[33.1,49.6,48.0,51.3,11650],"卞夫人":[6.6,29.8,27.5,31.9,671],"卞玥":[36.3,50.6,50.5,50.8,1031],"卢弈":[38.5,40.5,40.4,40.5,2815],"卢植":[10.1,38.0,37.2,38.6,562],"卧龙诸葛亮":[6.5,41.4,39.8,42.8,572],"卫温诸葛直":[6.8,39.1,40.5,37.6,248],"史阿":[48.9,59.2,59.0,59.3,17656],"司马孚":[22.1,37.1,39.5,34.5,522],"司马徽":[6.1,34.1,38.5,28.0,312],"司马懿":[29.7,44.8,50.3,39.8,403],"司马朗":[10.8,32.6,32.8,32.4,744],"吉平":[15.8,43.9,45.1,42.7,304],"吉邈吉穆":[51.0,58.1,57.5,58.8,6407],"向宠":[25.1,43.5,44.4,42.4,1680],"向朗":[30.1,43.6,44.4,42.6,586],"吕凯":[5.0,40.3,40.7,40.0,618],"吕岱":[19.6,37.4,38.4,36.6,945],"吕布":[18.8,36.2,32.6,40.0,313],"吕据":[53.0,49.6,49.4,49.8,47882],"吕旷吕翔":[10.5,35.2,39.8,30.7,367],"吕玲绮":[41.5,49.9,50.0,49.8,5689],"吕范":[16.9,37.7,40.0,35.2,1009],"吕蒙":[11.1,31.4,32.8,30.2,196],"吕虔":[18.3,44.7,43.4,45.8,326],"吴兰":[11.1,43.1,44.7,41.3,205],"吴国太":[6.2,37.3,36.5,37.9,855],"吴懿":[23.2,38.5,39.0,38.1,3955],"吴普":[34.4,42.5,42.1,43.0,1279],"吴班":[40.1,40.3,40.2,40.4,8719],"吴苋":[11.9,36.8,36.1,37.4,1329],"吴范":[29.3,53.0,53.4,52.5,23068],"吴质":[57.4,46.9,47.9,45.4,56000],"周不疑":[32.6,48.3,49.7,46.5,25277],"周仓":[7.1,38.6,40.7,37.0,620],"周善":[19.4,55.7,56.0,55.4,48284],"周夷":[37.9,50.0,46.5,52.3,451],"周妃":[11.4,36.4,40.9,32.2,1101],"周宣":[59.1,47.5,48.2,46.8,189293],"周泰":[14.5,45.2,45.9,44.5,3525],"周瑜":[18.9,29.7,35.5,25.0,331],"周鲂":[13.1,38.8,36.5,41.0,356],"唐咨":[26.3,44.7,39.7,47.9,391],"唐姬":[0.0,40.6,40.3,40.8,876],"四测刘盼兮":[57.9,49.6,49.1,50.0,893],"士燮":[21.4,37.5,36.8,38.1,745],"夏侯令女":[13.9,44.3,43.0,45.6,512],"夏侯徽":[22.9,51.5,52.1,50.9,90494],"夏侯恩":[29.1,53.9,54.2,53.7,53650],"夏侯惇":[21.1,44.2,40.7,47.1,483],"夏侯杰":[31.7,39.2,40.1,38.3,4168],"夏侯楙":[15.9,38.6,41.6,35.9,700],"夏侯氏":[3.8,36.2,36.6,36.0,878],"夏侯渊":[5.0,36.6,37.8,35.7,574],"夏侯玄":[61.8,51.9,52.7,51.0,29519],"夏侯霸":[11.9,31.6,34.2,28.6,518],"大乔":[15.9,39.2,41.7,37.1,672],"大乔小乔":[17.8,32.9,32.9,32.9,307],"太史慈":[14.5,33.8,34.1,33.6,1048],"姜维":[10.5,43.1,43.2,43.0,1498],"威公孙瓒":[69.8,49.0,48.8,49.2,170936],"威关银屏":[66.1,65.4,65.6,65.1,98320],"威刘备":[61.8,55.6,56.0,55.3,178659],"威吕布":[56.9,40.2,39.2,41.1,86424],"威孙尚香":[63.7,54.0,53.4,54.7,100924],"威孙权":[51.4,53.3,54.8,51.3,190551],"威孙策":[60.3,52.6,51.9,53.2,51972],"威张星彩":[60.1,65.6,65.3,65.8,118466],"威张辽":[75.8,46.2,44.8,47.6,253947],"威曹丕":[50.9,48.6,47.9,49.4,28401],"威曹彰":[65.2,57.1,56.5,57.7,104559],"威曹操":[66.4,48.7,49.2,48.1,65530],"威董卓":[97.4,65.7,64.8,66.5,414353],"威马腾":[73.8,62.9,62.2,63.7,174282],"威马超":[63.5,52.8,51.8,53.5,141983],"孔融":[0.0,36.6,38.6,34.8,873],"孙乾":[5.1,37.7,39.0,36.5,1691],"孙亮":[4.2,31.0,28.6,33.1,776],"孙休":[12.9,33.7,32.5,34.7,747],"孙和":[36.8,51.2,52.7,49.6,3126],"孙坚":[19.2,37.2,37.8,36.8,1323],"孙寒华":[31.3,44.6,45.1,44.1,2593],"孙尚香":[10.0,33.9,32.5,35.2,214],"孙权":[19.5,41.4,40.9,41.9,613],"孙桓":[30.8,40.7,41.7,39.6,2186],"孙狼":[42.9,57.1,55.6,58.3,70],"孙瑜":[13.0,36.8,40.5,33.1,311],"孙登":[16.1,40.3,41.2,39.5,591],"孙皓":[10.2,42.5,40.0,44.3,261],"孙礼":[45.1,48.1,48.2,48.0,61642],"孙策":[19.9,32.4,33.8,31.1,333],"孙綝":[39.4,51.6,51.9,51.4,68578],"孙翊":[49.5,59.7,60.8,58.8,977],"孙翎鸾":[29.5,46.4,61.9,37.1,134],"孙茹":[18.1,37.5,40.5,34.8,823],"孙资刘放":[11.1,23.0,22.4,23.7,189],"孙霸":[21.7,55.0,55.9,54.0,1367],"孙鲁班":[12.7,36.1,36.0,36.1,886],"孙鲁育":[3.7,51.2,51.4,51.0,37912],"孟优":[30.3,45.5,45.5,45.5,544],"孟节":[24.2,47.2,45.7,48.5,617],"孟获":[18.1,36.8,37.0,36.7,1013],"孟达":[39.3,42.1,38.2,47.8,179],"宗预":[14.9,33.6,36.7,30.9,420],"宣公主":[22.2,52.8,52.4,53.2,642],"小乔":[10.2,25.1,25.4,24.8,674],"尹夫人":[9.1,45.3,47.0,42.7,1662],"岑昏":[18.5,35.8,41.4,31.6,213],"崔令仪":[50.8,46.1,46.7,45.4,17626],"崔烈":[25.2,44.8,45.1,44.4,784],"崔琰毛玠":[14.1,36.4,38.4,34.6,1272],"崔芷":[34.3,57.9,58.7,57.0,86679],"左慈":[13.2,39.4,40.1,38.6,1108],"庞会":[53.3,48.7,48.6,48.7,39637],"庞凤衣":[28.8,51.3,51.2,51.4,5893],"庞宏":[40.9,37.3,37.9,36.7,71038],"庞山民":[43.9,39.5,39.7,39.3,51655],"庞德":[13.1,34.4,39.8,28.7,308],"庞德公":[43.7,50.6,50.7,50.6,2920],"庞统":[16.5,38.8,40.0,37.9,1134],"廖化":[14.1,39.4,36.1,42.3,792],"张世平":[34.3,55.1,55.9,54.3,7768],"张任":[4.2,31.6,31.0,32.0,709],"张勋":[7.5,38.2,40.2,34.1,302],"张奂":[34.9,48.5,49.4,47.7,13043],"张奋":[40.5,47.4,44.9,49.6,1182],"张媱":[39.9,47.5,47.9,47.1,24855],"张嫙":[51.4,41.8,41.2,42.4,141508],"张宁":[21.2,39.3,42.2,36.6,220],"张宝":[19.9,32.8,37.1,26.9,333],"张嶷":[7.7,37.6,40.4,34.9,637],"张怀":[41.3,48.4,48.1,48.7,11456],"张恭":[43.1,55.3,56.1,54.5,3030],"张昌蒲":[10.7,49.9,50.2,49.5,1905],"张星彩":[8.0,40.2,35.1,45.0,458],"张春华":[34.2,39.5,40.7,38.3,4838],"张昭张纮":[7.1,37.5,37.2,37.8,834],"张曼成":[53.1,44.2,44.2,44.2,56193],"张松":[24.4,40.4,39.9,40.7,2532],"张梁":[8.4,33.1,36.0,30.9,755],"张楚":[19.5,34.4,32.3,36.7,212],"张横":[38.9,50.9,54.4,47.2,164],"张济":[22.0,29.2,28.6,29.8,406],"张温":[0.0,38.8,48.1,27.3,54],"张燕":[32.4,44.0,46.3,41.6,2569],"张琪瑛":[63.3,45.6,45.3,46.0,250034],"张瑾云":[32.7,44.3,49.3,38.6,747],"张绣":[17.3,46.0,43.0,48.5,14377],"张翼":[28.3,40.6,42.2,39.1,8882],"张虎":[22.6,43.9,43.2,44.8,968],"张裕":[53.4,57.0,57.2,56.9,191178],"张角":[11.9,29.4,32.8,26.3,1553],"张让":[4.7,48.3,47.5,49.0,1498],"张辽":[15.5,32.0,23.6,41.7,200],"张邈":[13.3,41.0,37.0,44.5,1347],"张郃":[9.5,33.5,37.3,30.2,678],"张闿":[22.2,35.9,28.6,44.4,66],"张飞":[12.8,33.0,33.3,32.6,169],"张鲁":[19.3,37.8,41.4,35.1,889],"徐妏":[45.6,54.5,54.3,54.8,55326],"徐庶":[12.7,39.1,41.3,37.6,1442],"徐晃":[26.2,38.6,37.3,39.8,2093],"徐氏":[8.7,27.5,28.4,26.7,376],"徐琨":[9.9,40.6,41.3,39.8,969],"徐盛":[26.0,39.9,38.3,41.1,2143],"徐荣":[44.0,46.9,46.9,46.9,19782],"徐馨":[18.9,41.8,43.7,39.8,4701],"忙牙长":[20.2,39.9,38.0,41.6,1324],"戏志才":[9.9,54.7,55.4,54.1,58967],"改鲍三娘":[57.6,61.6,60.9,62.4,6080],"文聘":[9.1,42.4,40.5,44.0,1296],"文钦":[49.2,44.5,44.0,45.1,59388],"文鸯":[36.0,47.4,47.1,47.8,3395],"文鸳":[43.6,48.8,50.3,47.2,4966],"星丁奉":[47.0,49.9,50.3,49.5,14170],"星夏侯霸":[55.1,49.0,49.4,48.6,22706],"星太史慈":[35.4,40.4,36.7,43.9,2636],"星孙坚":[44.3,51.0,50.8,51.2,79724],"星孙尚香":[32.4,46.8,48.3,45.3,2373],"星张春华":[38.4,47.2,47.5,46.8,30766],"星张昭":[23.0,42.1,42.4,41.7,1220],"星张松":[40.9,45.6,45.7,45.5,1359],"星张让":[25.5,45.5,44.2,46.9,1300],"星张郃":[39.6,46.3,46.9,45.6,4277],"星文丑":[53.9,39.8,38.5,41.1,26007],"星曹仁":[53.3,48.4,48.1,48.7,144119],"星法正":[31.9,49.6,50.0,49.2,9221],"星荀彧":[28.7,47.7,48.8,46.2,2966],"星董允":[28.3,50.0,52.2,48.0,4143],"星董卓":[26.4,49.6,50.9,48.2,4233],"星蒋琬":[7.8,31.8,32.3,31.3,610],"星袁术":[26.5,46.8,48.8,44.7,3347],"星袁绍":[22.6,43.1,45.1,41.0,4330],"星诸葛瑾":[47.0,49.7,50.6,48.6,10295],"星颜良":[21.4,52.8,53.5,52.0,3995],"是仪":[37.6,49.9,50.8,48.9,1244],"曹丕":[1.6,43.8,46.9,41.0,2532],"曹仁":[3.6,28.0,30.3,26.0,519],"曹休":[17.0,36.3,34.3,38.1,1344],"曹冲":[28.5,46.5,47.3,45.8,7161],"曹华":[40.2,49.8,51.5,47.9,414],"曹叡":[27.7,49.1,50.1,47.9,6197],"曹婴":[45.3,47.8,46.9,48.7,10458],"曹媛":[38.1,40.1,40.2,40.1,1608],"曹安民":[17.3,42.8,41.4,44.8,661],"曹宪":[53.4,32.7,32.3,33.2,102048],"曹嵩":[16.7,46.8,47.0,46.4,875],"曹彰":[12.2,35.4,39.3,31.1,372],"曹性":[21.2,40.5,39.1,41.8,1295],"曹操":[20.0,38.5,39.3,37.5,134],"曹昂":[14.1,50.8,51.4,50.2,42577],"曹植":[14.4,38.7,36.8,40.5,1404],"曹洪":[0.0,27.6,22.5,32.0,445],"曹真":[14.0,40.3,37.5,42.8,1060],"曹纯":[30.8,47.9,47.9,47.9,7442],"曹节":[27.3,39.3,40.0,38.8,1485],"曹芳":[54.9,49.9,50.9,48.9,71734],"曹豹":[59.6,56.1,56.4,55.8,43778],"曹轶":[44.8,42.4,38.1,46.7,2087],"曹金玉":[40.6,47.9,48.1,47.6,19110],"曹髦":[34.4,53.1,52.1,53.9,118027],"木鹿大王":[55.7,52.2,51.5,53.0,15866],"朱佩兰":[26.9,44.7,44.1,45.3,608],"朱儁":[19.1,36.4,36.2,36.6,851],"朱建平":[42.1,47.0,47.5,46.6,6543],"朱桓":[25.1,45.5,44.6,46.2,2191],"朱治":[0.0,43.7,43.1,44.2,325],"朱灵":[25.6,44.8,42.0,47.4,2342],"朱然":[12.0,35.6,34.2,36.9,800],"朱铄":[26.9,48.0,47.8,48.3,2164],"李严":[14.4,39.8,39.1,40.5,735],"李丰":[11.5,43.1,42.9,43.3,416],"李傕":[31.5,39.6,37.8,41.3,4495],"李傕郭汜":[31.0,47.3,47.5,47.1,11465],"李儒":[22.2,42.1,43.2,40.9,3273],"李典":[26.1,31.7,26.9,36.5,814],"李婉":[11.3,39.6,41.6,37.9,1013],"李异谢旌":[40.7,50.9,49.3,52.7,21528],"李昭仪":[51.2,56.0,55.5,56.4,64556],"李肃":[7.7,34.5,35.0,34.1,97],"李采薇":[13.0,29.9,32.7,27.1,580],"杜夔":[42.9,51.9,52.1,51.7,4466],"杜夫人":[11.0,42.7,44.0,41.0,1226],"杜畿":[16.2,32.8,33.1,32.5,1177],"杜预":[35.4,46.2,47.6,44.8,1104],"来莺儿":[10.5,35.8,35.8,35.8,1265],"杨仪":[36.3,50.4,52.3,48.1,4644],"杨修":[8.2,42.2,40.6,43.5,820],"杨婉":[39.0,43.7,46.0,41.6,1259],"杨弘":[40.6,50.5,51.2,49.9,2241],"杨彪":[15.0,49.4,49.4,49.4,2292],"柏灵筠":[29.3,59.5,59.7,59.3,137876],"柳婒":[24.6,45.3,46.5,44.1,1502],"桓范":[33.0,48.0,49.3,46.6,2500],"桓阶":[33.7,57.1,57.0,57.1,78214],"桥蕤":[0.0,28.6,42.9,19.1,45],"梁兴":[29.7,45.0,43.8,46.1,18070],"樊玉凤":[35.4,47.4,48.2,46.6,2955],"樊稠":[11.3,41.0,41.9,40.3,302],"步练师":[0.0,40.2,44.2,37.0,821],"步骘":[5.7,36.4,38.6,34.1,828],"武关羽":[32.8,51.3,50.6,51.9,2398],"武安国":[19.2,37.2,35.1,39.5,1639],"武张飞":[72.7,55.0,53.6,56.5,16777],"武皇甫嵩":[78.2,45.5,45.2,45.9,26837],"武诸葛亮":[68.2,58.1,58.4,57.9,15455],"武陆抗":[76.8,57.2,56.3,58.2,16736],"武陆逊":[75.4,50.0,49.8,50.1,97235],"段巧笑":[29.6,40.2,41.2,39.2,9250],"段煨":[10.5,38.6,35.4,41.3,548],"毌丘俭":[13.3,32.1,32.1,32.1,787],"沙摩柯":[30.0,42.5,42.8,42.3,6435],"沮授":[36.4,38.0,37.8,38.2,5809],"法正":[15.0,42.9,46.1,40.3,2761],"淳于琼":[12.7,45.5,47.4,43.8,1203],"清河公主":[32.2,40.5,40.2,40.9,7553],"滕公主":[42.1,45.0,45.4,44.6,21130],"滕胤":[24.0,38.7,39.1,38.3,1882],"滕芳兰":[22.0,65.6,66.2,65.0,87211],"满宠":[6.7,49.5,47.3,51.5,648],"潘凤":[21.9,47.1,46.2,47.9,1958],"潘淑":[37.0,48.5,49.8,47.3,1923],"潘濬":[11.7,32.8,34.8,31.2,722],"潘璋马忠":[11.2,35.8,40.1,32.6,736],"灵雎":[9.2,34.8,35.5,34.1,536],"牛辅":[42.9,53.6,53.6,53.6,12609],"牛金":[21.8,45.5,44.2,46.7,222],"王允":[18.7,31.5,30.3,32.7,310],"王元姬":[58.1,55.4,55.3,55.4,32867],"王双":[9.1,33.9,35.8,32.4,587],"王基":[13.8,34.4,36.2,32.7,607],"王威":[10.9,42.7,43.6,41.9,1442],"王平":[19.1,41.6,41.8,41.4,1788],"王异":[27.2,44.0,44.7,43.3,9796],"王悦":[8.0,34.6,33.9,35.2,838],"王昶":[45.5,49.0,49.9,48.0,17878],"王朗":[53.6,38.8,41.0,36.2,389],"王桃":[5.9,30.3,27.9,32.5,760],"王濬":[36.8,46.9,46.5,47.3,2535],"王烈":[45.5,47.6,48.7,46.4,6736],"王粲":[16.1,39.7,40.3,39.3,944],"王荣":[26.6,42.8,42.9,42.8,1645],"王越":[47.7,53.0,51.2,54.7,74125],"环怀瑾":[55.4,57.1,58.2,56.0,85760],"甄姬":[19.1,37.1,37.0,37.1,412],"甘夫人":[11.4,34.7,35.7,33.5,2622],"甘夫人糜夫人":[50.5,50.5,51.1,49.8,29249],"甘宁":[0.0,43.3,47.4,39.2,336],"田丰":[6.3,26.9,23.9,29.2,368],"田尚衣":[25.5,36.3,37.5,35.1,509],"田畴":[21.3,45.5,49.5,41.8,287],"界SP太史慈":[11.3,35.6,24.5,45.2,327],"界SP黄月英":[38.2,50.6,50.0,51.3,19949],"界于禁":[8.5,43.8,47.4,39.6,676],"界伏皇后":[8.7,29.3,28.9,29.6,437],"界全琮":[13.8,45.1,46.4,44.0,395],"界公孙渊":[16.7,45.0,45.7,44.4,341],"界公孙瓒":[31.8,46.6,47.6,45.5,7149],"界关兴张苞":[16.8,36.7,36.2,37.0,604],"界关平":[14.4,37.3,36.8,37.6,1908],"界关羽":[26.6,43.1,43.5,42.7,2918],"界凌统":[36.6,55.1,56.1,54.0,38894],"界刘备":[2.8,35.4,35.4,35.4,1207],"界刘封":[13.2,37.1,33.3,41.0,321],"界刘表":[9.9,40.0,43.5,37.5,256],"界刘谌":[17.9,41.9,41.2,42.6,1095],"界华佗":[4.6,34.8,33.6,35.8,1665],"界华雄":[11.5,33.0,33.9,32.1,910],"界司马懿":[14.2,36.3,37.9,34.8,1399],"界吕布":[30.7,43.0,41.9,44.0,5801],"界吕蒙":[6.2,22.8,22.2,23.3,526],"界吴国太":[0.0,37.2,39.0,35.8,352],"界吴懿":[42.8,42.6,42.9,42.2,49503],"界周仓":[4.5,38.0,34.4,41.5,388],"界周瑜":[8.4,25.7,26.2,25.2,672],"界夏侯惇":[10.7,40.9,42.9,38.9,2011],"界夏侯氏":[0.0,35.5,39.1,31.6,385],"界大乔":[21.2,28.8,27.5,30.0,1158],"界孙休":[26.8,44.5,46.1,42.6,915],"界孙尚香":[10.0,36.7,38.9,34.5,1433],"界孙权":[21.5,44.1,46.2,42.0,5756],"界孙登":[24.1,41.9,49.1,32.6,163],"界孙鲁班":[17.4,32.8,31.9,33.8,501],"界廖化":[7.6,34.5,28.2,39.2,313],"界张嶷":[22.2,36.5,38.7,34.1,394],"界张春华":[33.3,38.8,37.5,40.1,4297],"界张松":[21.5,40.2,39.3,40.8,1959],"界张辽":[12.6,30.9,31.9,30.1,1012],"界张飞":[21.6,39.9,40.6,39.3,3882],"界徐庶":[17.5,43.8,44.9,42.6,679],"界徐盛":[27.5,40.9,40.6,41.2,2178],"界文聘":[0.0,45.7,45.7,45.7,1100],"界曹休":[25.9,42.3,41.9,42.6,2751],"界曹冲":[20.4,38.9,37.8,39.9,990],"界曹叡":[9.6,47.4,48.1,45.9,5356],"界曹彰":[13.7,29.8,32.2,26.9,351],"界曹操":[15.8,30.3,29.2,31.2,958],"界曹植":[13.2,36.7,39.3,34.4,522],"界曹真":[21.9,49.0,47.5,50.5,3827],"界朱桓":[17.3,42.0,46.7,37.8,498],"界朱治":[5.7,49.2,49.4,49.0,3611],"界朱然":[31.2,43.8,43.4,44.2,1904],"界李儒":[22.9,41.6,44.4,38.1,1223],"界杜畿":[26.9,48.8,52.2,45.3,622],"界步练师":[0.0,33.4,33.3,33.5,383],"界沮授":[37.6,39.5,40.1,39.0,6031],"界法正":[15.8,47.7,49.2,46.0,4102],"界满宠":[20.2,50.1,50.0,50.3,4582],"界潘璋马忠":[10.9,31.4,36.1,27.4,284],"界王异":[33.2,50.6,50.6,50.5,9696],"界甄姬":[11.8,30.1,30.0,30.3,1350],"界甘宁":[5.4,38.4,39.2,37.4,997],"界程普":[10.4,39.8,36.2,44.1,384],"界简雍":[15.7,41.8,40.9,42.7,825],"界荀攸":[27.0,47.0,49.1,44.8,1319],"界蔡夫人":[2.8,36.2,35.1,37.4,196],"界虞翻":[5.7,43.4,47.1,39.2,219],"界许褚":[18.1,29.8,32.3,27.5,1386],"界诸葛亮":[15.9,26.3,28.0,24.9,921],"界诸葛诞":[16.4,29.1,33.3,24.4,147],"界貂蝉":[10.7,26.4,27.7,25.0,555],"界赵云":[10.9,33.2,35.1,31.7,966],"界郭嘉":[14.4,39.0,39.8,38.3,5403],"界郭图逢纪":[23.2,36.4,35.7,37.2,1194],"界郭淮":[12.9,35.1,37.5,32.9,336],"界郭皇后":[27.6,45.2,47.3,42.9,1840],"界钟会":[38.0,47.6,48.1,47.2,6694],"界钟繇":[10.1,42.8,40.8,44.4,576],"界陆逊":[10.2,29.6,31.6,27.7,1421],"界陈宫":[2.5,43.5,43.6,43.5,1622],"界陈群":[24.8,47.3,47.6,47.0,3087],"界韩当":[16.2,43.0,43.7,42.4,900],"界韩浩史涣":[10.2,35.0,29.4,39.3,216],"界顾雍":[22.0,38.0,38.8,37.4,301],"界马岱":[26.7,47.0,46.6,47.4,391],"界马忠":[11.1,46.2,44.0,50.0,288],"界马谡":[16.2,35.5,34.0,36.6,407],"界马超":[12.6,33.9,33.5,34.3,2129],"界高顺":[18.8,39.4,38.6,40.1,869],"界黄月英":[19.2,29.6,29.8,29.5,2528],"界黄盖":[21.2,43.6,43.5,43.8,4585],"留赞":[52.2,46.0,45.8,46.3,37314],"皇甫嵩":[24.5,47.9,52.2,44.0,342],"祖茂":[15.1,36.3,39.0,33.8,763],"祝融":[16.0,35.9,34.2,37.2,1132],"神关羽":[36.2,49.3,50.7,47.8,7930],"神典韦":[39.4,48.5,48.6,48.4,134787],"神刘备":[35.1,56.7,56.2,57.3,14599],"神华佗":[32.6,50.4,50.6,50.2,13058],"神司马懿":[19.9,41.3,44.4,38.1,1654],"神吕布":[14.5,34.3,32.9,35.4,1103],"神吕蒙":[21.4,38.7,37.0,40.2,1870],"神周瑜":[7.9,35.3,39.0,32.0,1019],"神姜维":[22.9,43.5,42.6,44.4,3717],"神孙权":[58.6,39.1,41.2,37.0,25034],"神庞统":[62.2,48.5,47.6,49.4,156759],"神张角":[63.8,59.3,59.3,59.2,39631],"神张辽":[42.9,59.3,59.4,59.3,142626],"神张飞":[68.5,48.2,47.9,48.6,235100],"神曹丕":[60.1,57.6,58.4,56.6,139037],"神曹操":[24.7,29.5,30.8,28.5,591],"神甘宁":[43.1,47.7,49.2,45.6,65205],"神许褚":[41.8,53.4,53.4,53.3,2717],"神诸葛亮":[22.3,45.8,45.8,45.8,3711],"神赵云":[21.4,49.6,50.1,49.1,29584],"神邓艾":[45.3,43.1,42.5,43.7,6515],"神钟会":[56.1,51.8,51.6,52.0,30009],"神陆逊":[25.5,49.5,51.2,47.7,7590],"神马超":[46.5,53.7,53.3,54.2,41771],"神黄忠":[78.7,46.3,45.6,47.1,143865],"祢衡":[21.8,41.6,44.1,38.9,4044],"秦宓":[22.0,51.0,51.6,50.5,44695],"秦宜禄":[11.8,36.8,37.4,36.2,951],"秦朗":[43.4,42.5,44.0,40.9,1082],"程昱":[28.9,48.9,49.6,48.1,2013],"程普":[9.9,37.3,37.6,37.1,564],"程秉":[15.6,46.1,49.6,43.0,314],"穆顺":[17.2,37.4,32.8,41.0,827],"童渊":[22.7,45.1,47.9,41.6,1077],"笮融":[41.2,47.0,48.0,45.8,10855],"简雍":[14.9,35.4,37.4,33.7,770],"管亥":[35.7,49.1,49.2,48.9,3161],"管宁":[41.4,53.1,53.6,52.6,41405],"管辂":[12.1,39.1,42.2,34.3,632],"糜夫人":[18.6,33.6,37.1,29.3,2785],"糜竺":[12.7,45.1,44.9,45.4,626],"糜芳傅士仁":[26.2,40.6,34.6,46.8,315],"纪灵":[13.3,40.0,38.1,41.7,774],"羊祜":[35.8,51.9,52.3,51.5,16224],"胡昭":[33.6,45.4,45.8,44.6,1522],"胡班":[28.7,46.3,46.3,46.4,2405],"胡车儿":[16.1,41.7,43.4,40.4,350],"胡遵":[20.1,45.0,45.4,44.7,10201],"胡金定":[4.0,49.5,51.3,47.3,1555],"臧霸":[7.3,36.2,35.8,36.6,667],"芮姬":[34.2,46.2,44.3,48.0,3926],"花鬘":[26.7,36.3,38.6,33.7,455],"苏越":[52.8,52.6,50.4,54.7,2797],"苏飞":[1.8,52.2,52.2,52.2,28409],"荀勖":[68.5,53.4,53.7,53.0,178184],"荀彧":[8.5,32.8,40.3,25.9,373],"荀攸":[25.5,43.2,45.9,40.8,2574],"荀谌":[38.0,44.0,42.7,45.4,5828],"莫琼树":[16.0,47.8,47.6,48.0,3158],"葛玄":[31.3,46.8,47.5,46.1,2622],"董允":[13.3,39.1,38.8,39.4,352],"董卓":[18.5,36.9,36.2,37.4,1357],"董承":[15.2,36.6,38.2,34.9,460],"董昭":[18.1,48.0,49.2,46.8,1893],"董白":[9.3,33.9,35.1,32.8,1268],"董絮":[39.2,48.0,48.8,47.3,7561],"董绾":[30.1,44.9,45.2,44.7,744],"董翓":[30.6,43.2,43.7,42.7,1272],"董贵人":[15.8,49.8,48.8,50.8,281],"蒋干":[24.2,40.1,43.1,37.4,678],"蒋琬费祎":[6.2,32.5,31.5,33.6,705],"蒋钦":[18.4,38.5,36.4,40.3,1797],"蒯祺":[26.0,39.6,40.0,39.2,1149],"蒯良蒯越":[11.8,47.7,51.2,44.2,483],"蒲元":[39.0,51.3,52.2,49.6,75530],"蔡夫人":[9.5,30.1,26.9,33.0,440],"蔡文姬":[7.1,43.4,43.8,43.0,6551],"蔡瑁张允":[26.6,38.8,37.7,40.0,4246],"蔡邕":[3.8,33.9,32.9,34.8,638],"蔡阳":[21.1,41.6,40.6,42.4,1292],"薛灵芸":[36.2,50.6,52.7,48.2,43949],"薛综":[4.8,29.8,26.6,31.9,726],"虞翻":[9.6,36.8,36.8,36.8,419],"袁姬":[39.8,43.4,45.0,41.8,3105],"袁术":[10.1,32.6,33.5,32.0,735],"袁绍":[6.0,21.0,17.9,23.8,395],"袁胤":[47.8,45.2,45.3,45.0,96826],"袁谭袁尚袁熙":[30.9,48.8,43.8,53.7,871],"裴元绍":[40.0,42.7,47.5,37.1,140],"裴秀":[46.0,47.7,48.7,46.7,30931],"许劭":[37.9,54.3,55.4,53.1,77752],"许攸":[32.7,48.4,49.0,47.7,13060],"许褚":[8.9,30.1,27.9,31.9,279],"许贡":[9.1,34.2,34.2,34.2,801],"许靖":[50.6,50.9,50.8,51.0,53764],"诸葛京":[34.6,56.1,55.3,56.8,40996],"诸葛亮":[16.8,26.6,27.2,26.0,338],"诸葛均":[50.1,52.2,52.1,52.3,41176],"诸葛尚":[17.1,48.2,49.3,46.3,3129],"诸葛恪":[20.6,41.2,39.6,42.7,2802],"诸葛果":[11.9,39.5,43.9,35.1,631],"诸葛梦雪":[39.4,48.3,48.5,48.0,1883],"诸葛瑾":[7.3,37.8,37.8,37.8,1448],"诸葛瞻":[28.8,42.5,43.7,41.3,3296],"诸葛若雪":[23.8,46.5,47.1,45.9,19957],"诸葛诞":[18.8,36.4,37.7,35.2,847],"谋关平":[20.6,41.0,41.9,40.0,964],"谋关羽":[60.2,58.1,58.1,58.0,91011],"谋典韦":[45.4,46.1,46.7,45.4,996],"谋刘协":[27.6,38.4,43.7,33.1,554],"谋刘璋":[25.0,49.6,50.2,48.9,3389],"谋司马师":[49.8,47.6,47.9,47.2,140143],"谋司马懿":[38.4,39.4,38.9,39.9,2327],"谋吕蒙":[33.8,43.4,43.1,43.7,3829],"谋吴懿":[37.5,56.8,56.8,56.7,65694],"谋周瑜":[48.2,50.8,50.6,51.0,9778],"谋姜维":[60.1,47.0,46.9,47.2,76255],"谋庞统":[58.5,58.4,58.7,58.0,42845],"谋张任":[43.7,48.2,46.4,50.2,23528],"谋张绣":[25.6,47.9,48.5,47.3,12577],"谋徐盛":[47.5,51.6,50.9,52.4,76635],"谋曹昂":[25.6,47.3,47.5,47.1,4429],"谋曹洪":[45.6,36.6,36.5,36.8,6020],"谋曹爽":[42.4,49.5,49.0,50.1,2470],"谋朱然":[39.2,53.3,53.8,52.8,20892],"谋杨奉":[31.3,57.8,58.1,57.5,38728],"谋沮授":[46.3,55.9,54.3,57.6,11162],"谋法正":[49.7,47.0,47.3,46.7,7133],"谋淳于琼":[29.9,47.9,49.2,46.5,4973],"谋王凌":[17.5,38.6,36.2,42.0,226],"谋王平":[56.5,55.9,57.3,54.4,65279],"谋程昱":[45.8,56.3,55.8,56.9,13338],"谋程普":[38.1,53.5,53.4,53.5,45677],"谋胡烈":[6.9,43.9,44.6,43.3,3621],"谋胡车儿":[37.3,51.2,48.7,53.6,358],"谋荀彧":[49.7,42.2,42.5,41.9,12560],"谋董承":[25.2,51.7,52.2,51.1,8656],"谋蒋干":[47.6,45.6,46.2,44.9,1523],"谋蒋济":[51.7,55.6,54.1,57.2,10477],"谋许攸":[60.8,43.0,42.2,43.9,80378],"谋诸葛亮":[62.7,68.6,68.5,68.8,160721],"谋诸葛瑾":[36.4,51.8,51.8,51.8,2011],"谋贾诩":[20.8,44.6,42.3,47.2,324],"谋邓艾":[49.7,41.3,41.6,41.1,77821],"谋郭嘉":[44.7,44.3,46.2,42.3,8704],"谋钟会":[60.4,58.0,58.5,57.5,127176],"谋陆逊":[49.9,51.6,50.6,52.6,9198],"谋陈琳":[39.6,45.0,43.5,46.6,3528],"谋马谡":[43.4,63.0,63.2,62.8,112621],"谋骆统":[50.0,51.0,51.0,51.0,323992],"谋鲁肃":[56.7,49.6,49.4,49.9,3708],"谋黄权":[20.1,52.9,53.5,52.2,55818],"谋黄盖":[47.5,47.1,45.7,48.5,125121],"谢灵毓":[28.3,41.3,40.0,42.5,329],"谯周":[16.0,39.0,39.1,38.9,1134],"貂蝉":[11.3,30.6,31.6,29.7,192],"费曜":[11.5,34.9,36.6,33.6,345],"贺齐":[12.9,39.6,39.7,39.6,1453],"贾充":[30.6,49.0,49.0,48.9,13358],"贾诩":[22.3,34.8,41.2,28.6,313],"赵云":[11.4,30.6,25.0,36.5,143],"赵俨":[32.9,48.0,48.3,47.8,2756],"赵嫣":[24.8,44.7,44.8,44.7,1736],"赵忠":[16.7,41.0,43.0,39.5,470],"赵昂":[31.6,48.0,48.2,47.8,91743],"赵直":[23.5,42.0,43.3,40.7,980],"赵统赵广":[27.9,42.0,41.5,42.5,4171],"赵襄":[37.9,48.2,47.2,48.9,32825],"蹋顿":[14.7,34.9,35.1,34.7,912],"车胄":[16.6,31.8,33.0,30.7,733],"轲比能":[25.9,40.4,39.9,40.9,1804],"辛宪英":[22.5,39.0,36.3,41.9,725],"辛毗":[9.1,26.3,36.8,15.8,49],"邓艾":[18.8,34.4,36.9,32.4,349],"邓芝":[31.6,43.1,45.6,40.6,2329],"邢道荣":[18.5,43.0,41.3,44.4,1490],"邹氏":[14.2,34.5,36.1,33.0,722],"郑浑":[45.4,52.1,51.0,53.1,2399],"郝昭":[11.6,41.9,44.6,38.9,2255],"郝萌":[31.9,46.5,51.3,43.0,637],"郤正":[41.3,43.3,43.0,43.6,1316],"郭嘉":[28.4,40.1,39.8,40.3,633],"郭图逄纪":[21.5,35.4,35.1,35.8,1273],"郭汜":[9.1,35.0,31.5,38.2,468],"郭淮":[17.1,33.7,33.3,34.1,357],"郭照":[45.6,46.2,46.1,46.2,5939],"郭皇后":[8.3,32.6,29.4,35.6,417],"郭缇萦":[52.9,47.8,47.9,47.7,19064],"钟会":[32.7,42.4,43.4,41.5,3686],"钟毓":[66.3,48.6,47.7,49.5,329561],"钟繇":[16.8,46.6,46.0,47.0,1842],"阎柔":[16.4,48.8,49.5,48.0,21912],"阎象":[63.3,45.9,45.6,46.2,76300],"阚泽":[8.1,35.6,38.0,33.3,1374],"阮瑀":[31.0,49.4,48.4,50.3,1377],"阮籍":[37.0,48.7,49.0,48.4,4585],"陆凯":[41.4,51.7,51.9,51.6,1149],"陆抗":[19.5,37.4,39.9,34.8,1071],"陆文漪":[31.6,52.6,53.9,50.9,10770],"陆绩":[19.2,44.9,45.0,44.8,1470],"陆逊":[17.6,31.2,34.5,28.6,788],"陆郁生":[5.4,28.9,29.8,28.1,714],"陈到":[12.6,39.5,39.8,39.2,1773],"陈宫":[5.2,42.4,42.6,42.1,3402],"陈式":[48.0,44.3,44.0,44.7,113512],"陈武董袭":[8.1,27.8,28.1,27.4,385],"陈泰":[40.5,53.7,53.1,54.4,19722],"陈珪":[21.7,61.4,61.7,61.0,164867],"陈琳":[33.3,44.3,43.3,45.2,454],"陈登":[34.5,45.8,47.3,44.3,940],"陈矫":[16.7,45.0,49.1,39.8,218],"陈群":[12.6,42.3,42.1,42.5,2339],"陶璜":[26.7,41.3,42.5,40.2,4603],"陶谦":[9.3,38.5,41.9,35.1,1443],"雷薄":[27.5,36.3,36.0,36.5,1404],"雷铜":[20.7,44.5,44.3,44.7,1708],"霍峻":[28.2,46.0,33.3,56.6,178],"韩嵩":[30.1,44.7,44.7,44.8,5700],"韩当":[12.6,38.1,39.1,37.2,1045],"韩浩史涣":[12.4,39.8,41.0,38.7,729],"韩遂":[27.4,47.9,48.3,47.6,724],"韩馥":[20.8,46.7,48.6,44.8,1626],"韩龙":[16.1,48.9,45.8,51.4,617],"顾雍":[7.5,35.9,33.6,37.7,661],"颜良文丑":[2.9,28.4,28.9,27.8,394],"马云騄":[21.3,41.1,43.8,38.2,1482],"马伶俐":[25.9,49.7,55.4,43.5,494],"马岱":[25.3,41.2,43.4,39.0,1311],"马忠":[4.3,33.0,31.2,34.6,304],"马日磾":[25.1,37.9,40.2,35.7,1579],"马腾":[4.7,45.0,45.1,45.0,3851],"马谡":[9.8,35.3,37.2,33.8,761],"马超":[7.8,32.4,34.2,31.1,281],"马邈":[43.4,61.3,62.2,60.3,222897],"马钧":[42.2,40.4,39.5,41.3,81138],"马铁":[42.8,47.9,47.2,48.6,3521],"骆统":[46.3,47.5,47.8,47.2,9874],"高翔":[8.1,37.3,36.8,38.1,212],"高览":[15.8,43.3,46.1,40.4,551],"高顺":[10.9,39.6,42.8,37.2,996],"魏延":[18.0,30.3,32.0,28.9,5084],"魏讽":[68.7,38.9,39.2,38.6,95875],"鲁肃":[2.1,39.5,39.1,39.7,2447],"鲍三娘":[14.1,39.8,35.0,44.4,717],"麴义":[34.8,37.5,38.8,36.1,50836],"黄忠":[13.9,42.2,41.6,42.8,7068],"黄承彦":[31.5,52.3,50.7,53.4,28566],"黄月英":[26.7,36.0,31.2,39.6,343],"黄权":[13.2,45.5,45.8,45.1,1530],"黄皓":[23.0,32.7,32.7,32.6,341],"黄盖":[14.3,37.4,36.6,38.2,5200],"黄祖":[17.9,40.5,44.4,36.8,841],"黄舞蝶":[51.5,44.7,44.7,44.8,107636]},"elite":{"谋诸葛亮":[74.9,74.7,74.6,74.9,28583],"威马腾":[82.2,68.1,67.7,68.5,26706],"威董卓":[97.8,68.3,66.8,69.8,23227],"威张星彩":[74.8,73.2,73.2,73.1,21523],"威关银屏":[77.3,72.5,72.1,72.9,17107],"荀勖":[83.6,61.3,61.1,61.5,15519],"谋马谡":[58.2,69.7,69.9,69.5,14577],"威曹彰":[72.9,63.5,63.9,63.2,12467],"谋钟会":[72.4,64.8,65.6,64.0,12463],"谋关羽":[74.6,68.0,67.4,68.6,12377],"威刘备":[71.5,60.2,61.7,58.6,11839],"乐曹植":[90.5,48.6,47.2,50.0,10703],"张裕":[65.1,64.2,64.7,63.8,10656],"谋庞统":[69.5,66.4,65.8,66.9,8819],"钟毓":[79.3,54.0,51.8,55.4,8728],"武皇甫嵩":[85.2,53.4,52.7,54.2,7441],"马邈":[56.7,62.7,63.9,61.5,7168],"环怀瑾":[64.0,64.0,64.0,64.1,6779],"滕芳兰":[28.7,67.1,67.7,66.5,6773],"威张辽":[78.8,50.2,50.2,50.3,6744],"曹豹":[70.1,64.8,64.2,65.4,6629],"李昭仪":[64.9,70.3,70.0,70.5,6353],"武张飞":[79.9,61.9,60.4,63.5,6050],"武陆抗":[84.0,61.0,60.7,61.3,5874],"威公孙瓒":[76.1,53.6,52.9,54.4,5762],"神张角":[73.3,66.9,67.0,66.8,5591],"乐大乔":[70.8,58.2,56.9,59.6,5370],"武陆逊":[78.5,51.2,51.8,50.5,5308],"神曹丕":[66.8,58.9,59.2,58.7,5292],"威马超":[74.5,56.8,55.6,57.4,5153],"桓阶":[57.6,68.8,67.7,69.9,4846],"刘懿君":[56.8,68.6,69.0,68.3,4675],"陈珪":[20.0,63.6,64.3,63.0,4452],"崔芷":[45.4,62.8,63.3,62.3,4311],"谋王平":[68.3,65.6,65.9,65.3,3833],"神黄忠":[82.2,50.3,47.4,53.2,3729],"刘璿":[58.7,61.6,61.7,61.3,3420],"徐妏":[63.4,67.8,66.7,68.8,3367],"乐蔡文姬":[50.5,59.6,61.4,57.7,3352],"谋沮授":[58.3,64.1,61.6,66.6,3121],"神张飞":[73.2,49.0,48.0,50.2,3028],"谋骆统":[57.6,56.3,55.1,57.5,3011],"谋蒋济":[60.7,61.1,59.5,62.6,3002],"谋吴懿":[41.0,64.1,63.7,64.5,2937],"谋程昱":[58.3,67.0,65.8,68.0,2869],"张琪瑛":[73.1,51.6,52.2,51.0,2796],"史阿":[60.7,68.8,69.4,68.2,2786],"王元姬":[66.7,62.1,61.6,62.6,2756],"凌操":[47.2,60.4,59.2,61.7,2711],"阎象":[74.8,53.5,53.1,53.8,2618],"武诸葛亮":[73.6,59.4,60.9,57.8,2573],"谋许攸":[71.8,44.7,43.0,46.4,2515],"柏灵筠":[35.1,62.7,62.6,62.9,2490],"凌烈":[69.2,56.0,54.6,57.4,2278],"魏讽":[79.2,45.4,43.8,47.4,2273],"谋程普":[49.0,60.5,59.6,61.3,2272],"神张辽":[43.5,60.9,61.6,60.3,2228],"神庞统":[69.8,51.8,52.4,51.2,2210],"谋杨奉":[44.4,65.0,64.1,65.8,2165],"一测谋刘表":[89.8,83.0,84.7,81.3,2018],"王越":[52.5,56.6,53.0,59.6,1955],"威孙权":[60.3,55.7,57.5,52.5,1951],"诸葛均":[62.4,62.2,61.0,63.6,1912],"许劭":[55.9,60.3,60.9,59.8,1886],"SP赵云":[59.7,60.6,57.3,64.3,1880],"威孙尚香":[72.8,56.0,54.4,57.9,1806],"威孙策":[71.2,57.2,55.7,58.8,1794],"周宣":[69.2,50.0,50.8,49.1,1744],"谋周瑜":[63.2,63.6,62.9,64.3,1723],"任婉":[61.9,57.4,58.0,55.6,1723],"乐蔡邕":[63.1,59.9,60.6,59.2,1715],"威曹丕":[63.7,56.0,53.9,58.3,1689],"谋姜维":[62.8,47.7,50.0,45.3,1647],"神刘备":[42.2,65.7,63.6,67.9,1513],"星孙坚":[51.2,55.4,54.5,56.3,1476],"谋陆逊":[63.4,60.9,57.0,64.2,1450],"吕据":[65.9,56.3,56.4,56.3,1383],"诸葛若雪":[32.8,53.7,54.2,53.1,1305],"夏侯玄":[71.6,58.5,59.2,57.7,1237],"威曹操":[73.7,56.0,56.0,56.0,1196],"SP祝融":[60.8,65.5,66.4,64.5,1176],"一测体验四号":[74.5,72.0,72.6,71.5,1099],"谋朱然":[61.1,57.2,56.5,58.0,1099],"裴秀":[55.1,56.9,56.9,56.9,1052],"诸葛京":[38.5,57.6,55.7,58.6,1028],"吉邈吉穆":[58.0,65.9,64.5,67.7,1024],"一测颜良":[77.3,77.8,78.3,77.3,1019],"吴质":[63.4,47.3,47.0,47.8,1004],"星夏侯霸":[63.9,57.0,57.0,57.0,976],"牛辅":[54.9,61.5,65.9,57.8,938],"乐貂蝉":[68.9,41.4,45.5,37.2,904],"二测神貂蝉":[40.0,72.9,73.6,72.3,871],"夏侯徽":[56.2,51.3,54.4,48.3,817],"谋黄权":[15.4,59.4,60.1,58.4,813],"星曹仁":[60.9,51.4,50.4,52.5,802],"一测鲍信":[50.8,74.7,76.5,73.2,774],"星诸葛瑾":[52.0,56.3,57.2,55.4,757],"一测郑玄":[63.5,63.5,66.9,60.3,746],"谋张任":[56.2,64.2,59.3,69.3,692],"谋司马师":[54.1,52.1,49.8,54.5,687],"改鲍三娘":[70.5,70.1,67.9,72.6,668],"陆文漪":[52.0,58.1,57.3,59.2,646],"陈泰":[46.0,56.0,56.4,55.5,638],"张嫙":[60.7,43.4,48.1,37.9,633],"一测谋陆逊改":[58.7,66.6,66.5,66.7,628],"刘晔":[59.9,50.0,46.6,53.6,625],"神典韦":[50.8,49.7,47.3,52.6,574],"曹宪":[65.9,39.0,40.5,37.1,555],"神甘宁":[51.8,56.6,58.5,54.3,539],"庞山民":[49.2,37.9,43.3,33.7,525],"二测张昭":[79.5,83.0,81.6,84.3,524],"夏侯恩":[34.2,59.0,58.6,59.3,516],"威吕布":[61.3,38.5,36.7,40.0,510],"段巧笑":[49.4,48.4,44.6,52.5,507],"刘焉":[39.5,44.1,49.1,38.8,505],"伍孚":[63.2,47.8,52.0,44.1,496],"张世平":[47.4,68.1,69.3,67.1,490],"乐小乔":[54.5,49.7,46.0,52.7,490],"二测李娴":[51.1,51.7,49.5,53.8,485],"谋鲁肃":[64.2,62.4,62.9,62.0,482],"张恭":[51.4,66.2,67.3,65.1,457],"管宁":[53.0,61.6,62.7,60.4,457],"苏越":[60.4,59.9,54.3,64.7,454],"一测体验三号":[72.8,64.9,68.3,61.4,440],"戏志才":[0.0,60.5,56.0,64.1,439],"张曼成":[65.7,56.0,57.3,54.6,438],"木鹿大王":[62.1,54.5,58.9,49.6,426],"孙鲁育":[0.0,52.8,55.9,49.5,414],"界凌统":[43.0,61.2,56.4,65.8,396],"神关羽":[39.5,62.2,62.8,61.4,391],"一测向宠改":[38.3,67.1,66.5,67.7,387],"赵昂":[23.1,50.8,51.0,50.6,383],"黄舞蝶":[55.1,40.4,42.4,37.8,381],"孙綝":[42.0,52.4,54.4,50.0,377],"神钟会":[58.2,55.1,61.5,50.0,365],"荀谌":[52.8,50.9,50.0,51.6,353],"庞会":[67.9,57.5,50.8,63.2,353],"诸葛梦雪":[52.7,53.2,54.2,52.2,343],"曹髦":[42.9,58.6,55.4,59.8,340],"于毒":[61.7,58.8,60.0,57.8,323],"郑浑":[62.9,66.3,64.7,67.9,313],"袁谭袁尚袁熙":[47.9,52.9,46.6,59.5,312],"陈式":[61.9,40.9,31.7,51.1,303],"黄忠":[6.8,50.7,49.1,52.1,303],"界孙权":[16.3,49.0,51.0,46.9,290],"侯成":[25.0,63.7,60.7,65.8,283],"神孙权":[61.0,45.2,47.6,42.9,260],"谋黄盖":[44.2,45.7,41.2,50.0,251],"黄盖":[15.9,53.3,43.5,63.6,234],"二测谋兀突骨":[43.5,62.8,59.8,66.3,234],"谋荀彧":[63.0,47.7,52.2,42.9,225],"薛灵芸":[44.4,59.3,60.8,56.5,212],"是仪":[62.1,60.9,62.1,59.5,208],"一测谋孔融":[23.9,56.4,59.0,53.4,202],"关宁":[67.3,50.0,45.5,54.2,202],"苏飞":[0.0,60.8,62.2,58.3,200],"刘巴":[0.0,65.8,65.7,66.0,200],"谋邓艾":[59.3,44.4,38.9,50.0,198],"葛玄":[42.1,51.8,57.1,47.4,196],"蔡瑁张允":[33.3,50.0,45.7,61.5,195],"周善":[0.0,54.4,52.8,55.8,188],"界吕布":[26.1,49.1,46.6,51.7,187],"万年公主":[33.3,53.2,50.8,55.9,184],"武关羽":[50.0,60.1,65.1,55.8,184],"谋刘璋":[41.7,58.1,58.5,57.9,184],"侯昭宁":[40.0,59.0,59.0,59.0,179],"胡班":[36.4,64.8,56.1,72.3,177],"庞宏":[47.3,44.0,30.8,58.3,175],"郭缇萦":[64.9,45.8,46.7,44.4,173],"界黄盖":[33.3,46.7,49.4,43.3,170],"谋徐盛":[59.8,48.8,47.1,51.4,168],"丁尚涴":[0.0,59.0,61.7,56.5,167],"黄承彦":[33.3,54.0,43.6,57.3,166],"吴范":[75.0,57.3,53.8,61.0,161],"张瑾云":[46.0,54.6,58.6,48.7,160],"许靖":[45.9,49.5,44.7,53.8,160],"马钧":[40.9,46.4,46.2,46.7,160],"周泰":[16.7,51.0,46.2,54.5,159],"董翓":[40.6,53.2,57.1,50.0,158],"界关羽":[19.4,47.9,43.1,52.4,157],"曹芳":[45.8,52.3,56.1,48.5,156],"二测谋孔融":[71.7,71.8,71.7,71.9,156],"神马超":[39.7,64.8,66.0,63.4,156],"马铁":[55.8,60.2,57.1,63.0,155],"文钦":[58.2,53.1,53.6,52.4,152],"星张松":[51.4,64.3,61.2,66.7,147],"李傕郭汜":[37.1,52.0,55.6,47.9,137],"赵嫣":[40.0,51.2,44.8,57.1,136],"谋张绣":[0.0,46.5,49.1,44.3,131],"星文丑":[54.4,53.6,53.8,53.3,131],"袁胤":[67.6,38.5,40.5,36.7,128],"一测星李儒":[0.0,44.4,44.8,44.1,126],"莫琼树":[25.0,62.3,63.6,61.2,126],"神赵云":[0.0,58.1,60.0,56.2,126],"雷薄":[40.9,37.8,38.9,36.8,125],"乐诸葛果":[49.5,30.8,0.0,40.0,124],"孙和":[51.8,60.4,65.5,52.6,123],"孙寒华":[51.3,53.1,51.2,55.0,120],"界黄月英":[21.8,33.3,33.3,33.3,117],"杨弘":[60.7,64.4,61.2,68.4,115],"蒲元":[39.1,57.1,59.7,52.9,114],"卞玥":[55.6,48.4,40.4,56.2,113],"刘理":[60.4,56.2,50.0,65.4,112],"星荀彧":[19.1,58.2,59.6,56.4,112],"界郭图逢纪":[31.4,37.3,42.9,29.2,110],"界张飞":[21.1,61.5,60.7,62.5,109],"丘力居":[33.3,40.0,30.0,60.0,108],"胡昭":[52.4,52.4,56.2,47.2,105],"乐祢衡":[69.8,61.7,55.2,67.7,103],"刘辟":[22.7,49.4,54.8,43.6,103],"宣公主":[null,63.7,67.4,60.7,102],"SP马超":[27.5,44.9,44.0,45.8,100],"郝萌":[32.7,48.9,53.8,46.9,100],"魏延":[18.3,48.1,50.0,45.5,98],"赵襄":[37.2,46.7,58.3,42.4,96],"谋吕蒙":[52.7,46.2,40.0,50.0,94],"二测星李儒":[54.5,57.8,59.5,56.1,94],"界郭嘉":[11.8,50.0,53.5,45.5,93],"崔令仪":[54.5,54.0,57.9,50.0,92],"阎柔":[0.0,62.5,62.5,62.5,92],"赵直":[36.8,50.0,48.7,51.5,91],"全惠解":[53.5,47.9,40.0,53.6,91],"曹昂":[null,61.1,63.3,58.5,90],"秦宓":[18.2,62.3,61.4,63.6,88],"陈登":[62.5,54.4,56.1,52.6,87],"潘淑":[50.0,59.7,66.7,55.8,87],"乐邹氏":[50.0,50.6,47.4,53.7,85],"乐周妃":[0.0,56.0,61.1,51.3,85],"界甄姬":[20.0,41.4,50.0,30.8,84],"星董允":[25.0,60.0,58.5,61.5,84],"秦朗":[58.6,40.0,30.8,50.0,83],"界孙尚香":[0.0,49.3,54.8,41.9,82],"文鸳":[56.2,67.2,63.9,71.4,80],"杨仪":[44.4,62.7,62.1,63.3,77],"界简雍":[17.0,51.7,50.0,53.3,76],"蔡文姬":[null,44.7,48.8,40.0,76],"甘夫人糜夫人":[48.6,52.5,52.4,52.6,75],"周不疑":[33.3,47.2,40.8,60.9,75],"诸葛恪":[14.6,38.2,17.6,58.8,75],"界SP黄月英":[37.5,50.0,57.1,42.1,72],"卞喜":[51.3,39.4,33.3,46.7,72],"杜预":[45.0,60.8,63.6,55.6,71],"神华佗":[40.0,48.4,38.7,57.6,69],"李典":[26.8,39.3,41.7,37.5,69],"阮瑀":[33.3,48.2,52.6,46.0,68],"谋诸葛瑾":[18.2,58.2,62.5,52.2,66],"张怀":[45.5,40.9,30.0,50.0,66],"王基":[13.5,57.1,66.7,50.0,65],"董贵人":[0.0,59.7,63.0,57.1,64],"界张春华":[34.8,55.6,60.0,50.0,64],"界夏侯惇":[0.0,46.0,46.4,45.7,64],"界司马懿":[22.2,40.0,46.2,34.5,64],"神邓艾":[34.0,75.0,100.0,50.0,62],"留赞":[52.5,61.9,60.0,63.6,61],"界许褚":[22.5,28.6,20.0,36.4,61],"孙礼":[32.1,60.6,66.7,53.3,61],"界甘宁":[0.0,60.3,61.8,58.3,61],"关银屏":[13.5,41.7,45.5,38.5,61],"界刘备":[null,36.7,38.7,34.5,60],"界华雄":[4.5,44.7,58.8,33.3,60],"韩嵩":[21.1,65.8,60.9,72.2,60],"王昶":[58.3,47.1,35.0,64.3,58],"孙桓":[40.0,63.8,66.7,60.9,57],"贾充":[0.0,50.9,56.7,44.0,56],"神司马懿":[21.2,72.7,64.3,87.5,55],"柳婒":[0.0,51.9,40.9,60.0,54],"谋郭嘉":[28.1,59.1,64.3,50.0,54],"诸葛尚":[0.0,54.2,65.4,40.9,53],"界陆逊":[18.9,12.5,25.0,0.0,53],"马腾":[null,50.9,58.3,35.3,53],"王朗":[63.9,35.3,38.5,25.0,53],"潘濬":[31.6,32.4,37.5,27.8,53],"界周瑜":[20.7,45.8,64.3,20.0,53],"界华佗":[0.0,44.0,29.6,60.9,52],"谋董承":[25.0,52.1,47.6,55.6,52],"冯熙":[20.0,46.0,42.1,50.0,52],"严畯":[28.6,50.0,55.6,46.2,50],"界诸葛亮":[30.8,33.3,23.1,45.5,50],"神许褚":[33.3,63.4,52.9,70.8,50],"马伶俐":[25.0,53.3,52.9,53.8,50],"神陆逊":[37.5,56.1,54.2,58.8,49],"界张辽":[8.7,53.8,66.7,42.9,49],"界吴懿":[62.2,18.2,25.0,14.3,48],"颜良文丑":[10.7,52.6,50.0,55.6,47],"界曹彰":[21.7,25.0,26.7,22.2,47],"张昌蒲":[0.0,57.8,63.6,52.2,46],"界荀攸":[25.0,50.0,56.0,38.5,46],"张翼":[22.2,58.3,52.9,63.2,45],"轲比能":[25.0,29.4,33.3,27.3,45],"星丁奉":[54.5,56.5,64.3,44.4,45],"刘衿刘佩":[null,48.9,47.1,50.0,45],"界马超":[17.9,47.1,50.0,46.2,45],"王荣":[42.9,48.4,57.1,41.2,45],"杨婉":[42.9,50.0,55.6,41.7,44],"刘禅":[0.0,27.9,29.6,25.0,44],"樊玉凤":[55.6,51.4,41.7,56.5,44],"界大乔":[33.3,59.1,77.8,46.2,43],"笮融":[46.2,40.0,42.3,25.0,43],"王威":[0.0,56.7,46.2,64.7,43],"界曹真":[0.0,56.8,58.8,55.0,43],"乐就":[45.5,71.9,66.7,76.5,43],"邓艾":[39.1,30.0,37.5,25.0,43],"界郭淮":[6.2,48.1,38.5,57.1,43],"庞凤衣":[75.0,57.9,50.0,62.5,42],"谋曹爽":[69.2,65.5,60.0,71.4,42],"典韦":[6.7,50.0,50.0,50.0,41],"太史慈":[4.0,62.5,62.5,62.5,41],"张媱":[35.3,54.2,66.7,41.7,41],"向朗":[33.3,43.8,41.2,46.7,41],"董絮":[66.7,55.9,60.0,50.0,40],"谯周":[20.0,45.0,30.0,60.0,40],"界曹植":[9.1,55.6,66.7,33.3,40],"界步练师":[0.0,48.6,37.5,57.9,39],"马云騄":[26.1,56.2,50.0,66.7,39],"张奂":[40.9,58.8,75.0,20.0,39],"神诸葛亮":[0.0,62.2,58.8,65.0,39],"麴义":[47.4,100.0,100.0,null,39],"于吉":[0.0,32.0,30.8,33.3,39],"张星彩":[6.2,50.0,45.5,54.5,38],"谋法正":[58.3,71.4,60.0,77.8,38],"界朱治":[null,56.8,52.2,64.3,37],"界马谡":[13.0,28.6,25.0,30.0,37],"界SP太史慈":[10.0,41.2,27.3,66.7,37],"袁绍":[0.0,0.0,0.0,0.0,37],"张角":[18.8,38.1,25.0,46.2,37],"滕胤":[20.0,50.0,33.3,61.5,37],"严夫人":[0.0,45.7,46.7,45.0,37],"四测刘盼兮":[70.6,65.0,66.7,63.6,37],"陆凯":[42.9,65.2,50.0,81.8,37],"穆顺":[15.8,44.4,50.0,42.9,37],"界马忠":[0.0,60.7,85.7,35.7,36],"滕公主":[60.0,48.4,61.5,38.9,36],"一测谋孟获":[53.8,68.2,76.9,55.6,35],"界文聘":[0.0,73.5,73.7,73.3,35],"界曹操":[0.0,44.0,50.0,38.5,35],"界关兴张苞":[19.1,64.3,80.0,55.6,35],"刘永":[null,58.8,65.0,50.0,34],"雷铜":[0.0,48.1,53.8,42.9,34],"界满宠":[50.0,46.7,38.5,52.9,34],"神姜维":[7.1,75.0,81.8,66.7,34],"冯妤":[37.5,50.0,57.9,28.6,34],"韩馥":[null,32.4,10.5,60.0,34],"界徐盛":[36.8,57.1,57.1,57.1,33],"谋蒋干":[65.4,57.1,75.0,33.3,33],"卑弥呼":[5.0,46.2,40.0,50.0,33],"孙瑜":[0.0,50.0,57.1,47.4,32],"界陈群":[22.2,47.8,33.3,63.6,32],"吕范":[25.0,50.0,47.1,54.5,32],"许攸":[57.1,48.0,46.2,50.0,32],"星法正":[66.7,65.2,66.7,63.6,32],"夏侯渊":[20.0,66.7,66.7,66.7,31],"荀彧":[30.0,33.3,20.0,45.5,31],"吴苋":[12.5,26.1,18.2,33.3,31],"界虞翻":[20.0,47.6,54.5,40.0,31],"神周瑜":[7.1,64.7,57.1,70.0,31],"伏完":[58.3,31.6,33.3,28.6,31],"曹仁":[16.7,58.3,64.3,50.0,30],"董承":[0.0,52.4,64.3,28.6,30],"张宝":[27.8,25.0,50.0,0.0,30],"关樾":[36.4,47.4,45.5,50.0,30],"谋胡车儿":[37.5,54.5,50.0,62.5,30],"郭汜":[7.1,56.2,75.0,37.5,30],"秦宜禄":[6.2,69.2,83.3,57.1,29],"星袁术":[0.0,56.0,63.6,50.0,29],"王烈":[20.0,54.2,56.2,50.0,29],"界法正":[null,51.7,58.8,41.7,29],"界刘谌":[0.0,33.3,33.3,33.3,29],"界郭皇后":[0.0,51.8,64.7,30.0,29],"界孙鲁班":[16.7,29.4,33.3,20.0,29],"邓芝":[21.1,55.6,60.0,50.0,28],"傅干":[40.0,34.8,43.8,14.3,28],"诸葛瑾":[0.0,55.0,50.0,57.1,28],"庞德":[7.1,50.0,50.0,50.0,28],"陆绩":[33.3,24.0,17.6,37.5,28],"张让":[null,57.1,33.3,75.0,28],"星张春华":[16.7,59.1,71.4,53.3,28],"界潘璋马忠":[6.7,38.5,33.3,42.9,28],"界吴国太":[0.0,48.0,38.5,58.3,27],"来莺儿":[9.1,62.5,83.3,50.0,27],"童渊":[42.9,42.1,37.5,45.5,26],"陈到":[0.0,50.0,44.4,57.1,26],"岑昏":[20.0,50.0,33.3,66.7,26],"郤正":[66.7,50.0,20.0,100.0,26],"界韩浩史涣":[22.2,29.4,30.0,28.6,26],"张梁":[0.0,33.3,20.0,42.9,26],"界徐庶":[33.3,39.1,33.3,50.0,26],"蒯祺":[63.6,40.0,55.6,16.7,26],"SP孙尚香":[0.0,36.4,46.2,22.2,26],"界吕蒙":[0.0,33.3,33.3,33.3,26],"吉平":[13.3,36.4,42.9,25.0,26],"乐进":[0.0,50.0,50.0,50.0,25],"董昭":[0.0,39.1,22.2,50.0,25],"胡遵":[0.0,42.9,50.0,33.3,25],"贾诩":[20.0,50.0,50.0,50.0,25],"李异谢旌":[47.1,75.0,80.0,66.7,25],"孙乾":[25.0,47.6,41.7,55.6,25],"吴普":[33.3,56.2,62.5,50.0,25],"卧龙诸葛亮":[0.0,45.0,41.7,50.0,24],"界伏皇后":[20.0,26.3,28.6,25.0,24],"界刘表":[25.0,43.8,33.3,57.1,24],"张绣":[50.0,50.0,60.0,41.7,24],"王粲":[9.1,23.1,25.0,22.2,24],"王平":[14.3,41.2,40.0,41.7,24],"星孙尚香":[25.0,50.0,50.0,50.0,24],"糜夫人":[33.3,38.9,44.4,33.3,24],"袁术":[11.1,46.7,57.1,37.5,24],"朱灵":[36.4,50.0,0.0,100.0,24],"董绾":[25.0,62.5,57.1,66.7,24],"蒯良蒯越":[0.0,47.1,80.0,33.3,23],"SP庞统":[11.1,42.9,40.0,44.4,23],"界赵云":[0.0,42.9,75.0,0.0,23],"曹纯":[0.0,52.6,62.5,45.5,23],"公孙度":[37.5,53.3,50.0,60.0,23],"界于禁":[0.0,31.6,30.0,33.3,23],"清河公主":[28.6,37.5,33.3,50.0,22],"卞夫人":[0.0,29.4,50.0,11.1,22],"灵雎":[15.4,55.6,66.7,33.3,22],"贺齐":[0.0,15.4,20.0,12.5,22],"郝昭":[0.0,45.0,30.0,60.0,22],"徐氏":[50.0,30.0,16.7,35.7,22],"刘备":[0.0,42.9,40.0,50.0,22],"谋曹洪":[75.0,50.0,40.0,60.0,22],"傅肜傅佥":[33.3,73.7,83.3,57.1,22],"张郃":[0.0,43.8,57.1,33.3,22],"界高顺":[8.3,70.0,71.4,66.7,22],"孙坚":[0.0,44.4,50.0,33.3,21],"赵俨":[25.0,61.5,100.0,44.4,21],"神吕蒙":[37.5,30.8,50.0,27.3,21],"姜维":[0.0,15.8,15.4,16.7,21],"界夏侯氏":[0.0,60.0,71.4,33.3,21],"SP蔡文姬":[0.0,50.0,57.1,40.0,21],"关羽":[0.0,35.7,28.6,42.9,21],"界王异":[45.5,50.0,50.0,50.0,21],"徐晃":[30.0,30.0,33.3,28.6,20],"李严":[25.0,56.2,63.6,40.0,20],"界貂蝉":[30.0,30.0,20.0,40.0,20],"大乔小乔":[11.1,45.5,16.7,80.0,20],"张鲁":[30.0,60.0,60.0,60.0,20],"界曹休":[36.4,87.5,66.7,100.0,19],"杨彪":[0.0,55.6,44.4,66.7,19],"潘凤":[25.0,46.7,41.7,66.7,19],"鲁肃":[0.0,50.0,55.6,44.4,19],"诸葛果":[0.0,58.3,50.0,66.7,19],"李采薇":[10.0,50.0,40.0,66.7,18],"马日磾":[30.0,62.5,25.0,100.0,18],"毌丘俭":[0.0,40.0,40.0,40.0,18],"程昱":[0.0,58.8,58.3,60.0,18],"孔融":[null,38.9,27.3,57.1,18],"何太后":[0.0,28.6,100.0,0.0,17],"辛宪英":[11.1,75.0,0.0,100.0,17],"界刘封":[20.0,42.9,50.0,33.3,17],"界孙登":[20.0,50.0,55.6,33.3,17],"唐咨":[36.4,66.7,100.0,33.3,17],"周妃":[0.0,30.8,40.0,0.0,17],"樊稠":[20.0,71.4,100.0,33.3,17],"孙亮":[0.0,38.5,50.0,20.0,17],"界顾雍":[0.0,53.3,33.3,66.7,17],"冯方":[40.0,83.3,83.3,83.3,17],"孙策":[38.5,0.0,0.0,0.0,17],"吴兰":[0.0,46.2,33.3,57.1,17],"宗预":[0.0,20.0,16.7,25.0,17],"董卓":[16.7,60.0,33.3,71.4,16],"步骘":[25.0,16.7,16.7,16.7,16],"曹节":[0.0,46.7,50.0,40.0,16],"孙狼":[75.0,87.5,75.0,100.0,16],"尹夫人":[null,56.2,55.6,57.1,16],"韩遂":[0.0,60.0,71.4,33.3,16],"杜夫人":[0.0,50.0,57.1,42.9,16],"界公孙渊":[66.7,53.8,42.9,66.7,16],"界程普":[0.0,50.0,40.0,60.0,16],"蒋琬费祎":[0.0,50.0,40.0,55.6,16],"胡车儿":[0.0,53.3,71.4,37.5,16],"刘琦":[14.3,25.0,25.0,25.0,15],"糜竺":[0.0,85.7,88.9,80.0,15],"徐荣":[87.5,71.4,100.0,33.3,15],"刘辩":[100.0,53.8,40.0,62.5,15],"界朱桓":[20.0,20.0,50.0,0.0,15],"许褚":[7.7,100.0,null,100.0,15],"界陈宫":[null,53.3,42.9,62.5,15],"周鲂":[16.7,44.4,0.0,66.7,15],"孙资刘放":[0.0,50.0,50.0,50.0,15],"刘协":[null,66.7,100.0,50.0,15],"董白":[0.0,33.3,25.0,40.0,15],"黄权":[null,57.1,57.1,57.1,14],"甘夫人":[0.0,30.8,14.3,50.0,14],"士燮":[33.3,0.0,0.0,0.0,14],"神吕布":[44.4,60.0,50.0,66.7,14],"曹嵩":[0.0,38.5,37.5,40.0,14],"张济":[42.9,42.9,0.0,60.0,14],"司马朗":[33.3,36.4,28.6,50.0,14],"界蔡夫人":[0.0,60.0,66.7,57.1,14],"祖茂":[25.0,33.3,0.0,50.0,14],"SP徐庶":[0.0,16.7,12.5,25.0,14],"王悦":[50.0,33.3,60.0,14.3,14],"唐姬":[null,50.0,41.7,100.0,14],"曹洪":[null,23.1,0.0,37.5,13],"董允":[66.7,20.0,20.0,20.0,13],"陶璜":[0.0,66.7,50.0,83.3,13],"管亥":[0.0,83.3,100.0,71.4,13],"界李儒":[20.0,66.7,50.0,100.0,13],"吕凯":[0.0,45.5,25.0,57.1,13],"杜夔":[60.0,37.5,33.3,50.0,13],"吴班":[50.0,0.0,0.0,null,13],"孟获":[12.5,0.0,0.0,0.0,13],"夏侯霸":[33.3,50.0,50.0,50.0,13],"张邈":[0.0,40.0,0.0,50.0,13],"南华老仙":[50.0,50.0,40.0,60.0,12],"界杜畿":[33.3,66.7,66.7,66.7,12],"小乔":[16.7,0.0,0.0,0.0,12],"谋曹昂":[50.0,62.5,50.0,75.0,12],"陈矫":[0.0,50.0,50.0,50.0,12],"王双":[0.0,66.7,66.7,66.7,12],"SP贾诩":[0.0,70.0,75.0,66.7,12],"何晏":[0.0,57.1,25.0,100.0,12],"臧霸":[0.0,45.5,66.7,20.0,12],"曹安民":[null,41.7,33.3,50.0,12],"界曹冲":[50.0,25.0,null,25.0,12],"曹丕":[0.0,55.6,66.7,50.0,12],"赵统赵广":[50.0,40.0,0.0,50.0,12],"刘繇":[0.0,27.3,75.0,0.0,12],"界钟会":[null,63.6,60.0,66.7,11],"乐周瑜":[37.5,33.3,33.3,null,11],"祝融":[0.0,60.0,50.0,100.0,11],"杨修":[0.0,33.3,0.0,50.0,11],"陆抗":[100.0,80.0,100.0,66.7,11],"阮籍":[50.0,42.9,0.0,60.0,11],"界马岱":[12.5,100.0,100.0,100.0,11],"王桃":[0.0,30.0,0.0,42.9,11],"曹金玉":[33.3,40.0,0.0,100.0,11],"刘宠骆俊":[0.0,60.0,33.3,100.0,11],"谋关平":[20.0,50.0,100.0,25.0,11],"邢道荣":[20.0,66.7,50.0,75.0,11],"曹媛":[66.7,60.0,50.0,66.7,11],"大乔":[0.0,0.0,0.0,null,10],"薛综":[0.0,50.0,100.0,0.0,10],"管辂":[0.0,0.0,0.0,0.0,10],"周瑜":[0.0,66.7,null,66.7,10],"沙摩柯":[85.7,66.7,50.0,100.0,10],"界廖化":[0.0,37.5,25.0,50.0,10],"徐琨":[null,40.0,16.7,75.0,10],"何进":[14.3,33.3,50.0,0.0,10],"陈琳":[25.0,33.3,0.0,50.0,10],"庞统":[0.0,50.0,50.0,50.0,10],"淳于琼":[null,60.0,50.0,75.0,10],"界全琮":[0.0,66.7,0.0,80.0,10],"夏侯惇":[null,30.0,0.0,50.0,10],"关兴张苞":[40.0,20.0,33.3,0.0,10],"谋陈琳":[42.9,66.7,null,66.7,10],"华歆":[0.0,66.7,0.0,85.7,10],"界周仓":[null,50.0,50.0,50.0,10],"SP姜维":[0.0,33.3,33.3,33.3,10],"邹氏":[100.0,33.3,66.7,16.7,10],"郭嘉":[33.3,85.7,75.0,100.0,10],"界张松":[50.0,16.7,0.0,33.3,10],"阚泽":[0.0,14.3,25.0,0.0,10],"左慈":[0.0,66.7,100.0,0.0,10],"蹋顿":[0.0,100.0,100.0,100.0,9],"谋淳于琼":[50.0,85.7,80.0,100.0,9],"羊祜":[100.0,37.5,33.3,40.0,9],"严颜":[0.0,50.0,100.0,40.0,9],"朱建平":[12.5,100.0,null,100.0,9],"诸葛亮":[0.0,50.0,null,50.0,9],"武安国":[28.6,0.0,null,0.0,9],"桓范":[null,88.9,85.7,100.0,9],"曹华":[null,44.4,33.3,50.0,9],"芮姬":[null,33.3,16.7,66.7,9],"陶谦":[null,37.5,33.3,50.0,8],"界诸葛诞":[20.0,33.3,50.0,0.0,8],"高翔":[0.0,66.7,100.0,60.0,8],"甘宁":[null,25.0,20.0,33.3,8],"纪灵":[0.0,28.6,0.0,66.7,8],"蒋干":[0.0,60.0,75.0,0.0,8],"谢灵毓":[0.0,83.3,66.7,100.0,8],"王允":[0.0,40.0,25.0,100.0,8],"庞德公":[0.0,83.3,75.0,100.0,8],"赵忠":[0.0,33.3,33.3,33.3,8],"SP甄姬":[0.0,28.6,33.3,25.0,8],"蔡邕":[0.0,50.0,50.0,50.0,8],"李傕":[50.0,75.0,null,75.0,8],"鲍三娘":[33.3,20.0,33.3,0.0,8],"星董卓":[null,62.5,66.7,60.0,8],"夏侯楙":[0.0,33.3,50.0,25.0,8],"许贡":[0.0,25.0,100.0,0.0,8],"忙牙长":[0.0,33.3,null,33.3,8],"糜芳傅士仁":[40.0,33.3,33.3,null,8],"张宁":[0.0,40.0,100.0,25.0,8],"刘虞":[0.0,20.0,100.0,0.0,7],"马超":[0.0,50.0,33.3,66.7,7],"陆郁生":[null,42.9,100.0,33.3,7],"卢植":[0.0,33.3,33.3,null,7],"蒋钦":[100.0,33.3,100.0,0.0,7],"黄祖":[33.3,0.0,0.0,0.0,7],"黄月英":[25.0,66.7,100.0,50.0,7],"郭皇后":[null,42.9,40.0,50.0,7],"关索":[0.0,50.0,50.0,50.0,7],"张昭张纮":[0.0,60.0,66.7,50.0,7],"朱铄":[40.0,100.0,100.0,null,7],"谋贾诩":[null,71.4,0.0,83.3,7],"乐綝":[null,16.7,33.3,0.0,6],"周夷":[50.0,100.0,100.0,100.0,6],"严白虎":[0.0,25.0,100.0,0.0,6],"伊籍":[null,16.7,33.3,0.0,6],"费曜":[0.0,50.0,100.0,33.3,6],"张燕":[null,66.7,100.0,50.0,6],"司马徽":[50.0,25.0,0.0,50.0,6],"崔琰毛玠":[null,16.7,33.3,0.0,6],"界沮授":[50.0,50.0,100.0,0.0,6],"曹婴":[0.0,66.7,null,66.7,6],"谋典韦":[50.0,50.0,null,50.0,6],"丁原":[100.0,50.0,50.0,null,6],"孙翊":[100.0,75.0,66.7,100.0,6],"司马懿":[0.0,60.0,50.0,66.7,6],"花鬘":[33.3,33.3,33.3,null,6],"吕玲绮":[0.0,50.0,100.0,0.0,6],"陈武董袭":[null,33.3,33.3,33.3,6],"界朱然":[0.0,66.7,50.0,100.0,5],"界孙休":[25.0,100.0,100.0,null,5],"SP庞德":[0.0,25.0,50.0,0.0,5],"星张昭":[0.0,25.0,50.0,0.0,5],"赵云":[0.0,50.0,0.0,100.0,5],"袁姬":[null,40.0,50.0,33.3,5],"界张嶷":[0.0,66.7,66.7,null,5],"吕虔":[0.0,66.7,100.0,50.0,5],"曹性":[0.0,50.0,null,50.0,5],"孙权":[null,60.0,0.0,75.0,5],"貂蝉":[0.0,66.7,66.7,null,5],"向宠":[null,60.0,0.0,75.0,5],"司马孚":[0.0,33.3,100.0,0.0,5],"孙登":[0.0,0.0,0.0,null,4],"陆逊":[0.0,null,null,null,4],"张辽":[0.0,0.0,null,0.0,4],"刘宏":[null,75.0,100.0,0.0,4],"夏侯令女":[33.3,0.0,0.0,null,4],"界曹叡":[null,75.0,66.7,100.0,4],"夏侯杰":[0.0,0.0,0.0,null,4],"星张郃":[100.0,50.0,null,50.0,4],"王濬":[100.0,66.7,100.0,50.0,4],"祢衡":[25.0,null,null,null,4],"牛金":[0.0,66.7,100.0,0.0,4],"孙翎鸾":[100.0,33.3,0.0,50.0,4],"吕蒙":[0.0,33.3,0.0,50.0,4],"孙霸":[null,50.0,50.0,50.0,4],"华雄":[0.0,50.0,0.0,100.0,4],"吕旷吕翔":[0.0,100.0,100.0,100.0,4],"孙尚香":[null,0.0,0.0,0.0,3],"星颜良":[0.0,50.0,0.0,100.0,3],"高览":[0.0,0.0,0.0,null,3],"文鸯":[0.0,50.0,null,50.0,3],"张楚":[0.0,0.0,null,0.0,3],"SP孟获":[0.0,100.0,null,100.0,3],"孟节":[0.0,50.0,0.0,100.0,3],"星蒋琬":[null,33.3,0.0,50.0,3],"黄皓":[0.0,100.0,100.0,null,3],"徐盛":[33.3,null,null,null,3],"徐馨":[null,66.7,null,66.7,3],"孟优":[100.0,100.0,100.0,100.0,3],"曹冲":[null,0.0,0.0,0.0,3],"程秉":[100.0,0.0,0.0,0.0,3],"吕布":[0.0,100.0,null,100.0,3],"张温":[null,100.0,100.0,null,3],"刘谌":[50.0,100.0,100.0,null,3],"梁兴":[0.0,0.0,0.0,null,3],"韩龙":[null,0.0,0.0,0.0,3],"界钟繇":[null,66.7,null,66.7,3],"皇甫嵩":[0.0,50.0,null,50.0,3],"吕岱":[0.0,0.0,null,0.0,3],"华佗":[null,100.0,100.0,100.0,3],"卢弈":[33.3,null,null,null,3],"界韩当":[0.0,100.0,100.0,null,3],"段煨":[null,0.0,0.0,0.0,3],"SP孙策":[0.0,100.0,null,100.0,3],"界关平":[0.0,0.0,0.0,null,3],"星太史慈":[0.0,100.0,100.0,null,3],"马岱":[50.0,100.0,100.0,null,3],"朱佩兰":[0.0,0.0,0.0,null,2],"星袁绍":[0.0,100.0,100.0,null,2],"兀突骨":[null,100.0,null,100.0,2],"谋王凌":[null,50.0,0.0,100.0,2],"徐庶":[null,0.0,null,0.0,2],"霍峻":[null,50.0,0.0,100.0,2],"文聘":[null,50.0,null,50.0,2],"卫温诸葛直":[null,0.0,0.0,0.0,2],"荀攸":[null,50.0,null,50.0,2],"界公孙瓒":[null,50.0,0.0,100.0,2],"杜畿":[0.0,null,null,null,2],"田丰":[null,50.0,100.0,0.0,2],"丁奉":[0.0,0.0,0.0,null,2],"崔烈":[null,0.0,0.0,0.0,2],"陈群":[null,0.0,0.0,0.0,2],"车胄":[50.0,null,null,null,2],"曹植":[0.0,0.0,null,0.0,2],"张春华":[null,50.0,50.0,null,2],"李婉":[null,0.0,0.0,0.0,2],"张任":[0.0,100.0,null,100.0,2],"令狐愚":[null,50.0,null,50.0,2],"刘表":[null,50.0,50.0,null,2],"张勋":[null,50.0,0.0,100.0,2],"曹操":[0.0,100.0,100.0,null,2],"蔡阳":[0.0,null,null,null,2],"谋胡烈":[null,50.0,50.0,null,2],"甄姬":[0.0,0.0,0.0,null,2],"步练师":[null,50.0,0.0,100.0,2],"朱儁":[0.0,0.0,0.0,null,2],"谋刘协":[100.0,0.0,null,0.0,2],"诸葛诞":[null,100.0,100.0,100.0,2],"马忠":[null,0.0,null,0.0,2],"满宠":[null,100.0,100.0,null,2],"孟达":[0.0,100.0,100.0,null,2],"诸葛瞻":[0.0,100.0,100.0,null,2],"郭图逄纪":[0.0,null,null,null,2],"夏侯氏":[null,100.0,100.0,null,1],"钟会":[null,100.0,100.0,null,1],"曹轶":[null,100.0,100.0,null,1],"张横":[100.0,null,null,null,1],"周仓":[null,0.0,0.0,null,1],"曹真":[0.0,null,null,null,1],"张奋":[null,100.0,null,100.0,1],"孙皓":[null,0.0,null,0.0,1],"虞翻":[null,0.0,null,0.0,1],"SP太史慈":[0.0,null,null,null,1],"程普":[null,100.0,null,100.0,1],"潘璋马忠":[0.0,null,null,null,1],"孙鲁班":[null,100.0,null,100.0,1],"公孙瓒":[0.0,null,null,null,1],"孙茹":[0.0,null,null,null,1],"辛毗":[null,0.0,null,0.0,1],"胡金定":[null,100.0,100.0,null,1],"关平":[null,0.0,null,0.0,1],"孙休":[null,0.0,null,0.0,1],"田畴":[0.0,null,null,null,1],"马谡":[0.0,null,null,null,1],"廖化":[null,100.0,null,100.0,1],"王异":[null,0.0,0.0,null,1],"张松":[null,0.0,null,0.0,1],"李肃":[null,0.0,null,0.0,1],"刘封":[0.0,null,null,null,1],"李儒":[0.0,null,null,null,1],"吴国太":[null,0.0,null,0.0,1],"蔡夫人":[null,0.0,0.0,null,1],"神曹操":[0.0,null,null,null,1],"李丰":[null,100.0,100.0,null,1],"郭照":[null,100.0,null,100.0,1],"张闿":[null,0.0,null,0.0,1],"韩浩史涣":[0.0,null,null,null,1]},"normal120":{"威董卓":[97.4,65.7,64.9,66.6,446643],"谋骆统":[50.9,51.7,51.7,51.7,426107],"谋黄盖":[52.1,49.9,48.6,51.1,398996],"钟毓":[66.0,49.0,48.1,49.8,397554],"乐曹植":[84.2,45.2,44.4,46.0,341291],"张琪瑛":[63.8,46.3,46.0,46.7,301004],"陈式":[50.8,46.8,46.5,47.0,299240],"凌操":[46.3,57.5,57.0,58.0,292384],"刘晔":[53.6,45.9,45.9,45.9,272114],"神张辽":[46.3,61.6,61.5,61.6,268993],"神典韦":[41.1,50.1,50.1,50.0,268851],"伍孚":[51.7,47.2,46.1,48.2,268077],"威张辽":[75.8,46.2,44.9,47.6,268047],"星孙坚":[49.7,54.3,54.2,54.4,266329],"马邈":[44.0,61.6,62.5,60.7,264994],"神张飞":[68.5,48.4,48.0,48.8,252082],"SP赵云":[53.0,54.6,54.8,54.4,230721],"张嫙":[49.8,41.6,41.1,42.0,230129],"神甘宁":[45.6,49.8,51.0,48.4,226728],"马钧":[44.4,42.2,40.8,43.5,221486],"周宣":[59.0,47.7,48.4,46.9,216854],"陈珪":[23.4,62.9,63.2,62.6,216484],"荀勖":[68.0,53.5,53.9,53.1,212471],"乐蔡文姬":[41.7,57.4,57.3,57.5,207272],"乐小乔":[47.7,47.4,48.0,46.9,205460],"张裕":[53.3,57.0,57.2,56.9,202980],"威孙权":[51.5,53.4,55.0,51.5,199647],"威公孙瓒":[70.0,49.2,49.1,49.4,192071],"威刘备":[61.9,55.8,56.0,55.5,190414],"谋徐盛":[50.7,54.1,53.5,54.8,187871],"星曹仁":[53.8,49.1,48.8,49.4,181816],"威马腾":[73.9,63.0,62.2,63.8,179525],"界吴懿":[46.1,44.8,45.0,44.6,171941],"谋诸葛亮":[62.6,68.7,68.6,68.8,168416],"神庞统":[62.3,48.6,47.7,49.5,167056],"蒲元":[41.0,53.0,54.2,51.3,164556],"乐蔡邕":[52.1,52.1,52.1,52.1,163174],"孙礼":[48.9,50.3,50.2,50.5,157779],"神黄忠":[78.7,46.5,45.8,47.2,155354],"戏志才":[19.2,57.2,57.6,56.8,154420],"谋钟会":[61.1,58.8,59.3,58.4,152766],"谋司马师":[49.9,47.8,48.1,47.4,152634],"乐大乔":[61.5,53.1,52.3,53.9,150821],"威马超":[63.4,52.8,51.9,53.6,147391],"神曹丕":[60.3,57.6,58.5,56.7,147014],"柏灵筠":[29.8,59.8,60.0,59.6,144413],"曹宪":[52.8,33.9,33.5,34.3,138914],"麴义":[38.6,43.2,41.6,44.9,135898],"秦宓":[26.9,53.1,53.5,52.8,132483],"孙綝":[41.5,53.2,53.1,53.4,125787],"曹昂":[22.3,53.9,54.0,53.8,124746],"威张星彩":[59.9,65.6,65.4,65.8,122844],"谋马谡":[43.4,63.3,63.5,63.1,122263],"魏讽":[68.4,39.6,39.7,39.4,119569],"曹髦":[34.4,53.1,52.1,53.9,118027],"任婉":[46.6,51.6,53.1,48.9,117900],"赵昂":[33.3,49.0,49.2,48.7,117613],"黄舞蝶":[51.7,44.9,44.8,44.9,117262],"袁胤":[48.5,45.5,45.7,45.4,116433],"界凌统":[39.4,57.0,57.9,56.1,114957],"威曹彰":[65.3,57.3,56.9,57.8,112974],"夏侯恩":[31.8,57.2,57.1,57.2,112471],"威孙尚香":[63.6,54.2,53.6,54.9,112384],"周善":[28.0,58.2,58.6,57.9,109493],"阎柔":[23.0,51.6,52.0,51.3,108696],"刘巴":[17.6,55.1,55.9,54.2,107889],"谋邓艾":[50.3,42.1,41.9,42.3,107473],"威关银屏":[66.3,65.6,65.8,65.3,103328],"凌烈":[54.5,49.5,48.8,50.1,102370],"庞山民":[47.7,41.9,41.8,41.9,101169],"武陆逊":[75.4,50.0,49.9,50.1,101023],"崔芷":[35.0,58.4,59.2,57.5,98262],"谋关羽":[60.5,58.2,58.3,58.1,97628],"环怀瑾":[56.1,57.5,58.7,56.4,96051],"夏侯徽":[23.7,51.7,52.3,51.0,95450],"威吕布":[57.0,40.5,39.4,41.6,92306],"谋许攸":[60.8,43.5,42.5,44.4,89868],"滕芳兰":[22.1,65.5,66.2,65.0,88001],"庞宏":[41.4,38.1,38.2,37.9,86769],"神赵云":[27.3,52.6,52.8,52.5,86059],"陈泰":[44.9,57.0,56.3,57.7,85526],"桓阶":[33.4,57.2,57.1,57.3,84452],"诸葛若雪":[26.6,48.0,48.2,47.8,84110],"阎象":[63.3,46.1,45.8,46.3,83881],"许劭":[38.0,54.4,55.6,53.2,81400],"庞会":[55.4,50.0,49.4,50.7,81027],"王越":[48.1,53.2,51.5,54.9,80404],"谋姜维":[60.2,47.2,47.0,47.4,79870],"曹芳":[55.1,50.1,51.0,49.3,78099],"谋王平":[57.7,56.3,57.7,54.9,73609],"李昭仪":[51.0,56.5,56.1,57.0,71839],"张绣":[22.5,49.9,47.5,51.9,69986],"裴秀":[48.4,49.6,50.2,48.9,69462],"谋吴懿":[38.4,57.0,57.0,57.1,69192],"威曹操":[66.3,48.7,49.4,48.1,68978],"文钦":[49.4,45.1,44.5,45.7,68917],"许攸":[36.8,50.0,50.7,49.2,66718],"吕据":[53.7,50.1,49.9,50.3,63229],"刘焉":[34.0,41.0,40.2,41.8,62404],"徐妏":[45.6,54.9,54.6,55.1,62374],"吴质":[57.6,47.2,48.3,45.7,62056],"张曼成":[52.9,44.4,44.3,44.5,61270],"谋黄权":[20.1,53.5,54.1,52.8,60971],"乐貂蝉":[55.2,39.8,39.4,40.1,59985],"刘璿":[48.1,56.3,57.2,54.6,59071],"谋程普":[39.7,54.9,54.6,55.1,57406],"孙鲁育":[7.1,52.8,53.2,52.4,56158],"许靖":[50.8,51.1,51.0,51.1,55034],"威孙策":[60.2,52.6,52.0,53.3,54205],"苏飞":[2.2,54.3,54.4,54.2,53094],"曹豹":[59.8,56.3,56.6,55.9,48501],"薛灵芸":[36.4,50.8,52.8,48.5,48372],"界SP黄月英":[40.6,52.1,51.7,52.5,48127],"神马超":[46.9,54.1,53.7,54.5,47839],"谋杨奉":[32.5,58.8,59.1,58.5,47373],"神张角":[64.6,60.1,60.2,60.0,45439],"管宁":[42.0,53.5,53.9,53.1,45375],"诸葛均":[50.3,52.6,52.4,52.7,44230],"星张春华":[40.2,48.4,49.0,47.8,44219],"神刘备":[40.6,59.9,60.0,59.8,43955],"谋庞统":[58.4,58.5,58.7,58.2,43739],"黄忠":[21.1,46.7,46.8,46.6,43537],"刘懿君":[49.7,58.2,58.5,57.9,42155],"梁兴":[31.7,47.9,47.3,48.5,41911],"诸葛京":[34.8,56.2,55.4,56.8,41484],"李傕郭汜":[34.2,51.2,50.9,51.5,40134],"留赞":[52.4,46.4,46.3,46.4,40096],"甘夫人糜夫人":[51.6,51.6,52.1,51.2,39372],"张媱":[41.5,49.7,50.2,49.1,38796],"王元姬":[58.7,56.2,56.0,56.4,38590],"赵襄":[38.5,48.6,47.7,49.2,37290],"丁尚涴":[14.9,49.8,49.7,49.8,35998],"段巧笑":[32.0,42.5,44.0,41.2,35909],"星文丑":[55.5,41.5,40.7,42.4,35806],"界钟会":[43.9,50.8,50.8,50.9,34329],"乐祢衡":[46.0,46.8,46.1,47.5,33727],"神钟会":[56.3,52.1,52.0,52.3,32302],"羊祜":[38.9,54.5,54.9,54.1,31719],"黄承彦":[31.9,52.7,51.2,53.7,31445],"李异谢旌":[41.8,51.7,50.5,53.0,30469],"夏侯玄":[61.7,51.9,52.8,51.0,29802],"威曹丕":[51.0,48.7,48.1,49.4,28969],"徐荣":[45.8,47.9,47.5,48.4,28602],"界王异":[36.0,51.9,52.6,51.3,28355],"星夏侯霸":[56.2,50.6,51.3,49.9,28143],"武皇甫嵩":[78.3,45.3,45.0,45.7,27457],"谋张任":[44.5,49.0,47.4,50.8,27233],"周不疑":[33.1,48.5,50.0,46.7,26859],"沙摩柯":[34.2,45.9,47.0,45.0,26725],"神孙权":[58.7,39.7,41.7,37.7,26711],"吴范":[31.3,53.9,54.3,53.5,26654],"滕公主":[42.7,45.3,45.7,44.9,25387],"界吕布":[37.1,45.5,46.2,44.8,25166],"一测谋刘表":[80.9,75.0,75.3,74.7,25090],"界孙权":[27.8,47.4,48.4,46.6,24521],"刘永":[20.2,50.5,50.9,49.9,24503],"神陆逊":[30.3,51.5,52.5,50.5,23788],"冯熙":[19.5,47.8,47.7,47.9,23619],"星丁奉":[49.3,51.7,51.7,51.6,22693],"王昶":[46.4,49.4,50.4,48.1,22122],"曹金玉":[41.5,48.6,48.8,48.4,22075],"谋朱然":[40.1,53.5,54.0,53.0,21825],"蔡文姬":[6.9,47.1,47.4,46.9,20908],"界沮授":[40.5,41.6,42.1,41.2,20601],"界郭嘉":[24.4,43.5,43.5,43.5,20589],"一测体验四号":[70.4,73.3,73.7,73.0,20450],"界黄盖":[26.0,47.1,46.8,47.4,19498],"郭缇萦":[53.0,48.0,48.0,47.9,19411],"崔令仪":[51.0,46.5,47.0,46.0,19374],"刘衿刘佩":[38.1,49.2,48.0,50.4,19136],"诸葛瞻":[36.0,46.5,47.0,46.0,19089],"史阿":[49.2,59.5,59.1,59.8,18983],"二测神貂蝉":[45.1,70.1,70.5,69.8,18940],"木鹿大王":[56.3,53.2,52.9,53.5,18902],"曹婴":[48.7,48.9,47.8,49.9,18760],"一测谋陆逊改":[46.8,61.7,62.5,60.8,18542],"马腾":[9.7,49.6,50.0,49.0,18465],"一测颜良":[70.7,72.1,71.9,72.2,18243],"牛辅":[44.2,54.3,53.7,54.9,17983],"界曹叡":[16.2,49.3,50.2,47.8,17943],"郝昭":[20.0,45.6,47.3,44.0,17725],"界张飞":[30.9,45.6,45.2,45.9,17663],"张奂":[35.7,49.3,49.5,49.0,17230],"李傕":[37.2,46.0,44.6,47.3,17079],"一测郑玄":[47.9,56.4,57.8,55.2,17065],"乐诸葛果":[51.8,38.4,38.6,38.1,17040],"武陆抗":[76.7,57.2,56.3,58.1,17002],"武张飞":[72.6,54.8,53.4,56.4,16978],"卞喜":[35.4,51.8,49.7,54.0,16976],"魏延":[22.7,40.0,41.3,39.0,16770],"一测体验三号":[66.6,63.2,63.3,63.2,16672],"蒋钦":[23.5,43.0,43.8,42.4,16606],"二测李娴":[49.1,52.4,53.3,51.5,16317],"周泰":[24.1,48.2,49.1,47.5,16068],"武诸葛亮":[67.9,58.2,58.4,58.0,15884],"夏侯杰":[35.2,42.8,43.7,42.0,15715],"界张春华":[35.7,40.3,40.1,40.4,15430],"界法正":[24.9,50.3,51.2,49.5,14949],"一测鲍信":[45.1,69.8,70.0,69.7,14895],"关宁":[53.7,48.9,48.8,49.1,14872],"二测张昭":[56.2,74.1,74.1,74.0,14591],"一测谋孔融":[28.2,50.7,50.4,50.9,14433],"星法正":[33.9,50.9,51.1,50.6,14417],"界公孙瓒":[34.4,48.9,50.0,47.8,14290],"张怀":[42.7,49.3,49.2,49.3,14115],"贾充":[30.7,49.1,49.3,49.0,14057],"神诸葛亮":[28.0,49.2,49.0,49.5,13805],"谋程昱":[45.7,56.4,55.9,56.9,13732],"神华佗":[32.5,50.6,50.7,50.4,13629],"谋张绣":[28.7,48.4,49.1,47.8,13530],"谋荀彧":[49.8,42.8,43.0,42.5,13529],"陆文漪":[34.1,53.7,55.0,52.1,13096],"笮融":[42.7,48.4,49.3,47.3,13088],"界关羽":[31.5,47.8,47.7,47.8,12752],"骆统":[47.7,49.1,49.6,48.6,12569],"胡遵":[23.0,45.9,46.1,45.7,12269],"张翼":[28.6,42.4,43.9,41.0,12209],"谋沮授":[46.6,55.6,53.9,57.2,11886],"界曹休":[29.8,43.5,42.8,44.1,11829],"星诸葛瑾":[48.0,50.4,51.5,49.1,11735],"一测向宠改":[36.6,60.3,60.1,60.4,11721],"二测谋孔融":[49.8,56.8,57.2,56.3,11705],"谋蒋济":[51.5,55.3,53.6,57.1,11371],"黄盖":[16.2,39.0,39.8,38.1,11369],"马云騄":[28.6,45.9,47.0,44.9,11344],"谋郭嘉":[44.9,45.2,46.6,43.8,11222],"二测谋兀突骨":[48.8,59.7,60.0,59.3,11207],"潘凤":[28.8,48.7,48.6,48.7,11195],"SP黄月英":[19.6,40.2,40.9,39.7,11189],"张角":[22.1,38.8,40.1,37.6,11186],"曹纯":[33.2,49.5,48.9,50.0,11124],"陆绩":[24.3,49.3,50.5,48.0,11015],"乐邹氏":[47.8,48.5,50.2,46.7,10914],"界徐盛":[32.1,45.0,44.4,45.6,10776],"界满宠":[25.3,52.3,52.2,52.4,10430],"冯方":[42.6,52.6,53.0,52.1,10422],"曹丕":[14.8,45.4,47.3,43.8,10362],"界马超":[17.9,40.9,42.3,39.7,10313],"界陈群":[28.7,49.5,49.8,49.2,10308],"界夏侯惇":[22.4,46.6,46.8,46.5,10290],"吴班":[41.0,40.3,40.4,40.2,10149],"董絮":[42.2,50.0,50.7,49.4,10117],"清河公主":[32.3,41.2,41.0,41.4,10111],"谋周瑜":[48.4,50.8,50.9,50.8,9997],"王异":[27.2,44.0,44.7,43.3,9796],"神关羽":[36.4,50.3,51.8,48.6,9597],"谋陆逊":[49.9,51.6,50.7,52.4,9514],"荀谌":[38.2,45.2,44.8,45.6,9356],"界黄月英":[25.4,37.3,37.3,37.3,9316],"谋董承":[26.2,52.0,52.5,51.5,9123],"丁奉":[27.0,40.5,41.5,39.7,8919],"傅干":[42.7,48.4,49.4,47.4,8875],"一测星李儒":[10.9,47.9,48.7,47.1,8719],"乐周瑜":[42.4,33.8,33.0,34.6,8610],"陆抗":[27.5,44.5,44.2,44.8,8574],"张任":[8.5,35.6,36.7,34.7,8473],"神吕蒙":[27.1,43.4,43.5,43.4,8411],"蔡瑁张允":[28.5,39.4,39.6,39.2,8325],"张世平":[36.7,55.5,56.4,54.7,8309],"严夫人":[11.1,48.6,49.2,47.8,8143],"韩嵩":[32.5,46.6,46.7,46.6,8138],"界孙尚香":[18.3,42.4,43.2,41.6,8109],"王烈":[46.6,49.1,49.2,48.9,8079],"祢衡":[22.3,42.8,44.7,40.9,7865],"SP马超":[24.8,48.0,48.3,47.6,7849],"谋法正":[50.4,47.5,47.7,47.3,7846],"二测星李儒":[26.0,57.5,59.6,55.7,7818],"侯成":[32.2,52.5,54.2,50.8,7779],"星张郃":[43.2,49.0,50.0,47.8,7759],"何晏":[34.2,50.5,51.5,49.5,7715],"界司马懿":[21.5,42.6,43.0,42.1,7697],"界朱治":[11.4,50.5,51.1,49.9,7510],"郭照":[46.7,46.7,46.6,46.8,7502],"朱建平":[43.3,48.0,48.4,47.6,7478],"星袁绍":[23.0,42.7,43.2,42.2,7477],"乐进":[14.0,41.9,43.7,40.4,7324],"改鲍三娘":[59.2,62.7,62.5,62.9,7289],"界曹真":[25.4,50.3,49.5,51.1,7234],"界甄姬":[18.7,40.3,40.8,39.8,7172],"曹冲":[28.5,46.5,47.3,45.8,7161],"阮籍":[38.2,50.3,50.9,49.9,7151],"滕胤":[27.1,40.5,41.3,39.8,7124],"神司马懿":[22.5,40.6,41.4,39.7,6912],"满宠":[14.3,48.0,47.5,48.4,6908],"吕玲绮":[42.5,50.5,50.4,50.6,6904],"神邓艾":[45.8,43.6,43.6,43.8,6897],"界朱然":[32.9,47.8,49.2,46.5,6832],"曹性":[24.7,44.5,43.9,45.1,6832],"崔琰毛玠":[15.8,39.2,40.8,37.8,6811],"界张松":[23.2,42.3,41.9,42.5,6778],"星董卓":[28.4,51.5,52.3,50.7,6677],"吉邈吉穆":[51.5,58.0,57.3,58.6,6589],"丁原":[37.6,52.7,55.0,50.4,6562],"邓芝":[31.8,45.4,46.9,43.9,6554],"陶璜":[27.4,42.0,43.0,41.1,6554],"界华佗":[10.1,40.9,40.0,41.7,6547],"侯昭宁":[34.4,44.2,44.4,44.1,6546],"杨仪":[36.4,52.0,53.7,50.0,6533],"谋淳于琼":[31.5,49.6,50.8,48.5,6527],"谋曹洪":[45.5,37.3,37.4,37.1,6511],"左慈":[17.9,39.9,41.3,38.7,6499],"朱灵":[29.4,45.1,43.3,46.7,6498],"刘禅":[6.2,39.4,39.4,39.5,6397],"谋曹昂":[27.5,48.5,47.7,49.2,6285],"星颜良":[23.2,55.7,56.5,55.0,6279],"曹叡":[27.7,49.1,50.1,47.9,6197],"于毒":[47.5,51.0,51.5,50.3,6164],"庞凤衣":[29.2,51.5,51.4,51.6,6094],"孔融":[5.3,39.5,40.4,38.6,6083],"星董允":[31.0,52.3,54.0,50.6,6018],"界大乔":[29.3,40.9,40.8,41.1,5966],"文鸳":[44.9,49.8,51.1,48.3,5958],"界陆逊":[16.5,35.8,36.6,35.1,5921],"界刘备":[3.1,42.3,42.9,41.6,5912],"臧霸":[18.5,39.4,39.1,39.7,5901],"管亥":[36.0,50.7,50.9,50.5,5821],"沮授":[36.4,38.0,37.8,38.2,5809],"赵统赵广":[29.5,44.7,43.8,45.6,5783],"轲比能":[27.9,44.0,43.8,44.2,5690],"糜夫人":[17.8,37.7,40.2,35.0,5672],"徐馨":[20.1,43.2,44.9,41.4,5622],"朱治":[8.3,49.3,50.1,48.6,5621],"吕岱":[24.4,42.3,42.9,41.7,5606],"诸葛恪":[20.4,40.6,38.7,42.4,5559],"SP祝融":[49.4,55.6,55.9,55.4,5547],"SP蔡文姬":[17.8,40.1,41.1,39.2,5442],"界曹操":[26.0,42.2,42.1,42.3,5434],"界许褚":[23.2,38.5,37.4,39.5,5330],"界李儒":[26.5,45.1,43.2,47.1,5236],"张恭":[44.3,55.6,54.6,56.6,5218],"星袁术":[29.2,48.7,50.3,47.1,5192],"吕范":[19.6,40.9,41.7,40.3,5183],"界关平":[18.6,39.7,39.1,40.2,5107],"李婉":[10.5,42.1,43.1,41.3,5101],"夏侯霸":[15.8,44.3,45.7,43.1,5065],"杜夔":[43.1,52.5,52.5,52.4,5065],"葛玄":[34.7,49.3,50.0,48.7,5043],"于吉":[15.2,36.3,39.2,33.8,5035],"文鸯":[38.0,47.5,47.8,47.2,5010],"卞夫人":[13.7,36.1,36.0,36.2,4953],"王威":[15.0,46.0,45.8,46.2,4919],"蒋琬费祎":[9.5,38.9,40.0,38.0,4912],"星荀彧":[30.5,49.5,49.8,49.0,4879],"界甘宁":[11.7,44.0,44.4,43.7,4839],"张春华":[34.2,39.5,40.7,38.3,4838],"卧龙诸葛亮":[18.8,43.2,43.0,43.4,4823],"星太史慈":[36.8,42.2,40.5,43.8,4803],"关平":[17.0,38.8,38.8,38.7,4792],"张让":[6.8,49.6,47.5,51.6,4737],"界赵云":[18.7,40.9,41.8,40.1,4733],"神吕布":[16.7,38.4,37.6,39.1,4619],"胡金定":[13.6,52.2,53.4,51.0,4506],"芮姬":[34.9,46.8,45.2,48.4,4467],"袁姬":[40.0,45.0,45.7,44.2,4450],"甘夫人":[10.6,35.9,37.1,34.6,4417],"界诸葛亮":[23.1,35.4,36.2,34.7,4360],"星孙尚香":[36.4,48.9,49.6,48.3,4320],"谋吕蒙":[34.4,44.5,43.9,45.1,4311],"谋陈琳":[41.7,46.0,45.5,46.6,4287],"万年公主":[29.3,44.0,45.7,42.0,4269],"孙和":[36.8,53.5,54.5,52.4,4047],"谋胡烈":[6.1,44.5,44.9,44.2,4044],"关银屏":[18.9,37.7,35.2,39.8,4035],"朱儁":[21.1,41.6,39.9,43.0,3996],"界张辽":[21.3,39.7,39.4,40.0,3992],"马日磾":[29.5,44.1,46.7,41.6,3990],"郭皇后":[14.3,38.5,40.1,37.0,3982],"谋鲁肃":[57.0,50.0,50.5,49.5,3976],"吴懿":[23.2,38.5,39.0,38.1,3955],"诸葛尚":[18.8,48.7,50.4,45.9,3928],"曹洪":[8.7,38.0,39.3,36.9,3896],"神周瑜":[12.2,39.3,41.7,37.1,3889],"董允":[17.1,44.2,43.8,44.7,3885],"张昌蒲":[11.1,50.1,50.9,49.2,3844],"谋刘璋":[28.3,50.3,51.2,49.3,3798],"武安国":[22.6,42.2,41.3,43.0,3781],"尹夫人":[15.9,45.9,46.9,44.6,3779],"界曹冲":[28.2,43.5,44.2,42.9,3774],"莫琼树":[18.9,48.9,48.9,48.9,3744],"韩馥":[29.7,47.3,48.4,46.3,3737],"马铁":[43.3,48.7,47.6,49.8,3737],"糜竺":[19.9,47.7,47.5,47.9,3720],"神姜维":[22.9,43.5,42.6,44.4,3717],"孙桓":[34.4,43.9,44.0,43.8,3717],"神许褚":[44.5,54.2,52.8,55.5,3694],"钟会":[32.7,42.4,43.4,41.5,3686],"樊玉凤":[35.6,48.1,48.3,47.8,3641],"华歆":[23.0,44.9,44.8,45.0,3597],"SP关羽":[28.6,49.0,50.3,47.7,3589],"雷铜":[23.1,47.0,45.9,48.0,3588],"SP孟获":[32.0,45.1,45.3,44.8,3580],"赵俨":[33.3,48.0,47.0,49.0,3548],"小乔":[21.0,36.7,36.9,36.6,3543],"王濬":[37.8,48.3,47.8,48.9,3509],"胡班":[32.0,47.7,48.3,47.1,3479],"杨彪":[16.1,50.5,50.2,50.8,3422],"陈宫":[5.2,42.4,42.6,42.1,3402],"程昱":[32.4,51.1,52.1,50.1,3388],"界陈宫":[4.9,45.2,46.4,44.0,3382],"王荣":[27.5,44.9,45.0,44.8,3351],"庞德公":[43.0,50.8,50.5,51.1,3344],"神曹操":[25.6,36.4,37.0,35.9,3320],"界周瑜":[15.3,36.5,37.5,35.8,3298],"李儒":[22.2,42.1,43.2,40.9,3273],"雷薄":[28.2,38.3,40.1,36.6,3245],"高览":[21.6,47.1,49.2,45.2,3230],"李典":[31.1,37.8,36.8,38.7,3221],"刘协":[11.4,40.6,40.6,40.6,3208],"荀彧":[20.9,40.2,41.5,39.2,3173],"孙策":[27.6,42.3,45.0,39.7,3166],"胡昭":[38.3,46.7,46.7,46.6,3113],"孙寒华":[32.0,46.0,46.3,45.8,3101],"潘淑":[38.1,48.9,51.0,46.9,3099],"郑浑":[46.4,51.3,49.8,52.8,3016],"谋曹爽":[43.6,51.0,50.4,51.8,3011],"曹仁":[14.0,41.4,42.9,40.1,2984],"赵嫣":[30.0,46.8,46.1,47.5,2939],"穆顺":[20.3,41.3,42.9,40.0,2935],"卢弈":[39.1,40.8,40.4,41.3,2925],"苏越":[53.1,52.9,50.6,55.1,2921],"王基":[19.6,39.9,41.9,38.2,2907],"刘琦":[27.3,41.7,42.2,41.2,2869],"郭汜":[18.3,40.1,41.0,39.4,2857],"诸葛果":[18.0,35.1,34.7,35.6,2838],"杨弘":[39.6,50.6,51.8,49.5,2796],"张燕":[35.6,44.1,46.7,41.4,2781],"界吕蒙":[12.1,34.6,33.2,35.8,2762],"法正":[15.0,42.9,46.1,40.3,2761],"界郭皇后":[28.9,46.6,48.8,44.4,2745],"界荀攸":[26.9,47.3,48.7,45.8,2743],"界孙休":[30.3,46.7,47.6,45.8,2693],"潘濬":[10.9,35.4,36.7,34.4,2663],"星张让":[29.8,48.8,50.4,47.1,2654],"桓范":[34.9,48.4,49.7,47.1,2653],"赵忠":[23.5,44.2,43.2,45.1,2646],"界华雄":[17.2,42.2,42.9,41.6,2632],"车胄":[20.3,36.5,37.2,35.9,2601],"来莺儿":[12.7,37.7,36.8,38.5,2579],"荀攸":[25.5,43.2,45.9,40.8,2574],"谋司马懿":[39.0,39.5,38.9,40.1,2551],"秦宜禄":[12.6,39.3,39.8,38.7,2548],"张星彩":[11.6,38.9,39.2,38.6,2543],"张松":[24.4,40.4,39.9,40.7,2532],"凌统":[21.8,42.0,42.5,41.6,2520],"界貂蝉":[19.1,34.8,35.2,34.5,2512],"蒯良蒯越":[19.6,45.7,48.7,43.4,2509],"SP姜维":[20.3,43.5,42.9,44.0,2500],"关兴张苞":[19.3,41.7,40.6,42.5,2487],"丘力居":[27.4,38.3,33.7,42.2,2478],"SP孙尚香":[17.6,40.1,40.2,40.0,2477],"辛宪英":[26.3,41.5,40.1,42.9,2466],"武关羽":[32.3,51.4,50.4,52.2,2464],"黄权":[18.6,47.5,47.6,47.4,2460],"吕虔":[17.2,44.9,45.0,44.8,2449],"鲁肃":[2.1,39.5,39.1,39.7,2447],"界高顺":[21.9,44.4,44.3,44.6,2447],"张宝":[22.8,37.7,37.0,38.4,2444],"李采薇":[19.5,37.6,37.9,37.2,2439],"谋诸葛瑾":[39.0,53.6,54.5,52.5,2434],"刘谌":[17.0,43.7,44.1,43.4,2409],"陈武董袭":[10.6,37.6,38.3,37.0,2383],"徐琨":[13.1,42.7,43.7,41.6,2373],"诸葛梦雪":[37.6,47.8,48.5,47.1,2367],"周鲂":[23.6,42.0,43.6,40.6,2349],"陈群":[12.6,42.3,42.1,42.5,2339],"星张松":[42.6,48.9,49.4,48.4,2329],"朱铄":[27.0,48.6,48.4,48.7,2312],"星张昭":[26.7,43.0,43.5,42.6,2278],"谯周":[19.5,41.1,41.7,40.5,2278],"界刘谌":[20.6,43.2,44.1,42.4,2257],"邓艾":[24.9,41.5,43.1,40.0,2253],"向宠":[29.5,45.3,45.7,44.7,2243],"杜夫人":[14.6,44.3,45.4,42.9,2243],"董昭":[24.5,47.9,48.9,46.9,2238],"张济":[27.5,41.2,42.9,39.6,2234],"界郭图逢纪":[24.5,40.2,40.0,40.4,2230],"界简雍":[18.8,40.6,42.2,38.9,2211],"朱桓":[25.1,45.5,44.6,46.2,2191],"贾诩":[22.9,40.5,41.9,39.4,2183],"徐盛":[26.0,39.9,38.3,41.1,2143],"曹轶":[44.9,43.0,39.3,46.9,2134],"乐就":[20.6,42.8,43.3,42.4,2116],"SP甄姬":[28.2,45.8,46.4,45.1,2105],"徐晃":[26.2,38.6,37.3,39.8,2093],"界曹植":[15.6,39.7,37.3,41.9,1965],"界韩当":[19.3,45.9,47.2,44.8,1961],"陆郁生":[8.5,34.5,34.9,34.2,1927],"曹媛":[39.5,41.0,41.0,41.1,1917],"庞德":[15.7,40.4,43.0,38.2,1877],"严畯":[22.2,39.5,40.8,38.3,1869],"钟繇":[16.8,46.6,46.0,47.0,1842],"杨婉":[40.9,43.3,43.4,43.1,1833],"夏侯渊":[7.0,37.2,38.4,36.2,1831],"是仪":[38.3,49.9,50.2,49.5,1829],"陆凯":[42.6,52.6,52.1,53.0,1818],"王平":[19.1,41.6,41.8,41.4,1788],"陈到":[12.6,39.5,39.8,39.2,1773],"田丰":[6.8,32.0,33.1,31.0,1768],"童渊":[26.0,46.1,49.2,42.6,1743],"全惠解":[35.2,43.3,38.8,47.5,1733],"蒯祺":[29.3,41.7,41.0,42.4,1731],"阮瑀":[30.8,48.5,49.2,47.9,1726],"唐姬":[4.2,40.7,41.1,40.3,1717],"谋蒋干":[47.0,47.2,47.9,46.6,1710],"孙乾":[5.1,37.7,39.0,36.5,1691],"张虎":[27.3,44.9,45.3,44.5,1688],"令狐愚":[20.2,44.4,45.8,42.9,1674],"柳婒":[24.9,46.4,48.3,44.6,1660],"乐綝":[8.6,35.4,39.0,32.7,1658],"大乔小乔":[20.5,36.8,35.4,38.1,1640],"杜预":[35.2,47.5,47.9,47.2,1613],"吴普":[36.6,45.5,46.0,45.0,1613],"孙霸":[24.3,55.6,56.7,54.4,1603],"SP徐庶":[3.4,36.1,35.6,36.5,1589],"界徐庶":[16.6,45.1,45.2,45.1,1587],"樊稠":[22.5,41.6,41.9,41.3,1574],"董翓":[31.2,42.1,41.1,43.3,1569],"公孙度":[32.3,45.1,46.4,43.9,1554],"典韦":[12.9,43.1,42.4,43.8,1547],"卑弥呼":[19.1,41.5,40.8,42.1,1536],"宗预":[18.8,40.6,42.8,38.8,1519],"灵雎":[13.1,38.7,39.1,38.3,1511],"杨修":[8.1,43.1,41.4,44.6,1508],"姜维":[10.5,43.1,43.2,43.0,1498],"郤正":[42.5,42.8,42.0,43.5,1495],"邢道荣":[18.5,43.0,41.3,44.4,1490],"段煨":[13.7,41.8,40.0,43.3,1489],"袁绍":[12.9,31.8,36.8,28.0,1486],"曹节":[27.3,39.3,40.0,38.8,1485],"四测刘盼兮":[59.4,51.2,50.2,52.1,1462],"贺齐":[12.9,39.6,39.7,39.6,1453],"诸葛瑾":[7.3,37.8,37.8,37.8,1448],"陶谦":[9.3,38.5,41.9,35.1,1443],"徐庶":[12.7,39.1,41.3,37.6,1442],"黄祖":[22.6,43.2,48.4,38.1,1414],"曹植":[14.4,38.7,36.8,40.5,1404],"阚泽":[8.1,35.6,38.0,33.3,1374],"秦朗":[44.0,42.6,44.4,40.5,1371],"董卓":[18.5,36.9,36.2,37.4,1357],"张奋":[40.9,50.2,48.6,51.6,1349],"张邈":[13.3,41.0,37.0,44.5,1347],"曹休":[17.0,36.3,34.3,38.1,1344],"管辂":[14.1,40.5,40.5,40.4,1342],"吴苋":[11.9,36.8,36.1,37.4,1329],"颜良文丑":[7.3,37.2,40.1,34.7,1324],"忙牙长":[20.2,39.9,38.0,41.6,1324],"孙坚":[19.2,37.2,37.8,36.8,1323],"马岱":[25.3,41.2,43.4,39.0,1311],"鲍三娘":[16.5,42.7,38.5,46.6,1308],"界文聘":[0.0,45.7,45.5,45.9,1303],"一测谋孟获":[60.8,59.8,60.4,59.2,1299],"文聘":[9.1,42.4,40.5,44.0,1296],"蔡阳":[21.1,41.6,40.6,42.4,1292],"刘宏":[28.4,41.1,44.3,37.7,1283],"郭图逄纪":[21.5,35.4,35.1,35.8,1273],"董白":[9.3,33.9,35.1,32.8,1268],"谋典韦":[45.7,47.7,47.6,47.8,1266],"界于禁":[12.6,45.4,48.1,42.3,1261],"王双":[12.2,38.3,40.3,36.5,1255],"星蒋琬":[10.8,31.5,34.4,28.8,1246],"赵直":[24.3,42.6,43.5,41.7,1240],"蒋干":[24.4,39.7,42.3,37.5,1214],"刘理":[40.6,44.8,46.7,42.8,1214],"陈登":[35.0,47.0,48.0,46.1,1210],"界关兴张苞":[16.1,41.6,39.0,44.0,1203],"淳于琼":[12.7,45.5,47.4,43.8,1203],"卞玥":[38.4,50.9,51.3,50.5,1191],"杜畿":[16.2,32.8,33.1,32.5,1177],"南华老仙":[31.6,51.7,50.9,52.9,1176],"谋关平":[21.9,42.7,44.1,41.3,1151],"韩遂":[27.8,47.6,49.9,45.6,1137],"庞统":[16.5,38.8,40.0,37.9,1134],"祝融":[16.0,35.9,34.2,37.2,1132],"界朱桓":[20.5,43.1,42.8,43.5,1122],"周妃":[11.4,36.4,40.9,32.2,1101],"何太后":[10.9,32.9,34.5,31.5,1099],"界杜畿":[25.5,49.8,50.5,49.2,1082],"曹真":[14.0,40.3,37.5,42.8,1060],"孙茹":[20.2,40.5,42.0,39.1,1055],"太史慈":[14.5,33.8,34.1,33.6,1048],"韩当":[12.6,38.1,39.1,37.2,1045],"公孙瓒":[14.2,36.5,40.6,33.2,1041],"孙翊":[50.0,59.7,59.8,59.5,1033],"孟获":[18.1,36.8,37.0,36.7,1013],"刘繇":[20.1,39.1,37.4,40.9,1011],"夏侯令女":[17.5,46.4,47.9,44.8,1007],"曹安民":[20.5,46.3,45.6,47.2,1001],"徐氏":[11.2,35.2,37.0,33.6,999],"高顺":[10.9,39.6,42.8,37.2,996],"夏侯楙":[17.2,39.7,43.4,36.0,995],"关索":[21.2,41.7,42.8,40.7,994],"曹嵩":[15.8,47.4,47.9,46.2,981],"崔烈":[26.3,46.2,46.5,45.9,979],"王粲":[16.1,39.7,40.3,39.3,944],"花鬘":[23.0,44.0,43.4,44.5,937],"严颜":[18.2,41.1,40.4,41.7,932],"董绾":[30.8,47.4,44.8,50.0,917],"蹋顿":[14.7,34.9,35.1,34.7,912],"袁谭袁尚袁熙":[31.7,48.7,43.5,53.6,889],"张鲁":[19.3,37.8,41.4,35.1,889],"孙鲁班":[12.7,36.1,36.0,36.1,886],"夏侯氏":[3.8,36.2,36.6,36.0,878],"SP贾诩":[25.4,40.9,42.6,39.1,867],"SP庞统":[14.5,33.6,33.6,33.5,862],"吴国太":[6.2,37.3,36.5,37.9,855],"韩龙":[16.5,49.2,47.3,50.8,848],"诸葛诞":[18.8,36.4,37.7,35.2,847],"王悦":[8.0,34.6,33.9,35.2,838],"张昭张纮":[7.1,37.5,37.2,37.8,834],"步骘":[5.7,36.4,38.6,34.1,828],"张瑾云":[31.7,43.8,47.4,39.6,823],"步练师":[0.0,40.2,44.2,37.0,821],"刘封":[18.1,41.8,43.5,40.4,819],"界伏皇后":[14.3,32.4,31.5,33.3,815],"许贡":[9.1,34.2,34.2,34.2,801],"朱然":[12.0,35.6,34.2,36.9,800],"廖化":[14.1,39.4,36.1,42.3,792],"陆逊":[17.6,31.2,34.5,28.6,788],"毌丘俭":[13.3,32.1,32.1,32.1,787],"董承":[16.0,40.1,40.9,39.4,787],"SP孙策":[34.8,50.2,57.9,42.8,785],"SP庞德":[7.1,38.0,40.3,36.2,783],"孟节":[24.7,47.3,47.0,47.6,780],"孙亮":[4.2,31.0,28.6,33.1,776],"纪灵":[13.3,40.0,38.1,41.7,774],"简雍":[14.9,35.4,37.4,33.7,770],"祖茂":[15.1,36.3,39.0,33.8,763],"马谡":[9.8,35.3,37.2,33.8,761],"王桃":[5.9,30.3,27.9,32.5,760],"张梁":[8.4,33.1,36.0,30.9,755],"张勋":[8.9,43.2,43.8,42.3,750],"孙休":[12.9,33.7,32.5,34.7,747],"士燮":[21.4,37.5,36.8,38.1,745],"司马朗":[10.8,32.6,32.8,32.4,744],"向朗":[33.0,42.9,44.9,40.9,742],"潘璋马忠":[11.2,35.8,40.1,32.6,736],"李严":[14.4,39.8,39.1,40.5,735],"袁术":[10.1,32.6,33.5,32.0,735],"司马徽":[14.9,41.1,45.4,36.1,734],"韩浩史涣":[12.4,39.8,41.0,38.7,729],"薛综":[4.8,29.8,26.6,31.9,726],"邹氏":[14.2,34.5,36.1,33.0,722],"朱佩兰":[31.6,45.7,45.5,45.9,714],"刘虞":[8.7,40.4,41.5,39.4,702],"宣公主":[18.2,52.0,52.2,51.9,701],"何进":[16.2,38.7,34.1,42.8,698],"兀突骨":[12.4,40.5,37.0,44.1,694],"谋刘协":[30.2,41.6,45.6,37.6,688],"张郃":[9.5,33.5,37.3,30.2,678],"吕旷吕翔":[10.8,40.4,40.2,40.5,674],"大乔":[15.9,39.2,41.7,37.1,672],"界马岱":[27.2,44.6,44.8,44.5,665],"顾雍":[7.5,35.9,33.6,37.7,661],"伏皇后":[20.8,34.6,37.0,32.7,661],"界吴国太":[3.1,39.5,40.5,38.7,660],"田尚衣":[26.6,39.5,37.1,41.5,648],"郝萌":[31.9,47.1,52.1,43.5,647],"马伶俐":[28.2,48.1,54.5,41.5,638],"蔡邕":[3.8,33.9,32.9,34.8,638],"张嶷":[7.7,37.6,40.4,34.9,637],"郭嘉":[28.4,40.1,39.8,40.3,633],"公孙渊":[13.2,36.7,37.1,36.3,625],"周仓":[7.1,38.6,40.7,37.0,620],"伏完":[26.4,36.6,39.6,33.9,619],"吕凯":[5.0,40.3,40.7,40.0,618],"孙权":[19.5,41.4,40.9,41.9,613],"孟优":[31.4,46.6,46.1,47.2,611],"SP太史慈":[15.5,36.4,29.3,42.3,599],"孙登":[16.1,40.3,41.2,39.5,591],"界钟繇":[10.1,42.8,40.8,44.4,576],"华佗":[12.9,41.1,43.5,38.8,571],"皇甫嵩":[26.8,45.1,46.2,44.3,570],"程普":[9.9,37.3,37.6,37.1,564],"卢植":[10.1,38.0,37.2,38.6,562],"司马孚":[22.1,37.1,39.5,34.5,522],"界廖化":[10.1,42.3,38.5,45.7,522],"全琮":[16.9,41.2,41.7,40.9,516],"界刘封":[17.2,36.6,35.6,37.8,507],"界孙鲁班":[17.4,32.8,31.9,33.8,501],"刘表":[10.4,33.9,36.2,31.4,496],"周夷":[38.8,51.3,47.8,53.5,489],"关樾":[41.3,45.9,48.9,42.8,488],"夏侯惇":[21.1,44.2,40.7,47.1,483],"吉平":[16.7,43.0,44.0,42.0,478],"界郭淮":[15.7,35.2,36.1,34.4,476],"乐周妃":[2.0,49.9,50.3,49.4,470],"李丰":[8.8,43.9,44.8,42.9,465],"曹华":[42.4,50.3,51.1,49.4,462],"陈琳":[33.3,44.3,43.3,45.2,454],"刘辩":[37.2,42.9,40.3,45.4,454],"于禁":[7.2,36.0,32.8,39.1,452],"谋胡车儿":[39.2,52.6,49.0,56.2,451],"蔡夫人":[9.5,30.1,26.9,33.0,440],"界顾雍":[24.5,41.0,43.4,38.7,436],"刘备":[0.0,37.1,38.4,35.5,426],"界SP太史慈":[14.6,36.5,27.8,44.7,422],"虞翻":[9.6,36.8,36.8,36.8,419],"甄姬":[19.1,37.1,37.0,37.1,412],"界马谡":[16.2,35.5,34.0,36.6,407],"冯妤":[36.0,42.8,47.7,35.2,407],"司马懿":[29.7,44.8,50.3,39.8,403],"界全琮":[13.8,45.1,46.4,44.0,395],"界张嶷":[22.2,36.5,38.7,34.1,394],"唐咨":[26.3,44.7,39.7,47.9,391],"王朗":[53.6,38.8,41.0,36.2,389],"界周仓":[4.5,38.0,34.4,41.5,388],"界夏侯氏":[0.0,35.5,39.1,31.6,385],"界程普":[10.4,39.8,36.2,44.1,384],"界步练师":[0.0,33.4,33.3,33.5,383],"胡车儿":[14.7,40.8,42.4,39.6,375],"曹彰":[12.2,35.4,39.3,31.1,372],"谋贾诩":[20.0,44.9,43.3,46.6,367],"孙瑜":[14.6,34.8,39.4,30.4,359],"郭淮":[17.1,33.7,33.3,34.1,357],"界曹彰":[13.7,29.8,32.2,26.9,351],"费曜":[11.5,34.9,36.6,33.6,345],"黄月英":[26.7,36.0,31.2,39.6,343],"界公孙渊":[16.7,45.0,45.7,44.4,341],"黄皓":[23.0,32.7,32.7,32.6,341],"诸葛亮":[16.8,26.6,27.2,26.0,338],"甘宁":[0.0,43.3,47.4,39.2,336],"周瑜":[18.9,29.7,35.5,25.0,331],"谢灵毓":[28.3,41.3,40.0,42.5,329],"糜芳傅士仁":[26.2,40.6,34.6,46.8,315],"程秉":[15.6,46.1,49.6,43.0,314],"吕布":[18.8,36.2,32.6,40.0,313],"王允":[18.7,31.5,30.3,32.7,310],"马忠":[4.3,33.0,31.2,34.6,304],"界马忠":[11.1,46.2,44.0,50.0,288],"田畴":[21.3,45.5,49.5,41.8,287],"界潘璋马忠":[10.9,31.4,36.1,27.4,284],"马超":[7.8,32.4,34.2,31.1,281],"董贵人":[15.8,49.8,48.8,50.8,281],"许褚":[8.9,30.1,27.9,31.9,279],"孙皓":[10.2,42.5,40.0,44.3,261],"刘宠骆俊":[0.0,34.5,33.7,35.4,258],"界刘表":[9.9,40.0,43.5,37.5,256],"关羽":[7.9,30.7,33.3,28.1,252],"卫温诸葛直":[6.8,39.1,40.5,37.6,248],"谋王凌":[17.5,38.6,36.2,42.0,226],"牛金":[21.8,45.5,44.2,46.7,222],"张宁":[21.2,39.3,42.2,36.6,220],"界虞翻":[5.7,43.4,47.1,39.2,219],"陈矫":[16.7,45.0,49.1,39.8,218],"界韩浩史涣":[10.2,35.0,29.4,39.3,216],"孙尚香":[10.0,33.9,32.5,35.2,214],"岑昏":[18.5,35.8,41.4,31.6,213],"张楚":[19.5,34.4,32.3,36.7,212],"高翔":[8.1,37.3,36.8,38.1,212],"吴兰":[11.1,43.1,44.7,41.3,205],"张辽":[15.5,32.0,23.6,41.7,200],"界蔡夫人":[2.8,36.2,35.1,37.4,196],"吕蒙":[11.1,31.4,32.8,30.2,196],"貂蝉":[11.3,30.6,31.6,29.7,192],"孙资刘放":[11.1,23.0,22.4,23.7,189],"公孙修":[24.0,54.0,60.0,49.2,188],"刘辟":[26.8,49.2,50.0,48.4,184],"孟达":[39.3,42.1,38.2,47.8,179],"霍峻":[28.2,46.0,33.3,56.6,178],"傅肜傅佥":[41.7,53.4,51.1,56.2,175],"张飞":[12.8,33.0,33.3,32.6,169],"张横":[38.9,50.9,54.4,47.2,164],"界孙登":[24.1,41.9,49.1,32.6,163],"界诸葛诞":[16.4,29.1,33.3,24.4,147],"赵云":[11.4,30.6,25.0,36.5,143],"裴元绍":[40.0,42.7,47.5,37.1,140],"孙翎鸾":[29.5,46.4,61.9,37.1,134],"曹操":[20.0,38.5,39.3,37.5,134],"华雄":[6.5,26.7,23.7,28.8,121],"李肃":[7.7,34.5,35.0,34.1,97],"伊籍":[0.0,47.3,43.2,53.3,81],"孙狼":[42.9,57.1,55.6,58.3,70],"张闿":[22.2,35.9,28.6,44.4,66],"严白虎":[9.1,39.0,33.3,47.1,63],"张温":[0.0,38.8,48.1,27.3,54],"辛毗":[9.1,26.3,36.8,15.8,49],"桥蕤":[0.0,28.6,42.9,19.1,45],"刘徽":[50.0,0.0,0.0,0.0,6]}};

  function getWinrateTierLabel(tier) {
    if (tier === 'elite') return '尖子班(前500)';
    if (tier === 'normal120') return '普通班(120+)';
    return '普通班(国护+)';
  }

  // 已知内置胜率表与客户端规范名的别名兼容（如 卧龙诸葛亮 <-> 卧龙诸葛、郭图逄纪 <-> 郭图逢纪、改鲍三娘 -> 鲍三娘）
  const WINRATE_NAME_ALIASES = {
    '卧龙诸葛亮': ['卧龙诸葛'],
    '郭图逄纪': ['郭图逢纪'],
    '改鲍三娘': ['鲍三娘'],
  };
  // 当同一武将存在旧版与新版（改）两份胜率数据时，忽略旧版键，统一采用新版键数据
  const WINRATE_SKIP_LEGACY_NAMES = new Set(['鲍三娘']);

  function resolveEntryForWinrateName(rawName, qiazhiByNorm) {
    const candidates = [rawName, ...(WINRATE_NAME_ALIASES[rawName] || [])];
    // 1) 优先按规范全名（state.byName / byNameAll）严格匹配（canonicalName === norm）
    for (const cand of candidates) {
      const norm = normalizeName(cand);
      if (!norm) continue;
      const list = state.byNameAll && state.byNameAll.get(norm);
      if (list && list.length > 0) {
        const exactList = list.filter(e => normalizeName(e.canonicalName || e.name) === norm);
        if (exactList.length > 0) {
          return pickPreferredNameEntry(exactList, norm);
        }
      }
    }
    // 2) 借助锦囊袋恰知官方 pool（id -> 规范名，含全部 SP/界SP 精确 GeneralID）反查 state.byId，避免任何重名错绑
    if (qiazhiByNorm && qiazhiByNorm.size > 0) {
      for (const cand of candidates) {
        const norm = normalizeName(cand);
        const qid = qiazhiByNorm.get(norm);
        if (qid && state.byId.has(qid)) return state.byId.get(qid);
      }
    }
    // 3) 兜底按 state.byName 查找，但严格防止「无前缀标将」错绑到「带前缀武将(SP/界/谋/神等)」或反之
    const rawHasPrefix = hasNamePrefix(rawName);
    for (const cand of candidates) {
      const norm = normalizeName(cand);
      if (!norm) continue;
      const hit = state.byName.get(norm);
      if (!hit) continue;
      const hitName = hit.canonicalName || hit.name || '';
      if (hasNamePrefix(hitName) !== rawHasPrefix) continue;
      return hit;
    }
    return null;
  }

  function applyBuiltinNov2026Winrates() {
    if (!state.byName || state.byName.size === 0) return 0;
    const tier = (state.winrateTier === 'elite' || state.winrateTier === 'normal120') ? state.winrateTier : 'normal';
    const primaryTable = BUILTIN_NOV2026_WINRATES_BY_TIER[tier] || BUILTIN_NOV2026_WINRATES_BY_TIER.normal || {};
    const fallbackTable = BUILTIN_NOV2026_WINRATES_BY_TIER.normal || {};
    const nextMap = new Map();
    // 先保留非内置来源的兜底数据（若有）
    for (const [gid, prev] of state.winrateById.entries()) {
      if (prev && prev.source && !String(prev.source).startsWith('builtin_2026_11')) {
        nextMap.set(gid, prev);
      }
    }
    // 若锦囊袋恰知 pool 可用，构建 normName -> GeneralID 精确辅助表（优先非体验版）
    const qiazhiByNorm = new Map();
    const q = getQiazhiData();
    if (q && Array.isArray(q.pool)) {
      for (let i = 0; i < q.pool.length; i++) {
        const item = q.pool[i];
        if (!item) continue;
        const qid = Number(item.id);
        const qnorm = normalizeName(item.name);
        if (!Number.isInteger(qid) || qid <= 0 || !qnorm) continue;
        if (!qiazhiByNorm.has(qnorm) || !isTrialOrTestName(item.name)) {
          qiazhiByNorm.set(qnorm, qid);
        }
      }
    }
    let matched = 0;
    let totalGames = 0;
    const allNames = new Set([...Object.keys(fallbackTable), ...Object.keys(primaryTable)]);
    for (const rawName of allNames) {
      if (WINRATE_SKIP_LEGACY_NAMES.has(rawName)) continue;
      const arr = primaryTable[rawName] || fallbackTable[rawName];
      const isFallback = !primaryTable[rawName];
      if (!Array.isArray(arr) || arr.length < 4) continue;
      const entry = resolveEntryForWinrateName(rawName, qiazhiByNorm);
      if (!entry) continue;
      const prev = nextMap.get(entry.id) || {};
      const lr = arr[0] !== null && Number.isFinite(Number(arr[0])) ? Number(arr[0]) : (prev.landlordRate ?? null);
      const fr = arr[1] !== null && Number.isFinite(Number(arr[1])) ? Number(arr[1]) : (prev.farmerRate ?? null);
      const p2 = arr[2] !== null && Number.isFinite(Number(arr[2])) ? Number(arr[2]) : (prev.pos2Rate ?? null);
      const p3 = arr[3] !== null && Number.isFinite(Number(arr[3])) ? Number(arr[3]) : (prev.pos3Rate ?? null);
      const games = Number(arr[4]) || prev.games || 0;
      if (lr === null && fr === null) continue;
      nextMap.set(entry.id, {
        landlordRate: lr,
        farmerRate: fr,
        pos2Rate: p2,
        pos3Rate: p3,
        games,
        rows: Math.max(prev.rows || 0, games > 0 ? Math.min(999, Math.round(games / 100)) : 1),
        source: isFallback ? 'builtin_2026_11_fallback' : ('builtin_2026_11_' + tier),
      });
      totalGames += games;
      matched++;
    }
    if (nextMap.size > 0) {
      state.winrateById = nextMap;
    }
    state.builtinNov2026Matched = matched;
    if (totalGames > 0) state.winrateTotalGames = totalGames;
    return matched;
  }

  function getSortPreferredRole() {
    if (state.sortMode === 'landlord_desc' || state.sortMode === 'landlord_asc') return 'landlord';
    if (state.sortMode === 'farmer_desc' || state.sortMode === 'farmer_asc') return 'farmer';
    return 'auto';
  }

  function extractSeatFeatures(seatNode) {
    const props = [];
    const skins = [];
    const texts = [];
    if (!seatNode || typeof seatNode !== 'object') return { props, skins, texts, directRole: 'auto', source: '' };

    let landlordScore = 0;
    let farmerScore = 0;
    let source = '';

    const inspectObjProps = (obj, prefix, depth) => {
      if (!obj || typeof obj !== 'object' || depth > 2) return;
      let keys;
      try { keys = Object.keys(obj); } catch (_) { return; }
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (!/lord|landlord|farmer|identity|role|camp|seat|turn|index|type|isMain|main|king|rebel/i.test(k)) continue;
        let v;
        try { v = obj[k]; } catch (_) { continue; }
        if (v == null || typeof v === 'function') continue;
        if (typeof v === 'boolean' || typeof v === 'number' || typeof v === 'string') {
          const sv = String(v).slice(0, 24);
          const sig = `${prefix}${k}=${sv}`;
          if (props.length < 30) props.push(sig);
          if (/^(isLord|isLandlord|lord|landlord|_isLord|_isLandlord)$/i.test(k)) {
            if (v === true || v === 1 || sv === 'true') { landlordScore += 6; source = sig; }
            else if (v === false || v === 0 || sv === 'false') { farmerScore += 4; source = sig; }
          } else if (/^(isFarmer|farmer|_isFarmer)$/i.test(k)) {
            if (v === true || v === 1 || sv === 'true') { farmerScore += 6; source = sig; }
          } else if (/identity|role|camp/i.test(k)) {
            if (/landlord|lord|dizhu|地主/i.test(sv)) { landlordScore += 5; source = sig; }
            else if (/farmer|nongmin|peasant|农民/i.test(sv)) { farmerScore += 5; source = sig; }
          }
        } else if (depth < 2 && typeof v === 'object' && /data|info|vo|seat|player|model|role/i.test(k)) {
          inspectObjProps(v, `${prefix}${k}.`, depth + 1);
        }
      }
    };

    inspectObjProps(seatNode, '', 0);
    const dataCandidates = [seatNode.data, seatNode._data, seatNode.seatInfo, seatNode._seatInfo, seatNode.playerInfo, seatNode._playerInfo, seatNode.vo, seatNode._vo];
    for (let i = 0; i < dataCandidates.length; i++) {
      if (dataCandidates[i] && typeof dataCandidates[i] === 'object') {
        inspectObjProps(dataCandidates[i], 'data.', 1);
      }
    }

    const stack = [seatNode];
    let visited = 0;
    while (stack.length && visited < 260) {
      const sn = stack.pop();
      visited++;
      if (!sn || !sn.visible || sn.destroyed) continue;
      if (sn.name === TAG_PREFIX || sn.name === WINRATE_TAG_PREFIX) continue;
      const sSkin = typeof sn.skin === 'string' ? sn.skin : '';
      const sTxt = typeof sn.text === 'string' ? sn.text.trim() : '';
      if (sSkin) {
        const tail = sSkin.slice(-48);
        if (/dizhu|landlord|lord|nongmin|farmer|identity|role|icon|flag|hat|crown|ddz|fight/i.test(tail) && skins.length < 20) {
          skins.push(tail);
        }
        if (/dizhu|landlord|icon_lord|lord_icon|ddz_lord|ddz_dz/i.test(sSkin)) { landlordScore += 4; source = source || tail; }
        else if (/nongmin|farmer|peasant|ddz_nm|ddz_farmer/i.test(sSkin)) { farmerScore += 4; source = source || tail; }
      }
      if (sTxt) {
        if (texts.length < 16) texts.push(sTxt.slice(0, 24));
        if (/^地主$|地主|飞扬|跋扈/.test(sTxt)) { landlordScore += 4; source = source || sTxt; }
        else if (/^农民$|农民/.test(sTxt)) { farmerScore += 4; source = source || sTxt; }
      }
      const sch = getChildren(sn);
      for (let i = 0; i < sch.length; i++) stack.push(sch[i]);
    }

    // 结合历史学习到的特征权重进行辅助判断
    const lr = state.learnedRoles;
    if (lr && landlordScore === farmerScore) {
      let learnedLandlord = 0;
      let learnedFarmer = 0;
      for (const p of props) {
        const rec = lr.propValues && lr.propValues[p];
        if (rec) {
          if (rec.landlord >= 2 && rec.farmer === 0) learnedLandlord += 3;
          else if (rec.farmer >= 2 && rec.landlord === 0) learnedFarmer += 3;
        }
      }
      for (const sk of skins) {
        const rec = lr.skinTokens && lr.skinTokens[sk];
        if (rec) {
          if (rec.landlord >= 2 && rec.farmer === 0) learnedLandlord += 3;
          else if (rec.farmer >= 2 && rec.landlord === 0) learnedFarmer += 3;
        }
      }
      if (learnedLandlord > learnedFarmer) {
        landlordScore += 3;
        source = source || '已学习特征';
      } else if (learnedFarmer > learnedLandlord) {
        farmerScore += 3;
        source = source || '已学习特征';
      }
    }

    const directRole = landlordScore > farmerScore ? 'landlord' : (farmerScore > landlordScore ? 'farmer' : 'auto');
    return { props, skins, texts, directRole, source };
  }

  function findSelfSeatNode(stage) {
    if (!stage) return null;
    const stack = [stage];
    let visited = 0;
    while (stack.length && visited < 2600) {
      const n = stack.pop();
      visited++;
      if (!n || !n.visible || n.destroyed) continue;
      if (n.name === TAG_PREFIX || n.name === WINRATE_TAG_PREFIX) continue;
      const cls = String((n.constructor && n.constructor.name) || '');
      const nm = String(n.name || '');
      if (/TableSelfSeatUI|SelfSeatUI|SelfSeat/i.test(cls + ' ' + nm)) {
        return n;
      }
      const ch = getChildren(n);
      for (let i = 0; i < ch.length; i++) stack.push(ch[i]);
    }
    return null;
  }

  function createEmptyOpponentStats(planSig = '', planLabel = '') {
    return {
      planSig: String(planSig || ''),
      planLabel: String(planLabel || ''),
      startedAt: Date.now(),
      updatedAt: Date.now(),
      matches: 0,
      landlordCount: 0,
      landlordScoreSum: 0,
      farmerCount: 0,
      farmerScoreSum: 0,
      recent: [], // [{ at, selfRole, landlord, farmers }]
    };
  }

  function persistOpponentStats(stats) {
    if (!stats || typeof stats !== 'object') return;
    if (!state.opponentStatsByPlan || typeof state.opponentStatsByPlan !== 'object') {
      state.opponentStatsByPlan = {};
    }
    const key = String(stats.planSig || '__default__');
    state.opponentStatsByPlan[key] = stats;
    // 最多保留最近 30 套方案的历史统计，防止存储无限增长
    const keys = Object.keys(state.opponentStatsByPlan);
    if (keys.length > 30) {
      keys.sort((a, b) => {
        const ua = Number((state.opponentStatsByPlan[a] && state.opponentStatsByPlan[a].updatedAt) || 0);
        const ub = Number((state.opponentStatsByPlan[b] && state.opponentStatsByPlan[b].updatedAt) || 0);
        return ub - ua;
      });
      for (let i = 30; i < keys.length; i++) {
        delete state.opponentStatsByPlan[keys[i]];
      }
    }
    safeSetJson(STORAGE_KEY_OPPONENT_STATS, stats);
    safeSetJson(STORAGE_KEY_OPPONENT_STATS_BY_PLAN, state.opponentStatsByPlan);
  }

  function ensureOpponentStatsBucket(planSig, planLabel) {
    if (!state.opponentStatsByPlan || typeof state.opponentStatsByPlan !== 'object') {
      state.opponentStatsByPlan = {};
    }
    const cur = state.opponentStats;
    const targetKey = String(planSig || (cur && cur.planSig) || '__default__');

    // 先把当前活跃方案存档到按方案分桶字典里，切回旧方案时可直接恢复，不丢失数据
    if (cur && typeof cur === 'object' && cur.planSig) {
      state.opponentStatsByPlan[String(cur.planSig)] = cur;
    }

    if (!cur || typeof cur !== 'object') {
      const existing = state.opponentStatsByPlan[targetKey];
      state.opponentStats = (existing && typeof existing === 'object')
        ? existing
        : createEmptyOpponentStats(planSig, planLabel);
      if (planSig) state.opponentStats.planSig = String(planSig);
      if (planLabel) state.opponentStats.planLabel = String(planLabel);
      persistOpponentStats(state.opponentStats);
      return false;
    }

    if (planSig && cur.planSig && cur.planSig !== planSig) {
      // 禁将方案发生变化：保存旧方案，若有该新方案的历史统计则恢复，否则开新桶从 0 统计
      state.opponentStatsByPlan[String(cur.planSig)] = cur;
      const saved = state.opponentStatsByPlan[String(planSig)];
      if (saved && typeof saved === 'object') {
        state.opponentStats = saved;
        if (planLabel) state.opponentStats.planLabel = String(planLabel);
      } else {
        state.opponentStats = createEmptyOpponentStats(planSig, planLabel);
      }
      state.battleRecordedSig = '';
      persistOpponentStats(state.opponentStats);
      return true;
    }

    if (planSig && !cur.planSig) {
      // 之前是未打开禁将时的临时默认桶；若该方案已有历史记录则合并或切换
      const saved = state.opponentStatsByPlan[String(planSig)];
      if (saved && typeof saved === 'object' && (!cur.matches || cur.matches === 0)) {
        state.opponentStats = saved;
        if (planLabel) state.opponentStats.planLabel = String(planLabel);
        persistOpponentStats(state.opponentStats);
      } else {
        cur.planSig = String(planSig);
        if (planLabel) cur.planLabel = String(planLabel);
        persistOpponentStats(cur);
      }
    } else if (planLabel && cur.planLabel !== planLabel) {
      cur.planLabel = String(planLabel);
      persistOpponentStats(cur);
    }
    return false;
  }

  function hashIdList(ids) {
    let h = 2166136261;
    for (let i = 0; i < ids.length; i++) {
      const s = String(ids[i]);
      for (let j = 0; j < s.length; j++) {
        h ^= s.charCodeAt(j);
        h = Math.imul(h, 16777619);
      }
      h ^= 44;
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  function isItemBannedInPanel(item, selectedSet) {
    if (!item || typeof item !== 'object') return false;
    if (selectedSet && selectedSet.has(item)) return true;
    const trueBanKeys = [
      'isForbid', 'IsForbid', 'forbid', 'Forbid', 'forbidFlag', 'ForbidFlag',
      'isForbidden', 'IsForbidden', 'forbidden', 'Forbidden',
      'isBan', 'IsBan', 'ban', 'Ban', 'banned', 'isBanned',
      'isDisable', 'IsDisable', 'disable', 'Disable', 'disabled',
      'isClose', 'IsClose', 'closed',
    ];
    for (let i = 0; i < trueBanKeys.length; i++) {
      const k = trueBanKeys[i];
      if (!(k in item)) continue;
      try {
        const v = item[k];
        if (v === true || v === 1) return true;
      } catch (_) {}
    }
    try {
      if (item.isOpen === false || item.IsOpen === false || item.openFlag === 0) return true;
    } catch (_) {}
    return false;
  }

  function capturePoolSnapshotFromPanel(flatPanel, force = false) {
    if (!flatPanel || state.byId.size === 0) return null;
    const now = Date.now();
    if (!force && now - state.lastPoolSyncAt < 350) return state.poolSnapshot;
    const found = findPanelDataArray(flatPanel);
    if (!found || !Array.isArray(found.arr) || found.arr.length === 0) return null;
    const arr = found.arr;

    // 仅在全量或较大将池列表中统计（避免筛选单势力小列表误覆盖整个禁将方案统计）
    // 如果之前已经有大池子快照且当前列表明显只是子筛选（< 上次总数的 60% 且 < 80），则跳过覆盖
    const prevTotal = state.poolSnapshot ? Number(state.poolSnapshot.totalInList || 0) : 0;
    if (!force && prevTotal >= 120 && arr.length < Math.min(80, Math.floor(prevTotal * 0.6))) {
      return state.poolSnapshot;
    }

    const haveByData = buildPanelHaveLookup(flatPanel);
    const selSet = collectSelectedDataSet(flatPanel, arr);
    const uiByData = new Map();
    try {
      if (flatPanel.itemUIDic && typeof flatPanel.itemUIDic === 'object') {
        const items = Object.values(flatPanel.itemUIDic);
        for (let i = 0; i < items.length; i++) {
          const uiNode = items[i];
          if (uiNode && !uiNode.destroyed && uiNode.rendererData != null) {
            uiByData.set(uiNode.rendererData, uiNode);
          }
        }
      }
    } catch (_) {}

    const ownedIds = [];
    const bannedIds = [];
    const enabledIds = [];
    const seenGids = new Set();

    for (let i = 0; i < arr.length; i++) {
      const item = arr[i];
      const gid = getItemGeneralId(item);
      if (!gid || seenGids.has(gid)) continue;
      seenGids.add(gid);
      const owned = isGeneralItemOwned(item, haveByData);
      if (!owned) continue;
      ownedIds.push(gid);
      const uiNode = uiByData.get(item);
      const banned = isItemBannedInPanel(item, selSet) || Boolean(uiNode && uiNode.selected === true);
      if (banned) bannedIds.push(gid);
      else enabledIds.push(gid);
    }

    if (ownedIds.length === 0) return state.poolSnapshot;

    // 刚打开弹窗前 600ms 若游戏还没把禁将 selected 填完且之前已有快照，先不误判为“0禁将”
    if (!force && bannedIds.length === 0 && flatPanel.__jndFirstSeenAt && (now - flatPanel.__jndFirstSeenAt) < 700 && state.poolSnapshot && state.poolSnapshot.bannedCount > 0) {
      return state.poolSnapshot;
    }

    state.lastPoolSyncAt = now;
    enabledIds.sort((a, b) => a - b);
    bannedIds.sort((a, b) => a - b);

    const planSig = `${enabledIds.length}:${bannedIds.length}:${hashIdList(enabledIds)}`;
    const planLabel = `开${enabledIds.length}将 / 禁${bannedIds.length}将 (#${planSig.slice(-6)})`;

    const prevSig = state.poolSnapshot ? state.poolSnapshot.planSig : '';
    const snapshot = {
      planSig,
      planLabel,
      updatedAt: now,
      totalInList: arr.length,
      ownedCount: ownedIds.length,
      enabledCount: enabledIds.length,
      bannedCount: bannedIds.length,
      enabledIds,
      bannedIds,
    };

    const planChanged = Boolean(prevSig && prevSig !== planSig);
    state.poolSnapshot = snapshot;
    safeSetJson(STORAGE_KEY_POOL_SNAPSHOT, snapshot);
    const oppReset = ensureOpponentStatsBucket(planSig, planLabel);

    if (planChanged || oppReset || !prevSig) {
      updateControlPanel();
      if (ui && ui.toastEl && oppReset) {
        ui.toastEl.textContent = `检测到禁将方案变更（${planLabel}），已重置对手均分统计`;
      }
    }
    return snapshot;
  }

  function computePoolScoreBreakdown(snapshot) {
    if (!snapshot || !Array.isArray(snapshot.enabledIds) || snapshot.enabledIds.length === 0) {
      return null;
    }
    const bucketMap = new Map(); // scoreKey -> { score, count, weightSum, probKnownCount }
    let totalCount = 0;
    let totalWeight = 0;
    let totalScoreSum = 0;
    let weightedScoreSum = 0;
    let scoredCount = 0;
    let probKnownTotal = 0;

    for (let i = 0; i < snapshot.enabledIds.length; i++) {
      const gid = snapshot.enabledIds[i];
      const entry = state.byId.get(gid);
      const probRec = state.probById.get(gid);
      const score = entry && Number.isFinite(Number(entry.matchScore)) ? Number(entry.matchScore) : null;
      const prob = probRec && Number.isFinite(Number(probRec.prob)) && Number(probRec.prob) > 0 ? Number(probRec.prob) : 0;

      const key = score !== null ? String(score) : 'unknown';
      let bucket = bucketMap.get(key);
      if (!bucket) {
        bucket = { score, count: 0, weightSum: 0, probKnownCount: 0 };
        bucketMap.set(key, bucket);
      }
      bucket.count++;
      totalCount++;
      if (score !== null) {
        totalScoreSum += score;
        scoredCount++;
      }
      if (prob > 0) {
        bucket.weightSum += prob;
        bucket.probKnownCount++;
        totalWeight += prob;
        probKnownTotal++;
        if (score !== null) weightedScoreSum += score * prob;
      }
    }

    const rows = Array.from(bucketMap.values()).sort((a, b) => {
      if (a.score === null && b.score === null) return 0;
      if (a.score === null) return 1;
      if (b.score === null) return -1;
      return b.score - a.score;
    });

    return {
      rows,
      totalCount,
      scoredCount,
      probKnownTotal,
      totalWeight,
      avgScore: scoredCount > 0 ? totalScoreSum / scoredCount : null,
      weightedAvgScore: totalWeight > 0 ? weightedScoreSum / totalWeight : null,
    };
  }

  function findSeatContainerNode(stage, selfSeat) {
    // 1. 优先从自己座位往上找（通常 selfSeat.parent 或祖父节点就是 seatContainer，且挂载了 seatUIs 数组）
    let cur = selfSeat && selfSeat.parent;
    let steps = 0;
    while (cur && cur !== stage && steps < 6) {
      if (Array.isArray(cur.seatUIs) && cur.seatUIs.length >= 2) return cur;
      if (cur.seatContainer && Array.isArray(cur.seatContainer.seatUIs) && cur.seatContainer.seatUIs.length >= 2) {
        return cur.seatContainer;
      }
      cur = cur.parent;
      steps++;
    }
    // 2. 兜底扫描舞台查找挂载了 seatUIs 数组的容器（与打小抄一致：SceneLayer -> TableGameScene -> seatContainer.seatUIs）
    if (!stage) return null;
    const stack = [stage];
    let visited = 0;
    while (stack.length && visited < 4000) {
      const n = stack.pop();
      visited++;
      if (!n || n.destroyed) continue;
      if (isOwnOverlayNode(n)) continue;
      if (Array.isArray(n.seatUIs) && n.seatUIs.length >= 2) return n;
      if (n.seatContainer && Array.isArray(n.seatContainer.seatUIs) && n.seatContainer.seatUIs.length >= 2) {
        return n.seatContainer;
      }
      const ch = getChildren(n);
      for (let i = 0; i < ch.length; i++) stack.push(ch[i]);
    }
    return null;
  }

  function findBattleSeatNodes(stage, selfSeat) {
    if (!stage) return [];
    const seats = [];
    const seen = new Set();

    // 优先通过 seatContainer.seatUIs 直接拿到全部有效座位（避免类名不匹配导致漏抓）
    const container = findSeatContainerNode(stage, selfSeat);
    if (container && Array.isArray(container.seatUIs)) {
      for (let i = 0; i < container.seatUIs.length; i++) {
        const uiNode = container.seatUIs[i];
        if (!uiNode || uiNode.destroyed) continue;
        const seatObj = uiNode.seat;
        if (seatObj && seatObj.isHide) continue;
        if (!uiNode.visible && (!seatObj || seatObj.isHide)) continue;
        if (seen.has(uiNode)) continue;
        seen.add(uiNode);
        const cls = String((uiNode.constructor && uiNode.constructor.name) || '');
        const nm = String(uiNode.name || '');
        const isSelfCls = uiNode === selfSeat || /TableSelfSeatUI|SelfSeatUI|SelfSeat/i.test(cls + ' ' + nm);
        seats.push({ node: uiNode, seat: seatObj || null, isSelf: isSelfCls });
      }
      if (seats.length >= 3) return seats;
    }

    if (selfSeat && !selfSeat.destroyed && selfSeat.visible && !seen.has(selfSeat)) {
      seats.push({ node: selfSeat, seat: selfSeat.seat || null, isSelf: true });
      seen.add(selfSeat);
    }

    const stack = [stage];
    let visited = 0;
    while (stack.length && visited < 4500) {
      const n = stack.pop();
      visited++;
      if (!n || !n.visible || n.destroyed) continue;
      if (isOwnOverlayNode(n)) continue;
      if (seen.has(n)) continue;
      const cls = String((n.constructor && n.constructor.name) || '');
      const nm = String(n.name || '');
      const hasSeatObj = Boolean(n.seat && typeof n.seat === 'object' && !n.seat.isHide && ('index' in n.seat || 'figure' in n.seat));
      const isSelfCls = /TableSelfSeatUI|SelfSeatUI|SelfSeat/i.test(cls + ' ' + nm);
      const isOtherSeatCls = hasSeatObj ||
        /^(?:TableSeatUI|SeatUI|SeatView|PlayerSeat|GameSeat|BattleSeat|FightSeat|RoleSeat|TablePlayer)$/i.test(cls) ||
        /TableSeatUI|OtherSeatUI|NormalSeatUI|EnemySeatUI|FightSeatUI|SeatUI/i.test(cls + ' ' + nm);
      if (isSelfCls || isOtherSeatCls) {
        seen.add(n);
        seats.push({ node: n, seat: n.seat || null, isSelf: isSelfCls });
        continue;
      }
      const ch = getChildren(n);
      for (let i = 0; i < ch.length; i++) stack.push(ch[i]);
    }
    return seats;
  }

  function extractSeatGeneralEntry(seatNode, seatObj) {
    if (!seatNode && !seatObj) return null;
    const directId = extractGeneralIdFromObj(seatObj || seatNode, 0);
    if (directId && state.byId.has(directId)) return state.byId.get(directId);
    if (seatNode) {
      const nodeId = extractGeneralIdFromObj(seatNode, 0);
      if (nodeId && state.byId.has(nodeId)) return state.byId.get(nodeId);
    }
    const dataCandidates = [
      seatObj,
      seatObj && seatObj.general, seatObj && seatObj.generalInfo, seatObj && seatObj.generalVO,
      seatObj && seatObj.generalData, seatObj && seatObj.skinBaseVO, seatObj && seatObj.playerInfo,
      seatObj && seatObj.seatInfo, seatObj && seatObj.data, seatObj && seatObj._data,
      seatNode && seatNode.seat, seatNode && seatNode._seat,
      seatNode && seatNode.data, seatNode && seatNode._data,
      seatNode && seatNode.seatInfo, seatNode && seatNode._seatInfo,
      seatNode && seatNode.playerInfo, seatNode && seatNode._playerInfo,
      seatNode && seatNode.vo, seatNode && seatNode._vo,
      seatNode && seatNode.generalVO, seatNode && seatNode._generalVO,
      seatNode && seatNode.generalData, seatNode && seatNode._generalData,
      seatNode && seatNode.seatData, seatNode && seatNode._seatData,
    ];
    for (let i = 0; i < dataCandidates.length; i++) {
      const c = dataCandidates[i];
      if (!c || typeof c !== 'object') continue;
      const gid = extractGeneralIdFromObj(c, 0);
      if (gid && state.byId.has(gid)) return state.byId.get(gid);
    }
    if (seatNode) {
      const inspected = inspectCardSubtree(seatNode, 6);
      if (inspected && inspected.entry) return inspected.entry;
    }
    return null;
  }

  function inferRoleFromSeatObj(seatObj) {
    if (!seatObj || typeof seatObj !== 'object') return 'auto';
    // 1. 斗地主常见：figure / identity / role 字段（字符串或数字，或地主先手 fixedViewId === 1）
    const strKeys = ['roleName', 'identityName', 'figureName', 'campName'];
    for (let i = 0; i < strKeys.length; i++) {
      const v = seatObj[strKeys[i]];
      if (typeof v !== 'string') continue;
      if (/地主|landlord|dizhu|lord/i.test(v)) return 'landlord';
      if (/农民|farmer|nongmin/i.test(v)) return 'farmer';
    }
    if (seatObj.isLandlord === true || seatObj.isLord === true || seatObj.isDizhu === true) return 'landlord';
    if (seatObj.isFarmer === true || seatObj.isNongmin === true) return 'farmer';
    return 'auto';
  }

  function detectIsDoudizhuMatch(stage, selfSeat, matchRoots) {
    // 判定当前牌桌/选将是否属于「斗地主模式」：
    // 1. 最可靠特征：斗地主固定 3 个有效座位；2v2 为 4 座位，身份/国战为 5/6/8 座位，1v1 为 2 座位
    const seats = findBattleSeatNodes(stage, selfSeat);
    if (seats.length > 0) {
      const uniq = new Set();
      for (let i = 0; i < seats.length; i++) {
        const s = seats[i];
        const so = s.seat || (s.node && s.node.seat) || null;
        const idx = so && so.index != null ? Number(so.index) : null;
        const vid = so && so.fixedViewId != null ? Number(so.fixedViewId) : null;
        const k = idx !== null
          ? `idx_${idx}`
          : (vid !== null ? `vid_${vid}` : `node_${i}`);
        uniq.add(k);
      }
      if (uniq.size >= 4) {
        return { mode: 'non_ddz', reason: `座位数=${uniq.size}(非斗地主)` };
      }
      if (uniq.size === 2) {
        return { mode: 'non_ddz', reason: '座位数=2(1v1)' };
      }
      if (uniq.size === 3) {
        // 3 个座位时，再检查是否存在明确的非斗地主特征（如排位/2v2/国战/主公/忠臣/内奸/队友）
        let nonDdzHit = '';
        let ddzHit = '';
        const roots = (matchRoots && matchRoots.length) ? matchRoots.concat([stage]) : [stage];
        for (let r = 0; r < roots.length; r++) {
          const root = roots[r];
          if (!root) continue;
          const stack = [root];
          let visited = 0;
          const limit = root === stage ? 1200 : 500;
          while (stack.length && visited < limit) {
            const n = stack.pop();
            visited++;
            if (!n || !n.visible || n.destroyed) continue;
            if (isOwnOverlayNode(n)) continue;
            const cls = String((n.constructor && n.constructor.name) || '');
            const nm = String(n.name || '');
            const txt = typeof n.text === 'string' ? n.text.trim() : '';
            const skin = typeof n.skin === 'string' ? n.skin : '';
            if (/FightLord|Landlord|DouDiZhu|Ddz/i.test(cls + ' ' + nm) || /dizhu|landlord|nongmin|farmer|ddz_/i.test(skin)) {
              ddzHit = ddzHit || (cls || nm || 'ddz皮肤');
            }
            if (/^(?:地主|农民|抢地主|叫地主|不抢)$|抢地主|叫地主|等待地主|地主已选|斗地主/.test(txt)) {
              ddzHit = ddzHit || txt.slice(0, 10);
            }
            if (/TwoVsTwo|2v2|Rank2v2|GuoZhan|ShenFen|Identity/i.test(cls + ' ' + nm)) {
              nonDdzHit = cls || nm;
              break;
            }
            if (/排位赛|2v2|2V2|暖色方|冷色方|队友选将|队友手牌|忠臣|内奸|反贼|国战|珠联璧合|双将/.test(txt)) {
              nonDdzHit = txt.slice(0, 12);
              break;
            }
            const ch = getChildren(n);
            for (let j = 0; j < ch.length; j++) stack.push(ch[j]);
          }
          if (nonDdzHit) break;
        }
        if (nonDdzHit && !ddzHit) {
          return { mode: 'non_ddz', reason: `非斗地主特征:${nonDdzHit}` };
        }
        return { mode: 'ddz', reason: ddzHit ? `3人+${ddzHit}` : '3人牌桌' };
      }
    }

    // 2. 尚未拿到完整座位时（极早期选将弹窗）：按文本/类名/皮肤判别
    const roots = (matchRoots && matchRoots.length) ? matchRoots.concat([stage]) : [stage];
    let ddzHit = '';
    let nonDdzHit = '';
    for (let r = 0; r < roots.length; r++) {
      const root = roots[r];
      if (!root) continue;
      const stack = [root];
      let visited = 0;
      const limit = root === stage ? 1400 : 600;
      while (stack.length && visited < limit) {
        const n = stack.pop();
        visited++;
        if (!n || !n.visible || n.destroyed) continue;
        if (isOwnOverlayNode(n)) continue;
        const cls = String((n.constructor && n.constructor.name) || '');
        const nm = String(n.name || '');
        const txt = typeof n.text === 'string' ? n.text.trim() : '';
        const skin = typeof n.skin === 'string' ? n.skin : '';
        if (/FightLord|Landlord|DouDiZhu|Ddz/i.test(cls + ' ' + nm) || /dizhu|landlord|nongmin|farmer|ddz_/i.test(skin)) {
          ddzHit = ddzHit || (cls || nm || 'ddz资源');
        }
        if (/抢地主|叫地主|不抢|等待地主|地主已选|斗地主|^地主$|^农民$/.test(txt)) {
          ddzHit = ddzHit || txt.slice(0, 10);
        }
        if (/TwoVsTwo|2v2|Rank2v2|GuoZhan|ShenFen|TeamSelect|Teammate/i.test(cls + ' ' + nm)) {
          nonDdzHit = nonDdzHit || (cls || nm);
        }
        if (/排位赛|2v2|2V2|暖色方|冷色方|队友|忠臣|内奸|反贼|国战|主公|双将|1v1|1V1/.test(txt)) {
          nonDdzHit = nonDdzHit || txt.slice(0, 12);
        }
        const ch = getChildren(n);
        for (let j = 0; j < ch.length; j++) stack.push(ch[j]);
      }
    }
    if (nonDdzHit && !ddzHit) return { mode: 'non_ddz', reason: `选将特征:${nonDdzHit}` };
    if (ddzHit) return { mode: 'ddz', reason: `选将特征:${ddzHit}` };
    return { mode: 'unknown', reason: '未检测到斗地主特征' };
  }

  function recordBattleOpponents(stage, selfSeat) {
    if (!stage || !selfSeat || state.byId.size === 0) return;
    if (state.battleRecordedSig) return;

    const seats = findBattleSeatNodes(stage, selfSeat);
    if (seats.length < 3) return;

    // 斗地主固定 3 个座位（1 自己 + 2 他人）
    // 注意：先保留全部 3 个座位的阵营/角色信息（即使某座位尚未亮将或暂无真分），
    // 这样 3 人 figure（1 地主 vs 2 农民）分组在选将阶段也能 100% 精准锁出地主和农民！
    const parsed = [];
    for (let i = 0; i < seats.length; i++) {
      const s = seats[i];
      const entry = extractSeatGeneralEntry(s.node, s.seat);
      const validEntry = (entry && Number.isFinite(Number(entry.matchScore))) ? entry : null;
      const feat = extractSeatFeatures(s.node);
      let role = feat.directRole;
      if (role === 'auto') role = inferRoleFromSeatObj(s.seat);
      const seatObj = s.seat || (s.node && s.node.seat) || null;
      const figureVal = seatObj && seatObj.figure != null ? seatObj.figure : null;
      const fixedViewId = seatObj && seatObj.fixedViewId != null ? Number(seatObj.fixedViewId) : null;
      const seatIndex = seatObj && seatObj.index != null ? Number(seatObj.index) : null;
      parsed.push({
        isSelf: s.isSelf,
        entry: validEntry,
        role,
        figureVal,
        fixedViewId,
        seatIndex,
      });
    }

    // 去掉同座位重复节点（防止嵌套座位容器重复命中）
    const uniqueByKey = [];
    const seenKeys = new Set();
    for (let i = 0; i < parsed.length; i++) {
      const p = parsed[i];
      const key = p.seatIndex !== null
        ? `${p.isSelf ? 'S' : 'O'}_idx_${p.seatIndex}`
        : (p.fixedViewId !== null
          ? `${p.isSelf ? 'S' : 'O'}_vid_${p.fixedViewId}`
          : `${p.isSelf ? 'S' : 'O'}_${p.entry ? p.entry.id : i}`);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      uniqueByKey.push(p);
    }

    // 斗地主严格为 3 人局（1 自己 + 2 他人）；2v2（4人）、国战/身份（5/8人）等一律不记录
    if (uniqueByKey.length !== 3) return;
    const selfSeatInfo = uniqueByKey.find(p => p.isSelf);
    const othersAll = uniqueByKey.filter(p => !p.isSelf);
    if (!selfSeatInfo || othersAll.length !== 2) return;

    const oppPair = othersAll;
    const trio = [selfSeatInfo, ...oppPair];

    // 关键：严格只统计真正的“对手”——
    // - 自己是地主 -> 两位农民都是对手（计入 farmerSeats，landlordSeat 必须为 null，需 2 个农民都已亮将且有真分）
    // - 自己是农民 -> 只有地主是对手（计入 landlordSeat，farmerSeats 必须为空，绝不把队友农民算进去！地主一亮将有真分即可记录）
    let landlordSeat = null;
    let farmerSeats = [];
    let selfRole = selfSeatInfo.role;

    const figCounts = new Map();
    let allHaveFig = true;
    for (let i = 0; i < trio.length; i++) {
      const fv = trio[i].figureVal;
      if (fv === null || fv === undefined || fv === '' || fv === 0) {
        allHaveFig = false;
        break;
      }
      figCounts.set(fv, (figCounts.get(fv) || 0) + 1);
    }
    if (allHaveFig && figCounts.size === 2) {
      let soloFig = null;
      for (const [fv, cnt] of figCounts.entries()) {
        if (cnt === 1) soloFig = fv;
      }
      if (soloFig !== null) {
        const lordNode = trio.find(p => p.figureVal === soloFig);
        if (lordNode) {
          if (lordNode.isSelf) {
            selfRole = 'landlord';
            landlordSeat = null;
            farmerSeats = oppPair;
          } else {
            selfRole = 'farmer';
            landlordSeat = lordNode;
            farmerSeats = [];
          }
        }
      }
    }

    // 兜底：走原有的视觉/已学习身份识别（不把 fixedViewId===1 当地主，因为 fixedViewId 是客户端视角座位编号）
    if (!landlordSeat && farmerSeats.length === 0) {
      if (selfRole === 'auto' && (state.detectedRole === 'landlord' || state.detectedRole === 'farmer')) {
        selfRole = state.detectedRole;
      }
      if (selfRole === 'landlord') {
        landlordSeat = null;
        farmerSeats = oppPair;
      } else if (selfRole === 'farmer') {
        const explicitLord = oppPair.find(p => p.role === 'landlord');
        const explicitFarmer = oppPair.find(p => p.role === 'farmer');
        if (explicitLord) {
          landlordSeat = explicitLord;
          farmerSeats = [];
        } else if (explicitFarmer) {
          landlordSeat = oppPair.find(p => p !== explicitFarmer) || null;
          farmerSeats = [];
        } else {
          // 选将阶段仅地主先亮将、队友尚未亮将时：若恰好只有一个对手已亮将，判定该亮将者为地主
          const revealedOpps = oppPair.filter(p => p.entry);
          if (revealedOpps.length === 1) {
            landlordSeat = revealedOpps[0];
            farmerSeats = [];
          } else {
            return;
          }
        }
      } else {
        const explicitLord = oppPair.find(p => p.role === 'landlord');
        if (explicitLord) {
          selfRole = 'farmer';
          landlordSeat = explicitLord;
          farmerSeats = [];
        } else if (oppPair.every(p => p.role === 'farmer')) {
          selfRole = 'landlord';
          landlordSeat = null;
          farmerSeats = oppPair;
        } else {
          return;
        }
      }
    }

    // 校验目标对手座位已亮将且具备有效真分
    if (landlordSeat) {
      if (!landlordSeat.entry) return;
    } else if (farmerSeats.length >= 2) {
      if (!farmerSeats.every(p => p.entry)) return;
    } else {
      return;
    }

    // 签名基于「自己身份 + 对手武将 ID 列表」，避免选将阶段自己未亮将时签名与正式开局不一致导致重复记入
    const oppIds = landlordSeat
      ? [landlordSeat.entry.id]
      : farmerSeats.map(p => p.entry.id).sort((a, b) => a - b);
    const matchSig = [selfRole, ...oppIds].join(':');

    // 防同一局内因牌桌弹窗/重绘触发短暂误判而重复计入（同阵容签名 3 分钟内不重复记录）
    const nowMs = Date.now();
    if (state.lastRecordedMatchSig === matchSig && (nowMs - state.lastRecordedMatchAt) < 180000) {
      state.battleRecordedSig = matchSig;
      return;
    }

    const planSig = state.poolSnapshot ? state.poolSnapshot.planSig : '';
    const planLabel = state.poolSnapshot ? state.poolSnapshot.planLabel : '未打开禁将（默认池）';
    ensureOpponentStatsBucket(planSig, planLabel);

    const stats = state.opponentStats;
    const recentEntry = {
      at: Date.now(),
      selfRole,
      landlord: null,
      farmers: [],
    };

    if (landlordSeat) {
      const sc = Number(landlordSeat.entry.matchScore);
      stats.landlordCount = (Number(stats.landlordCount) || 0) + 1;
      stats.landlordScoreSum = (Number(stats.landlordScoreSum) || 0) + sc;
      recentEntry.landlord = {
        id: landlordSeat.entry.id,
        name: landlordSeat.entry.canonicalName || landlordSeat.entry.name || `#${landlordSeat.entry.id}`,
        score: sc,
      };
    }
    for (let i = 0; i < farmerSeats.length; i++) {
      const sc = Number(farmerSeats[i].entry.matchScore);
      stats.farmerCount = (Number(stats.farmerCount) || 0) + 1;
      stats.farmerScoreSum = (Number(stats.farmerScoreSum) || 0) + sc;
      recentEntry.farmers.push({
        id: farmerSeats[i].entry.id,
        name: farmerSeats[i].entry.canonicalName || farmerSeats[i].entry.name || `#${farmerSeats[i].entry.id}`,
        score: sc,
      });
    }

    stats.matches = (Number(stats.matches) || 0) + 1;
    stats.updatedAt = Date.now();
    stats.recent = Array.isArray(stats.recent) ? stats.recent : [];
    stats.recent.unshift(recentEntry);
    if (stats.recent.length > 15) stats.recent.length = 15;

    state.battleRecordedSig = matchSig;
    state.lastRecordedMatchSig = matchSig;
    state.lastRecordedMatchAt = nowMs;
    persistOpponentStats(stats);
    updateControlPanel();
  }

  function recordLearnedRole(role, features, source) {
    if (role !== 'landlord' && role !== 'farmer') return;
    if (!state.learnedRoles || typeof state.learnedRoles !== 'object') {
      state.learnedRoles = { propValues: {}, skinTokens: {}, history: { landlord: 0, farmer: 0 } };
    }
    const lr = state.learnedRoles;
    lr.propValues = lr.propValues || {};
    lr.skinTokens = lr.skinTokens || {};
    lr.history = lr.history || { landlord: 0, farmer: 0 };
    lr.history[role] = (Number(lr.history[role]) || 0) + 1;

    if (features) {
      for (const p of (features.props || []).slice(0, 15)) {
        if (!lr.propValues[p]) lr.propValues[p] = { landlord: 0, farmer: 0 };
        lr.propValues[p][role] = (lr.propValues[p][role] || 0) + 1;
      }
      for (const sk of (features.skins || []).slice(0, 12)) {
        if (!lr.skinTokens[sk]) lr.skinTokens[sk] = { landlord: 0, farmer: 0 };
        lr.skinTokens[sk][role] = (lr.skinTokens[sk][role] || 0) + 1;
      }
    }
    state.detectedRole = role;
    state.roleSource = source || '对局学习';
    state.battleRoleLearned = true;
    safeSetJson(STORAGE_KEY_LEARNED_ROLES, lr);
    updateControlPanel();
  }

  function isNodeAliveOnStage(node, stage) {
    if (!node || node.destroyed || !node.visible) return false;
    let cur = node;
    let steps = 0;
    while (cur && steps < 28) {
      if (cur === stage) return true;
      if (cur.destroyed || !cur.visible) return false;
      cur = cur.parent;
      steps++;
    }
    return false;
  }

  function learnRoleInBattle(stage) {
    const now = Date.now();
    // 尚未记录本局对手时高频扫描（250ms），避免开局秒退来不及计入；已记录后降频到 1200ms 省性能
    const minGap = state.battleRecordedSig ? 1200 : 250;
    if (now - state.lastBattleScanAt < minGap) return;
    state.lastBattleScanAt = now;

    let selfSeat = isNodeAliveOnStage(state.battleSeatRef, stage) ? state.battleSeatRef : null;
    if (!selfSeat) {
      selfSeat = findSelfSeatNode(stage);
      if (selfSeat && selfSeat !== state.battleSeatRef) {
        // 检测到全新的牌桌座位实例，说明已进入新一局，立即重置上一局记录锁与模式缓存
        state.battleRoleLearned = false;
        state.battleRecordedSig = '';
        state.battleMode = 'unknown';
        state.battleModeReason = '';
      }
      state.battleSeatRef = selfSeat || null;
    }
    if (!selfSeat) {
      // 离开对局（回到大厅/禁将界面）：连续 3 次未找到自己座位再重置，防止对局中动画/弹窗导致瞬间误重置
      if (state.inBattle || state.battleRecordedSig || state.battleMode !== 'unknown') {
        state.battleMissingSeatCount = (state.battleMissingSeatCount || 0) + 1;
        if (state.battleMissingSeatCount >= 3) {
          state.inBattle = false;
          state.battleMode = 'unknown';
          state.battleModeReason = '';
          state.battleRoleLearned = false;
          state.battleSeatRef = null;
          state.battleRecordedSig = '';
          state.battleMissingSeatCount = 0;
          state.detectedRole = 'auto';
          state.roleSource = '';
          updateControlPanel();
        }
      }
      return;
    }

    state.battleMissingSeatCount = 0;
    state.inBattle = true;
    // 同一个座位实例在一局内模式不会变化：一旦判定为 ddz 或 non_ddz 即缓存复用，不再反复全舞台扫节点
    if (state.battleMode === 'unknown') {
      const modeCheck = detectIsDoudizhuMatch(stage, selfSeat, []);
      if (modeCheck.mode !== 'unknown') {
        state.battleMode = modeCheck.mode;
        state.battleModeReason = modeCheck.reason;
        updateControlPanel();
      }
    }
    if (state.battleMode !== 'ddz') {
      // 非斗地主模式（如 2v2、身份、国战等）禁止身份学习与对手统计
      return;
    }
    if (!state.battleRoleLearned) {
      const feat = extractSeatFeatures(selfSeat);
      if (feat.directRole === 'landlord' || feat.directRole === 'farmer') {
        recordLearnedRole(feat.directRole, feat, `对局确认:${feat.source || '自己座位'}`);
      }
    }
    if (!state.battleRecordedSig) {
      recordBattleOpponents(stage, selfSeat);
    }
  }

  function detectMatchRole(stage, matchRoots) {
    // 在选将阶段识别当前玩家是地主还是农民
    if (!matchRoots || matchRoots.length === 0) return { role: 'auto', source: '' };

    // 1. 优先检查自己座位节点（TableSelfSeatUI）属性与学习到的特征
    const selfSeat = findSelfSeatNode(stage);
    if (selfSeat) {
      const seatFeat = extractSeatFeatures(selfSeat);
      if (seatFeat.directRole !== 'auto') {
        return { role: seatFeat.directRole, source: seatFeat.source || '自己座位' };
      }
    }

    // 2. 扫描选将弹窗与舞台文本/皮肤/候选框数量特征
    let landlordHits = 0;
    let farmerHits = 0;
    let hitSource = '';
    let candidateCards = 0;
    let hasWaitLandlord = false;
    let hasLandlordPickedBanner = false;

    const scanRoots = matchRoots.concat([stage]);
    for (let r = 0; r < scanRoots.length; r++) {
      const root = scanRoots[r];
      if (!root) continue;
      const isStage = root === stage;
      const stack = [root];
      let visited = 0;
      const limit = isStage ? 1800 : 800;
      while (stack.length && visited < limit) {
        const n = stack.pop();
        visited++;
        if (!n || !n.visible || n.destroyed) continue;
        if (n.name === TAG_PREFIX || n.name === WINRATE_TAG_PREFIX) continue;

        const cls = String((n.constructor && n.constructor.name) || '');
        const txt = typeof n.text === 'string' ? n.text.trim() : '';
        const skin = typeof n.skin === 'string' ? n.skin : '';

        if (!isStage && cls === 'GeneralAvatarSprite') {
          const sz = getNodeSize(n);
          if (sz.w >= 160) candidateCards++;
        }

        if (txt) {
          if (/地主选将|你是地主|您是地主|本局地主|作为地主|地主特权|地主专属|飞扬|跋扈/.test(txt)) {
            landlordHits += 4;
            hitSource = hitSource || txt.slice(0, 16);
          } else if (/农民选将|你是农民|您是农民|本局农民|作为农民|队友选将|等待地主|地主已选/.test(txt)) {
            farmerHits += 4;
            hitSource = hitSource || txt.slice(0, 16);
            if (/等待地主/.test(txt)) hasWaitLandlord = true;
            if (/地主已选/.test(txt)) hasLandlordPickedBanner = true;
          } else if (/^地主$/.test(txt) && !isStage) {
            landlordHits += 1;
          } else if (/^农民$/.test(txt) && !isStage) {
            farmerHits += 1;
          }
        }
        if (!isStage && skin) {
          if (/dizhu|landlord|lord_icon|icon_lord|ddz_dz/i.test(skin)) {
            landlordHits += 3;
            hitSource = hitSource || skin.slice(-24);
          } else if (/nongmin|farmer|peasant|ddz_nm/i.test(skin)) {
            farmerHits += 3;
            hitSource = hitSource || skin.slice(-24);
          }
        }

        const ch = getChildren(n);
        for (let i = 0; i < ch.length; i++) stack.push(ch[i]);
      }
      if (landlordHits > 0 || farmerHits > 0) break;
    }

    if (hasWaitLandlord || hasLandlordPickedBanner) {
      return { role: 'farmer', source: hitSource || '地主选将提示' };
    }
    if (landlordHits > farmerHits) return { role: 'landlord', source: hitSource || '选将特征' };
    if (farmerHits > landlordHits) return { role: 'farmer', source: hitSource || '选将特征' };
    return { role: 'auto', source: '' };
  }

  function formatWinrateBadge(entry, isLargeCard, role) {
    if (!entry) return null;
    const wr = state.winrateById.get(entry.id);
    if (!wr) return null;

    let rate = null;
    let label = '';
    if (isLargeCard) {
      // 进游戏选将阶段：按当前身份展示（识别到地主显示地主胜率，农民显示农民胜率，未识别则双显）
      if (role === 'landlord' && wr.landlordRate !== null) {
        rate = wr.landlordRate;
        label = `地主 ${wr.landlordRate}%`;
      } else if (role === 'farmer' && wr.farmerRate !== null) {
        rate = wr.farmerRate;
        label = `农民 ${wr.farmerRate}%`;
      } else if (wr.landlordRate !== null && wr.farmerRate !== null) {
        rate = Math.max(wr.landlordRate, wr.farmerRate);
        label = `主${wr.landlordRate}% 农${wr.farmerRate}%`;
      } else if (wr.landlordRate !== null) {
        rate = wr.landlordRate;
        label = `地主 ${wr.landlordRate}%`;
      } else if (wr.farmerRate !== null) {
        rate = wr.farmerRate;
        label = `农民 ${wr.farmerRate}%`;
      }
    } else {
      // 禁将界面小卡右下角：若选择了按地主/农民胜率排序，则只显示对应身份胜率；否则紧凑双显
      if (role === 'landlord' && wr.landlordRate !== null) {
        rate = wr.landlordRate;
        label = `主${wr.landlordRate}%`;
      } else if (role === 'farmer' && wr.farmerRate !== null) {
        rate = wr.farmerRate;
        label = `农${wr.farmerRate}%`;
      } else if (wr.landlordRate !== null && wr.farmerRate !== null) {
        rate = +((wr.landlordRate + wr.farmerRate) / 2).toFixed(1);
        label = `${Math.round(wr.landlordRate)}/${Math.round(wr.farmerRate)}%`;
      } else if (wr.landlordRate !== null) {
        rate = wr.landlordRate;
        label = `主${wr.landlordRate}%`;
      } else if (wr.farmerRate !== null) {
        rate = wr.farmerRate;
        label = `农${wr.farmerRate}%`;
      }
    }
    if (rate === null || !label) return null;

    let bgColor = '#37474f';
    if (rate >= 58) bgColor = '#b71c1c';
    else if (rate >= 53) bgColor = '#e65100';
    else if (rate >= 48) bgColor = '#1565c0';
    else bgColor = '#2e7d32';

    return { label, bgColor, borderColor: '#ffe082' };
  }

  function createOrUpdateWinrateNode(Laya, parent, badgeName, entry, x, y, cardW, cardH, role) {
    if (!Laya || !Laya.Sprite || !Laya.Text) return null;
    const info = state.showWinrate ? formatWinrateBadge(entry, cardW >= 160, role) : null;
    let badge = parent.getChildByName ? parent.getChildByName(badgeName) : null;
    if (!info) {
      if (badge) badge.visible = false;
      return null;
    }

    const { label, bgColor, borderColor } = info;
      if (!badge) {
        badge = new Laya.Sprite();
        badge.name = badgeName;
        badge.mouseEnabled = false;
        badge.mouseThrough = true;

        const text = new Laya.Text();
        text.name = 'label';
        text.font = 'Microsoft YaHei';
        text.bold = true;
        text.fontSize = 11;
        text.color = '#ffffff';
        text.stroke = 2;
        text.strokeColor = '#111111';
        text.valign = 'middle';
        text.align = 'center';
        text.x = 3;
        text.y = 1;
        badge.addChild(text);
        parent.addChild(badge);
      }

    const isLargeCard = cardW >= 160;
    const sig = `wr|${role || 'auto'}|${label}|${bgColor}|${Math.round(x)}|${Math.round(y)}|${Math.round(cardW)}|${Math.round(cardH)}`;
    if (badge.__jndSig === sig) {
      badge.visible = true;
      return badge;
    }
    badge.__jndSig = sig;
    badge.visible = true;

    const text = badge.getChildByName('label');
    if (text) {
      text.fontSize = isLargeCard ? 16 : 11;
      text.text = label;
      const tw = Math.max(isLargeCard ? 78 : 38, Math.ceil(text.textWidth || label.length * (isLargeCard ? 10 : 6.5)));
      const bw = tw + (isLargeCard ? 12 : 6);
      const bh = isLargeCard ? 26 : 16;
      text.x = isLargeCard ? 6 : 3;
      text.y = isLargeCard ? 2 : 1;
      text.width = tw;
      text.height = bh - (isLargeCard ? 4 : 2);
      badge.graphics.clear();
      badge.graphics.drawRect(0, 0, bw, bh, bgColor, borderColor, 1);
      badge.width = bw;
      badge.height = bh;

      if (isLargeCard) {
        // 进游戏选将大卡：真实分在顶部居中，胜率放在卡片底部居中（避免被右上角“换”按钮和左侧势力/武将名挡住）
        badge.x = x + Math.round((cardW - bw) / 2);
        badge.y = cardH >= bh + 6 ? (y + cardH - bh - 4) : (y + 176);
      } else {
        // 禁将界面小卡：放在卡片左下角（避开右下角官方评分数字）
        badge.x = x + 2;
        badge.y = cardH >= bh + 2 ? (y + cardH - bh - 2) : (y + 22);
      }
    }
    return badge;
  }

  function formatScoreColor(entry) {
    const score = Number(entry.matchScore) || 0;
    const differs = entry.displayScore !== null && entry.matchScore !== entry.displayScore;
    let bgColor = '#2e7d32';
    if (score >= 100) {
      // 千分制分级：>=8500 红(高分)，>=7000 橙，>=5500 蓝，<5500 绿
      if (score >= 8500) bgColor = '#c62828';
      else if (score >= 7000) bgColor = '#ef6c00';
      else if (score >= 5500) bgColor = '#1565c0';
      else bgColor = '#2e7d32';
    } else if (differs) {
      bgColor = score > entry.displayScore ? '#c62828' : '#1565c0';
    }
    return {
      label: score >= 100 ? String(score) : (differs ? `真${score}` : String(score)),
      bgColor,
      borderColor: differs ? '#ffd54f' : '#a5d6a7',
    };
  }

  function createOrUpdateBadgeNode(Laya, parent, badgeName, entry, x, y, cardW) {
    if (!Laya || !Laya.Sprite || !Laya.Text) return null;
    const { label, bgColor, borderColor } = formatScoreColor(entry);

    let badge = parent.getChildByName ? parent.getChildByName(badgeName) : null;
    if (!badge) {
      badge = new Laya.Sprite();
      badge.name = badgeName;
      badge.mouseEnabled = false;
      badge.mouseThrough = true;

      const text = new Laya.Text();
      text.name = 'label';
      text.font = 'Microsoft YaHei';
      text.bold = true;
      text.fontSize = 13;
      text.color = '#ffffff';
      text.stroke = 2;
      text.strokeColor = '#111111';
      text.valign = 'middle';
      text.align = 'center';
      text.x = 3;
      text.y = 1;
      badge.addChild(text);
      parent.addChild(badge);
    }

    const sig = `${label}|${bgColor}|${Math.round(x)}|${Math.round(y)}`;
    if (badge.__jndSig === sig) {
      badge.visible = true;
      return badge;
    }
    badge.__jndSig = sig;
    badge.visible = true;

    const text = badge.getChildByName('label');
    if (text) {
      const isLargeCard = cardW >= 160;
      text.fontSize = isLargeCard ? 16 : 13;
      text.text = label;
      const tw = Math.max(isLargeCard ? 46 : 32, Math.ceil(text.textWidth || label.length * (isLargeCard ? 10 : 8)));
      const bw = tw + (isLargeCard ? 10 : 6);
      const bh = isLargeCard ? 24 : 18;
      text.x = isLargeCard ? 5 : 3;
      text.width = tw;
      text.height = bh - 2;
      badge.graphics.clear();
      badge.graphics.drawRect(0, 0, bw, bh, bgColor, borderColor, 1.5);
      badge.width = bw;
      badge.height = bh;
      // 大卡(如选将卡 GeneralAvatarSprite 229x270)放顶部居中，避开左上角势力图标和右上角“换”按钮；小卡放右上角
      if (isLargeCard) {
        badge.x = x + Math.round((cardW - bw) / 2);
        badge.y = y + 4;
      } else {
        badge.x = cardW >= bw + 4 ? (x + cardW - bw - 2) : (x + 2);
        badge.y = y + 2;
      }
    }
    return badge;
  }


  function formatProbStyle(prob) {
    const maxP = Math.max(10, Number(state.probMax) || 12);
    const ratio = maxP > 0 ? (prob / maxP) : 0;
    // 按最高权重分 5 档鎏金渐淡配色
    if (ratio >= 0.92) return { bgColor: '#d48806', borderColor: '#fff1b8', textColor: '#ffffff' }; // 顶档 12：耀眼鎏金
    if (ratio >= 0.78) return { bgColor: '#b87414', borderColor: '#ffe58f', textColor: '#fffbe6' }; // 高档 10：亮金
    if (ratio >= 0.62) return { bgColor: '#8c6223', borderColor: '#e8c67d', textColor: '#f7ebd2' }; // 中高档 8：暖金
    if (ratio >= 0.48) return { bgColor: '#665233', borderColor: '#bfa87a', textColor: '#e0d3b8' }; // 中档 6~7：淡金
    return { bgColor: '#423c33', borderColor: '#8c8273', textColor: '#c7bfb0' };                     // 低档 <=4：暗淡沙金
  }

  function createOrUpdateProbNode(Laya, parent, badgeName, entry, x, y, cardW) {
    if (!Laya || !Laya.Sprite || !Laya.Text) return null;
    const isLargeCard = cardW >= 160;
    const pInfo = (!isLargeCard && state.showProb && entry) ? state.probById.get(entry.id) : null;
    let badge = parent.getChildByName ? parent.getChildByName(badgeName) : null;
    if (!pInfo || !Number.isFinite(Number(pInfo.prob))) {
      if (badge) badge.visible = false;
      return null;
    }
    const prob = Number(pInfo.prob);
    const label = String(pInfo.raw || prob);
    const { bgColor, borderColor, textColor } = formatProbStyle(prob);
    if (!badge) {
      badge = new Laya.Sprite();
      badge.name = badgeName;
      badge.mouseEnabled = false;
      badge.mouseThrough = true;
      const text = new Laya.Text();
      text.name = 'label';
      text.font = 'Microsoft YaHei';
      text.bold = true;
      text.fontSize = 12;
      text.color = textColor;
      text.stroke = 2;
      text.strokeColor = '#111111';
      text.valign = 'middle';
      text.align = 'center';
      text.x = 3;
      text.y = 1;
      badge.addChild(text);
      parent.addChild(badge);
    }
    const sig = `prob|${label}|${bgColor}|${Math.round(x)}|${Math.round(y)}|${Math.round(cardW)}`;
    if (badge.__jndSig === sig) {
      badge.visible = true;
      return badge;
    }
    badge.__jndSig = sig;
    badge.visible = true;
    const text = badge.getChildByName('label');
    if (text) {
      text.fontSize = 12;
      text.color = textColor;
      text.text = label;
      const tw = Math.max(18, Math.ceil(text.textWidth || label.length * 8));
      const bw = tw + 8;
      const bh = 16;
      text.x = 4;
      text.width = tw;
      text.height = bh - 2;
      badge.graphics.clear();
      badge.graphics.drawRect(0, 0, bw, bh, bgColor, borderColor, 1);
      badge.width = bw;
      badge.height = bh;
      // 放在禁将小卡右上角真实匹配分正下方 (y + 22)
      badge.x = cardW >= bw + 4 ? (x + cardW - bw - 2) : (x + 2);
      badge.y = y + 22;
    }
    return badge;
  }

  function getOrCreateStageOverlay(Laya, stage) {
    if (!Laya || !Laya.Sprite || !stage) return null;
    let overlay = stage.getChildByName ? stage.getChildByName(STAGE_OVERLAY_NAME) : null;
    if (overlay && overlay.destroyed) overlay = null;
    if (!overlay) {
      overlay = new Laya.Sprite();
      overlay.name = STAGE_OVERLAY_NAME;
      overlay.mouseEnabled = false;
      overlay.mouseThrough = true;
      stage.addChild(overlay);
    } else if (stage.numChildren > 0 && stage.getChildIndex && stage.setChildIndex) {
      // 保持在 stage 顶层末尾，但不修改 zOrder，避免触发 stage._children 全量重排
      try {
        const idx = stage.getChildIndex(overlay);
        if (idx >= 0 && idx < stage.numChildren - 1) {
          stage.setChildIndex(overlay, stage.numChildren - 1);
        }
      } catch (_) {}
    }
    overlay.visible = true;
    return overlay;
  }

  function hideStageOverlay(stage) {
    if (!stage || !stage.getChildByName) return;
    const overlay = stage.getChildByName(STAGE_OVERLAY_NAME);
    if (overlay && !overlay.destroyed) {
      overlay.visible = false;
      const children = getChildren(overlay);
      for (let i = 0; i < children.length; i++) {
        if (children[i]) children[i].visible = false;
      }
    }
  }

  function renderStageCardBadge(Laya, stage, overlay, activeNames, slotKey, card, entry) {
    if (!overlay || !card || !entry) return false;
    const differs = entry.displayScore !== null && entry.matchScore !== entry.displayScore;
    if (state.onlyDiff && !differs) return false;
    const rect = getCardStageRect(Laya, card, stage);
    if (!rect) return false;

    const bName = `jnd_sb_${slotKey}`;
    const wName = `jnd_sw_${slotKey}`;
    const pName = `jnd_sp_${slotKey}`;
    activeNames.add(bName);
    activeNames.add(wName);
    activeNames.add(pName);

    createOrUpdateBadgeNode(Laya, overlay, bName, entry, rect.x, rect.y, rect.w);
    createOrUpdateWinrateNode(Laya, overlay, wName, entry, rect.x, rect.y, rect.w, rect.h, state.detectedRole);
    createOrUpdateProbNode(Laya, overlay, pName, entry, rect.x, rect.y, rect.w);
    return true;
  }

  function upsertBadge(Laya, card, entry) {
    // 兼容旧调用入口：一律转发到独立舞台覆盖层，绝不向游戏武将卡节点 addChild
    const stage = Laya && Laya.stage;
    if (!stage) return;
    const overlay = getOrCreateStageOverlay(Laya, stage);
    if (!overlay) return;
    renderStageCardBadge(Laya, stage, overlay, new Set(), `legacy_${entry ? entry.id : 0}`, card, entry);
  }

  function getItemGeneralId(item) {
    if (item == null) return null;
    if (typeof item === 'number') {
      return (state.byId.has(item) || state.winrateById.has(item)) ? item : null;
    }
    if (typeof item === 'object') {
      const gid = extractGeneralIdFromObj(item, 0);
      if (gid) return gid;
      try {
        const rawId = Number(item.ID ?? item.id ?? item.Id ?? item.GeneralID ?? item.generalID ?? item.generalId);
        if (Number.isInteger(rawId) && (state.byId.has(rawId) || state.winrateById.has(rawId))) return rawId;
      } catch (_) {}
    }
    return null;
  }

  function getItemTrueScore(item) {
    const gid = getItemGeneralId(item);
    if (!gid) return -1;
    const entry = state.byId.get(gid);
    return entry ? Number(entry.matchScore) : -1;
  }

  function getItemWinrate(item, role) {
    const gid = getItemGeneralId(item);
    if (!gid) return -1;
    const wr = state.winrateById.get(gid);
    if (!wr) return -1;
    if (role === 'landlord') return wr.landlordRate !== null ? wr.landlordRate : -1;
    if (role === 'farmer') return wr.farmerRate !== null ? wr.farmerRate : -1;
    return -1;
  }

  function getItemProb(item) {
    const gid = getItemGeneralId(item);
    if (!gid) return -1;
    const p = state.probById.get(gid);
    return p && Number.isFinite(Number(p.prob)) ? Number(p.prob) : -1;
  }

  function getItemSortMetric(item, mode) {
    if (mode === 'landlord_desc' || mode === 'landlord_asc') return getItemWinrate(item, 'landlord');
    if (mode === 'farmer_desc' || mode === 'farmer_asc') return getItemWinrate(item, 'farmer');
    if (mode === 'prob_desc' || mode === 'prob_asc') return getItemProb(item);
    return getItemTrueScore(item);
  }

  function isGeneralDataArray(arr) {
    if (!Array.isArray(arr) || arr.length < 2) return false;
    let hits = 0;
    const sampleLen = Math.min(arr.length, 6);
    for (let i = 0; i < sampleLen; i++) {
      if (getItemTrueScore(arr[i]) >= 0) hits++;
    }
    return hits >= Math.ceil(sampleLen / 2);
  }

  function findPanelDataArray(flatPanel) {
    if (!flatPanel || typeof flatPanel !== 'object') return null;
    // 1. 优先对接 SgsFlatPanel 的 DataProvider（可能是 getter/setter 属性，也可能是方法）
    try {
      const dp = flatPanel.DataProvider;
      if (Array.isArray(dp) && isGeneralDataArray(dp)) {
        return { key: 'DataProvider', arr: dp, kind: 'prop' };
      }
      if (typeof dp === 'function') {
        const res = flatPanel.DataProvider();
        if (Array.isArray(res) && isGeneralDataArray(res)) {
          return { key: 'DataProvider', arr: res, kind: 'method' };
        }
      }
    } catch (_) {}

    const candidates = [
      '_dataProvider', 'dataProvider', 'dataList', '_dataList',
      'dataSource', '_dataSource', 'list', '_list', 'datas', '_datas',
      'array', '_array', 'items', '_items',
    ];
    for (const k of candidates) {
      let arr;
      try { arr = flatPanel[k]; } catch (_) { continue; }
      if (isGeneralDataArray(arr)) return { key: k, arr, kind: 'prop' };
    }
    // 兜底：遍历 panel 自身属性找包含武将数据的数组
    for (const k of Object.keys(flatPanel)) {
      let arr;
      try { arr = flatPanel[k]; } catch (_) { continue; }
      if (isGeneralDataArray(arr)) return { key: k, arr, kind: 'prop' };
    }
    return null;
  }

  function collectSelectedDataSet(flatPanel, prevArr) {
    const selSet = new Set();
    if (!flatPanel) return selSet;
    try {
      // 1. 从 selectedIndexs 映射到排序前的原数据对象（最可靠，兼容 SgsFlatPanel 内部存索引的实现）
      const idxs = flatPanel.selectedIndexs || (typeof flatPanel.SelectedIndexs === 'function' ? flatPanel.SelectedIndexs() : flatPanel.SelectedIndexs);
      if (Array.isArray(idxs) && Array.isArray(prevArr)) {
        for (let i = 0; i < idxs.length; i++) {
          const idx = Number(idxs[i]);
          if (Number.isInteger(idx) && idx >= 0 && idx < prevArr.length && prevArr[idx] != null) {
            selSet.add(prevArr[idx]);
          }
        }
      }
      // 2. 兼容 GetSelectedDatas() 返回数组的情况
      if (typeof flatPanel.GetSelectedDatas === 'function') {
        const curSel = flatPanel.GetSelectedDatas();
        if (Array.isArray(curSel)) {
          for (let i = 0; i < curSel.length; i++) {
            if (curSel[i] != null) selSet.add(curSel[i]);
          }
        }
      }
      // 3. 兜底：从当前已渲染的 itemUIDic 收集 selected === true 的项
      if (selSet.size === 0 && flatPanel.itemUIDic && typeof flatPanel.itemUIDic === 'object') {
        const items = Object.values(flatPanel.itemUIDic);
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          if (it && !it.destroyed && it.selected === true && it.rendererData != null) {
            selSet.add(it.rendererData);
          }
        }
      }
    } catch (_) {}
    return selSet;
  }

  function triggerFlatPanelRefresh(flatPanel, targetArr, sourceInfo, keepScroll = false, preSelectedSet = null) {
    if (!flatPanel) return;
    const bar = flatPanel._vScrollBar || flatPanel.vScrollBar;
    const savedScroll = (keepScroll && bar && typeof bar.value === 'number') ? bar.value : null;

    const selSet = preSelectedSet || collectSelectedDataSet(flatPanel, targetArr);
    const savedSelected = selSet.size > 0 ? Array.from(selSet) : null;

    // 1. 回写原数组引用 targetArr 到 DataProvider，触发真正的排序与重绘
    if (sourceInfo && sourceInfo.key === 'DataProvider' && Array.isArray(targetArr)) {
      try {
        if (sourceInfo.kind === 'method' && typeof flatPanel.DataProvider === 'function') {
          flatPanel.DataProvider(targetArr);
        } else {
          flatPanel.DataProvider = targetArr;
        }
      } catch (_) {}
    }

    // 2. 优先调用父窗口 AutoPrisonFightLordPoolWindow.updateBanGeneral() 按新顺序精准重标“禁”字遮罩
    const calledBanMethod = refreshFlatPanelWindowBanVisuals(flatPanel);

    // 3. 若窗口没有直接触发禁将刷新，再用排序前保存的选中对象集合恢复选中态
    if (!calledBanMethod && savedSelected !== null) {
      try {
        if (typeof flatPanel.SetSelectedDatas === 'function') {
          flatPanel.SetSelectedDatas(savedSelected);
        } else if (typeof flatPanel.SetSelected === 'function') {
          for (let i = 0; i < savedSelected.length; i++) {
            flatPanel.SetSelected(savedSelected[i], true);
          }
        }
      } catch (_) {}
    }

    // 4. 显式调用 SgsFlatPanel 的刷新方法
    const methods = [
      'updateRenderers', 'drawRenderers', 'onDrawRenderers',
      'updateView', 'refresh', 'refreshView', 'render', 'updateList',
    ];
    for (const m of methods) {
      if (typeof flatPanel[m] === 'function') {
        try {
          flatPanel[m]();
          break;
        } catch (_) {}
      }
    }

    // 5. 恢复或轻微触发滚动条刷新可视区
    if (bar && typeof bar.value === 'number') {
      try {
        const cur = savedScroll !== null ? savedScroll : bar.value;
        bar.value = cur === 0 ? 1 : cur - 1;
        bar.value = cur;
      } catch (_) {}
    }
  }

  function refreshFlatPanelWindowBanVisuals(flatPanel) {
    if (!flatPanel) return false;
    // 尝试触发弹窗控制器 AutoPrisonFightLordPoolWindow 自带的禁将视觉刷新方法（不改变 DataProvider 顺序）
    let cur = flatPanel.parent;
    let depth = 0;
    while (cur && depth < 8) {
      const winMethods = [
        'updateBanGeneral',
        'updateBanStatus', 'refreshBanStatus', 'updateForbidStatus', 'refreshForbidStatus',
        'updateForbiddenUI', 'refreshForbiddenUI', 'updateCardState', 'updateCards',
        'updateGeneralState', 'refreshGeneralState', 'updateItemState', 'updatePrisonState',
        'refreshPrison', 'updatePrison', 'updateBanUI', 'refreshBanUI',
      ];
      for (const m of winMethods) {
        if (typeof cur[m] === 'function') {
          try { cur[m](); return true; } catch (_) {}
        }
      }
      cur = cur.parent;
      depth++;
    }
    return false;
  }

  function extractItemBanState(item) {
    if (!item || typeof item !== 'object') return '';
    const keys = [
      'isForbid', 'IsForbid', 'forbid', 'Forbid', 'forbidFlag', 'ForbidFlag',
      'isForbidden', 'IsForbidden', 'forbidden', 'Forbidden',
      'isBan', 'IsBan', 'ban', 'Ban', 'banned', 'isBanned',
      'isDisable', 'IsDisable', 'disable', 'Disable', 'disabled',
      'isClose', 'IsClose', 'closed', 'isOpen', 'IsOpen', 'openFlag',
      'status', 'state', 'State', 'flag', 'Flag',
    ];
    let sig = '';
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (!(k in item)) continue;
      try {
        const v = item[k];
        if (typeof v === 'boolean' || typeof v === 'number') {
          sig += `${k}=${v ? 1 : 0};`;
        }
      } catch (_) {}
    }
    return sig;
  }

  function computeArrayBanSig(arr) {
    if (!Array.isArray(arr) || arr.length === 0) return '';
    let h = 2166136261;
    let detected = 0;
    for (let i = 0; i < arr.length; i++) {
      const s = extractItemBanState(arr[i]);
      if (!s) continue;
      detected++;
      for (let j = 0; j < s.length; j++) {
        h ^= s.charCodeAt(j);
        h = Math.imul(h, 16777619);
      }
      h ^= (i & 0xff);
      h = Math.imul(h, 16777619);
    }
    return detected > 0 ? `${detected}:${h >>> 0}` : '';
  }

  function bindFlatPanelClickRefresh(flatPanel) {
    if (!flatPanel || flatPanel.__jndClickBound) return;
    if (typeof flatPanel.on !== 'function') return;
    flatPanel.__jndClickBound = true;
    const schedule = () => {
      if (flatPanel.__jndClickTimer) clearTimeout(flatPanel.__jndClickTimer);
      flatPanel.__jndClickTimer = setTimeout(() => {
        flatPanel.__jndClickTimer = null;
        if (flatPanel.destroyed) return;
        const found = findPanelDataArray(flatPanel);
        if (!found) return;
        const nextBanSig = computeArrayBanSig(found.arr);
        if (nextBanSig && nextBanSig !== flatPanel.__jndLastBanSig) {
          flatPanel.__jndLastBanSig = nextBanSig;
          triggerFlatPanelRefresh(flatPanel, found.arr, found, true);
        } else if (state.sortMode !== 'none' || state.ownedFirst) {
          // 即使底层用外部 Set 存禁将状态（不写在 item 上），点击后也轻刷一次可视区渲染器
          const methods = ['updateRenderers', 'drawRenderers', 'onDrawRenderers', 'updateView', 'refresh', 'refreshView'];
          for (const m of methods) {
            if (typeof flatPanel[m] === 'function') {
              try { flatPanel[m](); break; } catch (_) {}
            }
          }
        }
        capturePoolSnapshotFromPanel(flatPanel, true);
      }, 120);
    };
    try {
      flatPanel.on('click', null, schedule);
      flatPanel.on('mouseup', null, schedule);
    } catch (_) {}
  }

  function computeArrayOrderSig(arr) {
    const n = arr.length;
    if (n === 0) return '0';
    const sampleIdx = [0, 1, 2, Math.floor(n / 2), n - 2, n - 1];
    const parts = [String(n)];
    for (const idx of sampleIdx) {
      if (idx >= 0 && idx < n) {
        const it = arr[idx];
        const gid = typeof it === 'number' ? it : (extractGeneralIdFromObj(it, 0) ?? idx);
        parts.push(String(gid));
      }
    }
    return parts.join(',');
  }

  function isGeneralItemOwned(item, haveByData = null) {
    if (!item || typeof item !== 'object') return true;
    // 0. 优先读取 GeneralCard 原型 getter：IsSelfGeneral / IsForeverSelf（与 NewFightLordPoolItemUI.haveFlag 一致，覆盖全列表未渲染项）
    try {
      if (typeof item.IsSelfGeneral === 'boolean') return item.IsSelfGeneral;
    } catch (_) {}
    // 1. 其次读取已渲染 itemUI 上真实的 haveFlag
    if (haveByData && haveByData.has(item)) {
      return haveByData.get(item);
    }
    // 2. 其他明确的拥有状态属性或原型 getter
    const ownKeys = [
      'IsForeverSelf', 'haveFlag', 'HaveFlag', 'isHave', 'IsHave', 'have', 'Have',
      'isOwned', 'IsOwned', 'owned', 'isOwn', 'hasGeneral',
      'isGet', 'IsGet', 'isUnlock', 'unlocked',
    ];
    for (const k of ownKeys) {
      try {
        if (typeof item[k] === 'boolean') return item[k];
      } catch (_) {}
    }
    // 3. 限免/体验等可用标记
    try {
      if (item.isLimitFree === true || item.limitFree === true || item.isFree === true) return true;
    } catch (_) {}
    // 4. 退回到小写 isSelfGeneral 字段
    try {
      if (typeof item.isSelfGeneral === 'boolean') return item.isSelfGeneral;
    } catch (_) {}
    // 5. 兜底：若搜索名含“体验”且未命中以上拥有标记，视为未拥有
    try {
      if (typeof item.searchkey === 'string' && /体验/.test(item.searchkey)) return false;
    } catch (_) {}
    return true;
  }

  function buildPanelHaveLookup(flatPanel) {
    const map = new Map();
    if (!flatPanel) return map;
    try {
      if (flatPanel.itemUIDic && typeof flatPanel.itemUIDic === 'object') {
        const items = Object.values(flatPanel.itemUIDic);
        for (let i = 0; i < items.length; i++) {
          const ui = items[i];
          if (!ui || ui.destroyed || !ui.rendererData) continue;
          if (typeof ui.haveFlag === 'boolean') {
            map.set(ui.rendererData, ui.haveFlag);
          } else if (ui.generalUI && typeof ui.generalUI.gray === 'boolean') {
            map.set(ui.rendererData, !ui.generalUI.gray);
          }
        }
      }
    } catch (_) {}
    return map;
  }

  function applyTrueScoreSort(flatPanel, force = false) {
    if (!flatPanel || state.byId.size === 0) return 0;
    const found = findPanelDataArray(flatPanel);
    if (!found) return 0;
    const { arr } = found;

    // 首次接触该数据数组（或切换了武将包标签导致数量变化）时备份原始顺序
    // 关键：刚打开禁将弹窗时，游戏先赋 DataProvider，再在 1~2 帧后调 SetSelectedDatas 标出已禁用/已开启状态；
    // 若在 GetSelectedDatas() 尚未填充前就抢跑重排，savedSelected 会是空数组，导致重排后“禁”字丢失。
    // 因此首次见到该面板时，若还没拿到选中态，最多等 550ms 让官方先把选中态填好再执行首次排序。
    if (!flatPanel.__jndFirstSeenAt) {
      flatPanel.__jndFirstSeenAt = Date.now();
    }
    if (!force && !flatPanel.__jndLastSortSig) {
      let hasSelectedYet = false;
      try {
        if (typeof flatPanel.GetSelectedDatas === 'function') {
          const curSel = flatPanel.GetSelectedDatas();
          if (Array.isArray(curSel) && curSel.length > 0) hasSelectedYet = true;
        }
        if (!hasSelectedYet && flatPanel.itemUIDic) {
          const items = Object.values(flatPanel.itemUIDic);
          for (let i = 0; i < items.length; i++) {
            if (items[i] && items[i].selected === true) { hasSelectedYet = true; break; }
          }
        }
      } catch (_) {}
      if (!hasSelectedYet && (Date.now() - flatPanel.__jndFirstSeenAt) < 600) {
        return 0;
      }
    }

    if (!flatPanel.__jndOrigOrder || flatPanel.__jndOrigLen !== arr.length) {
      flatPanel.__jndOrigOrder = arr.slice();
      flatPanel.__jndOrigLen = arr.length;
    }

    bindFlatPanelClickRefresh(flatPanel);

    const mode = state.sortMode;
    const ownedFirst = state.ownedFirst;
    const curSig = `${mode}|${ownedFirst ? 1 : 0}|${computeArrayOrderSig(arr)}`;
    const curBanSig = computeArrayBanSig(arr);

    if (!force && flatPanel.__jndLastSortSig === curSig) {
      // 顺序未变，但若检测到禁将/禁用状态字段变化，立即原地刷新可视区并保留滚动位置
      if (curBanSig && flatPanel.__jndLastBanSig && curBanSig !== flatPanel.__jndLastBanSig) {
        flatPanel.__jndLastBanSig = curBanSig;
        triggerFlatPanelRefresh(flatPanel, arr, found, true);
      } else if (curBanSig && !flatPanel.__jndLastBanSig) {
        flatPanel.__jndLastBanSig = curBanSig;
      }
      return arr.length;
    }

    if (mode === 'none' && !ownedFirst) {
      if (flatPanel.__jndOrigOrder && flatPanel.__jndOrigOrder.length === arr.length) {
        const restored = flatPanel.__jndOrigOrder.slice();
        arr.splice(0, arr.length, ...restored);
        triggerFlatPanelRefresh(flatPanel, arr, found, true);
      }
      flatPanel.__jndLastSortSig = `none|0|${computeArrayOrderSig(arr)}`;
      flatPanel.__jndLastBanSig = computeArrayBanSig(arr);
      return 0;
    }

    const origOrder = (flatPanel.__jndOrigOrder && flatPanel.__jndOrigOrder.length === arr.length)
      ? flatPanel.__jndOrigOrder
      : arr;
    const origIndex = new Map();
    for (let i = 0; i < origOrder.length; i++) origIndex.set(origOrder[i], i);

    const haveByData = ownedFirst ? buildPanelHaveLookup(flatPanel) : null;

    const sorted = arr.slice().sort((a, b) => {
      if (ownedFirst) {
        const oa = isGeneralItemOwned(a, haveByData) ? 1 : 0;
        const ob = isGeneralItemOwned(b, haveByData) ? 1 : 0;
        if (oa !== ob) return ob - oa;
      }
      if (mode !== 'none') {
        const sa = getItemSortMetric(a, mode);
        const sb = getItemSortMetric(b, mode);
        // 缺失数据统一排在有数据武将之后（无论升序还是降序）
        const aHas = sa >= 0;
        const bHas = sb >= 0;
        if (aHas !== bHas) return aHas ? -1 : 1;
        if (sa !== sb) {
          const isDesc = mode === 'desc' || mode === 'landlord_desc' || mode === 'farmer_desc' || mode === 'prob_desc';
          return isDesc ? (sb - sa) : (sa - sb);
        }
      }
      return (origIndex.get(a) ?? 0) - (origIndex.get(b) ?? 0);
    });

    // 在修改 arr 顺序前，先捕获当前选中对象集合（selectedIndexs 对应的是旧下标）
    const preSelectedSet = collectSelectedDataSet(flatPanel, arr);

    // 原地修改 arr 并传回原数组引用 arr，确保游戏控制器与 SgsFlatPanel 共享同一份引用
    arr.splice(0, arr.length, ...sorted);
    triggerFlatPanelRefresh(flatPanel, arr, found, false, preSelectedSet);
    flatPanel.__jndLastSortSig = `${mode}|${ownedFirst ? 1 : 0}|${computeArrayOrderSig(arr)}`;
    flatPanel.__jndLastBanSig = computeArrayBanSig(arr);
    return arr.length;
  }

  function attachFlatPanelBadges(Laya, flatPanel) {
    if (!flatPanel || !flatPanel.itemUIDic || typeof flatPanel.itemUIDic !== 'object') return 0;
    if (state.sortMode !== 'none' || state.ownedFirst) {
      state.lastSortedCount = applyTrueScoreSort(flatPanel, false);
    }
    capturePoolSnapshotFromPanel(flatPanel, false);
    const content = flatPanel._content || getChildren(flatPanel)[0];
    if (!content) return 0;

    // 复用挂在 _content 上的统一角标图层，随滚动条自然一起滚动（不改 zOrder，避免触发 _content 子列表重排）
    let overlay = content.getChildByName ? content.getChildByName(TAG_PREFIX) : null;
    if (overlay && overlay.destroyed) overlay = null;
    if (!overlay) {
      overlay = new Laya.Sprite();
      overlay.name = TAG_PREFIX;
      overlay.mouseEnabled = false;
      overlay.mouseThrough = true;
      content.addChild(overlay);
    } else if (content.numChildren > 0 && content.getChildIndex && content.setChildIndex) {
      try {
        const idx = content.getChildIndex(overlay);
        if (idx >= 0 && idx < content.numChildren - 1) {
          content.setChildIndex(overlay, content.numChildren - 1);
        }
      } catch (_) {}
    }

    const itemW = Number(flatPanel.itemWidth) || 104;
    const itemH = Number(flatPanel.itemHeight) || 104;
    const activeNames = new Set();
    let matched = 0;

    const entries = Object.entries(flatPanel.itemUIDic);
    for (let i = 0; i < entries.length; i++) {
      const [key, item] = entries[i];
      if (!item || typeof item !== 'object') continue;
      if (item.visible === false || item.destroyed) continue;

      const gid = extractGeneralIdFromObj(item, 0);
      let entry = gid ? state.byId.get(gid) : null;
      if (!entry) {
        // 兜底：尝试从 item 的 data / _data / generalVO / skin 路径提取
        const inspected = inspectCardSubtree(item, 2);
        entry = inspected.entry;
      }
      if (!entry) continue;

      const differs = entry.displayScore !== null && entry.matchScore !== entry.displayScore;
      if (state.onlyDiff && !differs) continue;

      const ix = Number(item.x ?? item._x ?? item.posX ?? item.left);
      const iy = Number(item.y ?? item._y ?? item.posY ?? item.top);
      let x = Number.isFinite(ix) ? ix : NaN;
      let y = Number.isFinite(iy) ? iy : NaN;
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        // 若虚拟化 item 没有直接坐标，按索引和列数推算
        const idx = Number(item.index ?? item._index ?? key);
        const cols = Math.max(1, Math.floor((Number(flatPanel.width) || 819) / Math.max(1, itemW)));
        if (Number.isInteger(idx) && idx >= 0) {
          x = (idx % cols) * itemW;
          y = Math.floor(idx / cols) * itemH;
        } else {
          continue;
        }
      }

      const bName = `jnd_b_${key}`;
      const pName = `jnd_p_${key}`;
      const wName = `jnd_w_${key}`;
      activeNames.add(bName);
      activeNames.add(pName);
      activeNames.add(wName);
      createOrUpdateBadgeNode(Laya, overlay, bName, entry, x, y, itemW);
      createOrUpdateProbNode(Laya, overlay, pName, entry, x, y, itemW);
      createOrUpdateWinrateNode(Laya, overlay, wName, entry, x, y, itemW, itemH, getSortPreferredRole());
      matched++;
    }

    // 隐藏或移除已经滚出视口的旧角标
    const overlayChildren = getChildren(overlay);
    for (let i = overlayChildren.length - 1; i >= 0; i--) {
      const c = overlayChildren[i];
      if (c && !activeNames.has(c.name)) {
        c.visible = false;
      }
    }
    return matched;
  }

  function clearAllBadges() {
    const Laya = getLaya();
    if (!Laya || !Laya.stage) return;
    hideStageOverlay(Laya.stage);
    const stack = [Laya.stage];
    let visited = 0;
    while (stack.length && visited < 6000) {
      const n = stack.pop();
      visited++;
      if (!n || n.destroyed) continue;
      if (isOwnOverlayNode(n)) {
        try { n.parent && n.parent.removeChild(n); n.destroy && n.destroy(true); } catch (_) {}
        continue;
      }
      const children = getChildren(n);
      for (let i = 0; i < children.length; i++) stack.push(children[i]);
    }
  }

  function scanAndAttach() {
    const Laya = getLaya();
    if (!Laya || !Laya.stage) return;
    if (!state.enabled || state.byId.size === 0) {
      if (state.matchedCards > 0) {
        clearAllBadges();
        state.matchedCards = 0;
        updateControlPanel();
      }
      return;
    }

    const stage = Laya.stage;

    // 性能优化：仅当确认「已在正式打牌（自己已选定武将，不是叫地主/选将阶段）」且牌桌座位仍存活时，才走轻量快速路径跳过全舞台遍历
    if (state.inBattle && state.matchedCards === 0 && isNodeAliveOnStage(state.battleSeatRef, stage)) {
      const selfHasGeneral = Boolean(extractSeatGeneralEntry(state.battleSeatRef, state.battleSeatRef.seat));
      if (selfHasGeneral) {
        if (state.battleMode === 'non_ddz') {
          return false;
        }
        if (state.battleMode === 'ddz' && state.battleRecordedSig && state.battleRoleLearned) {
          return false;
        }
        learnRoleInBattle(stage);
        return Boolean(state.inBattle && state.battleMode === 'ddz' && !state.battleRecordedSig);
      }
    }

    const { banRoots, matchRoots } = findTargetRoots(stage);
    let activeMatchRoots = matchRoots;

    if (matchRoots.length > 0) {
      // 先判断当前选将/牌桌是否为斗地主模式，2v2/身份/国战等非斗地主模式一律跳过贴标、学习与统计
      const prevSeatRef = state.battleSeatRef;
      const selfSeatNow = isNodeAliveOnStage(prevSeatRef, stage)
        ? prevSeatRef
        : findSelfSeatNode(stage);
      if (selfSeatNow && selfSeatNow !== prevSeatRef) {
        state.battleMode = 'unknown';
        state.battleModeReason = '';
      }
      if (state.battleMode === 'unknown') {
        const modeCheck = detectIsDoudizhuMatch(stage, selfSeatNow, matchRoots);
        if (modeCheck.mode !== 'unknown') {
          state.battleMode = modeCheck.mode;
          state.battleModeReason = modeCheck.reason;
          updateControlPanel();
        }
      }

      if (state.battleMode !== 'ddz') {
        activeMatchRoots = [];
      } else {
        const det = detectMatchRole(stage, matchRoots);
        if (det.role !== 'auto') {
          if (state.detectedRole !== det.role || state.roleSource !== det.source) {
            state.detectedRole = det.role;
            state.roleSource = det.source;
            updateControlPanel();
          }
        }
        // 选将阶段如果地主已亮将（例如当农民看到对面地主准备秒退），提前尝试记录对手
        if (selfSeatNow) {
          // 如果座位节点换了新实例，或者自己还没选定武将（说明是全新一局选将弹窗），立即清除上一局的记录锁
          const selfHasGeneral = Boolean(extractSeatGeneralEntry(selfSeatNow, selfSeatNow.seat));
          if (selfSeatNow !== prevSeatRef || !selfHasGeneral) {
            state.battleRoleLearned = false;
            state.battleRecordedSig = '';
          }
          state.battleSeatRef = selfSeatNow;
          if (!state.battleRecordedSig) {
            recordBattleOpponents(stage, selfSeatNow);
          }
        } else {
          state.battleRoleLearned = false;
          state.battleRecordedSig = '';
        }
      }
    } else if (banRoots.length > 0) {
      // 回到禁将弹窗：重置上一局的临时身份
      if (state.detectedRole !== 'auto' || state.inBattle || state.battleRecordedSig || state.battleMode !== 'unknown') {
        state.detectedRole = 'auto';
        state.roleSource = '';
        state.inBattle = false;
        state.battleMode = 'unknown';
        state.battleModeReason = '';
        state.battleRoleLearned = false;
        state.battleRecordedSig = '';
        updateControlPanel();
      }
    } else {
      // 不在禁将也不在选将：如果在对局牌桌里，自动学习本局真实身份（地主/农民）
      learnRoleInBattle(stage);
    }

    const allRoots = banRoots.concat(activeMatchRoots);

    // 仅在「禁将界面」或「选将/叫地主阶段」显示角标；正式进入对局打牌后自动清除并隐藏
    if (allRoots.length === 0) {
      if (state.matchedCards > 0 || (stage.getChildByName && stage.getChildByName(STAGE_OVERLAY_NAME))) {
        clearAllBadges();
        state.matchedCards = 0;
        updateControlPanel();
      }
      // 仅在斗地主开局尚未记录对手时短暂保持高频轮询（280ms），非斗地主或已记录后立即降为低频（1500ms）
      return Boolean(state.inBattle && state.battleMode === 'ddz' && !state.battleRecordedSig);
    }

    const attachedNodes = new Set();
    const stageOverlayActive = new Set();
    let stageOverlay = null;
    let stageSlotIndex = 0;
    let matched = 0;

    function attachViaStageOverlay(card, entry) {
      if (!card || !entry || hasSeatAncestor(card)) return false;
      if (!stageOverlay) stageOverlay = getOrCreateStageOverlay(Laya, stage);
      if (!stageOverlay) return false;
      const ok = renderStageCardBadge(Laya, stage, stageOverlay, stageOverlayActive, `${stageSlotIndex++}`, card, entry);
      if (ok) {
        attachedNodes.add(card);
        matched++;
      }
      return ok;
    }

    function scanRootList(roots, strict, skipSeats) {
      for (const root of roots) {
        const stack = [root];
        let visited = 0;
        while (stack.length && visited < 4500) {
          const n = stack.pop();
          visited++;
          if (!n || !n.visible || n.destroyed) continue;
          if (isOwnOverlayNode(n)) continue;
          if (skipSeats && isSeatSubtreeNode(n)) continue;

          // 优先处理三国杀自研合批滚动列表 SgsFlatPanel（itemUIDic + _content）
          if (n.itemUIDic && typeof n.itemUIDic === 'object' && Number(n.itemWidth) >= 60 && Number(n.itemHeight) >= 60) {
            const hit = attachFlatPanelBadges(Laya, n);
            if (hit > 0) {
              matched += hit;
              continue;
            }
          }

          // 其次直接处理 Laya.List 的 cells（全部绘制到独立 stageOverlay，不侵入 cell 子节点）
          const cells = Array.isArray(n.cells) ? n.cells : (Array.isArray(n._cells) ? n._cells : null);
          if (cells && cells.length > 0) {
            let listHit = 0;
            for (const cell of cells) {
              if (!cell || !cell.visible || cell.destroyed || attachedNodes.has(cell)) continue;
              if (skipSeats && hasSeatAncestor(cell)) continue;
              const { entry, scoreTextNode } = inspectCardSubtree(cell, 4);
              if (entry && (!strict || scoreTextNode)) {
                if (attachViaStageOverlay(cell, entry)) listHit++;
              }
            }
            if (listHit > 0) continue;
          }

          if (!attachedNodes.has(n) && isLikelyGeneralCard(n)) {
            if (skipSeats && hasSeatAncestor(n)) continue;
            const { entry, scoreTextNode } = inspectCardSubtree(n, 4);
            const hasDirectId = Boolean(extractGeneralIdFromObj(n, 0));
            const allowed = entry && (!strict || scoreTextNode || hasDirectId);
            if (allowed) {
              if (attachViaStageOverlay(n, entry)) continue;
            }
          }

          const children = getChildren(n);
          for (let i = 0; i < children.length; i++) {
            stack.push(children[i]);
          }
        }
      }
    }

    const skipSeats = banRoots.length === 0;
    scanRootList(allRoots, false, skipSeats);
    // 若局部命中容器里没扫到武将卡（例如只定位到了选将倒计时条），兜底全舞台扫描（同时跳过座位节点）
    if (matched === 0 && activeMatchRoots.length > 0) {
      scanRootList([stage], false, true);
    }

    // 隐藏独立舞台覆盖层上不再活跃的角标；若本帧没有任何覆盖层卡片则隐藏整个覆盖层
    if (stageOverlay) {
      const ovChildren = getChildren(stageOverlay);
      for (let i = ovChildren.length - 1; i >= 0; i--) {
        const c = ovChildren[i];
        if (c && !stageOverlayActive.has(c.name)) {
          c.visible = false;
        }
      }
      stageOverlay.visible = stageOverlayActive.size > 0;
    } else {
      hideStageOverlay(stage);
    }

    if (state.matchedCards !== matched) {
      state.matchedCards = matched;
      updateControlPanel();
    }
    return matched > 0 || banRoots.length > 0 || activeMatchRoots.length > 0;
  }

  // ---------- 3. 一键诊断（若游戏改版导致未命中，可一键复制当前弹窗节点样本） ----------

  function dumpNodeBrief(node, depth = 0, maxDepth = 4) {
    if (!node || typeof node !== 'object') return null;
    const cls = (node.constructor && node.constructor.name) || '';
    const children = getChildren(node);
    const out = {
      cls,
      name: node.name || '',
      vis: node.visible,
      size: [Math.round(node.width || 0), Math.round(node.height || 0)],
      childCount: children.length,
    };
    if (typeof node.text === 'string' && node.text.trim()) out.text = node.text.trim().slice(0, 24);
    if (typeof node.skin === 'string' && node.skin) out.skin = node.skin.slice(-40);
    // 采集可能存放武将/列表引用的关键属性名
    const interestingKeys = [];
    try {
      for (const k of Object.keys(node)) {
        if (/list|item|cell|card|pool|general|hero|data|info|vo|id|score|ban|scroll|panel|content|grid|box/i.test(k)) {
          const v = node[k];
          if (typeof v === 'function') continue;
          if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') {
            interestingKeys.push(`${k}=${String(v).slice(0, 30)}`);
          } else if (Array.isArray(v)) {
            interestingKeys.push(`${k}=[len:${v.length}]`);
          } else if (v && typeof v === 'object') {
            interestingKeys.push(`${k}={${(v.constructor && v.constructor.name) || 'obj'}}`);
          }
        }
      }
    } catch (_) {}
    if (interestingKeys.length) out.props = interestingKeys.slice(0, 14);
    if (depth < maxDepth && children.length > 0) {
      // 同级子节点很多（如武将网格）时只采样前 2 个，避免 JSON 过大
      const limit = children.length > 10 ? 2 : Math.min(children.length, 10);
      out.children = [];
      for (let i = 0; i < limit; i++) {
        out.children.push(dumpNodeBrief(children[i], depth + 1, maxDepth));
      }
    }
    return out;
  }

  function probeCurrentStage() {
    const Laya = getLaya();
    if (!Laya || !Laya.stage) return { ok: false, reason: '未检测到 window.Laya.stage' };
    const stage = Laya.stage;
    const { banRoots, matchRoots } = findTargetRoots(stage);
    const root = banRoots[0] || (state.matchedCards > 0 ? matchRoots[0] : stage) || stage;
    const flatPanels = [];
    const matchSamples = [];

    const stack = [root];
    let visited = 0;
    while (stack.length && visited < 4000) {
      const n = stack.pop();
      visited++;
      if (!n || !n.visible || n.destroyed) continue;
      if (n.itemUIDic && typeof n.itemUIDic === 'object') {
        const dicEntries = Object.entries(n.itemUIDic);
        const sampleItems = dicEntries.slice(0, 6).map(([k, item]) => {
          if (!item || typeof item !== 'object') return { key: k, val: item };
          const props = {};
          for (const pk of Object.keys(item).slice(0, 28)) {
            const v = item[pk];
            if (typeof v === 'function') continue;
            if (v == null || typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') {
              props[pk] = v;
            } else if (typeof v === 'object') {
              const subKeys = Object.keys(v).slice(0, 14);
              const subSample = {};
              for (const sk of subKeys) {
                const sv = v[sk];
                if (sv == null || typeof sv === 'number' || typeof sv === 'string' || typeof sv === 'boolean') {
                  subSample[sk] = sv;
                }
              }
              props[pk] = Object.keys(subSample).length ? subSample : `[${(v.constructor && v.constructor.name) || 'obj'}]`;
            }
          }
          // 补充探测 rendererData 原型上的 getter（如 haveFlag / isHave / IsHave / isOwned 等）
          if (item.rendererData && typeof item.rendererData === 'object') {
            const rdProto = {};
            try {
              const proto = Object.getPrototypeOf(item.rendererData);
              if (proto) {
                for (const gk of Object.getOwnPropertyNames(proto)) {
                  if (!/have|own|free|self|ban|forbid|gray|lock|get|id/i.test(gk)) continue;
                  const desc = Object.getOwnPropertyDescriptor(proto, gk);
                  if (desc && typeof desc.get === 'function') {
                    try { rdProto[gk] = item.rendererData[gk]; } catch (_) {}
                  }
                }
              }
            } catch (_) {}
            if (Object.keys(rdProto).length) props.__rdProto = rdProto;
          }
          return { key: k, cls: (item.constructor && item.constructor.name) || '', props };
        });
        let selCount = -1;
        try {
          if (typeof n.GetSelectedDatas === 'function') {
            const s = n.GetSelectedDatas();
            selCount = Array.isArray(s) ? s.length : -2;
          }
        } catch (_) {}
        const parentChain = [];
        let p = n.parent;
        let pd = 0;
        while (p && pd < 4) {
          const pCls = (p.constructor && p.constructor.name) || '';
          const pMethods = Object.getOwnPropertyNames(Object.getPrototypeOf(p) || {})
            .filter(m => /ban|forbid|prison|select|pool|update|refresh|init|data|scheme|tab/i.test(m))
            .slice(0, 20);
          parentChain.push({ cls: pCls, methods: pMethods });
          p = p.parent;
          pd++;
        }
        flatPanels.push({
          cls: (n.constructor && n.constructor.name) || '',
          size: [Math.round(n.width || 0), Math.round(n.height || 0)],
          itemSize: [n.itemWidth, n.itemHeight],
          dicCount: dicEntries.length,
          selectedDatasCount: selCount,
          parentChain,
          panelKeys: Object.keys(n).filter(k => /data|list|item|scroll|col|row|gap|space|pad|general|select/i.test(k)).slice(0, 24),
          panelMethods: Object.getOwnPropertyNames(Object.getPrototypeOf(n) || {}).filter(m => /set|update|refresh|render|scroll|data|sort|select/i.test(m)).slice(0, 24),
          sampleItems,
        });
      }
      // 在选将/对局界面下，收集武将卡/座位/选将弹窗的样本节点（跳过倒计时条）
      if (matchSamples.length < 12) {
        const cls = (n.constructor && n.constructor.name) || '';
        const nm = n.name || '';
        const gid = extractGeneralIdFromObj(n, 0);
        const isInteresting = gid || (/General|Hero|Seat|Select|Choose|Card|Head|Figure/i.test(cls + ' ' + nm) && !/CountDown/i.test(cls));
        if (isInteresting) {
          const sample = {
            cls,
            name: nm,
            gid,
            size: getNodeSize(n),
            childCount: getChildren(n).length,
            keys: Object.keys(n).filter(k => /general|hero|id|data|info|seat|name|skin|card|vo/i.test(k)).slice(0, 12),
          };
          // 对选将卡 GeneralAvatarSprite 额外导出 generalCard / skinBaseVO / parent 的细节，便于一步定位
          if (cls === 'GeneralAvatarSprite') {
            sample.skinItemID = n.skinItemID;
            sample.parentCls = n.parent && n.parent.constructor ? n.parent.constructor.name : '';
            sample.parentKeys = n.parent ? Object.keys(n.parent).filter(k => /general|hero|id|data|info|card|vo|name/i.test(k)).slice(0, 12) : [];
            const dumpObj = (o) => {
              if (!o || typeof o !== 'object') return o;
              const res = {};
              for (const k of Object.keys(o).slice(0, 20)) {
                const v = o[k];
                if (v == null || typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') res[k] = v;
              }
              return res;
            };
            sample.generalCard = dumpObj(n.generalCard);
            sample.skinBaseVO = dumpObj(n.skinBaseVO);
          }
          matchSamples.push(sample);
        }
      }
      const children = getChildren(n);
      for (let i = 0; i < children.length; i++) stack.push(children[i]);
    }

    const selfSeat = findSelfSeatNode(stage);
    const selfSeatProbe = selfSeat ? extractSeatFeatures(selfSeat) : null;
    const battleSeats = findBattleSeatNodes(stage, selfSeat).map(s => {
      const entry = extractSeatGeneralEntry(s.node, s.seat);
      const seatObj = s.seat || (s.node && s.node.seat) || null;
      return {
        cls: s.node && s.node.constructor ? s.node.constructor.name : '',
        name: s.node && s.node.name ? s.node.name : '',
        isSelf: s.isSelf,
        figure: seatObj ? seatObj.figure : null,
        fixedViewId: seatObj ? seatObj.fixedViewId : null,
        index: seatObj ? seatObj.index : null,
        seatKeys: seatObj ? Object.keys(seatObj).slice(0, 20) : [],
        matchedGeneral: entry ? `${entry.canonicalName || entry.name}(${entry.id},${entry.matchScore})` : null,
      };
    });

    return {
      ok: true,
      scoresLoaded: state.byId.size,
      probLoaded: state.probById.size,
      probError: state.probError,
      hasCtrDecoder: !!findCtrDecoder(),
      banDialogFound: banRoots.length,
      matchRootsFound: matchRoots.length,
      matchedCards: state.matchedCards,
      detectedRole: state.detectedRole,
      roleSource: state.roleSource,
      inBattle: state.inBattle,
      battleRoleLearned: state.battleRoleLearned,
      battleRecordedSig: state.battleRecordedSig,
      battleSeats,
      learnedHistory: state.learnedRoles && state.learnedRoles.history,
      selfSeatProbe,
      flatPanels,
      matchSamples,
    };
  }

  // ---------- 4. 右上角轻量控制胶囊与差异速查面板 ----------

  let ui = null;

  function ensureUI() {
    if (ui || !document.body) return;
    const wrap = document.createElement('div');
    wrap.id = 'jnd-ddz-score-root';
    wrap.style.cssText = [
      'position:fixed',
      'right:12px',
      'bottom:56px',
      'z-index:2147483000',
      'font-family:"Microsoft YaHei",system-ui,-apple-system,sans-serif',
      'font-size:12px',
      'color:#f5f5f5',
      'user-select:none',
      '-webkit-user-select:none',
      '-webkit-tap-highlight-color:transparent',
      'display:flex',
      'flex-direction:column',
      'align-items:flex-end',
    ].join(';');

    const pill = document.createElement('div');
    pill.style.cssText = [
      'display:flex', 'align-items:center', 'gap:6px',
      'padding:5px 10px',
      'background:rgba(20,24,32,0.88)',
      'border:1px solid rgba(255,213,79,0.62)',
      'border-radius:20px', 'cursor:pointer',
      'box-shadow:0 2px 10px rgba(0,0,0,0.48)',
      'touch-action:none',
    ].join(';');
    pill.title = '点击展开/收起设置，按住可自由拖动位置';

    const dot = document.createElement('span');
    dot.style.cssText = 'width:8px;height:8px;border-radius:50%;background:#4caf50;display:inline-block;flex-shrink:0;';
    const pillText = document.createElement('span');
    pillText.textContent = '斗地主真实分';
    pill.appendChild(dot);
    pill.appendChild(pillText);

    const panel = document.createElement('div');
    panel.style.cssText = [
      'display:none', 'margin-bottom:6px', 'width:316px', 'padding:10px',
      'box-sizing:border-box',
      'max-height:calc(100vh - 90px)', 'overflow-y:auto',
      'background:rgba(18,22,30,0.95)', 'border:1px solid rgba(255,255,255,0.16)',
      'border-radius:10px', 'box-shadow:0 6px 20px rgba(0,0,0,0.6)',
    ].join(';');

    panel.innerHTML = `
      <div data-role="dragHandle" title="按住此处可拖动面板位置" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;cursor:move;">
        <div style="display:flex;align-items:baseline;gap:6px;">
          <b style="color:#ffd54f;">斗地主真实匹配分 + 统计</b>
          <span style="font-size:10px;color:rgba(176,190,197,0.52);font-weight:normal;">by 沉沦</span>
        </div>
        <span data-role="close" style="cursor:pointer;opacity:.82;padding:0 4px;">✕</span>
      </div>
      <div data-role="tabs" style="display:flex;gap:4px;margin-bottom:8px;">
        <button data-tab="settings" style="flex:1;padding:4px 0;border-radius:6px;border:1px solid #ffd54f;background:#37474f;color:#ffd54f;font-size:12px;cursor:pointer;">设置</button>
        <button data-tab="pool" style="flex:1;padding:4px 0;border-radius:6px;border:1px solid #546e7a;background:#1e272e;color:#cfd8dc;font-size:12px;cursor:pointer;">池子统计</button>
        <button data-tab="opponents" style="flex:1;padding:4px 0;border-radius:6px;border:1px solid #546e7a;background:#1e272e;color:#cfd8dc;font-size:12px;cursor:pointer;">对手统计</button>
      </div>
      <div data-page="settings">
        <div data-role="status" style="font-size:11px;color:#cfd8dc;line-height:1.5;margin-bottom:8px;">正在读取观星缓存…</div>
        <label style="display:flex;align-items:center;gap:8px;margin:5px 0;cursor:pointer;">
          <input type="checkbox" data-role="enabled"> 启用武将卡片角标
        </label>
        <label style="display:flex;align-items:center;gap:8px;margin:5px 0;cursor:pointer;">
          <input type="checkbox" data-role="showWinrate"> 显示全服胜率（禁将左下 / 选将底中）
        </label>
        <label style="display:flex;align-items:center;gap:8px;margin:5px 0;cursor:pointer;">
          <input type="checkbox" data-role="showProb"> 禁将显示斗地主权重（匹配分下方）
        </label>
        <label style="display:flex;align-items:center;gap:8px;margin:5px 0;cursor:pointer;">
          <input type="checkbox" data-role="onlyDiff"> 仅显示「真分 ≠ 标明分」的武将
        </label>
        <label style="display:flex;align-items:center;gap:8px;margin:5px 0;cursor:pointer;">
          <input type="checkbox" data-role="ownedFirst"> 未拥有武将沉底（已拥有排前面）
        </label>
        <div style="display:flex;align-items:center;gap:6px;margin:6px 0;">
          <span style="color:#cfd8dc;white-space:nowrap;">胜率榜单：</span>
          <select data-role="winrateTier" style="flex:1;padding:3px 6px;border-radius:5px;border:1px solid #546e7a;background:#263238;color:#fff;font-size:12px;">
            <option value="normal">普通班（国护+）</option>
            <option value="elite">尖子班（前500名）</option>
            <option value="normal120">普通班（等级120+）</option>
          </select>
        </div>
        <div style="display:flex;align-items:center;gap:6px;margin:6px 0;">
          <span style="color:#cfd8dc;white-space:nowrap;">列表排序：</span>
          <select data-role="sortMode" style="flex:1;padding:3px 6px;border-radius:5px;border:1px solid #546e7a;background:#263238;color:#fff;font-size:12px;">
            <option value="none">游戏默认顺序</option>
            <option value="desc">真实分从高到低 ↓</option>
            <option value="asc">真实分从低到高 ↑</option>
            <option value="prob_desc">斗地主权重从高到低 ↓</option>
            <option value="prob_asc">斗地主权重从低到高 ↑</option>
            <option value="landlord_desc">地主胜率从高到低 ↓</option>
            <option value="landlord_asc">地主胜率从低到高 ↑</option>
            <option value="farmer_desc">农民胜率从高到低 ↓</option>
            <option value="farmer_asc">农民胜率从低到高 ↑</option>
          </select>
        </div>
        <div style="font-size:11px;color:#90a4ae;margin:6px 0;">
          真分：<span style="color:#ef5350;">红≥8500</span> / <span style="color:#ffb74d;">橙≥7000</span> / <span style="color:#64b5f6;">蓝≥5500</span> / <span style="color:#81c784;">绿</span><br>
          排序选地主/农民胜率时仅显该身份；进局后自动学习身份
        </div>
        <div style="display:flex;gap:6px;margin-top:8px;">
          <button data-role="reload" style="flex:1;padding:4px 6px;border-radius:6px;border:1px solid #546e7a;background:#263238;color:#fff;cursor:pointer;">刷新数据</button>
          <button data-role="probe" style="flex:1;padding:4px 6px;border-radius:6px;border:1px solid #546e7a;background:#263238;color:#fff;cursor:pointer;">复制节点诊断</button>
        </div>
      </div>
      <div data-page="pool" style="display:none;">
        <div data-role="poolSummary" style="font-size:11px;color:#cfd8dc;line-height:1.5;margin-bottom:6px;"></div>
        <div data-role="poolTable" style="max-height:240px;overflow-y:auto;border:1px solid rgba(255,255,255,0.12);border-radius:6px;background:rgba(0,0,0,0.22);"></div>
        <div style="display:flex;gap:6px;margin-top:8px;">
          <button data-role="syncPool" style="flex:1;padding:4px 6px;border-radius:6px;border:1px solid #546e7a;background:#263238;color:#fff;cursor:pointer;">读取当前禁将池</button>
        </div>
      </div>
      <div data-page="opponents" style="display:none;">
        <div data-role="oppPlan" style="font-size:11px;color:#b0bec5;line-height:1.5;margin-bottom:6px;"></div>
        <div data-role="oppVerdict" style="margin-bottom:8px;"></div>
        <div data-role="oppCards" style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px;"></div>
        <div data-role="oppRecent" style="max-height:170px;overflow-y:auto;border:1px solid rgba(255,255,255,0.12);border-radius:6px;background:rgba(0,0,0,0.22);padding:4px 6px;font-size:11px;"></div>
        <div style="display:flex;gap:6px;margin-top:8px;">
          <button data-role="resetOpp" style="flex:1;padding:4px 6px;border-radius:6px;border:1px solid #546e7a;background:#263238;color:#fff;cursor:pointer;">手动清空本方案统计</button>
        </div>
      </div>
      <div data-role="toast" style="font-size:11px;color:#ffd54f;margin-top:6px;min-height:14px;"></div>
    `;

    wrap.appendChild(panel);
    wrap.appendChild(pill);
    document.body.appendChild(wrap);

    function clampWrapPos(rightVal, bottomVal) {
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 720;
      const w = Math.max(pill.offsetWidth || 110, state.panelOpen ? (panel.offsetWidth || 316) : 0);
      const h = Math.max(pill.offsetHeight || 32, wrap.offsetHeight || 32);
      const maxR = Math.max(8, vw - w - 8);
      const maxB = Math.max(8, vh - h - 8);
      return {
        right: Math.round(Math.min(maxR, Math.max(8, rightVal))),
        bottom: Math.round(Math.min(maxB, Math.max(8, bottomVal))),
      };
    }

    function applyWrapPos(rightVal, bottomVal) {
      const pos = clampWrapPos(rightVal, bottomVal);
      wrap.style.right = `${pos.right}px`;
      wrap.style.bottom = `${pos.bottom}px`;
      return pos;
    }

    function setPanelOpen(open) {
      state.panelOpen = Boolean(open);
      panel.style.display = state.panelOpen ? 'block' : 'none';
      if (state.panelOpen) {
        const curR = parseFloat(wrap.style.right);
        const curB = parseFloat(wrap.style.bottom);
        if (Number.isFinite(curR) && Number.isFinite(curB)) {
          applyWrapPos(curR, curB);
        }
      }
    }

    const savedPos = safeGetJson(STORAGE_KEY_PANEL_POS, null);
    if (savedPos && Number.isFinite(savedPos.right) && Number.isFinite(savedPos.bottom)) {
      applyWrapPos(savedPos.right, savedPos.bottom);
    }

    let dragState = null;
    let suppressClickUntil = 0;

    function bindDragHandle(handleEl, isPill) {
      if (!handleEl) return;
      handleEl.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        if (!isPill && e.target && e.target.closest && e.target.closest('[data-role="close"]')) return;
        const rect = wrap.getBoundingClientRect();
        dragState = {
          el: handleEl,
          id: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          origRight: Math.max(8, window.innerWidth - rect.right),
          origBottom: Math.max(8, window.innerHeight - rect.bottom),
          moved: false,
          isPill,
        };
        try { handleEl.setPointerCapture(e.pointerId); } catch (_) {}
      });
      handleEl.addEventListener('pointermove', (e) => {
        if (!dragState || e.pointerId !== dragState.id) return;
        const dx = e.clientX - dragState.startX;
        const dy = e.clientY - dragState.startY;
        if (!dragState.moved && Math.hypot(dx, dy) > 5) {
          dragState.moved = true;
        }
        if (dragState.moved) {
          applyWrapPos(dragState.origRight - dx, dragState.origBottom - dy);
        }
      });
      const endDrag = (e) => {
        if (!dragState || (e.pointerId !== undefined && e.pointerId !== dragState.id)) return;
        const wasMoved = dragState.moved;
        const fromPill = dragState.isPill;
        dragState = null;
        if (wasMoved) {
          if (fromPill) suppressClickUntil = Date.now() + 260;
          const r = parseFloat(wrap.style.right) || 12;
          const b = parseFloat(wrap.style.bottom) || 56;
          safeSetJson(STORAGE_KEY_PANEL_POS, { right: Math.round(r), bottom: Math.round(b) });
        }
      };
      handleEl.addEventListener('pointerup', endDrag);
      handleEl.addEventListener('pointercancel', endDrag);
    }

    bindDragHandle(pill, true);
    bindDragHandle(panel.querySelector('[data-role="dragHandle"]'), false);
    pill._shouldSuppressClick = () => Date.now() < suppressClickUntil;

    const enabledEl = panel.querySelector('[data-role="enabled"]');
    const showWinrateEl = panel.querySelector('[data-role="showWinrate"]');
    const showProbEl = panel.querySelector('[data-role="showProb"]');
    const onlyDiffEl = panel.querySelector('[data-role="onlyDiff"]');
    const ownedFirstEl = panel.querySelector('[data-role="ownedFirst"]');
    const winrateTierEl = panel.querySelector('[data-role="winrateTier"]');
    const sortModeEl = panel.querySelector('[data-role="sortMode"]');
    const statusEl = panel.querySelector('[data-role="status"]');
    const toastEl = panel.querySelector('[data-role="toast"]');

    enabledEl.checked = state.enabled;
    showWinrateEl.checked = state.showWinrate;
    showProbEl.checked = state.showProb;
    onlyDiffEl.checked = state.onlyDiff;
    ownedFirstEl.checked = state.ownedFirst;
    winrateTierEl.value = state.winrateTier;
    sortModeEl.value = state.sortMode;

    function triggerSortNow(toastMsg) {
      const Laya = getLaya();
      if (Laya && Laya.stage) {
        const dialogs = findBanDialogRoots(Laya.stage);
        let sortedTotal = 0;
        for (const root of dialogs) {
          const st = [root];
          let v = 0;
          while (st.length && v < 1500) {
            const n = st.pop();
            v++;
            if (!n || n.destroyed) continue;
            if (n.itemUIDic && Number(n.itemWidth) >= 60 && Number(n.itemHeight) >= 60) {
              sortedTotal += applyTrueScoreSort(n, true);
            }
            const ch = getChildren(n);
            for (let i = 0; i < ch.length; i++) st.push(ch[i]);
          }
        }
        state.lastSortedCount = sortedTotal;
        toastEl.textContent = sortedTotal > 0 ? `${toastMsg}（${sortedTotal} 个武将）` : toastMsg;
      }
      scanAndAttach();
      updateControlPanel();
    }

    pill.addEventListener('click', () => {
      if (typeof pill._shouldSuppressClick === 'function' && pill._shouldSuppressClick()) return;
      setPanelOpen(!state.panelOpen);
    });
    panel.querySelector('[data-role="close"]').addEventListener('click', () => {
      setPanelOpen(false);
    });
    enabledEl.addEventListener('change', () => {
      state.enabled = enabledEl.checked;
      safeSetBool(STORAGE_KEY_ENABLED, state.enabled);
      if (!state.enabled) clearAllBadges();
      else scanAndAttach();
      updateControlPanel();
    });
    showWinrateEl.addEventListener('change', () => {
      state.showWinrate = showWinrateEl.checked;
      safeSetBool(STORAGE_KEY_SHOW_WINRATE, state.showWinrate);
      scanAndAttach();
      updateControlPanel();
    });
    showProbEl.addEventListener('change', () => {
      state.showProb = showProbEl.checked;
      safeSetBool(STORAGE_KEY_SHOW_PROB, state.showProb);
      if (state.showProb && state.probById.size === 0) {
        loadFightLandlordProb(true).then(() => scanAndAttach());
      } else {
        scanAndAttach();
      }
      updateControlPanel();
    });
    onlyDiffEl.addEventListener('change', () => {
      state.onlyDiff = onlyDiffEl.checked;
      safeSetBool(STORAGE_KEY_ONLY_DIFF, state.onlyDiff);
      scanAndAttach();
    });
    winrateTierEl.addEventListener('change', () => {
      state.winrateTier = winrateTierEl.value;
      safeSetStr(STORAGE_KEY_WINRATE_TIER, state.winrateTier);
      const n = applyBuiltinNov2026Winrates();
      const label = getWinrateTierLabel(state.winrateTier);
      if (state.sortMode.includes('landlord_') || state.sortMode.includes('farmer_')) {
        triggerSortNow(`已切换至${label}（${n}将）并重排`);
      } else {
        scanAndAttach();
        updateControlPanel();
        toastEl.textContent = `已切换至${label}（${n}将）`;
      }
    });
    ownedFirstEl.addEventListener('change', () => {
      state.ownedFirst = ownedFirstEl.checked;
      safeSetBool(STORAGE_KEY_OWNED_FIRST, state.ownedFirst);
      triggerSortNow(state.ownedFirst ? '已将未拥有武将移至底部' : '已取消未拥有沉底');
    });
    sortModeEl.addEventListener('change', () => {
      state.sortMode = sortModeEl.value;
      safeSetStr(STORAGE_KEY_SORT_MODE, state.sortMode);
      const labelMap = {
        none: '已恢复游戏默认顺序',
        desc: '已按真实分降序重排',
        asc: '已按真实分升序重排',
        prob_desc: '已按斗地主权重降序重排',
        prob_asc: '已按斗地主权重升序重排',
        landlord_desc: '已按地主胜率降序重排',
        landlord_asc: '已按地主胜率升序重排',
        farmer_desc: '已按农民胜率降序重排',
        farmer_asc: '已按农民胜率升序重排',
      };
      triggerSortNow(labelMap[state.sortMode] || '已重排');
    });
    panel.querySelector('[data-role="reload"]').addEventListener('click', async () => {
      toastEl.textContent = '正在重新读取观星缓存、胜率与斗地主权重…';
      const [ok] = await Promise.all([loadLandlordScores(), loadFightLandlordProb(true)]);
      loadWinrateData();
      toastEl.textContent = ok
        ? `真分 ${state.byId.size} 将，权重 ${state.probById.size} 将，胜率 ${state.winrateById.size} 将`
        : `权重 ${state.probById.size} 将（观星缓存未就绪，请先点「自助观星」）`;
      scanAndAttach();
      updateControlPanel();
    });
    panel.querySelector('[data-role="probe"]').addEventListener('click', async () => {
      const info = probeCurrentStage();
      const text = JSON.stringify(info, null, 2);
      try {
        await navigator.clipboard.writeText(text);
        toastEl.textContent = '已复制节点诊断 JSON 到剪贴板';
      } catch (_) {
        console.log('[斗地主真实分诊断]', info);
        toastEl.textContent = '已输出到控制台 (F12)';
      }
    });

    const tabButtons = Array.from(panel.querySelectorAll('[data-tab]'));
    const pages = {
      settings: panel.querySelector('[data-page="settings"]'),
      pool: panel.querySelector('[data-page="pool"]'),
      opponents: panel.querySelector('[data-page="opponents"]'),
    };
    const poolSummaryEl = panel.querySelector('[data-role="poolSummary"]');
    const poolTableEl = panel.querySelector('[data-role="poolTable"]');
    const oppPlanEl = panel.querySelector('[data-role="oppPlan"]');
    const oppVerdictEl = panel.querySelector('[data-role="oppVerdict"]');
    const oppCardsEl = panel.querySelector('[data-role="oppCards"]');
    const oppRecentEl = panel.querySelector('[data-role="oppRecent"]');

    function switchTab(tab) {
      state.activeTab = tab;
      for (const btn of tabButtons) {
        const active = btn.getAttribute('data-tab') === tab;
        btn.style.borderColor = active ? '#ffd54f' : '#546e7a';
        btn.style.background = active ? '#37474f' : '#1e272e';
        btn.style.color = active ? '#ffd54f' : '#cfd8dc';
      }
      for (const key of Object.keys(pages)) {
        if (pages[key]) pages[key].style.display = key === tab ? 'block' : 'none';
      }
      updateStatsViews();
    }

    for (const btn of tabButtons) {
      btn.addEventListener('click', () => {
        switchTab(btn.getAttribute('data-tab') || 'settings');
      });
    }

    panel.querySelector('[data-role="syncPool"]').addEventListener('click', () => {
      const Laya = getLaya();
      if (!Laya || !Laya.stage) {
        toastEl.textContent = '游戏画布尚未就绪';
        return;
      }
      const { flatPanels } = findTargetRoots(Laya.stage);
      let synced = null;
      for (let i = 0; i < flatPanels.length; i++) {
        const snap = capturePoolSnapshotFromPanel(flatPanels[i], true);
        if (snap) synced = snap;
      }
      if (synced) {
        toastEl.textContent = `已同步当前禁将池：${synced.planLabel}`;
      } else {
        toastEl.textContent = '未检测到禁将列表，请先打开「禁将/将池」界面';
      }
      updateControlPanel();
    });

    panel.querySelector('[data-role="resetOpp"]').addEventListener('click', () => {
      const planSig = state.poolSnapshot ? state.poolSnapshot.planSig : '';
      const planLabel = state.poolSnapshot ? state.poolSnapshot.planLabel : '未打开禁将（默认池）';
      state.opponentStats = createEmptyOpponentStats(planSig, planLabel);
      state.battleRecordedSig = '';
      persistOpponentStats(state.opponentStats);
      toastEl.textContent = '已清空当前方案的对手均分统计';
      updateControlPanel();
    });

    ui = {
      dot, pillText, statusEl, toastEl,
      poolSummaryEl, poolTableEl, oppPlanEl, oppVerdictEl, oppCardsEl, oppRecentEl,
      switchTab,
    };
    switchTab(state.activeTab);
    updateControlPanel();
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatScoreColorHex(score) {
    const n = Number(score);
    if (!Number.isFinite(n)) return '#b0bec5';
    if (n >= 8500) return '#ef5350';
    if (n >= 7000) return '#ffb74d';
    if (n >= 5500) return '#64b5f6';
    return '#81c784';
  }

  function getMatchScoreTierBadge(score) {
    const n = Number(score);
    if (!Number.isFinite(n)) return null;
    if (n >= 8000) {
      return {
        label: '黑暗阴森',
        color: '#ff5252',
        bg: 'rgba(183,28,28,0.28)',
        border: 'rgba(255,82,82,0.75)',
        glow: '0 0 10px rgba(255,82,82,0.35)',
      };
    }
    if (n > 7000) {
      return {
        label: '阴间匹配',
        color: '#ffb74d',
        bg: 'rgba(230,81,0,0.24)',
        border: 'rgba(255,183,77,0.7)',
        glow: '0 0 8px rgba(255,183,77,0.28)',
      };
    }
    if (n < 7000) {
      return {
        label: '虐素领域',
        color: '#81c784',
        bg: 'rgba(46,125,50,0.24)',
        border: 'rgba(129,199,132,0.65)',
        glow: '0 0 8px rgba(129,199,132,0.25)',
      };
    }
    // 恰好等于 7000 归入阴间匹配边界提示（或按 <=7000 处理时可调整，这里明确展示 7000）
    return {
      label: '虐素领域',
      color: '#81c784',
      bg: 'rgba(46,125,50,0.24)',
      border: 'rgba(129,199,132,0.65)',
      glow: '0 0 8px rgba(129,199,132,0.25)',
    };
  }

  function updateStatsViews() {
    if (!ui) return;

    // 1. 池子统计页（仅在打开该页时渲染 DOM）
    if (state.activeTab === 'pool' && ui.poolSummaryEl && ui.poolTableEl) {
      const snap = state.poolSnapshot;
      if (!snap || !Array.isArray(snap.enabledIds) || snap.enabledIds.length === 0) {
        ui.poolSummaryEl.textContent = '尚未捕获到禁将池数据。请打开一次「斗地主禁将」界面（或点下方按钮同步）。';
        ui.poolTableEl.innerHTML = '<div style="padding:12px;text-align:center;color:#90a4ae;">暂无将池统计数据</div>';
      } else {
        const bd = computePoolScoreBreakdown(snap);
        const avgStr = bd && bd.avgScore !== null ? Math.round(bd.avgScore) : '-';
        const wAvgStr = bd && bd.weightedAvgScore !== null ? Math.round(bd.weightedAvgScore) : '-';
        const totalWStr = bd ? (bd.totalWeight >= 100 ? Math.round(bd.totalWeight) : bd.totalWeight.toFixed(1)) : '0';
        const probHint = bd && bd.probKnownTotal < bd.totalCount
          ? `（权重已匹配 ${bd.probKnownTotal}/${bd.totalCount}）`
          : '';
        ui.poolSummaryEl.innerHTML =
          `当前方案：<b style="color:#ffd54f;">${escapeHtml(snap.planLabel)}</b>（拥有 ${snap.ownedCount} 将）<br>` +
          `开启均值：<b style="color:#fff;">${avgStr}</b> ｜ 权重加权均分：<b style="color:#80cbc4;">${wAvgStr}</b> ｜ 理论总权重：<b style="color:#ffd54f;">${totalWStr}</b>${escapeHtml(probHint)}`;

        if (!bd || bd.rows.length === 0) {
          ui.poolTableEl.innerHTML = '<div style="padding:12px;text-align:center;color:#90a4ae;">正在等待真实分/权重数据加载…</div>';
        } else {
          const rowsHtml = bd.rows.map(r => {
            const scoreText = r.score !== null ? String(r.score) : '未知';
            const color = formatScoreColorHex(r.score);
            const wText = r.weightSum > 0
              ? (r.weightSum >= 100 ? String(Math.round(r.weightSum)) : r.weightSum.toFixed(1))
              : '-';
            const pctText = bd.totalWeight > 0 && r.weightSum > 0
              ? `${((r.weightSum / bd.totalWeight) * 100).toFixed(1)}%`
              : '-';
            return `
              <tr style="border-top:1px solid rgba(255,255,255,0.06);">
                <td style="padding:4px 6px;color:${color};font-weight:bold;">${escapeHtml(scoreText)}</td>
                <td style="padding:4px 6px;text-align:right;color:#fff;">${r.count}</td>
                <td style="padding:4px 6px;text-align:right;color:#ffd54f;">${escapeHtml(wText)}</td>
                <td style="padding:4px 6px;text-align:right;color:#80cbc4;">${escapeHtml(pctText)}</td>
              </tr>
            `;
          }).join('');

          ui.poolTableEl.innerHTML = `
            <table style="width:100%;border-collapse:collapse;font-size:11px;">
              <thead>
                <tr style="background:rgba(255,255,255,0.06);color:#b0bec5;">
                  <th style="padding:4px 6px;text-align:left;font-weight:normal;">真实分</th>
                  <th style="padding:4px 6px;text-align:right;font-weight:normal;">开启数</th>
                  <th style="padding:4px 6px;text-align:right;font-weight:normal;">理论权重叠加</th>
                  <th style="padding:4px 6px;text-align:right;font-weight:normal;">权重占比</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          `;
        }
      }
    }

    // 2. 对手统计页
    if (state.activeTab === 'opponents' && ui.oppPlanEl && ui.oppCardsEl && ui.oppRecentEl) {
      const planSig = state.poolSnapshot ? state.poolSnapshot.planSig : '';
      const planLabel = state.poolSnapshot ? state.poolSnapshot.planLabel : '未打开禁将（默认池）';
      if (!state.opponentStats) {
        ensureOpponentStatsBucket(planSig, planLabel);
      }
      const st = state.opponentStats || createEmptyOpponentStats(planSig, planLabel);
      const lordCount = Number(st.landlordCount || 0);
      const farmCount = Number(st.farmerCount || 0);
      const lordAvg = lordCount > 0 ? Math.round(st.landlordScoreSum / lordCount) : null;
      const farmAvg = farmCount > 0 ? Math.round(st.farmerScoreSum / farmCount) : null;
      const totalOppCount = lordCount + farmCount;
      const totalOppAvg = totalOppCount > 0
        ? Math.round((Number(st.landlordScoreSum || 0) + Number(st.farmerScoreSum || 0)) / totalOppCount)
        : null;

      ui.oppPlanEl.innerHTML =
        `当前禁将方案：<b style="color:#ffd54f;">${escapeHtml(st.planLabel || planLabel)}</b><br>` +
        `已统计 <b style="color:#fff;">${st.matches || 0}</b> 局（各方案独立保存，切回原将池自动恢复）`;

      if (ui.oppVerdictEl) {
        const overallTier = getMatchScoreTierBadge(totalOppAvg);
        if (overallTier) {
          ui.oppVerdictEl.innerHTML = `
            <div style="text-align:center;padding:8px 10px;border-radius:8px;background:${overallTier.bg};border:1px solid ${overallTier.border};box-shadow:${overallTier.glow};">
              <div style="font-size:22px;font-weight:900;letter-spacing:3px;color:${overallTier.color};line-height:1.2;">${overallTier.label}</div>
              <div style="font-size:11px;color:#cfd8dc;margin-top:3px;">综合对手均分：<b style="color:#fff;">${totalOppAvg}</b>（共 ${totalOppCount} 人次）</div>
            </div>
          `;
        } else {
          ui.oppVerdictEl.innerHTML = '';
        }
      }

      const lordTier = getMatchScoreTierBadge(lordAvg);
      const farmTier = getMatchScoreTierBadge(farmAvg);
      const lordTagHtml = lordTier
        ? `<div style="margin-top:3px;font-size:13px;font-weight:bold;color:${lordTier.color};">${lordTier.label}</div>`
        : '';
      const farmTagHtml = farmTier
        ? `<div style="margin-top:3px;font-size:13px;font-weight:bold;color:${farmTier.color};">${farmTier.label}</div>`
        : '';

      ui.oppCardsEl.innerHTML = `
        <div style="padding:7px 8px;border-radius:6px;background:rgba(239,83,80,0.14);border:1px solid rgba(239,83,80,0.38);">
          <div style="font-size:11px;color:#ef9a9a;">对手地主平均分</div>
          <div style="font-size:18px;font-weight:bold;color:${lordAvg !== null ? formatScoreColorHex(lordAvg) : '#90a4ae'};margin:2px 0;">${lordAvg !== null ? lordAvg : '-'}</div>
          ${lordTagHtml}
          <div style="font-size:10px;color:#b0bec5;margin-top:2px;">样本：${lordCount} 人次</div>
        </div>
        <div style="padding:7px 8px;border-radius:6px;background:rgba(100,181,246,0.14);border:1px solid rgba(100,181,246,0.38);">
          <div style="font-size:11px;color:#90caf9;">对手农民平均分</div>
          <div style="font-size:18px;font-weight:bold;color:${farmAvg !== null ? formatScoreColorHex(farmAvg) : '#90a4ae'};margin:2px 0;">${farmAvg !== null ? farmAvg : '-'}</div>
          ${farmTagHtml}
          <div style="font-size:10px;color:#b0bec5;margin-top:2px;">样本：${farmCount} 人次</div>
        </div>
      `;

      const recent = Array.isArray(st.recent) ? st.recent : [];
      if (recent.length === 0) {
        ui.oppRecentEl.innerHTML = '<div style="padding:10px;text-align:center;color:#90a4ae;">本方案下暂无对局记录，进入斗地主对局后自动统计对手</div>';
      } else {
        ui.oppRecentEl.innerHTML = recent.map((rec, idx) => {
          const selfTag = rec.selfRole === 'landlord' ? '我地主' : '我农民';
          const parts = [];
          if (rec.landlord) {
            parts.push(`<span style="color:#ef9a9a;">地主:${escapeHtml(rec.landlord.name)}(${rec.landlord.score})</span>`);
          }
          if (Array.isArray(rec.farmers) && rec.farmers.length > 0) {
            const fs = rec.farmers.map(f => `${escapeHtml(f.name)}(${f.score})`).join(' / ');
            parts.push(`<span style="color:#90caf9;">农民:${fs}</span>`);
          }
          return `<div style="padding:3px 0;${idx > 0 ? 'border-top:1px solid rgba(255,255,255,0.06);' : ''}"><span style="color:#90a4ae;">[${selfTag}]</span> ${parts.join(' ')}</div>`;
        }).join('');
      }
    }
  }

  function updateControlPanel() {
    if (!ui) return;
    if (!state.enabled) {
      ui.dot.style.background = '#9e9e9e';
      ui.pillText.textContent = '真实分(已关)';
    } else if (state.battleMode === 'non_ddz') {
      ui.dot.style.background = '#78909c';
      ui.pillText.textContent = '真实分(非斗地主)';
    } else if (state.byId.size === 0) {
      ui.dot.style.background = '#ff9800';
      ui.pillText.textContent = '真实分(待观星)';
    } else {
      ui.dot.style.background = '#4caf50';
      ui.pillText.textContent = state.matchedCards > 0
        ? `真实分(${state.matchedCards}卡)`
        : `真实分(${state.byId.size}将)`;
    }

    if (state.lastError) {
      ui.statusEl.textContent = state.lastError;
    } else if (state.byId.size > 0) {
      let diffCount = 0;
      for (const e of state.byId.values()) {
        if (e.displayScore !== null && e.matchScore !== e.displayScore) diffCount++;
      }
      const roleLabel = state.detectedRole === 'landlord' ? '地主' : (state.detectedRole === 'farmer' ? '农民' : '自动');
      const roleExtra = state.roleSource ? `(${state.roleSource})` : '';
      const hist = state.learnedRoles && state.learnedRoles.history;
      const learnCount = hist ? (Number(hist.landlord || 0) + Number(hist.farmer || 0)) : 0;
      const wrInfo = state.winrateById.size > 0
        ? `胜率[${getWinrateTierLabel(state.winrateTier)}] ${state.winrateById.size} 将（身份：${roleLabel}${roleExtra}${learnCount > 0 ? `，已学习${learnCount}局` : ''}）`
        : '胜率模型待微端就绪';
      const probInfo = state.probById.size > 0
        ? `权重 ${state.probById.size} 将`
        : (state.probError ? `权重(${state.probError})` : '权重加载中');
      const modeInfo = state.battleMode === 'non_ddz'
        ? `｜当前非斗地主(${state.battleModeReason})，已暂停`
        : (state.battleMode === 'ddz' ? `｜斗地主(${state.battleModeReason})` : '');
      ui.statusEl.textContent = `真分 ${state.byId.size} 将（${diffCount} 将不同），${probInfo}，${wrInfo}，已贴标 ${state.matchedCards} 卡${modeInfo}。`;
    }
    updateStatsViews();
  }

  // ---------- 5. 启动 ----------

  function isGamePage() {
    try {
      const href = String(location && location.href || '');
      if (/\/10\/pc\//i.test(href)) return true;
      if (getLaya()) return true;
    } catch (_) {}
    return false;
  }

  let booted = false;
  let scanTimer = null;
  function scheduleNextScan(active) {
    if (scanTimer) clearTimeout(scanTimer);
    let delay = active ? SCAN_INTERVAL_MS : SCAN_INTERVAL_IDLE_MS;
    if (!active && state.inBattle && (state.battleMode === 'non_ddz' || (state.battleMode === 'ddz' && state.battleRecordedSig && state.battleRoleLearned))) {
      delay = SCAN_INTERVAL_BATTLE_DONE_MS;
    }
    scanTimer = setTimeout(runScanTick, delay);
  }
  function runScanTick() {
    scanTimer = null;
    ensureUI();
    if (state.winrateById.size === 0) loadWinrateData();
    if ((state.probById.size === 0 || state.byId.size === 0) && !state.probLoading && Date.now() - state.probLastTryAt > 4000) {
      loadFightLandlordProb().then(() => scanAndAttach());
    }
    if (state.byId.size === 0 && Date.now() - state.loadedAt > 5000) {
      state.loadedAt = Date.now();
      loadLandlordScores();
    }
    const active = scanAndAttach() === true;
    scheduleNextScan(active);
  }
  function boot() {
    if (booted) return;
    if (!isGamePage()) return;
    booted = true;
    ensureUI();
    loadWinrateData();
    loadFightLandlordProb().then(() => scanAndAttach());
    loadLandlordScores().then(() => scanAndAttach());
    scheduleNextScan(true);
  }

  function tryBoot() {
    boot();
    if (!booted) {
      const waitTimer = setInterval(() => {
        if (booted) { clearInterval(waitTimer); return; }
        boot();
      }, 600);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', tryBoot, { once: true });
  } else {
    tryBoot();
  }
})();
