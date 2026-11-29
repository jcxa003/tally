// Import & export: Money Manager backups, bank CSV statements, CSV/Excel export, full backups.
import { readSQLite } from './sqlite.js';
import { S, all, get, put, raw, changed, splitEmoji, normName, mainCur, ensureCurrency, setSettings, accCur, txMain, topCat, ACCOUNT_TYPES, balances, matchRule, uid, COLLS, mergeDB, today } from './core.js';

// ================= Money Manager =================
const MM_GROUP_TYPE = { '11': 'cash', '1': 'bank', '2': 'credit', '3': 'bank', '4': 'savings', '5': 'loan', '6': 'ewallet', '7': 'other', '8': 'investment', '9': 'loan', '10': 'other' };

export function readMoneyManager(buffer) {
  const db = readSQLite(buffer);
  if (!db.tableNames.includes('INOUTCOME') || !db.tableNames.includes('ASSETS')) throw new Error("This doesn't look like a Money Manager backup (no transactions table found).");
  const T = n => db.rows(n);
  const assets = T('ASSETS'), cats = T('ZCATEGORY'), tx = T('INOUTCOME').filter(r => !Number(r.IS_DEL)), curs = T('CURRENCY').filter(r => !Number(r.IS_DEL));
  const groups = Object.fromEntries(T('ASSETGROUP').map(g => [String(g.uid), g.ACC_GROUP_NAME]));
  const mainRow = curs.find(c => Number(c.IS_MAIN_CURRENCY) === 1);
  const main = mainRow?.ISO || 'SGD';
  const curOfUid = u => String(u || '').split('_')[1] || main;

  const accounts = assets.map((a, i) => {
    const type = MM_GROUP_TYPE[String(a.groupUid)] || 'other';
    const o = { mmId: String(a.uid), name: String(a.NIC_NAME || 'Account').trim(), type, currency: curOfUid(a.currencyUid), opening: 0, order: i, note: (a.ZDATA1 || '').trim(), groupName: groups[String(a.groupUid)] || '' };
    if (type === 'credit') { o.statementDay = Number(a.CARD_DAY_FIN) || 1; o.dueDay = Number(a.CARD_DAY_PAY) || 1; }
    return o;
  });
  const accById = Object.fromEntries(accounts.map(a => [a.mmId, a]));

  const usedCat = new Set(tx.map(t => String(t.ctgUid)));
  const catRows = cats.filter(c => !Number(c.C_IS_DEL) || usedCat.has(String(c.uid)));
  const keep = new Set(catRows.map(c => String(c.uid)));
  const categories = catRows.map(c => {
    const { emoji, name } = splitEmoji(c.NAME);
    const parent = c.pUid && c.pUid !== '0' && keep.has(String(c.pUid)) ? String(c.pUid) : null;
    return { mmId: String(c.uid), name: name || 'Other', emoji: emoji || (parent ? '' : '🏷️'), type: Number(c.TYPE) === 0 ? 'income' : 'expense', parentMm: parent, order: Number(c.ORDERSEQ) || 0 };
  });
  const catIds = new Set(categories.map(c => c.mmId));

  const transfersIn = {};
  for (const t of tx) if (String(t.DO_TYPE) === '4' && t.txUidTrans) transfersIn[t.txUidTrans] = t;

  const transactions = [];
  for (const t of tx) {
    const dt = String(t.DO_TYPE);
    if (dt === '4') continue;
    const acc = accById[String(t.assetUid)];
    if (!acc) continue;
    const amtAcc = Math.abs(Number(t.AMOUNT_ACCOUNT ?? t.ZMONEY) || 0);
    const entered = curOfUid(t.currencyUid);
    const ms = Number(t.ZDATE);
    const d = ms ? new Date(ms) : null;
    const time = d ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '12:00';
    const note = String(t.ZCONTENT || '').trim();
    const o = { id: 'mm_' + t.uid, date: String(t.WDATE || '').slice(0, 10), time, accountId: acc.mmId, amount: amtAcc, note, source: 'moneymanager' };
    const zm = Math.abs(Number(t.ZMONEY) || 0);
    if (amtAcc > 0 && zm > 0) o.rate = zm / amtAcc;
    if (entered !== acc.currency) { o.origAmount = Math.abs(Number(t.IN_ZMONEY) || 0); o.origCurrency = entered; }
    if (dt === '0' || dt === '1') {
      const hasCat = catIds.has(String(t.ctgUid));
      if (/^difference$/i.test(note) && (acc.type === 'investment' || !hasCat)) {
        o.type = 'adjust'; o.amount = dt === '0' ? amtAcc : -amtAcc; o.note = acc.type === 'investment' ? 'Value update' : 'Balance correction';
      } else {
        o.type = dt === '0' ? 'income' : 'expense';
        o.categoryId = catIds.has(String(t.ctgUid)) ? String(t.ctgUid) : null;
      }
    } else if (dt === '7' || dt === '8') {
      o.type = 'adjust'; o.amount = dt === '7' ? amtAcc : -amtAcc;
      o.note = /^difference$/i.test(note) ? (acc.type === 'investment' ? 'Value update' : 'Balance correction') : note;
    } else if (dt === '3') {
      o.type = 'transfer';
      o.toAccountId = accById[String(t.toAssetUid)] ? String(t.toAssetUid) : null;
      const pair = transfersIn[t.txUidTrans];
      o.toAmount = pair ? Math.abs(Number(pair.AMOUNT_ACCOUNT ?? pair.ZMONEY) || amtAcc) : amtAcc;
      if (!o.toAccountId) continue;
    } else continue;
    if (!o.date) continue;
    transactions.push(o);
  }
  transactions.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));

  const currencies = curs.map(c => ({ code: String(c.ISO).toUpperCase(), rate: Number(c.IS_MAIN_CURRENCY) ? 1 : Number(c.RATE) || 1 }));

  // Balances (account currency) for the preview
  const bal = Object.fromEntries(accounts.map(a => [a.mmId, 0]));
  for (const t of transactions) {
    if (t.type === 'expense') bal[t.accountId] -= t.amount;
    else if (t.type === 'income' || t.type === 'adjust') bal[t.accountId] += t.amount;
    else if (t.type === 'transfer') { bal[t.accountId] -= t.amount; bal[t.toAccountId] += t.toAmount; }
  }
  const dates = transactions.map(t => t.date).sort();
  return { main, accounts, categories, transactions, currencies, balances: bal, from: dates[0], to: dates[dates.length - 1], uncategorized: transactions.filter(t => (t.type === 'expense' || t.type === 'income') && !t.categoryId).length };
}

