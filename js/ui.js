// UI helpers: escaping, icons, sheets, toasts, confirm dialogs, themes.
import { S } from './core.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const actions = {};

const P = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  chevL: '<path d="m15 18-6-6 6-6"/>', chevR: '<path d="m9 18 6-6-6-6"/>', chevD: '<path d="m6 9 6 6 6-6"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  cloud: '<path d="M17.5 19H8a6 6 0 1 1 5.7-7.9A4.5 4.5 0 1 1 17.5 19z"/>',
  bell: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  trash: '<path d="M3 6h18M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 15v3M12 9v9M17 12v6"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  wallet: '<path d="M20 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-4a2 2 0 0 0 0 4h4v3a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V5"/>',
  sync: '<path d="M21 12a9 9 0 0 1-15.5 6.2L3 16M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5M3 21v-5h5"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  up: '<path d="m18 15-6-6-6 6"/>', down: '<path d="m6 9 6 6 6-6"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  arrows: '<path d="M7 16 3 12l4-4M3 12h18M17 8l4 4-4 4"/>',
  repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
};
export const icon = (n, extra = '') => `<svg class="i ${extra}" viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`;

// ---------- Toasts ----------
export function toast(msg, { action, onAction, timeout = 4500 } = {}) {
  const root = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.innerHTML = `<span class="grow">${esc(msg)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}`;
  root.appendChild(el);
  while (root.children.length > 2) root.firstElementChild.remove();
  const kill = () => el.remove();
  if (action) el.querySelector('button').onclick = () => { kill(); onAction?.(); };
  setTimeout(kill, timeout);
}

// ---------- Sheets (bottom sheet on phones, dialog on desktop). Android back closes them. ----------
const stack = [];
export function openSheet({ title, body, foot = '', wide = false, onMount, onClose }) {
  const scrim = document.createElement('div');
  scrim.className = 'scrim';
  scrim.innerHTML = `<div class="sheet ${wide === 'x' ? 'wide xwide' : wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="grab"></div>
    <div class="sheet-head"><h2>${esc(title)}</h2><button class="iconbtn" data-close aria-label="Close">${icon('close')}</button></div>
    <div class="sheet-body">${body}</div>${foot ? `<div class="sheet-foot">${foot}</div>` : ''}</div>`;
  document.body.appendChild(scrim);
  const entry = { scrim, onClose };
  stack.push(entry);
  // One history entry guards all open sheets, so Android's back button closes the top sheet.
  if (stack.length === 1 && !guarded) { history.pushState({ sheetGuard: 1 }, ''); guarded = true; }
  scrim.addEventListener('mousedown', e => { if (e.target === scrim) closeSheet(); });
  scrim.querySelector('[data-close]').onclick = () => closeSheet();
  const el = scrim.querySelector('.sheet');
  el.setBody = html => { el.querySelector('.sheet-body').innerHTML = html; };
  onMount?.(el);
  const first = el.querySelector('[autofocus]') || el.querySelector('.sheet-body input, .sheet-body select, .sheet-body button');
  if (first && matchMedia('(min-width: 700px)').matches) setTimeout(() => first.focus(), 30);
  return el;
}
let guarded = false, ignorePops = 0;
function removeTop() {
  const e = stack.pop();
  if (!e) return;
  e.scrim.remove();
  e.onClose?.();
}
// Closes the top sheet immediately (no waiting on history), then tidies the guard entry.
export function closeSheet() {
  if (!stack.length) return;
  removeTop();
  // Wait a moment before stepping back in history: if another sheet opens right away (a confirm
  // dialog after closing an editor), it reuses this history entry instead of racing a pending back(),
  // which used to send the page itself back one step (e.g. Categories → Settings).
  if (!stack.length && guarded) {
    clearTimeout(backTimer);
    backTimer = setTimeout(() => { if (!stack.length && guarded) { guarded = false; ignorePops++; history.back(); } }, 60);
  }
}
let backTimer;
// Used on navigation: the URL already moved on, so the guard entry is simply left behind.
export function closeAllSheets() { while (stack.length) removeTop(); guarded = false; }
export const sheetOpen = () => stack.length > 0;
window.addEventListener('popstate', e => {
  if (ignorePops > 0) { ignorePops--; if (stack.length && !guarded) { history.pushState({ sheetGuard: 1 }, ''); guarded = true; } e.stopImmediatePropagation(); return; }
  if (guarded) {
    guarded = false;
    removeTop();
    if (stack.length) { history.pushState({ sheetGuard: 1 }, ''); guarded = true; }
    e.stopImmediatePropagation();
  }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && stack.length) { e.preventDefault(); closeSheet(); } });

