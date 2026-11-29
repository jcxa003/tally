// Plan tab: budgets, net worth goal, savings goals, and bills & repeating entries.
import { budgetsSection } from './budgets.js';
import { S, all, get, put, del, undelete, settings, setSettings, today, thisMonth, addMonths, daysInMonth, monthLabel, dayLabel, mainCur, fmt, fmtShort, netWorth, accountsSorted, advanceDate, txs } from './core.js';
import { esc, icon, actions, openSheet, closeSheet, toast, confirmDialog, $, $$ } from './ui.js';
import { goalSaved } from './io.js';
import { txRow, catOf } from './views.js';

export function viewGoals() {
  return `<div class="goals-page">${budgetsSection()}<div class="sectionhead"><div class="grow"><h2>Net worth goal</h2></div></div>${netWorthGoalCard()}${savingsGoals()}${billsSection()}</div>`;
}

// ================= NET WORTH GOAL =================
const monthEnd = m => (m === thisMonth() ? today() : `${m}-${String(daysInMonth(m)).padStart(2, '0')}`);
export function nwHistory(n = 12) {
  const months = Array.from({ length: n }, (_, i) => addMonths(thisMonth(), i - n + 1));
  return { months, vals: months.map(m => netWorth(monthEnd(m)).total) };
}
function monthsBetween(a, b) { const [y1, m1] = a.split('-').map(Number), [y2, m2] = b.split('-').map(Number); return (y2 - y1) * 12 + (m2 - m1); }
// Average monthly change over the last 6 complete months (ignores months before any data).
export function nwPace() {
  const { vals } = nwHistory(7);
  const changes = []; for (let i = 1; i < vals.length; i++) if (vals[i - 1] !== 0 || vals[i] !== 0) changes.push(vals[i] - vals[i - 1]);
  return changes.length ? changes.reduce((a, b) => a + b, 0) / changes.length : 0;
}
export function nwGoalSummary() {
  const g = settings().nwGoal; if (!g?.target) return null;
  const now = netWorth().total, pace = nwPace(), left = g.target - now;
  const p = g.target ? Math.max(0, Math.min(1, now / g.target)) : 0;
  let eta = null; if (left > 0 && pace > 0) eta = addMonths(thisMonth(), Math.ceil(left / pace));
  const monthsLeft = g.date ? monthsBetween(thisMonth(), g.date) : null;
  const need = left > 0 && monthsLeft > 0 ? left / monthsLeft : null;
  return { g, now, pace, left, p, eta, need, monthsLeft };
}
function netWorthGoalCard() {
  const s = nwGoalSummary();
  if (!s) return `<section class="card pad nwgoal-empty"><div class="row"><span style="font-size:30px">🏔️</span><div class="grow"><h3 style="margin:0">Set a net worth goal</h3><div class="small muted">A bigger-picture target across cash, savings and investments, like $100,000 by 2028. Tally tracks your pace and tells you when you'll get there.</div></div><button class="btn primary" data-act="editNwGoal">Set goal</button></div></section>`;
  const { g, now, pace, left, p, eta, need, monthsLeft } = s;
  const reached = left <= 0;
  let verdict;
  if (reached) verdict = `<span class="pill">🎉 Reached</span>`;
  else if (g.date && eta) verdict = eta <= g.date ? `<span class="pill">✓ On track</span>` : `<span class="pill warn">⚠ Behind</span>`;
  else if (pace <= 0) verdict = `<span class="pill warn">⚠ Not growing lately</span>`;
  else verdict = '';
  const lines = [];
  lines.push(`Recent pace: <b class="num ${pace >= 0 ? 'inc' : 'exp'}">${fmt(pace, mainCur(), { sign: true })}</b> a month (last 6 months)`);
  if (!reached && eta) lines.push(`At that pace you'll reach it around <b>${esc(monthLabel(eta, { month: 'long', year: 'numeric' }))}</b>`);
  if (!reached && need) lines.push(`To hit it by ${esc(monthLabel(g.date, { month: 'short', year: 'numeric' }))}: <b class="num">${fmt(need)}</b> a month`);
  if (g.date && monthsLeft <= 0 && !reached) lines.push('The target date has passed. Edit the goal to set a new one.');
  return `<section class="card pad nwgoal"><div class="row"><div class="grow"><div class="small muted">Net worth goal</div><div class="nwbig num">${fmt(now)} <span class="muted">of ${fmt(g.target)}</span></div></div>${verdict}<button class="iconbtn" data-act="editNwGoal" aria-label="Edit net worth goal">${icon('edit')}</button></div>
    <div class="meter"><div class="fill" style="width:${p * 100}%"></div></div>
    <div class="row small muted"><span class="grow">${Math.round(p * 100)}% there${reached ? '' : ` · ${fmt(left)} to go`}</span>${g.date ? `<span>Target: ${esc(monthLabel(g.date, { month: 'short', year: 'numeric' }))}</span>` : ''}</div>
    <div class="nwgoal-body"><div class="nwchart">${projectionChart(s)}</div><ul class="nwfacts">${lines.map(l => `<li>${l}</li>`).join('')}</ul></div></section>`;
}
function projectionChart({ g, pace }) {
  const hist = nwHistory(12);
  const end = g.date && g.date > thisMonth() ? g.date : addMonths(thisMonth(), 12);
  const ahead = Math.min(48, monthsBetween(thisMonth(), end));
  const months = [...hist.months, ...Array.from({ length: ahead }, (_, i) => addMonths(thisMonth(), i + 1))];
  const n = months.length, last = hist.vals[hist.vals.length - 1];
  const proj = Array.from({ length: ahead }, (_, i) => last + pace * (i + 1));
  const all_ = [...hist.vals, ...proj, g.target];
  const lo = Math.min(...all_), hi = Math.max(...all_), pad = (hi - lo) * 0.08 || hi * 0.1;
  const min = Math.max(lo > 0 ? 0 : lo - pad, lo - pad), max = hi + pad;
  const W = 600, H = 220, T = 18, B = 28, Rm = 8;
  const x = i => (i * (W - Rm)) / (n - 1), y = v => T + (H - T - B) * (1 - (v - min) / (max - min || 1));
  const histPath = hist.vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const projPath = `M${x(hist.vals.length - 1)},${y(last)} ` + proj.map((v, i) => `L${x(hist.vals.length + i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Net worth history and projection towards your goal">`;
  s += `<line x1="0" x2="${W}" y1="${y(g.target)}" y2="${y(g.target)}" stroke="var(--income)" stroke-width="1.5" stroke-dasharray="4 5"/><text class="lbl" x="4" y="${y(g.target) - 7}" style="fill:var(--income);font-weight:600">Goal ${esc(fmtShort(g.target))}</text>`;
  s += `<path d="${histPath}" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linejoin="round"/>`;
  if (ahead) s += `<path d="${projPath}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-dasharray="7 6" opacity=".6"/>`;
  s += `<circle cx="${x(hist.vals.length - 1)}" cy="${y(last)}" r="5" fill="var(--accent)" stroke="var(--surface)" stroke-width="2"/>`;
  s += `<text class="lbl" x="${x(hist.vals.length - 1)}" y="${H - 6}" text-anchor="middle" style="font-weight:600">Now</text><text class="lbl" x="2" y="${H - 6}">${esc(monthLabel(months[0], { month: 'short', year: '2-digit' }))}</text><text class="lbl" x="${W - 2}" y="${H - 6}" text-anchor="end">${esc(monthLabel(months[n - 1], { month: 'short', year: '2-digit' }))}</text>`;
  const step = (W - Rm) / (n - 1);
  months.forEach((m, i) => { const v = i < hist.vals.length ? hist.vals[i] : proj[i - hist.vals.length]; s += `<rect x="${x(i) - step / 2}" y="0" width="${step}" height="${H}" fill="transparent" data-tip="${esc(monthLabel(m, { month: 'short', year: 'numeric' }))}: ${esc(fmt(v))}${i >= hist.vals.length ? ' (projected)' : ''}"/>`; });
  return s + `</svg><div class="legend-inline small"><span><i style="background:var(--accent)"></i>Actual</span><span><i class="dash" style="border-color:var(--accent)"></i>At recent pace</span><span><i class="dash" style="border-color:var(--income)"></i>Goal</span></div>`;
}
actions.editNwGoal = () => {
  const g = settings().nwGoal || {};
  const now = netWorth().total;
  const el = openSheet({
    title: 'Net worth goal',
    body: `<p class="small muted" style="margin-top:0">Your net worth today is <b class="num">${fmt(now)}</b>: cash, bank, savings and investments, minus cards and loans.</p>
      <label class="field"><span class="lab">Target (${esc(mainCur())})</span><input class="input num" id="nw-t" inputmode="decimal" value="${esc(g.target || '')}" placeholder="e.g. 100,000" autofocus></label>
      <div class="chips" style="margin:-6px 0 14px">${[50000, 100000, 250000, 500000].filter(v => v > now).slice(0, 3).map(v => `<button type="button" class="chip" data-v="${v}">${fmt(v, mainCur(), { compact: true })}</button>`).join('')}</div>
      <label class="field"><span class="lab">Reach it by (optional)</span><input class="input" type="month" id="nw-d" value="${esc(g.date || '')}" min="${thisMonth()}"></label>`,
    foot: `${g.target ? '<button class="btn danger" data-clear>Remove goal</button>' : ''}<button class="btn primary" data-save>Save goal</button>`,
  });
  el.addEventListener('click', e => { const c = e.target.closest('[data-v]'); if (c) $('#nw-t', el).value = c.dataset.v; });
  el.querySelector('[data-save]').onclick = () => {
    const t = parseFloat($('#nw-t', el).value.replace(/,/g, ''));
    if (!(t > 0)) { toast('Enter a target amount'); return; }
    setSettings({ nwGoal: { target: t, date: $('#nw-d', el).value || '' } }); closeSheet(); toast('Net worth goal saved');
  };
  el.querySelector('[data-clear]')?.addEventListener('click', () => { setSettings({ nwGoal: null }); closeSheet(); toast('Net worth goal removed'); });
};

// ================= SAVINGS GOALS =================
function savingsGoals() {
  const goals = all('goals').sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0) || (a.order ?? 0) - (b.order ?? 0));
  const open = goals.filter(g => !g.done);
  const head = `<div class="sectionhead"><div class="grow"><h2>Savings goals</h2><div class="small muted">${open.length ? `${fmt(open.reduce((s, g) => s + Math.min(goalSaved(g), g.target || Infinity), 0))} saved towards ${open.length} goal${open.length === 1 ? '' : 's'}` : 'Pots of money for things you want'}</div></div>
    <button class="btn sm primary" data-act="newGoal">${icon('plus')} New goal</button></div>`;
  if (!goals.length) return head + `<div class="card empty"><div class="big">🎯</div><b>What are you saving for?</b><p>A trip to Japan, a new camera, an emergency fund. Set a target and watch it fill up.</p><button class="btn primary" data-act="newGoal">${icon('plus')} Create your first goal</button></div>`;
  return head + `<div class="goalgrid">${goals.map(goalCard).join('')}</div>`;
}
function ring(p, emoji) {
  const R = 32, C = 2 * Math.PI * R;
  return `<div class="ring"><svg viewBox="0 0 74 74"><circle class="bgc" cx="37" cy="37" r="${R}" stroke-width="8" fill="none"/><circle class="fg" cx="37" cy="37" r="${R}" stroke-width="8" fill="none" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - Math.min(1, p))}"/></svg><span class="em">${esc(emoji || '🎯')}</span></div>`;
}
function goalPlan(g, saved) {
  if (g.done) return 'Completed 🎉';
  const left = (g.target || 0) - saved;
  if (left <= 0) return 'Target reached. Mark it complete when you\'re ready.';
  if (!g.deadline) return `${fmt(left)} to go`;
  const [y, m] = g.deadline.split('-').map(Number), n = new Date();
  const months = (y - n.getFullYear()) * 12 + (m - 1 - n.getMonth()) + 1;
  if (months <= 0) return `${fmt(left)} to go · deadline passed`;
  return `${fmt(left / months)} a month to reach it by ${monthLabel(g.deadline, { month: 'short', year: 'numeric' })}`;
}
function goalCard(g) {
  const saved = goalSaved(g), p = g.target ? saved / g.target : 0;
  return `<button class="card goal ${g.done ? 'done' : ''}" data-act="openGoal" data-id="${esc(g.id)}">${ring(p, g.emoji)}
    <div><div class="nm">${esc(g.name)}</div><div class="num"><span class="pct">${Math.round(p * 100)}%</span> <span class="muted small">${fmt(saved)} of ${fmt(g.target)}</span></div>
    <div class="small muted" style="margin-top:2px">${esc(goalPlan(g, saved))}</div></div></button>`;
}
actions.newGoal = () => goalForm();
actions.openGoal = el => openGoal(el.dataset.id);
function openGoal(id) {
  const g = get('goals', id); if (!g) return;
  const saved = goalSaved(g), p = g.target ? saved / g.target : 0;
  const entries = all('goalEntries').filter(e => e.goalId === id).sort((a, b) => b.date.localeCompare(a.date));
  const linked = g.accountId && get('accounts', g.accountId);
  const el = openSheet({
    title: g.name,
    body: `<div class="row" style="gap:16px">${ring(p, g.emoji)}<div><div style="font-size:26px;font-weight:800" class="num">${fmt(saved)}</div><div class="muted">of ${fmt(g.target)} · ${Math.round(p * 100)}%</div></div></div>
      <p class="small" style="margin:14px 0">${esc(goalPlan(g, saved))}</p>
      ${linked ? `<div class="callout small">This goal follows the balance of <b>${esc(linked.name)}</b>. Move money into that account and the goal fills up by itself.</div>` : `
      <div class="row" style="margin-bottom:14px"><button class="btn primary grow" data-g="add">${icon('plus')} Add money</button><button class="btn grow" data-g="take">Take money out</button></div>
      <h3>History</h3>${entries.length ? `<ul class="txlist">${entries.map(e => `<li><div class="tx"><span class="ico">${e.amount >= 0 ? '💰' : '↩️'}</span><div class="main-l"><div class="title">${esc(e.note || (e.amount >= 0 ? 'Added' : 'Taken out'))}</div><div class="sub">${esc(dayLabel(e.date, { day: 'numeric', month: 'short', year: 'numeric' }))}</div></div><div class="right"><div class="amt num ${e.amount >= 0 ? 'inc' : 'exp'}">${fmt(e.amount, mainCur(), { sign: true })}</div></div><button class="iconbtn" data-del="${esc(e.id)}" aria-label="Delete entry">${icon('trash')}</button></div></li>`).join('')}</ul>` : '<p class="small muted">No money added yet.</p>'}`}`,
    foot: `<button class="btn" data-g="edit">${icon('edit')} Edit</button><button class="btn ${g.done ? '' : 'primary'}" data-g="done">${g.done ? 'Reopen goal' : `${icon('check')} Mark complete`}</button>`,
  });
  el.addEventListener('click', async e => {
    const b = e.target.closest('[data-g],[data-del]'); if (!b) return;
    if (b.dataset.del) { const r = del('goalEntries', b.dataset.del); closeSheet(); setTimeout(() => openGoal(id), 50); toast('Entry removed', { action: 'Undo', onAction: () => undelete('goalEntries', r.id) }); return; }
    const k = b.dataset.g;
    if (k === 'edit') { closeSheet(); setTimeout(() => goalForm(g), 50); }
    if (k === 'done') { put('goals', { ...g, done: !g.done }); closeSheet(); if (!g.done) toast(`Goal complete: ${g.name} 🎉`); }
    if (k === 'add' || k === 'take') { closeSheet(); setTimeout(() => goalMoney(g, k === 'take'), 50); }
  });
}
function goalMoney(g, take) {
  const el = openSheet({
    title: take ? `Take out of ${g.name}` : `Add to ${g.name}`,
    body: `<div class="amount-box ${take ? 'expense' : 'income'}"><input id="gm-amt" inputmode="decimal" placeholder="0.00" autofocus aria-label="Amount"><span class="muted">${esc(mainCur())}</span></div>
      <label class="field"><span class="lab">Date</span><input class="input" type="date" id="gm-date" value="${today()}"></label>
      <label class="field"><span class="lab">Note (optional)</span><input class="input" id="gm-note" placeholder="${take ? 'e.g. Paid deposit' : 'e.g. November savings'}"></label>`,
    foot: `<button class="btn" data-close2>Cancel</button><button class="btn primary" data-save>${take ? 'Take out' : 'Add money'}</button>`,
  });
  el.querySelector('[data-close2]').onclick = closeSheet;
  const save = () => {
    const v = parseFloat(String($('#gm-amt', el).value).replace(/,/g, ''));
    if (!(v > 0)) { $('#gm-amt', el).focus(); toast('Enter an amount first'); return; }
    put('goalEntries', { goalId: g.id, date: $('#gm-date', el).value || today(), amount: take ? -v : v, note: $('#gm-note', el).value.trim() });
    closeSheet();
    const saved = goalSaved(g);
    toast(saved >= g.target ? `You've reached ${g.name}! 🎉` : `${take ? 'Took out' : 'Added'} ${fmt(v)} · ${fmt(g.target - saved)} to go`);
  };
  el.querySelector('[data-save]').onclick = save;
  el.addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
}
function goalForm(g = null) {
  const f = g ? { ...g } : { name: '', emoji: '🎯', target: '', deadline: '', accountId: '' };
  const emojis = ['🎯', '✈️', '🗾', '📷', '💻', '🏠', '🚗', '🛟', '🎓', '💍', '🎮', '🏍️', '🐶', '📈'];
  const accs = accountsSorted().map(a => `<option value="${esc(a.id)}" ${f.accountId === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('');
  const el = openSheet({
    title: g ? 'Edit goal' : 'New goal',
    body: `<label class="field"><span class="lab">What are you saving for?</span><input class="input" id="g-name" value="${esc(f.name)}" placeholder="e.g. Japan trip" autofocus></label>
      <div class="field"><span class="lab">Icon</span><div class="chips">${emojis.map(e => `<button type="button" class="chip" data-emoji="${e}" aria-pressed="${f.emoji === e}"><span class="e">${e}</span></button>`).join('')}<input class="input" id="g-emoji" value="${esc(f.emoji)}" style="width:64px;height:38px;text-align:center" aria-label="Custom emoji"></div></div>
      <div class="two"><label class="field"><span class="lab">Target (${esc(mainCur())})</span><input class="input" id="g-target" inputmode="decimal" value="${esc(f.target)}" placeholder="3,000"></label>
      <label class="field"><span class="lab">Reach it by (optional)</span><input class="input" type="month" id="g-deadline" value="${esc(f.deadline || '')}"></label></div>
      <label class="field"><span class="lab">How should progress be tracked?</span><select class="input" id="g-acc"><option value="">I'll add money to it myself</option>${accs ? `<optgroup label="Follow an account's balance">${accs}</optgroup>` : ''}</select>
      <div class="hint">Pick an account if you keep this money in a separate pot, like a savings account.</div></label>`,
    foot: `${g ? `<button class="btn danger" data-delg>${icon('trash')} Delete</button>` : ''}<button class="btn primary" data-save>${g ? 'Save changes' : 'Create goal'}</button>`,
  });
  el.addEventListener('click', e => { const b = e.target.closest('[data-emoji]'); if (b) { $$('[data-emoji]', el).forEach(x => x.setAttribute('aria-pressed', x === b)); $('#g-emoji', el).value = b.dataset.emoji; } });
  el.querySelector('[data-save]').onclick = () => {
    const name = $('#g-name', el).value.trim(), target = parseFloat($('#g-target', el).value.replace(/,/g, ''));
    if (!name) { toast('Give your goal a name'); $('#g-name', el).focus(); return; }
    if (!(target > 0)) { toast('Set a target amount'); $('#g-target', el).focus(); return; }
    const rec = put('goals', { ...(g || {}), name, emoji: $('#g-emoji', el).value.trim() || '🎯', target, deadline: $('#g-deadline', el).value || '', accountId: $('#g-acc', el).value || null, order: g?.order ?? all('goals').length });
    closeSheet();
    toast(g ? 'Goal updated' : `Goal created: ${rec.name}`);
  };
  el.querySelector('[data-delg]')?.addEventListener('click', async () => {
    closeSheet();
    if (await confirmDialog({ title: 'Delete this goal?', message: `"${g.name}" and its history will be removed. Your accounts aren't affected.` })) { del('goals', g.id); toast('Goal deleted', { action: 'Undo', onAction: () => undelete('goals', g.id) }); }
  });
}


