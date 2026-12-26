/**
 * Still pictures of HTML embeds for the builder. Published embeds have theirs from the build
 * (scripts/posters.mjs); a file that was just uploaded, or given a new page size, doesn't yet. It is
 * opened once here, out of sight, photographed and closed again, so the three previews only ever
 * show an image. Pictures are kept in IndexedDB (file names are unique per upload).
 *
 * A page can't screenshot another one, so the drawn DOM is copied into an SVG <foreignObject>
 * (everything it uses inlined, animations frozen where they are) and painted onto a canvas.
 */
import { resolveMedia } from './store';

const SETTLE = 3000; // ms for entrance animations to finish (as in scripts/posters.mjs)
const OUT_W = 1600;
const KEEP = 160; // embeds and video stills

const urls = new Map<string, string>(); // ready
const jobs = new Map<string, Promise<string>>(); // asked for ('' = couldn't be made)
let line: Promise<unknown> = Promise.resolve(); // one page at a time

export const shotNow = (src: string, w: number, h: number) => urls.get(`${src}|${w}x${h}`);
export function shot(src: string, w: number, h: number): Promise<string> {
  const key = `${src}|${w}x${h}`;
  let job = jobs.get(key);
  if (!job) {
    job = (async () => {
      let blob = await dbGet(key).catch(() => undefined);
      if (!blob) {
        const run = line.then(() => shoot(resolveMedia(src), w, h));
        line = run.catch(() => {});
        blob = await run;
        dbPut(key, blob).catch(() => {});
      }
      const u = URL.createObjectURL(blob);
      urls.set(key, u);
      return u;
    })().catch((e) => { console.warn('[cms] no picture for', src, e); return ''; });
    jobs.set(key, job);
  }
  return job;
}

/* ---------- storage ---------- */
let opened: Promise<IDBDatabase> | null = null;
const db = (): Promise<IDBDatabase> => (opened ??= new Promise((res, rej) => {
  const r = indexedDB.open('cms-shots', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('shots');
  r.onsuccess = () => res(r.result);
  r.onerror = () => { opened = null; rej(r.error); };
}));
export async function dbGet(key: string): Promise<Blob | undefined> {
  const d = await db();
  return new Promise((res, rej) => { const q = d.transaction('shots').objectStore('shots').get(key); q.onsuccess = () => res((q.result as { blob: Blob } | undefined)?.blob); q.onerror = () => rej(q.error); });
}
export async function dbPut(key: string, blob: Blob) {
  const s = (await db()).transaction('shots', 'readwrite').objectStore('shots');
  s.put({ blob, at: Date.now() }, key);
  // the oldest ones go
  const old: { key: IDBValidKey; at: number }[] = [];
  s.openCursor().onsuccess = (e) => {
    const c = (e.target as IDBRequest<IDBCursorWithValue | null>).result;
    if (c) { old.push({ key: c.key, at: c.value.at }); c.continue(); return; }
    old.sort((a, b) => b.at - a.at).slice(KEEP).forEach((o) => s.delete(o.key));
  };
}

/* ---------- the photograph ---------- */
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const dataUrl = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = () => no(r.error); r.readAsDataURL(b); });
const inlined = async (u: string) => {
  if (/^data:/i.test(u)) return u;
  try { const r = await fetch(u); return r.ok ? await dataUrl(await r.blob()) : ''; } catch { return ''; }
};

