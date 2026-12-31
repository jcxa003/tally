import { S, loadState, onChange, runRecurring, settings, persistDevice, sha256, all, debounce, thisMonth, today , markSettings } from './core.js';
import { $, $$, esc, icon, actions, toast, applyTheme, closeAllSheets, sheetOpen, PHONE_MQ } from './ui.js';
// Crossing between laptop and phone widths swaps to that screen's own banner and background.
PHONE_MQ.addEventListener?.('change', () => { if (S.db) { applyTheme(); rerender(); } });
import { UI, calScale, setRerender, viewDaily, viewAccounts, inboxCount, openTxForm, openInbox } from './views.js';
import { viewStats, statsChangeActions } from './stats.js';
import { viewGoals } from './goals.js';
import { checkBudgetAlerts } from './budgets.js';
import { viewSettings, setSettingsRerender, settingsTitle, inputActions, changeActions, viewWelcome, connect } from './settings.js';
import { syncNow, onSync, syncState, isConfigured, parseConnect } from './sync.js';

const TABS = [['daily', 'Calendar', 'calendar'], ['stats', 'Stats', 'chart'], ['goals', 'Plan', 'target'], ['accounts', 'Accounts', 'wallet']];

function shell() {
  $('#app').innerHTML = `<div class="shell">
    <nav class="rail" aria-label="Main"><div class="brand"><img src="icons/icon.svg" alt="" width="32" height="32" style="border-radius:9px">Tally</div>
      <button class="btn primary btn-add" data-act="newTx">${icon('plus')} New transaction</button>
      ${TABS.map(([r, l, i]) => `<button class="railbtn" data-act="go" data-r="${r}">${icon(i)}${l}</button>`).join('')}
      <button class="railbtn" data-act="inbox">${icon('inbox')}To review<span class="badge" data-inbox-badge hidden></span></button>
      <span class="spacer"></span>
      <button class="railbtn" data-act="go" data-r="settings">${icon('gear')}Settings</button></nav>
    <div class="main"><header class="topbar" id="topbar"></header><main class="content" id="view" tabindex="-1"></main></div>
    <nav class="bottomnav" aria-label="Main">${TABS.map(([r, l, i]) => `<button class="navbtn" data-act="go" data-r="${r}">${icon(i)}${l}</button>`).join('')}</nav>
    <button class="fab" data-act="newTx" aria-label="New transaction">${icon('plus')}</button></div>`;
}

function topbar() {
  const r = UI.route;
  const [base, sub] = r.split('/');
  const n = inboxCount();
  const syncBtn = isConfigured() ? `<button class="iconbtn" data-act="syncTap" aria-label="Sync status: ${esc(syncState.status)}" title="${esc(syncState.status === 'error' ? syncState.lastError : 'Sync now')}">${icon('cloud')}<span class="sync-dot sync-${syncState.status}"></span></button>`
    : `<button class="syncnudge" data-act="go" data-r="settings/sync" title="Your data is only on this device">${icon('cloud')}<span>Sync off<span class="hide-mob"> · Set up</span></span></button>`;
  if (base === 'settings') {
    return `${sub ? `<button class="iconbtn" data-act="go" data-r="settings" aria-label="Back">${icon('chevL')}</button>` : ''}<h1>${esc(settingsTitle(sub))}</h1>${syncBtn}`;
  }
  const title = { daily: 'Calendar', stats: 'Stats', goals: 'Plan', accounts: 'Net worth' }[base] || 'Tally';
  return `<h1>${title}</h1>
    ${base === 'daily' ? `<button class="iconbtn" data-act="search" aria-label="Search">${icon('search')}</button>` : ''}
    ${syncBtn}
    <button class="iconbtn hide-desk" data-act="inbox" aria-label="To review${n ? `, ${n} waiting` : ''}">${icon('inbox')}${n ? `<span class="badge">${n > 99 ? '99+' : n}</span>` : ''}</button>
    <button class="iconbtn hide-desk" data-act="go" data-r="settings" aria-label="Settings">${icon('gear')}</button>`;
}

