// Tally core: data model, local storage, money/date helpers, calculations, merge.

export const APP_VERSION = '1.3.11';
export const COLLS = ['accounts', 'categories', 'transactions', 'budgets', 'recurring', 'goals', 'goalEntries', 'rules', 'inbox', 'currencies', 'appMap'];

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id' + Date.now().toString(36) + Math.random().toString(36).slice(2));

// ---------- Account types ----------
export const ACCOUNT_TYPES = {
  cash: { label: 'Cash', kind: 'spend', emoji: '💵' },
  bank: { label: 'Bank account', kind: 'spend', emoji: '🏦' },
  savings: { label: 'Savings', kind: 'spend', emoji: '🐖' },
  ewallet: { label: 'E-wallet / prepaid', kind: 'spend', emoji: '📱' },
  credit: { label: 'Credit card', kind: 'liability', emoji: '💳' },
  loan: { label: 'Loan', kind: 'liability', emoji: '🧾' },
  investment: { label: 'Investments', kind: 'invest', emoji: '📈' },
  other: { label: 'Other', kind: 'spend', emoji: '🗂️' },
};
export const KIND_LABEL = { spend: 'Cash & bank', invest: 'Investments', liability: 'Cards & loans' };

// ---------- Defaults ----------
const DEFAULT_CATS = {
  expense: [['🍜', 'Food'], ['🚖', 'Transport'], ['🛍️', 'Shopping'], ['👬', 'Social life'], ['✈️', 'Travel'], ['🎮', 'Entertainment'], ['🪑', 'Household'], ['🧥', 'Apparel'], ['🧘', 'Health'], ['📙', 'Education'], ['📱', 'Bills & subscriptions'], ['🎁', 'Gifts'], ['🏷️', 'Other']],
  income: [['💰', 'Salary'], ['🤑', 'Allowance'], ['🏅', 'Bonus'], ['💎', 'Interest'], ['🏷️', 'Other']],
};

export function emptyDB() {
  const db = { schema: 1, settings: { id: 'settings', mainCurrency: 'SGD', weekStart: 1, theme: { light: 'harbour', dark: 'midnight', mode: 'light', custom: {}, banner: null, bg: null, bgDim: 0.55 }, onboarded: false, updatedAt: 0 } };
  for (const c of COLLS) db[c] = {};
  return db;
}

export function seedDefaults() {
  let i = 0;
  for (const type of ['expense', 'income']) for (const [emoji, name] of DEFAULT_CATS[type]) put('categories', { emoji, name, type, parentId: null, order: i++ }, { silent: true });
  put('accounts', { name: 'Cash', type: 'cash', currency: S.db.settings.mainCurrency, opening: 0, order: 0 }, { silent: true });
  ensureCurrency(S.db.settings.mainCurrency);
}

// ---------- Key-value storage (IndexedDB with localStorage fallback) ----------
let _idb;
function idb() {
  if (_idb) return _idb;
  _idb = new Promise((res, rej) => {
    const r = indexedDB.open('tally', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return _idb;
}
export async function kvGet(k) {
  try {
    const d = await idb();
    return await new Promise((res, rej) => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  } catch (e) {
    try { const v = localStorage.getItem('tally:' + k); return v ? JSON.parse(v) : undefined; } catch { return undefined; }
  }
}
export async function kvSet(k, v) {
  try {
    const d = await idb();
    await new Promise((res, rej) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); });
  } catch (e) {
    try { localStorage.setItem('tally:' + k, JSON.stringify(v)); } catch {}
  }
}

// ---------- State ----------
export const S = { db: null, device: null };
const listeners = new Set();
let saveTimer;
export const onChange = fn => listeners.add(fn);
export const offChange = fn => listeners.delete(fn);
export function changed(info = {}) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persist, 200);
  for (const fn of listeners) fn(info);
}
export async function persist() { clearTimeout(saveTimer); await kvSet('db', S.db); }
export async function persistDevice() { await kvSet('device', S.device); }

export async function loadState() {
  S.db = (await kvGet('db')) || emptyDB();
  for (const c of COLLS) S.db[c] ||= {};
  S.device = (await kvGet('device')) || { deviceId: uid(), sync: null, pinHash: null, lastSync: 0 };
}