async function shoot(url: string, w: number, h: number): Promise<Blob> {
  // raw.githubusercontent serves HTML as plain text, so it's always opened from a local copy
  const page = URL.createObjectURL(new Blob([await (await fetch(url)).text()], { type: 'text/html' }));
  const f = document.createElement('iframe');
  // the whole page is within the screen (scaled down, see-through), so nothing in it waits to be scrolled to
  const k = Math.min(1, innerWidth / w, innerHeight / h);
  f.style.cssText = `position:fixed;left:0;top:0;width:${w}px;height:${h}px;border:0;opacity:0;pointer-events:none;z-index:-1;transform:scale(${k});transform-origin:0 0`;
  f.tabIndex = -1;
  f.setAttribute('aria-hidden', 'true');
  try {
    await new Promise<void>((ok) => { f.onload = () => ok(); setTimeout(ok, 30000); f.src = page; document.body.append(f); });
    const d = f.contentDocument!;
    await Promise.race([d.fonts.ready, wait(5000)]);
    await wait(SETTLE);
    const svg = await toSvg(d, w, h);
    f.remove();
    const img = new Image();
    img.src = await dataUrl(new Blob([svg], { type: 'image/svg+xml' }));
    await img.decode();
    const c = document.createElement('canvas');
    const s = Math.min(1.5, OUT_W / w);
    c.width = Math.round(w * s); c.height = Math.round(h * s);
    const x = c.getContext('2d')!;
    // pictures and fonts inside the SVG can arrive a moment after it does
    for (const ms of [0, 400]) { await wait(ms); x.drawImage(img, 0, 0, c.width, c.height); }
    return await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('empty picture'))), 'image/webp', 0.85));
  } finally { f.remove(); URL.revokeObjectURL(page); }
}

