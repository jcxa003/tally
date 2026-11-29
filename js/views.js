// Main screens: Daily, Stats, Goals, Accounts, the transaction form, review inbox and search.
import {
  S, all, get, raw, put, del, undelete, changed, settings, uid, ACCOUNT_TYPES, KIND_LABEL, today, nowTime, thisMonth, addMonths, daysInMonth,
  monthLabel, dayLabel, parseYMD, addDays, advanceDate, mainCur, rateOf, fmt, round, accCur, txMain, txs, balances, netWorth, monthTx, totals,
  topCat, categoryBreakdown, catsOf, accountsSorted, matchRule, ymd, curDecimals, fmtShort,
} from './core.js';
import { esc, icon, actions, openSheet, closeSheet, toast, confirmDialog, $, $$ } from './ui.js';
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

export function txRow(t, { showDate = false } = {}) {
  const cur = accCur(t.accountId);
  let ico, title, sub, amt, cls = t.type;
  if (t.type === 'transfer') {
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
    sub = [t.note ? catLabel(c) : '', accName(t.accountId)].filter(Boolean).join(' · ');
    amt = fmt(signed(t), cur, { sign: true });
    cls = t.type === 'expense' ? 'exp' : 'inc';
  }
  if (showDate) sub = dayLabel(t.date, { day: 'numeric', month: 'short', year: 'numeric' }) + ' · ' + sub;
  const orig = t.origCurrency ? `<div class="orig num">${fmt(t.origAmount, t.origCurrency)}</div>` : '';
  const sched = t._scheduled ? ' style="opacity:.6"' : '';
  return `<li><button class="tx" ${t._scheduled ? `data-act="editRecurring" data-id="${esc(t.recurringId)}"` : `data-act="editTx" data-id="${esc(t.id)}"`}${sched}>${ico}
    <div class="main-l"><div class="title">${esc(title)}${t._scheduled ? ' <span class="pill">Scheduled</span>' : t.recurringId ? ` <span class="muted" title="Repeats">${icon('repeat', 'tiny')}</span>` : ''}</div><div class="sub">${esc(sub)}</div></div>
    <div class="right"><div class="amt num ${cls}">${amt}</div>${orig}</div></button></li>`;
}

