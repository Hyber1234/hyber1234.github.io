/**
 * Serves the site's fonts from the site itself. The families it uses (body and heading font
 * from the CMS, Poppins for small labels, and any font picked for a quote on a project page) are copied out of the @fontsource packages into
 * public/fonts/, and their @font-face rules go to src/lib/fonts.json, which Shell.astro inlines.
 * That removes a render-blocking stylesheet and two extra connections to Google on every first
 * visit. A family without a package installed falls back to the Google Fonts link. Runs before
 * every dev / build; both outputs are generated (git-ignored).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public/fonts');
const { appearance: ap } = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/content/site.json'), 'utf8'));
const want = new Map();
const add = (family, weights) => want.set(family, [...new Set([...(want.get(family) ?? []), ...weights])]);
add(ap.bodyFont, [400, 500, 600]);
add(ap.headingFont, [ap.headingFont === 'Instrument Serif' ? 400 : 700]);
add('Poppins', [400, 500, 600]);
// quotes with their own font or weight (look: see src/lib/quote.ts). Browsers only download these
// on a page that shows them. A weight the family doesn't come in is left out.
const own = new Set(want.keys());
const has = (family, w) => fs.existsSync(path.join(ROOT, 'node_modules/@fontsource', family.toLowerCase().replace(/ /g, '-'), `${w}.css`));
for (const p of JSON.parse(fs.readFileSync(path.join(ROOT, 'src/content/projects.json'), 'utf8'))) {
  for (const b of p.blocks ?? []) {
    if (b.type !== 'quote') continue;
    // its own settings, and the ones it has on phones (lib/phone.ts)
    const ph = Object.fromEntries(Object.entries(b.phoneLook ?? {}).filter(([k]) => k.startsWith('look.')).map(([k, v]) => [k.slice(5), v]));
    for (const look of [b.look, Object.keys(ph).length && { ...b.look, ...ph }]) {
    if (!look) continue;
    const f = look.font, family = !f || f === 'heading' ? ap.headingFont : f === 'body' ? ap.bodyFont : f;
    const w = look.weight ?? 700;
    add(family, [has(family, w) ? w : 400]);
    }
  }
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
let css = '';
const missing = [], preload = [];
for (const [family, weights] of want) {
  const dir = path.join(ROOT, 'node_modules/@fontsource', family.toLowerCase().replace(/ /g, '-'));
  if (!weights.every((w) => fs.existsSync(path.join(dir, `${w}.css`)))) { missing.push([family, weights]); continue; }
  for (const w of weights) {
    css += fs.readFileSync(path.join(dir, `${w}.css`), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/,\s*url\([^)]*\.woff\)\s*format\(['"]woff['"]\)/g, '') // every browser here reads woff2
      .replace(/url\(\.\/files\/([^)]+)\)/g, (_, f) => {
        fs.copyFileSync(path.join(dir, 'files', f), path.join(OUT, f));
        // the first texts on screen: headline and body, plain latin
        if (/-latin-(400|700)-/.test(f) && own.has(family) && family !== 'Poppins' && (family === ap.headingFont ? w === 700 || weights.length === 1 : w === 400)) preload.push(`/fonts/${f}`);
        return `url(/fonts/${f})`;
      });
  }
}
fs.writeFileSync(path.join(ROOT, 'src/lib/fonts.json'), JSON.stringify({ css: css.replace(/\s+/g, ' ').replace(/ ?([{};:,]) ?/g, '$1').trim(), preload, missing }) + '\n');
console.log(`[fonts] ${want.size - missing.length} families served locally${missing.length ? `, from Google: ${missing.map((m) => m[0]).join(', ')}` : ''}`);