export const all = coll => Object.values(S.db[coll] || {}).filter(r => !r.deleted);
export const get = (coll, id) => { const r = id != null && S.db[coll]?.[id]; return r && !r.deleted ? r : null; };
export const raw = (coll, id) => S.db[coll]?.[id] || null;
export function put(coll, rec, { silent } = {}) {
  if (!rec.id) rec.id = uid();
  rec.updatedAt = Math.max(Date.now(), (S.db[coll]?.[rec.id]?.updatedAt || 0) + 1);
  delete rec.deleted;
  (S.db[coll] ||= {})[rec.id] = rec;
  if (!silent) changed({ coll });
  return rec;
}
export function del(coll, id, { silent } = {}) {
  const r = S.db[coll]?.[id];
  if (!r) return null;
  r.deleted = true;
  r.updatedAt = Math.max(Date.now(), (r.updatedAt || 0) + 1);
  if (!silent) changed({ coll });
  return r;
}
export function undelete(coll, id) {
  const r = S.db[coll]?.[id];
  if (!r) return;
  delete r.deleted;
  r.updatedAt = Date.now();
  changed({ coll });
}
// Settings sync one by one: each setting (and each part of the theme, such as the laptop banner)
// remembers when it last changed, so changes made on different devices don't undo each other.
const SKIP_KEYS = new Set(['id', 'updatedAt', '_ts', '_tsBase']);
const same = (a, b) => a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
export function markSettings(paths, when = Date.now()) {
  const st = S.db.settings;
  if (!st._ts) { st._ts = {}; st._tsBase = st.updatedAt || 0; }
  for (const p of paths) st._ts[p] = when;
  st.updatedAt = when;
}
export function setSettings(patch) {
  const st = S.db.settings, paths = [];
  for (const [k, v] of Object.entries(patch)) {
    if (k === 'theme' && v && typeof v === 'object') {
      const old = st.theme || {};
      for (const tk of new Set([...Object.keys(old), ...Object.keys(v)])) if (!same(old[tk], v[tk])) paths.push('theme.' + tk);
    } else if (!same(st[k], v)) paths.push(k);
  }
  Object.assign(st, patch);
  markSettings(paths);
  changed({ coll: 'settings' });
}
function settingPaths(s) {
  const out = [];
  for (const k of Object.keys(s || {})) { if (SKIP_KEYS.has(k)) continue; if (k === 'theme') for (const tk of Object.keys(s.theme || {})) out.push('theme.' + tk); else out.push(k); }
  return out;
}
// When a setting was last changed. Older data without per-setting times counts as changed when
// the settings as a whole were last saved.
const stamp = (s, p) => s._ts?.[p] ?? (s._ts ? s._tsBase ?? 0 : s.updatedAt ?? 0);
const getP = (s, p) => (p.startsWith('theme.') ? s.theme?.[p.slice(6)] : s[p]);
function mergeSettings(ls, rs) {
  if (!rs) return { settings: ls, push: true, pulled: 0 };
  if (!ls) return { settings: rs, push: false, pulled: 1 };
  const out = { ...ls, theme: { ...(ls.theme || {}) }, _ts: { ...(ls._ts || {}) } };
  let push = false, pulled = 0;
  for (const p of new Set([...settingPaths(ls), ...settingPaths(rs)])) {
    const lv = getP(ls, p), rv = getP(rs, p);
    const lt = stamp(ls, p), rt = stamp(rs, p);
    if (same(lv, rv)) { out._ts[p] = Math.max(lt, rt); continue; }
    if (rt > lt) {
      if (p.startsWith('theme.')) { if (rv === undefined) delete out.theme[p.slice(6)]; else out.theme[p.slice(6)] = rv; }
      else if (rv === undefined) delete out[p]; else out[p] = rv;
      out._ts[p] = rt; pulled++;
    } else { out._ts[p] = lt; push = true; }
  }
  out._tsBase = 0;
  out.updatedAt = Math.max(ls.updatedAt || 0, rs.updatedAt || 0);
  if (!same(out.updatedAt, rs.updatedAt) || !rs._ts) push = true;
  return { settings: out, push, pulled };
}
export const settings = () => S.db.settings;