// ================= BILLS & REPEATING =================
function billsSection() {
  const list = all('recurring').sort((a, b) => (a.paused ? 1 : 0) - (b.paused ? 1 : 0) || (a.nextDate || '').localeCompare(b.nextDate || ''));
  const freq = r => ({ daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[r.freq]);
  const perMonth = r => { const k = { daily: 30.4, weekly: 4.35, monthly: 1, yearly: 1 / 12 }[r.freq] / (r.interval || 1); return (r.template.amount || 0) * k; };
  const out = list.filter(r => !r.paused && r.template.type === 'expense').reduce((s, r) => s + perMonth(r), 0);
  const inn = list.filter(r => !r.paused && r.template.type === 'income').reduce((s, r) => s + perMonth(r), 0);
  const head = `<div class="sectionhead"><div class="grow"><h2>Bills & repeating</h2><div class="small muted">${list.length ? `About <b class="num exp">${fmt(out)}</b> out${inn ? ` and <b class="num inc">${fmt(inn)}</b> in` : ''} each month. Logged automatically on their dates.` : 'Salary, rent, subscriptions: add them once and they log themselves.'}</div></div>
    <button class="btn sm primary" data-act="editRecurring">${icon('plus')} Add</button></div>`;
  if (!list.length) return head + `<div class="card empty"><div class="big">🔁</div><b>No repeating entries yet</b><p>Add your salary, phone bill, Spotify or rent once, and Tally logs them on schedule.</p><button class="btn primary" data-act="editRecurring">${icon('plus')} Add one</button></div>`;
  return head + `<section class="card"><ul class="setlist">${list.map(r => { const c = catOf(r.template.categoryId); return `<li><button class="setitem" data-act="editRecurring" data-id="${esc(r.id)}"><span class="e">${r.template.type === 'transfer' ? '↔️' : esc(c?.emoji || '🔁')}</span><span class="grow"><div class="t">${esc(r.template.note || (c ? c.name : 'Repeating entry'))}</div><div class="d">Every ${r.interval > 1 ? r.interval + ' ' + freq(r) + 's' : freq(r)} · ${r.paused ? 'paused' : 'next ' + esc(dayLabel(r.nextDate, { weekday: 'short', day: 'numeric', month: 'short' }))}${r.endDate ? ' · ends ' + esc(r.endDate) : ''}</div></span>
    <span class="num ${r.template.type === 'income' ? 'inc' : r.template.type === 'expense' ? 'exp' : ''}" style="font-weight:700">${fmt(r.template.type === 'expense' ? -r.template.amount : r.template.amount, get('accounts', r.template.accountId)?.currency)}</span></button></li>`; }).join('')}</ul></section>`;
}
