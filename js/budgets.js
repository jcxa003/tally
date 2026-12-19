// Budgets: monthly limits per category or overall, optional rollover, and alerts at 80% / 100%.
import {
  S, all, get, raw, put, del, changed, settings, setSettings, persistDevice, monthTx, topCat, txMain, catsOf,
  thisMonth, addMonths, daysInMonth, parseYMD, today, monthLabel, fmt, mainCur,
} from './core.js';
import { esc, icon, actions, openSheet, closeSheet, toast, $, $$ } from './ui.js';
import { UI } from './views.js';

const catRec = id => get('categories', id) || raw('categories', id);
const catEmo = c => c?.emoji || '🏷️';
export const budgetMap = () => Object.fromEntries(all('budgets').map(b => [b.categoryId || '_total', b]));

// Spending per top category (and overall) in a month. Cached per render pass.
let cache = new Map(), cacheAt = 0;
function spentIn(mk) {
  if (Date.now() - cacheAt > 400) { cache = new Map(); cacheAt = Date.now(); }
  if (cache.has(mk)) return cache.get(mk);
  const m = { _total: 0 };
  for (const t of monthTx(mk)) if (t.type === 'expense') {
    const v = txMain(t); m._total += v;
    const c = topCat(t.categoryId); if (c) m[c.id] = (m[c.id] || 0) + v;
  }
  cache.set(mk, m);
  return m;
}
export const clearBudgetCache = () => { cache = new Map(); };

// Rollover: every month since rollover was switched on adds (budget − spent) to the next month.
// Underspending grows next month's limit; overspending shrinks it.
function carry(rec, key, mk) {
  if (!rec?.rollover) return 0;
  let m = rec.rolloverFrom || mk, sum = 0, guard = 0;
  while (m < mk && guard++ < 60) { sum += Number(rec.amount || 0) - (spentIn(m)[key] || 0); m = addMonths(m, 1); }
  return sum;
}

function line(key, rec, mk) {
  const spent = spentIn(mk)[key] || 0, base = Number(rec.amount || 0), c = carry(rec, key, mk);
  const limit = base + c;
  return { key, rec, cat: key === '_total' ? null : catRec(key), base, carry: c, limit, spent, left: limit - spent, pct: limit > 0 ? spent / limit : spent > 0 ? Infinity : 0, rollover: !!rec.rollover };
}

// Everything the screens need for one month.
export function budgetStatus(mk = thisMonth()) {
  const map = budgetMap();
  const cats = Object.entries(map).filter(([k]) => k !== '_total' && catRec(k) && !catRec(k).deleted).map(([k, r]) => line(k, r, mk));
  let total = null;
  if (map._total) total = line('_total', map._total, mk);
  else if (cats.length) {
    // No overall budget: the summary covers only the categories that have one, so spending
    // elsewhere doesn't count against limits you never set. That spending is reported separately.
    const limit = cats.reduce((s, x) => s + x.limit, 0), spent = cats.reduce((s, x) => s + x.spent, 0);
    total = { key: '_total', implied: true, unbudgeted: Math.max(0, spentIn(mk)._total - spent), nCats: cats.length, base: cats.reduce((s, x) => s + x.base, 0), carry: cats.reduce((s, x) => s + x.carry, 0), limit, spent, left: limit - spent, pct: limit > 0 ? spent / limit : 0 };
  }
  const days = daysInMonth(mk), isCur = mk === thisMonth();
  const dayN = isCur ? parseYMD(today()).getDate() : mk < thisMonth() ? days : 0;
  return { mk, total, cats, days, dayN, isCur, pace: days ? dayN / days : 0 };
}
export const hasBudgets = () => all('budgets').length > 0;
// The "running low" alert level, set in Settings > Alerts & reminders (70%, 80% or 90%).
export const warnAt = () => settings().budgetWarnAt || 0.8;
export const alertsOn = () => settings().budgetAlerts !== false;
export async function askNotifyPermission() {
  if (!('Notification' in window)) { toast("This browser can't show notifications"); return false; }
  const p = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
  if (p !== 'granted') { toast('Notifications are blocked. Allow them in your browser settings for this site.'); return false; }
  return true;
}