// ---------- Merge (used by sync) ----------
export function mergeDB(local, remote) {
  if (!remote) return { db: local, push: true, pulled: 0 };
  const out = { schema: 1 };
  let push = false, pulled = 0;
  const ms = mergeSettings(local.settings, remote.settings);
  out.settings = ms.settings; if (ms.push) push = true; pulled += ms.pulled;
  for (const c of COLLS) {
    const L = local[c] || {}, R = remote[c] || {}, o = {};
    for (const id of new Set([...Object.keys(L), ...Object.keys(R)])) {
      const a = L[id], b = R[id];
      if (a && !b) { o[id] = a; push = true; }
      else if (b && !a) { o[id] = b; pulled++; }
      else if ((a.updatedAt || 0) > (b.updatedAt || 0)) { o[id] = a; push = true; }
      else { o[id] = b; if ((b.updatedAt || 0) > (a.updatedAt || 0)) pulled++; }
    }
    out[c] = o;
  }
  return { db: out, push, pulled };
}

// ---------- Dates ----------
const pad = n => String(n).padStart(2, '0');
export const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => ymd(new Date());
export const nowTime = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const parseYMD = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const monthOf = s => s.slice(0, 7);
export const thisMonth = () => today().slice(0, 7);
export function addMonths(mk, n) { const [y, m] = mk.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }
export const daysInMonth = mk => { const [y, m] = mk.split('-').map(Number); return new Date(y, m, 0).getDate(); };
export const monthLabel = (mk, opts = { month: 'long', year: 'numeric' }) => parseYMD(mk + '-01').toLocaleDateString('en-SG', opts);
export const dayLabel = (s, opts = { weekday: 'short', day: 'numeric', month: 'short' }) => parseYMD(s).toLocaleDateString('en-SG', opts);
export function addDays(s, n) { const d = parseYMD(s); d.setDate(d.getDate() + n); return ymd(d); }
export function advanceDate(s, freq, interval = 1, anchorDay) {
  const d = parseYMD(s);
  if (freq === 'daily') d.setDate(d.getDate() + interval);
  else if (freq === 'weekly') d.setDate(d.getDate() + 7 * interval);
  else {
    const months = freq === 'yearly' ? 12 * interval : interval;
    const day = anchorDay || d.getDate();
    const t = new Date(d.getFullYear(), d.getMonth() + months, 1);
    t.setDate(Math.min(day, new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate()));
    return ymd(t);
  }
  return ymd(d);
}

