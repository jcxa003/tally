// Minimal SQLite writer: builds a complete, valid database file (UTF-8, 4 KB pages, no free pages)
// from a list of tables and indexes. Used to write Money Manager backups.
//
// Values: null, string (TEXT), Uint8Array (BLOB), number (INTEGER if whole, else REAL),
// { real: n } (force REAL). A table row is { rowid, values } or { rowid, data } (an already-encoded
// record, copied byte for byte).

const te = new TextEncoder(), td = new TextDecoder();
const PAGE = 4096, U = PAGE; // no reserved bytes

// ---------- varints ----------
function varintBytes(n) {
  let v = BigInt(n);
  if (v < 0n) v = BigInt.asUintN(64, v);
  if (v > 0x00ffffffffffffffn) {
    const out = new Uint8Array(9); out[8] = Number(v & 0xffn); v >>= 8n;
    for (let i = 7; i >= 0; i--) { out[i] = Number(v & 0x7fn) | 0x80; v >>= 7n; }
    return out;
  }
  const tmp = [];
  do { tmp.unshift(Number(v & 0x7fn)); v >>= 7n; } while (v > 0n);
  for (let i = 0; i < tmp.length - 1; i++) tmp[i] |= 0x80;
  return Uint8Array.from(tmp);
}
const varintLen = n => varintBytes(n).length;
function readVarint(b, p) {
  let v = 0n;
  for (let i = 0; i < 9; i++) {
    const x = b[p + i];
    if (i === 8) return [(v << 8n) | BigInt(x), p + 9];
    v = (v << 7n) | BigInt(x & 0x7f);
    if (!(x & 0x80)) return [v, p + i + 1];
  }
}

// ---------- records ----------
function serial(v) {
  if (v === null || v === undefined) return { t: 0, b: new Uint8Array(0) };
  if (typeof v === 'string') { const b = te.encode(v); return { t: b.length * 2 + 13, b }; }
  if (v instanceof Uint8Array) return { t: v.length * 2 + 12, b: v };
  const isReal = typeof v === 'object' && 'real' in v;
  const n = isReal ? v.real : v;
  if (isReal || !Number.isInteger(n) || !Number.isSafeInteger(n)) {
    const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, n); return { t: 7, b };
  }
  if (n === 0) return { t: 8, b: new Uint8Array(0) };
  if (n === 1) return { t: 9, b: new Uint8Array(0) };
  const sizes = [[1, 1, 0x7f], [2, 2, 0x7fff], [3, 3, 0x7fffff], [4, 4, 0x7fffffff], [5, 6, 0x7fffffffffff]];
  for (const [t, len, max] of sizes) if (n <= max && n >= -max - 1) {
    const b = new Uint8Array(len); let x = BigInt(n); if (x < 0n) x = BigInt.asUintN(len * 8, x);
    for (let i = len - 1; i >= 0; i--) { b[i] = Number(x & 0xffn); x >>= 8n; }
    return { t, b };
  }
  const b = new Uint8Array(8); new DataView(b.buffer).setBigInt64(0, BigInt(n)); return { t: 6, b };
}
export function encodeRecord(values) {
  const s = values.map(serial);
  const types = s.map(x => varintBytes(x.t));
  let hl = 1 + types.reduce((a, b) => a + b.length, 0);
  if (varintLen(hl) > 1) hl += varintLen(hl) - 1;
  const body = s.reduce((a, x) => a + x.b.length, 0);
  const out = new Uint8Array(hl + body);
  let p = 0; const h = varintBytes(hl); out.set(h, p); p += h.length;
  for (const t of types) { out.set(t, p); p += t.length; }
  for (const x of s) { out.set(x.b, p); p += x.b.length; }
  return out;
}
export function decodeRecord(data) {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let [hl, p] = readVarint(data, 0); hl = Number(hl);
  const types = [];
  while (p < hl) { let t; [t, p] = readVarint(data, p); types.push(Number(t)); }
  let q = hl; const vals = [];
  for (const t of types) {
    let v = null;
    if (t === 0) v = null;
    else if (t >= 1 && t <= 6) {
      const len = [0, 1, 2, 3, 4, 6, 8][t]; let x = 0n;
      for (let i = 0; i < len; i++) x = (x << 8n) | BigInt(data[q + i]);
      x = BigInt.asIntN(len * 8, x); v = Number(x); q += len;
    } else if (t === 7) { v = { real: dv.getFloat64(q) }; q += 8; }
    else if (t === 8) v = 0; else if (t === 9) v = 1;
    else if (t >= 12 && t % 2 === 0) { const n = (t - 12) / 2; v = data.slice(q, q + n); q += n; }
    else if (t >= 13) { const n = (t - 13) / 2; v = td.decode(data.subarray(q, q + n)); q += n; }
    vals.push(v);
  }
  return vals;
}

