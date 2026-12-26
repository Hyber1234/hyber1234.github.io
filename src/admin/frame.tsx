/**
 * Live preview frame: renders site HTML (project articles, cards) in an iframe that loads the
 * real site stylesheets, so the builder shows exactly what visitors get — including the
 * responsive layout at tablet and phone widths.
 */
import { fillStills, stillHtml } from './stills';
import { loadQuoteFonts } from '../lib/quote';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { inkFor } from '../lib/color';
import globalCss from '../styles/global.css?url';
import blocksCss from '../styles/blocks.css?url';
import type { Site } from '../lib/types';

export const DEVICES = { desktop: 1440, tablet: 834, phone: 390 } as const;
export type Device = keyof typeof DEVICES;

const FRAME_CSS = `
html, body { margin: 0; background: transparent; }
body { padding: var(--pad, 16px); min-height: 100%; }
.pp-reveal, .blk-list.l-stagger li { opacity: 1 !important; transform: none !important; transition: none !important; }
.blk-tl.is-draw .blk-tl__step::before { transform: none !important; }
/* videos show as a still with a play mark, and never load or play here (stills.tsx) */
.cms-still { position: absolute; inset: 0; display: block; background: #0b0f11 center / cover no-repeat; }
.blk-video:has(video[data-video], .cms-still), .blk-gif__frame:has(video[data-video]), .blk-split__media:has(video[data-video]) { position: relative; }
.blk-video:has(video[data-video], .cms-still)::after, .blk-gif__frame:has(video[data-video])::after, .blk-split__media:has(video[data-video])::after { content: ''; position: absolute; left: 50%; top: 50%; width: 64px; height: 64px; margin: -32px 0 0 -32px; border-radius: 50%; pointer-events: none; background: rgb(8 14 16 / 0.62) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='white'%3E%3Cpath d='M8 5.5v13l11-6.5z'/%3E%3C/svg%3E") center / 30px no-repeat; box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.25); }
.frame-bg { position: fixed; inset: 0; z-index: -1; }
/* the overview card's tinted glass: the live site draws it with WebGL, which doesn't run here, so it
   gets the same CSS stand-in as the Glass blocks (.blk-bg-glass in blocks.css) */
.pp > .pp-overview:not(.ov-plain) {
  background: linear-gradient(180deg, rgb(255 255 255 / 0.024), rgb(255 255 255 / 0) 40%), rgb(1 13 15 / 0.54);
  border: 1px solid rgb(255 255 255 / 0.08); border-radius: var(--radius);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.07), 0 1px 0 rgb(0 0 0 / 0.25);
}
/* live blur is the most expensive thing a page can draw, three times over here, and behind these
   panels is only a smooth gradient: the same tint, darkened as much, looks the same without it */
*:not(.cms-lift) { will-change: auto !important; }
*, *::before, *::after { -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }
.blk-bg-glass, .blk-stats.st-glass .blk-stat { background: linear-gradient(180deg, rgb(255 255 255 / 0.024), rgb(255 255 255 / 0) 40%), rgb(1 13 15 / 0.54); }
.pp-tags li:not(.pp-tags__year) { background: linear-gradient(180deg, rgb(255 255 255 / 0.06), rgb(255 255 255 / 0) 55%), rgb(3 18 21 / 0.72); }
.pp-back { background: rgb(0 0 0 / 0.6); }
[data-block], [data-pseudo] { cursor: pointer; }
.cms-editing [data-block]:hover, .cms-editing [data-pseudo]:hover { outline: 1px solid rgba(255,255,255,.35); outline-offset: 2px; }
.cms-editing .is-sel { outline: 2px solid #50ecff !important; outline-offset: 2px; }
.cms-editing .is-sel [contenteditable="true"] { cursor: text; border-radius: 4px; }
.cms-editing .is-sel [contenteditable="true"]:hover { box-shadow: 0 0 0 1px rgba(80,236,255,.35); }
.cms-editing .is-sel [contenteditable="true"]:focus { outline: none; box-shadow: 0 0 0 2px rgba(80,236,255,.6); }
.cms-hidden-ph { position: relative; opacity: .45; }
.ov { position: absolute; z-index: 50; font-family: 'Poppins', system-ui, sans-serif; }
.ov-bar { transform: scale(var(--ovs, 1)); transform-origin: left bottom; display: flex; align-items: center; gap: 4px; padding: 5px 6px; border-radius: 9px; background: #50ecff; color: #031417; box-shadow: 0 6px 20px rgba(0,0,0,.45); }
.ov-bar b { font: 600 11px 'Poppins', sans-serif; padding: 0 4px; white-space: nowrap; }
.ov-bar button { width: 22px; height: 22px; display: grid; place-items: center; border: 0; padding: 0; border-radius: 6px; background: #031417; color: #50ecff; cursor: pointer; }
.ov-bar button:hover { background: #10343a; }
.ov-bar button.danger { color: #ff8a90; }
.ov-ins { left: 0; right: 0; height: 22px; margin-top: -11px; display: flex; align-items: center; gap: 8px; padding: 0 8px; }
/* hidden, not see-through: see-through ones were still drawn, for every block, each time the canvas moved */
.ov-ins > * { visibility: hidden; }
.ov-ins:hover > *, .ov-ins.is-on > * { visibility: visible; animation: ov-in .15s; }
@keyframes ov-in { from { opacity: 0; } }
.ov-ins i { flex: 1; height: 2px; border-radius: 1px; background: #50ecff; }
.ov-ins button { transform: scale(var(--ovs, 1)); width: 22px; height: 22px; border-radius: 50%; border: 0; padding: 0; display: grid; place-items: center; background: #50ecff; color: #031417; cursor: pointer; box-shadow: 0 2px 10px rgba(0,0,0,.4); }
.cms-editing .pp > [data-block] { cursor: grab; }
.cms-editing .pp > [data-block] [contenteditable="true"] { cursor: text; }
.cms-drag-on, .cms-drag-on * { cursor: grabbing !important; user-select: none !important; }
.cms-drag-on .ov { opacity: 0 !important; pointer-events: none !important; }
.pp.cms-lifting { position: relative; }
/* the slot the picked-up block will land in: holds its exact size, shown as a soft outline */
.cms-slot { outline: calc(2px * var(--ovs, 1)) dashed rgba(80,236,255,.75) !important; outline-offset: 2px; border-radius: 14px; background: rgba(80,236,255,.05) !important; box-shadow: none !important; }
.cms-slot > *, .cms-slot::before, .cms-slot::after { visibility: hidden !important; }
/* the picked-up block itself: a live copy of the real block that follows the pointer */
.cms-lift { position: absolute !important; z-index: 80; margin: 0 !important; pointer-events: none !important; will-change: translate; transform-origin: 50% 0; opacity: 1 !important; border-radius: 14px; box-shadow: 0 28px 70px rgba(0,0,0,.6), 0 0 0 calc(2px * var(--ovs, 1)) #50ecff; }
.cms-lift [contenteditable] { -webkit-user-modify: read-only; }
.ov-ghost { z-index: 60; pointer-events: none; border-radius: 14px; background: rgba(80,236,255,.10); border: 2px solid #50ecff; box-shadow: 0 18px 50px rgba(0,0,0,.55); display: flex; align-items: flex-start; padding: 12px; }
.ov-ghost span { padding: 5px 10px; border-radius: 8px; background: #50ecff; color: #031417; font: 600 12px 'Poppins', sans-serif; }
.ov-drop { left: 0; right: 0; height: 4px; margin-top: -2px; border-radius: 2px; background: #50ecff; box-shadow: 0 0 0 4px rgba(80,236,255,.18); z-index: 59; pointer-events: none; }
.ov-rich { transform: scale(var(--ovs, 1)); transform-origin: left bottom; display: flex; gap: 2px; padding: 4px; border-radius: 9px; background: #1c1c21; border: 1px solid rgba(255,255,255,.15); box-shadow: 0 8px 20px rgba(0,0,0,.6); }
.ov-rich button { width: 28px; height: 28px; display: grid; place-items: center; border: 0; padding: 0; border-radius: 6px; background: none; color: #f2f2f0; cursor: pointer; }
.ov-rich button:hover { background: rgba(255,255,255,.1); }
.ov-tag { transform: scale(var(--ovs, 1)); transform-origin: top left; padding: 3px 8px; border-radius: 7px; background: rgba(0,0,0,.75); color: #ffb547; font: 600 10px 'Poppins', sans-serif; letter-spacing: .05em; }
`;