// Apply a parsed Money Manager backup to the current data. Matching by name avoids duplicates.
export function applyMoneyManager(mm, { replaceCategories = false } = {}) {
  const isEmpty = all('transactions').length === 0;
  if (isEmpty && mm.main && mm.main !== mainCur()) setSettings({ mainCurrency: mm.main });
  for (const c of mm.currencies) {
    const ex = get('currencies', c.code);
    put('currencies', { ...(ex || {}), id: c.code, code: c.code, rate: c.code === mainCur() ? 1 : c.rate }, { silent: true });
  }
  ensureCurrency(mainCur());

  // Accounts
  const accMap = {};
  const existingAcc = all('accounts');
  for (const a of mm.accounts) {
    const found = existingAcc.find(x => normName(x.name) === normName(a.name));
    if (found) { accMap[a.mmId] = found.id; continue; }
    const { mmId, groupName, ...rest } = a;
    const rec = put('accounts', { id: 'mma_' + mmId, ...rest }, { silent: true });
    accMap[a.mmId] = rec.id;
  }
  // When the only existing account is the untouched starter "Cash" with no transactions, it got matched above.

  // Categories
  if (replaceCategories && isEmpty) for (const c of all('categories')) S.db.categories[c.id] && delete S.db.categories[c.id];
  const catMap = {};
  const existingCats = all('categories');
  const parentsFirst = [...mm.categories].sort((a, b) => (a.parentMm ? 1 : 0) - (b.parentMm ? 1 : 0));
  for (const c of parentsFirst) {
    const parentId = c.parentMm ? catMap[c.parentMm] : null;
    const found = existingCats.find(x => x.type === c.type && normName(x.name) === normName(c.name) && (x.parentId || null) === (parentId || null));
    if (found) { catMap[c.mmId] = found.id; continue; }
    const rec = put('categories', { id: 'mmc_' + c.mmId, name: c.name, emoji: c.emoji, type: c.type, parentId, order: c.order + (c.type === 'income' ? 1000 : 0) }, { silent: true });
    catMap[c.mmId] = rec.id;
    existingCats.push(rec);
  }

  let added = 0, skipped = 0;
  for (const t of mm.transactions) {
    if (raw('transactions', t.id)) { skipped++; continue; }
    const rec = { ...t, accountId: accMap[t.accountId] };
    if (t.toAccountId) rec.toAccountId = accMap[t.toAccountId];
    if (t.categoryId) rec.categoryId = catMap[t.categoryId] || null;
    put('transactions', rec, { silent: true });
    added++;
  }
  changed({ coll: 'transactions' });
  return { added, skipped };
}

