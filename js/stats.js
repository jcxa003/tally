// Stats tab: summary tiles, budget, category breakdown (list or donut), spending pace, monthly trend, cash flow.
import {
  S, persistDevice, onChange, offChange, all, get, put, del, changed, txs, txMain, totals, monthTx, topCat, catsOf, thisMonth, addMonths, daysInMonth, monthLabel, parseYMD,
  today, fmt, fmtShort, mainCur,
} from './core.js';
import { esc, icon, actions, openSheet, closeSheet, toast, $, $$, themeColors, activeThemeId } from './ui.js';
import { UI, txRow, catOf, catEmoji, rerenderView } from './views.js';
import { budgetStatus } from './budgets.js';

// Validated categorical palette (8 slots, fixed order). Slot 8 is unused: an 8th+ category folds into "Other".
const PAL = {
  light: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2'],
  dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef'],
};
const palette = () => (themeColors(activeThemeId()).dark ? PAL.dark : PAL.light);

// Colour follows the category, not this month's rank: the 7 biggest categories of all time keep their slot.
function colourSlots(type) {
  const tot = new Map();
  for (const t of txs()) if (t.type === type) { const c = topCat(t.categoryId); if (c) tot.set(c.id, (tot.get(c.id) || 0) + txMain(t)); }
  return new Map([...tot.entries()].sort((a, b) => b[1] - a[1]).slice(0, 7).map(([id], i) => [id, i]));
}

// ---------- period helpers ----------
// Stats has its own month, so browsing Stats never moves the Calendar (and the other way round).
const sm = () => (UI.statsMonth ||= thisMonth());
const isYear = () => UI.statsPeriod === 'year';
const year = () => sm().slice(0, 4);
function periodTx(offset = 0) {
  if (isYear()) { const y = String(+year() + offset); return txs().filter(t => t.date?.startsWith(y)); }
  return monthTx(addMonths(sm(), offset));
}
const periodLabel = (offset = 0) => isYear() ? String(+year() + offset) : monthLabel(addMonths(sm(), offset), { month: 'long', year: 'numeric' });
function breakdown(list, type) {
  const map = new Map();
  for (const t of list) if (t.type === type) { const c = topCat(t.categoryId); const k = c ? c.id : '_none'; map.set(k, (map.get(k) || 0) + txMain(t)); }
  return [...map.entries()].map(([id, total]) => ({ id, cat: id === '_none' ? null : catOf(id), total })).sort((a, b) => b.total - a.total);
}

actions.statsPeriod = el => { UI.statsPeriod = el.dataset.p; rerenderView(); };
actions.statsNav = el => {
  const d = +el.dataset.d;
  if (d === 0) UI.statsMonth = thisMonth();
  else UI.statsMonth = isYear() ? `${+year() + d}-${sm().slice(5)}` : addMonths(sm(), d);
  rerenderView();
};
actions.statsType = el => { UI.statsType = el.dataset.t; rerenderView(); };
actions.statsAllCats = () => { UI.statsAllCats = !UI.statsAllCats; rerenderView(); };
// Bars or donut is remembered on this device.
const statsView = () => S.device.statsView || 'list';
actions.statsView = el => { S.device.statsView = el.dataset.v; persistDevice(); rerenderView(); };
actions.gotoMonth = el => { UI.statsMonth = el.dataset.m; UI.statsPeriod = 'month'; rerenderView(); };

