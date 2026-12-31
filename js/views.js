// Main screens: Calendar (day / month / year), Stats, Goals, Accounts, the transaction form, review inbox and search.
import {
  S, all, get, raw, put, del, undelete, changed, settings, uid, persistDevice, ACCOUNT_TYPES, KIND_LABEL, today, nowTime, thisMonth, addMonths, daysInMonth,
  monthLabel, dayLabel, parseYMD, addDays, advanceDate, mainCur, rateOf, fmt, round, accCur, txMain, txs, balances, netWorth, monthTx, totals,
  topCat, categoryBreakdown, catsOf, accountsSorted, matchRule, ymd, curDecimals, fmtShort,
} from './core.js';
import { esc, icon, actions, openSheet, closeSheet, toast, confirmDialog, $, $$ , hasBannerHere } from './ui.js';
import { editCategory, openCategoryManager } from './cats.js';
import { goalSaved, statementToInbox } from './io.js';

export const UI = { route: 'daily', month: thisMonth(), selDay: today(), dailyMode: 'calendar', statsType: 'expense', statsPeriod: 'month', statsView: 'list', showArchived: false };
let rerender = () => {};
export const setRerender = fn => { rerender = fn; };
export const rerenderView = () => rerender();

// ---------- small helpers ----------
const accName = id => (get('accounts', id) || raw('accounts', id))?.name || 'Deleted account';
export const catOf = id => get('categories', id) || raw('categories', id);
export function catLabel(c) {
  if (!c) return 'Uncategorised';
  if (c.parentId) { const p = catOf(c.parentId); return p ? `${p.name} › ${c.name}` : c.name; }
  return c.name;
}
export const catEmoji = c => (c?.emoji || (c?.parentId && catOf(c.parentId)?.emoji) || '🏷️');
const signed = t => t.type === 'expense' ? -t.amount : t.amount;

// Split transactions are stored as one record per category sharing a splitId, so stats and budgets
// count each part. Lists show them back as one entry.
export function groupSplits(list) {
  const out = [], seen = new Map();
  for (const t of list) {
    if (!t.splitId) { out.push(t); continue; }
    let g = seen.get(t.splitId);
    if (!g) { g = { ...t, amount: 0, origAmount: t.origCurrency ? 0 : undefined, _parts: [] }; seen.set(t.splitId, g); out.push(g); }
    g._parts.push(t);
    g.amount = round(g.amount + (Number(t.amount) || 0), accCur(t.accountId));
    if (t.origCurrency) g.origAmount = round(g.origAmount + (Number(t.origAmount) || 0), t.origCurrency);
  }
  for (const g of seen.values()) { g._parts.sort((a, b) => (a.splitIdx ?? 0) - (b.splitIdx ?? 0)); g.id = g._parts[0].id; if (g._parts.length === 1) delete g._parts; }
  return out;
}
export const splitPartsOf = t => (t?.splitId ? txs().filter(x => x.splitId === t.splitId).sort((a, b) => (a.splitIdx ?? 0) - (b.splitIdx ?? 0)) : []);

export function txRow(t, { showDate = false } = {}) {
  const cur = accCur(t.accountId);
  let ico, title, sub, amt, cls = t.type;
  if (t._parts) {
    const names = [...new Set(t._parts.map(p => topCat(p.categoryId)?.name || 'Uncategorised'))];
    ico = `<span class="ico split">${esc(catEmoji(catOf(t._parts[0].categoryId)))}<i>${t._parts.length}</i></span>`;
    title = t.note || 'Split';
    sub = [names.slice(0, 3).join(' + ') + (names.length > 3 ? ' …' : ''), accName(t.accountId)].join(' · ');
    amt = fmt(signed(t), cur, { sign: true });
    cls = t.type === 'expense' ? 'exp' : 'inc';
  } else if (t.type === 'transfer') {
    ico = `<span class="ico t">${icon('arrows')}</span>`;
    title = t.note || 'Transfer';
    sub = `${accName(t.accountId)} → ${accName(t.toAccountId)}`;
    amt = fmt(t.amount, cur);
  } else if (t.type === 'adjust') {
    const inv = (get('accounts', t.accountId)?.type) === 'investment';
    ico = `<span class="ico adj">${inv ? '📈' : '⚖️'}</span>`;
    title = t.note || (inv ? 'Value update' : 'Balance correction');
    sub = accName(t.accountId);
    amt = fmt(t.amount, cur, { sign: true });
  } else {
    const c = catOf(t.categoryId);
    ico = `<span class="ico">${esc(catEmoji(c))}</span>`;
    title = t.note || catLabel(c);
    sub = [t.note ? catLabel(c) : '', t.splitId ? 'part of a split' : '', accName(t.accountId)].filter(Boolean).join(' · ');
    amt = fmt(signed(t), cur, { sign: true });
    cls = t.type === 'expense' ? 'exp' : 'inc';
  }
  if (showDate) sub = dayLabel(t.date, { day: 'numeric', month: 'short', year: 'numeric' }) + ' · ' + sub;
  const orig = t.origCurrency ? `<div class="orig num">${fmt(t.origAmount, t.origCurrency)}</div>` : '';
  const sched = t._scheduled ? ' style="opacity:.6"' : '';
  return `<li><button class="tx" ${t._scheduled ? `data-act="editRecurring" data-id="${esc(t.recurringId)}"` : `data-act="editTx" data-id="${esc(t.id)}"`}${sched}>${ico}
    <div class="main-l"><div class="title">${esc(title)}${t._parts ? ' <span class="pill">Split</span>' : ''}${t._scheduled ? ' <span class="pill">Scheduled</span>' : t.recurringId ? ` <span class="muted" title="Repeats">${icon('repeat', 'tiny')}</span>` : ''}</div><div class="sub">${esc(sub)}</div></div>
    <div class="right"><div class="amt num ${cls}">${amt}</div>${orig}</div></button></li>`;
}

function monthNav(mk, act = 'month') {
  return `<div class="monthnav"><button class="iconbtn" data-act="${act}" data-d="-1" aria-label="Previous month">${icon('chevL')}</button>
    <button class="label" data-act="${act}" data-d="0" title="Go to this month">${esc(monthLabel(mk))}</button>
    <button class="iconbtn" data-act="${act}" data-d="1" aria-label="Next month">${icon('chevR')}</button></div>`;
}
actions.month = el => {
  const d = +el.dataset.d;
  if (calScale() === 'year') return;
  // In the Month view the arrows move a whole year.
  UI.month = d === 0 ? thisMonth() : addMonths(UI.month, calScale() === 'month' ? d * 12 : d);
  UI.selDay = UI.month === thisMonth() ? today() : UI.month + '-01';
  rerender();
};

// Upcoming recurring occurrences inside a month (not yet created)
function scheduledIn(mk) {
  const out = [];
  const end = `${mk}-${String(daysInMonth(mk)).padStart(2, '0')}`;
  for (const r of all('recurring')) {
    if (r.paused || !r.nextDate) continue;
    let d = r.nextDate, g = 0;
    while (d <= end && (!r.endDate || d <= r.endDate) && g++ < 60) {
      if (d.startsWith(mk) && d > today()) out.push({ ...r.template, id: 'sched_' + r.id + d, date: d, _scheduled: true, recurringId: r.id });
      d = advanceDate(d, r.freq, r.interval || 1, r.anchorDay);
    }
  }
  return out;
}

// ================= DAILY =================
// The Calendar tab zooms between Day (a month of days), Month (a year of months) and Year (all years).
export const calScale = () => UI.calScale || S.device.calScale || 'day';
actions.calScale = el => { UI.calScale = S.device.calScale = el.dataset.s; persistDevice(); rerender(); };
const scaleSwitch = () => `<div class="seg sm scaleseg" role="group" aria-label="Zoom">${[['day', 'Day'], ['month', 'Month'], ['year', 'Year']].map(([k, l]) => `<button data-act="calScale" data-s="${k}" aria-pressed="${calScale() === k}">${l}</button>`).join('')}</div>`;
const sumsHTML = tot => `<div class="sums"><div class="sum"><div class="k">Income</div><div class="v num inc">${fmt(tot.income)}</div></div>
      <div class="sum"><div class="k">Spent</div><div class="v num exp">${fmt(tot.expense)}</div></div>
      <div class="sum"><div class="k">Left over</div><div class="v num">${fmt(tot.net)}</div></div></div>`;
// Same row layout in Day, Month and Year (invisible spacers where a view has no button),
// so switching views never makes the header jump.
const SPACER = '<span class="iconbtn spacer" aria-hidden="true"></span>';
function calBanner(nav, tot, extra = '') {
  const t = settings().theme;
  // The laptop and phone banners are set as CSS variables by applyTheme; CSS picks one by screen width.
  return `<section class="banner ${hasBannerHere() ? 'img' : ''}">
    <div class="row bannerrow">${nav}<span class="grow"></span>${scaleSwitch()}${extra || SPACER}</div>${sumsHTML(tot)}</section>`;
}