// ================= CSV =================
export function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const delim = (() => { const line = text.split(/\r?\n/).find(l => l.trim()) || ''; const c = { ',': 0, ';': 0, '\t': 0 }; for (const ch of line) if (ch in c) c[ch]++; return Object.entries(c).sort((a, b) => b[1] - a[1])[0][0]; })();
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim() !== ''));
}

// Bank statements often have a few lines of preamble; find the header row.
export function detectHeader(rows) {
  let best = 0, bestScore = -1;
  for (let i = 0; i < Math.min(rows.length, 25); i++) {
    const r = rows[i].map(c => c.toLowerCase());
    let s = 0;
    if (r.some(c => /date/.test(c))) s += 2;
    if (r.some(c => /(amount|debit|credit|withdraw|deposit)/.test(c))) s += 2;
    if (r.some(c => /(description|details|reference|narrative|merchant|particular|transaction)/.test(c))) s += 1;
    s += Math.min(r.filter(Boolean).length, 6) / 10;
    if (s > bestScore) { bestScore = s; best = i; }
  }
  return best;
}
export function guessColumns(header) {
  const h = header.map(c => c.toLowerCase());
  const find = re => h.findIndex(c => re.test(c));
  return {
    date: find(/date/),
    desc: (() => { const i = find(/(description|details|narrative|merchant|particular|reference|transaction)/); return i; })(),
    amount: find(/^amount|amount \(|^value/),
    debit: find(/(debit|withdraw|money out|paid out)/),
    credit: find(/(credit|deposit|money in|paid in)/),
  };
}
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
export function parseDateAny(s, order = 'dmy') {
  s = String(s || '').trim();
  let m;
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) return iso(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})[-/ .]([A-Za-z]{3})[A-Za-z]*[-/ .,]+(\d{2,4})/))) return iso(yr(+m[3]), MONTHS[m[2].toLowerCase()], +m[1]);
  if ((m = s.match(/^([A-Za-z]{3})[A-Za-z]*[ .-](\d{1,2}),?[ .-](\d{2,4})/))) return iso(yr(+m[3]), MONTHS[m[1].toLowerCase()], +m[2]);
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))) return order === 'mdy' ? iso(yr(+m[3]), +m[1], +m[2]) : iso(yr(+m[3]), +m[2], +m[1]);
  return null;
  function yr(y) { return y < 100 ? 2000 + y : y; }
  function iso(y, mo, d) { if (!y || !mo || !d || mo > 12 || d > 31) return null; return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`; }
}
export const parseMoney = s => { if (s == null) return null; let t = String(s).trim(); if (!t) return null; const neg = /^\(.*\)$/.test(t) || /-/.test(t) || /\bdr\b/i.test(t); t = t.replace(/[^\d.]/g, ''); if (!t) return null; const v = parseFloat(t); return isNaN(v) ? null : (neg ? -v : v); };

// Turn statement rows into review-inbox items (with duplicate hints).
export function statementToInbox(rows, map, accountId, { dateOrder = 'dmy', flip = false } = {}) {
  const items = [];
  const existing = all('transactions').filter(t => t.accountId === accountId);
  for (const r of rows) {
    const date = parseDateAny(r[map.date], dateOrder);
    if (!date) continue;
    let amt = null;
    if (map.amount >= 0) amt = parseMoney(r[map.amount]);
    else {
      const d = parseMoney(r[map.debit]), c = parseMoney(r[map.credit]);
      if (d) amt = -Math.abs(d); else if (c) amt = Math.abs(c);
    }
    if (amt == null || amt === 0) continue;
    if (flip) amt = -amt;
    const desc = String(r[map.desc] ?? '').replace(/\s+/g, ' ').trim();
    const type = amt < 0 ? 'expense' : 'income';
    const amount = Math.abs(amt);
    const dup = existing.find(t => Math.abs((t.amount || 0) - amount) < 0.005 && Math.abs(new Date(t.date) - new Date(date)) <= 2 * 864e5 && (t.type === type || t.type === 'transfer'));
    const rule = matchRule(desc);
    items.push({ id: 'csv_' + uid(), at: Date.now(), source: 'csv', app: 'Statement', title: '', text: desc, status: dup ? 'dismissed' : 'new', dupOf: dup?.id || null,
      parsed: { amount, currency: accCur(accountId), type, merchant: rule?.rename || desc }, accountId, date, categoryId: rule?.categoryId || null });
  }
  return items;
}

// ================= Export =================
const csvCell = v => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export function transactionRows() {
  const accName = id => (get('accounts', id) || raw('accounts', id))?.name || '';
  const catName = id => { const c = get('categories', id) || raw('categories', id); if (!c) return ''; return c.name; };
  const parentName = id => { const c = topCat(id); return c ? c.name : ''; };
  const splitCount = new Map(); for (const t of all('transactions')) if (t.splitId) splitCount.set(t.splitId, (splitCount.get(t.splitId) || 0) + 1);
  return all('transactions').sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))).map(t => {
    const c = get('categories', t.categoryId) || raw('categories', t.categoryId);
    return {
      Date: t.date, Time: t.time || '', Type: { expense: 'Expense', income: 'Income', transfer: 'Transfer', adjust: 'Balance update' }[t.type] || t.type,
      Account: accName(t.accountId), 'To account': t.toAccountId ? accName(t.toAccountId) : '',
      Category: c ? (c.parentId ? parentName(t.categoryId) : c.name) : '', Subcategory: c?.parentId ? catName(t.categoryId) : '',
      Description: t.note || '', Details: t.details || '',
      Amount: (t.type === 'expense' || t.type === 'transfer' ? -1 : 1) * (t.amount || 0), Currency: accCur(t.accountId),
      [`Amount (${mainCur()})`]: Math.round((t.type === 'expense' || t.type === 'transfer' ? -1 : 1) * txMain(t) * 100) / 100,
      'Original amount': t.origAmount ?? '', 'Original currency': t.origCurrency || '',
      Split: t.splitId ? `Part ${(t.splitIdx ?? 0) + 1} of ${splitCount.get(t.splitId)}` : '',
    };
  });
}
export function toCSV(rows) {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  return '﻿' + [cols.map(csvCell).join(','), ...rows.map(r => cols.map(c => csvCell(r[c])).join(','))].join('\r\n');
}

export function exportSheets() {
  const b = balances();
  const accounts = all('accounts').map(a => ({ Name: a.name, Type: ACCOUNT_TYPES[a.type]?.label || a.type, Currency: a.currency, Balance: Math.round((b[a.id] || 0) * 100) / 100, Archived: a.archived ? 'Yes' : '' }));
  const categories = all('categories').map(c => ({ Name: c.name, Emoji: c.emoji || '', Type: c.type, Parent: c.parentId ? (get('categories', c.parentId)?.name || '') : '' }));
  const budgets = all('budgets').map(x => ({ Category: x.categoryId ? (get('categories', x.categoryId)?.name || '') : 'All spending', 'Monthly amount': x.amount, Currency: mainCur() }));
  const goals = all('goals').map(g => ({ Goal: g.name, Target: g.target, Deadline: g.deadline || '', Saved: goalSaved(g) }));
  return [
    { name: 'Transactions', rows: transactionRows() },
    { name: 'Accounts', rows: accounts },
    { name: 'Categories', rows: categories },
    { name: 'Budgets', rows: budgets },
    { name: 'Goals', rows: goals },
  ];
}
export function goalSaved(g) {
  if (g.accountId) { const a = get('accounts', g.accountId); if (a) return (balances()[a.id] || 0) * (a.currency === mainCur() ? 1 : (get('currencies', a.currency)?.rate || 1)); }
  return all('goalEntries').filter(e => e.goalId === g.id).reduce((s, e) => s + (Number(e.amount) || 0), 0);
}

// ---- Minimal XLSX writer (stored zip, no dependencies) ----
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = buf => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function zip(files) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true);
    parts.push(new Uint8Array(lh.buffer), name, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const csize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, csize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}
const xmlEsc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const colName = i => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
function sheetXML(rows) {
  const cols = rows.length ? Object.keys(rows[0]) : ['(empty)'];
  const widths = cols.map(c => Math.min(48, Math.max(c.length, ...rows.slice(0, 300).map(r => String(r[c] ?? '').length)) + 2));
  const cell = (v, r, c, header) => {
    const ref = colName(c) + r;
    if (header) return `<c r="${ref}" t="inlineStr" s="1"><is><t>${xmlEsc(v)}</t></is></c>`;
    if (typeof v === 'number' && isFinite(v)) return `<c r="${ref}" s="3"><v>${v}</v></c>`;
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) { const d = (Date.UTC(+v.slice(0, 4), +v.slice(5, 7) - 1, +v.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 864e5; return `<c r="${ref}" s="2"><v>${d}</v></c>`; }
    if (v === '' || v == null) return '';
    return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
  };
  let x = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>`;
  widths.forEach((w, i) => { x += `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`; });
  x += `</cols><sheetData><row r="1">${cols.map((c, i) => cell(c, 1, i, true)).join('')}</row>`;
  rows.forEach((r, ri) => { x += `<row r="${ri + 2}">${cols.map((c, ci) => cell(r[c], ri + 2, ci)).join('')}</row>`; });
  x += `</sheetData>${rows.length ? `<autoFilter ref="A1:${colName(cols.length - 1)}${rows.length + 1}"/>` : ''}</worksheet>`;
  return x;
}
export function buildXLSX(sheets) {
  const files = [];
  files.push({ name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` });
  files.push({ name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` });
  files.push({ name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xmlEsc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` });
  files.push({ name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` });
  files.push({ name: 'xl/styles.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/><numFmt numFmtId="165" formatCode="#,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf xfId="0"/><xf xfId="0" fontId="1" applyFont="1"/><xf xfId="0" numFmtId="164" applyNumberFormat="1"/><xf xfId="0" numFmtId="165" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>` });
  sheets.forEach((s, i) => files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXML(s.rows) }));
  const blob = zip(files);
  return new Blob([blob], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

// ================= Full backup =================
export function backupJSON() { return JSON.stringify({ app: 'Tally', exportedAt: new Date().toISOString(), db: S.db }); }
export function restoreBackup(text, mode = 'merge') {
  let o; try { o = JSON.parse(text); } catch { throw new Error('This file is not a Tally backup.'); }
  const db = o.db || o;
  if (!db || !db.settings || !db.transactions) throw new Error('This file is not a Tally backup.');
  for (const c of COLLS) db[c] ||= {};
  if (mode === 'replace') {
    // Mark everything that isn't in the backup as deleted, so other devices follow too.
    const now = Date.now();
    for (const c of COLLS) for (const id of Object.keys(S.db[c])) if (!db[c][id]) { db[c][id] = { ...S.db[c][id], deleted: true, updatedAt: now }; }
    for (const c of COLLS) for (const r of Object.values(db[c])) r.updatedAt = Math.max(r.updatedAt || 0, now);
    db.settings.updatedAt = now;
    S.db = db;
  } else {
    S.db = mergeDB(S.db, db).db;
  }
  changed({ coll: '*' });
}

export function download(name, blobOrText, type = 'text/plain') {
  const blob = blobOrText instanceof Blob ? blobOrText : new Blob([blobOrText], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
export const stamp = () => today();