/** pal: the project's own five background colours (the preview then uses them and their accent, like the live site) */
export function frameDoc(site: Site, pal?: string[] | null) {
  const ap = site.appearance;
  const colours = pal && pal.length === 5 ? pal : ap.palette;
  const accent = pal && pal.length === 5 ? pal[2] : ap.accent;
  const fam = (f: string, w: string) => `family=${f.replace(/ /g, '+')}:wght@${w}`;
  const fonts = `https://fonts.googleapis.com/css2?${[fam(ap.bodyFont, '400;500;600'), fam(ap.headingFont, ap.headingFont === 'Instrument Serif' ? '400' : '700'), 'family=Poppins:wght@400;500;600'].join('&')}&display=swap`;
  const bg = `radial-gradient(ellipse at 20% 0%, ${colours[1]} 0%, ${colours[0]} 55%), ${colours[0]}`;
  return `<!doctype html><html class="revealed skip-intro logo-landed view-open view-project no-wave" style="--accent:${accent};--accent-ink:${inkFor(accent)};--font-ui:'${ap.bodyFont}', system-ui, sans-serif;--font-display:'${ap.headingFont}', var(--font-ui)"><head><meta charset="utf-8"><link rel="stylesheet" href="${fonts}"><link rel="stylesheet" href="${globalCss}"><link rel="stylesheet" href="${blocksCss}"><style>${FRAME_CSS}</style></head><body><div class="frame-bg" style="background:${bg}"></div><div id="root" style="position:relative"></div></body></html>`;
}

