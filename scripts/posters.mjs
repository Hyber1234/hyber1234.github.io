/**
 * Still pictures of the HTML embeds. An embedded prototype is a whole web page (1–2 MB), so a
 * project page shows a screenshot of it and only loads the real thing once a visitor uses it
 * (src/scripts/html-embed.ts). Every HTML block in projects.json is opened in headless Chrome at
 * each of its page sizes and saved as WebP in public/media/_p/, plus a manifest
 * (src/lib/posters.json) for the renderer. Runs before every dev / build, so files uploaded in the
 * CMS get theirs on publish. File names carry a hash of the page: unchanged ones are reused.
 * No Chrome, or a page that fails: the build carries on and that embed shows a plain dark window.
 * Both outputs are generated (git-ignored).
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUB = path.join(ROOT, 'public');
const OUT = path.join(PUB, 'media/_p');
const MANIFEST = path.join(ROOT, 'src/lib/posters.json');
const WIDTHS = [480, 800, 1200, 1800, 2600];
const SETTLE = 3000; // ms for fonts and entrance animations to finish

const clamp = (v, f, lo, hi) => Math.round(Math.min(hi, Math.max(lo, Number(v) || f)));
const size = (w, h) => ({ w: clamp(w, 1440, 320, 3840), h: clamp(h, 900, 240, 4320) }); // = htmlSize in render.ts

fs.mkdirSync(OUT, { recursive: true });
const jobs = new Map();
const walk = (o) => {
  if (Array.isArray(o)) { o.forEach(walk); return; }
  if (!o || typeof o !== 'object') return;
  if (o.type === 'html' && typeof o.src === 'string' && o.src.startsWith('/media/') && !o.common?.hidden) {
    const file = path.join(PUB, o.src);
    if (fs.existsSync(file)) {
      const hash = createHash('sha1').update(fs.readFileSync(file)).digest('hex').slice(0, 8);
      const sizes = [size(o.width, o.height)];
      if (o.tablet) sizes.push(size(o.tablet.w, o.tablet.h));
      if (o.phoneOn) sizes.push(o.phone ? size(o.phone.w, o.phone.h) : { w: 390, h: 844 });
      for (const s of sizes) {
        const base = `${path.basename(o.src).replace(/\.[^.]+$/, '')}-${hash}-${s.w}x${s.h}`;
        jobs.set(`${o.src}|${s.w}x${s.h}`, { src: o.src, ...s, base });
      }
    }
  }
  Object.values(o).forEach(walk);
};
walk(JSON.parse(fs.readFileSync(path.join(ROOT, 'src/content/projects.json'), 'utf8')));

const dprOf = (j) => Math.min(3, Math.max(1, 2600 / j.w));
const widthsOf = (j) => WIDTHS.filter((w) => w <= Math.round(j.w * dprOf(j)));
const has = (j) => widthsOf(j).every((w) => fs.existsSync(path.join(OUT, `${j.base}-${w}.webp`)));
const todo = [...jobs.values()].filter((j) => !has(j));

const chromePath = () => [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean)
    .flatMap((d) => [path.join(d, 'Google/Chrome/Application/chrome.exe'), path.join(d, 'Microsoft/Edge/Application/msedge.exe')]),
].find((p) => p && fs.existsSync(p));

async function shoot() {
  const exe = chromePath();
  if (!exe) { console.warn('[posters] no Chrome found: embeds without a picture show a plain window'); return; }
  const { default: puppeteer } = await import('puppeteer-core');
  const TYPES = { '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.css': 'text/css', '.js': 'text/javascript' };
  const server = http.createServer((q, r) => {
    const f = path.join(PUB, path.normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)));
    if (!f.startsWith(PUB + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { r.writeHead(404).end(); return; }
    r.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' });
    fs.createReadStream(f).pipe(r);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  let browser;
  try {
    browser = await puppeteer.launch({ executablePath: exe, args: ['--no-sandbox', '--hide-scrollbars'] });
    for (const j of todo) {
      for (let tries = 0; tries < 2; tries++) {
        const page = await browser.newPage();
        try {
          await page.setViewport({ width: j.w, height: j.h, deviceScaleFactor: dprOf(j) });
          await page.goto(`http://127.0.0.1:${server.address().port}${encodeURI(j.src)}`, { waitUntil: 'load', timeout: 30000 });
          await page.evaluate(() => document.fonts.ready.then(() => {}));
          await new Promise((ok) => setTimeout(ok, SETTLE));
          const png = await page.screenshot({ type: 'png' });
          for (const w of widthsOf(j)) await sharp(png).resize({ width: w }).webp({ quality: 82 }).toFile(path.join(OUT, `${j.base}-${w}.webp`));
          break;
        } catch (e) { console.warn(`[posters] ${j.base}: ${e.message}`); } finally { await page.close().catch(() => {}); }
      }
    }
  } finally { await browser?.close().catch(() => {}); server.close(); }
}
if (todo.length) await shoot().catch((e) => console.warn(`[posters] ${e.message}`));

const manifest = {}, keep = new Set();
for (const [key, j] of jobs) {
  if (!has(j)) continue;
  manifest[key] = { base: j.base, ws: widthsOf(j) };
  widthsOf(j).forEach((w) => keep.add(`${j.base}-${w}.webp`));
}
for (const f of fs.readdirSync(OUT)) if (!keep.has(f)) fs.rmSync(path.join(OUT, f)); // older versions
fs.writeFileSync(MANIFEST, JSON.stringify(manifest) + '\n');
console.log(`[posters] ${Object.keys(manifest).length}/${jobs.size} embed pictures, ${todo.length} new`);