let lastRoute = '';
export function render() {
  if (!S.db.settings.onboarded && !all('transactions').length && !isConfigured()) {
    $('#app').innerHTML = `<main id="view">${viewWelcome()}</main>`;
    lastRoute = '__welcome';
    return;
  }
  if (!$('.shell')) shell();
  const r = UI.route, [base, sub] = r.split('/');
  const view = $('#view');
  const keepScroll = lastRoute === r ? window.scrollY : 0;
  $('#topbar').innerHTML = topbar();
  document.body.classList.toggle('fit', base === 'daily' && (calScale() !== 'day' || UI.dailyMode === 'calendar'));
  document.body.dataset.route = base;
  // If a page fails to draw, say so and offer a way out instead of leaving a blank screen.
  try {
    view.innerHTML = base === 'stats' ? viewStats() : base === 'goals' ? viewGoals() : base === 'accounts' ? viewAccounts() : base === 'settings' ? viewSettings(sub) : viewDaily();
  } catch (err) {
    console.error(err);
    view.innerHTML = `<div class="card empty"><div class="big">⚠️</div><b>This page couldn't load</b><p>Your data is safe. This usually means the app is half-way through an update. Try updating, or go back.</p>
      <div class="row wrap" style="justify-content:center"><button class="btn primary" data-act="checkUpdate">Update and reload</button><button class="btn" data-act="go" data-r="daily">Go to Calendar</button></div>
      <p class="small muted" style="margin-top:12px">Details: ${esc(err?.message || String(err))}</p></div>`;
  }
  // Category manager sheet (if open) stays in step too.
  $$('[data-act="go"][data-r]').forEach(b => { if (b.closest('.rail,.bottomnav')) b.toggleAttribute('aria-current', false); });
  $$('.rail [data-r], .bottomnav [data-r]').forEach(b => { if (b.dataset.r === base) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  const n = inboxCount();
  $$('[data-inbox-badge]').forEach(b => { b.hidden = !n; b.textContent = n > 99 ? '99+' : n; });
  if (lastRoute !== r) { window.scrollTo(0, 0); } else window.scrollTo(0, keepScroll);
  lastRoute = r;
}
const rerender = debounce(render, 16);
setRerender(render);
setSettingsRerender(render);

// ---------- Routing ----------
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const conn = parseConnect(location.hash);
  if (conn) { history.replaceState(null, '', location.pathname + '#/settings/sync'); UI.route = 'settings/sync'; render(); connect(conn).then(ok => { if (ok) { if (!S.db.settings.onboarded) { S.db.settings.onboarded = true; markSettings(['onboarded']); } render(); } }); return; }
  const [path, query] = h.split('?');
  UI.route = path && !path.startsWith('connect') ? path : 'daily';
  closeAllSheets();
  render();
  if (query && /new=1/.test(query) && S.db.settings.onboarded) { history.replaceState(null, '', '#/' + UI.route); setTimeout(() => openTxForm(), 100); }
}
window.addEventListener('hashchange', route);
actions.go = el => { const r = el.dataset.r; if (location.hash === '#/' + r) render(); else location.hash = '#/' + r; };
actions.syncTap = async () => { if (syncState.status === 'error') { location.hash = '#/settings/sync'; return; } await syncNow('tap'); toast(syncState.status === 'ok' ? 'Synced' : syncState.lastError || 'Offline'); };

// ---------- Event delegation ----------
document.addEventListener('click', e => {
  const a = e.target.closest('[data-act]');
  if (!a || a.disabled) return;
  const fn = actions[a.dataset.act];
  if (fn) { if (a.tagName === 'A') e.preventDefault(); fn(a, e); }
});
document.addEventListener('dblclick', e => { const d = e.target.closest('.day[data-d]'); if (d && !sheetOpen()) openTxForm({ date: d.dataset.d }); });
document.addEventListener('input', e => { const a = e.target.closest('[data-act-input]'); if (a) inputActions[a.dataset.actInput]?.(a, e); });
document.addEventListener('change', e => { const a = e.target.closest('[data-act-change]'); if (a) (changeActions[a.dataset.actChange] || statsChangeActions[a.dataset.actChange])?.(a, e); });
// ---------- Swipe between months on the Calendar (phones and tablets) ----------
// Day view: one month per swipe. Month view: one year. A swipe has to be clearly sideways, so
// scrolling the day's entries still works, and swipes starting at the very edge are left to the
// phone's own back gesture.
let swipe = null;
const swipeTarget = () => $('#view .daily');
document.addEventListener('touchstart', e => {
  swipe = null;
  if (UI.route !== 'daily' || calScale() === 'year' || sheetOpen() || e.touches.length !== 1) return;
  const t = e.touches[0];
  if (!e.target.closest('#view') || e.target.closest('input, select, textarea, .seg')) return;
  if (t.clientX < 24 || t.clientX > innerWidth - 24) return;
  swipe = { x: t.clientX, y: t.clientY, at: Date.now(), dir: null };
}, { passive: true });
document.addEventListener('touchmove', e => {
  if (!swipe) return;
  const t = e.touches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
  if (!swipe.dir && (Math.abs(dx) > 12 || Math.abs(dy) > 12)) swipe.dir = Math.abs(dx) > Math.abs(dy) * 1.4 ? 'h' : 'v';
  if (swipe.dir !== 'h') return;
  const el = swipeTarget(); if (!el) return;
  el.style.transition = 'none';
  el.style.transform = `translateX(${dx * 0.45}px)`;
  el.style.opacity = String(Math.max(0.4, 1 - Math.abs(dx) / 600));
}, { passive: true });
document.addEventListener('touchend', e => {
  const s = swipe; swipe = null;
  if (!s || s.dir !== 'h') return;
  const dx = e.changedTouches[0].clientX - s.x, fast = Math.abs(dx) > 30 && Date.now() - s.at < 250;
  const el = swipeTarget();
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (Math.abs(dx) < 70 && !fast) { // not far enough: spring back
    if (el) { el.style.transition = 'transform .2s ease, opacity .2s ease'; el.style.transform = ''; el.style.opacity = ''; }
    return;
  }
  const d = dx < 0 ? 1 : -1; // swipe left = next month
  actions.month({ dataset: { d: String(d) } });
  navigator.vibrate?.(8);
  const fresh = swipeTarget();
  if (fresh && !reduce) {
    fresh.style.transition = 'none';
    fresh.style.transform = `translateX(${d * 40}px)`; fresh.style.opacity = '0.3';
    requestAnimationFrame(() => requestAnimationFrame(() => { fresh.style.transition = 'transform .22s ease-out, opacity .22s ease-out'; fresh.style.transform = ''; fresh.style.opacity = ''; }));
  }
});
document.addEventListener('touchcancel', () => { if (swipe?.dir === 'h') { const el = swipeTarget(); if (el) { el.style.transform = ''; el.style.opacity = ''; } } swipe = null; });

document.addEventListener('keydown', e => {
  if (e.target.closest('input,textarea,select') || sheetOpen() || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'n') { e.preventDefault(); openTxForm(); }
  if (e.key === '/') { e.preventDefault(); actions.search(); }
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && ['daily', 'stats'].includes(UI.route)) actions[UI.route === 'stats' ? 'statsNav' : 'month']({ dataset: { d: e.key === 'ArrowLeft' ? '-1' : '1' } });
});