// ---------- Currency ----------
export const mainCur = () => S.db.settings.mainCurrency || 'SGD';
export function ensureCurrency(code, rate) {
  code = code.toUpperCase();
  if (get('currencies', code)) return;
  put('currencies', { id: code, code, rate: code === mainCur() ? 1 : (rate || 1) }, { silent: true });
}
export const rateOf = code => (code === mainCur() ? 1 : (get('currencies', code)?.rate || 1));
const fmtCache = {};
export function fmt(amount, cur = mainCur(), { sign = false, compact = false } = {}) {
  const key = cur + compact;
  let f = fmtCache[key];
  if (!f) {
    try { f = fmtCache[key] = new Intl.NumberFormat('en-SG', { style: 'currency', currency: cur, notation: compact ? 'compact' : 'standard', maximumFractionDigits: compact ? 1 : undefined }); }
    catch { f = fmtCache[key] = { format: v => cur + ' ' + v.toFixed(2) }; }
  }
  let v = Number(amount) || 0;
  if (Math.abs(v) < 0.005) v = 0;
  const s = f.format(Math.abs(v));
  if (v < 0) return '−' + s;
  return sign && v > 0 ? '+' + s : s;
}
// Short form for tight spaces like calendar cells: $7.80, $24, $1.2K
export function fmtShort(v, cur = mainCur()) {
  v = Math.abs(Number(v) || 0);
  if (v >= 1000) return fmt(v, cur, { compact: true });
  if (v >= 10) { try { return new Intl.NumberFormat('en-SG', { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(Math.round(v)); } catch { return Math.round(v) + ''; } }
  return fmt(v, cur);
}
export const curDecimals = cur => { try { return new Intl.NumberFormat('en', { style: 'currency', currency: cur }).resolvedOptions().maximumFractionDigits; } catch { return 2; } };
export const round = (v, cur = mainCur()) => { const p = 10 ** curDecimals(cur); return Math.round((Number(v) || 0) * p) / p; };

// ---------- Calculations ----------
export const accCur = id => get('accounts', id)?.currency || raw('accounts', id)?.currency || mainCur();
export function txMain(t) {
  const rate = t.rate ?? rateOf(accCur(t.accountId));
  return (t.amount || 0) * rate;
}
export const txs = () => all('transactions');
export const isSpendType = t => t.type === 'expense' || t.type === 'income';

export function balances(upTo) {
  const b = {};
  for (const a of Object.values(S.db.accounts)) b[a.id] = Number(a.opening) || 0;
  for (const t of txs()) {
    if (upTo && t.date > upTo) continue;
    const amt = Number(t.amount) || 0;
    if (t.type === 'expense') b[t.accountId] = (b[t.accountId] || 0) - amt;
    else if (t.type === 'income') b[t.accountId] = (b[t.accountId] || 0) + amt;
    else if (t.type === 'adjust') b[t.accountId] = (b[t.accountId] || 0) + amt;
    else if (t.type === 'transfer') {
      b[t.accountId] = (b[t.accountId] || 0) - amt;
      if (t.toAccountId) b[t.toAccountId] = (b[t.toAccountId] || 0) + (Number(t.toAmount ?? amt) || 0);
    }
  }
  return b;
}

export function netWorth(upTo) {
  const b = balances(upTo);
  const res = { spend: 0, invest: 0, liability: 0, total: 0 };
  for (const a of all('accounts')) {
    if (a.excludeFromTotals) continue;
    const kind = ACCOUNT_TYPES[a.type]?.kind || 'spend';
    const v = (b[a.id] || 0) * rateOf(a.currency);
    res[kind] += v;
    res.total += v;
  }
  return res;
}

export function monthTx(mk) { return txs().filter(t => t.date && t.date.startsWith(mk)); }
export function totals(list) {
  let income = 0, expense = 0;
  for (const t of list) {
    if (t.type === 'income') income += txMain(t);
    else if (t.type === 'expense') expense += txMain(t);
  }
  return { income, expense, net: income - expense };
}
export const topCat = id => { const c = get('categories', id) || raw('categories', id); if (!c) return null; return c.parentId ? (get('categories', c.parentId) || raw('categories', c.parentId) || c) : c; };

export function categoryBreakdown(mk, type = 'expense') {
  const map = new Map();
  for (const t of monthTx(mk)) {
    if (t.type !== type) continue;
    const c = topCat(t.categoryId);
    const key = c ? c.id : '_none';
    map.set(key, (map.get(key) || 0) + txMain(t));
  }
  return [...map.entries()].map(([id, total]) => ({ id, cat: id === '_none' ? null : (get('categories', id) || raw('categories', id)), total })).sort((a, b) => b.total - a.total);
}

export function catsOf(type, parentId = null) {
  return all('categories').filter(c => c.type === type && (c.parentId || null) === parentId && !c.hidden).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name));
}
export const accountsSorted = (incArchived = false) => all('accounts').filter(a => incArchived || !a.archived).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name));

// ---------- Emoji helpers ----------
const EMOJI_RE = /^((?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:️|‍(?:\p{Extended_Pictographic})|\p{Emoji_Modifier})*)\s*/u;
export function splitEmoji(name) {
  const m = String(name || '').match(EMOJI_RE);
  if (!m) return { emoji: '', name: String(name || '').trim() };
  return { emoji: m[1], name: name.slice(m[0].length).trim() };
}
export const normName = s => splitEmoji(s).name.toLowerCase().replace(/\s+/g, ' ').trim();

