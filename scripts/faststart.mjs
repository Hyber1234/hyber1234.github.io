/**
 * Moves each MP4's index ("moov") to the front of the file in the built site. Many exported clips
 * keep it at the end, and a browser then has to fetch a good part of the file before it can show
 * a single frame. The picture and sound data are copied byte for byte: nothing is re-encoded.
 * Works on dist/ only; the uploads in public/ stay as they were.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const boxes = (b, s, e) => {
  const out = [];
  while (s + 8 <= e) {
    let size = b.readUInt32BE(s), head = 8;
    if (size === 1) { size = Number(b.readBigUInt64BE(s + 8)); head = 16; } else if (size === 0) size = e - s;
    if (size < head || s + size > e) return null; // not something we understand: leave the file alone
    out.push({ type: b.toString('latin1', s + 4, s + 8), start: s, end: s + size, head });
    s += size;
  }
  return out;
};
const NEST = new Set(['trak', 'mdia', 'minf', 'stbl']);
/** add `by` to every chunk offset; false when one wouldn't fit */
const shift = (b, s, e, by) => {
  const list = boxes(b, s, e);
  if (!list) return false;
  for (const x of list) {
    if (NEST.has(x.type)) { if (!shift(b, x.start + x.head, x.end, by)) return false; }
    else if (x.type === 'stco') {
      const n = b.readUInt32BE(x.start + 12);
      for (let i = 0; i < n; i++) { const at = x.start + 16 + i * 4, v = b.readUInt32BE(at) + by; if (v > 0xffffffff) return false; b.writeUInt32BE(v, at); }
    } else if (x.type === 'co64') {
      const n = b.readUInt32BE(x.start + 12);
      for (let i = 0; i < n; i++) { const at = x.start + 16 + i * 8; b.writeBigUInt64BE(b.readBigUInt64BE(at) + BigInt(by), at); }
    } else if (x.type === 'cmov') return false;
  }
  return true;
};
export function faststart(file) {
  const b = fs.readFileSync(file), top = boxes(b, 0, b.length);
  if (!top) return false;
  const moov = top.find((x) => x.type === 'moov'), mdat = top.find((x) => x.type === 'mdat');
  if (!moov || !mdat || moov.start < mdat.start || top.some((x) => x.type === 'moof')) return false;
  const m = Buffer.from(b.subarray(moov.start, moov.end));
  if (!shift(m, moov.head, m.length, m.length)) return false;
  // everything between the first mdat and moov slides back by moov's size; what follows moov stays put
  if (top.some((x) => x.type === 'mdat' && x.start > moov.start)) return false;
  fs.writeFileSync(file, Buffer.concat([b.subarray(0, mdat.start), m, b.subarray(mdat.start, moov.start), b.subarray(moov.end)]));
  return true;
}
/** `dir`: a path or file: URL */
export function faststartDir(at) {
  const dir = at instanceof URL ? fileURLToPath(at) : at;
  let n = 0;
  for (const f of fs.readdirSync(dir, { recursive: true })) if (/\.(mp4|m4v|mov)$/i.test(String(f)) && faststart(path.join(dir, String(f)))) n++;
  return n;
}