// Tooltips for chart marks
let tip;
document.addEventListener('pointerover', e => {
  const t = e.target.closest('[data-tip]');
  if (!t) { tip?.remove(); tip = null; return; }
  tip ||= document.body.appendChild(Object.assign(document.createElement('div'), { className: 'tip' }));
  tip.textContent = t.dataset.tip;
  const r = t.getBoundingClientRect();
  tip.style.left = r.left + r.width / 2 + 'px';
  tip.style.top = Math.max(30, r.top + 20) + 'px';
});
document.addEventListener('focusin', e => { const t = e.target.closest?.('[data-tip]'); if (t) t.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })); });
document.addEventListener('scroll', () => { tip?.remove(); tip = null; }, { passive: true });

// ---------- Lock ----------
let lockedAt = 0;
async function showLock() {
  if (!S.device.pinHash || $('.lock')) return;
  const el = document.createElement('div');
  el.className = 'lock';
  let pin = '';
  el.innerHTML = `<div class="lockbox"><div style="font-size:30px">🔒</div><h2 style="margin:8px 0 0">Enter your PIN</h2><div class="pin-dots" aria-hidden="true">${'<i></i>'.repeat(4)}</div>
    <div class="pinpad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, '⌫'].map(k => k === '' ? '<span></span>' : `<button data-k="${k}" aria-label="${k === '⌫' ? 'Delete' : k}">${k}</button>`).join('')}</div>
    <button class="btn ghost" data-ok style="margin-top:14px">Unlock</button></div>`;
  document.body.appendChild(el);
  const dots = () => { const d = el.querySelector('.pin-dots'); d.innerHTML = Array.from({ length: Math.max(4, pin.length) }, (_, i) => `<i class="${i < pin.length ? 'on' : ''}"></i>`).join(''); };
  const tryPin = async () => {
    if ((await sha256('tally:' + pin)) === S.device.pinHash) { el.remove(); return; }
    if (pin.length >= 8 || e_submit) { el.querySelector('.lockbox').classList.add('shake'); setTimeout(() => el.querySelector('.lockbox')?.classList.remove('shake'), 400); pin = ''; dots(); }
  };
  let e_submit = false;
  const press = async k => { if (k === '⌫') pin = pin.slice(0, -1); else if (pin.length < 8) pin += k; dots(); e_submit = false; if (pin.length >= 4) await tryPin(); };
  el.addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b) press(b.dataset.k); if (e.target.closest('[data-ok]')) { e_submit = true; tryPin(); } });
  const kd = e => { if (!document.body.contains(el)) { document.removeEventListener('keydown', kd); return; } if (/^\d$/.test(e.key)) press(e.key); if (e.key === 'Backspace') press('⌫'); if (e.key === 'Enter') { e_submit = true; tryPin(); } };
  document.addEventListener('keydown', kd);
}

