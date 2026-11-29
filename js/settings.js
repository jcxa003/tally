// Settings pages, onboarding, sync setup wizard and the notification-capture guide.
import {
  S, all, get, put, del, undelete, changed, settings, setSettings, persistDevice, ACCOUNT_TYPES, mainCur, rateOf, fmt, today, thisMonth, addMonths,
  monthTx, txMain, topCat, catsOf, accountsSorted, matchRule, seedDefaults, ensureCurrency, sha256, APP_VERSION, txs, kvSet, emptyDB, normName,
} from './core.js';
import { esc, icon, actions, openSheet, closeSheet, toast, confirmDialog, $, $$, THEMES, COLOR_KEYS, themeColors, applyTheme, activeThemeId, contrast, resizeImage, pickFile, copyText } from './ui.js';
import { readMoneyManager, applyMoneyManager, parseCSV, detectHeader, guessColumns, statementToInbox, transactionRows, toCSV, exportSheets, buildXLSX, backupJSON, restoreBackup, download, stamp } from './io.js';
import { syncState, syncNow, isConfigured, testConnection, newSecret, connectLink, call } from './sync.js';
import { editRecurring, openInbox, catLabel } from './views.js';

let rerender = () => {};
export const setSettingsRerender = fn => { rerender = fn; };
const back = `<button class="iconbtn" data-act="go" data-r="settings" aria-label="Back to settings">${icon('chevL')}</button>`;
export const settingsTitle = page => ({ appearance: 'Appearance', categories: 'Categories', currencies: 'Currencies', budgets: 'Budgets', recurring: 'Repeating entries', rules: 'Merchant rules', notifications: 'Bank notifications', sync: 'Google Drive sync', import: 'Import', export: 'Export & backup', security: 'App lock', general: 'General' }[page] || 'Settings');