// One progress row (used on Plan).
export function budgetRow(b, { pace = 0, isCur = false } = {}) {
  const name = b.key === '_total' ? 'All spending' : b.cat?.name || 'Category';
  const emoji = b.key === '_total' ? '🧮' : catEmo(b.cat);
  const over = b.left < 0, warn = !over && b.pct >= warnAt();
  const p = Math.min(1, b.limit > 0 ? b.spent / b.limit : over ? 1 : 0);
  const carryTxt = b.rollover && Math.abs(b.carry) >= 0.005 ? `<span class="carry ${b.carry < 0 ? 'neg' : ''}" title="Rolled over from earlier months">↻ ${fmt(b.carry, mainCur(), { sign: true })}</span>` : b.rollover ? '<span class="carry" title="Unspent money carries into next month">↻ Rolls over</span>' : '';
  return `<button class="budrow ${over ? 'over' : warn ? 'warn' : ''}" ${b.key === '_total' ? 'data-act="openBudgets"' : `data-act="budCat" data-id="${esc(b.key)}"`}>
    <span class="ico">${esc(emoji)}</span>
    <span class="nm">${esc(name)}</span>
    <span class="amt num"><b>${fmt(b.spent)}</b> <span class="muted">of ${fmt(b.limit)}</span></span>
    <span class="meter thin"><span class="fill ${over ? 'over' : warn ? 'warn' : ''}" style="width:${p * 100}%"></span>${isCur && b.limit > 0 ? `<span class="pace" style="left:${pace * 100}%"></span>` : ''}</span>
    <span class="meta"><span>${over ? `⚠ ${fmt(-b.left)} over` : `${fmt(b.left)} left`}</span>${carryTxt}</span></button>`;
}

// Open a category's detail for this month's spending, whatever Stats was last showing.
actions.budCat = el => actions.catMonth({ dataset: { id: el.dataset.id, type: 'expense', m: thisMonth() } });

// The big number shows what's left or what's spent; tap it (or the switch) to flip. Remembered per device.
const showSpent = () => S.device.budShow === 'spent';
actions.budShow = el => { S.device.budShow = el.dataset.v; persistDevice(); changed({ coll: 'ui' }); };

// ---------- Plan tab section ----------
export function budgetsSection() {
  const st = budgetStatus();
  const head = (sub, btn) => `<div class="sectionhead"><div class="grow"><h2>Budgets</h2><div class="small muted">${sub}</div></div>${btn}</div>`;
  if (!st.total) {
    return head('Monthly spending limits, overall or per category.', '') + `<section class="card pad budget-empty"><div class="row wrap"><span style="font-size:30px">🎯</span>
      <div class="grow" style="min-width:220px"><b>Set your first budget</b><div class="small muted">Pick a limit for the month, or for the categories you want to watch. Tally warns you when one is running low and when it goes over, and unspent money can roll over to next month.</div></div>
      <button class="btn primary" data-act="openBudgets">Set budgets</button></div></section>`;
  }
  const t = st.total, over = t.left < 0;
  const remainingDays = st.days - st.dayN + 1;
  const perDay = t.left > 0 && st.isCur && remainingDays > 1 ? t.left / remainingDays : 0;
  const ahead = st.isCur && t.spent > t.limit * st.pace * 1.1;
  const pill = over ? `<span class="pill warn">⚠ Over by ${fmt(-t.left)}</span>` : ahead ? '<span class="pill warn">Ahead of pace</span>' : '<span class="pill">✓ On track</span>';
  const cats = [...st.cats].sort((a, b) => b.pct - a.pct);
  const bell = `<button class="link small" data-act="go" data-r="settings/alerts" title="Alerts & reminders">${alertsOn() ? `🔔 Alerts at ${Math.round(warnAt() * 100)}% and when over` : '🔕 Alerts off'}</button>`;
  return head(`${esc(monthLabel(st.mk, { month: 'long' }))} · day ${st.dayN} of ${st.days} · ${bell}`, `<button class="btn sm" data-act="openBudgets">${icon('edit')} Edit budgets</button>`)
    + `<section class="card budgets-card"><div class="budtop"><div class="row"><div class="grow"><div class="small muted">${t.implied ? `Your ${t.nCats} budgeted categor${t.nCats === 1 ? 'y' : 'ies'}` : 'Monthly budget'}${t.rollover && Math.abs(t.carry) >= 0.005 ? ` · includes ${fmt(t.carry, mainCur(), { sign: true })} rolled over` : ''}</div>
      ${showSpent()
        ? `<button class="big num budbig" data-act="budShow" data-v="left" title="Show what's left instead">${fmt(t.spent)} <span class="muted">spent of ${fmt(t.limit)}</span></button>`
        : `<button class="big num budbig" data-act="budShow" data-v="spent" title="Show what's spent instead">${fmt(over ? -t.left : t.left)} <span class="muted">${over ? 'over' : 'left'} of ${fmt(t.limit)}</span></button>`}</div>
      <div class="budright">${pill}<div class="seg sm" role="group" aria-label="Big number shows"><button data-act="budShow" data-v="left" aria-pressed="${!showSpent()}">Left</button><button data-act="budShow" data-v="spent" aria-pressed="${showSpent()}">Spent</button></div></div></div>
      <div class="meter"><div class="fill ${over ? 'over' : t.pct >= warnAt() ? 'warn' : ''}" style="width:${Math.min(100, t.pct * 100)}%"></div>${st.isCur ? `<div class="pace" style="left:${st.pace * 100}%" title="Where you'd be at an even pace"></div>` : ''}</div>
      <div class="small muted">${showSpent() ? (over ? `${fmt(-t.left)} over` : `${fmt(t.left)} left`) : `${fmt(t.spent)} spent`}${perDay ? ` · about <b class="num">${fmt(perDay)}</b> a day for the ${remainingDays === 1 ? 'last day' : `next ${remainingDays} days`}` : ''}</div>
      ${t.implied && t.unbudgeted >= 0.005 ? `<div class="small muted unbud">Plus <b class="num">${fmt(t.unbudgeted)}</b> in categories without a budget. <button class="link small" data-act="openBudgets">Set an overall budget</button> to count everything.</div>` : ''}</div>
      ${cats.length ? `<div class="budlist">${cats.map(b => budgetRow(b, st)).join('')}</div>` : `<div class="small muted" style="padding:0 16px 14px">Add category budgets to see which ones are running hot.</div>`}</section>`;
}