// ---------- Sync scheduling ----------
const autoSync = debounce(() => syncNow('change'), 4000);
onChange(info => {
  // Settings that arrive from another device (theme, banners, backgrounds) take effect straight away.
  if (info.coll === '*' || info.coll === 'settings') applyTheme();
  rerender();
  if (!info.coll || info.coll === 'transactions' || info.coll === '*') setTimeout(() => checkBudgetAlerts(), 300);
  if (!info.fromSync && info.coll !== 'ui' && isConfigured()) autoSync();
});
onSync(() => { const tb = $('#topbar'); if (tb && !UI.route.startsWith('settings/sync')) tb.innerHTML = topbar(); else rerender(); });
window.addEventListener('tally:recurring', () => { const n = runRecurring(); if (n) toast(`Logged ${n} repeating entr${n === 1 ? 'y' : 'ies'}`); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { lockedAt = Date.now(); persistDevice(); return; }
  if (S.device.pinHash && lockedAt && Date.now() - lockedAt > 5 * 60e3) showLock();
  if (UI.month !== thisMonth() && UI.route === 'daily' && UI.selDay < today() && Date.now() - lockedAt > 6 * 3600e3) { UI.month = thisMonth(); UI.selDay = today(); }
  const n = runRecurring(); if (n) toast(`Logged ${n} repeating entr${n === 1 ? 'y' : 'ies'}`);
  syncNow('focus');
});
window.addEventListener('online', () => syncNow('online'));
setInterval(() => { if (document.visibilityState === 'visible') syncNow('interval'); }, 3 * 60e3);

// ---------- Boot ----------
async function boot() {
  await loadState();
  applyTheme();
  if (S.device.pinHash) showLock();
  route();
  checkBudgetAlerts({ silent: true }); // don't announce what was already true before this session
  const n = runRecurring();
  if (n) toast(`Logged ${n} repeating entr${n === 1 ? 'y' : 'ies'}`);
  if (isConfigured()) syncNow('boot');
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      // Phones often resume the installed app from the background rather than restarting it, and
      // browsers only look for a new version on a fresh start. So also look whenever Tally comes
      // back to the front (and every 30 minutes), and apply a waiting update on resume if no panel
      // is open, so nothing half-typed is lost.
      const announce = w => toast('A new version of Tally is ready', { action: 'Reload', timeout: 10 * 60 * 1000, onAction: () => w.postMessage('skip') });
      const check = () => reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        if (reg.waiting && navigator.serviceWorker.controller && !sheetOpen()) reg.waiting.postMessage('skip');
        else check();
      });
      setInterval(check, 30 * 60 * 1000);
      if (reg.waiting && navigator.serviceWorker.controller) announce(reg.waiting);
      reg.addEventListener('updatefound', () => { const w = reg.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) announce(w); }); });
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; location.reload(); } });
    } catch {}
  }
}
window.__tally = { S, syncNow, openInbox };
boot();
