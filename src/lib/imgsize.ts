/** Build-time only (Node): width / height of a local image in public/, read from its header. */
// (no @types/node in this project: the two fs calls are declared in node-fs.d.ts)
import { readFileSync, existsSync } from 'node:fs';

const cache = new Map<string, number>();

function dims(u8: Uint8Array): [number, number] | null {
  if (u8.length < 30) return null;
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const ascii = (a: number, z: number) => String.fromCharCode(...u8.subarray(a, z));
  const b = {
    length: u8.length,
    readUInt32BE: (i: number) => v.getUint32(i),
    readUInt16BE: (i: number) => v.getUint16(i),
    readUInt16LE: (i: number) => v.getUint16(i, true),
    readUInt32LE: (i: number) => v.getUint32(i, true),
    readUIntLE: (i: number, n: number) => { let r = 0; for (let k = n - 1; k >= 0; k--) r = r * 256 + u8[i + k]; return r; },
    toString: (_: string, a: number, z: number) => ascii(a, z),
  } as const;
  const at = (i: number) => u8[i];
  // PNG
  if (b.readUInt32BE(0) === 0x89504e47) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  // GIF
  if (b.toString('ascii', 0, 3) === 'GIF') return [b.readUInt16LE(6), b.readUInt16LE(8)];
  // WebP
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const kind = b.toString('ascii', 12, 16);
    if (kind === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
    if (kind === 'VP8L') { const n = b.readUInt32LE(21); return [1 + (n & 0x3fff), 1 + ((n >> 14) & 0x3fff)]; }
    if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    return null;
  }
  // JPEG: walk the markers to the first start-of-frame
  if (at(0) === 0xff && at(1) === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (at(i) !== 0xff) { i++; continue; }
      const m = at(i + 1);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  return null;
}

/** width / height, or 0 when unknown (remote images, SVG, missing files) */
export function ratioOf(url: string): number {
  if (!url || !url.startsWith('/') || url.startsWith('//')) return 0;
  if (cache.has(url)) return cache.get(url)!;
  let r = 0;
  try {
    const f = 'public' + decodeURIComponent(url.split(/[?#]/)[0]); // the build runs in the site root
    if (existsSync(f)) { const d = dims(readFileSync(f)); if (d && d[0] && d[1]) r = d[0] / d[1]; }
  } catch { r = 0; }
  cache.set(url, r);
  return r;
}