export function viewDaily() {
  if (calScale() === 'month') return viewMonths();
  if (calScale() === 'year') return viewYears();
  const mk = UI.month, list = monthTx(mk), tot = totals(list);
  const t = settings().theme;
  const byDay = {};
  for (const x of list) {
    const d = (byDay[x.date] ||= { inc: 0, exp: 0, n: 0 });
    if (x.type === 'expense') d.exp += txMain(x); else if (x.type === 'income') d.inc += txMain(x);
    d.n++;
  }
  const sched = scheduledIn(mk);
  const schedDays = new Set(sched.map(s => s.date));
  const banner = calBanner(monthNav(mk), tot, `<button class="iconbtn" data-act="dailyMode" data-m="${UI.dailyMode === 'calendar' ? 'list' : 'calendar'}" aria-label="Show this month as a ${UI.dailyMode === 'calendar' ? 'list' : 'calendar'}" data-tip="${UI.dailyMode === 'calendar' ? 'Show as a list' : 'Show as a calendar'}">${icon(UI.dailyMode === 'calendar' ? 'list' : 'calendar')}</button>`);

  if (!txs().length) {
    return banner + `<div class="card empty"><div class="big">🗓️</div><b>Nothing logged yet</b><p>Tap + to add your first expense, or import your old Money Manager data.</p>
      <div class="row" style="justify-content:center"><button class="btn primary" data-act="newTx">${icon('plus')} Add a transaction</button><button class="btn" data-act="go" data-r="settings/import">Import data</button></div></div>`;
  }

  if (UI.dailyMode === 'list') {
    const days = [...new Set([...list.map(x => x.date), ...sched.map(s => s.date)])].sort().reverse();
    if (!days.length) return banner + `<div class="card empty"><div class="big">🌤️</div><b>No transactions in ${esc(monthLabel(mk, { month: 'long' }))}</b><p>Entries you add for this month will show here.</p><button class="btn primary" data-act="newTx">${icon('plus')} Add one</button></div>`;
    return banner + `<div class="daily">${days.map(d => dayGroup(d, [...list, ...sched])).join('')}</div>`;
  }

  // Calendar
  const ws = settings().weekStart ?? 1;
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const head = Array.from({ length: 7 }, (_, i) => { const di = (i + ws) % 7; return `<div class="${di === 0 || di === 6 ? 'we' : ''}">${names[di]}</div>`; }).join('');
  const first = parseYMD(mk + '-01').getDay();
  const lead = (first - ws + 7) % 7;
  const n = daysInMonth(mk);
  const maxExp = Math.max(1, ...Object.values(byDay).map(d => d.exp));
  const td = today();
  let cells = '';
  for (let i = 0; i < lead; i++) cells += '<div class="day blank"></div>';
  for (let d = 1; d <= n; d++) {
    const ds = `${mk}-${String(d).padStart(2, '0')}`;
    const b = byDay[ds];
    const heat = b && b.exp ? Math.round(6 + 36 * Math.sqrt(b.exp / maxExp)) : 0;
    const label = `${dayLabel(ds, { weekday: 'long', day: 'numeric', month: 'long' })}${b ? `: spent ${fmt(b.exp)}, income ${fmt(b.inc)}` : ''}`;
    cells += `<button class="day ${ds === td ? 'today' : ''} ${ds > td ? 'future' : ''}" style="--heat:${heat}%" data-act="selDay" data-d="${ds}" aria-pressed="${ds === UI.selDay}" aria-label="${esc(label)}">
      <span class="d">${d}</span>${schedDays.has(ds) ? '<span class="dot" title="Scheduled"></span>' : ''}
      <span>${b?.inc ? `<div class="a inc num"><span class="hide-desk">${fmtShort(b.inc)}</span><span class="hide-mob">${fmt(b.inc, mainCur(), { compact: b.inc >= 1000 })}</span></div>` : ''}${b?.exp ? `<div class="a exp num"><span class="hide-desk">${fmtShort(b.exp)}</span><span class="hide-mob">${fmt(b.exp, mainCur(), { compact: b.exp >= 1000 })}</span></div>` : ''}</span></button>`;
  }
  const sel = UI.selDay.startsWith(mk) ? UI.selDay : mk + '-01';
  const dayList = [...list, ...sched].filter(x => x.date === sel);
  const panel = `<section class="card daypanel"><div class="daypanel-scroll">${dayList.length ? dayGroup(sel, dayList, true) : `<div class="dayhead"><span>${esc(dayLabel(sel, { weekday: 'long', day: 'numeric', month: 'long' }))}</span></div>
    <div class="empty"><b>No entries</b><p>${sel > td ? 'Nothing scheduled for this day.' : 'A quiet day.'}</p></div>`}</div>
    <div class="daypanel-foot"><button class="btn block" data-act="newTx" data-date="${sel}">${icon('plus')} Add on ${esc(dayLabel(sel, { day: 'numeric', month: 'short' }))}</button></div></section>`;
  const weeks = Math.ceil((lead + n) / 7);
  return banner + `<div class="daily cal-mode"><section class="card cal"><div class="cal-head">${head}</div><div class="cal-grid" style="--weeks:${weeks}">${cells}</div>
    <div class="heat-key"><span>Less spent</span><i style="background:color-mix(in srgb,var(--expense) 8%,var(--surface-2))"></i><i style="background:color-mix(in srgb,var(--expense) 24%,var(--surface-2))"></i><i style="background:color-mix(in srgb,var(--expense) 42%,var(--surface-2))"></i><span>More</span></div></section>${panel}</div>`;
}
// ---------- Month view: the 12 months of a year ----------
const amtLines = (inc, exp) => `<span>${inc ? `<div class="a inc num"><span class="hide-desk">${fmtShort(inc)}</span><span class="hide-mob">${fmt(inc, mainCur(), { compact: inc >= 10000 })}</span></div>` : ''}${exp ? `<div class="a exp num"><span class="hide-desk">${fmtShort(exp)}</span><span class="hide-mob">${fmt(exp, mainCur(), { compact: exp >= 10000 })}</span></div>` : ''}</span>`;
const heatOf = (v, max) => (v ? Math.round(6 + 36 * Math.sqrt(v / max)) : 0);
function topCats(list, n = 5) {
  const m = {};
  for (const t of list) if (t.type === 'expense') { const c = topCat(t.categoryId); const k = c?.id || '_none'; m[k] = (m[k] || 0) + txMain(t); }
  const total = Object.values(m).reduce((a, b) => a + b, 0);
  const rows = Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, n);
  if (!rows.length) return '';
  return `<div class="panelsec"><div class="small muted panelh">Top spending</div>${rows.map(([k, v]) => { const c = k === '_none' ? null : catOf(k); return `<div class="toprow"><span class="ico">${esc(c ? catEmoji(c) : '❔')}</span><span class="nm">${esc(c ? c.name : 'Uncategorised')}</span><span class="track"><span class="fill" style="width:${(v / rows[0][1]) * 100}%"></span></span><span class="num">${fmt(v)}</span><span class="small muted num pct">${Math.round((v / total) * 100)}%</span></div>`; }).join('')}</div>`;
}
const sumRow = (label, tt, max, act) => `<button class="sumrow" ${act}><span class="nm">${label}</span><span class="track"><span class="fill" style="width:${max ? (tt.expense / max) * 100 : 0}%"></span></span><span class="num inc">${tt.income ? fmt(tt.income) : ''}</span><span class="num exp">${tt.expense ? fmt(-tt.expense) : ''}</span></button>`;

function viewMonths() {
  const y = UI.month.slice(0, 4), cur = thisMonth();
  const months = Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`);
  const tots = months.map(m => totals(monthTx(m)));
  const yearTot = tots.reduce((a, t) => ({ income: a.income + t.income, expense: a.expense + t.expense, net: a.net + t.net }), { income: 0, expense: 0, net: 0 });
  const nav = `<div class="monthnav"><button class="iconbtn" data-act="month" data-d="-1" aria-label="Previous year">${icon('chevL')}</button><button class="label" data-act="month" data-d="0" title="Go to this year">${y}</button><button class="iconbtn" data-act="month" data-d="1" aria-label="Next year">${icon('chevR')}</button></div>`;
  const banner = calBanner(nav, yearTot);
  const sel = UI.selMonth?.startsWith(y) ? UI.selMonth : cur.startsWith(y) ? cur : `${y}-01`;
  const max = Math.max(1, ...tots.map(t => t.expense));
  const cells = months.map((m, i) => `<button class="day mcell ${m === cur ? 'today' : ''} ${m > cur ? 'future' : ''}" style="--heat:${heatOf(tots[i].expense, max)}%" data-act="selMonth" data-m="${m}" aria-pressed="${m === sel}" aria-label="${esc(monthLabel(m, { month: 'long', year: 'numeric' }))}: spent ${esc(fmt(tots[i].expense))}, income ${esc(fmt(tots[i].income))}">
      <span class="d">${esc(monthLabel(m, { month: 'short' }))}</span>${amtLines(tots[i].income, tots[i].expense)}</button>`).join('');
  return banner + `<div class="daily cal-mode"><section class="card cal"><div class="cal-grid months">${cells}</div>
    <div class="heat-key"><span>Less spent</span><i style="background:color-mix(in srgb,var(--expense) 8%,var(--surface-2))"></i><i style="background:color-mix(in srgb,var(--expense) 24%,var(--surface-2))"></i><i style="background:color-mix(in srgb,var(--expense) 42%,var(--surface-2))"></i><span>More</span></div></section>${monthPanel(sel)}</div>`;
}
function monthPanel(mk) {
  const list = monthTx(mk), tt = totals(list), n = daysInMonth(mk);
  // Weeks of the month (by your week start), like a statement summary.
  const ws = settings().weekStart ?? 1, weeks = [];
  let start = 1;
  for (let d = 1; d <= n; d++) {
    const wd = parseYMD(`${mk}-${String(d).padStart(2, '0')}`).getDay();
    const last = d === n || (wd + 1) % 7 === ws;
    if (last) { weeks.push([start, d]); start = d + 1; }
  }
  const wt = weeks.map(([a, b]) => totals(list.filter(t => { const d = +t.date.slice(8); return d >= a && d <= b; })));
  const wmax = Math.max(1, ...wt.map(t => t.expense));
  const label = ([a, b]) => `${a === b ? a : `${a}–${b}`} ${esc(monthLabel(mk, { month: 'short' }))}`;
  return `<section class="card daypanel"><div class="daypanel-scroll">
    <div class="dayhead"><span>${esc(monthLabel(mk, { month: 'long', year: 'numeric' }))}</span><span class="small num">${tt.income ? `<span class="inc">${fmt(tt.income)}</span>` : ''} ${tt.expense ? `<span class="exp">${fmt(-tt.expense)}</span>` : ''}</span></div>
    ${list.length ? `<div class="panelsec"><div class="small muted panelh">By week</div>${weeks.map((w, i) => sumRow(label(w), wt[i], wmax, `data-act="openWeek" data-m="${mk}" data-d="${w[0]}"`)).join('')}</div>${topCats(list)}`
      : `<div class="empty"><b>No entries</b><p>${mk > thisMonth() ? 'This month is still ahead.' : 'Nothing was logged this month.'}</p></div>`}</div>
    <div class="daypanel-foot"><button class="btn block" data-act="openMonth" data-m="${mk}">${icon('calendar')} See the days of ${esc(monthLabel(mk, { month: 'long' }))}</button></div></section>`;
}
actions.selMonth = el => { UI.selMonth = el.dataset.m; rerender(); };
actions.openMonth = el => { UI.month = el.dataset.m; UI.selDay = el.dataset.m === thisMonth() ? today() : el.dataset.m + '-01'; UI.calScale = S.device.calScale = 'day'; persistDevice(); rerender(); };
actions.openWeek = el => { UI.month = el.dataset.m; UI.selDay = `${el.dataset.m}-${String(el.dataset.d).padStart(2, '0')}`; UI.calScale = S.device.calScale = 'day'; persistDevice(); rerender(); };

// ---------- Year view: every year you have entries for ----------
function viewYears() {
  const every = txs(), cy = +today().slice(0, 4);
  const first = every.reduce((m, t) => (t.date && +t.date.slice(0, 4) < m ? +t.date.slice(0, 4) : m), cy);
  const last = every.reduce((m, t) => (t.date && +t.date.slice(0, 4) > m ? +t.date.slice(0, 4) : m), cy);
  const years = []; for (let y = first; y <= last; y++) years.push(String(y));
  const yt = years.map(y => totals(every.filter(t => t.date?.startsWith(y))));
  const allTot = yt.reduce((a, t) => ({ income: a.income + t.income, expense: a.expense + t.expense, net: a.net + t.net }), { income: 0, expense: 0, net: 0 });
  const banner = calBanner(`<div class="monthnav">${SPACER}<span class="label">${years.length > 1 ? `${years[0]}–${years[years.length - 1]}` : years[0]}</span>${SPACER}</div>`, allTot);
  const sel = years.includes(UI.selYear) ? UI.selYear : String(cy);
  const max = Math.max(1, ...yt.map(t => t.expense));
  const cols = Math.min(4, years.length);
  // Each year carries a small month-by-month spending chart, on one shared scale so years compare fairly.
  const monthSpend = years.map(y => Array.from({ length: 12 }, (_, i) => totals(monthTx(`${y}-${String(i + 1).padStart(2, '0')}`)).expense));
  const mmax = Math.max(1, ...monthSpend.flat());
  const ML = 'JFMAMJJASOND';
  const cells = years.map((y, i) => `<button class="day mcell ycell ${+y === cy ? 'today' : ''} ${+y > cy ? 'future' : ''}" data-act="selYear" data-y="${y}" aria-pressed="${y === sel}" aria-label="${y}: spent ${esc(fmt(yt[i].expense))}, income ${esc(fmt(yt[i].income))}">
      <span class="d">${y}</span>
      <span class="spark" aria-hidden="true">${monthSpend[i].map((v, m) => `<span><i style="height:${v ? Math.max(3, (v / mmax) * 100) : 0}%"></i><b>${ML[m]}</b></span>`).join('')}</span>
      <span class="ytot"><span><span class="k">Income</span><span class="num inc">${fmt(yt[i].income)}</span></span><span><span class="k">Spent</span><span class="num exp">${fmt(yt[i].expense)}</span></span><span><span class="k">Left over</span><span class="num">${fmt(yt[i].net)}</span></span></span></button>`).join('');
  return banner + `<div class="daily cal-mode"><section class="card cal"><div class="cal-grid years" style="--cols:${cols};--weeks:${Math.ceil(years.length / cols)}">${cells}</div></section>${yearPanel(sel)}</div>`;
}
function yearPanel(y) {
  const months = Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`);
  const list = txs().filter(t => t.date?.startsWith(y)), tt = totals(list);
  const mt = months.map(m => totals(monthTx(m)));
  const max = Math.max(1, ...mt.map(t => t.expense));
  const live = months.filter((m, i) => mt[i].income || mt[i].expense).length;
  return `<section class="card daypanel"><div class="daypanel-scroll">
    <div class="dayhead"><span>${y}</span><span class="small num">${tt.income ? `<span class="inc">${fmt(tt.income)}</span>` : ''} ${tt.expense ? `<span class="exp">${fmt(-tt.expense)}</span>` : ''}</span></div>
    ${list.length ? `<div class="panelsec"><div class="small muted panelh">By month${live ? ` · average spending ${fmt(tt.expense / live)} a month` : ''}</div>${months.map((m, i) => sumRow(esc(monthLabel(m, { month: 'short' })), mt[i], max, `data-act="openYearMonth" data-m="${m}"`)).join('')}</div>${topCats(list)}`
      : `<div class="empty"><b>No entries in ${y}</b></div>`}</div>
    <div class="daypanel-foot"><button class="btn block" data-act="openYear" data-y="${y}">${icon('calendar')} See the months of ${y}</button></div></section>`;
}
actions.selYear = el => { UI.selYear = el.dataset.y; rerender(); };
actions.openYear = el => { const y = el.dataset.y; UI.month = y === thisMonth().slice(0, 4) ? thisMonth() : `${y}-01`; UI.selMonth = UI.month; UI.calScale = S.device.calScale = 'month'; persistDevice(); rerender(); };
actions.openYearMonth = el => { UI.month = el.dataset.m; UI.selMonth = el.dataset.m; UI.calScale = S.device.calScale = 'month'; persistDevice(); rerender(); };