// ---------- Alerts ----------
// Remembers, per device and month, the highest level already announced (80 or 100) for each budget.
export function checkBudgetAlerts({ silent = false } = {}) {
  if (!hasBudgets()) return;
  clearBudgetCache();
  const st = budgetStatus(thisMonth());
  const mk = st.mk, seen = (S.device.budgetAlerts ||= {});
  let dirty = false;
  for (const k of Object.keys(seen)) if (!k.startsWith(mk)) { delete seen[k]; dirty = true; }
  const items = [...(st.total ? [st.total] : []), ...st.cats];
  const fresh = [];
  for (const b of items) {
    if (!(b.limit > 0)) continue;
    const level = b.pct >= 1 ? 100 : b.pct >= warnAt() ? 80 : 0;
    const k = `${mk}:${b.key}`, prev = seen[k] || 0;
    if (level !== prev) { seen[k] = level; dirty = true; if (level > prev) fresh.push({ ...b, level }); }
  }
  if (dirty) persistDevice();
  if (silent || settings().budgetAlerts === false || !fresh.length) return;
  const name = b => (b.key === '_total' ? 'Your monthly budget' : b.cat?.name || 'A budget');
  const msg = fresh.length === 1
    ? (fresh[0].level === 100 ? `⚠ ${name(fresh[0])} is over: ${fmt(fresh[0].spent)} of ${fmt(fresh[0].limit)}` : `${name(fresh[0])} is at ${Math.round(fresh[0].pct * 100)}%: ${fmt(fresh[0].left)} left this month`)
    : `⚠ Budgets to watch: ${fresh.map(b => `${name(b)} ${Math.round(b.pct * 100)}%`).join(', ')}`;
  toast(msg, { action: 'View', timeout: 8000, onAction: () => { location.hash = '#/goals'; } });
  if (settings().budgetNotify && document.visibilityState === 'hidden' && 'Notification' in window && Notification.permission === 'granted') {
    navigator.serviceWorker?.ready.then(r => r.showNotification('Tally budget alert', { body: msg.replace(/^⚠ /, ''), icon: 'icons/icon-192.png', tag: 'tally-budget' })).catch(() => {});
  }
}

