// Minimal read-only SQLite reader: enough to read every row of every table in a
// Money Manager backup without any external library. Supports table b-trees,
// overflow pages, all record serial types and UTF-8 databases.

export function readSQLite(buffer) {
  const bytes = new Uint8Array(buffer);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = new TextDecoder().decode(bytes.subarray(0, 15));
  if (magic !== 'SQLite format 3') {
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) throw new Error('This file is a zip archive. Unzip it first, then pick the .sqlite file inside.');
    throw new Error('This file is not a SQLite database.');
  }
  let pageSize = dv.getUint16(16);
  if (pageSize === 1) pageSize = 65536;
  const reserved = bytes[20];
  const usable = pageSize - reserved;
  const enc = dv.getUint32(56);
  const decoder = new TextDecoder(enc === 2 ? 'utf-16le' : enc === 3 ? 'utf-16be' : 'utf-8');

  const pageStart = n => (n - 1) * pageSize;

  function varint(pos) {
    let v = 0n;
    for (let i = 0; i < 9; i++) {
      const b = bytes[pos + i];
      if (i === 8) { v = (v << 8n) | BigInt(b); return [v, pos + 9]; }
      v = (v << 7n) | BigInt(b & 0x7f);
      if (!(b & 0x80)) return [v, pos + i + 1];
    }
    return [v, pos + 9];
  }
  const vnum = pos => { const [v, p] = varint(pos); return [Number(v), p]; };

  function payloadOf(cellPos) {
    let [P, p] = vnum(cellPos);
    let rowid; [rowid, p] = varint(p);
    const X = usable - 35;
    if (P <= X) return { rowid, data: bytes.subarray(p, p + P) };
    const M = Math.floor(((usable - 12) * 32) / 255) - 23;
    const K = M + ((P - M) % (usable - 4));
    const local = K <= X ? K : M;
    const out = new Uint8Array(P);
    out.set(bytes.subarray(p, p + local), 0);
    let off = local;
    let next = dv.getUint32(p + local);
    while (next && off < P) {
      const s = pageStart(next);
      const take = Math.min(usable - 4, P - off);
      out.set(bytes.subarray(s + 4, s + 4 + take), off);
      off += take;
      next = dv.getUint32(s);
    }
    return { rowid, data: out };
  }

  function decodeRecord(data) {
    const ddv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let [hdrLen, p] = (() => { let v = 0, i = 0; for (; i < 9; i++) { const b = data[i]; v = v * 128 + (b & 0x7f); if (!(b & 0x80)) break; } return [v, i + 1]; })();
    const types = [];
    while (p < hdrLen) {
      let v = 0, i = 0;
      for (; i < 9; i++) { const b = data[p + i]; v = v * 128 + (b & 0x7f); if (!(b & 0x80)) break; }
      types.push(v); p += i + 1;
    }
    let q = hdrLen;
    const vals = [];
    for (const t of types) {
      let v = null;
      switch (t) {
        case 0: v = null; break;
        case 1: v = ddv.getInt8(q); q += 1; break;
        case 2: v = ddv.getInt16(q); q += 2; break;
        case 3: v = (ddv.getInt8(q) << 16) | (data[q + 1] << 8) | data[q + 2]; q += 3; break;
        case 4: v = ddv.getInt32(q); q += 4; break;
        case 5: v = ddv.getInt16(q) * 4294967296 + ddv.getUint32(q + 2); q += 6; break;
        case 6: v = Number(ddv.getBigInt64(q)); q += 8; break;
        case 7: v = ddv.getFloat64(q); q += 8; break;
        case 8: v = 0; break;
        case 9: v = 1; break;
        default:
          if (t >= 12 && t % 2 === 0) { const n = (t - 12) / 2; v = data.slice(q, q + n); q += n; }
          else if (t >= 13) { const n = (t - 13) / 2; v = decoder.decode(data.subarray(q, q + n)); q += n; }
      }
      vals.push(v);
    }
    return vals;
  }

  function walk(pageNo, cb, depth = 0) {
    if (depth > 40) return;
    const s = pageStart(pageNo);
    const hdr = pageNo === 1 ? s + 100 : s;
    const type = bytes[hdr];
    const nCells = dv.getUint16(hdr + 3);
    if (type === 0x0d) {
      for (let i = 0; i < nCells; i++) {
        const cp = s + dv.getUint16(hdr + 8 + i * 2);
        const { rowid, data } = payloadOf(cp);
        cb(rowid, decodeRecord(data));
      }
    } else if (type === 0x05) {
      for (let i = 0; i < nCells; i++) {
        const cp = s + dv.getUint16(hdr + 12 + i * 2);
        walk(dv.getUint32(cp), cb, depth + 1);
      }
      walk(dv.getUint32(hdr + 8), cb, depth + 1);
    }
  }

  function columnsFromSQL(sql) {
    const a = sql.indexOf('('), b = sql.lastIndexOf(')');
    const body = sql.slice(a + 1, b);
    const parts = []; let depth = 0, cur = '';
    for (const ch of body) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
    }
    parts.push(cur);
    const cols = [];
    for (let p of parts) {
      p = p.trim();
      if (/^(constraint|primary\s+key|unique|check|foreign\s+key)\b/i.test(p)) continue;
      const m = p.match(/^(?:"([^"]+)"|`([^`]+)`|\[([^\]]+)\]|'([^']+)'|(\S+))(.*)$/s);
      if (!m) continue;
      const name = m[1] || m[2] || m[3] || m[4] || m[5];
      const rest = m[6] || '';
      const declType = rest.split(/\b(?:primary|not|null|default|unique|check|references|collate|constraint|autoincrement|generated)\b/i)[0].trim();
      cols.push({ name, ipk: /^\s*integer\s+primary\s+key/i.test(rest), type: declType });
    }
    return cols;
  }

  const tables = {}, master = [];
  walk(1, (rowid, rec) => {
    const [type, name, tbl_name, rootpage, sql] = rec;
    master.push({ rowid: Number(rowid), type, name, tbl_name, rootpage, sql });
    if (type === 'table' && sql && rootpage) tables[name] = { root: rootpage, cols: columnsFromSQL(sql) };
  });
  // Raw records in rowid order, for copying tables byte for byte.
  function rawRows(name) {
    const t = tables[name]; if (!t) return [];
    const out = [];
    (function w(pageNo, depth) {
      if (depth > 40) return;
      const s = pageStart(pageNo), hdr = pageNo === 1 ? s + 100 : s, type = bytes[hdr], n = dv.getUint16(hdr + 3);
      if (type === 0x0d) for (let i = 0; i < n; i++) { const { rowid, data } = payloadOf(s + dv.getUint16(hdr + 8 + i * 2)); out.push({ rowid, data: data.slice() }); }
      else if (type === 0x05) { for (let i = 0; i < n; i++) w(dv.getUint32(s + dv.getUint16(hdr + 12 + i * 2)), depth + 1); w(dv.getUint32(hdr + 8), depth + 1); }
    })(t.root, 0);
    return out;
  }
  const header = { pageSize, userVersion: dv.getUint32(60), appId: dv.getUint32(68), schemaCookie: dv.getUint32(40), encoding: enc };

  function rows(name) {
    const t = tables[name];
    if (!t) return [];
    const out = [];
    walk(t.root, (rowid, rec) => {
      const o = {};
      t.cols.forEach((c, i) => {
        let v = i < rec.length ? rec[i] : null;
        if (c.ipk && v === null) v = Number(rowid);
        o[c.name] = v;
      });
      out.push(o);
    });
    return out;
  }
  return { tableNames: Object.keys(tables), rows, rawRows, master, header, columns: n => tables[n]?.cols || [] };
}