export function viewStats() {
  const type = UI.statsType;
  const list = periodTx(0), prev = periodTx(-1);
  const br = breakdown(list, type);
  const total = br.reduce((s, x) => s + x.total, 0);
  const prevTotal = breakdown(prev, type).reduce((s, x) => s + x.total, 0);
  const word = type === 'expense' ? 'spending' : 'income';

  const head = `<div class="statsbar">
    <div class="monthnav"><button class="iconbtn" data-act="statsNav" data-d="-1" aria-label="Previous">${icon('chevL')}</button><button class="label" data-act="statsNav" data-d="0" title="Back to now">${esc(periodLabel())}</button><button class="iconbtn" data-act="statsNav" data-d="1" aria-label="Next">${icon('chevR')}</button></div>
    ${(isYear() ? year() !== thisMonth().slice(0, 4) : sm() !== thisMonth()) ? `<button class="btn sm backnow" data-act="statsNav" data-d="0">${icon('chevL')} Back to ${isYear() ? 'this year' : 'this month'}</button>` : ''}
    <span class="grow"></span>
    <div class="seg" role="group" aria-label="Period"><button data-act="statsPeriod" data-p="month" aria-pressed="${!isYear()}">Month</button><button data-act="statsPeriod" data-p="year" aria-pressed="${isYear()}">Year</button></div>
    <div class="seg" role="group" aria-label="Show"><button class="exp" data-act="statsType" data-t="expense" aria-pressed="${type === 'expense'}">Spending</button><button class="inc" data-act="statsType" data-t="income" aria-pressed="${type === 'income'}">Income</button></div></div>`;

  // KPI tiles
  const change = prevTotal ? (total - prevTotal) / prevTotal : null;
  const bad = type === 'expense' ? change > 0 : change < 0;
  let perLabel, perVal;
  if (isYear()) { const months = year() === thisMonth().slice(0, 4) ? +thisMonth().slice(5) : 12; perLabel = 'Monthly average'; perVal = total / months; }
  else { const isCur = sm() === thisMonth(); const days = isCur ? parseYMD(today()).getDate() : daysInMonth(sm()); perLabel = 'Daily average'; perVal = total / (days || 1); }
  const top = br[0];
  // Budget: managed on Plan; here it's just the context for the month you're looking at.
  const bst = budgetStatus(sm());
  const budgets = Object.fromEntries(bst.cats.map(b => [b.key, b.limit]));
  if (bst.total) budgets._total = bst.total.limit;
  const bt = type === 'expense' && !isYear() && bst.total && bst.total.limit > 0 ? bst.total : null;
  const totalTile = bt
    ? (() => { const pct = total / bt.limit, left = bt.limit - total; return `<button class="kpi kpibud" data-act="go" data-r="goals" title="Budgets are managed on the Plan tab"><div class="k">Total ${word} · budget ${fmt(bt.limit)}</div><div class="v num exp">${fmt(total)}</div>
        <span class="meter thin"><span class="fill ${pct > 1 ? 'over' : pct >= 0.8 ? 'warn' : ''}" style="width:${Math.min(100, pct * 100)}%"></span></span><div class="s ${left < 0 ? 'exp' : ''}">${left >= 0 ? `${fmt(left)} left` : `${fmt(-left)} over budget`}</div></button>`; })()
    : `<div class="kpi"><div class="k">Total ${word}</div><div class="v num ${type === 'expense' ? 'exp' : 'inc'}">${fmt(total)}</div>${type === 'expense' && !isYear() && !bst.total ? '<button class="s link" data-act="openBudgets">Set a budget</button>' : ''}</div>`;
  const kpis = `<div class="kpis">
    ${totalTile}
    <div class="kpi"><div class="k">vs ${isYear() ? 'last year' : 'last month'}</div><div class="v num">${change == null ? '–' : `<span class="delta ${bad ? 'bad' : 'good'}">${change > 0 ? '▲' : '▼'} ${Math.abs(Math.round(change * 100))}%</span>`}</div><div class="s">${prevTotal ? fmt(prevTotal) + ' ' + (isYear() ? 'in ' + periodLabel(-1) : 'last month') : 'No data before'}</div></div>
    <div class="kpi"><div class="k">${perLabel}</div><div class="v num">${fmt(perVal)}</div></div>
    <div class="kpi"><div class="k">Biggest category</div><div class="v">${top ? `${esc(top.cat ? catEmoji(top.cat) : '❔')} ${esc(top.cat ? top.cat.name : 'Uncategorised')}` : '–'}</div>${top ? `<div class="s num">${fmt(top.total)} · ${Math.round(top.total / total * 100)}%</div>` : ''}</div></div>`;

  // Breakdown
  const view = statsView();
  const scale = isYear() ? 12 : 1;
  let body;
  if (!br.length) body = `<div class="empty"><div class="big">📊</div><b>No ${word} in ${esc(periodLabel())}</b><p>Pick another ${isYear() ? 'year' : 'month'}, or add a transaction.</p></div>`;
  else if (view === 'donut') body = donut(br, total, type);
  else body = `<ul class="bars">${(UI.statsAllCats || br.length <= 7 ? br : br.slice(0, 6)).map(x => {
    const b = x.cat && budgets[x.cat.id] ? budgets[x.cat.id] * scale : 0;
    const ratio = b ? x.total / b : x.total / br[0].total;
    return `<li><button class="bar-row" data-act="catDetail" data-id="${esc(x.id)}">
      <span class="ico">${esc(x.cat ? catEmoji(x.cat) : '❔')}</span><span class="name">${esc(x.cat ? x.cat.name : 'Uncategorised')}</span><span class="val num">${fmt(x.total)}</span>
      <span class="track"><span class="fill ${b && x.total > b ? 'over' : ''}" style="width:${Math.min(100, ratio * 100)}%"></span></span>
      <span class="meta"><span>${Math.round((x.total / total) * 100)}% of ${word}</span><span>${b ? (x.total > b ? `⚠ ${fmt(x.total - b)} over ${fmt(b)}` : `${fmt(b - x.total)} left of ${fmt(b)}`) : ''}</span></span></button></li>`;
  }).join('')}</ul>${br.length > 7 ? `<button class="btn sm showall" data-act="statsAllCats">${UI.statsAllCats ? 'Show fewer' : `Show all ${br.length} categories`}</button>` : ''}`;
  const breakdownCard = `<section class="card"><div class="cardhead"><h3>${type === 'expense' ? 'Spending' : 'Income'} by category</h3>
    <div class="seg sm" role="group" aria-label="Chart type"><button data-act="statsView" data-v="list" aria-pressed="${view === 'list'}">Bars</button><button data-act="statsView" data-v="donut" aria-pressed="${view === 'donut'}">Donut</button></div></div>${body}</section>`;

  // Aligned grid: budget summary across the top, then cards in pairs of similar height.
  // Cards in a row share one height; an unpaired last card spans the full width.
  const cards = [breakdownCard];
  if (!isYear() && type === 'expense') cards.push(paceCard(budgets));
  cards.push(trendCard(type));
  cards.push(cashFlowCard());
  // The category chart goes last: if it ends up alone on its row it gets the full width (12 months fit well).
  const odd = (cards.length + 1) % 2 === 1;
  cards.push(catTrendCard(type, br, budgets, odd));
  return head + kpis + `<div class="statgrid2">${cards.map((c, i) => (odd && i === cards.length - 1 ? c.replace('<section class="card', '<section class="span2 card') : c)).join('')}</div>`;
}

