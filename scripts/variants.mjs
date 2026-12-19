/**
 * Responsive copies of the site's uploaded images (public/media/*.webp|jpg|png): 480, 800, 1200
 * and 1800 px wide WebPs in public/media/_w/, plus a manifest (src/lib/variants.json) that the
 * renderer uses for srcset / sized(). Covers uploaded through the CMS are often 2300+ px and ~1 MB;
 * decoding and tilting those at full size on the home page made hovering lag. Runs before every
 * dev / build; files already made are reused. Both outputs are generated (git-ignored).
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SRC = path.join(ROOT, 'public/media');
const OUT = path.join(SRC, '_w');
const MANIFEST = path.join(ROOT, 'src/lib/variants.json');
const WIDTHS = [480, 800, 1200, 1800];

fs.mkdirSync(OUT, { recursive: true });
const manifest = {};
let made = 0;
for (const f of fs.readdirSync(SRC)) {
  if (!/\.(webp|jpe?g|png)$/i.test(f)) continue;
  const file = path.join(SRC, f);
  let meta;
  try { meta = await sharp(file).metadata(); } catch { continue; }
  const w0 = meta.width || 0;
  const ws = WIDTHS.filter((w) => w < w0 * 0.9);
  if (!ws.length) continue;
  const base = f.replace(/\.[^.]+$/, '');
  const mt = fs.statSync(file).mtimeMs;
  for (const w of ws) {
    const out = path.join(OUT, `${base}-${w}.webp`);
    if (fs.existsSync(out) && fs.statSync(out).mtimeMs >= mt) continue;
    await sharp(file).resize({ width: w }).webp({ quality: 82 }).toFile(out);
    made++;
  }
  manifest[`/media/${f}`] = { w: w0, ws };
}
fs.writeFileSync(MANIFEST, JSON.stringify(manifest) + '\n');
console.log(`[variants] ${Object.keys(manifest).length} images, ${made} new copies`);