function dayGroup(d, list, inPanel = false) {
  const items = list.filter(x => x.date === d).sort((a, b) => (b.time || '').localeCompare(a.time || ''));
  const tt = totals(items.filter(x => !x._scheduled));
  const inner = `<div class="dayhead"><span>${esc(dayLabel(d, { weekday: inPanel ? 'long' : 'short', day: 'numeric', month: inPanel ? 'long' : 'short' }))}</span>
    <span class="small num">${tt.income ? `<span class="inc">${fmt(tt.income)}</span>` : ''} ${tt.expense ? `<span class="exp">${fmt(-tt.expense)}</span>` : ''}</span></div>
    <ul class="txlist">${groupSplits(items).map(x => txRow(x)).join('')}</ul>`;
  return inPanel ? inner : `<section class="card daygroup">${inner}</section>`;
}
actions.selDay = el => { UI.selDay = el.dataset.d; rerender(); };
actions.dailyMode = el => { UI.dailyMode = el.dataset.m; rerender(); };

// ================= ACCOUNTS / NET WORTH =================
export function viewAccounts() {
  const nw = netWorth(), b = balances();
  const months = Array.from({ length: 12 }, (_, i) => addMonths(thisMonth(), i - 11));
  const series = months.map(m => netWorth(m === thisMonth() ? today() : `${m}-${String(daysInMonth(m)).padStart(2, '0')}`).total);
  const accs = accountsSorted(UI.showArchived);
  const nArch = all('accounts').filter(a => a.archived).length;
  const groups = { spend: [], invest: [], liability: [] };
  for (const a of accs) groups[ACCOUNT_TYPES[a.type]?.kind || 'spend'].push(a);
  const groupHTML = Object.entries(groups).filter(([, l]) => l.length).map(([k, l]) => {
    const sum = l.filter(a => !a.excludeFromTotals).reduce((s, a) => s + (b[a.id] || 0) * rateOf(a.currency), 0);
    return `<section class="card"><div class="grouphead"><span>${KIND_LABEL[k]}</span><span class="num ${sum < 0 ? 'exp' : ''}">${fmt(sum)}</span></div>
      ${l.map(a => { const v = b[a.id] || 0; const due = a.type === 'credit' && a.dueDay ? nextDay(a.dueDay) : null;
        return `<button class="accrow" data-act="openAccount" data-id="${esc(a.id)}"><span class="ico">${esc(a.emoji || ACCOUNT_TYPES[a.type]?.emoji || '🏦')}</span>
        <div class="grow"><div style="font-weight:600">${esc(a.name)}${a.archived ? ' <span class="pill">Archived</span>' : ''}</div><div class="small muted">${esc(ACCOUNT_TYPES[a.type]?.label || '')}${due && v < 0 ? ` · pay by ${esc(dayLabel(due, { day: 'numeric', month: 'short' }))}` : ''}${a.excludeFromTotals ? ' · not in totals' : ''}</div></div>
        <div style="text-align:right"><div class="num" style="font-weight:700">${fmt(v, a.currency)}</div>${a.currency !== mainCur() ? `<div class="small muted num">≈ ${fmt(v * rateOf(a.currency))}</div>` : ''}</div></button>`; }).join('')}</section>`;
  }).join('');
  return `<section class="card networth"><div class="muted small">Net worth</div><div class="big num">${fmt(nw.total)}</div>
      <div class="split"><div><div class="k">Cash & bank</div><div class="v num">${fmt(nw.spend)}</div></div><div><div class="k">Investments</div><div class="v num">${fmt(nw.invest)}</div></div><div><div class="k">Cards & loans</div><div class="v num ${nw.liability < 0 ? 'exp' : ''}">${fmt(nw.liability)}</div></div></div>
      ${(() => { const g = settings().nwGoal; if (!g?.target) return `<button class="nwgoal-mini" data-act="go" data-r="goals">🏔️ <span class="grow">Set a net worth goal</span>${icon('chevR')}</button>`; const p = Math.max(0, Math.min(1, nw.total / g.target)); return `<button class="nwgoal-mini" data-act="go" data-r="goals"><span>🏔️</span><span class="grow"><span class="small">Goal ${esc(fmt(g.target))}${g.date ? ' by ' + esc(monthLabel(g.date, { month: 'short', year: 'numeric' })) : ''} · <b>${Math.round(p * 100)}%</b></span><span class="meter thin"><span class="fill" style="width:${p * 100}%"></span></span></span>${icon('chevR')}</button>`; })()}
      <div class="line-chart" style="margin-top:14px">${lineChart(months, series)}</div>
      <div class="small muted">Foreign balances use today's rates. Update investment values from each account.</div></section>
    ${balanceCheckNudge()}
    <div class="acchead"><h2>Accounts</h2><span class="grow"></span>
      <button class="btn sm" data-act="balanceCheck" aria-label="Check balances">⚖️ <span class="hide-mob">Check balances</span><span class="hide-desk">Check</span></button>
      <button class="btn sm primary" data-act="newAccount">${icon('plus')} Add</button></div>
    <div class="stack">${groupHTML || '<div class="card empty"><b>No accounts yet</b></div>'}</div>
    ${nArch ? `<div class="archlink"><button class="btn ghost sm" data-act="toggleArchived">🗄️ ${UI.showArchived ? 'Hide archived accounts' : `Show ${nArch} archived account${nArch === 1 ? '' : 's'}`}</button></div>` : ''}`;
}
// ---------- Monthly balance check ----------
// Compare Tally's balance with what the bank shows, and fix any gap with a balance correction
// (which never counts as income or spending). Investments use "Update value" instead.
const checkable = () => accountsSorted().filter(a => ACCOUNT_TYPES[a.type]?.kind !== 'invest' && a.type !== 'investment');
const monthStart = () => thisMonth() + '-01';
export const checksDue = () => checkable().filter(a => !a.lastChecked || a.lastChecked < addDays(monthStart(), -7));
function balanceCheckNudge() {
  const due = checksDue();
  if (!due.length || settings().balanceReminder === false || S.device.balCheckSnooze === thisMonth()) return '';
  const never = due.filter(a => !a.lastChecked).length;
  return `<section class="card pad checknudge"><div class="cn-top"><span class="e">⚖️</span><div class="grow"><b>Monthly balance check</b>
    <div class="small muted">${due.length} account${due.length === 1 ? '' : 's'} ${never === due.length ? "haven't been checked yet" : 'not checked recently'}. Compare with your bank apps so small gaps don't build up. It takes about a minute.</div></div></div>
    <div class="cn-actions"><button class="btn sm" data-act="snoozeCheck">Remind me next month</button><button class="btn sm primary" data-act="balanceCheck">Check now</button></div></section>`;
}
actions.snoozeCheck = () => { S.device.balCheckSnooze = thisMonth(); persistDevice(); rerender(); toast("OK, I'll remind you next month"); };
actions.balanceCheck = () => openBalanceCheck();
export function openBalanceCheck() {
  const accs = checkable();
  if (!accs.length) { toast('Add a bank, cash or card account first'); return; }
  const lastEnd = addDays(monthStart(), -1);
  let asOf = today();
  const owes = a => ACCOUNT_TYPES[a.type]?.kind === 'liability';
  // Cards and loans: people read "amount owed" as a positive number, Tally stores it as negative.
  const shown = (a, bal) => (owes(a) ? -bal : bal);
  const rows = () => {
    const b = balances(asOf);
    return accs.map(a => {
      const bal = b[a.id] || 0;
      return `<div class="checkrow" data-id="${esc(a.id)}"><span class="ico">${esc(a.emoji || ACCOUNT_TYPES[a.type]?.emoji || '🏦')}</span>
        <div class="grow" style="min-width:0"><div style="font-weight:600">${esc(a.name)}</div>
          <div class="small muted">Tally: <b class="num">${fmt(shown(a, bal), a.currency)}</b>${owes(a) ? ' owed' : ''} · ${a.lastChecked ? `checked ${esc(dayLabel(a.lastChecked, { day: 'numeric', month: 'short' }))}` : 'never checked'}</div>
          <div class="small num diff" data-diff></div></div>
        <div class="checkin"><input class="input num" inputmode="decimal" placeholder="${owes(a) ? 'Owed' : 'Bank shows'}" data-bank data-bal="${bal}" aria-label="${esc(a.name)}: ${owes(a) ? 'amount owed' : 'balance'} in your bank app">
        <button type="button" class="btn sm" data-match title="The bank shows the same as Tally">✓ Same</button></div></div>`;
    }).join('');
  };
  const el = openSheet({
    title: 'Monthly balance check', wide: true,
    body: `<p class="small muted" style="margin-top:0">Open each bank or card app and type the balance it shows. If it doesn't match, Tally adds a <b>balance correction</b> for the difference. Corrections never count as spending or income. Leave a box empty to skip that account.</p>
      <div class="field"><span class="lab">Balances as of</span><div class="chips"><button type="button" class="chip" data-asof="${today()}" aria-pressed="true">Today</button><button type="button" class="chip" data-asof="${lastEnd}">End of ${esc(monthLabel(lastEnd.slice(0, 7), { month: 'long' }))} (from a statement)</button></div></div>
      <div class="card flat" id="chk-rows">${rows()}</div>`,
    foot: `<button class="btn" data-close2>Cancel</button><button class="btn primary" data-save>Save check</button>`,
  });
  const diffOf = row => {
    const a = get('accounts', row.dataset.id), inp = $('[data-bank]', row), v = evalAmount(inp.value);
    if (inp.value.trim() === '' || isNaN(v)) return null;
    return round((owes(a) ? -v : v) - Number(inp.dataset.bal), a.currency);
  };
  const paint = () => $$('.checkrow', el).forEach(row => {
    const a = get('accounts', row.dataset.id), d = diffOf(row), out = $('[data-diff]', row);
    if (d == null) { out.textContent = ''; out.className = 'small num diff'; return; }
    out.textContent = Math.abs(d) < 0.005 ? '✓ Matches' : `Off by ${fmt(owes(a) ? -d : d, a.currency, { sign: true })}. A correction will fix it.`;
    out.className = 'small num diff ' + (Math.abs(d) < 0.005 ? 'ok' : 'bad');
  });
  el.addEventListener('input', e => { if (e.target.matches('[data-bank]')) paint(); });
  el.addEventListener('click', e => {
    const m = e.target.closest('[data-match]');
    if (m) { const row = m.closest('.checkrow'), a = get('accounts', row.dataset.id), inp = $('[data-bank]', row); inp.value = round(shown(a, Number(inp.dataset.bal)), a.currency); paint(); return; }
    const c = e.target.closest('[data-asof]');
    if (c) {
      const typed = {}; $$('.checkrow', el).forEach(r => { typed[r.dataset.id] = $('[data-bank]', r).value; });
      asOf = c.dataset.asof; $$('[data-asof]', el).forEach(x => x.setAttribute('aria-pressed', x === c));
      $('#chk-rows', el).innerHTML = rows();
      $$('.checkrow', el).forEach(r => { $('[data-bank]', r).value = typed[r.dataset.id] || ''; });
      paint(); return;
    }
    if (e.target.closest('[data-close2]')) closeSheet();
  });
  el.querySelector('[data-save]').onclick = () => {
    let checked = 0; const fixes = [];
    for (const row of $$('.checkrow', el)) {
      const d = diffOf(row); if (d == null) continue;
      const a = get('accounts', row.dataset.id); checked++;
      if (Math.abs(d) >= 0.005) {
        put('transactions', { type: 'adjust', accountId: a.id, amount: d, date: asOf, time: asOf < today() ? '23:59' : nowTime(), note: 'Balance check', source: 'check' }, { silent: true });
        fixes.push(`${a.name} ${fmt(d, a.currency, { sign: true })}`);
      }
      if (!a.lastChecked || asOf > a.lastChecked) put('accounts', { ...a, lastChecked: asOf }, { silent: true });
    }
    if (!checked) { toast('Type at least one balance, or tap ✓ Same'); return; }
    changed({ coll: 'transactions' });
    closeSheet();
    toast(fixes.length ? `Checked ${checked} account${checked === 1 ? '' : 's'} · corrected ${fixes.join(', ')}` : `Checked ${checked} account${checked === 1 ? '' : 's'} · everything matches ✓`, { timeout: 7000 });
  };
}