// ---------- Donut ----------
function donut(br, total, type) {
  const slots = colourSlots(type), pal = palette();
  const parts = [], other = { total: 0, names: [] };
  for (const x of br) {
    const s = x.cat ? slots.get(x.cat.id) : undefined;
    if (s === undefined) { other.total += x.total; other.names.push(x.cat ? x.cat.name : 'Uncategorised'); }
    else parts.push({ ...x, color: pal[s] });
  }
  if (other.total > 0) parts.push({ id: '_other', cat: null, total: other.total, color: 'var(--muted)', other: true, names: other.names });
  const R = 80, r = 52, C = 100;
  let a0 = -Math.PI / 2, arcs = '';
  const gap = parts.length > 1 ? 0.012 : 0;
  for (const p of parts) {
    const frac = p.total / total, a1 = a0 + frac * Math.PI * 2;
    const s = a0 + gap, e = Math.max(s + 0.001, a1 - gap), large = e - s > Math.PI ? 1 : 0;
    const pt = (ang, rad) => `${C + rad * Math.cos(ang)},${C + rad * Math.sin(ang)}`;
    const d = frac >= 0.9999 ? `M${C - R},${C} a${R},${R} 0 1,0 ${2 * R},0 a${R},${R} 0 1,0 ${-2 * R},0 M${C - r},${C} a${r},${r} 0 1,1 ${2 * r},0 a${r},${r} 0 1,1 ${-2 * r},0`
      : `M${pt(s, R)} A${R},${R} 0 ${large} 1 ${pt(e, R)} L${pt(e, r)} A${r},${r} 0 ${large} 0 ${pt(s, r)} Z`;
    const name = p.other ? `Everything else (${p.names.length})` : p.cat ? p.cat.name : 'Uncategorised';
    arcs += `<path d="${d}" fill="${p.color}" fill-rule="evenodd" class="slice" ${p.other ? '' : `data-act="catDetail" data-id="${esc(p.id)}"`} data-tip="${esc(name)}: ${esc(fmt(p.total))} (${Math.round(frac * 100)}%)" tabindex="0"/>`;
    a0 = a1;
  }
  const legend = parts.map(p => `<li><button class="legend-row" ${p.other ? `title="${esc(p.names.join(', '))}"` : `data-act="catDetail" data-id="${esc(p.id)}"`}><i style="background:${p.color}"></i><span class="grow">${esc(p.other ? '' : catEmoji(p.cat) + ' ')}${esc(p.other ? `Everything else: ${p.names.slice(0, 3).join(', ')}${p.names.length > 3 ? '…' : ''}` : p.cat ? p.cat.name : 'Uncategorised')}</span><span class="num">${fmt(p.total)}</span><span class="pct num">${Math.round(p.total / total * 100)}%</span></button></li>`).join('');
  return `<div class="donutwrap"><div class="donut"><svg viewBox="0 0 200 200" role="img" aria-label="Share of ${type === 'expense' ? 'spending' : 'income'} by category">${arcs}</svg>
    <div class="donut-center"><div class="small muted">Total</div><div class="num" style="font-weight:800">${fmt(total)}</div></div></div><ul class="legend">${legend}</ul></div>`;
}