/** what needs a new document; colours are changed in the open one (applyColours) */
export const frameKey = (site: Site) => `${site.appearance.bodyFont}|${site.appearance.headingFont}`;
/** the site's (or the project's own) colours, in a frame that's already open */
export function applyColours(doc: Document, site: Site, pal?: string[] | null) {
  const own = pal && pal.length === 5 ? pal : null, c = own ?? site.appearance.palette, accent = own ? own[2] : site.appearance.accent;
  const h = doc.documentElement.style, bg = doc.querySelector<HTMLElement>('.frame-bg');
  if (h.getPropertyValue('--accent') !== accent) { h.setProperty('--accent', accent); h.setProperty('--accent-ink', inkFor(accent)); }
  const v = `radial-gradient(ellipse at 20% 0%, ${c[1]} 0%, ${c[0]} 55%), ${c[0]}`;
  if (bg && bg.dataset.v !== v) { bg.dataset.v = v; bg.style.background = v; }
}

/* ---------- changing a page in place ---------- */
/** turn `el` into `to`, keeping every element that stays (its image isn't loaded again, nothing flashes) */
export function morph(el: Element, to: Element) {
  for (const a of [...el.attributes]) if (!to.hasAttribute(a.name)) el.removeAttribute(a.name);
  for (const a of [...to.attributes]) if (el.getAttribute(a.name) !== a.value) el.setAttribute(a.name, a.value);
  const now = [...el.childNodes], next = [...to.childNodes];
  next.forEach((n, i) => {
    const o = now[i];
    if (!o) el.append(n);
    else if (o.nodeType === 1 && n.nodeType === 1 && (o as Element).tagName === (n as Element).tagName) morph(o as Element, n as Element);
    else if (o.nodeType === 3 && n.nodeType === 3) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; } else el.replaceChild(n, o);
  });
  now.slice(next.length).forEach((o) => o.remove());
}