// ---------- Merchant rules ----------
export function matchRule(text) {
  const s = String(text || '').toLowerCase();
  if (!s) return null;
  let best = null;
  for (const r of all('rules')) {
    const m = String(r.match || '').toLowerCase().trim();
    if (m && s.includes(m) && (!best || m.length > best.match.length)) best = r;
  }
  return best;
}

// ---------- Recurring ----------
export function runRecurring() {
  const t0 = today();
  let added = 0;
  for (const r of all('recurring')) {
    if (r.paused || !r.nextDate) continue;
    let next = r.nextDate, guard = 0, moved = false;
    while (next <= t0 && (!r.endDate || next <= r.endDate) && guard++ < 400) {
      const id = `r_${r.id}_${next}`;
      if (!raw('transactions', id)) {
        put('transactions', { id, ...r.template, date: next, time: r.template.time || '09:00', source: 'recurring', recurringId: r.id }, { silent: true });
        added++;
      }
      next = advanceDate(next, r.freq, r.interval || 1, r.anchorDay);
      moved = true;
    }
    if (moved) put('recurring', { ...r, nextDate: next }, { silent: true });
  }
  if (added) changed({ coll: 'transactions' });
  return added;
}

// ---------- Notification parsing ----------
const CUR_TOKENS = [
  [/^(sgd|s\$)$/i, 'SGD'], [/^(usd|us\$)$/i, 'USD'], [/^(jpy|¥|￥|jp¥)$/i, 'JPY'], [/^(myr|rm)$/i, 'MYR'], [/^(eur|€)$/i, 'EUR'],
  [/^(gbp|£)$/i, 'GBP'], [/^(aud|a\$)$/i, 'AUD'], [/^(thb|฿)$/i, 'THB'], [/^(krw|₩)$/i, 'KRW'], [/^(hkd|hk\$)$/i, 'HKD'], [/^(twd|nt\$)$/i, 'TWD'], [/^(idr|rp)$/i, 'IDR'], [/^(cny|rmb)$/i, 'CNY'], [/^\$$/, null],
];
const curOf = tok => { for (const [re, c] of CUR_TOKENS) if (re.test(tok)) return c ?? mainCur(); return null; };
export function parseNotification({ title = '', text = '' }) {
  const s = `${title}. ${text}`.replace(/\s+/g, ' ').trim();
  const CUR = '(SGD|S\\$|USD|US\\$|JPY|JP¥|¥|￥|MYR|RM|EUR|€|GBP|£|AUD|A\\$|THB|฿|KRW|₩|HKD|HK\\$|TWD|NT\\$|IDR|Rp|CNY|RMB|\\$)';
  const NUM = '(-?\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|-?\\d+(?:\\.\\d+)?)';
  let amount = null, currency = null;
  let m = s.match(new RegExp(CUR + '\\s?' + NUM, 'i'));
  if (m) { currency = curOf(m[1]); amount = parseFloat(m[2].replace(/,/g, '')); }
  else if ((m = s.match(new RegExp(NUM + '\\s?(SGD|USD|JPY|MYR|EUR|GBP|AUD|THB|KRW|HKD|TWD|IDR|CNY)\\b', 'i')))) { currency = m[2].toUpperCase(); amount = parseFloat(m[1].replace(/,/g, '')); }
  if (amount != null) amount = Math.abs(amount);
  const lower = s.toLowerCase();
  let type = 'expense';
  if (/\b(received|credited|incoming|refund(ed)?|deposit(ed)?|cash ?back|paid you|sent you|transferred to you|top.?up received|interest (paid|credited)|salary)\b/.test(lower)) type = 'income';
  let merchant = '';
  const mm = s.match(/\b(?:at|to|from|@)\s+([A-Za-z0-9][^.;\n]{1,48}?)(?=\s+(?:on|using|via|with|ending|from|for|card)\b|[.;,]|\s*\(|$)/i);
  if (mm) merchant = mm[1].trim().replace(/\s{2,}/g, ' ');
  if (/^(your|the|a|an|account|card)\b/i.test(merchant)) merchant = '';
  return { amount, currency, type, merchant };
}

// ---------- Misc ----------
export function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
export async function sha256(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