// ================= Index =================
export function viewSettings(page) {
  const pages = { appearance, categories, currencies, budgets, recurring, rules, notifications, sync: syncPage, import: importPage, export: exportPage, security, general };
  if (page && pages[page]) return pages[page]();
  const ss = syncState.status;
  const item = (r, e, t, d) => `<li><button class="setitem" data-act="go" data-r="settings/${r}"><span class="e">${e}</span><span class="grow"><div class="t">${t}</div><div class="d">${d}</div></span><span class="chev">${icon('chevR')}</span></button></li>`;
  return `<div class="stack" style="max-width:720px">
    <section class="card"><ul class="setlist">
      ${item('sync', '☁️', 'Google Drive sync', isConfigured() ? (ss === 'error' ? 'Needs attention: ' + esc(syncState.lastError) : `Connected${S.device.lastSync ? ' · last synced ' + timeAgo(S.device.lastSync) : ''}`) : 'Keep your phone and laptop in step')}
      ${item('notifications', '📲', 'Bank notifications', 'Log spending automatically from your phone')}
      ${item('appearance', '🎨', 'Appearance', `${esc(THEMES[activeThemeId()]?.name || 'Custom')} theme, banner and background`)}
    </ul></section>
    <section class="card"><ul class="setlist">
      <li><button class="setitem" data-act="go" data-r="accounts"><span class="e">🏦</span><span class="grow"><div class="t">Accounts</div><div class="d">${all('accounts').length} accounts, balances and investments</div></span><span class="chev">${icon('chevR')}</span></button></li>
      ${item('categories', '🏷️', 'Categories', 'Add, rename, reorder and subcategories')}
      ${item('budgets', '🎯', 'Budgets', all('budgets').length ? `${all('budgets').length} monthly budget${all('budgets').length > 1 ? 's' : ''}` : 'Set monthly limits per category')}
      ${item('recurring', '🔁', 'Repeating entries', all('recurring').length ? `${all('recurring').length} active` : 'Salary, rent, subscriptions')}
      ${item('rules', '🪄', 'Merchant rules', all('rules').length ? `${all('rules').length} rule${all('rules').length > 1 ? 's' : ''}, e.g. Sukiya → Food` : 'e.g. Sukiya → Food, applied automatically')}
      ${item('currencies', '💱', 'Currencies', `Main currency ${esc(mainCur())} · ${all('currencies').length} in use`)}
    </ul></section>
    <section class="card"><ul class="setlist">
      ${item('import', '📥', 'Import', 'Money Manager backup, bank statements, Tally backup')}
      ${item('export', '📤', 'Export & backup', 'CSV, Excel, full backup file')}
      ${item('security', '🔒', 'App lock', S.device.pinHash ? 'PIN lock is on' : 'Protect Tally with a PIN')}
      ${item('general', '⚙️', 'General', 'Week start, about, reset')}
    </ul></section></div>`;
}
function timeAgo(ms) { const s = (Date.now() - ms) / 1000; if (s < 60) return 'just now'; if (s < 3600) return Math.round(s / 60) + ' min ago'; if (s < 86400) return Math.round(s / 3600) + ' h ago'; return new Date(ms).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' }); }

// ================= Appearance =================
function appearance() {
  const t = settings().theme, id = activeThemeId(), c = themeColors(id);
  const card = (k, slot) => { const th = THEMES[k], cc = themeColors(k); return `<button class="themecard" data-act="pickTheme" data-k="${k}" data-slot="${slot}" aria-pressed="${t[slot] === k}"><div class="sw"><span style="background:${cc.bg}"></span><span style="background:${cc.accent}"></span><span style="background:${cc.expense}"></span></div><div class="nm" style="background:${cc.surface};color:${cc.ink}">${esc(th.name)}</div></button>`; };
  const lights = Object.keys(THEMES).filter(k => !THEMES[k].dark), darks = Object.keys(THEMES).filter(k => THEMES[k].dark);
  const warn = [];
  if (contrast(c.ink, c.surface) < 4.5) warn.push('Text is hard to read on cards.');
  if (contrast(c.ink, c.bg) < 4.5) warn.push('Text is hard to read on the background.');
  if (contrast(c.expense, c.surface) < 3) warn.push('Spending amounts are faint.');
  return `<div class="stack" style="max-width:760px">
    <section class="card pad"><h3>Mode</h3><div class="seg" role="group">${[['light', 'Light'], ['dark', 'Dark'], ['system', 'Match device']].map(([k, l]) => `<button data-act="themeMode" data-m="${k}" aria-pressed="${t.mode === k}">${l}</button>`).join('')}</div>
      <h3 style="margin-top:16px">Light theme</h3><div class="themegrid">${lights.map(k => card(k, 'light')).join('')}</div>
      <h3 style="margin-top:16px">Dark theme</h3><div class="themegrid">${darks.map(k => card(k, 'dark')).join('')}</div></section>
    <section class="card pad"><div class="row"><h3 class="grow" style="margin:0">Colours for ${esc(THEMES[id].name)}</h3>${t.custom?.[id] ? `<button class="btn sm" data-act="resetColors">Reset</button>` : ''}</div>
      <p class="small muted">Changes apply to the theme you're using now.</p>
      ${COLOR_KEYS.map(([k, l]) => `<label class="colorrow"><input type="color" data-act-input="setColor" data-k="${k}" value="${c[k]}"><span class="grow">${l}</span><span class="code">${c[k]}</span></label>`).join('')}
      ${warn.length ? `<div class="callout warn small" style="margin-top:10px">${warn.join(' ')} Try a darker text colour or a lighter card colour.</div>` : ''}</section>
    <section class="card pad"><h3>Banner</h3><p class="small muted" style="margin-top:0">Shown behind the month summary on the Daily page.</p>
      ${t.banner ? `<div class="banner img" style="--banner:url('${t.banner}');height:110px"></div>` : ''}
      <div class="row"><button class="btn" data-act="setImage" data-k="banner">${t.banner ? 'Change banner' : 'Choose a banner image'}</button>${t.banner ? '<button class="btn ghost danger" data-act="clearImage" data-k="banner">Remove</button>' : ''}</div></section>
    <section class="card pad"><h3>Background</h3><p class="small muted" style="margin-top:0">A photo behind the whole app, softened so text stays readable.</p>
      <div class="row"><button class="btn" data-act="setImage" data-k="bg">${t.bg ? 'Change background' : 'Choose a background image'}</button>${t.bg ? '<button class="btn ghost danger" data-act="clearImage" data-k="bg">Remove</button>' : ''}</div>
      ${t.bg ? `<label class="field" style="margin-top:14px"><span class="lab">Softening</span><input type="range" min="0.2" max="0.92" step="0.02" value="${t.bgDim ?? 0.55}" data-act-input="bgDim" style="width:100%"></label>` : ''}</section></div>`;
}
const setTheme = patch => { setSettings({ theme: { ...settings().theme, ...patch } }); applyTheme(); };
actions.pickTheme = el => { const t = settings().theme; const patch = { [el.dataset.slot]: el.dataset.k }; if (t.mode !== 'system') patch.mode = el.dataset.slot; setTheme(patch); };
actions.themeMode = el => setTheme({ mode: el.dataset.m });
actions.resetColors = () => { const t = settings().theme; const custom = { ...t.custom }; delete custom[activeThemeId()]; setTheme({ custom }); };
actions.setImage = async el => {
  const f = await pickFile('image/*'); if (!f) return;
  try { const url = await resizeImage(f, el.dataset.k === 'banner' ? 1400 : 1800); setTheme({ [el.dataset.k]: url }); toast(el.dataset.k === 'banner' ? 'Banner updated' : 'Background updated'); }
  catch (e) { toast(e.message); }
};
actions.clearImage = el => setTheme({ [el.dataset.k]: null });
export const inputActions = {
  setColor: el => { const t = settings().theme, id = activeThemeId(); const custom = { ...t.custom, [id]: { ...(t.custom?.[id] || {}), [el.dataset.k]: el.value } }; S.db.settings.theme = { ...t, custom }; applyTheme(); el.closest('.colorrow').querySelector('.code').textContent = el.value; saveColorsSoon(); },
  bgDim: el => { S.db.settings.theme.bgDim = +el.value; applyTheme(); saveColorsSoon(); },
};
let colorT; const saveColorsSoon = () => { clearTimeout(colorT); colorT = setTimeout(() => setSettings({ theme: { ...settings().theme } }), 500); };

// ================= Categories =================
let catType = 'expense';
function categories() {
  const tops = catsOf(catType);
  const hidden = all('categories').filter(c => c.type === catType && c.hidden && !c.parentId);
  const count = {}; for (const t of txs()) if (t.categoryId) { const c = topCat(t.categoryId); if (c) count[c.id] = (count[c.id] || 0) + 1; }
  const row = (c, i, arr) => { const subs = catsOf(catType, c.id); return `<li><div class="setitem"><span class="e">${esc(c.emoji || '🏷️')}</span><button class="grow link" style="color:var(--ink);text-align:left" data-act="editCat" data-id="${esc(c.id)}"><div class="t">${esc(c.name)}</div><div class="d">${count[c.id] || 0} entries${subs.length ? ' · ' + subs.map(s => esc(s.name)).join(', ') : ''}</div></button>
    <button class="iconbtn" data-act="moveCat" data-id="${esc(c.id)}" data-d="-1" aria-label="Move up" ${i === 0 ? 'disabled style="opacity:.3"' : ''}>${icon('up')}</button><button class="iconbtn" data-act="moveCat" data-id="${esc(c.id)}" data-d="1" aria-label="Move down" ${i === arr.length - 1 ? 'disabled style="opacity:.3"' : ''}>${icon('down')}</button></div></li>`; };
  return `<div class="stack" style="max-width:720px"><div class="row"><div class="seg"><button class="exp" data-act="catType" data-t="expense" aria-pressed="${catType === 'expense'}">Spending</button><button class="inc" data-act="catType" data-t="income" aria-pressed="${catType === 'income'}">Income</button></div><span class="grow"></span><button class="btn sm primary" data-act="editCat">${icon('plus')} Add category</button></div>
    <section class="card"><ul class="setlist">${tops.map(row).join('')}</ul></section>
    ${hidden.length ? `<h2>Hidden</h2><section class="card"><ul class="setlist">${hidden.map(c => `<li><button class="setitem" data-act="editCat" data-id="${esc(c.id)}"><span class="e">${esc(c.emoji || '🏷️')}</span><span class="grow t">${esc(c.name)}</span><span class="pill">Hidden</span></button></li>`).join('')}</ul></section>` : ''}</div>`;
}
actions.catType = el => { catType = el.dataset.t; rerender(); };
actions.moveCat = el => {
  const list = catsOf(catType); const i = list.findIndex(c => c.id === el.dataset.id), j = i + +el.dataset.d;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  list.forEach((c, k) => { if (c.order !== k) put('categories', { ...c, order: k }, { silent: true }); });
  changed({ coll: 'categories' });
};
actions.editCat = el => {
  const c = el.dataset.id ? get('categories', el.dataset.id) : null;
  const type = c?.type || catType;
  const used = c ? txs().filter(t => t.categoryId === c.id).length : 0;
  const parents = catsOf(type).filter(p => p.id !== c?.id);
  const hasSubs = c && catsOf(type, c.id).length;
  const sheet = openSheet({
    title: c ? 'Edit category' : 'New category',
    body: `<div class="two" style="grid-template-columns:80px 1fr"><label class="field"><span class="lab">Emoji</span><input class="input" id="c-emoji" value="${esc(c?.emoji || '')}" placeholder="🏷️" style="text-align:center;font-size:20px"></label>
      <label class="field"><span class="lab">Name</span><input class="input" id="c-name" value="${esc(c?.name || '')}" placeholder="e.g. Coffee" autofocus></label></div>
      ${hasSubs ? '' : `<label class="field"><span class="lab">Put it under</span><select class="input" id="c-parent"><option value="">Nothing (main category)</option>${parents.map(p => `<option value="${esc(p.id)}" ${c?.parentId === p.id ? 'selected' : ''}>${esc(p.emoji || '')} ${esc(p.name)}</option>`).join('')}</select><span class="hint">Subcategories roll up into their main category on the Stats page.</span></label>`}
      ${c ? `<label class="switch"><input type="checkbox" id="c-hidden" ${c.hidden ? 'checked' : ''}> Hide from the picker (history kept)</label>` : ''}
      ${c && used ? `<p class="small muted">${used} entries use this category.</p>` : ''}`,
    foot: `${c ? `<button class="btn danger" data-delc>${icon('trash')} Delete</button>` : ''}<button class="btn primary" data-save>${c ? 'Save' : 'Add category'}</button>`,
  });
  sheet.querySelector('[data-save]').onclick = () => {
    const name = $('#c-name', sheet).value.trim();
    if (!name) { toast('Give it a name'); return; }
    const parentId = $('#c-parent', sheet)?.value || (hasSubs ? null : null);
    if (!c && all('categories').some(x => x.type === type && normName(x.name) === normName(name) && (x.parentId || null) === (parentId || null))) { toast('That category already exists'); return; }
    put('categories', { ...(c || {}), name, emoji: $('#c-emoji', sheet).value.trim(), type, parentId: parentId || null, hidden: $('#c-hidden', sheet)?.checked || false, order: c?.order ?? 999 });
    closeSheet(); toast(c ? 'Category saved' : `Added ${name}`);
  };
  sheet.querySelector('[data-delc]')?.addEventListener('click', async () => {
    closeSheet();
    if (used || hasSubs) {
      const others = catsOf(type).filter(x => x.id !== c.id);
      const s2 = openSheet({ title: `Delete ${c.name}`, body: `<p style="margin-top:0">${used} entries use this category${hasSubs ? ' and it has subcategories' : ''}. Move them to:</p><select class="input" id="mv">${others.map(o => `<option value="${esc(o.id)}">${esc(o.emoji || '')} ${esc(o.name)}</option>`).join('')}</select>`, foot: `<button class="btn" data-cancel>Cancel</button><button class="btn primary" style="background:var(--expense)" data-go>Move & delete</button>` });
      s2.querySelector('[data-cancel]').onclick = closeSheet;
      s2.querySelector('[data-go]').onclick = () => {
        const to = $('#mv', s2).value;
        for (const t of txs()) if (t.categoryId === c.id || get('categories', t.categoryId)?.parentId === c.id) put('transactions', { ...t, categoryId: to }, { silent: true });
        for (const b of all('budgets')) if (b.categoryId === c.id) del('budgets', b.id, { silent: true });
        for (const r of all('rules')) if (r.categoryId === c.id) put('rules', { ...r, categoryId: to }, { silent: true });
        for (const s of catsOf(type, c.id)) del('categories', s.id, { silent: true });
        del('categories', c.id); closeSheet(); toast(`Deleted ${c.name}`);
      };
      return;
    }
    if (await confirmDialog({ title: `Delete ${c.name}?`, message: 'Nothing uses this category.' })) { del('categories', c.id); toast('Category deleted', { action: 'Undo', onAction: () => undelete('categories', c.id) }); }
  });
};

// ================= Currencies =================
const COMMON = ['SGD', 'USD', 'JPY', 'MYR', 'EUR', 'GBP', 'AUD', 'HKD', 'KRW', 'THB', 'TWD', 'CNY', 'IDR', 'VND', 'PHP', 'INR', 'NZD', 'CAD', 'CHF'];
function currencies() {
  const main = mainCur();
  const list = all('currencies').filter(c => c.code !== main).sort((a, b) => a.code.localeCompare(b.code));
  return `<div class="stack" style="max-width:640px">
    <section class="card pad"><label class="field" style="margin:0"><span class="lab">Main currency</span><select class="input" data-act-change="mainCur">${[...new Set([main, ...COMMON, ...all('currencies').map(c => c.code)])].map(c => `<option ${c === main ? 'selected' : ''}>${c}</option>`).join('')}</select>
      <span class="hint">Totals, budgets, goals and net worth are shown in this currency.</span></label></section>
    <section class="card"><div class="grouphead"><span>Exchange rates</span><button class="link small" data-act="fetchRates">${icon('sync')} Update online</button></div>
      ${list.length ? list.map(c => `<div class="accrow"><b style="width:48px">${esc(c.code)}</b><span class="small muted">1 ${esc(c.code)} =</span><input class="input num" style="width:140px;height:38px" inputmode="decimal" value="${+c.rate.toPrecision(6)}" data-act-change="rate" data-code="${esc(c.code)}" aria-label="Rate for ${esc(c.code)}"><span class="small muted grow">${esc(main)}</span>
        <button class="iconbtn" data-act="delCur" data-code="${esc(c.code)}" aria-label="Remove ${esc(c.code)}">${icon('trash')}</button></div>`).join('') : '<p class="pad small muted" style="margin:0">Only your main currency so far.</p>'}
      <div class="row" style="padding:12px 16px"><select class="input" id="newcur" style="width:120px">${COMMON.filter(c => c !== main && !get('currencies', c)).map(c => `<option>${c}</option>`).join('')}</select><button class="btn sm" data-act="addCur">${icon('plus')} Add currency</button></div>
      <p class="small muted" style="padding:0 16px 14px;margin:0">Past entries keep the rate from when you logged them. Rates here are used for new entries and for today's net worth.${settings().ratesAt ? ` Last updated ${new Date(settings().ratesAt).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' })}.` : ''}</p></section></div>`;
}
export const changeActions = {
  rate: el => { const v = parseFloat(el.value); if (!(v > 0)) { toast('Enter a rate above 0'); return; } const c = get('currencies', el.dataset.code); put('currencies', { ...c, rate: v }); toast(`Rate for ${c.code} saved`); },
  mainCur: async el => {
    const to = el.value, from = mainCur();
    if (!(await confirmDialog({ title: `Switch to ${to}?`, message: `Totals will be shown in ${to}. Rates are converted using your current ${to} rate. Budget and goal amounts keep their numbers, so check them afterwards.`, confirm: 'Switch', danger: false }))) { el.value = from; return; }
    ensureCurrency(to);
    const factor = rateOf(to);
    for (const c of all('currencies')) put('currencies', { ...c, rate: c.code === to ? 1 : c.rate / factor }, { silent: true });
    if (!get('currencies', from)) put('currencies', { id: from, code: from, rate: 1 / factor }, { silent: true });
    for (const t of txs()) if (t.rate) put('transactions', { ...t, rate: t.rate / factor }, { silent: true });
    setSettings({ mainCurrency: to });
    toast(`Main currency is now ${to}`);
  },
  importMap: () => {},
};
actions.addCur = () => { const code = $('#newcur')?.value; if (!code) return; ensureCurrency(code, 1); changed({ coll: 'currencies' }); toast(`${code} added. Tap "Update online" or type its rate.`); };
actions.delCur = async el => {
  const code = el.dataset.code;
  if (all('accounts').some(a => a.currency === code)) { toast(`An account uses ${code}, so it can't be removed`); return; }
  del('currencies', code);
};
actions.fetchRates = async () => {
  const main = mainCur(), codes = all('currencies').map(c => c.code).filter(c => c !== main);
  if (!codes.length) { toast('Add a currency first'); return; }
  toast('Fetching rates…', { timeout: 1500 });
  try {
    let rates = null;
    try { const r = await fetch(`https://api.frankfurter.app/latest?from=${main}&to=${codes.join(',')}`); if (r.ok) rates = (await r.json()).rates; } catch {}
    if (!rates) { const r = await fetch(`https://open.er-api.com/v6/latest/${main}`); if (r.ok) rates = (await r.json()).rates; }
    if (!rates) throw new Error();
    let n = 0;
    for (const code of codes) if (rates[code]) { put('currencies', { ...get('currencies', code), rate: 1 / rates[code] }, { silent: true }); n++; }
    setSettings({ ratesAt: Date.now() });
    toast(`Updated ${n} rate${n === 1 ? '' : 's'}`);
  } catch { toast("Couldn't reach the rates service. Check your connection, or type rates in yourself."); }
};

// ================= Budgets =================
function budgets() {
  const cats = catsOf('expense');
  const b = Object.fromEntries(all('budgets').map(x => [x.categoryId || '_total', x]));
  const avg = {};
  const months = [1, 2, 3].map(i => addMonths(thisMonth(), -i));
  for (const m of months) for (const t of monthTx(m)) if (t.type === 'expense') { const c = topCat(t.categoryId); if (c) avg[c.id] = (avg[c.id] || 0) + txMain(t) / 3; avg._total = (avg._total || 0) + txMain(t) / 3; }
  const field = (key, emoji, name) => `<div class="accrow"><span class="ico">${esc(emoji)}</span><div class="grow"><div style="font-weight:600">${esc(name)}</div><div class="small muted">${avg[key] ? `Avg last 3 months: ${fmt(avg[key])}` : 'No recent spending'}</div></div>
    <input class="input num" style="width:130px" inputmode="decimal" placeholder="No limit" data-budget="${esc(key)}" value="${b[key] ? b[key].amount : ''}" aria-label="Monthly budget for ${esc(name)}"></div>`;
  return `<div class="stack" style="max-width:680px"><p class="muted" style="margin:0">Monthly limits in ${esc(mainCur())}. Leave a box empty for no limit. The Stats page shows how each month is tracking.</p>
    <section class="card">${field('_total', '🧮', 'All spending')}</section>
    <section class="card">${cats.map(c => field(c.id, c.emoji || '🏷️', c.name)).join('')}</section>
    <div class="row"><button class="btn" data-act="budgetSuggest">Fill from my averages</button><span class="grow"></span><button class="btn primary" data-act="saveBudgets">Save budgets</button></div></div>`;
}
actions.budgetSuggest = () => {
  const months = [1, 2, 3].map(i => addMonths(thisMonth(), -i)); const avg = {};
  for (const m of months) for (const t of monthTx(m)) if (t.type === 'expense') { const c = topCat(t.categoryId); if (c) avg[c.id] = (avg[c.id] || 0) + txMain(t) / 3; avg._total = (avg._total || 0) + txMain(t) / 3; }
  $$('[data-budget]').forEach(i => { const v = avg[i.dataset.budget]; if (v && !i.value) i.value = Math.ceil(v / 10) * 10; });
  toast('Filled empty boxes with your 3-month averages, rounded up. Adjust and save.');
};
actions.saveBudgets = () => {
  const ex = Object.fromEntries(all('budgets').map(x => [x.categoryId || '_total', x]));
  for (const i of $$('[data-budget]')) {
    const key = i.dataset.budget, v = parseFloat(i.value.replace(/,/g, ''));
    if (v > 0) { if (!ex[key] || ex[key].amount !== v) put('budgets', { ...(ex[key] || {}), categoryId: key === '_total' ? null : key, amount: v }, { silent: true }); }
    else if (ex[key]) del('budgets', ex[key].id, { silent: true });
  }
  changed({ coll: 'budgets' }); toast('Budgets saved'); location.hash = '#/stats';
};

// ================= Recurring =================
function recurring() {
  const list = all('recurring').sort((a, b) => (a.nextDate || '').localeCompare(b.nextDate || ''));
  const freq = r => ({ daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[r.freq]);
  return `<div class="stack" style="max-width:680px"><div class="row"><p class="muted grow" style="margin:0">Tally adds these on their dates, even if you only open the app later.</p><button class="btn sm primary" data-act="editRecurring">${icon('plus')} Add</button></div>
    ${list.length ? `<section class="card"><ul class="setlist">${list.map(r => { const c = get('categories', r.template.categoryId); return `<li><button class="setitem" data-act="editRecurring" data-id="${esc(r.id)}"><span class="e">${r.template.type === 'transfer' ? '↔️' : esc(c?.emoji || '🔁')}</span><span class="grow"><div class="t">${esc(r.template.note || (c ? c.name : 'Repeating entry'))}</div><div class="d">Every ${r.interval > 1 ? r.interval + ' ' + freq(r) + 's' : freq(r)} · next ${r.paused ? 'paused' : esc(new Date(r.nextDate).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' }))}${r.endDate ? ' · ends ' + esc(r.endDate) : ''}</div></span>
      <span class="num ${r.template.type === 'income' ? 'inc' : r.template.type === 'expense' ? 'exp' : ''}" style="font-weight:700">${fmt(r.template.type === 'expense' ? -r.template.amount : r.template.amount, get('accounts', r.template.accountId)?.currency)}</span></button></li>`; }).join('')}</ul></section>`
      : `<div class="card empty"><div class="big">🔁</div><b>No repeating entries yet</b><p>Add your salary, phone bill, Spotify or rent once, and Tally logs them on schedule.</p><button class="btn primary" data-act="editRecurring">${icon('plus')} Add one</button></div>`}</div>`;
}

// ================= Rules =================
function rules() {
  const list = all('rules').sort((a, b) => a.match.localeCompare(b.match));
  return `<div class="stack" style="max-width:680px"><div class="row"><p class="muted grow" style="margin:0">When a description contains the text, Tally fills in the category for you, in the add form and for imported or captured transactions.</p><button class="btn sm primary" data-act="editRule">${icon('plus')} Add rule</button></div>
    <section class="card pad"><label class="field" style="margin:0"><span class="lab">Try a description</span><input class="input" id="ruletest" placeholder="e.g. SUKIYA ORCHARD" data-act-input="ruleTest"><span class="hint" id="ruleres"></span></label></section>
    ${list.length ? `<section class="card"><ul class="setlist">${list.map(r => { const c = get('categories', r.categoryId); return `<li><button class="setitem" data-act="editRule" data-id="${esc(r.id)}"><span class="e">${esc(c?.emoji || '🪄')}</span><span class="grow"><div class="t">"${esc(r.match)}" → ${esc(catLabel(c))}</div><div class="d">${[r.accountId && 'Account: ' + (get('accounts', r.accountId)?.name || ''), r.rename && 'Rename to ' + r.rename].filter(Boolean).map(esc).join(' · ') || 'Any account'}</div></span><span class="chev">${icon('chevR')}</span></button></li>`; }).join('')}</ul></section>
      <button class="btn" data-act="applyRules">Apply rules to uncategorised entries</button>`
      : `<div class="card empty"><div class="big">🪄</div><b>No rules yet</b><p>Example: "Sukiya" → Food. Tally will also offer to make a rule when you file the same place the same way twice.</p></div>`}</div>`;
}
inputActions.ruleTest = el => { const r = matchRule(el.value); const o = $('#ruleres'); o.textContent = el.value ? (r ? `Matches "${r.match}" → ${catLabel(get('categories', r.categoryId))}` : 'No rule matches') : ''; o.className = 'hint ' + (r ? 'ok' : ''); };
actions.applyRules = () => {
  let n = 0;
  for (const t of txs()) if ((t.type === 'expense' || t.type === 'income') && !t.categoryId) { const r = matchRule(t.note); const c = r && get('categories', r.categoryId); if (c && c.type === t.type) { put('transactions', { ...t, categoryId: c.id }, { silent: true }); n++; } }
  changed({ coll: 'transactions' }); toast(n ? `Categorised ${n} entr${n === 1 ? 'y' : 'ies'}` : 'No uncategorised entries matched a rule');
};
actions.editRule = el => {
  const r = el.dataset.id ? get('rules', el.dataset.id) : null;
  const opts = t => catsOf(t).flatMap(c => [c, ...catsOf(t, c.id)]).map(c => `<option value="${esc(c.id)}" ${r?.categoryId === c.id ? 'selected' : ''}>${c.parentId ? '  › ' : esc(c.emoji || '') + ' '}${esc(c.name)}</option>`).join('');
  const s = openSheet({
    title: r ? 'Edit rule' : 'New rule',
    body: `<label class="field"><span class="lab">When the description contains</span><input class="input" id="r-m" value="${esc(r?.match || '')}" placeholder="e.g. Sukiya" autofocus><span class="hint">Not case-sensitive. "grab" matches "GRAB*RIDE 1234".</span></label>
      <label class="field"><span class="lab">File it under</span><select class="input" id="r-c"><optgroup label="Spending">${opts('expense')}</optgroup><optgroup label="Income">${opts('income')}</optgroup></select></label>
      <label class="field"><span class="lab">And use account (optional)</span><select class="input" id="r-a"><option value="">Keep whichever account it came from</option>${accountsSorted().map(a => `<option value="${esc(a.id)}" ${r?.accountId === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
      <label class="field"><span class="lab">Tidy the description to (optional)</span><input class="input" id="r-n" value="${esc(r?.rename || '')}" placeholder="e.g. Sukiya"><span class="hint">Used for captured notifications and statement lines.</span></label>`,
    foot: `${r ? `<button class="btn danger" data-delr>${icon('trash')} Delete</button>` : ''}<button class="btn primary" data-save>Save rule</button>`,
  });
  s.querySelector('[data-save]').onclick = () => {
    const match = $('#r-m', s).value.trim();
    if (match.length < 2) { toast('Type at least 2 characters to match'); return; }
    put('rules', { ...(r || {}), match, categoryId: $('#r-c', s).value, accountId: $('#r-a', s).value || null, rename: $('#r-n', s).value.trim() });
    closeSheet(); toast('Rule saved');
  };
  s.querySelector('[data-delr]')?.addEventListener('click', () => { closeSheet(); del('rules', r.id); toast('Rule deleted', { action: 'Undo', onAction: () => undelete('rules', r.id) }); });
};

// ================= Google Drive sync =================
function syncPage() {
  const d = S.device;
  if (!isConfigured()) {
    d.pendingSecret ||= newSecret(); persistDevice();
    return `<div class="stack" style="max-width:760px">
      <section class="card pad"><h3>How sync works</h3><p class="small" style="margin:0">You add a small script to your own Google account. It keeps Tally's data in a <b>Tally</b> folder in your Google Drive, with a daily backup for 14 days. Your phone and laptop both talk to it, and it also receives bank notifications from your phone. Nobody else can use it without your secret key. Setup takes about 5 minutes, once.</p></section>
      <section class="card pad"><ol class="steps">
        <li><b>Create the script</b>Open Google Apps Script, signed in to the Google account whose Drive you want to use. Click <b>New project</b>, delete the sample code, and paste in Tally's script. Then click <b>Untitled project</b> at the top and name it <b>Tally sync</b>.
          <div class="row wrap" style="margin-top:10px"><a class="btn sm" href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">${icon('external')} Open Apps Script</a><button class="btn sm primary" data-act="copyScript">${icon('copy')} Copy script</button></div>
          <div class="hint">The copied script already contains your secret key.</div></li>
        <li><b>Publish it as a web app</b><ul><li>Click the blue <b>Deploy</b> button, then <b>New deployment</b>.</li><li>Click the gear next to "Select type" and choose <b>Web app</b>.</li><li>Set <b>Execute as</b> to <b>Me</b> and <b>Who has access</b> to <b>Anyone</b>. The secret key is what keeps it private.</li><li>Click <b>Deploy</b>, then <b>Authorize access</b> and pick your account.</li><li>Google warns that it "hasn't verified this app", because the script is yours and not from a store. Click <b>Advanced</b>, then <b>Go to Tally sync (unsafe)</b>, then <b>Allow</b>.</li><li>Copy the <b>Web app URL</b>. It ends in <span class="code">/exec</span>.</li></ul></li>
        <li><b>Connect Tally</b><label class="field" style="margin:8px 0 0"><input class="input" id="sync-url" placeholder="https://script.google.com/macros/s/…/exec" inputmode="url" autocomplete="off"></label>
          <button class="btn primary" data-act="connectSync" style="margin-top:8px">${icon('cloud')} Connect</button><div class="hint" id="sync-msg"></div></li>
      </ol></section>
      <section class="card pad"><h3>Already set this up on another device?</h3><p class="small muted" style="margin-top:0">On that device, open Settings › Google Drive sync › <b>Link another device</b>, then open the link here. Or paste the URL and key:</p>
        <div class="two"><input class="input" id="link-url" placeholder="Web app URL"><input class="input" id="link-key" placeholder="Secret key"></div>
        <button class="btn" data-act="linkDevice" style="margin-top:10px">Connect this device</button><div class="hint" id="link-msg"></div></section></div>`;
  }
  const st = syncState;
  return `<div class="stack" style="max-width:720px">
    <section class="card pad"><div class="row"><span style="font-size:28px">${st.status === 'error' ? '⚠️' : '✅'}</span><div class="grow"><b>${st.status === 'error' ? 'Sync needs attention' : st.status === 'syncing' ? 'Syncing…' : st.status === 'offline' ? "Offline. Tally will sync when you're back online" : 'Connected to Google Drive'}</b>
      <div class="small muted">${st.status === 'error' ? esc(st.lastError) : S.device.lastSync ? 'Last synced ' + timeAgo(S.device.lastSync) : 'Not synced yet'}</div></div><button class="btn sm primary" data-act="syncNow">${icon('sync')} Sync now</button></div>
      ${d.sync.folderUrl ? `<a class="btn sm" style="margin-top:12px" href="${esc(d.sync.folderUrl)}" target="_blank" rel="noopener">${icon('external')} Open the Tally folder in Drive</a>` : ''}
      <p class="small muted" style="margin-bottom:0">Tally syncs when it opens, a few seconds after each change, and every few minutes while open.</p></section>
    <section class="card pad"><h3>Link another device</h3><p class="small muted" style="margin-top:0">Send yourself this link (e.g. in a WhatsApp chat with yourself) and open it on your phone or laptop. Treat it like a password.</p>
      <div class="row wrap"><button class="btn sm primary" data-act="copyLink">${icon('copy')} Copy setup link</button><button class="btn sm" data-act="showKey">Show URL & key</button></div><div id="keybox"></div></section>
    <section class="card pad"><h3>Passphrase encryption</h3>
      <p class="small muted" style="margin-top:0">Optional. Scrambles your data before it reaches Google Drive, so the file is unreadable without the passphrase. Every device needs the same passphrase, and <b>a forgotten passphrase can't be recovered</b>.</p>
      ${d.sync.passphrase ? `<p class="small"><b>On.</b> This device has the passphrase.</p><div class="row"><button class="btn sm" data-act="setPass">Change passphrase</button><button class="btn sm ghost danger" data-act="clearPass">Turn off</button></div>` : `<button class="btn sm" data-act="setPass">${syncState.lastError.includes('passphrase') ? 'Enter passphrase' : 'Set a passphrase'}</button>`}</section>
    <section class="card pad"><h3>Disconnect</h3><p class="small muted" style="margin-top:0">Stops syncing on this device. Your data stays here and in Google Drive.</p><button class="btn sm danger" data-act="disconnect">Disconnect this device</button></section></div>`;
}
actions.copyScript = async () => {
  try {
    const code = await (await fetch('apps-script/Code.gs', { cache: 'no-cache' })).text();
    await copyText(code.replace('__TALLY_SECRET__', S.device.pendingSecret));
    toast('Script copied. Paste it into Apps Script.');
  } catch { toast("Couldn't load the script. Check your connection and try again."); }
};
actions.connectSync = async () => {
  const url = $('#sync-url').value.trim(), msg = $('#sync-msg');
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec/.test(url)) { msg.textContent = 'Paste the Web app URL from step 2. It starts with https://script.google.com/macros/s/ and ends with /exec.'; msg.className = 'hint bad'; return; }
  await connect({ url, key: S.device.pendingSecret }, msg);
};
actions.linkDevice = async () => {
  const url = $('#link-url').value.trim(), key = $('#link-key').value.trim(), msg = $('#link-msg');
  if (!url || !key) { msg.textContent = 'Paste both the URL and the key.'; msg.className = 'hint bad'; return; }
  await connect({ url, key }, msg);
};
export async function connect(cfg, msg) {
  if (msg) { msg.textContent = 'Checking…'; msg.className = 'hint'; }
  try {
    const j = await testConnection(cfg);
    S.device.sync = { url: cfg.url, key: cfg.key, folderUrl: j.folderUrl || '' };
    delete S.device.pendingSecret;
    await persistDevice();
    if (msg) { msg.textContent = 'Connected! Syncing your data…'; msg.className = 'hint ok'; }
    await syncNow('connect');
    toast(syncState.status === 'ok' ? 'Google Drive sync is on' : 'Connected, but sync hit a problem. See Settings.');
    rerender();
    return true;
  } catch (e) {
    const m = e.message === 'Failed to fetch' ? "Couldn't reach the script. Check the URL, and that \"Who has access\" is set to Anyone." : e.message;
    if (msg) { msg.textContent = m; msg.className = 'hint bad'; } else toast(m);
    return false;
  }
}
actions.syncNow = async () => { await syncNow('manual'); toast(syncState.status === 'ok' ? 'Synced' : syncState.lastError || 'Sync failed'); rerender(); };
actions.copyLink = async () => { await copyText(connectLink()); toast('Setup link copied'); };
actions.showKey = () => { $('#keybox').innerHTML = `<div class="kv" style="margin-top:12px"><span class="muted">URL</span><span class="code">${esc(S.device.sync.url)}</span><span class="muted">Key</span><span class="code">${esc(S.device.sync.key)}</span></div>`; };
actions.disconnect = async () => { if (await confirmDialog({ title: 'Disconnect sync?', message: 'This device stops syncing. Nothing is deleted.', confirm: 'Disconnect', danger: false })) { S.device.sync = null; await persistDevice(); syncState.status = 'off'; rerender(); toast('Sync turned off on this device'); } };
actions.setPass = () => {
  const s = openSheet({ title: 'Passphrase', body: `<label class="field"><span class="lab">Passphrase</span><input class="input" type="password" id="pp1" autocomplete="new-password" autofocus></label><label class="field"><span class="lab">Type it again</span><input class="input" type="password" id="pp2" autocomplete="new-password"></label><p class="small muted">Use the same passphrase on every device. Write it down somewhere safe.</p>`, foot: '<button class="btn primary block" data-save>Save passphrase</button>' });
  s.querySelector('[data-save]').onclick = async () => {
    const a = $('#pp1', s).value, b = $('#pp2', s).value;
    if (a.length < 6) { toast('Use at least 6 characters'); return; }
    if (a !== b) { toast("The two passphrases don't match"); return; }
    S.device.sync.passphrase = a; await persistDevice(); closeSheet();
    setSettings({});
    await syncNow('pass'); toast(syncState.status === 'ok' ? 'Encryption on. Synced.' : syncState.lastError); rerender();
  };
};
actions.clearPass = async () => { if (await confirmDialog({ title: 'Turn off encryption?', message: 'Your data will be stored in Drive as readable text. Do the same on your other devices.', confirm: 'Turn off', danger: false })) { delete S.device.sync.passphrase; await persistDevice(); setSettings({}); await syncNow('pass'); rerender(); } };

// ================= Bank notifications guide =================
function notifications() {
  const ok = isConfigured();
  const url = ok ? S.device.sync.url : '';
  const key = ok ? S.device.sync.key : '';
  const maps = all('appMap').sort((a, b) => a.app.localeCompare(b.app));
  const param = (k, v, note) => `<tr><td class="code">${esc(k)}</td><td>${v}</td><td>${note ? `<button class="btn sm" data-act="copyVal" data-v="${esc(v)}">${icon('copy')}</button>` : ''}</td></tr>`;
  return `<div class="stack" style="max-width:780px">
    <section class="card pad"><h3>How it works</h3>
      <p class="small" style="margin-top:0">Android lets an app read the notifications on your phone. A free automation app, <b>MacroDroid</b>, watches for notifications from your banking apps and forwards the text to your Tally sync script in Google Drive. Next time Tally syncs, they appear under <b>To review</b> (the inbox icon at the top) with the amount, merchant and category already filled in. You check each one and tap Add.</p>
      <div class="row wrap small" style="gap:6px"><span class="pill">🏦 Bank app notification</span>→<span class="pill">🤖 MacroDroid</span>→<span class="pill">☁️ Your sync script</span>→<span class="pill">📥 To review in Tally</span></div>
      <p class="small muted">Why not fully automatic? Singapore banks don't let personal apps connect to your account directly. Reading your own notifications is the most reliable route, and the review step catches anything misread.</p></section>
    ${ok ? '' : `<div class="callout warn">Set up <b>Google Drive sync</b> first. Notifications are delivered through the same script. <button class="link" data-act="go" data-r="settings/sync">Set up sync</button></div>`}
    <section class="card pad"><ol class="steps">
      <li><b>Turn on transaction alerts in your banking apps</b>In each app you use (DBS PayLah!/digibank, Trust, MariBank, YouTrip, Chocolate, UOB, SC), allow notifications and switch on transaction or payment alerts. Where a bank lets you set an alert threshold, set it as low as it goes so small purchases are included.</li>
      <li><b>Install MacroDroid</b>Get <b>MacroDroid – Device Automation</b> from the Play Store. The free version allows 5 macros. You need 1.
        <div style="margin-top:8px"><a class="btn sm" href="https://play.google.com/store/apps/details?id=com.arlosoft.macrodroid" target="_blank" rel="noopener">${icon('external')} Open in Play Store</a></div></li>
      <li><b>Add the trigger</b><ul><li>In MacroDroid, tap <b>Add Macro</b> and name it <b>Tally bank alerts</b>.</li><li>Tap <b>+</b> in the red <b>Triggers</b> box, search for <b>Notification</b>, choose <b>Notification Received</b>.</li><li>Choose <b>Select Application(s)</b>, tick each banking app, then OK.</li><li>For content, leave <b>Any Content</b>. Tick <b>Ignore ongoing notifications</b> if offered.</li><li>When Android asks, give MacroDroid <b>Notification access</b>. If it doesn't ask: Settings › Notifications › Device &amp; app notifications (or "Notification access") › MacroDroid › On.</li></ul></li>
      <li><b>Add the action</b><ul><li>Tap <b>+</b> in the blue <b>Actions</b> box, search for <b>HTTP Request</b>.</li><li>Method: <b>GET</b>. URL: paste the address below.</li><li>Open the <b>Query parameters</b> section and add these five. For the last three, tap the magic text button (labelled <b>…</b> or <b>[ ]</b>) and pick the matching notification item instead of typing.</li></ul>
        ${ok ? `<div class="row" style="margin:8px 0"><span class="code grow">${esc(url)}</span><button class="btn sm" data-act="copyVal" data-v="${esc(url)}">${icon('copy')} Copy URL</button></div>
        <div style="overflow:auto"><table class="small" style="border-collapse:collapse;width:100%"><thead><tr class="muted"><td>Name</td><td>Value</td><td></td></tr></thead><tbody>
          ${param('action', 'capture', true)}${param('key', key, true)}
          <tr><td class="code">app</td><td>Magic text: <b>Notification app name</b> <span class="muted">(often shown as [app_name])</span></td><td></td></tr>
          <tr><td class="code">title</td><td>Magic text: <b>Notification title</b> <span class="muted">([notification_title])</span></td><td></td></tr>
          <tr><td class="code">text</td><td>Magic text: <b>Notification text</b> <span class="muted">([notification])</span></td><td></td></tr></tbody></table></div>
        <p class="hint">If your MacroDroid version has no Query parameters section, use this as the URL and turn on "URL encode" if offered: <button class="link" data-act="copyVal" data-v="${esc(url + '?action=capture&key=' + key + '&app=[app_name]&title=[notification_title]&text=[notification]')}">copy the full URL</button>.</p>` : '<p class="hint bad">Your personal URL and key appear here once sync is set up.</p>'}
        <ul><li>Tap the tick to save the action, then the tick again to save the macro.</li></ul></li>
      <li><b>Keep MacroDroid running</b>Android may stop apps in the background. Go to Settings › Apps › MacroDroid › Battery and choose <b>Unrestricted</b>. On Samsung, also take it out of "Sleeping apps".</li>
      <li><b>Test it</b>First check that the script receives captures: <button class="btn sm" data-act="testCapture" ${ok ? '' : 'disabled'}>Send a test to my inbox</button><br>Then test MacroDroid with a small real payment, or any notification from a ticked app. Open Tally (or tap Sync now) and it appears in To review within a minute.</li>
    </ol></section>
    <section class="card"><div class="grouphead"><span>Apps seen so far</span></div>
      ${maps.length ? maps.map(m => `<div class="accrow"><span class="grow"><b>${esc(m.app || 'Unknown app')}</b><div class="small muted">Captured notifications go to</div></span>
        <select class="input" style="width:190px;height:38px" data-act-change="appMap" data-id="${esc(m.id)}"><option value="">Ask me each time</option>${accountsSorted().map(a => `<option value="${esc(a.id)}" ${m.accountId === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}<option value="__ignore" ${m.ignore ? 'selected' : ''}>Ignore this app</option></select></div>`).join('')
        : '<p class="pad small muted" style="margin:0">Once a notification arrives, its app shows here so you can link it to an account, e.g. PayLah! → PayLah (DBS). Tally also learns this the first time you add one.</p>'}</section>
    <section class="card pad small"><h3>Privacy</h3>Only notifications from the apps you tick are forwarded, and only to your own script in your Google account. Waiting notifications sit in <span class="code">inbox.json</span> in your Tally folder until Tally collects them, then they're deleted from there. If you use passphrase encryption, captured notifications are stored as plain text until collected.<br><br><b>Prefer Tasker?</b> The same setup works: a "Notification" event profile plus an "HTTP Request" GET task with the same URL and parameters (%evtprm values for title and text).</section></div>`;
}
actions.copyVal = async el => { await copyText(el.dataset.v); toast('Copied'); };
changeActions.appMap = el => { const m = get('appMap', el.dataset.id); put('appMap', { ...m, accountId: el.value && el.value !== '__ignore' ? el.value : null, ignore: el.value === '__ignore' }); toast('Saved'); };
actions.testCapture = async () => {
  try {
    await call('capture', { app: 'Tally test', title: 'Card transaction', text: 'You spent SGD 12.50 at SUKIYA ORCHARD on your card ending 1234.' });
    await syncNow('test');
    toast('Test sent. Opening To review.');
    setTimeout(() => openInbox(), 400);
  } catch (e) { toast(e.message); }
};

// ================= Import =================
function importPage() {
  return `<div class="stack" style="max-width:720px">
    <section class="card pad"><h3>📱 Money Manager backup</h3><p class="small muted" style="margin-top:0">Pick the <span class="code">.sqlite</span> (or <span class="code">.mmbak</span>) backup from the Money Manager app. Accounts, categories, currencies and every transaction come across. Importing the same file twice won't create duplicates.</p><button class="btn primary" data-act="importMM">Choose backup file</button></section>
    <section class="card pad"><h3>🧾 Bank statement (CSV)</h3><p class="small muted" style="margin-top:0">Most banks let you download transactions as CSV from internet banking. Lines go to <b>To review</b>, where matching entries you already have are set aside as likely duplicates.</p><button class="btn" data-act="importCSV">Choose CSV file</button></section>
    <section class="card pad"><h3>💾 Tally backup</h3><p class="small muted" style="margin-top:0">Restore a backup file made from Export & backup.</p><button class="btn" data-act="importBackup">Choose backup file</button></section></div>`;
}
actions.importMM = () => importMoneyManagerFlow();
export async function importMoneyManagerFlow(after) {
  const f = await pickFile('.sqlite,.mmbak,.db,.sqlite3,application/octet-stream,application/x-sqlite3');
  if (!f) return;
  let mm;
  try { mm = readMoneyManager(await f.arrayBuffer()); }
  catch (e) { toast(e.message, { timeout: 7000 }); return; }
  const empty = txs().length === 0;
  const accRows = mm.accounts.map(a => `<div class="accrow"><span class="ico">${ACCOUNT_TYPES[a.type]?.emoji}</span><span class="grow"><b>${esc(a.name)}</b><div class="small muted">${esc(ACCOUNT_TYPES[a.type]?.label)}${a.groupName ? ' · was "' + esc(a.groupName) + '"' : ''}</div></span><span class="num" style="font-weight:700">${fmt(mm.balances[a.mmId] || 0, a.currency)}</span></div>`).join('');
  const s = openSheet({
    title: 'Import from Money Manager', wide: true,
    body: `<div class="split" style="margin:0 0 14px"><div><div class="k">Transactions</div><div class="v num">${mm.transactions.length}</div></div><div><div class="k">From</div><div class="v">${esc(mm.from || '–')}</div></div><div><div class="k">To</div><div class="v">${esc(mm.to || '–')}</div></div></div>
      <p class="small muted" style="margin-top:0">${mm.categories.length} categories · ${mm.currencies.length} currencies (${esc(mm.currencies.map(c => c.code).join(', '))}) · main currency ${esc(mm.main)}. Money Manager's "Difference" entries come in as balance corrections and investment value updates, so they don't count as income or spending.</p>
      <h3>Accounts and their balances</h3><div class="card" style="box-shadow:none;border:1px solid var(--line)">${accRows}</div>
      ${empty ? `<label class="switch" style="margin-top:14px"><input type="checkbox" id="mm-replace" checked> Use Money Manager's categories instead of Tally's starter set</label>` : `<p class="small muted" style="margin-top:14px">Accounts and categories with the same name as ones you already have are merged.</p>`}`,
    foot: `<button class="btn" data-cancel>Cancel</button><button class="btn primary" data-go>Import ${mm.transactions.length} transactions</button>`,
  });
  s.querySelector('[data-cancel]').onclick = closeSheet;
  s.querySelector('[data-go]').onclick = () => {
    const res = applyMoneyManager(mm, { replaceCategories: $('#mm-replace', s)?.checked });
    closeSheet();
    if (after) after(res);
    else toast(`Imported ${res.added} transactions${res.skipped ? `, skipped ${res.skipped} already here` : ''}`, { timeout: 6000 });
  };
}
actions.importCSV = async () => {
  const f = await pickFile('.csv,text/csv,text/plain'); if (!f) return;
  const text = await f.text();
  const rows = parseCSV(text);
  if (rows.length < 2) { toast("That file doesn't have any rows"); return; }
  const h = detectHeader(rows), header = rows[h], data = rows.slice(h + 1);
  const g = guessColumns(header);
  const col = (id, sel, allowNone) => `<select class="input" id="${id}">${allowNone ? '<option value="-1">(none)</option>' : ''}${header.map((c, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${esc(c || 'Column ' + (i + 1))}</option>`).join('')}</select>`;
  const s = openSheet({
    title: `Import ${f.name}`, wide: true,
    body: `<p class="small muted" style="margin-top:0">${data.length} rows found. Tell Tally which columns hold what.</p>
      <label class="field"><span class="lab">Account these belong to</span><select class="input" id="csv-acc">${accountsSorted().map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}</select></label>
      <div class="two"><label class="field"><span class="lab">Date column</span>${col('csv-date', g.date)}</label><label class="field"><span class="lab">Date format</span><select class="input" id="csv-order"><option value="dmy">Day/Month/Year</option><option value="mdy">Month/Day/Year</option></select></label></div>
      <label class="field"><span class="lab">Description column</span>${col('csv-desc', g.desc >= 0 ? g.desc : 1)}</label>
      <div class="two"><label class="field"><span class="lab">Amount column (one column, minus = spent)</span>${col('csv-amt', g.amount, true)}</label><label class="switch" style="align-self:end;margin-bottom:14px"><input type="checkbox" id="csv-flip"> Spending is positive</label></div>
      <div class="two"><label class="field"><span class="lab">…or Debit / withdrawal column</span>${col('csv-deb', g.amount >= 0 ? -1 : g.debit, true)}</label><label class="field"><span class="lab">Credit / deposit column</span>${col('csv-cred', g.amount >= 0 ? -1 : g.credit, true)}</label></div>
      <div id="csv-prev" class="small"></div>`,
    foot: `<button class="btn" data-cancel>Cancel</button><button class="btn primary" data-go>Send to To review</button>`,
  });
  const build = () => statementToInbox(data, { date: +$('#csv-date', s).value, desc: +$('#csv-desc', s).value, amount: +$('#csv-amt', s).value, debit: +$('#csv-deb', s).value, credit: +$('#csv-cred', s).value }, $('#csv-acc', s).value, { dateOrder: $('#csv-order', s).value, flip: $('#csv-flip', s).checked });
  const prev = () => { const items = build(); $('#csv-prev', s).innerHTML = items.length ? `<b>${items.length} lines recognised</b>${items.filter(i => i.dupOf).length ? `, ${items.filter(i => i.dupOf).length} look like entries you already have` : ''}. First few:<ul>${items.slice(0, 4).map(i => `<li>${esc(i.date)} · ${esc(i.parsed.merchant)} · <span class="${i.parsed.type === 'expense' ? 'exp' : 'inc'}">${fmt(i.parsed.type === 'expense' ? -i.parsed.amount : i.parsed.amount, i.parsed.currency)}</span></li>`).join('')}</ul>` : '<span class="hint bad">No lines recognised yet. Check the date and amount columns.</span>'; };
  s.addEventListener('change', prev); prev();
  s.querySelector('[data-cancel]').onclick = closeSheet;
  s.querySelector('[data-go]').onclick = () => {
    const items = build(); if (!items.length) { toast('No lines recognised'); return; }
    for (const i of items) put('inbox', i, { silent: true });
    changed({ coll: 'inbox' }); closeSheet();
    setTimeout(() => openInbox(), 60);
  };
};
actions.importBackup = async () => {
  const f = await pickFile('.json,application/json'); if (!f) return;
  const text = await f.text();
  const s = openSheet({ title: 'Restore backup', body: `<p style="margin-top:0">How should <b>${esc(f.name)}</b> be restored?</p><button class="choice" data-mode="merge"><span class="e">🔀</span><span><div class="t">Merge with what's here</div><div class="small muted">Keeps everything, newest version of each entry wins.</div></span></button><button class="choice" data-mode="replace"><span class="e">♻️</span><span><div class="t">Replace everything</div><div class="small muted">Makes Tally exactly match the backup, on every synced device.</div></span></button>` });
  s.addEventListener('click', e => { const b = e.target.closest('[data-mode]'); if (!b) return; try { restoreBackup(text, b.dataset.mode); closeSheet(); applyTheme(); toast('Backup restored'); } catch (err) { toast(err.message); } });
};

// ================= Export =================
function exportPage() {
  return `<div class="stack" style="max-width:720px"><p class="muted" style="margin:0">Your data is yours. Take it anywhere.</p>
    <section class="card pad"><h3>📊 Excel workbook</h3><p class="small muted" style="margin-top:0">Transactions, accounts, categories, budgets and goals on separate sheets, with real dates and numbers so you can filter and pivot.</p><button class="btn primary" data-act="exportXLSX">Download .xlsx</button></section>
    <section class="card pad"><h3>📄 CSV</h3><p class="small muted" style="margin-top:0">All transactions in one file. Opens in Excel, Google Sheets and Numbers.</p><button class="btn" data-act="exportCSV">Download .csv</button></section>
    <section class="card pad"><h3>💾 Full backup</h3><p class="small muted" style="margin-top:0">Everything, including settings and theme, in a file Tally can restore. Google Drive sync also keeps 14 days of daily backups automatically.</p><button class="btn" data-act="exportBackup">Download backup</button></section></div>`;
}
actions.exportXLSX = () => { download(`tally-${stamp()}.xlsx`, buildXLSX(exportSheets())); toast('Excel file downloaded'); };
actions.exportCSV = () => { download(`tally-transactions-${stamp()}.csv`, toCSV(transactionRows()), 'text/csv'); toast('CSV downloaded'); };
actions.exportBackup = () => { download(`tally-backup-${stamp()}.json`, backupJSON(), 'application/json'); toast('Backup downloaded'); };

// ================= Security =================
function security() {
  const on = !!S.device.pinHash;
  return `<div class="stack" style="max-width:600px"><section class="card pad"><h3>PIN lock</h3><p class="small muted" style="margin-top:0">Asks for a PIN when Tally opens and after 5 minutes in the background. It's set per device.</p>
    ${on ? '<div class="row"><button class="btn" data-act="setPin">Change PIN</button><button class="btn ghost danger" data-act="removePin">Turn off</button></div>' : '<button class="btn primary" data-act="setPin">Turn on PIN lock</button>'}</section>
    <section class="card pad small muted">For encrypting the copy in Google Drive, use the passphrase option in <button class="link" data-act="go" data-r="settings/sync">Google Drive sync</button>.</section></div>`;
}
actions.setPin = () => {
  const s = openSheet({ title: 'Set a PIN', body: `<label class="field"><span class="lab">New PIN (4 to 8 digits)</span><input class="input" id="pin1" type="password" inputmode="numeric" autocomplete="new-password" autofocus></label><label class="field"><span class="lab">Type it again</span><input class="input" id="pin2" type="password" inputmode="numeric" autocomplete="new-password"></label>`, foot: '<button class="btn primary block" data-save>Save PIN</button>' });
  s.querySelector('[data-save]').onclick = async () => {
    const a = $('#pin1', s).value, b = $('#pin2', s).value;
    if (!/^\d{4,8}$/.test(a)) { toast('Use 4 to 8 digits'); return; }
    if (a !== b) { toast("The PINs don't match"); return; }
    S.device.pinHash = await sha256('tally:' + a); await persistDevice(); closeSheet(); rerender(); toast('PIN lock is on');
  };
};
actions.removePin = async () => { S.device.pinHash = null; await persistDevice(); rerender(); toast('PIN lock is off'); };

// ================= General =================
function general() {
  const ws = settings().weekStart ?? 1;
  return `<div class="stack" style="max-width:600px">
    <section class="card pad"><h3>Calendar</h3><div class="seg"><button data-act="weekStart" data-v="1" aria-pressed="${ws === 1}">Week starts Monday</button><button data-act="weekStart" data-v="0" aria-pressed="${ws === 0}">Sunday</button></div></section>
    <section class="card pad"><h3>Install Tally</h3><p class="small muted" style="margin-top:0"><b>Windows:</b> in Edge or Chrome, click the install icon in the address bar (or menu › Apps › Install Tally). <b>Android:</b> in Chrome, tap ⋮ › Add to Home screen › Install. It then opens like a normal app and works offline.</p></section>
    <section class="card pad"><h3>About</h3><div class="kv small"><span class="muted">Version</span><span>${APP_VERSION}</span><span class="muted">Entries</span><span>${txs().length}</span><span class="muted">Device ID</span><span class="code">${esc(S.device.deviceId.slice(0, 8))}</span></div>
      <button class="btn sm" style="margin-top:12px" data-act="checkUpdate">${icon('sync')} Check for updates</button></section>
    <section class="card pad"><h3>Erase this device</h3><p class="small muted" style="margin-top:0">Removes all Tally data from this device only. Google Drive and other devices keep theirs. Download a backup first if you're unsure.</p><button class="btn danger" data-act="eraseDevice">Erase data on this device</button></section></div>`;
}
actions.weekStart = el => setSettings({ weekStart: +el.dataset.v });
actions.checkUpdate = async () => { const r = await navigator.serviceWorker?.getRegistration(); await r?.update(); toast(r?.waiting ? 'Update ready. Reloading…' : "You're on the latest version"); if (r?.waiting) { r.waiting.postMessage('skip'); } };
actions.eraseDevice = async () => {
  if (!(await confirmDialog({ title: 'Erase this device?', message: 'All Tally data on this device will be removed. This cannot be undone here.', confirm: 'Erase' }))) return;
  S.db = emptyDB(); S.device = { deviceId: S.device.deviceId, sync: null, pinHash: null, lastSync: 0 };
  await kvSet('db', S.db); await persistDevice(); location.hash = '#/daily'; location.reload();
};

// ================= Onboarding =================
export function viewWelcome() {
  return `<div class="welcome"><img src="icons/icon.svg" alt="" width="56" height="56" style="border-radius:16px">
    <h1>Welcome to Tally</h1><p class="muted" style="margin-top:0">Your spending, budgets, goals and net worth, synced across your phone and laptop through your own Google Drive.</p>
    <h2>How would you like to start?</h2>
    <button class="choice" data-act="obImport"><span class="e">📱</span><span class="grow"><div class="t">Import from Money Manager</div><div class="small muted">Bring in your accounts, categories and history from a .sqlite backup.</div></span>${icon('chevR')}</button>
    <button class="choice" data-act="obLink"><span class="e">☁️</span><span class="grow"><div class="t">I use Tally on another device</div><div class="small muted">Connect to your Google Drive copy.</div></span>${icon('chevR')}</button>
    <button class="choice" data-act="obFresh"><span class="e">✨</span><span class="grow"><div class="t">Start fresh</div><div class="small muted">Begin with a Cash account and a starter set of categories.</div></span>${icon('chevR')}</button>
    <p class="small muted">Everything stays on this device until you turn on Google Drive sync.</p></div>`;
}
const finishOnboarding = msg => { setSettings({ onboarded: true }); location.hash = '#/daily'; rerender(); if (msg) toast(msg, { timeout: 7000, action: 'Set up sync', onAction: () => { location.hash = '#/settings/sync'; } }); };
actions.obFresh = () => { seedDefaults(); finishOnboarding("You're set. Tap + to add your first entry."); };
actions.obImport = () => importMoneyManagerFlow(res => { if (!all('categories').length) seedDefaults(); finishOnboarding(`Imported ${res.added} transactions. Next: turn on Google Drive sync so your phone and laptop match.`); });
actions.obLink = () => {
  const s = openSheet({ title: 'Connect to your Google Drive copy', body: `<p class="small muted" style="margin-top:0">On your other device, open Settings › Google Drive sync › Link another device and open that link here. Or paste the URL and key:</p>
    <label class="field"><span class="lab">Web app URL</span><input class="input" id="ob-url" placeholder="https://script.google.com/macros/s/…/exec"></label><label class="field"><span class="lab">Secret key</span><input class="input" id="ob-key"></label><div class="hint" id="ob-msg"></div>`, foot: '<button class="btn primary block" data-go>Connect</button>' });
  s.querySelector('[data-go]').onclick = async () => {
    const ok = await connect({ url: $('#ob-url', s).value.trim(), key: $('#ob-key', s).value.trim() }, $('#ob-msg', s));
    if (ok) { closeSheet(); if (!all('categories').length) seedDefaults(); finishOnboarding(); applyTheme(); }
  };
};