function nextDay(day) {
  const t = parseYMD(today());
  let d = new Date(t.getFullYear(), t.getMonth(), Math.min(day, daysInMonth(ymd(t).slice(0, 7))));
  if (d < t) { const n = new Date(t.getFullYear(), t.getMonth() + 1, 1); d = new Date(n.getFullYear(), n.getMonth(), Math.min(day, daysInMonth(ymd(n).slice(0, 7)))); }
  return ymd(d);
}
function lineChart(months, vals) {
  const W = 600, H = 140, top = 8;
  const min = Math.min(...vals, 0), max = Math.max(...vals, 1);
  const x = i => (i * W) / (vals.length - 1);
  const y = v => top + (H - top) * (1 - (v - min) / (max - min || 1));
  const pts = vals.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  let s = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Net worth over the last 12 months"><polygon class="ar" points="0,${H} ${pts} ${W},${H}"/><polyline class="ln" vector-effect="non-scaling-stroke" points="${pts}"/>`;
  months.forEach((m, i) => { const w = W / (vals.length - 1); s += `<rect x="${x(i) - w / 2}" y="0" width="${w}" height="${H}" fill="transparent" data-tip="${esc(monthLabel(m, { month: 'short', year: 'numeric' }))}: ${esc(fmt(vals[i]))}"/>`; });
  s += '</svg><div class="xlabels">';
  months.forEach((m, i) => { s += `<span>${i % 3 === 2 || i === months.length - 1 ? esc(monthLabel(m, { month: 'short' })) : ''}</span>`; });
  return s + '</div>';
}
actions.toggleArchived = () => { UI.showArchived = !UI.showArchived; rerender(); };
actions.newAccount = () => accountForm();
actions.openAccount = el => openAccount(el.dataset.id);
export function openAccount(id) {
  const a = get('accounts', id); if (!a) return;
  const bal = balances()[id] || 0;
  const list = groupSplits(txs().filter(t => t.accountId === id || t.toAccountId === id).sort((x, y) => (y.date + y.time).localeCompare(x.date + x.time)));
  const inv = a.type === 'investment';
  const el = openSheet({
    title: a.name, wide: true,
    body: `<div class="muted small">${esc(ACCOUNT_TYPES[a.type]?.label)} · ${esc(a.currency)}</div><div style="font-size:30px;font-weight:800" class="num">${fmt(bal, a.currency)}</div>
      ${a.currency !== mainCur() ? `<div class="muted num">≈ ${fmt(bal * rateOf(a.currency))}</div>` : ''}${a.note ? `<p class="small muted">${esc(a.note)}</p>` : ''}
      <div class="accacts"><button class="btn primary" data-a="bal">${inv ? '📈 Update value' : '⚖️ Update balance'}</button><button class="btn" data-a="xfer">${icon('arrows')} Transfer</button><button class="btn" data-a="edit">${icon('edit')} Edit</button>
        <span class="grow"></span><button class="btn ghost" data-a="arch">🗄️ ${a.archived ? 'Unarchive' : 'Archive'}</button><button class="btn ghost danger" data-a="del">${icon('trash')} Delete</button></div>
      ${inv ? '<div class="callout small" style="margin-bottom:14px">Investment accounts are tracked by value. When you check MooMoo, Webull or IBKR, tap Update value and enter what it shows. The change is recorded as a value update, so it never counts as income or spending.</div>' : ''}
      <h3>Activity</h3>${list.length ? `<div class="card" style="box-shadow:none;border:1px solid var(--line)"><ul class="txlist">${list.slice(0, 60).map(t => txRow(t, { showDate: true })).join('')}</ul></div>${list.length > 60 ? `<p class="small muted">Showing the latest 60 of ${list.length}.</p>` : ''}` : '<p class="small muted">No activity yet.</p>'}`,
  });
  el.addEventListener('click', e => {
    const k = e.target.closest('[data-a]')?.dataset.a; if (!k) return;
    closeSheet();
    setTimeout(() => {
      if (k === 'bal') balanceForm(a); if (k === 'edit') accountForm(a); if (k === 'xfer') openTxForm({ type: 'transfer', accountId: a.id });
      if (k === 'del') deleteAccountFlow(a);
      if (k === 'arch') { const on = !a.archived; put('accounts', { ...a, archived: on }); toast(on ? `${a.name} archived. It's hidden from the list and pickers, history kept.` : `${a.name} is back in your accounts`, { action: 'Undo', onAction: () => put('accounts', { ...a }) }); }
    }, 50);
  });
}
function balanceForm(a) {
  const bal = balances()[a.id] || 0, inv = a.type === 'investment';
  const el = openSheet({
    title: inv ? `Update ${a.name} value` : `Update ${a.name} balance`,
    body: `<p class="small muted" style="margin-top:0">Tally shows <b class="num">${fmt(bal, a.currency)}</b>. Enter what ${inv ? 'the broker app' : 'your bank app'} shows now, and Tally records the difference.</p>
      <div class="amount-box"><input id="b-amt" inputmode="decimal" value="${round(bal, a.currency)}" autofocus aria-label="New balance"><span class="muted">${esc(a.currency)}</span></div>
      <div class="hint num" id="b-diff"></div>
      <label class="field"><span class="lab">As of</span><input class="input" type="date" id="b-date" value="${today()}"></label>`,
    foot: `<button class="btn primary block" data-save>Save</button>`,
  });
  const inp = $('#b-amt', el), diffEl = $('#b-diff', el);
  const upd = () => { const v = parseFloat(inp.value.replace(/,/g, '')); const d = isNaN(v) ? 0 : v - bal; diffEl.textContent = d ? `Change: ${fmt(d, a.currency, { sign: true })}` : 'No change'; diffEl.className = 'hint num ' + (d > 0 ? 'ok' : d < 0 ? 'bad' : ''); };
  inp.oninput = upd; upd(); inp.select();
  el.querySelector('[data-save]').onclick = () => {
    const v = parseFloat(inp.value.replace(/,/g, ''));
    if (isNaN(v)) { toast('Enter the current balance'); return; }
    const d = round(v - bal, a.currency);
    if (!d) { closeSheet(); toast('Balance already matches'); return; }
    const asOf = $('#b-date', el).value || today();
    put('transactions', { type: 'adjust', accountId: a.id, amount: d, date: asOf, time: nowTime(), note: inv ? 'Value update' : 'Balance correction', source: 'manual' }, { silent: true });
    if (!inv && (!a.lastChecked || asOf > a.lastChecked)) put('accounts', { ...a, lastChecked: asOf }, { silent: true });
    changed({ coll: 'transactions' });
    closeSheet();
    toast(`${a.name} is now ${fmt(v, a.currency)}`);
  };
}
export function accountForm(a = null, onSaved) {
  const f = a ? { ...a } : { name: '', type: 'bank', currency: mainCur(), opening: 0, emoji: '' };
  const curs = all('currencies').map(c => c.code).sort();
  if (!curs.includes(f.currency)) curs.push(f.currency);
  const used = a && txs().some(t => t.accountId === a.id || t.toAccountId === a.id);
  const el = openSheet({
    title: a ? 'Edit account' : 'Add account',
    body: `<label class="field"><span class="lab">Name</span><input class="input" id="a-name" value="${esc(f.name)}" placeholder="e.g. DBS Multiplier" autofocus></label>
      <div class="two"><label class="field"><span class="lab">Type</span><select class="input" id="a-type">${Object.entries(ACCOUNT_TYPES).map(([k, v]) => `<option value="${k}" ${f.type === k ? 'selected' : ''}>${v.emoji} ${v.label}</option>`).join('')}</select></label>
      <label class="field"><span class="lab">Currency</span><select class="input" id="a-cur" ${used ? 'disabled title="Currency can\'t change once an account has entries"' : ''}>${curs.map(c => `<option ${c === f.currency ? 'selected' : ''}>${c}</option>`).join('')}</select></label></div>
      <div class="two"><label class="field"><span class="lab">Starting balance</span><input class="input" id="a-open" inputmode="decimal" value="${esc(f.opening || 0)}"><span class="hint">Balance before your first entry here.</span></label>
      <label class="field"><span class="lab">Icon (optional)</span><input class="input" id="a-emoji" value="${esc(f.emoji || '')}" placeholder="${ACCOUNT_TYPES[f.type]?.emoji}"></label></div>
      <div id="a-card" ${f.type === 'credit' ? '' : 'hidden'} class="two"><label class="field"><span class="lab">Statement day</span><input class="input" id="a-stmt" type="number" min="1" max="31" value="${esc(f.statementDay || 1)}"></label>
      <label class="field"><span class="lab">Payment due day</span><input class="input" id="a-due" type="number" min="1" max="31" value="${esc(f.dueDay || 1)}"></label></div>
      <label class="field"><span class="lab">Note</span><input class="input" id="a-note" value="${esc(f.note || '')}" placeholder="Optional"></label>
      <label class="switch"><input type="checkbox" id="a-excl" ${f.excludeFromTotals ? 'checked' : ''}> Leave out of net worth</label>
      ${a ? `<label class="switch"><input type="checkbox" id="a-arch" ${f.archived ? 'checked' : ''}> Archived (hidden from pickers, history kept)</label>` : ''}`,
    foot: `${a ? `<button class="btn danger" data-dela>${icon('trash')} Delete</button>` : ''}<button class="btn primary" data-save>${a ? 'Save changes' : 'Add account'}</button>`,
  });
  $('#a-type', el).onchange = e => { $('#a-card', el).hidden = e.target.value !== 'credit'; };
  el.querySelector('[data-save]').onclick = () => {
    const name = $('#a-name', el).value.trim();
    if (!name) { toast('Give the account a name'); $('#a-name', el).focus(); return; }
    const type = $('#a-type', el).value;
    const rec = { ...(a || {}), name, type, currency: $('#a-cur', el).value, opening: parseFloat($('#a-open', el).value.replace(/,/g, '')) || 0, emoji: $('#a-emoji', el).value.trim(), note: $('#a-note', el).value.trim(), excludeFromTotals: $('#a-excl', el).checked, archived: a ? $('#a-arch', el).checked : false, order: a?.order ?? all('accounts').length };
    if (type === 'credit') { rec.statementDay = +$('#a-stmt', el).value || 1; rec.dueDay = +$('#a-due', el).value || 1; }
    const saved = put('accounts', rec);
    closeSheet();
    toast(a ? 'Account saved' : `Added ${name}`);
    onSaved?.(saved);
  };
  el.querySelector('[data-dela]')?.addEventListener('click', () => { closeSheet(); deleteAccountFlow(a); });
}