export function confirmDialog({ title, message, confirm = 'Delete', danger = true, cancel = 'Cancel' }) {
  return new Promise(res => {
    let done = false;
    const el = openSheet({
      title, body: `<p style="margin:0">${esc(message)}</p>`,
      foot: `<button class="btn" data-no>${esc(cancel)}</button><button class="btn ${danger ? 'primary' : 'primary'}" data-yes style="${danger ? 'background:var(--expense)' : ''}">${esc(confirm)}</button>`,
      onClose: () => { if (!done) res(false); },
    });
    el.querySelector('[data-no]').onclick = () => { done = true; res(false); closeSheet(); };
    el.querySelector('[data-yes]').onclick = () => { done = true; res(true); closeSheet(); };
  });
}

// ---------- Themes ----------
export const THEMES = {
  harbour: { name: 'Harbour', dark: false, bg: '#e9eef2', surface: '#ffffff', 'surface-2': '#f3f6f8', ink: '#17212b', muted: '#5b6876', line: '#d5dde4', accent: '#2f5bea', income: '#12805c', expense: '#d2384f' },
  matcha: { name: 'Matcha', dark: false, bg: '#e6ede3', surface: '#fbfdf9', 'surface-2': '#f0f5ed', ink: '#1e2a1f', muted: '#5a6a5a', line: '#d1dccd', accent: '#3d7a39', income: '#2a7a4c', expense: '#c0443a' },
  sakura: { name: 'Sakura', dark: false, bg: '#f5eaee', surface: '#fffbfc', 'surface-2': '#faf1f4', ink: '#2b1d22', muted: '#7a5f68', line: '#ead5dc', accent: '#c2467a', income: '#1f7f64', expense: '#c8323e' },
  kopi: { name: 'Kopi', dark: false, bg: '#ece3d8', surface: '#fffaf4', 'surface-2': '#f6efe6', ink: '#2a1e16', muted: '#74614e', line: '#e0d1bf', accent: '#8a5a2b', income: '#3b7848', expense: '#b4412f' },
  midnight: { name: 'Midnight', dark: true, bg: '#0f141b', surface: '#18202a', 'surface-2': '#1f2934', ink: '#e7edf3', muted: '#93a1b0', line: '#2b3744', accent: '#7b93ff', income: '#43c08d', expense: '#ff6b7f' },
  // Neutral themes: greys instead of a coloured accent. Green and red still mark income and spending.
  // (The id "mono" is kept so anyone who chose the earlier Black & white theme moves to Paper.)
  mono: { name: 'Paper', dark: false, bg: '#f2f2f2', surface: '#ffffff', 'surface-2': '#ececec', ink: '#111111', muted: '#5c5c5c', line: '#dcdcdc', accent: '#1c1c1c', income: '#12805c', expense: '#d2384f' },
  charcoal: { name: 'Charcoal', dark: true, bg: '#121212', surface: '#1c1c1c', 'surface-2': '#262626', ink: '#f1f1f1', muted: '#9e9e9e', line: '#2e2e2e', accent: '#d6d6d6', income: '#4cc79a', expense: '#ff7a8a' },
  ube: { name: 'Ube', dark: true, bg: '#151019', surface: '#201a28', 'surface-2': '#2a2234', ink: '#efe9f6', muted: '#a99bbb', line: '#372d45', accent: '#b78cff', income: '#4cc79a', expense: '#ff7a8a' },
};
export const COLOR_KEYS = [['accent', 'Accent'], ['bg', 'Background'], ['surface', 'Cards'], ['surface-2', 'Fields & tracks'], ['ink', 'Text'], ['muted', 'Secondary text'], ['line', 'Lines'], ['income', 'Income'], ['expense', 'Spending']];