/** the parts on a page and the HTML each was made from. What's on the page can't be compared itself:
 *  titles get fitted, embeds wired up, text is being edited */
const made = new WeakMap<Element, { key: string; html: string }>();
export const forget = (el: Element) => made.delete(el);
/** make `art` show these parts: only the ones whose HTML changed are drawn again, the others are moved
 *  if needed. Returns the new elements */
export function patchParts(art: HTMLElement, parts: { key: string; html: string }[], prepare?: (el: HTMLElement) => void): HTMLElement[] {
  const doc = art.ownerDocument, fresh: HTMLElement[] = [];
  const old = new Map<string, HTMLElement>();
  for (const el of [...art.children] as HTMLElement[]) { const m = made.get(el); if (m && !old.has(m.key)) old.set(m.key, el); else el.remove(); }
  const list = parts.map(({ key, html }) => {
    const o = old.get(key);
    if (o && made.get(o)!.html === html) { old.delete(key); return o; }
    const t = doc.createElement('template');
    t.innerHTML = html;
    const el = t.content.firstElementChild as HTMLElement;
    prepare?.(el);
    made.set(el, { key, html });
    if (o) { o.replaceWith(el); old.delete(key); }
    fresh.push(el);
    return el;
  });
  old.forEach((el) => el.remove());
  let at = art.firstElementChild;
  for (const el of list) { if (el === at) at = at.nextElementSibling; else art.insertBefore(el, at); }
  return fresh;
}

/** iframe sized to its content, scaled to fit the available width */
export function useFrame(site: Site, width: number, avail: number) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [doc, setDoc] = useState<Document | null>(null);
  const [h, setH] = useState(600);
  const key = frameKey(site);
  useLayoutEffect(() => {
    const f = ref.current;
    if (!f) return;
    setDoc(null);
    const onload = () => { setDoc(f.contentDocument); };
    f.addEventListener('load', onload);
    f.srcdoc = frameDoc(site);
    return () => f.removeEventListener('load', onload);
  }, [key]);
  useEffect(() => { if (doc) applyColours(doc, site); }, [doc, site.appearance]);
  useEffect(() => {
    if (!doc) return;
    const root = doc.getElementById('root')!;
    const measure = () => setH(Math.max(200, root.scrollHeight + 40));
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    measure();
    return () => ro.disconnect();
  }, [doc]);
  const scale = Math.min(1, avail / width);
  return { ref, doc, h, scale };
}

/** non-interactive preview of some HTML at a given width */
export function MiniFrame({ html, site, width = 1440, avail = 360, maxH, round = true }: { html: string; site: Site; width?: number; avail?: number; maxH?: number; round?: boolean }) {
  const { ref, doc, h, scale } = useFrame(site, width, avail);
  const drawn = useRef<Document | null>(null);
  useEffect(() => {
    if (!doc) return;
    const draw = () => {
      const root = doc.getElementById('root')!, t = doc.createElement('div');
      if (drawn.current === doc) { t.id = 'root'; t.setAttribute('style', root.getAttribute('style') ?? ''); t.innerHTML = stillHtml(html); morph(root, t); } else root.innerHTML = stillHtml(html);
      drawn.current = doc;
      fillStills(root); loadQuoteFonts(doc);
    };
    if (drawn.current !== doc) { draw(); return; }
    const id = setTimeout(draw, 70); // while typing: after the keystroke, not in it
    return () => clearTimeout(id);
  }, [doc, html]);
  const vh = maxH ? Math.min(h, maxH / scale) : h;
  return (
    <div class="mini-wrap" style={{ height: `${vh * scale}px`, borderRadius: round ? '10px' : 0 }}>
      <iframe ref={ref} class="mini-frame" title="Preview" style={{ width: `${width}px`, height: `${vh}px`, transform: `scale(${scale})`, transformOrigin: 'top left', pointerEvents: 'none' }} tabIndex={-1} />
    </div>
  );
}
