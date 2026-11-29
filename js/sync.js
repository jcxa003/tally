// Google Drive sync via the user's own Apps Script web app, with optional end-to-end encryption.
import { S, mergeDB, kvSet, persist, persistDevice, changed, COLLS, parseNotification, matchRule, get, all, put, uid } from './core.js';

export const syncState = { status: 'off', message: '', busy: false, lastError: '' };
const subs = new Set();
export const onSync = fn => subs.add(fn);
const emit = () => subs.forEach(f => f(syncState));
const setStatus = (status, message = '') => { syncState.status = status; syncState.message = message; emit(); };

export const isConfigured = () => !!(S.device.sync && S.device.sync.url && S.device.sync.key);

export async function call(action, payload = {}, cfg = S.device.sync) {
  const res = await fetch(cfg.url, { method: 'POST', body: JSON.stringify({ key: cfg.key, action, ...payload }) });
  if (!res.ok) throw new Error(`Google returned ${res.status}`);
  const text = await res.text();
  let j;
  try { j = JSON.parse(text); }
  catch { throw new Error(/<html/i.test(text) ? 'The script URL opened a Google page instead of the script. Check that "Who has access" is set to "Anyone" and that you copied the Web app URL.' : 'Unexpected reply from the script.'); }
  if (!j.ok && !j.conflict) throw new Error(j.error === 'Wrong or missing key' ? 'The secret key does not match the one in your script.' : (j.error || 'Script error'));
  return j;
}

export async function testConnection(cfg) {
  const j = await call('ping', {}, cfg);
  if (j.app !== 'Tally sync') throw new Error('That URL is not a Tally sync script.');
  return j;
}

// ---------- Encryption (AES-GCM, key from passphrase via PBKDF2) ----------
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
function b64big(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
async function deriveKey(pass, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 250000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function encode(db) {
  const json = JSON.stringify(db);
  const pass = S.device.sync?.passphrase;
  if (!pass) return json;
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pass, salt);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(json));
  return JSON.stringify({ tallyEncrypted: 1, salt: b64(salt), iv: b64(iv), ct: b64big(new Uint8Array(ct)) });
}
export async function decode(text) {
  if (!text) return null;
  const o = JSON.parse(text);
  if (!o.tallyEncrypted) return o;
  const pass = S.device.sync?.passphrase;
  if (!pass) { const e = new Error('Your synced data is locked with a passphrase. Enter it in Settings → Google Drive sync.'); e.code = 'NEED_PASS'; throw e; }
  try {
    const key = await deriveKey(pass, unb64(o.salt));
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, key, unb64(o.ct));
    return JSON.parse(new TextDecoder().decode(pt));
  } catch { const e = new Error('The passphrase on this device does not unlock your synced data.'); e.code = 'BAD_PASS'; throw e; }
}

// ---------- Inbox ingest ----------
export function ingestInbox(items) {
  let n = 0;
  for (const it of items) {
    const id = 'n_' + it.id;
    if (S.db.inbox[id]) continue;
    const parsed = parseNotification(it);
    const map = get('appMap', appKey(it.app));
    if (map?.ignore) continue;
    const rule = matchRule(parsed.merchant || it.text);
    const status = parsed.amount ? 'new' : 'skipped';
    put('inbox', { id, at: it.at || Date.now(), source: 'notification', app: it.app, title: it.title, text: it.text, parsed: { ...parsed, merchant: rule?.rename || parsed.merchant }, accountId: rule?.accountId || map?.accountId || null, categoryId: rule?.categoryId || null, date: null, status }, { silent: true });
    if (!map) put('appMap', { id: appKey(it.app), app: it.app, accountId: null, ignore: false }, { silent: true });
    n++;
  }
  if (n) changed({ coll: 'inbox' });
  return n;
}
export const appKey = name => 'app_' + String(name || 'unknown').toLowerCase().replace(/[^a-z0-9]+/g, '_');

// ---------- Main sync ----------
let pending = null, again = false;
export function syncNow(reason = '') {
  if (!isConfigured()) { setStatus('off'); return Promise.resolve(); }
  if (pending) { again = true; return pending; }
  pending = (async () => {
    syncState.busy = true; setStatus('syncing');
    try {
      await persist();
      // 1. Pull captured notifications first so they're included in this upload.
      let ackIds = [];
      try {
        const ib = await call('inbox');
        if (ib.items?.length) { ingestInbox(ib.items); ackIds = ib.items.map(i => i.id); }
      } catch (e) { if (!navigator.onLine) throw e; }
      // 2. Merge with Drive copy and upload if needed (retry on conflict).
      let pulledTotal = 0;
      for (let attempt = 0; attempt < 4; attempt++) {
        const g = await call('get');
        const remote = await decode(g.data);
        const { db, push, pulled } = mergeDB(S.db, remote);
        pulledTotal += pulled;
        S.db = db;
        for (const c of COLLS) S.db[c] ||= {};
        await kvSet('db', S.db);
        if (!push && g.data) break;
        const r = await call('put', { baseRev: g.rev, data: await encode(S.db) });
        if (r.ok) break;
        if (attempt === 3) throw new Error('Another device kept saving at the same time. Try again in a moment.');
      }
      if (ackIds.length) await call('ack', { ids: ackIds }).catch(() => {});
      S.device.lastSync = Date.now();
      await persistDevice();
      syncState.lastError = '';
      setStatus('ok');
      if (pulledTotal || ackIds.length) changed({ coll: '*', fromSync: true });
    } catch (e) {
      syncState.lastError = e.message;
      setStatus(navigator.onLine ? 'error' : 'offline', e.message);
    } finally {
      syncState.busy = false;
      pending = null;
      if (again) { again = false; setTimeout(() => syncNow('again'), 500); }
    }
  })();
  return pending;
}

export function newSecret() {
  const a = crypto.getRandomValues(new Uint8Array(18));
  return [...a].map(x => 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[x % 57]).join('');
}

// One-tap link to set up another device: #connect=<base64 json>
export function connectLink() {
  const payload = btoa(JSON.stringify({ u: S.device.sync.url, k: S.device.sync.key }));
  return location.origin + location.pathname + '#connect=' + encodeURIComponent(payload);
}
export function parseConnect(hash) {
  const m = hash.match(/connect=([^&]+)/);
  if (!m) return null;
  try { const o = JSON.parse(atob(decodeURIComponent(m[1]))); return o.u && o.k ? { url: o.u, key: o.k } : null; } catch { return null; }
}
