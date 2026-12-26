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
.pp > .pp-overview {
  background: linear-gradient(180deg, rgb(255 255 255 / 0.024), rgb(255 255 255 / 0) 40%), rgb(1 15 18 / 0.42);
  -webkit-backdrop-filter: blur(23px) saturate(1.05) brightness(0.8); backdrop-filter: blur(23px) saturate(1.05) brightness(0.8);
  border: 1px solid rgb(255 255 255 / 0.08); border-radius: var(--radius);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.07), 0 1px 0 rgb(0 0 0 / 0.25);
}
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
.ov-ins { left: 0; right: 0; height: 22px; margin-top: -11px; display: flex; align-items: center; gap: 8px; opacity: 0; transition: opacity .15s; padding: 0 8px; }
.ov-ins:hover, .ov-ins.is-on { opacity: 1; }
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

/** iframe sized to its content, scaled to fit the available width */
export function useFrame(site: Site, width: number, avail: number) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [doc, setDoc] = useState<Document | null>(null);
  const [h, setH] = useState(600);
  const key = `${site.appearance.accent}|${site.appearance.bodyFont}|${site.appearance.headingFont}|${site.appearance.palette.join()}`;
  useLayoutEffect(() => {
    const f = ref.current;
    if (!f) return;
    setDoc(null);
    const onload = () => { setDoc(f.contentDocument); };
    f.addEventListener('load', onload);
    f.srcdoc = frameDoc(site);
    return () => f.removeEventListener('load', onload);
  }, [key]);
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
  useEffect(() => { if (doc) { const root = doc.getElementById('root')!; root.innerHTML = stillHtml(html); fillStills(root); loadQuoteFonts(doc); } }, [doc, html]);
  const vh = maxH ? Math.min(h, maxH / scale) : h;
  return (
    <div class="mini-wrap" style={{ height: `${vh * scale}px`, borderRadius: round ? '10px' : 0 }}>
      <iframe ref={ref} class="mini-frame" title="Preview" style={{ width: `${width}px`, height: `${vh}px`, transform: `scale(${scale})`, transformOrigin: 'top left', pointerEvents: 'none' }} tabIndex={-1} />
    </div>
  );
}