// Delete an account: archive it (keeps history) or remove it together with its entries. Both can be undone.
function deleteAccountFlow(a) {
  const own = txs().filter(t => t.accountId === a.id || t.toAccountId === a.id);
  const transfers = own.filter(t => t.type === 'transfer').length;
  if (!own.length) {
    confirmDialog({ title: `Delete ${a.name}?`, message: 'It has no entries, so nothing else changes.' }).then(ok => {
      if (!ok) return;
      del('accounts', a.id); cleanupAccountRefs(a.id);
      toast(`${a.name} deleted`, { action: 'Undo', onAction: () => undelete('accounts', a.id) });
    });
    return;
  }
  const el = openSheet({
    title: `Delete ${a.name}?`,
    body: `<p style="margin-top:0">${a.name} has <b>${own.length}</b> entr${own.length === 1 ? 'y' : 'ies'}${transfers ? `, including ${transfers} transfer${transfers === 1 ? '' : 's'} with other accounts` : ''}.</p>
      <button class="choice" data-mode="archive"><span class="e">🗄️</span><span class="grow"><div class="t">Archive it</div><div class="small muted">Hidden from pickers and the account list. Its history, balance and net worth share stay as they are. You can unarchive it any time.</div></span></button>
      <button class="choice danger-choice" data-mode="delete"><span class="e">🗑️</span><span class="grow"><div class="t">Delete it and its ${own.length} entries</div><div class="small muted">Removes the account and everything logged in it${transfers ? '. Transfers to or from other accounts are removed too, which changes those balances' : ''}.</div></span></button>`,
  });
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-mode]'); if (!b) return;
    closeSheet();
    if (b.dataset.mode === 'archive') { put('accounts', { ...a, archived: true }); toast(`${a.name} archived`, { action: 'Undo', onAction: () => put('accounts', { ...a, archived: false }) }); return; }
    for (const t of own) del('transactions', t.id, { silent: true });
    del('accounts', a.id); cleanupAccountRefs(a.id);
    toast(`Deleted ${a.name} and ${own.length} entries`, { action: 'Undo', timeout: 8000, onAction: () => { for (const t of own) undelete('transactions', t.id); undelete('accounts', a.id); } });
  });
}
function cleanupAccountRefs(id) {
  if (S.device.lastAccount === id) S.device.lastAccount = null;
  for (const g of all('goals')) if (g.accountId === id) put('goals', { ...g, accountId: null }, { silent: true });
  for (const r of all('rules')) if (r.accountId === id) put('rules', { ...r, accountId: null }, { silent: true });
  for (const m of all('appMap')) if (m.accountId === id) put('appMap', { ...m, accountId: null }, { silent: true });
  changed({ coll: 'accounts' });
}

// ================= TRANSACTION FORM =================
actions.newTx = el => openTxForm({ date: el?.dataset?.date });
actions.editTx = el => { const t = get('transactions', el.dataset.id); if (t) openTxForm({ tx: t }); };