// ---------- Editor ----------
function avgByCat() {
  const months = [1, 2, 3].map(i => addMonths(thisMonth(), -i)), avg = {};
  for (const m of months) { const s = spentIn(m); for (const [k, v] of Object.entries(s)) avg[k] = (avg[k] || 0) + v / 3; }
  return avg;
}
actions.openBudgets = () => openBudgets();
export function openBudgets() {
  clearBudgetCache();
  const cats = catsOf('expense');
  const b = budgetMap();
  const avg = avgByCat();
  const field = (key, emoji, name) => `<div class="budedit"><span class="ico">${esc(emoji)}</span><div class="grow" style="min-width:0"><div style="font-weight:600">${esc(name)}</div><div class="small muted">${avg[key] ? `Avg last 3 months: ${fmt(avg[key])}` : 'No recent spending'}</div></div>
    <input class="input num" inputmode="decimal" placeholder="No limit" data-budget="${esc(key)}" value="${b[key] ? b[key].amount : ''}" aria-label="Monthly budget for ${esc(name)}">
    <label class="rollchk" title="Unspent money carries into next month; overspending comes off it"><input type="checkbox" data-roll="${esc(key)}" ${b[key]?.rollover ? 'checked' : ''}> Roll over</label></div>`;
  const s = settings();
  const el = openSheet({
    title: 'Monthly budgets', wide: true,
    body: `<div class="alertstrip"><span class="e">🔔</span><div class="grow"><b>Alerts</b><div class="small muted">Warn me at <select class="input inline" id="bud-warn" aria-label="Warn at">${[0.7, 0.8, 0.9].map(v => `<option value="${v}" ${Math.abs(warnAt() - v) < 1e-9 ? 'selected' : ''}>${v * 100}%</option>`).join('')}</select> of a budget, and again when it goes over.</div>
        <label class="switch small" style="margin-top:6px"><input type="checkbox" id="bud-notify" ${s.budgetNotify ? 'checked' : ''}> Also as notifications when Tally is in the background</label></div>
        <label class="switch"><input type="checkbox" id="bud-alerts" ${alertsOn() ? 'checked' : ''}> On</label></div>
      <p class="muted small">Limits in ${esc(mainCur())} per month. Leave a box empty for no limit. <b>Roll over</b> carries what's left into next month (and takes overspending off it), starting from ${esc(monthLabel(thisMonth(), { month: 'long' }))}.</p>
      <div class="card flat" style="margin-bottom:12px">${field('_total', '🧮', 'All spending')}</div>
      <div class="card flat">${cats.map(c => field(c.id, c.emoji || '🏷️', c.name)).join('')}</div>`,
    foot: `<button class="btn" data-fill>Fill from my averages</button><button class="btn primary" data-save>Save budgets</button>`,
  });
  el.querySelector('[data-fill]').onclick = () => { $$('[data-budget]', el).forEach(i => { const v = avg[i.dataset.budget]; if (v && !i.value) i.value = Math.ceil(v / 10) * 10; }); toast('Filled empty boxes with your 3-month averages, rounded up'); };
  $('#bud-notify', el).onchange = async e => { if (e.target.checked && !(await askNotifyPermission())) e.target.checked = false; };
  el.querySelector('[data-save]').onclick = () => {
    for (const i of $$('[data-budget]', el)) {
      const key = i.dataset.budget, v = parseFloat(i.value.replace(/,/g, ''));
      const roll = $(`[data-roll="${CSS.escape(key)}"]`, el)?.checked || false;
      const cur = b[key];
      if (v > 0) {
        const rec = { ...(cur || {}), categoryId: key === '_total' ? null : key, amount: v, rollover: roll };
        if (roll && !cur?.rollover) rec.rolloverFrom = thisMonth();
        if (!cur || cur.amount !== v || !!cur.rollover !== roll) put('budgets', rec, { silent: true });
      } else if (cur) del('budgets', cur.id, { silent: true });
    }
    setSettings({ budgetAlerts: $('#bud-alerts', el).checked, budgetNotify: $('#bud-notify', el).checked, budgetWarnAt: +$('#bud-warn', el).value });
    clearBudgetCache();
    checkBudgetAlerts({ silent: true });
    changed({ coll: 'budgets' }); closeSheet(); toast('Budgets saved');
  };
}