// SQLite's BINARY ordering: NULL < numbers < text < blob.
const cls = v => (v === null || v === undefined ? 0 : typeof v === 'number' || (typeof v === 'object' && 'real' in v) ? 1 : typeof v === 'string' ? 2 : 3);
const num = v => (typeof v === 'number' ? v : v.real);
function cmpBytes(a, b) { const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] - b[i]; return a.length - b.length; }
export function compareValues(a, b) {
  const ca = cls(a), cb = cls(b);
  if (ca !== cb) return ca - cb;
  if (ca === 0) return 0;
  if (ca === 1) return num(a) - num(b);
  if (ca === 2) return cmpBytes(te.encode(a), te.encode(b));
  return cmpBytes(a, b);
}
const compareKeys = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const c = compareValues(a[i] ?? null, b[i] ?? null); if (c) return c; } return 0; };

// Column affinity rules from the SQLite docs.
export function affinity(declType = '') {
  const t = declType.toUpperCase();
  if (t.includes('INT')) return 'INTEGER';
  if (/CHAR|CLOB|TEXT/.test(t)) return 'TEXT';
  if (!t || t.includes('BLOB')) return 'BLOB';
  if (/REAL|FLOA|DOUB/.test(t)) return 'REAL';
  return 'NUMERIC';
}
const sqlNumText = n => { const x = Number(n.toPrecision(15)); return Number.isInteger(x) ? x.toFixed(1) : String(x); };
export function applyAffinity(v, aff) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'boolean') v = v ? 1 : 0;
  const isNum = typeof v === 'number' || (typeof v === 'object' && 'real' in v);
  if (aff === 'TEXT') return isNum ? (typeof v === 'number' && Number.isInteger(v) ? String(v) : sqlNumText(num(v))) : v;
  if (aff === 'INTEGER' || aff === 'NUMERIC' || aff === 'REAL') {
    let n = isNum ? num(v) : typeof v === 'string' && v.trim() !== '' && isFinite(Number(v)) ? Number(v) : null;
    if (n === null) return v;
    if (aff === 'REAL') return Number.isInteger(n) ? n : { real: n };
    return Number.isInteger(n) ? n : { real: n };
  }
  return v;
}