export function openTxForm({ tx = null, date, type, accountId, prefill = null, onSaved } = {}) {
  const lastAcc = S.device.lastAccount && get('accounts', S.device.lastAccount) ? S.device.lastAccount : accountsSorted()[0]?.id;
  // Editing any part of a split opens the whole split.
  const splitParts = tx?.splitId ? splitPartsOf(tx) : null;
  if (splitParts?.length) {
    const p0 = splitParts[0];
    tx = { ...p0, amount: round(splitParts.reduce((s, p) => s + (Number(p.amount) || 0), 0), accCur(p0.accountId)) };
    if (p0.origCurrency) tx.origAmount = round(splitParts.reduce((s, p) => s + (Number(p.origAmount) || 0), 0), p0.origCurrency);
  }
  const f = tx ? { ...tx } : { type: type || 'expense', amount: '', accountId: accountId || lastAcc, toAccountId: '', categoryId: null, note: '', details: '', date: date || (UI.selDay && UI.route === 'daily' ? UI.selDay : today()), time: nowTime(), ...(prefill || {}) };
  if (f.type === 'transfer' && !f.toAccountId) f.toAccountId = accountsSorted().find(a => a.id !== f.accountId)?.id || '';
  f.enterCur = f.origCurrency || accCur(f.accountId);
  f.enterAmount = f.origCurrency ? f.origAmount : f.amount;
  f.repeat = 'none';
  if (splitParts && splitParts.length > 1) f.split = splitParts.map(p => ({ categoryId: p.categoryId, amount: String(p.origCurrency ? p.origAmount : p.amount) }));
  else if (!Array.isArray(f.split) || f.split.length < 2) f.split = null;
  let catTouched = !!f.categoryId;
  const notes = [...new Set(txs().filter(t => t.note).sort((a, b) => b.date.localeCompare(a.date)).map(t => t.note))].slice(0, 300);

  // Quick-fill chips: descriptions you use most, with the category and account you last used for them.
  const recentFor = type => {
    const since = addDays(today(), -150), m = new Map();
    for (const t of txs()) if (t.type === type && t.note && t.date >= since) { const k = t.note.trim().toLowerCase(); const e = m.get(k) || { n: 0, last: t }; e.n++; if (t.date >= e.last.date) e.last = t; m.set(k, e); }
    return [...m.values()].sort((a, b) => b.n - a.n).slice(0, 6).map(e => e.last);
  };
  const body = () => {
    const isAdj = f.type === 'adjust';
    const accs = accountsSorted().filter(a => a.id !== f.toAccountId || f.type !== 'transfer');
    const curs = [...new Set([accCur(f.accountId), mainCur(), ...all('currencies').map(c => c.code)])];
    const foreign = f.enterCur !== accCur(f.accountId);
    const ctype = f.type === 'income' ? 'income' : 'expense';
    const top = catsOf(ctype);
    const sel = catOf(f.categoryId), selTop = sel ? (sel.parentId ? sel.parentId : sel.id) : null;
    const subs = selTop ? catsOf(ctype, selTop) : [];
    const accChip = (a, key) => `<button type="button" class="chip" data-k="${key}" data-v="${esc(a.id)}" aria-pressed="${f[key] === a.id}"><span class="e">${esc(a.emoji || ACCOUNT_TYPES[a.type]?.emoji)}</span>${esc(a.name)}</button>`;
    const toAcc = get('accounts', f.toAccountId);
    const recent = !tx && !isAdj && f.type !== 'transfer' ? recentFor(f.type) : [];
    const ev = evalAmount(f.enterAmount), isExpr = /[+\-*/x×÷]/.test(String(f.enterAmount).replace(/^-/, ''));
    const left = `${isAdj ? `<div class="callout small" style="margin-bottom:12px">This is a balance update, so it isn't counted as income or spending.</div>` : `<div class="seg full" role="group" aria-label="Type">
        <button type="button" class="exp" data-type="expense" aria-pressed="${f.type === 'expense'}">Expense</button><button type="button" class="inc" data-type="income" aria-pressed="${f.type === 'income'}">Income</button><button type="button" data-type="transfer" aria-pressed="${f.type === 'transfer'}">Transfer</button></div>`}
      <div class="amount-box ${f.type}"><input id="f-amt" inputmode="decimal" placeholder="0.00" value="${f.enterAmount === '' || f.enterAmount == null ? '' : esc(isAdj ? f.enterAmount : String(f.enterAmount).replace(/^-/, ''))}" aria-label="Amount" autocomplete="off" ${tx ? '' : 'autofocus'}>
        <select id="f-cur" aria-label="Currency">${curs.map(c => `<option ${c === f.enterCur ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
      <div class="hint num" id="f-calc">${isExpr && !isNaN(ev) ? '= ' + esc(fmt(ev, f.enterCur)) : 'Tip: you can type sums like 12.50+3'}</div>
      ${foreign && !isAdj ? `<label class="field"><span class="lab">Charged to ${esc(accName(f.accountId))} (${esc(accCur(f.accountId))})</span><input class="input" id="f-charged" inputmode="decimal" value="${esc(f.amount ?? '')}"><span class="hint">Worked out at today's rate. Change it to match your statement.</span></label>` : ''}
      ${f.type === 'transfer' ? `<div class="field"><span class="lab">From</span><div class="chips">${accountsSorted().map(a => accChip(a, 'accountId')).join('')}</div></div>
        <div class="field"><span class="lab">To</span><div class="chips">${accountsSorted().filter(a => a.id !== f.accountId).map(a => accChip(a, 'toAccountId')).join('')}<button type="button" class="chip addchip" data-newacc="toAccountId">${icon('plus')} New account</button></div></div>
        ${toAcc && toAcc.currency !== accCur(f.accountId) ? `<label class="field"><span class="lab">Amount received in ${esc(toAcc.name)} (${esc(toAcc.currency)})</span><input class="input" id="f-toamt" inputmode="decimal" value="${esc(f.toAmount ?? '')}"></label>` : ''}`
      : isAdj ? '' : f.split ? splitField(ctype) : `<div class="field"><div class="labrow"><span class="lab">Category</span><span class="labacts"><button type="button" class="link small" data-split title="Spread this amount over several categories">✂️ Split</button><button type="button" class="link small" data-editcats>${icon('edit')} Edit categories</button></span></div>
        <div class="catgrid">${top.map(c => `<button type="button" class="catbtn" data-cat="${esc(c.id)}" aria-pressed="${selTop === c.id}" title="Right-click or long-press to edit"><span class="e">${esc(c.emoji || '🏷️')}</span>${esc(c.name)}</button>`).join('')}<button type="button" class="catbtn addcat" data-newcat><span class="e">${icon('plus')}</span>New</button></div>
        ${selTop ? `<div class="chips subchips">${subs.map(c => `<button type="button" class="chip" data-cat="${esc(c.id)}" aria-pressed="${f.categoryId === c.id}">${esc(c.name)}</button>`).join('')}<button type="button" class="chip addchip" data-newsub>${icon('plus')} ${subs.length ? 'Sub' : 'Add subcategory'}</button></div>` : ''}</div>`}`;
    const right = `${recent.length ? `<div class="field"><span class="lab">Recent</span><div class="chips">${recent.map(t => `<button type="button" class="chip" data-recent="${esc(t.id)}"><span class="e">${esc(catEmoji(catOf(t.categoryId)))}</span>${esc(t.note)}</button>`).join('')}</div></div>` : ''}
      ${f.type !== 'transfer' ? `<div class="field"><span class="lab">Account</span><div class="chips">${accs.map(a => accChip(a, 'accountId')).join('')}<button type="button" class="chip addchip" data-newacc="accountId">${icon('plus')} New</button></div></div>` : ''}
      <label class="field"><span class="lab">Description</span><input class="input" id="f-note" list="f-notes" value="${esc(f.note || '')}" placeholder="${f.type === 'income' ? 'e.g. November salary' : f.type === 'transfer' ? 'e.g. Top up YouTrip' : 'e.g. Sukiya'}" autocomplete="off"><datalist id="f-notes">${notes.map(n => `<option value="${esc(n)}">`).join('')}</datalist><span class="hint" id="f-rulehint"></span></label>
      <div class="field"><div class="labrow"><span class="lab">Date & time</span><span class="chips"><button type="button" class="chip sm" data-day="0" aria-pressed="${f.date === today()}">Today</button><button type="button" class="chip sm" data-day="-1" aria-pressed="${f.date === addDays(today(), -1)}">Yesterday</button></span></div>
        <div class="two"><input class="input" type="date" id="f-date" value="${esc(f.date)}" aria-label="Date"><input class="input" type="time" id="f-time" value="${esc(f.time || '')}" aria-label="Time"></div></div>
      <label class="field"><span class="lab">Details (optional)</span><textarea class="input" id="f-details" rows="2" placeholder="Anything worth remembering">${esc(f.details || '')}</textarea></label>
      ${!tx && !isAdj && !f.split ? `<label class="field"><span class="lab">Repeat</span><select class="input" id="f-repeat"><option value="none">Doesn't repeat</option><option value="weekly" ${f.repeat === 'weekly' ? 'selected' : ''}>Every week</option><option value="monthly" ${f.repeat === 'monthly' ? 'selected' : ''}>Every month</option><option value="yearly" ${f.repeat === 'yearly' ? 'selected' : ''}>Every year</option></select><span class="hint">Logged for you on each date, e.g. salary or Spotify.</span></label>` : ''}
      ${tx?.recurringId ? `<p class="small muted">${icon('repeat')} Part of a repeating entry. <button type="button" class="link" data-recur="${esc(tx.recurringId)}">Edit the schedule</button></p>` : ''}`;
    return `<div class="txform"><div class="col">${left}</div><div class="col">${right}</div></div>`;
  };
  // Split editor: one row per part, each with a category and an amount. One empty amount takes the rest.
  function splitField(ctype) {
    const opts = sel => catsOf(ctype).map(c => `<option value="${esc(c.id)}" ${sel === c.id ? 'selected' : ''}>${esc((c.emoji || '🏷️') + ' ' + c.name)}</option>`
      + catsOf(ctype, c.id).map(s => `<option value="${esc(s.id)}" ${sel === s.id ? 'selected' : ''}>&nbsp;&nbsp;&nbsp;&nbsp;${esc(c.name + ' › ' + s.name)}</option>`).join('')).join('');
    return `<div class="field"><div class="labrow"><span class="lab">Split between categories</span><span class="labacts"><button type="button" class="link small" data-unsplit>Use one category</button><button type="button" class="link small" data-editcats>${icon('edit')} Edit categories</button></span></div>
      <div class="splits">${f.split.map((p, i) => `<div class="splitrow"><select class="input" data-scat="${i}" aria-label="Category for part ${i + 1}"><option value="">Choose a category…</option>${opts(p.categoryId)}</select>
        <input class="input num" data-samt="${i}" inputmode="decimal" autocomplete="off" placeholder="The rest" value="${esc(p.amount ?? '')}" aria-label="Amount for part ${i + 1}">
        <button type="button" class="iconbtn" data-sdel="${i}" aria-label="Remove part ${i + 1}" ${f.split.length <= 2 ? 'disabled' : ''}>${icon('trash')}</button></div>`).join('')}</div>
      <div class="row" style="margin-top:8px"><button type="button" class="chip addchip" data-sadd>${icon('plus')} Add part</button><span class="grow"></span><span class="small num" id="f-sleft"></span></div>
      <span class="hint">Leave one amount empty and it takes whatever is left of the total.</span></div>`;
  }
  function updateSplitLeft() {
    const out = $('#f-sleft', el); if (!out || !f.split) return;
    const total = evalAmount(f.enterAmount);
    const vals = f.split.map(p => String(p.amount ?? '').trim() === '' ? null : evalAmount(p.amount));
    const known = vals.reduce((s, x) => s + (x > 0 ? x : 0), 0), empties = vals.filter(x => x === null).length;
    let txt, cls = '';
    if (isNaN(total)) { txt = `Parts add up to ${fmt(known, f.enterCur)}`; }
    else {
      const left = Math.round((total - known) * 100) / 100;
      if (empties === 1 && left > 0) { txt = `${fmt(left, f.enterCur)} goes to the empty part`; cls = 'ok'; }
      else if (Math.abs(left) < 0.005 && !empties) { txt = '✓ Adds up'; cls = 'ok'; }
      else if (left > 0) { txt = `${fmt(left, f.enterCur)} still to assign`; cls = 'bad'; }
      else { txt = `${fmt(-left, f.enterCur)} more than the total`; cls = 'bad'; }
    }
    out.textContent = txt; out.className = 'small num ' + cls;
  }

  const el = openSheet({
    title: tx ? 'Edit transaction' : 'New transaction', body: body(), wide: 'x',
    foot: tx ? `<button class="btn danger" data-del>${icon('trash')} Delete</button><button class="btn" data-dup title="Make a copy dated today">Copy</button><button class="btn primary" data-save>Save</button>` : `<button class="btn" data-save-more>Save & add another</button><button class="btn primary" data-save>Save</button>`,
  });
  const readInputs = () => {
    const g = id => $(id, el);
    if (g('#f-amt')) f.enterAmount = g('#f-amt').value;
    if (g('#f-cur')) f.enterCur = g('#f-cur').value;
    if (g('#f-charged')) f.amount = g('#f-charged').value;
    if (g('#f-toamt')) f.toAmount = g('#f-toamt').value;
    f.note = g('#f-note')?.value ?? f.note; f.date = g('#f-date')?.value || f.date; f.time = g('#f-time')?.value ?? f.time; f.details = g('#f-details')?.value ?? f.details;
    if (g('#f-repeat')) f.repeat = g('#f-repeat').value;
    if (f.split) {
      $$('[data-scat]', el).forEach(s => { if (f.split[+s.dataset.scat]) f.split[+s.dataset.scat].categoryId = s.value || null; });
      $$('[data-samt]', el).forEach(s => { if (f.split[+s.dataset.samt]) f.split[+s.dataset.samt].amount = s.value; });
    }
  };
  const redraw = () => { readInputs(); const y = $('.sheet-body', el).scrollTop; el.setBody(body()); $('.sheet-body', el).scrollTop = y; bindInputs(); };
  const convertCharged = () => {
    if (f.enterCur === accCur(f.accountId)) return;
    const v = evalAmount(f.enterAmount);
    if (!isNaN(v)) { f.amount = round((v * rateOf(f.enterCur)) / rateOf(accCur(f.accountId)), accCur(f.accountId)); const c = $('#f-charged', el); if (c) c.value = f.amount; }
  };
  const convertTo = () => {
    const toA = get('accounts', f.toAccountId); if (!toA || toA.currency === accCur(f.accountId)) return;
    const v = evalAmount(f.enterAmount);
    if (!isNaN(v)) { f.toAmount = round((v * rateOf(f.enterCur)) / rateOf(toA.currency), toA.currency); const c = $('#f-toamt', el); if (c) c.value = f.toAmount; }
  };
  function applyRule() {
    const note = $('#f-note', el)?.value || '';
    const r = matchRule(note);
    const hint = $('#f-rulehint', el);
    if (r && !catTouched && !f.split && f.type !== 'transfer' && r.categoryId && catOf(r.categoryId)?.type === f.type) {
      f.categoryId = r.categoryId;
      if (r.accountId && get('accounts', r.accountId)) f.accountId = r.accountId;
      redraw();
      const h = $('#f-rulehint', el); if (h) { h.textContent = `Filed under ${catLabel(catOf(r.categoryId))} by your rule for "${r.match}"`; h.className = 'hint ok'; }
    } else if (hint && !r) hint.textContent = '';
  }
  function bindInputs() {
    $('#f-amt', el)?.addEventListener('input', () => { readInputs(); convertCharged(); convertTo(); const h = $('#f-calc', el); const ev = evalAmount(f.enterAmount); if (h) h.textContent = /[+\-*/x×÷]/.test(String(f.enterAmount).replace(/^-/, '')) ? (isNaN(ev) ? 'Finish the sum…' : '= ' + fmt(ev, f.enterCur)) : 'Tip: you can type sums like 12.50+3'; });
    $('#f-cur', el)?.addEventListener('change', () => { readInputs(); convertCharged(); redraw(); convertCharged(); });
    $('#f-note', el)?.addEventListener('change', applyRule);
    $('#f-note', el)?.addEventListener('input', debounceRule);
    $('#f-amt', el)?.addEventListener('input', updateSplitLeft);
    $$('[data-samt],[data-scat]', el).forEach(i => i.addEventListener('input', () => { readInputs(); updateSplitLeft(); }));
    updateSplitLeft();
  }
  let rt; const debounceRule = () => { clearTimeout(rt); rt = setTimeout(applyRule, 350); };
  bindInputs();
  // Edit a category from the form: right-click with a mouse, or a deliberate long-press on a touch screen.
  // The press is cancelled the moment the finger moves (scrolling) or the browser takes over the touch,
  // so scrolling across the category grid never opens the editor.
  let lastPointer = 'mouse', press = null, pressFired = false;
  const openCatEditor = id => { readInputs(); editCategory({ id }).then(() => redraw()); };
  const cancelPress = () => { if (press) { clearTimeout(press.t); press = null; } };
  el.addEventListener('contextmenu', e => {
    const b = e.target.closest('[data-cat]'); if (!b) return;
    e.preventDefault();
    if (lastPointer === 'mouse') openCatEditor(b.dataset.cat); // touch long-presses are handled below
  });
  el.addEventListener('pointerdown', e => {
    lastPointer = e.pointerType || 'mouse'; pressFired = false; cancelPress();
    const b = e.target.closest('.catbtn[data-cat]'); if (!b || e.pointerType !== 'touch') return;
    press = { x: e.clientX, y: e.clientY, id: b.dataset.cat, t: setTimeout(() => { press = null; pressFired = true; navigator.vibrate?.(15); openCatEditor(b.dataset.cat); }, 650) };
  });
  el.addEventListener('pointermove', e => { if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) cancelPress(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => el.addEventListener(t, cancelPress));
  $('.sheet-body', el)?.addEventListener('scroll', cancelPress, { passive: true });
  el.addEventListener('click', e => {
    if (pressFired) { pressFired = false; e.preventDefault(); return; }
    const x = e.target.closest('[data-newcat],[data-newsub],[data-editcats],[data-newacc],[data-recent],[data-day],[data-split],[data-unsplit],[data-sadd],[data-sdel]');
    if (x) {
      readInputs();
      const ctype = f.type === 'income' ? 'income' : 'expense';
      if ('split' in x.dataset) { f.split = [{ categoryId: f.categoryId, amount: '' }, { categoryId: null, amount: '' }]; f.repeat = 'none'; redraw(); $('[data-samt="0"]', el)?.focus(); }
      else if ('unsplit' in x.dataset) { f.categoryId = f.split.find(p => p.categoryId)?.categoryId || null; catTouched = !!f.categoryId; f.split = null; redraw(); }
      else if ('sadd' in x.dataset) { f.split.push({ categoryId: null, amount: '' }); redraw(); $(`[data-scat="${f.split.length - 1}"]`, el)?.focus(); }
      else if (x.dataset.sdel != null) { if (f.split.length > 2) { f.split.splice(+x.dataset.sdel, 1); redraw(); } }
      else if ('newcat' in x.dataset) editCategory({ type: ctype }).then(c => { if (c) { f.categoryId = c.id; catTouched = true; } redraw(); });
      else if ('newsub' in x.dataset) { const sel = catOf(f.categoryId); const parent = sel?.parentId || sel?.id; editCategory({ type: ctype, parentId: parent }).then(c => { if (c) { f.categoryId = c.id; catTouched = true; } redraw(); }); }
      else if ('editcats' in x.dataset) openCategoryManager(ctype, () => { if (f.categoryId && !get('categories', f.categoryId)) f.categoryId = null; redraw(); });
      else if (x.dataset.newacc) { const key = x.dataset.newacc; accountForm(null, rec => { f[key] = rec.id; if (key === 'accountId') f.enterCur = rec.currency; redraw(); }); }
      else if (x.dataset.recent) { const t = get('transactions', x.dataset.recent); if (t) { f.note = t.note; if (t.categoryId && get('categories', t.categoryId)) { f.categoryId = t.categoryId; catTouched = true; } if (get('accounts', t.accountId)) { f.accountId = t.accountId; f.enterCur = accCur(t.accountId); } redraw(); $('#f-amt', el)?.focus(); } }
      else if (x.dataset.day) { f.date = addDays(today(), +x.dataset.day); redraw(); }
      return;
    }
    const t = e.target.closest('[data-type],[data-cat],[data-k],[data-recur]'); if (!t) return;
    if (t.dataset.type) { readInputs(); f.type = t.dataset.type; if (catOf(f.categoryId)?.type !== f.type) { f.categoryId = null; catTouched = false; }
      if (f.split) { if (f.type === 'transfer') f.split = null; else f.split.forEach(p => { if (catOf(p.categoryId)?.type !== f.type) p.categoryId = null; }); } if (f.type === 'transfer' && (!f.toAccountId || f.toAccountId === f.accountId)) f.toAccountId = accountsSorted().find(a => a.id !== f.accountId)?.id || ''; redraw(); }
    else if (t.dataset.cat) { const id = t.dataset.cat; f.categoryId = f.categoryId === id && catOf(id)?.parentId ? catOf(id).parentId : id; catTouched = true; redraw(); }
    else if (t.dataset.k) { readInputs(); f[t.dataset.k] = t.dataset.v; if (t.dataset.k === 'accountId' && f.toAccountId === f.accountId) f.toAccountId = accountsSorted().find(a => a.id !== f.accountId)?.id || ''; if (t.dataset.k === 'accountId' && !tx) f.enterCur = accCur(f.accountId); redraw(); convertCharged(); convertTo(); }
    else if (t.dataset.recur) { closeSheet(); setTimeout(() => editRecurring(t.dataset.recur), 50); }
  });

  async function save(more = false) {
    readInputs();
    let v = evalAmount(f.enterAmount);
    // Work out each split part (in the currency typed). One empty part takes the rest.
    let partVals = null;
    if (f.split && f.type !== 'transfer' && f.type !== 'adjust') {
      partVals = f.split.map(p => String(p.amount ?? '').trim() === '' ? null : evalAmount(p.amount));
      if (partVals.some(x => x !== null && !(x > 0))) { toast('Each part needs an amount above zero'); return; }
      const empties = partVals.filter(x => x === null).length, known = Math.round(partVals.reduce((s, x) => s + (x || 0), 0) * 100) / 100;
      if (isNaN(v) && String(f.enterAmount ?? '').trim() === '' && !empties) { v = known; f.enterAmount = String(v); }
      if (!isNaN(v) && v > 0) {
        if (empties > 1) { toast('Fill in every part except one. The empty one takes what is left.'); return; }
        if (empties === 1) { const rest = Math.round((v - known) * 100) / 100; if (!(rest > 0)) { toast(`The other parts already add up to ${fmt(known, f.enterCur)}`); return; } partVals[partVals.indexOf(null)] = rest; }
        else if (Math.abs(known - v) > 0.005) { toast(`The parts add up to ${fmt(known, f.enterCur)}, but the total is ${fmt(v, f.enterCur)}`); return; }
      }
      if (f.split.some(p => !p.categoryId || !catOf(p.categoryId))) { toast('Pick a category for each part'); return; }
    }
    if (isNaN(v) || (f.type !== 'adjust' && v <= 0)) { toast('Enter an amount'); $('#f-amt', el)?.focus(); return; }
    if (!f.accountId || !get('accounts', f.accountId)) { toast('Pick an account'); return; }
    if (f.type === 'transfer' && (!f.toAccountId || f.toAccountId === f.accountId)) { toast('Pick a different account to transfer to'); return; }
    const acur = accCur(f.accountId);
    const rec = { ...(tx || {}), type: f.type, accountId: f.accountId, date: f.date || today(), time: f.time || '', note: f.note.trim(), details: (f.details || '').trim(), source: tx?.source || f.source || 'manual' };
    if (f.enterCur !== acur && f.type !== 'adjust') {
      const charged = parseFloat(String(f.amount).replace(/,/g, ''));
      rec.amount = !isNaN(charged) && charged > 0 ? charged : round((v * rateOf(f.enterCur)) / rateOf(acur), acur);
      rec.origAmount = v; rec.origCurrency = f.enterCur;
    } else { rec.amount = v; delete rec.origAmount; delete rec.origCurrency; }
    if (!tx || tx.amount !== rec.amount || tx.accountId !== rec.accountId) rec.rate = rateOf(acur);
    if (f.type === 'transfer') {
      rec.toAccountId = f.toAccountId;
      const toA = get('accounts', f.toAccountId);
      const ta = parseFloat(String(f.toAmount).replace(/,/g, ''));
      rec.toAmount = toA.currency === acur ? rec.amount : (!isNaN(ta) && ta > 0 ? ta : round((rec.amount * rateOf(acur)) / rateOf(toA.currency), toA.currency));
      delete rec.categoryId;
    } else { rec.categoryId = f.type === 'adjust' ? null : f.categoryId; delete rec.toAccountId; delete rec.toAmount; }
    if (partVals) {
      // Save one record per part; reuse the old parts' ids so sync sees edits, not deletes + adds.
      const gid = tx?.splitId || uid();
      const old = splitParts?.length ? splitParts : tx ? [tx] : [];
      const ratio = rec.amount / v;
      const base = { ...rec }; delete base.id; delete base.recurringId;
      let acc = 0;
      const parts = partVals.map((pv, i) => {
        const last = i === partVals.length - 1;
        const amt = last ? round(rec.amount - acc, acur) : round(pv * ratio, acur); acc = round(acc + amt, acur);
        const r = { ...base, id: old[i]?.id, categoryId: f.split[i].categoryId, amount: amt, splitId: gid, splitIdx: i };
        if (base.origCurrency) r.origAmount = pv; else delete r.origAmount;
        if (!r.id) delete r.id;
        return put('transactions', r, { silent: true });
      });
      for (const o of old.slice(parts.length)) del('transactions', o.id, { silent: true });
      changed({ coll: 'transactions' });
      S.device.lastAccount = rec.accountId;
      closeSheet();
      onSaved?.(parts[0]);
      UI.selDay = rec.date; UI.month = rec.date.slice(0, 7);
      toast(`Saved ${f.type === 'expense' ? fmt(-rec.amount, acur) : fmt(rec.amount, acur)}, split ${parts.length} ways`);
      if (more) setTimeout(() => openTxForm({ date: rec.date, type: rec.type, accountId: rec.accountId }), 80);
      return;
    }
    if (splitParts?.length) {
      // Was split, now one category: keep the first record, remove the rest.
      delete rec.splitId; delete rec.splitIdx;
      for (const o of splitParts.slice(1)) del('transactions', o.id, { silent: true });
    }
    if (!tx && f.repeat && f.repeat !== 'none') {
      const r = put('recurring', { template: { type: rec.type, amount: rec.amount, accountId: rec.accountId, toAccountId: rec.toAccountId, toAmount: rec.toAmount, categoryId: rec.categoryId, note: rec.note, time: rec.time, origAmount: rec.origAmount, origCurrency: rec.origCurrency }, freq: f.repeat, interval: 1, anchorDay: +rec.date.slice(8), nextDate: advanceDate(rec.date, f.repeat, 1, +rec.date.slice(8)), endDate: '', paused: false });
      rec.id = `r_${r.id}_${rec.date}`; rec.recurringId = r.id;
    }
    const saved = put('transactions', rec);
    S.device.lastAccount = rec.accountId;
    closeSheet();
    onSaved?.(saved);
    UI.selDay = saved.date; UI.month = saved.date.slice(0, 7);
    toast(tx ? 'Saved' : `Saved ${f.type === 'expense' ? fmt(-saved.amount, acur) : fmt(saved.amount, acur)}${f.repeat !== 'none' && !tx ? ', repeats ' + f.repeat.replace('ly', '').replace('dai', 'day') + 'ly' : ''}`);
    suggestRule(saved);
    if (more) setTimeout(() => openTxForm({ date: saved.date, type: saved.type, accountId: saved.accountId }), 80);
  }
  el.querySelector('[data-save]').onclick = () => save(false);
  el.querySelector('[data-save-more]')?.addEventListener('click', () => save(true));
  el.querySelector('[data-dup]')?.addEventListener('click', () => {
    readInputs(); closeSheet();
    const { id, updatedAt, recurringId, splitId, splitIdx, ...rest } = tx;
    const split = f.split ? f.split.map(p => ({ categoryId: p.categoryId, amount: p.amount })) : null;
    setTimeout(() => openTxForm({ prefill: { ...rest, split, date: today(), time: nowTime(), source: 'manual' } }), 60);
  });
  el.querySelector('[data-del]')?.addEventListener('click', () => {
    closeSheet();
    const ids = splitParts?.length ? splitParts.map(p => p.id) : [tx.id];
    ids.forEach(i => del('transactions', i, { silent: true }));
    changed({ coll: 'transactions' });
    toast(`Deleted ${tx.note || 'transaction'}${ids.length > 1 ? ` (${ids.length} parts)` : ''}`, { action: 'Undo', onAction: () => ids.forEach(i => undelete('transactions', i)) });
  });
  el.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.id !== 'f-note') { e.preventDefault(); save(false); } });
}

// Amounts can be simple sums: "12.50+3", "45/3", "2x7.80".
export function evalAmount(str) {
  const s = String(str ?? '').replace(/,/g, '').replace(/[x×]/gi, '*').replace(/÷/g, '/').trim();
  if (!s || !/^[\d.+\-*/() ]+$/.test(s)) return NaN;
  try { const v = Function('"use strict";return (' + s + ')')(); return typeof v === 'number' && isFinite(v) ? Math.round(v * 100) / 100 : NaN; } catch { return NaN; }
}

// After saving "Sukiya → Food" twice, offer to make it a rule.
export function suggestRule(t) {
  if (!t.note || !t.categoryId || t.type === 'transfer') return;
  const key = t.note.trim().toLowerCase();
  if (key.length < 3 || matchRule(t.note)) return;
  const same = txs().filter(x => (x.note || '').trim().toLowerCase() === key && x.categoryId === t.categoryId).length;
  if (same < 2 || S.device.dismissedRules?.includes(key)) return;
  const c = catOf(t.categoryId);
  setTimeout(() => toast(`Always file "${t.note}" under ${c?.name}?`, { action: 'Make rule', timeout: 8000, onAction: () => { put('rules', { match: t.note.trim(), categoryId: t.categoryId, accountId: null, rename: '' }); toast('Rule saved. Find it in Settings › Merchant rules'); } }), 900);
}

// ================= RECURRING (shared editor) =================
actions.editRecurring = el => editRecurring(el.dataset.id);
export function editRecurring(id) {
  const r = id ? get('recurring', id) : null;
  const t = r ? { ...r.template } : { type: 'expense', amount: '', accountId: accountsSorted()[0]?.id, categoryId: null, note: '' };
  const f = { freq: r?.freq || 'monthly', interval: r?.interval || 1, nextDate: r?.nextDate || today(), endDate: r?.endDate || '', paused: !!r?.paused };
  const cats = type => catsOf(type).flatMap(c => [c, ...catsOf(type, c.id)]);
  const body = () => `<div class="seg full" role="group"><button type="button" class="exp" data-rt="expense" aria-pressed="${t.type === 'expense'}">Expense</button><button type="button" class="inc" data-rt="income" aria-pressed="${t.type === 'income'}">Income</button><button type="button" data-rt="transfer" aria-pressed="${t.type === 'transfer'}">Transfer</button></div>
    <div class="amount-box ${t.type}"><input id="r-amt" inputmode="decimal" value="${esc(t.amount)}" placeholder="0.00" aria-label="Amount"><span class="muted">${esc(accCur(t.accountId))}</span></div>
    <label class="field"><span class="lab">Description</span><input class="input" id="r-note" value="${esc(t.note || '')}" placeholder="e.g. Spotify, Salary"></label>
    <div class="two"><label class="field"><span class="lab">${t.type === 'transfer' ? 'From' : 'Account'}</span><select class="input" id="r-acc">${accountsSorted().map(a => `<option value="${esc(a.id)}" ${a.id === t.accountId ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
    ${t.type === 'transfer' ? `<label class="field"><span class="lab">To</span><select class="input" id="r-to">${accountsSorted().map(a => `<option value="${esc(a.id)}" ${a.id === t.toAccountId ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>`
      : `<label class="field"><span class="lab">Category</span><select class="input" id="r-cat"><option value="">Uncategorised</option>${cats(t.type).map(c => `<option value="${esc(c.id)}" ${c.id === t.categoryId ? 'selected' : ''}>${c.parentId ? '  › ' : esc(c.emoji || '') + ' '}${esc(c.name)}</option>`).join('')}</select></label>`}</div>
    <div class="two"><label class="field"><span class="lab">Repeats</span><select class="input" id="r-freq">${[['weekly', 'Every week'], ['monthly', 'Every month'], ['yearly', 'Every year'], ['daily', 'Every day']].map(([k, l]) => `<option value="${k}" ${f.freq === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="field"><span class="lab">Every</span><select class="input" id="r-int">${[1, 2, 3, 4, 6].map(n => `<option ${f.interval === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>
    <div class="two"><label class="field"><span class="lab">Next date</span><input class="input" type="date" id="r-next" value="${esc(f.nextDate)}"></label><label class="field"><span class="lab">Ends (optional)</span><input class="input" type="date" id="r-end" value="${esc(f.endDate)}"></label></div>
    <label class="switch"><input type="checkbox" id="r-paused" ${f.paused ? 'checked' : ''}> Paused</label>
    <p class="hint">On each date, Tally adds this entry for you. Change one occurrence by editing it in the calendar.</p>`;
  const el = openSheet({ title: r ? 'Repeating entry' : 'New repeating entry', body: body(), foot: `${r ? `<button class="btn danger" data-delr>${icon('trash')} Stop & delete</button>` : ''}<button class="btn primary" data-save>Save</button>` });
  const read = () => { t.amount = $('#r-amt', el).value; t.note = $('#r-note', el).value; t.accountId = $('#r-acc', el).value; if ($('#r-to', el)) t.toAccountId = $('#r-to', el).value; if ($('#r-cat', el)) t.categoryId = $('#r-cat', el).value || null; f.freq = $('#r-freq', el).value; f.interval = +$('#r-int', el).value; f.nextDate = $('#r-next', el).value; f.endDate = $('#r-end', el).value; f.paused = $('#r-paused', el).checked; };
  el.addEventListener('click', e => { const b = e.target.closest('[data-rt]'); if (b) { read(); t.type = b.dataset.rt; t.categoryId = null; el.setBody(body()); } });
  el.querySelector('[data-save]').onclick = () => {
    read();
    const amount = parseFloat(String(t.amount).replace(/,/g, ''));
    if (!(amount > 0)) { toast('Enter an amount'); return; }
    if (!f.nextDate) { toast('Pick the next date'); return; }
    if (t.type === 'transfer' && t.toAccountId === t.accountId) { toast('Pick a different account to transfer to'); return; }
    const tpl = { type: t.type, amount, accountId: t.accountId, note: t.note.trim(), time: t.time || '09:00' };
    if (t.type === 'transfer') { tpl.toAccountId = t.toAccountId; tpl.toAmount = amount; } else tpl.categoryId = t.categoryId;
    put('recurring', { ...(r || {}), template: tpl, freq: f.freq, interval: f.interval, anchorDay: +f.nextDate.slice(8), nextDate: f.nextDate, endDate: f.endDate, paused: f.paused });
    closeSheet();
    toast('Repeating entry saved');
    window.dispatchEvent(new Event('tally:recurring'));
  };
  el.querySelector('[data-delr]')?.addEventListener('click', async () => {
    closeSheet();
    if (await confirmDialog({ title: 'Stop repeating?', message: 'Future entries won\'t be added. Entries already logged stay in your history.', confirm: 'Stop & delete' })) { del('recurring', r.id); toast('Repeating entry removed', { action: 'Undo', onAction: () => undelete('recurring', r.id) }); }
  });
}

// ================= SEARCH =================
actions.search = () => {
  const el = openSheet({ title: 'Search', wide: true, body: `<div class="search-box">${icon('search')}<input id="q" placeholder="Search descriptions, categories, accounts or amounts" autofocus autocomplete="off"></div><div id="qres" style="margin-top:12px"></div>` });
  const q = $('#q', el), out = $('#qres', el);
  const run = () => {
    const s = q.value.trim().toLowerCase();
    if (!s) { out.innerHTML = '<p class="small muted">Try "sukiya", "transport" or "12.50".</p>'; return; }
    const num = parseFloat(s.replace(/[^\d.]/g, ''));
    const res = txs().filter(t => {
      const c = catOf(t.categoryId);
      const hay = [t.note, t.details, c?.name, c?.parentId && catOf(c.parentId)?.name, accName(t.accountId), t.toAccountId && accName(t.toAccountId)].join(' ').toLowerCase();
      return hay.includes(s) || (!isNaN(num) && Math.abs(Math.abs(t.amount) - num) < 0.005);
    }).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
    const tt = totals(res);
    out.innerHTML = res.length ? `<p class="small muted">${res.length} result${res.length > 1 ? 's' : ''}${tt.expense ? ` · spent ${fmt(tt.expense)}` : ''}${tt.income ? ` · received ${fmt(tt.income)}` : ''}</p><div class="card" style="box-shadow:none;border:1px solid var(--line)"><ul class="txlist">${res.slice(0, 200).map(t => txRow(t, { showDate: true })).join('')}</ul></div>` : '<div class="empty"><b>No matches</b><p>Check the spelling, or search for an amount instead.</p></div>';
  };
  q.addEventListener('input', run); run();
};

// ================= REVIEW INBOX =================
export const inboxCount = () => all('inbox').filter(i => i.status === 'new').length;
actions.inbox = () => openInbox();
export function openInbox(tab = 'new') {
  const el = openSheet({ title: 'To review', wide: true, body: '' });
  const draw = () => {
    const items = all('inbox').sort((a, b) => (b.at || 0) - (a.at || 0));
    const fresh = items.filter(i => i.status === 'new'), skipped = items.filter(i => i.status === 'skipped' || (i.status === 'dismissed' && i.dupOf));
    const list = tab === 'new' ? fresh : skipped;
    const ready = fresh.filter(i => i.parsed?.amount && i.accountId);
    el.setBody(`<div class="row wrap" style="margin-bottom:12px"><div class="seg"><button data-tab="new" aria-pressed="${tab === 'new'}">New (${fresh.length})</button><button data-tab="skipped" aria-pressed="${tab === 'skipped'}">Skipped (${skipped.length})</button></div><span class="grow"></span>
      ${tab === 'new' && ready.length > 1 ? `<button class="btn sm primary" data-addall>${icon('check')} Add ${ready.length} ready</button>` : ''}</div>
      ${list.length ? `<div class="card" style="box-shadow:none;border:1px solid var(--line)">${list.map(i => inboxItem(i, tab)).join('')}</div>`
        : `<div class="empty"><div class="big">${tab === 'new' ? '📭' : '🗂️'}</div><b>${tab === 'new' ? 'All caught up' : 'Nothing skipped'}</b><p>${tab === 'new' ? 'Bank notifications forwarded from your phone and imported statement lines land here for a quick check.' : 'Notifications without an amount (like OTPs and promos) and likely duplicates are kept here.'}</p></div>`}
      <div class="row wrap" style="margin-top:14px"><button class="btn sm" data-go="settings/notifications">📲 Set up notification capture</button><button class="btn sm" data-go="settings/import">🧾 Import a bank statement</button><button class="btn sm" data-go="settings/rules">🪄 Merchant rules</button></div>`);
  };
  draw();
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-tab],[data-add],[data-dismiss],[data-restore],[data-addall],[data-go],[data-it]'); if (!b) return;
    if (b.dataset.tab) { tab = b.dataset.tab; draw(); }
    if (b.dataset.go) { closeSheet(); location.hash = '#/' + b.dataset.go; }
    if (b.dataset.it) { const row = b.closest('[data-item]'); row.querySelectorAll('[data-it]').forEach(x => x.setAttribute('aria-pressed', x === b)); row.dataset.type = b.dataset.it; }
    if (b.dataset.dismiss) { const i = get('inbox', b.dataset.dismiss); put('inbox', { ...i, status: 'dismissed' }); draw(); toast('Dismissed', { action: 'Undo', onAction: () => { put('inbox', { ...i, status: 'new' }); draw(); } }); }
    if (b.dataset.restore) { const i = get('inbox', b.dataset.restore); put('inbox', { ...i, status: 'new' }); draw(); }
    if (b.dataset.add) { if (acceptItem(el, b.dataset.add)) draw(); }
    if (b.dataset.addall) { let n = 0; for (const i of all('inbox').filter(i => i.status === 'new' && i.parsed?.amount && i.accountId)) if (acceptItem(el, i.id, true)) n++; draw(); toast(`Added ${n} transaction${n === 1 ? '' : 's'}`); }
  });
}
function inboxItem(i, tab) {
  const p = i.parsed || {};
  const when = i.date || (i.at ? ymd(new Date(i.at)) : today());
  const type = p.type === 'income' ? 'income' : 'expense';
  const cats = catsOf(type).flatMap(c => [c, ...catsOf(type, c.id)]);
  const accOpts = `<option value="">Choose account…</option>` + accountsSorted().map(a => `<option value="${esc(a.id)}" ${a.id === i.accountId ? 'selected' : ''}>${esc(a.name)}</option>`).join('');
  const atTxt = i.at ? new Date(i.at).toLocaleString('en-SG', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
  if (tab !== 'new') return `<div class="inbox-item" data-item="${esc(i.id)}"><div class="row"><b class="grow">${esc(i.app || 'Notification')}</b><span class="small muted">${esc(atTxt)}</span></div><div class="rawtxt">${esc([i.title, i.text].filter(Boolean).join(' — '))}</div>
    <div class="row"><span class="small muted grow">${i.dupOf ? 'Looks like an entry you already have.' : 'No amount found.'}</span><button class="btn sm" data-restore="${esc(i.id)}">Review it</button></div></div>`;
  return `<div class="inbox-item" data-item="${esc(i.id)}" data-type="${type}"><div class="row"><b class="grow">${esc(i.app || 'Notification')}</b><span class="small muted">${esc(atTxt)}</span></div>
    <div class="rawtxt">${esc([i.title, i.text].filter(Boolean).join(' — '))}</div>
    <div class="row" style="margin-bottom:8px"><div class="seg"><button data-it="expense" class="exp" aria-pressed="${type === 'expense'}">Expense</button><button data-it="income" class="inc" aria-pressed="${type === 'income'}">Income</button></div>
      <input class="input grow num" data-f="amount" inputmode="decimal" value="${esc(p.amount ?? '')}" placeholder="Amount" aria-label="Amount" style="height:38px"><span class="small muted">${esc(p.currency || '')}</span></div>
    <div class="grid3"><input class="input" data-f="note" value="${esc(p.merchant || '')}" placeholder="Description" aria-label="Description"><input class="input" data-f="date" type="date" value="${esc(when)}" aria-label="Date">
      <select class="input" data-f="account" aria-label="Account">${accOpts}</select><select class="input" data-f="cat" aria-label="Category"><option value="">Category…</option>${cats.map(c => `<option value="${esc(c.id)}" ${c.id === i.categoryId ? 'selected' : ''}>${c.parentId ? '  › ' : esc(c.emoji || '') + ' '}${esc(c.name)}</option>`).join('')}</select></div>
    <div class="row" style="margin-top:10px;justify-content:flex-end"><button class="btn sm ghost" data-dismiss="${esc(i.id)}">Dismiss</button><button class="btn sm primary" data-add="${esc(i.id)}">${icon('check')} Add</button></div></div>`;
}
function acceptItem(el, id, quiet = false) {
  const i = get('inbox', id); if (!i) return false;
  const row = el.querySelector(`[data-item="${CSS.escape(id)}"]`);
  const val = k => row?.querySelector(`[data-f="${k}"]`)?.value;
  const amount = parseFloat(String(val('amount') ?? i.parsed?.amount).replace(/,/g, ''));
  const accountId = val('account') ?? i.accountId;
  if (!(amount > 0)) { if (!quiet) toast('Enter the amount'); return false; }
  if (!accountId) { if (!quiet) { toast('Choose which account this was'); row?.querySelector('[data-f="account"]')?.focus(); } return false; }
  const type = row?.dataset.type || (i.parsed?.type === 'income' ? 'income' : 'expense');
  const acur = accCur(accountId);
  const pc = i.parsed?.currency;
  const rec = { id: 'tx_' + id, type, accountId, date: val('date') || i.date || today(), time: i.at ? new Date(i.at).toTimeString().slice(0, 5) : '', note: (val('note') ?? i.parsed?.merchant ?? '').trim(), categoryId: (val('cat') ?? i.categoryId) || null, source: i.source, rate: rateOf(acur) };
  if (pc && pc !== acur) { rec.origAmount = amount; rec.origCurrency = pc; rec.amount = round((amount * rateOf(pc)) / rateOf(acur), acur); } else rec.amount = amount;
  const t = put('transactions', rec);
  put('inbox', { ...i, status: 'added', txId: t.id });
  if (i.source === 'notification' && i.app) {
    const k = 'app_' + String(i.app).toLowerCase().replace(/[^a-z0-9]+/g, '_');
    const m = get('appMap', k);
    if (!m?.accountId) put('appMap', { ...(m || { id: k, app: i.app }), accountId });
  }
  if (!quiet) { toast(`Added ${fmt(type === 'expense' ? -rec.amount : rec.amount, acur)}`); suggestRule(t); }
  return true;
}
export { statementToInbox };