function monthNav(mk, act = 'month') {
  return `<div class="monthnav"><button class="iconbtn" data-act="${act}" data-d="-1" aria-label="Previous month">${icon('chevL')}</button>
    <button class="label" data-act="${act}" data-d="0" title="Go to this month">${esc(monthLabel(mk))}</button>
    <button class="iconbtn" data-act="${act}" data-d="1" aria-label="Next month">${icon('chevR')}</button></div>`;
}
actions.month = el => {
  const d = +el.dataset.d;
  UI.month = d === 0 ? thisMonth() : addMonths(UI.month, d);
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
export function viewDaily() {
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
  const banner = `<section class="banner ${t.banner ? 'img' : ''}" ${t.banner ? `style="--banner:url('${t.banner}')"` : ''}>
    <div class="row">${monthNav(mk)}<span class="grow"></span>
      <div class="seg hide-mob" role="group" aria-label="View"><button data-act="dailyMode" data-m="calendar" aria-pressed="${UI.dailyMode === 'calendar'}">Calendar</button><button data-act="dailyMode" data-m="list" aria-pressed="${UI.dailyMode === 'list'}">List</button></div>
      <button class="iconbtn hide-desk" data-act="dailyMode" data-m="${UI.dailyMode === 'calendar' ? 'list' : 'calendar'}" aria-label="Switch to ${UI.dailyMode === 'calendar' ? 'list' : 'calendar'} view">${icon(UI.dailyMode === 'calendar' ? 'list' : 'calendar')}</button>
    </div>
    <div class="sums"><div class="sum"><div class="k">Income</div><div class="v num inc">${fmt(tot.income)}</div></div>
      <div class="sum"><div class="k">Spent</div><div class="v num exp">${fmt(tot.expense)}</div></div>
      <div class="sum"><div class="k">Left over</div><div class="v num">${fmt(tot.net)}</div></div></div></section>`;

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
function dayGroup(d, list, inPanel = false) {
  const items = list.filter(x => x.date === d).sort((a, b) => (b.time || '').localeCompare(a.time || ''));
  const tt = totals(items.filter(x => !x._scheduled));
  const inner = `<div class="dayhead"><span>${esc(dayLabel(d, { weekday: inPanel ? 'long' : 'short', day: 'numeric', month: inPanel ? 'long' : 'short' }))}</span>
    <span class="small num">${tt.income ? `<span class="inc">${fmt(tt.income)}</span>` : ''} ${tt.expense ? `<span class="exp">${fmt(-tt.expense)}</span>` : ''}</span></div>
    <ul class="txlist">${items.map(x => txRow(x)).join('')}</ul>`;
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
    <div class="row" style="margin:16px 0 10px"><h2 style="margin:0" class="grow">Accounts</h2>
      <label class="switch small"><input type="checkbox" data-act="toggleArchived" ${UI.showArchived ? 'checked' : ''}> Show archived</label>
      <button class="btn sm primary" data-act="newAccount">${icon('plus')} Add</button></div>
    <div class="stack">${groupHTML || '<div class="card empty"><b>No accounts yet</b></div>'}</div>`;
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
actions.toggleArchived = el => { UI.showArchived = el.checked; rerender(); };
actions.newAccount = () => accountForm();
actions.openAccount = el => openAccount(el.dataset.id);
export function openAccount(id) {
  const a = get('accounts', id); if (!a) return;
  const bal = balances()[id] || 0;
  const list = txs().filter(t => t.accountId === id || t.toAccountId === id).sort((x, y) => (y.date + y.time).localeCompare(x.date + x.time));
  const inv = a.type === 'investment';
  const el = openSheet({
    title: a.name, wide: true,
    body: `<div class="muted small">${esc(ACCOUNT_TYPES[a.type]?.label)} · ${esc(a.currency)}</div><div style="font-size:30px;font-weight:800" class="num">${fmt(bal, a.currency)}</div>
      ${a.currency !== mainCur() ? `<div class="muted num">≈ ${fmt(bal * rateOf(a.currency))}</div>` : ''}${a.note ? `<p class="small muted">${esc(a.note)}</p>` : ''}
      <div class="row wrap" style="margin:14px 0"><button class="btn primary" data-a="bal">${inv ? '📈 Update value' : '⚖️ Update balance'}</button><button class="btn" data-a="xfer">${icon('arrows')} Transfer</button><button class="btn" data-a="edit">${icon('edit')} Edit</button></div>
      ${inv ? '<div class="callout small" style="margin-bottom:14px">Investment accounts are tracked by value. When you check MooMoo, Webull or IBKR, tap Update value and enter what it shows. The change is recorded as a value update, so it never counts as income or spending.</div>' : ''}
      <h3>Activity</h3>${list.length ? `<div class="card" style="box-shadow:none;border:1px solid var(--line)"><ul class="txlist">${list.slice(0, 60).map(t => txRow(t, { showDate: true })).join('')}</ul></div>${list.length > 60 ? `<p class="small muted">Showing the latest 60 of ${list.length}.</p>` : ''}` : '<p class="small muted">No activity yet.</p>'}`,
  });
  el.addEventListener('click', e => {
    const k = e.target.closest('[data-a]')?.dataset.a; if (!k) return;
    closeSheet();
    setTimeout(() => { if (k === 'bal') balanceForm(a); if (k === 'edit') accountForm(a); if (k === 'xfer') openTxForm({ type: 'transfer', accountId: a.id }); }, 50);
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
    put('transactions', { type: 'adjust', accountId: a.id, amount: d, date: $('#b-date', el).value || today(), time: nowTime(), note: inv ? 'Value update' : 'Balance correction', source: 'manual' });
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
  const f = tx ? { ...tx } : { type: type || 'expense', amount: '', accountId: accountId || lastAcc, toAccountId: '', categoryId: null, note: '', details: '', date: date || (UI.selDay && UI.route === 'daily' ? UI.selDay : today()), time: nowTime(), ...(prefill || {}) };
  if (f.type === 'transfer' && !f.toAccountId) f.toAccountId = accountsSorted().find(a => a.id !== f.accountId)?.id || '';
  f.enterCur = f.origCurrency || accCur(f.accountId);
  f.enterAmount = f.origCurrency ? f.origAmount : f.amount;
  f.repeat = 'none';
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
      : isAdj ? '' : `<div class="field"><div class="labrow"><span class="lab">Category</span><button type="button" class="link small" data-editcats>${icon('edit')} Edit categories</button></div>
        <div class="catgrid">${top.map(c => `<button type="button" class="catbtn" data-cat="${esc(c.id)}" aria-pressed="${selTop === c.id}" title="Right-click or long-press to edit"><span class="e">${esc(c.emoji || '🏷️')}</span>${esc(c.name)}</button>`).join('')}<button type="button" class="catbtn addcat" data-newcat><span class="e">${icon('plus')}</span>New</button></div>
        ${selTop ? `<div class="chips subchips">${subs.map(c => `<button type="button" class="chip" data-cat="${esc(c.id)}" aria-pressed="${f.categoryId === c.id}">${esc(c.name)}</button>`).join('')}<button type="button" class="chip addchip" data-newsub>${icon('plus')} ${subs.length ? 'Sub' : 'Add subcategory'}</button></div>` : ''}</div>`}`;
    const right = `${recent.length ? `<div class="field"><span class="lab">Recent</span><div class="chips">${recent.map(t => `<button type="button" class="chip" data-recent="${esc(t.id)}"><span class="e">${esc(catEmoji(catOf(t.categoryId)))}</span>${esc(t.note)}</button>`).join('')}</div></div>` : ''}
      ${f.type !== 'transfer' ? `<div class="field"><span class="lab">Account</span><div class="chips">${accs.map(a => accChip(a, 'accountId')).join('')}<button type="button" class="chip addchip" data-newacc="accountId">${icon('plus')} New</button></div></div>` : ''}
      <label class="field"><span class="lab">Description</span><input class="input" id="f-note" list="f-notes" value="${esc(f.note || '')}" placeholder="${f.type === 'income' ? 'e.g. November salary' : f.type === 'transfer' ? 'e.g. Top up YouTrip' : 'e.g. Sukiya'}" autocomplete="off"><datalist id="f-notes">${notes.map(n => `<option value="${esc(n)}">`).join('')}</datalist><span class="hint" id="f-rulehint"></span></label>
      <div class="field"><div class="labrow"><span class="lab">Date & time</span><span class="chips"><button type="button" class="chip sm" data-day="0" aria-pressed="${f.date === today()}">Today</button><button type="button" class="chip sm" data-day="-1" aria-pressed="${f.date === addDays(today(), -1)}">Yesterday</button></span></div>
        <div class="two"><input class="input" type="date" id="f-date" value="${esc(f.date)}" aria-label="Date"><input class="input" type="time" id="f-time" value="${esc(f.time || '')}" aria-label="Time"></div></div>
      <label class="field"><span class="lab">Details (optional)</span><textarea class="input" id="f-details" rows="2" placeholder="Anything worth remembering">${esc(f.details || '')}</textarea></label>
      ${!tx && !isAdj ? `<label class="field"><span class="lab">Repeat</span><select class="input" id="f-repeat"><option value="none">Doesn't repeat</option><option value="weekly" ${f.repeat === 'weekly' ? 'selected' : ''}>Every week</option><option value="monthly" ${f.repeat === 'monthly' ? 'selected' : ''}>Every month</option><option value="yearly" ${f.repeat === 'yearly' ? 'selected' : ''}>Every year</option></select><span class="hint">Logged for you on each date, e.g. salary or Spotify.</span></label>` : ''}
      ${tx?.recurringId ? `<p class="small muted">${icon('repeat')} Part of a repeating entry. <button type="button" class="link" data-recur="${esc(tx.recurringId)}">Edit the schedule</button></p>` : ''}`;
    return `<div class="txform"><div class="col">${left}</div><div class="col">${right}</div></div>`;
  };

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
    if (r && !catTouched && f.type !== 'transfer' && r.categoryId && catOf(r.categoryId)?.type === f.type) {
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
  }
  let rt; const debounceRule = () => { clearTimeout(rt); rt = setTimeout(applyRule, 350); };
  bindInputs();
  el.addEventListener('contextmenu', e => { const b = e.target.closest('[data-cat]'); if (b) { e.preventDefault(); readInputs(); editCategory({ id: b.dataset.cat }).then(() => redraw()); } });
  let pressT; el.addEventListener('pointerdown', e => { const b = e.target.closest('.catbtn[data-cat]'); if (!b || e.pointerType !== 'touch') return; pressT = setTimeout(() => { pressT = 'fired'; readInputs(); editCategory({ id: b.dataset.cat }).then(() => redraw()); }, 550); });
  el.addEventListener('pointerup', () => { if (pressT !== 'fired') clearTimeout(pressT); });
  el.addEventListener('click', e => {
    if (pressT === 'fired') { pressT = null; e.preventDefault(); return; }
    const x = e.target.closest('[data-newcat],[data-newsub],[data-editcats],[data-newacc],[data-recent],[data-day]');
    if (x) {
      readInputs();
      const ctype = f.type === 'income' ? 'income' : 'expense';
      if ('newcat' in x.dataset) editCategory({ type: ctype }).then(c => { if (c) { f.categoryId = c.id; catTouched = true; } redraw(); });
      else if ('newsub' in x.dataset) { const sel = catOf(f.categoryId); const parent = sel?.parentId || sel?.id; editCategory({ type: ctype, parentId: parent }).then(c => { if (c) { f.categoryId = c.id; catTouched = true; } redraw(); }); }
      else if ('editcats' in x.dataset) openCategoryManager(ctype, () => { if (f.categoryId && !get('categories', f.categoryId)) f.categoryId = null; redraw(); });
      else if (x.dataset.newacc) { const key = x.dataset.newacc; accountForm(null, rec => { f[key] = rec.id; if (key === 'accountId') f.enterCur = rec.currency; redraw(); }); }
      else if (x.dataset.recent) { const t = get('transactions', x.dataset.recent); if (t) { f.note = t.note; if (t.categoryId && get('categories', t.categoryId)) { f.categoryId = t.categoryId; catTouched = true; } if (get('accounts', t.accountId)) { f.accountId = t.accountId; f.enterCur = accCur(t.accountId); } redraw(); $('#f-amt', el)?.focus(); } }
      else if (x.dataset.day) { f.date = addDays(today(), +x.dataset.day); redraw(); }
      return;
    }
    const t = e.target.closest('[data-type],[data-cat],[data-k],[data-recur]'); if (!t) return;
    if (t.dataset.type) { readInputs(); f.type = t.dataset.type; if (catOf(f.categoryId)?.type !== f.type) { f.categoryId = null; catTouched = false; } if (f.type === 'transfer' && (!f.toAccountId || f.toAccountId === f.accountId)) f.toAccountId = accountsSorted().find(a => a.id !== f.accountId)?.id || ''; redraw(); }
    else if (t.dataset.cat) { const id = t.dataset.cat; f.categoryId = f.categoryId === id && catOf(id)?.parentId ? catOf(id).parentId : id; catTouched = true; redraw(); }
    else if (t.dataset.k) { readInputs(); f[t.dataset.k] = t.dataset.v; if (t.dataset.k === 'accountId' && f.toAccountId === f.accountId) f.toAccountId = accountsSorted().find(a => a.id !== f.accountId)?.id || ''; if (t.dataset.k === 'accountId' && !tx) f.enterCur = accCur(f.accountId); redraw(); convertCharged(); convertTo(); }
    else if (t.dataset.recur) { closeSheet(); setTimeout(() => editRecurring(t.dataset.recur), 50); }
  });

  async function save(more = false) {
    readInputs();
    const v = evalAmount(f.enterAmount);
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
  el.querySelector('[data-dup]')?.addEventListener('click', () => { closeSheet(); const { id, updatedAt, recurringId, ...rest } = tx; setTimeout(() => openTxForm({ prefill: { ...rest, date: today(), time: nowTime(), source: 'manual' } }), 60); });
  el.querySelector('[data-del]')?.addEventListener('click', () => {
    closeSheet();
    const r = del('transactions', tx.id);
    toast(`Deleted ${tx.note || 'transaction'}`, { action: 'Undo', onAction: () => undelete('transactions', r.id) });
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