// ---------- the file ----------
export function writeSQLite({ objects, userVersion = 0, appId = 0, schemaCookie = 1 }) {
  const pages = [null, null]; // index = page number; page 1 reserved
  const alloc = () => { pages.push(new Uint8Array(PAGE)); return pages.length - 1; };
  const page = n => (pages[n] ||= new Uint8Array(PAGE));

  // Split a payload into local part + overflow chain. Returns the bytes that go in the cell after the size varint(s).
  function payloadCell(payload, maxLocal) {
    const P = payload.length;
    if (P <= maxLocal) return payload;
    const M = Math.floor(((U - 12) * 32) / 255) - 23;
    const K = M + ((P - M) % (U - 4));
    const local = K <= maxLocal ? K : M;
    const out = new Uint8Array(local + 4);
    out.set(payload.subarray(0, local));
    let off = local, prevPage = null, first = 0;
    while (off < P) {
      const pg = alloc(), buf = pages[pg];
      const take = Math.min(U - 4, P - off);
      buf.set(payload.subarray(off, off + take), 4);
      if (prevPage) new DataView(pages[prevPage].buffer).setUint32(0, pg); else first = pg;
      prevPage = pg; off += take;
    }
    new DataView(out.buffer).setUint32(local, first);
    return out;
  }
  const cat = (...parts) => { const n = parts.reduce((a, p) => a + p.length, 0), o = new Uint8Array(n); let i = 0; for (const p of parts) { o.set(p, i); i += p.length; } return o; };
  const u32 = n => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n); return b; };

  function writePage(pg, type, cells, right = null) {
    const buf = page(pg), dv = new DataView(buf.buffer);
    const h = pg === 1 ? 100 : 0, hs = right === null ? 8 : 12;
    let end = PAGE;
    buf[h] = type; dv.setUint16(h + 1, 0); dv.setUint16(h + 3, cells.length); buf[h + 7] = 0;
    if (right !== null) dv.setUint32(h + 8, right);
    cells.forEach((c, i) => { end -= c.length; buf.set(c, end); dv.setUint16(h + hs + i * 2, end); });
    if (h + hs + cells.length * 2 > end) throw new Error('page overflow while writing');
    dv.setUint16(h + 5, end === 65536 ? 0 : end);
  }

  // Table b-tree (B+ tree keyed by rowid).
  function buildTable(rows, rootPage = null) {
    const cap = U - (rootPage === 1 ? 100 : 0);
    const maxLocal = U - 35;
    const cells = rows.map(r => {
      const payload = r.data || encodeRecord(r.values);
      return { key: r.rowid, bytes: cat(varintBytes(payload.length), varintBytes(r.rowid), payloadCell(payload, maxLocal)) };
    });
    // leaves
    let level = [], cur = [], used = 0;
    const flushLeaf = () => { level.push({ cells: cur, maxKey: cur.length ? cur[cur.length - 1].key : 0n }); cur = []; used = 0; };
    for (const c of cells) { const s = c.bytes.length + 2; if (cur.length && used + s > cap - 8) flushLeaf(); cur.push(c); used += s; }
    flushLeaf();
    if (level.length === 1) { const pg = rootPage || alloc(); writePage(pg, 0x0d, level[0].cells.map(c => c.bytes)); return pg; }
    let nodes = level.map(l => { const pg = alloc(); writePage(pg, 0x0d, l.cells.map(c => c.bytes)); return { pg, maxKey: l.maxKey }; });
    while (true) {
      const per = Math.max(2, Math.floor((cap - 12) / (4 + 9 + 2)) + 1);
      const k = Math.ceil(nodes.length / per), size = Math.ceil(nodes.length / k);
      const groups = []; for (let i = 0; i < nodes.length; i += size) groups.push(nodes.slice(i, i + size));
      if (groups.length > 1 && groups[groups.length - 1].length < 2) { const last = groups.pop(); groups[groups.length - 1].push(...last); }
      const isRoot = groups.length === 1;
      const next = groups.map(g => {
        const pg = isRoot && rootPage ? rootPage : alloc();
        const cellsI = g.slice(0, -1).map(ch => cat(u32(ch.pg), varintBytes(ch.maxKey)));
        writePage(pg, 0x05, cellsI, g[g.length - 1].pg);
        return { pg, maxKey: g[g.length - 1].maxKey };
      });
      if (isRoot) return next[0].pg;
      nodes = next;
    }
  }

  // Index b-tree (B tree: interior cells hold real keys).
  function buildIndex(keys) {
    const maxLocal = Math.floor(((U - 12) * 64) / 255) - 23;
    const mk = k => { const payload = encodeRecord(k); return cat(varintBytes(payload.length), payloadCell(payload, maxLocal)); };
    const units = keys.map(mk);
    function pack(list, cap) {
      const groups = [], seps = []; let cur = [], used = 0;
      for (let i = 0; i < list.length; i++) {
        const s = list[i].length + 4 + 2;
        if (cur.length && used + s > cap) { groups.push(cur); seps.push(list[i]); cur = []; used = 0; continue; }
        cur.push(list[i]); used += s;
      }
      if (cur.length) groups.push(cur);
      else if (groups.length) { const sep = seps.pop(); const prev = groups[groups.length - 1]; seps.push(prev.pop()); groups.push([sep]); }
      return { groups, seps };
    }
    if (!units.length) { const pg = alloc(); writePage(pg, 0x0a, []); return pg; }
    let { groups, seps } = pack(units, U - 8);
    if (groups.length === 1) { const pg = alloc(); writePage(pg, 0x0a, groups[0]); return pg; }
    let children = groups.map(g => { const pg = alloc(); writePage(pg, 0x0a, g); return pg; });
    let dividers = seps;
    while (true) {
      const p = pack(dividers, U - 12);
      let c = 0;
      const nodes = p.groups.map(g => {
        const pg = alloc();
        const cells = g.map(d => cat(u32(children[c++]), d));
        writePage(pg, 0x02, cells, children[c++]);
        return pg;
      });
      if (nodes.length === 1) return nodes[0];
      children = nodes; dividers = p.seps;
    }
  }

  // Build every object, then sqlite_master on page 1.
  const masterRows = [];
  for (const o of objects) {
    let root = 0;
    if (o.type === 'table') root = buildTable(o.rows);
    else if (o.type === 'index') root = buildIndex((o.keys || []).slice().sort(compareKeys));
    masterRows.push({ rowid: o.rowid, values: [o.type, o.name, o.tbl_name, root, o.sql ?? null] });
  }
  buildTable(masterRows.sort((a, b) => a.rowid - b.rowid), 1);

  // Header
  const n = pages.length - 1, h = new DataView(page(1).buffer), b1 = page(1);
  b1.set(te.encode('SQLite format 3\0'), 0);
  h.setUint16(16, PAGE); b1[18] = 1; b1[19] = 1; b1[20] = 0; b1[21] = 64; b1[22] = 32; b1[23] = 32;
  h.setUint32(24, 1); h.setUint32(28, n); h.setUint32(32, 0); h.setUint32(36, 0);
  h.setUint32(40, schemaCookie); h.setUint32(44, 4); h.setUint32(48, 0); h.setUint32(52, 0);
  h.setUint32(56, 1); h.setUint32(60, userVersion); h.setUint32(64, 0); h.setUint32(68, appId);
  h.setUint32(92, 1); h.setUint32(96, 3045000);
  const out = new Uint8Array(n * PAGE);
  for (let i = 1; i <= n; i++) out.set(page(i), (i - 1) * PAGE);
  return out;
}

// Columns named in "CREATE [UNIQUE] INDEX name ON table (a, b)".
export function indexColumns(sql) {
  const m = /\(([^)]*)\)\s*$/.exec(sql.trim()); if (!m) return [];
  return m[1].split(',').map(s => s.trim().replace(/\s+(asc|desc)$/i, '').replace(/^["`\[]|["`\]]$/g, ''));
}