export function activeThemeId() {
  const t = S.db.settings.theme;
  const dark = t.mode === 'dark' || (t.mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  const id = dark ? t.dark : t.light;
  // A theme this version doesn't know (e.g. chosen on a newer version) falls back instead of breaking pages.
  return THEMES[id] ? id : dark ? 'midnight' : 'harbour';
}
export function themeColors(id) {
  const t = S.db.settings.theme;
  return { ...THEMES[id] || THEMES.harbour, ...(t.custom?.[id] || {}) };
}
function lum(hex) { const c = hex.replace('#', ''); const v = [0, 2, 4].map(i => parseInt(c.slice(i, i + 2), 16) / 255).map(x => x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; }
export function contrast(a, b) { try { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); } catch { return 21; } }
export function applyTheme() {
  const t = S.db.settings.theme;
  const id = activeThemeId();
  const c = themeColors(id);
  const r = document.documentElement.style;
  for (const [k] of COLOR_KEYS) r.setProperty('--' + k, c[k]);
  r.setProperty('--accent-ink', contrast(c.accent, '#ffffff') >= 3 ? '#ffffff' : '#111111');
  document.documentElement.style.colorScheme = c.dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', c.bg);
  // Separate laptop and phone backgrounds; either one is used if only one is set.
  // Laptop and phone images are independent: an empty slot means no image on that kind of screen.
  const phone = isPhoneScreen();
  const bg = phone ? t.bgPhone : t.bg;
  if (bg) { document.body.classList.add('has-bg'); r.setProperty('--bg-image', `url("${bg}")`); r.setProperty('--bg-dim', String(t.bgDim ?? 0.55)); }
  else { document.body.classList.remove('has-bg'); r.removeProperty('--bg-image'); }
  if (t.banner) r.setProperty('--banner-l', `url("${t.banner}")`); else r.removeProperty('--banner-l');
  if (t.bannerPhone) r.setProperty('--banner-p', `url("${t.bannerPhone}")`); else r.removeProperty('--banner-p');
  r.setProperty('--banner-shade-l', String(t.bannerShade ?? 0.35));
  r.setProperty('--banner-shade-p', String(t.bannerPhoneShade ?? t.bannerShade ?? 0.35));
}
// "Phone" means a narrow screen: the same breakpoint the layout uses.
export const PHONE_MQ = matchMedia('(max-width: 599px)');
export const isPhoneScreen = () => PHONE_MQ.matches;
// Does this screen have its own banner?
export const hasBannerHere = () => { const t = S.db?.settings?.theme || {}; return !!(isPhoneScreen() ? t.bannerPhone : t.banner); };
let _rt; addEventListener('resize', () => { clearTimeout(_rt); _rt = setTimeout(() => { if (S.db) applyTheme(); }, 200); });
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (S.db?.settings?.theme?.mode === 'system') applyTheme(); });

// Resize an uploaded image so it syncs quickly.
export function resizeImage(file, max = 1600, quality = 0.82) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      res(c.toDataURL('image/jpeg', quality));
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => rej(new Error('That image could not be opened.'));
    img.src = URL.createObjectURL(file);
  });
}

export function pickFile(accept) {
  return new Promise(res => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = accept;
    i.onchange = () => res(i.files[0] || null);
    i.click();
  });
}
export async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; }
  catch { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); let ok = false; try { ok = document.execCommand('copy'); } catch {} a.remove(); return ok; }
}
