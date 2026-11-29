// Export Tally's data as a Money Manager (Realbyte) backup.
// Uses one of your own Money Manager backups as a template, so every table, setting and index
// Money Manager expects is there. Accounts, categories, currencies and transactions are rebuilt
// from Tally; everything else (photos, tags, app settings) is copied unchanged.
import { readSQLite } from './sqlite.js';
import { writeSQLite, decodeRecord, affinity, applyAffinity, indexColumns } from './sqlitew.js';
import { S, all, raw, normName, splitEmoji, mainCur, rateOf, txMain, accCur } from './core.js';

const TYPE_GROUP = { cash: '11', bank: '1', credit: '2', savings: '4', loan: '5', ewallet: '6', other: '7', investment: '8' };
const GROUP_TYPE = { '11': 'cash', '1': 'bank', '2': 'credit', '3': 'bank', '4': 'savings', '5': 'loan', '6': 'ewallet', '7': 'other', '8': 'investment', '9': 'loan', '10': 'other' };
const newUid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); }));
// Money Manager writes amounts the way Java prints doubles: "13600.0", "7080.33".
const jnum = x => { const v = Math.round(x * 1e8) / 1e8; return Number.isInteger(v) ? v.toFixed(1) : String(v); };
const close = (a, b) => Math.abs(Number(a) - Number(b)) < 1e-6;
const pad = n => String(n).padStart(2, '0');
const localDT = ms => { const d = new Date(ms); return [`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, `${pad(d.getHours())}:${pad(d.getMinutes())}`]; };
// If a rebuilt row says the same thing as the original, keep the original's exact text and timestamps.
const val = v => (v && typeof v === 'object' && 'real' in v ? v.real : v);
const same = (a, b) => { a = val(a); b = val(b); if (a == null || a === '') return b == null || b === ''; if (typeof a === 'number' || typeof b === 'number') return close(a, b); return String(a).trim() === String(b).trim(); };
function keepOriginal(r, base, stamps) {
  if (!base) return r;
  for (const k of Object.keys(r)) if (!stamps.includes(k) && same(r[k], base[k])) r[k] = base[k];
  if (Object.keys(r).every(k => stamps.includes(k) || r[k] === base[k])) for (const k of stamps) if (k in base) r[k] = base[k];
  return r;
}
const maxOf = (rows, k) => rows.reduce((m, r) => Math.max(m, Number(r[k]) || 0), 0);

export function exportMoneyManager(buffer) {
  const db = readSQLite(buffer);
  for (const t of ['INOUTCOME', 'ASSETS', 'ZCATEGORY', 'CURRENCY']) if (!db.tableNames.includes(t)) throw new Error("That file isn't a Money Manager backup. Pick a backup made by Money Manager itself.");
  const now = Date.now();

  // ---------- Currencies ----------
  const curRows = db.rows('CURRENCY').map(r => ({ ...r }));
  const mainRow = curRows.find(c => Number(c.IS_MAIN_CURRENCY) === 1 && !Number(c.IS_DEL));
  const mmMain = mainRow?.ISO || mainCur();
  const toMM = v => (mmMain === mainCur() ? v : v / rateOf(mmMain)); // Tally main currency → Money Manager main currency
  const cuid = code => `${mmMain}_${code}`;
  const usedCodes = new Set([...all('accounts').map(a => a.currency), ...all('transactions').map(t => t.origCurrency).filter(Boolean), ...all('currencies').map(c => c.code)]);
  let curId = maxOf(curRows, 'ID'), curOrder = maxOf(curRows, 'ORDER_SEQ');
  for (const code of usedCodes) {
    const r = curRows.find(x => x.ISO === code && !Number(x.IS_DEL));
    if (r) { if (!Number(r.IS_MAIN_CURRENCY) && mmMain === mainCur() && rateOf(code) && !close(r.RATE, rateOf(code))) { r.RATE = rateOf(code); r.MODIFY_DATE = now; } continue; }
    curRows.push({ ID: ++curId, uid: cuid(code), NAME: code, ISO: code, MAIN_ISO: mmMain, IS_DEL: 0, ORDER_SEQ: ++curOrder, RATE: code === mmMain ? 1 : toMM(rateOf(code)), SYMBOL: code, INSERT_TYPE: 'I', SYMBOL_POSITION: 'P', IS_MAIN_CURRENCY: 0, IS_SHOW: 1, MODIFY_DATE: now, DECIMAL_POINT: code === 'JPY' || code === 'KRW' ? 0 : 2, isSynced: 0, syncTime: null, syncVersion: null });
  }

  // ---------- Accounts ----------
  const aRows = db.rows('ASSETS');
  const aByUid = new Map(aRows.map(r => [String(r.uid), r]));
  const accUid = {}, assetsOut = [], usedA = new Set();
  let aId = maxOf(aRows, 'ID');
  const accounts = all('accounts').sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  accounts.forEach((a, i) => {
    let base = a.id.startsWith('mma_') ? aByUid.get(a.id.slice(4)) : null;
    if (!base) base = aRows.find(r => !usedA.has(String(r.uid)) && normName(String(r.NIC_NAME || '')) === normName(a.name));
    if (base) usedA.add(String(base.uid));
    const r = base ? { ...base } : { ID: ++aId, CARD_DAY_FIN: '1', CARD_DAY_PAY: '1', ZDATA: '0', ZDATA1: '', ZDATA2: '0', IS_TRANS_EXPENSE: 0, IS_CARD_AUTO_PAY: 0, APP_PACKAGE: null, APP_NAME: null, SMS_TEL: '', SMS_STRING: '', CARD_USAGE_HURDLE_TYPE: 1, CARD_USAGE_HURDLE_START_DATE: null, CARD_USAGE_HURDLE_AMOUNT: 0, uid: newUid(), cardAssetUid: '', isSynced: 0, syncTime: null, syncVersion: null };
    r.NIC_NAME = a.name; r.ORDERSEQ = i + 1; r.currencyUid = cuid(a.currency); r.ZDATA1 = a.note || (base?.ZDATA1 ?? '');
    r.groupUid = base && GROUP_TYPE[String(base.groupUid)] === a.type ? base.groupUid : TYPE_GROUP[a.type] || '7';
    if (a.type === 'credit') { r.CARD_DAY_FIN = String(a.statementDay || 1); r.CARD_DAY_PAY = String(a.dueDay || 1); }
    r.A_UTIME = a.updatedAt || now;
    keepOriginal(r, base, ['A_UTIME']);
    accUid[a.id] = String(r.uid);
    assetsOut.push(r);
  });

  // ---------- Categories ----------
  const cRows = db.rows('ZCATEGORY');
  const cByUid = new Map(cRows.map(r => [String(r.uid), { ...r }]));
  const catUid = {}, usedC = new Set();
  let cId = maxOf(cRows, 'ID'), cNum = cRows.reduce((m, r) => (/^\d+$/.test(r.uid) ? Math.max(m, +r.uid) : m), 0);
  const liveTx = all('transactions');
  const usedCatIds = new Set(liveTx.map(t => t.categoryId).filter(Boolean));
  const tallyCats = Object.values(S.db.categories || {}).filter(c => !c.deleted || usedCatIds.has(c.id))
    .sort((a, b) => (a.parentId ? 1 : 0) - (b.parentId ? 1 : 0) || (a.order ?? 0) - (b.order ?? 0));
  for (const c of tallyCats) {
    const parentUid = c.parentId ? catUid[c.parentId] || '0' : '0';
    const type = c.type === 'income' ? 0 : 1;
    let base = c.id.startsWith('mmc_') ? cByUid.get(c.id.slice(4)) : null;
    if (!base) base = [...cByUid.values()].find(r => !usedC.has(String(r.uid)) && Number(r.TYPE) === type && String(r.pUid || '0') === parentUid && normName(String(r.NAME || '')) === normName(c.name));
    const r = base || { ID: ++cId, uid: String(++cNum), STATUS: 0, isSynced: 0, syncTime: null, syncVersion: 0 };
    usedC.add(String(r.uid));
    const order = c.type === 'income' && (c.order ?? 0) >= 1000 ? c.order - 1000 : c.order ?? 0;
    const was = base ? splitEmoji(String(base.NAME || '')) : null;
    const sameName = was && was.name === c.name && (was.emoji === (c.emoji || '') || (!was.emoji && c.emoji === '🏷️'));
    const baseCopy = base ? { ...base } : null;
    Object.assign(r, { NAME: sameName ? base.NAME : c.emoji ? `${c.emoji} ${c.name}` : c.name, TYPE: type, pUid: parentUid === '0' && base && ['', '0', null].includes(base.pUid) ? base.pUid : parentUid, ORDERSEQ: order, C_IS_DEL: c.deleted ? 1 : base ? base.C_IS_DEL : null, C_UTIME: c.updatedAt || now });
    keepOriginal(r, baseCopy, ['C_UTIME']);
    cByUid.set(String(r.uid), r);
    catUid[c.id] = String(r.uid);
  }
  // Money Manager categories that Tally imported and you've since deleted
  for (const [u, r] of cByUid) { const t = raw('categories', 'mmc_' + u); if (t?.deleted && !usedC.has(u)) r.C_IS_DEL = 1; }
  const catsOut = [...cByUid.values()];

  // ---------- Transactions ----------
  const iRows = db.rows('INOUTCOME');
  const iByUid = new Map(iRows.map(r => [String(r.uid), r]));
  const inByTrans = new Map(iRows.filter(r => String(r.DO_TYPE) === '4' && r.txUidTrans).map(r => [String(r.txUidTrans), r]));
  let aid = maxOf(iRows, 'AID');
  const blank = { CARDDIVIDMONTH: '0', ctgUid: '', toAssetUid: '', wtime: null, paid: null, txUidTrans: '', ZDATA: '', SMS_RDATE: '', ASSET_NIC: null, CATEGORY_NAME: null, cardDivideUid: '', CARD_DIVIDE_MONTH_STR: '', MARK: 0, txUidFee: null, SMS_ORIGIN: null, SMS_PARSE_CONTENT: null, IS_DEL: 0, lat: null, lng: null, gstd: null, isSynced: 0, syncTime: null, syncVersion: 0 };
  const txOut = [], seen = new Set();
  const mk = base => { const r = base && !seen.has(String(base.uid)) ? { ...base } : { ...blank, AID: ++aid, uid: newUid() }; seen.add(String(r.uid)); return r; };
  const money = (r, k, v) => { if (!(r[k] != null && close(r[k], v))) r[k] = jnum(v); };
  const when = (r, t) => {
    const [d0, tm] = r.ZDATE ? localDT(Number(r.ZDATE)) : [];
    const d = r.WDATE ? String(r.WDATE).slice(0, 10) : d0;
    if (!(d === t.date && tm === (t.time || tm))) r.ZDATE = String(new Date(`${t.date}T${t.time || '12:00'}:00`).getTime());
    r.WDATE = t.date; r.UTIME = t.updatedAt || now; r.IS_DEL = 0;
  };
  let skipped = 0;
  for (const t of liveTx.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')))) {
    const asset = accUid[t.accountId];
    if (!asset || !t.date) { skipped++; continue; }
    const base = t.id.startsWith('mm_') ? iByUid.get(t.id.slice(3)) : null;
    const r = mk(base);
    const amtAcc = Math.abs(Number(t.amount) || 0), inMain = toMM(Math.abs(txMain(t)));
    const enteredCur = t.origCurrency || accCur(t.accountId), entered = t.origCurrency ? Math.abs(Number(t.origAmount) || 0) : amtAcc;
    when(r, t);
    r.assetUid = asset; r.currencyUid = cuid(enteredCur); r.AMOUNT_ACCOUNT = { real: amtAcc };
    money(r, 'ZMONEY', inMain); money(r, 'IN_ZMONEY', entered);
    if (t.details) r.ZDATA = t.details;
    if (t.type === 'expense' || t.type === 'income') {
      Object.assign(r, { DO_TYPE: t.type === 'income' ? '0' : '1', ctgUid: catUid[t.categoryId] || '', toAssetUid: '', txUidTrans: '', ZCONTENT: t.note || '' });
    } else if (t.type === 'adjust') {
      const up = Number(t.amount) >= 0;
      const keep = base && ((up && ['0', '7'].includes(String(base.DO_TYPE))) || (!up && ['1', '8'].includes(String(base.DO_TYPE))));
      r.DO_TYPE = keep ? String(base.DO_TYPE) : up ? '7' : '8';
      if (!keep) r.ctgUid = '-4';
      const generic = /^(value update|balance correction|balance check)$/i.test(t.note || '');
      r.ZCONTENT = generic ? (base ? base.ZCONTENT : 'Difference') : t.note;
      r.toAssetUid = ''; r.txUidTrans = '';
    } else if (t.type === 'transfer') {
      const to = accUid[t.toAccountId];
      if (!to) { skipped++; seen.delete(String(r.uid)); continue; }
      const link = base?.txUidTrans || newUid();
      Object.assign(r, { DO_TYPE: '3', ctgUid: '', toAssetUid: to, txUidTrans: link, ZCONTENT: t.note || '' });
      const inBase = base ? inByTrans.get(String(base.txUidTrans)) : null;
      const q = mk(inBase);
      const toAmt = Math.abs(Number(t.toAmount ?? t.amount) || 0), toCur = accCur(t.toAccountId);
      when(q, t);
      Object.assign(q, { DO_TYPE: '4', assetUid: to, toAssetUid: asset, txUidTrans: link, ctgUid: '', ZCONTENT: t.note || '', currencyUid: cuid(toCur), AMOUNT_ACCOUNT: { real: toAmt } });
      money(q, 'ZMONEY', inMain); money(q, 'IN_ZMONEY', toAmt);
      txOut.push(keepOriginal(q, inBase && String(inBase.uid) === String(q.uid) ? inBase : null, ['UTIME']));
    } else { skipped++; seen.delete(String(r.uid)); continue; }
    txOut.push(keepOriginal(r, base && String(base.uid) === String(r.uid) ? base : null, ['UTIME']));
  }
  // Starting balances on accounts created in Tally become a balance adjustment, as Money Manager does it.
  for (const a of accounts) if (Number(a.opening)) {
    const first = liveTx.filter(t => t.accountId === a.id).map(t => t.date).sort()[0] || new Date().toISOString().slice(0, 10);
    const r = mk(null), up = a.opening > 0;
    when(r, { date: first, time: '00:00', updatedAt: a.updatedAt });
    Object.assign(r, { DO_TYPE: up ? '7' : '8', ctgUid: '-4', assetUid: accUid[a.id], currencyUid: cuid(a.currency), AMOUNT_ACCOUNT: { real: Math.abs(a.opening) }, ZCONTENT: 'Difference' });
    money(r, 'ZMONEY', toMM(Math.abs(a.opening) * rateOf(a.currency))); money(r, 'IN_ZMONEY', Math.abs(a.opening));
    txOut.push(r);
  }

  // ---------- Assemble ----------
  const rebuilt = { CURRENCY: curRows, ASSETS: assetsOut, ZCATEGORY: catsOut, INOUTCOME: txOut };
  const seqMax = { CURRENCY: maxOf(curRows, 'ID'), ASSETS: maxOf(assetsOut, 'ID'), ZCATEGORY: maxOf(catsOut, 'ID') };
  const seqRows = db.rows('sqlite_sequence').map(r => ({ ...r, seq: seqMax[r.name] != null ? Math.max(Number(r.seq) || 0, seqMax[r.name]) : r.seq }));

  const tableRows = {}; // name -> [{rowid, values | data}]
  const toRows = (name, objs) => {
    const cols = db.columns(name), ipk = cols.findIndex(c => c.ipk);
    let auto = 0;
    return objs.map(o => {
      const rowid = ipk >= 0 ? Number(o[cols[ipk].name]) : ++auto;
      return { rowid, values: cols.map((c, i) => (i === ipk ? null : applyAffinity(o[c.name] ?? null, affinity(c.type)))) };
    }).sort((a, b) => a.rowid - b.rowid);
  };
  for (const m of db.master) if (m.type === 'table') {
    if (rebuilt[m.name]) tableRows[m.name] = toRows(m.name, rebuilt[m.name]);
    else if (m.name === 'sqlite_sequence') tableRows[m.name] = seqRows.map((r, i) => ({ rowid: i + 1, values: [r.name, r.seq] }));
    else tableRows[m.name] = db.rawRows(m.name).map(r => ({ rowid: Number(r.rowid), data: r.data }));
  }
  const objects = db.master.map(m => {
    if (m.type === 'table') return { ...m, rows: tableRows[m.name] || [] };
    if (m.type === 'index' && m.sql) {
      const cols = db.columns(m.tbl_name), names = indexColumns(m.sql);
      const pos = names.map(n => cols.findIndex(c => c.name.toLowerCase() === n.toLowerCase()));
      const keys = (tableRows[m.tbl_name] || []).map(r => {
        const v = r.values || decodeRecord(r.data);
        return [...pos.map(p => (p < 0 ? null : cols[p].ipk ? r.rowid : v[p] ?? null)), r.rowid];
      });
      return { ...m, keys };
    }
    return { ...m }; // triggers / views: schema only
  });
  const bytes = writeSQLite({ objects, userVersion: db.header.userVersion, appId: db.header.appId, schemaCookie: (db.header.schemaCookie || 0) + 1 });
  return { bytes, counts: { accounts: assetsOut.length, categories: catsOut.filter(c => !Number(c.C_IS_DEL)).length, transactions: txOut.length, skipped } };
}
