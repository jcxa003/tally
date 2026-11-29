/**
 * Tally sync — runs in YOUR Google account and stores Tally's data in a
 * "Tally" folder in your Google Drive. Nothing is sent anywhere else.
 *
 * It does three jobs:
 *   1. Keeps one shared copy of your data (data.json) for all your devices.
 *   2. Collects bank notifications forwarded from your phone (inbox.json).
 *   3. Keeps a daily backup of data.json for the last 14 days.
 *
 * The secret key below is filled in by Tally when you tap "Copy script".
 * Anyone without this key is refused.
 */
const SECRET = '__TALLY_SECRET__';
const FOLDER_NAME = 'Tally';
const KEEP_BACKUPS = 14;
const MAX_INBOX = 500;

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.key !== SECRET) return out_({ ok: false, error: 'Wrong or missing key' });
  if (p.action === 'capture') return out_(capture_(p));
  return out_({ ok: true, app: 'Tally sync', rev: rev_() });
}

function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, error: 'Bad request' }); }
  if (!b || b.key !== SECRET) return out_({ ok: false, error: 'Wrong or missing key' });
  switch (b.action) {
    case 'ping': return out_({ ok: true, app: 'Tally sync', rev: rev_(), folderUrl: folder_().getUrl() });
    case 'get': return out_({ ok: true, rev: rev_(), data: read_('data.json') });
    case 'put': return out_(put_(b));
    case 'inbox': return out_({ ok: true, items: JSON.parse(read_('inbox.json') || '[]') });
    case 'ack': return out_(ack_(b.ids || []));
    case 'capture': return out_(capture_(b));
    default: return out_({ ok: false, error: 'Unknown action' });
  }
}

function put_(b) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const current = rev_();
    if (String(b.baseRev) !== String(current)) return { ok: false, conflict: true, rev: current };
    backup_();
    write_('data.json', b.data);
    const next = current + 1;
    PropertiesService.getScriptProperties().setProperty('rev', String(next));
    return { ok: true, rev: next };
  } finally { lock.releaseLock(); }
}

function capture_(p) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const items = JSON.parse(read_('inbox.json') || '[]');
    items.push({ id: Utilities.getUuid(), at: Date.now(), app: String(p.app || ''), title: String(p.title || ''), text: String(p.text || '') });
    write_('inbox.json', JSON.stringify(items.slice(-MAX_INBOX)));
    return { ok: true };
  } finally { lock.releaseLock(); }
}

function ack_(ids) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const drop = {};
    ids.forEach(function (id) { drop[id] = true; });
    const items = JSON.parse(read_('inbox.json') || '[]').filter(function (i) { return !drop[i.id]; });
    write_('inbox.json', JSON.stringify(items));
    return { ok: true, left: items.length };
  } finally { lock.releaseLock(); }
}

function backup_() {
  const f = file_('data.json');
  if (!f) return;
  const name = 'backup-' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd') + '.json';
  const dir = folder_();
  if (!dir.getFilesByName(name).hasNext()) f.makeCopy(name, dir);
  const backups = [];
  const it = dir.getFiles();
  while (it.hasNext()) { const x = it.next(); if (/^backup-\d{4}-\d{2}-\d{2}\.json$/.test(x.getName())) backups.push(x); }
  backups.sort(function (a, b) { return a.getName() < b.getName() ? 1 : -1; });
  backups.slice(KEEP_BACKUPS).forEach(function (x) { x.setTrashed(true); });
}

function rev_() { return Number(PropertiesService.getScriptProperties().getProperty('rev') || 0); }

function folder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('folderId');
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (err) {} }
  const it = DriveApp.getFoldersByName(FOLDER_NAME);
  const f = it.hasNext() ? it.next() : DriveApp.createFolder(FOLDER_NAME);
  props.setProperty('folderId', f.getId());
  return f;
}
function file_(name) { const it = folder_().getFilesByName(name); return it.hasNext() ? it.next() : null; }
function read_(name) { const f = file_(name); return f ? f.getBlob().getDataAsString('UTF-8') : null; }
function write_(name, text) { const f = file_(name); if (f) f.setContent(text); else folder_().createFile(name, text, 'application/json'); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/** Run this once from the editor (select "authorize" ▸ Run) if Google asks you to grant access. */
function authorize() { folder_(); Logger.log('Tally folder ready: ' + folder_().getUrl()); }