// ---------- Spending pace: cumulative spend this month vs last month (and budget) ----------
function paceCard(budgets) {
  const mk = sm(), prevMk = addMonths(mk, -1), days = daysInMonth(mk);
  const cum = m => { const n = daysInMonth(m), a = new Array(n).fill(0); for (const t of monthTx(m)) if (t.type === 'expense') a[+t.date.slice(8) - 1] += txMain(t); for (let i = 1; i < n; i++) a[i] += a[i - 1]; return a; };
  const cur = cum(mk), prev = cum(prevMk);
  const isCur = mk === thisMonth(), upto = isCur ? parseYMD(today()).getDate() : days;
  const curShown = cur.slice(0, upto);
  const tb = budgets._total || Object.entries(budgets).filter(([k]) => k !== '_total').reduce((s, [, v]) => s + Number(v || 0), 0);
  const W = 600, H = 230, L = 8, Rm = 130, T = 16, B = 30;
  const max = Math.max(1, tb, ...cur, ...prev) * 1.05;
  const x = d => L + ((d - 1) / (days - 1)) * (W - L - Rm), y = v => T + (H - T - B) * (1 - v / max);
  const path = arr => arr.map((v, i) => `${i ? 'L' : 'M'}${x(i + 1).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const lastPrev = prev[prev.length - 1] || 0, lastCur = curShown[curShown.length - 1] || 0;
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Cumulative spending this month compared with last month">`;
  s += `<line class="grid" x1="${L}" x2="${W - Rm}" y1="${H - B}" y2="${H - B}"/>`;
  if (tb) s += `<line x1="${x(1)}" y1="${y(0)}" x2="${x(days)}" y2="${y(tb)}" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="2 5" vector-effect="non-scaling-stroke"/><text class="lbl" x="${x(days) + 8}" y="${y(tb) + 5}">Budget</text>`;
  s += `<path d="${path(prev.slice(0, Math.min(prev.length, days)))}" fill="none" stroke="var(--muted)" stroke-width="2" stroke-dasharray="6 5"/>`;
  s += `<path d="${path(curShown)}" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linejoin="round"/>`;
  if (curShown.length) s += `<circle cx="${x(curShown.length)}" cy="${y(lastCur)}" r="5" fill="var(--accent)" stroke="var(--surface)" stroke-width="2"/>`;
  // Direct end labels (nudged apart if they'd collide)
  let yc = y(lastCur), yp = y(Math.min(lastPrev, max));
  { const curLow = yc >= yp; let hi = Math.min(yc, yp), lo = Math.max(yc, yp); const floor = H - B - 24;
    if (lo - hi < 58) lo = hi + 58; if (lo > floor) { lo = floor; hi = Math.min(hi, lo - 58); }
    if (curLow) { yc = lo; yp = hi; } else { yp = lo; yc = hi; } }
  s += `<text class="val" x="${x(curShown.length || 1) + 10}" y="${yc - 2}">${esc(fmtShort(lastCur))}</text><text class="lbl" x="${x(curShown.length || 1) + 10}" y="${yc + 20}">This month</text>`;
  s += `<text class="lbl" x="${x(days) + 8}" y="${yp - 2}" style="font-weight:600">${esc(fmtShort(lastPrev))}</text><text class="lbl" x="${x(days) + 8}" y="${yp + 20}">Last month</text>`;
  [1, 8, 15, 22, days].forEach(d => { s += `<text class="lbl" x="${x(d)}" y="${H - 8}" text-anchor="middle">${d}</text>`; });
  const step = (W - L - Rm) / (days - 1);
  for (let d = 1; d <= days; d++) s += `<rect x="${x(d) - step / 2}" y="0" width="${step}" height="${H - B}" fill="transparent" data-tip="Day ${d}: ${d <= upto ? 'this month ' + esc(fmt(cur[d - 1])) + ' · ' : ''}last month ${esc(fmt(prev[Math.min(d, prev.length) - 1] || 0))}"/>`;
  s += '</svg>';
  const sameDayPrev = prev[Math.min(upto, prev.length) - 1] || 0;
  const diff = lastCur - sameDayPrev;
  const msg = isCur && sameDayPrev ? `By day ${upto} you've spent <b class="${diff > 0 ? 'exp' : 'inc'}">${fmt(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'}</b> than at this point last month.` : 'Running total of spending through the month.';
  return `<section class="card trend"><h3>Spending pace</h3><div class="small muted" style="margin-bottom:6px">${msg}</div>
    <div class="legend-inline small"><span><i style="background:var(--accent)"></i>This month</span><span><i class="dash"></i>Last month</span>${tb ? '<span><i class="dot"></i>Even pace to budget</span>' : ''}</div>${s}</section>`;
}

// ---------- Monthly trend: values always shown ----------
function trendCard(type) {
  const months = isYear() ? Array.from({ length: 12 }, (_, i) => `${year()}-${String(i + 1).padStart(2, '0')}`) : Array.from({ length: 6 }, (_, i) => addMonths(sm(), i - 5));
  const vals = months.map(m => { const t = totals(monthTx(m)); return type === 'expense' ? t.expense : t.income; });
  const cur = isYear() ? -1 : months.length - 1;
  const past = vals.filter((v, i) => i !== cur && v > 0);
  const avg = past.length ? past.reduce((a, b) => a + b, 0) / past.length : 0;
  const note = !isYear() && avg ? `${esc(monthLabel(sm(), { month: 'long' }))} is ${vals[cur] > avg ? `<b class="${type === 'expense' ? 'exp' : 'inc'}">${Math.round((vals[cur] / avg - 1) * 100)}% above</b>` : `<b>${Math.round((1 - vals[cur] / avg) * 100)}% below</b>`} the previous 5-month average of ${fmt(avg)}.` : isYear() ? `${fmt(vals.reduce((a, b) => a + b, 0))} across ${year()}.` : 'Your monthly totals.';
  return `<section class="card trend"><h3>${isYear() ? `${year()} by month` : 'Last 6 months'}</h3><div class="small muted" style="margin-bottom:8px">${note}</div>${avg && !isYear() ? '<div class="legend-inline small"><span><i class="dot"></i>Previous 5-month average</span><span>Click a bar to open that month</span></div>' : ''}${barChart(months, vals, cur, isYear() ? 0 : avg)}</section>`;
}
export function barChart(months, vals, curIdx = months.length - 1, avg = 0, { color = 'var(--accent)', W = 600, click = m => `data-act="gotoMonth" data-m="${m}"` } = {}) {
  const H = 220, top = 30, bottom = 30, max = Math.max(1, ...vals);
  const bw = W / months.length, many = months.length > 8 && W < 900;
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Monthly totals"><line class="grid" x1="0" x2="${W}" y1="${H - bottom}" y2="${H - bottom}"/>`;
  if (avg) { const ya = H - bottom - ((H - top - bottom) * avg) / max; s += `<line x1="0" x2="${W}" y1="${ya}" y2="${ya}" stroke="var(--muted)" stroke-dasharray="3 5" stroke-width="1.5"/>`; }
  months.forEach((m, i) => {
    const h = ((H - top - bottom) * vals[i]) / max, x = i * bw + bw * 0.18, w = bw * 0.64, y = H - bottom - h, r = Math.min(4, h);
    const d = h > 0 ? `M${x},${H - bottom} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${H - bottom} Z` : '';
    s += `<path class="bar ${i === curIdx ? 'cur' : ''}" d="${d}" ${color !== 'var(--accent)' ? `style="fill:${color}"` : ''}/>`;
    if (vals[i]) s += `<text class="val ${many ? 'sm' : ''}" x="${x + w / 2}" y="${y - 8}" text-anchor="middle">${esc(fmtShort(vals[i]))}</text>`;
    s += `<text class="lbl" x="${x + w / 2}" y="${H - 8}" text-anchor="middle">${esc(monthLabel(m, { month: many ? 'narrow' : 'short' }))}</text>`;
    s += `<rect x="${i * bw}" y="0" width="${bw}" height="${H}" fill="transparent" data-tip="${esc(monthLabel(m, { month: 'long', year: 'numeric' }))}: ${esc(fmt(vals[i]))}" ${click(m)} tabindex="0" style="cursor:pointer"/>`;
  });
  return s + '</svg>';
}

// ---------- One category over time: pick any category, see every month ----------
const inCategory = (id, type) => {
  const c = catOf(id);
  return t => t.type === type && (c?.parentId ? t.categoryId === id : topCat(t.categoryId)?.id === id);
};
function catTrendCard(type, br, budgets, wide = false) {
  const tops = catsOf(type);
  if (!tops.length) return '';
  const saved = S.device.trendCat?.[type];
  const id = saved && catOf(saved) && !catOf(saved).deleted ? saved : br.find(x => x.cat)?.cat.id || tops[0].id;
  const cat = catOf(id);
  const months = isYear() ? Array.from({ length: 12 }, (_, i) => `${year()}-${String(i + 1).padStart(2, '0')}`) : Array.from({ length: 12 }, (_, i) => addMonths(sm(), i - 11));
  const f = inCategory(id, type);
  const vals = months.map(m => monthTx(m).filter(f).reduce((s, t) => s + txMain(t), 0));
  const cur = isYear() ? -1 : months.length - 1;
  // Average from the first month with entries, so months before you started don't drag it down.
  const firstIdx = vals.findIndex(v => v > 0);
  const past = firstIdx < 0 ? [] : vals.filter((v, i) => i >= firstIdx && i !== cur);
  const avg = past.length ? past.reduce((a, b) => a + b, 0) / past.length : 0;
  const sum = vals.reduce((a, b) => a + b, 0);
  const b = !cat?.parentId ? budgets[id] : 0;
  const opts = tops.map(c => `<option value="${esc(c.id)}" ${c.id === id ? 'selected' : ''}>${esc(catEmoji(c) + ' ' + c.name)}</option>`
    + catsOf(type, c.id).map(sc => `<option value="${esc(sc.id)}" ${sc.id === id ? 'selected' : ''}>&nbsp;&nbsp;&nbsp;&nbsp;${esc(c.name + ' › ' + sc.name)}</option>`).join('')).join('');
  const color = !cat?.parentId ? (() => { const s = colourSlots(type).get(id); return s === undefined ? 'var(--accent)' : palette()[s]; })() : 'var(--accent)';
  return `<section class="card trend cattrend"><div class="cardhead" style="padding:0;border:0;margin-bottom:6px"><h3 style="margin:0">Any category, month by month</h3>
      <select class="input sm" data-act-change="trendCat" data-type="${type}" aria-label="Category">${opts}</select></div>
    <div class="small muted" style="margin-bottom:8px">${sum ? `${fmt(sum)} over these 12 months · about <b>${fmt(avg)}</b> a month${b ? ` · budget ${fmt(b)}` : ''}` : `Nothing in ${esc(cat?.name || 'this category')} over these 12 months.`}</div>
    ${avg ? `<div class="legend-inline small"><span><i class="dot"></i>Monthly average</span><span>Tap a bar to see that month's ${esc(cat?.name || '')} entries</span></div>` : ''}
    ${barChart(months, vals, cur, avg, { color, W: wide ? 1200 : 600, click: m => `data-act="catMonth" data-id="${esc(id)}" data-type="${type}" data-m="${m}"` })}
    <button class="btn sm" style="align-self:flex-start;margin-top:8px" data-act="catMonth" data-id="${esc(id)}" data-type="${type}" data-m="${isYear() ? (year() === thisMonth().slice(0, 4) ? thisMonth() : year() + '-12') : sm()}">See ${esc(cat?.name || '')} entries</button></section>`;
}
export const statsChangeActions = {
  trendCat: el => { (S.device.trendCat ||= {})[el.dataset.type] = el.value; persistDevice(); rerenderView(); },
};
// From anywhere (Categories page, Plan): open a category's spending for this month.
actions.catStats = el => { const c = catOf(el.dataset.id); openCatDetail({ id: el.dataset.id, type: c?.type === 'income' ? 'income' : 'expense', month: thisMonth() }); };
actions.catMonth = el => openCatDetail({ id: el.dataset.id, type: el.dataset.type, month: el.dataset.m });

// ---------- Cash flow: income vs spending, net shown under each month ----------
function cashFlowCard() {
  const months = isYear() ? Array.from({ length: 12 }, (_, i) => `${year()}-${String(i + 1).padStart(2, '0')}`) : Array.from({ length: 6 }, (_, i) => addMonths(sm(), i - 5));
  const t = months.map(m => totals(monthTx(m)));
  const W = 600, H = 240, top = 14, bottom = 52, max = Math.max(1, ...t.map(x => Math.max(x.income, x.expense)));
  const bw = W / months.length, many = months.length > 8;
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Income and spending by month"><line class="grid" x1="0" x2="${W}" y1="${H - bottom}" y2="${H - bottom}"/>`;
  const bar = (x, w, v, cls) => { const h = ((H - top - bottom) * v) / max, y = H - bottom - h, r = Math.min(3, h); return h > 0 ? `<path class="${cls}" d="M${x},${H - bottom} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${H - bottom} Z"/>` : ''; };
  months.forEach((m, i) => {
    const x0 = i * bw + bw * 0.14, w = bw * 0.34;
    s += bar(x0, w, t[i].income, 'cf-inc') + bar(x0 + w + 2, w, t[i].expense, 'cf-exp');
    s += `<text class="lbl" x="${i * bw + bw / 2}" y="${H - bottom + 20}" text-anchor="middle">${esc(monthLabel(m, { month: many ? 'narrow' : 'short' }))}</text>`;
    const net = t[i].net;
    if (t[i].income || t[i].expense) s += `<text class="val ${many ? 'sm' : ''}" x="${i * bw + bw / 2}" y="${H - bottom + 42}" text-anchor="middle" style="fill:${net >= 0 ? 'var(--income)' : 'var(--expense)'}">${net >= 0 ? '+' : '−'}${esc(fmtShort(Math.abs(net)))}</text>`;
    s += `<rect x="${i * bw}" y="0" width="${bw}" height="${H}" fill="transparent" data-tip="${esc(monthLabel(m, { month: 'short', year: 'numeric' }))}: in ${esc(fmt(t[i].income))} · out ${esc(fmt(t[i].expense))} · net ${esc(fmt(net, mainCur(), { sign: true }))}" data-act="gotoMonth" data-m="${m}" style="cursor:pointer"/>`;
  });
  s += '</svg>';
  const sum = t.reduce((a, x) => ({ i: a.i + x.income, e: a.e + x.expense }), { i: 0, e: 0 });
  const rate = sum.i ? (sum.i - sum.e) / sum.i : null;
  return `<section class="card trend"><h3>Cash flow</h3><div class="small muted" style="margin-bottom:6px">${rate == null ? 'Income against spending each month.' : `You kept <b>${Math.round(rate * 100)}%</b> of your income over these ${months.length} months (${fmt(sum.i - sum.e, mainCur(), { sign: true })}).`}</div>
    <div class="legend-inline small"><span><i style="background:var(--income)"></i>Income</span><span><i style="background:var(--expense)"></i>Spending</span><span class="muted">Number below = what was left</span></div>${s}</section>`;
}

// ---------- Category detail ----------
// A panel with its own month: tapping bars or the arrows changes only what the panel shows.
// Closing it leaves Stats and the Calendar exactly where they were.
actions.catDetail = el => openCatDetail({ id: el.dataset.id, type: UI.statsType, month: isYear() ? (year() === thisMonth().slice(0, 4) ? thisMonth() : year() + '-12') : sm(), period: UI.statsPeriod });
export function openCatDetail({ id, type = 'expense', month = thisMonth(), period = 'month' }) {
  const inCat = id === '_none' ? (t => t.type === type && !topCat(t.categoryId)) : inCategory(id, type);
  const cat = catOf(id);
  const st = { month, period };
  const render = () => {
    const isY = st.period === 'year', y = st.month.slice(0, 4);
    const label = isY ? y : monthLabel(st.month, { month: 'long', year: 'numeric' });
    const list = (isY ? txs().filter(t => t.date?.startsWith(y)) : monthTx(st.month)).filter(inCat).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
    const total = list.reduce((s, t) => s + txMain(t), 0);
    const subs = {};
    for (const t of list) { const c = catOf(t.categoryId); const k = c && c.parentId ? c.name : '(no subcategory)'; subs[k] = (subs[k] || 0) + txMain(t); }
    // 12 bars ending this month (or the chosen month, if it's older than that)
    const end = st.month > addMonths(thisMonth(), -12) && st.month <= thisMonth() ? thisMonth() : st.month;
    const months = Array.from({ length: 12 }, (_, i) => addMonths(end, i - 11));
    const vals = months.map(m => monthTx(m).filter(inCat).reduce((s, t) => s + txMain(t), 0));
    const fi = vals.findIndex(v => v > 0), prior = fi < 0 ? [] : vals.slice(fi);
    const avg = prior.length ? prior.reduce((a, b) => a + b, 0) / prior.length : 0;
    const subList = Object.keys(subs).length > 1 ? `<div class="chips" style="margin:4px 0 12px">${Object.entries(subs).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<span class="chip">${esc(k)} <b class="num">${fmt(v)}</b></span>`).join('')}</div>` : '';
    return `<div class="catsheet-nav"><div class="monthnav"><button class="iconbtn" data-cd="-1" aria-label="Previous ${isY ? 'year' : 'month'}">${icon('chevL')}</button><span class="label">${esc(label)}</span><button class="iconbtn" data-cd="1" aria-label="Next ${isY ? 'year' : 'month'}">${icon('chevR')}</button></div>
        <span class="grow"></span><div class="seg sm" role="group" aria-label="Period"><button data-cp="month" aria-pressed="${!isY}">Month</button><button data-cp="year" aria-pressed="${isY}">Year</button></div></div>
      <div class="catsheet-total"><span class="num ${type === 'expense' ? 'exp' : 'inc'}">${fmt(total)}</span> <span class="small muted">in ${esc(label)} · ${list.length} ${list.length === 1 ? 'entry' : 'entries'}${avg ? ` · usually about ${fmt(avg)} a month` : ''}</span></div>
      <div class="trend" style="padding:0 0 4px">${barChart(months, vals, isY ? -1 : months.indexOf(st.month), avg, { click: m => `data-pick="${m}"` })}</div>
      <div class="small muted" style="margin:-2px 0 10px">Tap a bar to see that month.</div>
      ${subList}${id === '_none' ? '<p class="small muted" style="margin-top:0">Tap an entry to give it a category.</p>' : ''}
      <div class="card" style="box-shadow:none;border:1px solid var(--line)"><ul class="txlist">${list.map(t => txRow(t, { showDate: true })).join('') || `<li class="empty">No ${esc(cat?.name || '')} entries in ${esc(label)}.</li>`}</ul></div>`;
  };
  const el = openSheet({ title: cat ? `${catEmoji(cat)} ${cat.name}` : 'Uncategorised', wide: true, body: render() });
  const redraw = () => { $('.sheet-body', el).innerHTML = render(); };
  el.addEventListener('click', e => {
    const pick = e.target.closest('[data-pick]'); if (pick) { st.month = pick.dataset.pick; st.period = 'month'; redraw(); return; }
    const nav = e.target.closest('[data-cd]'); if (nav) { st.month = addMonths(st.month, st.period === 'year' ? 12 * +nav.dataset.cd : +nav.dataset.cd); redraw(); return; }
    const per = e.target.closest('[data-cp]'); if (per) { st.period = per.dataset.cp; redraw(); }
  });
  // Entries edited from inside the panel show up straight away.
  const live = info => { if (!info.coll || info.coll === 'transactions') redraw(); };
  onChange(live);
  const obs = new MutationObserver(() => { if (!el.isConnected) { offChange(live); obs.disconnect(); } });
  obs.observe(document.body, { childList: true });
}