async function toSvg(d: Document, w: number, h: number) {
  const win = d.defaultView! as Window & typeof globalThis;
  const live = [d.documentElement, ...d.documentElement.querySelectorAll<HTMLElement>('*')];
  const root = d.documentElement.cloneNode(true) as HTMLElement;
  const copy = [root, ...root.querySelectorAll<HTMLElement>('*')];
  const twin = new Map<Element, HTMLElement>(live.map((e, i) => [e, copy[i]]));

  // animations would start over in the copy: hold what they have reached
  for (const a of d.getAnimations()) {
    const fx = a.effect as KeyframeEffect | null, el = fx?.target, to = el && twin.get(el);
    if (!el || !to || fx.pseudoElement) continue;
    const cs = win.getComputedStyle(el);
    for (const p of new Set(fx.getKeyframes().flatMap((key) => Object.keys(key)))) {
      if (['offset', 'computedOffset', 'easing', 'composite'].includes(p)) continue;
      const css = p.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
      to.style.setProperty(css, cs.getPropertyValue(css), 'important');
    }
  }

  const work: Promise<unknown>[] = [];
  const picture = (el: Element, to: HTMLElement, src: string) => {
    // it's an <img> now, so the page's own rules for canvas / video / img no longer fit: pin its look
    const cs = win.getComputedStyle(el), img = d.createElement('img');
    img.className = to.className;
    img.id = to.id;
    img.style.cssText = to.style.cssText;
    for (const p of ['display', 'position', 'left', 'top', 'right', 'bottom', 'width', 'height', 'max-width', 'max-height', 'margin', 'visibility', 'opacity', 'transform', 'z-index', 'object-fit', 'object-position', 'mix-blend-mode', 'filter']) img.style.setProperty(p, cs.getPropertyValue(p), 'important');
    img.src = src;
    to.replaceWith(img);
  };
  live.forEach((el, i) => {
    const to = copy[i], tag = el.localName;
    if (tag === 'script' || tag === 'noscript' || tag === 'iframe' || tag === 'template' || tag === 'source') { to.remove(); return; }
    if (tag === 'canvas' || tag === 'video') {
      try {
        let c = el as HTMLCanvasElement;
        if (tag === 'video') { const v = el as unknown as HTMLVideoElement; if (!v.videoWidth) { if (v.poster) work.push(inlined(v.poster).then((u) => picture(el, to, u))); return; } c = d.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d')!.drawImage(v, 0, 0); }
        picture(el, to, c.toDataURL());
      } catch { to.removeAttribute('src'); }
      return;
    }
    if (tag === 'img') {
      const r = el.getBoundingClientRect(), src = (el as HTMLImageElement).currentSrc || (el as HTMLImageElement).src;
      ['srcset', 'sizes', 'loading'].forEach((a) => to.removeAttribute(a));
      // out of the picture: keep its place, not its data
      if (!r.width || r.bottom < 0 || r.right < 0 || r.top > h || r.left > w) { to.removeAttribute('src'); to.style.width = `${r.width}px`; to.style.height = `${r.height}px`; } else if (src) work.push(inlined(src).then((u) => to.setAttribute('src', u)));
    }
    if (tag === 'input') to.setAttribute('value', (el as HTMLInputElement).value);
    if (tag === 'textarea') to.textContent = (el as HTMLTextAreaElement).value;
    if (tag === 'input' && (el as HTMLInputElement).checked) to.setAttribute('checked', '');
    // names XML can't hold (@click, :class …)
    for (const a of [...to.attributes]) if (!/^(xlink:|xml:)?[a-z_][\w.-]*$/i.test(a.name)) to.removeAttribute(a.name);
  });

  // styles, from what the browser has parsed (so rules added by script are there too)
  root.querySelectorAll('style, link').forEach((e) => e.remove());
  let css = '';
  for (const s of [...d.styleSheets, ...d.adoptedStyleSheets]) if (!s.disabled) css += await cssOf(s, d, win);
  css = await inlineUrls(css);
  // the page isn't the document root in there; same weight as :root
  css = css.replace(/:root\b/g, ':where(html).hx-root');
  root.classList.add('hx-root');
  const st = d.createElement('style');
  st.textContent = `${css}\n*, *::before, *::after { animation: none !important; transition: none !important; scrollbar-width: none !important; } html.hx-root { height: ${h}px; margin: 0; overflow: hidden; }`;
  (root.querySelector('head') ?? root).append(st);
  await Promise.all(work);

  const clear = (c: string) => c === 'transparent' || /, 0\)$/.test(c);
  const bg = [d.documentElement, d.body].map((e) => win.getComputedStyle(e).backgroundColor).find((c) => !clear(c)) ?? '#fff';
  // eslint-disable-next-line no-control-regex
  const xml = new XMLSerializer().serializeToString(root).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
  // rem is measured from the outermost element, which is the svg here
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" style="font-size:${win.getComputedStyle(d.documentElement).fontSize}"><rect width="100%" height="100%" fill="${bg.replace(/"/g, '')}"/><foreignObject width="100%" height="100%">${xml}</foreignObject></svg>`;
}

async function cssOf(s: CSSStyleSheet, d: Document, win: Window & typeof globalThis): Promise<string> {
  let rules: CSSRule[];
  try { rules = [...s.cssRules]; } catch {
    // another site's stylesheet (web fonts): read it ourselves
    try { const own = new win.CSSStyleSheet(); own.replaceSync(await (await fetch(s.href!)).text()); rules = [...own.cssRules]; } catch { return ''; }
  }
  // as written where possible: read back from the browser, shorthands that use var() come out empty
  const text = s.ownerNode instanceof win.HTMLStyleElement ? s.ownerNode.textContent ?? '' : '';
  if (text.trim()) {
    let own = text.replace(/@import[^;]+;/g, '');
    if (s.media.length) own = `@media ${s.media.mediaText} {\n${own}\n}`;
    for (const r of rules) if (r instanceof win.CSSImportRule && r.styleSheet) own = (await cssOf(r.styleSheet, d, win)) + own;
    return `${own}\n`;
  }
  const bare = (t: string) => t.replace(/["'\s]/g, '').toLowerCase();
  const used = [...d.fonts].filter((x) => x.status === 'loaded').map((x) => `${bare(x.family)}|${bare(x.unicodeRange)}`);
  let out = '';
  for (const r of rules) {
    if (r instanceof win.CSSImportRule) { if (r.styleSheet) out += await cssOf(r.styleSheet, d, win); continue; }
    // only the font files the page really used
    if (r instanceof win.CSSFontFaceRule && !used.includes(`${bare(r.style.getPropertyValue('font-family'))}|${bare(r.style.getPropertyValue('unicode-range') || 'U+0-10FFFF')}`)) continue;
    out += `${r.cssText}\n`;
  }
  return s.media.length ? `@media ${s.media.mediaText} {\n${out}}\n` : out;
}
const REMOTE = /url\(\s*["']?((?:https?|blob):[^"')\s]+)["']?\s*\)/g;
async function inlineUrls(css: string) {
  const found = new Set([...css.matchAll(REMOTE)].map((m) => m[1]));
  const got = new Map(await Promise.all([...found].map(async (u) => [u, await inlined(u)] as const)));
  return css.replace(REMOTE, (_, u: string) => `url("${got.get(u) ?? ''}")`);
}
