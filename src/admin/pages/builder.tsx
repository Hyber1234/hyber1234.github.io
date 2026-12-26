/**
 * Project page builder canvas: Desktop, Tablet and Phone previews side by side on a free
 * pan / zoom canvas, all rendering the same content live. Blocks are selected, edited inline,
 * and moved by pressing and dragging the block itself: the real block is picked up and follows
 * the pointer while the other blocks glide out of the way (FLIP, like Figma auto layout) in all
 * three previews, so the drop lands exactly where the preview showed it. Clicking empty canvas
 * deselects.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { state, updateBlock, updateProject, updateNotes, stageRef, resolveMedia, undo, redo, toast } from '../store';
import { createBoard, ic, type Board } from '../../scripts/board-editor';
import { labBounds } from '../../lib/lab';
import icEye from 'lucide-static/icons/eye.svg?raw';
import type { Block, BlockType, Project, Site } from '../../lib/types';
import { renderParts, renderBlockFor, esc, projectBg, hasPoster, htmlSizes, type For, type Part } from '../../lib/render';
import { onPhone } from '../../lib/phone';
import { initHtmlEmbeds } from '../../scripts/html-embed';
import { shot, shotNow } from '../shots';
import { fitLines } from '../../scripts/fit-line';
import { I } from '../ui';
import { META, newBlock, blockLabel, blockKind } from '../blocks-def';
import { setPath, getPath } from '../blocks-ui';
import { frameDoc, frameKey, applyColours, patchParts, forget } from '../frame';
import { loadQuoteFonts } from '../../lib/quote';
import { fillStills, stillHtml } from '../stills';
import { newId } from './dialogs';
import { OutlineItem, AddMenu, Inspector } from './editor';

export type Dev = 'desktop' | 'tablet' | 'phone';
export const DEVS: { id: Dev; w: number; label: string; icon: string; vis: string }[] = [
  { id: 'desktop', w: 1440, label: 'Desktop', icon: 'monitor', vis: 'Desktop visibility' },
  { id: 'tablet', w: 834, label: 'Tablet', icon: 'tablet', vis: 'Desktop visibility (≥ 640 px)' },
  { id: 'phone', w: 390, label: 'Phone', icon: 'smartphone', vis: 'Phone visibility (< 640 px)' },
];
const GAP = 160;
const PAD = 60;
/** room above the previews for the notes toolbar */
const PAD_TOP = 96;
const LABEL_H = 56;
const ZMIN = 0.08, ZMAX = 2;
/** screen pixels the pointer must travel before a press on a block turns into a drag */
const DRAG_THRESHOLD = 5;
const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

const INLINE: Partial<Record<BlockType, [string, string, boolean?][]>> = {
  text: [['.blk-eyebrow', 'eyebrow'], ['.blk-heading', 'heading'], ['.blk-rich', 'body', true]],
  imageText: [['.blk-eyebrow', 'eyebrow'], ['.blk-heading', 'heading'], ['.blk-rich', 'body', true]],
  quote: [['blockquote', 'text'], ['figcaption strong', 'name'], ['figcaption span span', 'role']],
  list: [['.blk-list__txt strong', 'items.#.title'], ['.blk-list__txt span', 'items.#.desc']],
  carousel: [['.blk-eyebrow', 'eyebrow']],
  timeline: [['.blk-eyebrow', 'eyebrow'], ['.blk-tl__when', 'steps.#.label'], ['.blk-tl__step strong', 'steps.#.title'], ['.blk-tl__text', 'steps.#.text']],
  stats: [['.blk-eyebrow', 'eyebrow'], ['.blk-stat__v', 'items.#.value'], ['.blk-stat__l', 'items.#.label']],
  image: [['figcaption', 'caption']],
  gif: [['figcaption', 'caption']],
};
const CLIP_KEY = 'cms-clipboard';
/** copied blocks and notes travel through the system clipboard as text with these in front */
const BLOCK_CLIP = 'cms-block:', NOTES_CLIP = 'cms-notes:';
const FIELD = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
const SVG = (d: string) => `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const OV_ICONS: Record<string, string> = {
  up: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>', down: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  hide: '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/>',
  show: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  del: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  bold: '<path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"/>',
  italic: '<line x1="19" x2="10" y1="4" y2="4"/><line x1="14" x2="5" y1="20" y2="20"/><line x1="15" x2="9" y1="4" y2="20"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  mark: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
};
/** the + buttons of each preview */
const inserts = new WeakMap<Element, HTMLElement[]>();
/** text fields on the canvas that already have their listeners */
const wired = new WeakSet<Element>();
const publishedList = (p: Project) => state.draft!.projects.filter((x) => x.status === 'published' || x.slug === p.slug);
const sanitizeRich = (h: string) => h.replace(/<(?!\/?(b|strong|i|em|a|br|p|ul|ol|li|mark)\b)[^>]*>/gi, '').replace(/\s(style|class)="[^"]*"/gi, '');
/** is the block shown at this device (site CSS: "desktop" = ≥640px, "phone" = <640px) */
export const visibleOn = (b: Block, d: Dev) => !b.common.hidden && (b.type === 'html' ? d !== 'phone' || !!b.phoneOn : b.common.show === 'all' || (b.common.show === 'phone' ? d === 'phone' : d !== 'phone'));

/* ---------- block HTML, worked out once per block ----------
   Blocks are never changed in place (store.ts), so a block's HTML holds for as long as the block does.
   It also depends on the uploads (their addresses) and the media details (alt texts). */
let cache = { ups: null as unknown, media: null as unknown, of: new WeakMap<Block, Partial<Record<For, string>>>() };
function blockHtml(b: Block, device: For): string {
  if (cache.ups !== state.uploads || cache.media !== state.draft!.site.media) cache = { ups: state.uploads, media: state.draft!.site.media, of: new WeakMap() };
  let c = cache.of.get(b);
  if (!c) cache.of.set(b, (c = {}));
  return (c[device] ??= stillHtml(b.common.hidden ? renderBlockFor({ ...b, common: { ...b.common, hidden: false } } as Block, device).replace('class="', 'class="cms-hidden-ph ') : renderBlockFor(b, device)));
}
const partsFor = (p: Project, device: For): Part[] => renderParts(p, publishedList(p), { device, blockHtml });

/** The previews are looked at from a distance most of the time, so their pictures are asked for at half
    the size; zoomed in, they get the full one (sharpen). */
const halve = (sizes: string) => sizes.split(/(\((?:max|min)-width:[^)]*\))/).map((t, i) => (i % 2 ? t : t.replace(/(\d+(?:\.\d+)?)(px|vw)/g, (_, n, u) => `${Number(n) / 2}${u}`))).join('');
const smaller = (el: HTMLElement) => el.querySelectorAll<HTMLImageElement>('img[srcset]').forEach((im) => { im.dataset.sizes = im.sizes; im.sizes = halve(im.sizes); });
const sharpen = (root: ParentNode) => root.querySelectorAll<HTMLImageElement>('img[data-sizes]').forEach((im) => { im.sizes = im.dataset.sizes!; delete im.dataset.sizes; });

/* ------------------------------------------------------------------ one device preview */
function DeviceFrame({ dev, site, pal, active, height, onDoc, onFocus }: { dev: (typeof DEVS)[number]; site: Site; pal?: string[]; active: boolean; height: number; onDoc: (d: Dev, doc: Document, el: HTMLIFrameElement) => void; onFocus: (d: Dev) => void }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const colours = useRef(() => {});
  colours.current = () => { const d = ref.current?.contentDocument; if (d?.getElementById('root')) applyColours(d, site, pal); };
  useLayoutEffect(() => {
    const f = ref.current!;
    const load = () => { colours.current(); onDoc(dev.id, f.contentDocument!, f); };
    f.addEventListener('load', load);
    f.srcdoc = frameDoc(site, pal);
    return () => f.removeEventListener('load', load);
  }, [frameKey(site)]);
  useEffect(() => colours.current(), [site.appearance, pal?.join()]);
  return (
    <div class={`bdev ${active ? 'is-active' : ''}`} data-dev={dev.id} style={{ width: `${dev.w}px` }}>
      <div class="bdev__label" style={{ height: `${LABEL_H}px` }}>
        <span class="bdev__chip" onDblClick={() => onFocus(dev.id)} title="Double-click to zoom to this preview">
          <I n={dev.icon} s={14} /><b>{dev.label}</b><span>{dev.w} px</span>{active && <em>Editing here</em>}
        </span>
      </div>
      <iframe ref={ref} class="bframe" title={`${dev.label} preview`} style={{ width: `${dev.w}px`, height: `${height}px` }} />
    </div>
  );
}

/* ------------------------------------------------------------------ builder */
export function Builder({ p }: { p: Project }) {
  const s = state; // redrawn by Editor
  const [sel, setSel] = useState<string | null>(p.blocks[0]?.id ?? null);
  const [active, setActive] = useState<Dev>('desktop');
  const [menu, setMenu] = useState<{ index: number; x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<{ id: string; pos: 'top' | 'bottom' } | null>(null);
  const [heights, setHeights] = useState<Record<Dev, number>>({ desktop: 1200, tablet: 1600, phone: 2400 });
  const [docVer, setDocVer] = useState(0);
  const pct = useRef<HTMLButtonElement>(null);
  const [spaceDown, setSpaceDown] = useState(false);
  const spaceDownRef = useRef(false); spaceDownRef.current = spaceDown;
  const canvasRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const docs = useRef<Partial<Record<Dev, Document>>>({});
  const frames = useRef<Partial<Record<Dev, HTMLIFrameElement>>>({});
  const view = useRef({ x: PAD, y: PAD_TOP, z: 0.3 });
  const notesRef = useRef<HTMLDivElement>(null);
  const notePropsRef = useRef<HTMLDivElement>(null);
  const board = useRef<Board | null>(null);
  const fitted = useRef(false);
  const editingDev = useRef<Dev | null>(null);
  const dragging = useRef(false);
  /** swallow the click that follows a drag or pan, so it doesn't change the selection */
  const suppressClick = useRef(0);
  const selRef = useRef(sel); selRef.current = sel;
  const activeRef = useRef(active); activeRef.current = active;
  const pRef = useRef(p); pRef.current = p;

  const blocks = p.blocks;
  const selBlock = blocks.find((b) => b.id === sel) ?? null;
  const idx = (id: string) => pRef.current.blocks.findIndex((b) => b.id === id);
  const editBlocks = (fn: (b: Block[]) => void) => updateProject(p.slug, (x) => fn(x.blocks));
  const move = (id: string, d: number) => editBlocks((bs) => { const i = bs.findIndex((b) => b.id === id); const j = i + d; if (i < 0 || j < 0 || j >= bs.length) return; [bs[i], bs[j]] = [bs[j], bs[i]]; });
  const dup = (id: string) => { const nid = newId(); editBlocks((bs) => { const i = bs.findIndex((b) => b.id === id); const c = JSON.parse(JSON.stringify(bs[i])); c.id = nid; bs.splice(i + 1, 0, c); }); setSel(nid); toast('Block duplicated.'); };
  const remove = (id: string) => { const i = idx(id); editBlocks((bs) => { bs.splice(bs.findIndex((b) => b.id === id), 1); }); setSel(pRef.current.blocks[i + 1]?.id ?? pRef.current.blocks[i - 1]?.id ?? null); toast('Block deleted.', 'ok', { label: 'Undo', run: undo }); };
  const toggleHide = (id: string) => updateBlock(p.slug, id, (b) => { b.common.hidden = !b.common.hidden; });
  const insert = (type: BlockType, at: number) => { const b = newBlock(type); editBlocks((bs) => { bs.splice(at, 0, b); }); setSel(b.id); setMenu(null); };
  const openMenuAt = (index: number, x: number, y: number) => setMenu({ index, x, y }); // AddMenu keeps itself on screen

  /* ================================================================ pan & zoom */
  const lastZ = useRef(0), settle = useRef(0), sharp = useRef(false);
  const apply = () => {
    const v = view.current, w = worldRef.current;
    if (!w) return;
    // moving the canvas moves one layer; the pages on it aren't touched
    w.style.transform = `translate3d(${v.x}px, ${v.y}px, 0) scale(${v.z})`;
    if (lastZ.current !== v.z) {
      lastZ.current = v.z;
      if (pct.current) pct.current.textContent = `${Math.round(v.z * 100)}%`;
      if (Math.abs(Math.log(v.z / shownZ.current)) > 0.08) labels(); // the labels keep their size; every step would be a restyle
      clearTimeout(settle.current);
      settle.current = window.setTimeout(zoomed, 140);
    }
    canvasRef.current?.dispatchEvent(new Event('labview')); // the notes' selection box follows
  };
  const shownZ = useRef(1e-3);
  const labels = () => {
    const z = (shownZ.current = view.current.z);
    canvasRef.current?.style.setProperty('--z', String(z));
    worldRef.current?.style.setProperty('--inv', String(Math.min(4, 1 / z)));
  };
  /** once a zoom has come to rest: what lives inside the previews catches up (setting it restyles
      all three pages, far too much to do on every step) */
  const zoomed = () => {
    const z = view.current.z;
    if (z !== shownZ.current) labels();
    if (z > 0.6) sharp.current = true;
    for (const d of Object.values(docs.current)) {
      if (!d) continue;
      d.documentElement.style.setProperty('--ovs', String(Math.min(3, Math.max(1, 1 / z)))); // toolbars stay a usable size
      if (sharp.current) sharpen(d);
    }
  };
  const worldSize = () => ({ w: DEVS.reduce((a, d) => a + d.w, 0) + GAP * (DEVS.length - 1), h: Math.max(...DEVS.map((d) => heights[d.id])) + LABEL_H });
  const zoomAt = (cx: number, cy: number, factor: number) => {
    const c = canvasRef.current!.getBoundingClientRect();
    const v = view.current;
    const z = Math.min(ZMAX, Math.max(ZMIN, v.z * factor));
    const px = cx - c.left, py = cy - c.top;
    // keep the point under the cursor fixed
    v.x = px - (px - v.x) * (z / v.z);
    v.y = py - (py - v.y) * (z / v.z);
    v.z = z;
    apply();
  };
  const pan = (dx: number, dy: number) => { view.current.x += dx; view.current.y += dy; apply(); };
  /** all previews side by side; `all` also makes room for the notes around them */
  const fit = (all = false) => {
    const c = canvasRef.current;
    if (!c) return;
    let { w } = worldSize(), x = 0, y = 0;
    const notes = all ? board.current?.items ?? [] : [];
    if (notes.length) { const b = labBounds(notes), r = Math.max(w, b.x + b.w); x = Math.min(0, b.x); y = Math.min(0, b.y); w = r - x; }
    const z = Math.min(1, Math.max(ZMIN, (c.clientWidth - PAD * 2) / w));
    Object.assign(view.current, { x: (c.clientWidth - w * z) / 2 - x * z, y: PAD_TOP - y * z, z });
    apply();
  };
  const focusDev = (d: Dev) => {
    const c = canvasRef.current;
    if (!c) return;
    let x = 0;
    for (const dv of DEVS) { if (dv.id === d) break; x += dv.w + GAP; }
    const w = DEVS.find((dv) => dv.id === d)!.w;
    const z = Math.min(1, Math.max(ZMIN, (c.clientWidth - PAD * 2) / w));
    Object.assign(view.current, { x: (c.clientWidth - w * z) / 2 - x * z, y: PAD_TOP, z });
    setActive(d);
    apply();
  };
  const actualSize = () => {
    const c = canvasRef.current!.getBoundingClientRect();
    zoomAt(c.left + c.width / 2, c.top + c.height / 3, 1 / view.current.z);
  };
  useLayoutEffect(() => { apply(); return () => clearTimeout(settle.current); }, []);
  useEffect(() => {
    if (fitted.current || !canvasRef.current) return;
    fitted.current = true;
    fit();
  });
  useEffect(() => {
    const c = canvasRef.current!;
    const ro = new ResizeObserver(() => apply());
    ro.observe(c);
    return () => ro.disconnect();
  }, []);

  /** wheel: plain wheel / trackpad two-finger scroll → scroll the canvas (Shift → sideways);
      ctrl/⌘ + wheel or a trackpad pinch → zoom at the cursor.
      Zoom steps match the site's Lab canvas (lab.ts): a ctrl+wheel notch 14.2 %, a pinch event
      5.25–10.5 %, with the view easing to the target. */
  const zt = useRef<{ z: number; cx: number; cy: number } | null>(null);
  const zRaf = useRef(0);
  const zoomTick = () => {
    zRaf.current = 0;
    const t = zt.current;
    if (!t) return;
    const d = Math.log(t.z / view.current.z);
    if (Math.abs(d) < 0.0004) { zoomAt(t.cx, t.cy, t.z / view.current.z); zt.current = null; return; }
    zoomAt(t.cx, t.cy, Math.exp(d * 0.3));
    zRaf.current = requestAnimationFrame(zoomTick);
  };
  const zoomStep = (dir: 1 | -1, cx: number, cy: number, step: number) => {
    const base = zt.current ? zt.current.z : view.current.z;
    zt.current = { z: Math.min(ZMAX, Math.max(ZMIN, base * (dir > 0 ? 1 + step : 1 / (1 + step)))), cx, cy };
    if (!zRaf.current) zRaf.current = requestAnimationFrame(zoomTick);
  };
  const onWheelAt = (e: { deltaX: number; deltaY: number; deltaMode: number; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }, cx: number, cy: number) => {
    const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 600 : 1;
    const dx = e.deltaX * k, dy = e.deltaY * k;
    if ((e.ctrlKey || e.metaKey) && e.deltaY) {
      // a mouse-wheel notch is a big whole-number delta; a pinch streams small fractional ones
      const notch = e.deltaMode === 1 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY));
      zoomStep(e.deltaY < 0 ? 1 : -1, cx, cy, notch ? 0.081 * 1.75 : Math.min(0.06, Math.max(0.03, Math.abs(e.deltaY) * 0.0122)) * 1.75);
      return;
    }
    zt.current = null;
    let px = -dx, py = -dy;
    if (e.shiftKey && dx === 0) { px = -dy; py = 0; }
    const notch = e.deltaMode === 1 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY));
    if (!notch) { pt.current = null; pan(px, py); return; }
    // mouse-wheel notches ease over a few frames instead of jumping
    const t = pt.current ?? { x: 0, y: 0 };
    t.x += px; t.y += py; pt.current = t;
    if (!pRaf.current) pRaf.current = requestAnimationFrame(panTick);
  };
  const pt = useRef<{ x: number; y: number } | null>(null);
  const pRaf = useRef(0);
  const panTick = () => {
    pRaf.current = 0;
    const t = pt.current;
    if (!t) return;
    if (Math.abs(t.x) < 0.5 && Math.abs(t.y) < 0.5) { pan(t.x, t.y); pt.current = null; return; }
    const sx = t.x * 0.3, sy = t.y * 0.3;
    t.x -= sx; t.y -= sy;
    pan(sx, sy);
    pRaf.current = requestAnimationFrame(panTick);
  };
  useEffect(() => {
    const c = canvasRef.current!;
    const wheel = (e: WheelEvent) => { if ((e.target as Element).closest('.labx-props, .labx-menu')) return; e.preventDefault(); onWheelAt(e, e.clientX, e.clientY); };
    c.addEventListener('wheel', wheel, { passive: false });
    return () => c.removeEventListener('wheel', wheel);
  }, [heights]);

  /** drag-to-pan using screen coordinates (works for drags that start inside a preview too) */
  type Pt = (ev: PointerEvent) => { x: number; y: number };
  const screenPt: Pt = (ev) => ({ x: ev.screenX, y: ev.screenY });
  /** pointer position on screen for events inside a preview: the frame is scaled and moves while
      panning, so its own coordinates go through its live on-screen box (same speed as empty canvas) */
  const framePt = (d: Dev): Pt => (ev) => toScreen(d, ev.clientX, ev.clientY);
  const startPan = (e: PointerEvent, target: Element, onClick?: () => void, at: Pt = screenPt) => {
    e.preventDefault();
    const p0 = at(e);
    let lx = p0.x, ly = p0.y;
    const sx = p0.x, sy = p0.y;
    let moved = false;
    target.setPointerCapture?.(e.pointerId);
    canvasRef.current?.classList.add('is-panning');
    const mv = (ev: PointerEvent) => {
      const q = at(ev);
      if (!moved && Math.hypot(q.x - sx, q.y - sy) > 3) moved = true;
      pan(q.x - lx, q.y - ly); lx = q.x; ly = q.y;
    };
    const up = (ev: Event) => {
      // a press that didn't move is a click on empty space
      if (!moved && ev.type === 'pointerup' && onClick) onClick();
      if (moved) suppressClick.current = performance.now();
      target.removeEventListener('pointermove', mv as EventListener);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      canvasRef.current?.classList.remove('is-panning');
    };
    target.addEventListener('pointermove', mv as EventListener);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };
  const onCanvasDown = (e: PointerEvent) => {
    const t = e.target as Element;
    if (t.closest('.bzoom, .labx-bar, .labx-props, .labx-menu')) return;
    // empty canvas, the gaps between previews and the preview labels pan; middle button pans anywhere
    if (e.button === 1 || (e.button === 0 && (spaceDown || t === canvasRef.current || t === worldRef.current || t.closest('.bdev__label') || t.classList.contains('bdev') || t.classList.contains('bshield')))) {
      setMenu(null);
      const empty = e.button === 0 && !spaceDown && !t.closest('.bdev__chip');
      startPan(e, t.closest('.bshield') ?? canvasRef.current!, empty ? () => setSel(null) : undefined);
    }
  };
  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest?.(FIELD)) return;
      if (e.code === 'Space' && !e.repeat) { e.preventDefault(); setSpaceDown(true); }
      if ((e.metaKey || e.ctrlKey) && e.key === '0') { e.preventDefault(); fit(true); }
      if ((e.metaKey || e.ctrlKey) && (e.key === '=' || e.key === '+')) { e.preventDefault(); const c = canvasRef.current!.getBoundingClientRect(); zoomAt(c.left + c.width / 2, c.top + c.height / 2, 1.25); }
      if ((e.metaKey || e.ctrlKey) && e.key === '-') { e.preventDefault(); const c = canvasRef.current!.getBoundingClientRect(); zoomAt(c.left + c.width / 2, c.top + c.height / 2, 0.8); }
      if (e.shiftKey && e.key === '!') { e.preventDefault(); fit(true); }
    };
    const ku = (e: KeyboardEvent) => { if (e.code === 'Space') setSpaceDown(false); };
    const blur = () => setSpaceDown(false);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    window.addEventListener('blur', blur);
    for (const d of Object.values(docs.current)) { d?.addEventListener('keydown', kd); d?.addEventListener('keyup', ku); }
    return () => {
      window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); window.removeEventListener('blur', blur);
      for (const d of Object.values(docs.current)) { d?.removeEventListener('keydown', kd); d?.removeEventListener('keyup', ku); }
    };
  }, [docVer, heights]);

  /* ================================================================ rendering into the previews */
  const wide = useMemo(() => partsFor(p, 'wide'), [p, s.uploads, s.draft!.site.media, s.draft!.projects]);
  const phone = useMemo(() => partsFor(p, 'phone'), [p, s.uploads, s.draft!.site.media, s.draft!.projects]);
  const parts = useRef({ wide, phone }); parts.current = { wide, phone };

  const ratioOf = (d: Dev) => { const f = frames.current[d]; if (!f) return { r: 1, rect: new DOMRect() }; const rect = f.getBoundingClientRect(); return { r: rect.width / (f.offsetWidth || 1), rect }; };
  const artOf = (doc?: Document) => doc?.querySelector<HTMLElement>('#root > .pp') ?? null;

  /** bring one preview up to date; only what changed is drawn */
  const paint = (d: Dev) => {
    // while you type, nothing re-renders (that made every preview snap on each letter): the text is
    // mirrored into the other previews in place, and what changed re-renders once on blur
    if (dragging.current || editingDev.current) return;
    const doc = docs.current[d], art = artOf(doc);
    if (!doc || !art) return;
    const before = art.childElementCount;
    const fresh = patchParts(art, parts.current[d === 'phone' ? 'phone' : 'wide'], (el) => {
      const c = el.classList;
      if (c.contains('pp-hero')) el.dataset.pseudo = 'hero'; else if (c.contains('pp-overview')) el.dataset.pseudo = 'overview'; else if (c.contains('pp-next')) el.dataset.pseudo = 'next';
      if (!sharp.current) smaller(el);
    });
    const order = [...art.children].map((e) => (e as HTMLElement).dataset.block ?? '').join();
    if (!fresh.length && order === art.dataset.order && before === art.childElementCount) return;
    art.dataset.order = order;
    for (const el of fresh) {
      el.addEventListener('click', (e) => { if ((e.target as Element).closest('a')) e.preventDefault(); });
      fillStills(el);
      if (el.matches('.blk--html')) { initHtmlEmbeds(el); embedPicture(el, d); }
      if (el.matches('.pp-hero, .pp-next, .blk--gallery')) fitLines(el);
    }
    if (fresh.some((el) => el.matches('.blk--quote'))) loadQuoteFonts(doc);
    decorate(doc, d);
  };
  /** the preview you're working in is drawn at once, the others in the frames after it, so a slider
      or a keystroke never waits for all three */
  const queue = useRef(new Set<Dev>()), qRaf = useRef(0);
  const paintSoon = () => {
    const first = activeRef.current;
    DEVS.forEach((d) => { if (d.id !== first) queue.current.add(d.id); });
    paintRef.current(first);
    const next = () => {
      const d = queue.current.values().next().value;
      qRaf.current = 0;
      if (!d) return;
      queue.current.delete(d);
      paintRef.current(d);
      if (queue.current.size) qRaf.current = requestAnimationFrame(next);
    };
    qRaf.current ||= requestAnimationFrame(next);
  };
  const decorateAll = () => { if (!dragging.current && !editingDev.current) DEVS.forEach((d) => { const doc = docs.current[d.id]; if (doc) decorateRef.current(doc, d.id); }); };
  const paintRef = useRef(paint); paintRef.current = paint;
  useEffect(() => { paintSoon(); }, [wide, phone, docVer]);
  useEffect(() => { decorateAll(); }, [sel, active, docVer]);
  useEffect(() => () => cancelAnimationFrame(qRaf.current), []);

  const onDoc = (d: Dev, doc: Document, el: HTMLIFrameElement) => {
    docs.current[d] = doc;
    frames.current[d] = el;
    const root = doc.getElementById('root')!;
    root.innerHTML = '<article class="pp cms-editing"></article>';
    let oRaf = 0;
    const follow = () => { cancelAnimationFrame(oRaf); oRaf = requestAnimationFrame(() => { if (!dragging.current && !editingDev.current) decorateRef.current(doc, d); }); };
    const ro = new ResizeObserver(() => {
      const h = Math.max(400, root.scrollHeight + 40);
      setHeights((hs) => (Math.abs(hs[d] - h) > 2 ? { ...hs, [d]: h } : hs));
      follow();
    });
    ro.observe(root);
    let t = 0;
    doc.addEventListener('load', () => { clearTimeout(t); t = window.setTimeout(follow, 80); }, true);
    bindDoc(d, doc);
    zoomed();
    setDocVer((v) => v + 1);
  };

  /** interactions inside one preview */
  const bindDoc = (d: Dev, doc: Document) => {
    // the canvas handles touch gestures itself (pan / hold-to-move), not the frame's own scrolling
    doc.documentElement.style.touchAction = 'none';
    doc.addEventListener('pointerdown', (e) => {
      if (e.button === 1) { startPan(e, doc.documentElement, undefined, framePt(d)); return; }
      if (activeRef.current !== d) setActive(d);
      board.current?.clear();
      if (e.button !== 0 || e.altKey) return;
      if (e.pointerType === 'touch') touchPress(d, doc, e);
      else armDrag(d, doc, e);
    }, true);
    // images and links inside blocks must not start the browser's own drag
    doc.addEventListener('dragstart', (e) => e.preventDefault());
    // files dropped on a preview land on the notes board, right there
    doc.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
    doc.addEventListener('drop', (e) => {
      if (!e.dataTransfer?.files.length) return;
      e.preventDefault();
      canvasRef.current?.classList.remove('is-drop');
      const q = toScreen(d, e.clientX, e.clientY);
      board.current?.addFiles(Array.from(e.dataTransfer.files), toWorld(q.x, q.y));
    });
    doc.addEventListener('copy', (e) => copyBlockRef.current(e));
    doc.addEventListener('paste', (e) => board.current?.onPaste(e));
    doc.addEventListener('click', (e) => {
      const t = e.target as Element;
      if (performance.now() - suppressClick.current < 350) { e.stopPropagation(); return; }
      if (t.closest('.ov')) return;
      const blk = t.closest<HTMLElement>('[data-block]');
      const ps = t.closest<HTMLElement>('[data-pseudo]');
      if (blk) { if (selRef.current !== blk.dataset.block) setSel(blk.dataset.block!); }
      else if (ps) setSel(ps.dataset.pseudo!);
      else setSel(null);
      setMenu(null);
    });
    doc.addEventListener('keydown', (e) => { board.current?.onKey(e); if (!e.defaultPrevented) onKeyRef.current(e); });
    doc.addEventListener('wheel', (e) => {
      const t = e.target as Element;
      // a horizontally scrolling carousel keeps its own sideways swipes
      if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) && t.closest?.('.blk-car__track')) return;
      e.preventDefault();
      const { r, rect } = ratioOf(d);
      onWheelAtRef.current(e, rect.left + e.clientX * r, rect.top + e.clientY * r);
    }, { passive: false });
    doc.addEventListener('selectionchange', () => { const s2 = doc.getSelection(); if (!s2 || s2.isCollapsed) doc.querySelectorAll('.ov-rich').forEach((x) => x.remove()); });
  };
  const onWheelAtRef = useRef(onWheelAt); onWheelAtRef.current = onWheelAt;

  /** embeds without a picture from the build (just uploaded, or a new page size) get one made here */
  const embedPicture = (el: HTMLElement, d: Dev) => {
      const b = pRef.current.blocks.find((x) => x.id === el.dataset.block);
      const stage = el.querySelector<HTMLElement>('.hx__stage');
      if (b?.type !== 'html' || !b.src || !stage || !visibleOn(b, d)) return;
      const z = htmlSizes(b)[d === 'desktop' ? 'd' : d === 'tablet' ? 't' : 'p'];
      const key = `${b.src}|${z.w}x${z.h}`;
      if (stage.dataset.shot === key || hasPoster(b.src, z.w, z.h)) return;
      const show = (u: string) => {
        if (!u || !stage.isConnected) return;
        const img = stage.ownerDocument.createElement('img');
        img.className = 'hx__poster';
        img.alt = '';
        img.draggable = false;
        img.src = u;
        stage.querySelector('picture, .hx__poster')?.remove();
        stage.prepend(img);
      };
      stage.dataset.shot = key;
      const now = shotNow(b.src, z.w, z.h);
      if (now) { show(now); return; }
      // wait for the size to settle: typing 1440 passes through 1, 14, 144
      setTimeout(() => { if (stage.isConnected) shot(b.src, z.w, z.h).then(show); }, 700);
  };

  /** selection outline, toolbar, insert points and inline editing in one preview */
  const decorate = (doc: Document, d: Dev) => {
    const root = doc.getElementById('root')!;
    root.querySelectorAll('.ov:not(.ov-ins)').forEach((e) => e.remove());
    root.querySelectorAll('.is-sel').forEach((e) => e.classList.remove('is-sel'));
    root.querySelectorAll('[contenteditable]').forEach((e) => e.removeAttribute('contenteditable'));
    const art = root.querySelector<HTMLElement>('.pp');
    if (!art) return;
    const rr = root.getBoundingClientRect();
    const els = Array.from(art.querySelectorAll<HTMLElement>(':scope > [data-block]')).filter((el) => el.offsetParent !== null);
    const sid = selRef.current;
    const isActive = activeRef.current === d;
    const target = sid ? (sid === 'hero' || sid === 'overview' || sid === 'next' ? art.querySelector<HTMLElement>(`[data-pseudo="${sid}"]`) : art.querySelector<HTMLElement>(`:scope > [data-block="${sid}"]`)) : null;
    // "+" insert points between blocks
    const anchor = art.querySelector<HTMLElement>('.pp-overview') ?? art.querySelector<HTMLElement>('.pp-hero');
    const points: { y: number; index: number }[] = [];
    if (anchor) points.push({ y: anchor.getBoundingClientRect().bottom - rr.top + 8, index: 0 });
    els.forEach((el) => points.push({ y: el.getBoundingClientRect().bottom - rr.top + 8, index: idx(el.dataset.block!) + 1 }));
    // every position is read before anything is added, so the page is laid out once
    const r = target?.getBoundingClientRect() ?? new DOMRect();
    const added = doc.createDocumentFragment();
    // the + buttons stay from one drawing to the next; they only follow their blocks
    let pool = inserts.get(root);
    if (!pool) inserts.set(root, (pool = []));
    points.forEach((pt, n) => {
      let ins = pool[n];
      if (!ins) {
        ins = pool[n] = doc.createElement('div');
        ins.className = 'ov ov-ins';
        ins.innerHTML = `<i></i><button type="button" title="Add a block here">${SVG(OV_ICONS.plus)}</button><i></i>`;
        ins.querySelector('button')!.addEventListener('click', (e) => {
          e.stopPropagation();
          const { r, rect } = ratioOf(d);
          const br = (e.currentTarget as HTMLElement).getBoundingClientRect();
          openMenuAt(Number((e.currentTarget as HTMLElement).parentElement!.dataset.at), rect.left + (br.left + br.width / 2) * r - 243, rect.top + br.bottom * r + 8);
        });
      }
      if (!ins.isConnected) added.append(ins);
      const top = `${Math.round(pt.y * 10) / 10}px`, at = String(pt.index);
      if (ins.style.top !== top) ins.style.top = top;
      if (ins.dataset.at !== at) ins.dataset.at = at;
    });
    pool.splice(points.length).forEach((x) => x.remove());
    if (added.childNodes.length) root.append(added);
    if (!target) return;
    target.classList.add('is-sel');
    if (target.dataset.block) {
      const b = pRef.current.blocks.find((x) => x.id === sid);
      if (!b) return;
      if (isActive) {
        const bar = doc.createElement('div');
        bar.className = 'ov ov-bar';
        bar.style.top = `${Math.max(0, r.top - rr.top - 34)}px`;
        bar.style.left = `${r.left - rr.left + 12}px`;
        const i = idx(b.id);
        bar.innerHTML = `<b>${esc(META[b.type].label)}</b>` + [['up', 'Move up (⌘↑)', i === 0], ['down', 'Move down (⌘↓)', i === pRef.current.blocks.length - 1], ['copy', 'Duplicate (⌘D)'], [b.common.hidden ? 'show' : 'hide', b.common.hidden ? 'Show on the site' : 'Hide from the site'], ['del', 'Delete (⌫)']]
          .map(([k, t, dis]) => `<button type="button" data-act="${k}" title="${t}"${dis ? ' disabled style="opacity:.35"' : ''}${k === 'del' ? ' class="danger"' : ''}>${SVG(OV_ICONS[k as string])}</button>`).join('');
        bar.addEventListener('click', (e) => {
          e.stopPropagation();
          const act = (e.target as Element).closest<HTMLElement>('button')?.dataset.act;
          if (act === 'up') move(b.id, -1); else if (act === 'down') move(b.id, 1); else if (act === 'copy') dup(b.id); else if (act === 'hide' || act === 'show') toggleHide(b.id); else if (act === 'del') remove(b.id);
        });
        root.append(bar);
      }
      if (b.common.hidden) { const t = doc.createElement('div'); t.className = 'ov ov-tag'; t.style.top = `${r.top - rr.top + 10}px`; t.style.right = '24px'; t.textContent = 'HIDDEN ON THE SITE'; root.append(t); }
      // inline editing (works in every preview; the others update as you type)
      for (const [selector, path, isRich] of INLINE[b.type] ?? []) {
        target.querySelectorAll<HTMLElement>(selector).forEach((el, n) => {
          const real = path.replace('#', String(n));
          if (getPath(b, real) === undefined) return;
          el.contentEditable = 'true';
          el.spellcheck = true;
          // wired up once: the element stays while its text does
          if (wired.has(el)) return;
          wired.add(el);
          el.addEventListener('focus', () => { editingDev.current = d; });
          el.addEventListener('blur', () => { editingDev.current = null; requestAnimationFrame(() => { if (!editingDev.current) { paintSoon(); decorateAll(); } }); });
          el.addEventListener('input', () => {
            const v = isRich ? sanitizeRich(el.innerHTML) : el.innerText.replace(/\n+$/, '');
            const mine = el.closest('[data-block]');
            if (mine) forget(mine); // typed text isn't quite the HTML it's saved as: drawn again on blur
            updateBlock(pRef.current.slug, b.id, (bb) => setPath(bb as unknown as Record<string, unknown>, real, v), `${b.id}.${real}`);
            // the other previews follow in place (no re-render)
            for (const od of DEVS) {
              if (od.id === d) continue;
              const other = docs.current[od.id]?.getElementById('root')?.querySelector<HTMLElement>(`article > [data-block="${b.id}"]`);
              const twin = other?.querySelectorAll<HTMLElement>(selector)[n];
              if (!twin) continue;
              if (isRich) twin.innerHTML = el.innerHTML; else twin.textContent = el.innerText;
            }
          });
          el.addEventListener('keydown', (e) => { if (!isRich && e.key === 'Enter') { e.preventDefault(); el.blur(); } if (e.key === 'Escape') el.blur(); e.stopPropagation(); });
          el.addEventListener('paste', (e) => { e.preventDefault(); doc.execCommand('insertText', false, e.clipboardData?.getData('text/plain') ?? ''); });
          if (isRich) el.addEventListener('mouseup', () => richBar(doc, el));
        });
      }
    } else if (isActive && (target.dataset.pseudo === 'hero' || target.dataset.pseudo === 'overview')) {
      const t = doc.createElement('div'); t.className = 'ov ov-tag'; t.style.top = `${r.top - rr.top + 14}px`; t.style.left = `${r.left - rr.left + 14}px`;
      t.textContent = target.dataset.pseudo === 'hero' ? 'HERO · ALWAYS FIRST · EDIT IN BASICS & DISPLAY' : 'OVERVIEW · EDIT IN BASICS'; root.append(t);
    }
  };

  const decorateRef = useRef(decorate); decorateRef.current = decorate;

  /** formatting toolbar over a text selection inside a rich block */
  const richBar = (doc: Document, el: HTMLElement) => {
    doc.querySelectorAll('.ov-rich').forEach((e) => e.remove());
    const selc = doc.getSelection();
    if (!selc || selc.isCollapsed) return;
    const rr = selc.getRangeAt(0).getBoundingClientRect();
    const root = doc.getElementById('root')!;
    const rt = root.getBoundingClientRect();
    const bar = doc.createElement('div');
    bar.className = 'ov ov-rich';
    bar.style.top = `${rr.top - rt.top - 42}px`;
    bar.style.left = `${Math.max(0, rr.left - rt.left)}px`;
    bar.innerHTML = ['bold', 'italic', 'link', 'mark'].map((k) => `<button type="button" data-c="${k}" title="${k}">${SVG(OV_ICONS[k])}</button>`).join('');
    bar.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const c = (e.target as Element).closest<HTMLElement>('button')?.dataset.c;
      if (c === 'bold' || c === 'italic') doc.execCommand(c);
      if (c === 'link') { const u = prompt('Link URL', 'https://'); if (u) doc.execCommand('createLink', false, u); }
      if (c === 'mark') { const s2 = doc.getSelection(); if (s2 && !s2.isCollapsed) { const m = doc.createElement('mark'); try { s2.getRangeAt(0).surroundContents(m); } catch { /* spans nodes */ } } }
      el.dispatchEvent(new Event('input'));
      bar.remove();
    });
    root.append(bar);
  };

  /* ================================================================ drag: pick up the real block */
  /** layout position (ignores running transforms), in the preview document's coordinates */
  const layoutTop = (el: HTMLElement) => { let t = 0; for (let e: HTMLElement | null = el; e; e = e.offsetParent as HTMLElement | null) t += e.offsetTop; return t; };
  const layoutLeft = (el: HTMLElement) => { let l = 0; for (let e: HTMLElement | null = el; e; e = e.offsetParent as HTMLElement | null) l += e.offsetLeft; return l; };
  const toScreen = (d: Dev, x: number, y: number) => { const { r, rect } = ratioOf(d); return { x: rect.left + x * r, y: rect.top + y * r }; };
  const toDoc = (d: Dev, sx: number, sy: number) => { const { r, rect } = ratioOf(d); return { x: (sx - rect.left) / r, y: (sy - rect.top) / r }; };

  /** a press on a block: becomes a drag once the pointer travels a few pixels, otherwise it stays a click */
  const armDrag = (d: Dev, doc: Document, e: PointerEvent) => {
    if (dragging.current || spaceDownRef.current) return;
    const t = e.target as Element;
    const src = t.closest<HTMLElement>('.pp > [data-block]');
    if (!src || t.closest('.ov, button, input, textarea, select, .blk-cmp')) return;
    const editable = t.closest<HTMLElement>('[contenteditable="true"]');
    // text you're already editing keeps normal text selection
    if (editable && doc.activeElement === editable) return;
    if (!editable) e.preventDefault(); // no text selection / focus change while pressing a block
    const start = toScreen(d, e.clientX, e.clientY);
    // no pointer capture yet: capturing here would retarget the click to <html> and break selection
    const html = doc.documentElement;
    const mv = (ev: PointerEvent) => {
      const p = toScreen(d, ev.clientX, ev.clientY);
      if (Math.hypot(p.x - start.x, p.y - start.y) < DRAG_THRESHOLD) return;
      done();
      if (editable) { editable.blur(); doc.getSelection()?.removeAllRanges(); }
      beginDrag(d, doc, src.dataset.block!, ev, { x: e.clientX, y: e.clientY });
    };
    const done = () => { html.removeEventListener('pointermove', mv); html.removeEventListener('pointerup', done); html.removeEventListener('pointercancel', done); };
    html.addEventListener('pointermove', mv);
    html.addEventListener('pointerup', done);
    html.addEventListener('pointercancel', done);
  };

  /** touch on a preview: a drag pans the canvas (same as empty space); press and hold on a block
      picks it up to move it; a tap still selects */
  const touchPress = (d: Dev, doc: Document, e: PointerEvent) => {
    if (dragging.current) return;
    const src = (e.target as Element).closest<HTMLElement>('.pp > [data-block]');
    const html = doc.documentElement;
    const at = framePt(d);
    const p0 = at(e);
    let done = false;
    const stop = () => { done = true; clearTimeout(hold); html.removeEventListener('pointermove', mv); html.removeEventListener('pointerup', stop); html.removeEventListener('pointercancel', stop); };
    const hold = window.setTimeout(() => {
      if (done || !src) return;
      stop();
      navigator.vibrate?.(12);
      beginDrag(d, doc, src.dataset.block!, e, { x: e.clientX, y: e.clientY });
    }, 380);
    const mv = (ev: PointerEvent) => {
      const q = at(ev);
      if (Math.hypot(q.x - p0.x, q.y - p0.y) < 8) return;
      stop();
      pan(q.x - p0.x, q.y - p0.y); // catch up with the finger, then follow it
      startPan(ev, html, undefined, at);
    };
    html.addEventListener('pointermove', mv);
    html.addEventListener('pointerup', stop);
    html.addEventListener('pointercancel', stop);
  };

  /** FLIP: move DOM nodes, then animate every block from where it was to where it is now */
  const flip = (art: HTMLElement, mutate: () => void) => {
    const kids = Array.from(art.children).filter((c): c is HTMLElement => c instanceof HTMLElement && !c.classList.contains('cms-lift'));
    const first = new Map(kids.map((k) => [k, k.getBoundingClientRect().top]));
    kids.forEach((k) => k.getAnimations().forEach((a) => a.cancel()));
    mutate();
    for (const k of kids) {
      const dy = (first.get(k) ?? 0) - k.getBoundingClientRect().top;
      if (Math.abs(dy) < 0.5) continue;
      // `translate`, not `transform`: the preview pins revealed blocks to transform: none !important
      k.animate([{ translate: `0 ${dy}px` }, { translate: '0 0' }], { duration: 260, easing: EASE });
    }
  };

  const beginDrag = (d: Dev, doc: Document, id: string, ev: PointerEvent, press: { x: number; y: number }) => {
    const art = doc.querySelector<HTMLElement>('#root .pp');
    const src = art?.querySelector<HTMLElement>(`:scope > [data-block="${id}"]`);
    if (!art || !src) return;
    dragging.current = true;
    setMenu(null);
    const blk = pRef.current.blocks.find((b) => b.id === id)!;
    const allDocs = DEVS.map((dv) => docs.current[dv.id]).filter(Boolean) as Document[];
    const startOrder = Array.from(art.querySelectorAll<HTMLElement>(':scope > [data-block]')).map((el) => el.dataset.block!);
    for (const dd of allDocs) {
      dd.body.classList.add('cms-drag-on');
      dd.querySelectorAll('.is-sel').forEach((x) => x.classList.remove('is-sel'));
      dd.querySelector('.pp > [data-block="' + id + '"]')?.classList.add('cms-slot');
      (dd.activeElement as HTMLElement | null)?.blur?.();
    }
    // the picked-up block: a copy of the real block, same width and content, following the pointer
    art.classList.add('cms-lifting');
    const lift = src.cloneNode(true) as HTMLElement;
    lift.classList.remove('cms-slot', 'is-sel');
    lift.classList.add('cms-lift');
    lift.removeAttribute('data-block');
    lift.querySelectorAll('[contenteditable]').forEach((x) => x.removeAttribute('contenteditable'));
    const artTop = layoutTop(art), artLeft = layoutLeft(art);
    const srcTop = layoutTop(src), srcLeft = layoutLeft(src);
    const grab = { x: press.x - srcLeft, y: press.y - srcTop };
    lift.style.width = `${src.offsetWidth}px`;
    lift.style.height = `${src.offsetHeight}px`;
    lift.style.left = '0px';
    lift.style.top = '0px';
    art.append(lift);
    let px = ev.clientX, py = ev.clientY;
    const pos = () => ({ x: px - grab.x - artLeft, y: py - grab.y - artTop });
    const setLift = () => { const p = pos(); lift.style.translate = `${p.x}px ${p.y}px`; };
    setLift();
    lift.style.scale = '1.02';
    lift.animate([{ scale: '1', boxShadow: '0 0 0 rgba(0,0,0,0)' }, { scale: '1.02' }], { duration: 180, easing: EASE });

    /** where the block would land for a pointer at y (layout positions, so animations don't jitter it) */
    const reorder = () => {
      const others = Array.from(art.querySelectorAll<HTMLElement>(':scope > [data-block]')).filter((el) => el !== src && el.offsetParent !== null);
      let i = 0;
      for (const el of others) if (py > layoutTop(el) + el.offsetHeight / 2) i++;
      const wantBefore = others[i]?.dataset.block ?? null;
      let n = src.nextElementSibling as HTMLElement | null;
      while (n && (!n.dataset.block || n.offsetParent === null)) n = n.nextElementSibling as HTMLElement | null;
      if ((n?.dataset.block ?? null) === wantBefore) return;
      for (const dd of allDocs) {
        const a = dd.querySelector<HTMLElement>('#root .pp');
        const me = a?.querySelector<HTMLElement>(`:scope > [data-block="${id}"]`);
        if (!a || !me) continue;
        const ref = wantBefore ? a.querySelector<HTMLElement>(`:scope > [data-block="${wantBefore}"]`) : (Array.from(a.querySelectorAll<HTMLElement>(':scope > [data-block]')).pop()?.nextElementSibling as HTMLElement | null ?? null);
        if (ref === me) continue;
        flip(a, () => a.insertBefore(me, ref));
      }
    };
    let sx = toScreen(d, px, py).x, sy = toScreen(d, px, py).y, raf = 0;
    const place = () => { const p = toDoc(d, sx, sy); px = p.x; py = p.y; setLift(); reorder(); };
    // pan the canvas while the pointer rests near its edges
    const tick = () => {
      const c = canvasRef.current?.getBoundingClientRect();
      if (c) {
        const edge = Math.min(60, c.width / 8, c.height / 8); // small screens: a thin edge band
        const cap = (v: number) => Math.max(-14, Math.min(14, v)); // never fling the camera away
        const vy = cap(sy < c.top + edge ? (c.top + edge - sy) / 3 : sy > c.bottom - edge ? -(sy - c.bottom + edge) / 3 : 0);
        const vx = cap(sx < c.left + edge ? (c.left + edge - sx) / 3 : sx > c.right - edge ? -(sx - c.right + edge) / 3 : 0);
        if (vx || vy) { pan(vx, vy); place(); }
      }
      raf = requestAnimationFrame(tick);
    };
    const html = doc.documentElement;
    const onMove = (e: PointerEvent) => { const s2 = toScreen(d, e.clientX, e.clientY); sx = s2.x; sy = s2.y; place(); };
    const cleanup = () => {
      lift.remove();
      art.classList.remove('cms-lifting');
      for (const dd of allDocs) { dd.body.classList.remove('cms-drag-on'); dd.querySelectorAll('.cms-slot').forEach((x) => x.classList.remove('cms-slot')); }
      dragging.current = false;
      suppressClick.current = performance.now();
    };
    const finish = (commit: boolean) => {
      cancelAnimationFrame(raf);
      html.removeEventListener('pointermove', onMove);
      html.removeEventListener('pointerup', onUp);
      html.removeEventListener('pointercancel', onCancel);
      doc.removeEventListener('keydown', onEsc, true);
      window.removeEventListener('keydown', onEsc, true);
      const order = Array.from(art.querySelectorAll<HTMLElement>(':scope > [data-block]')).map((el) => el.dataset.block!);
      const changed = order.join() !== startOrder.join();
      if (!commit) {
        // put everything back where it was, animated, then repaint from the data
        for (const dd of allDocs) {
          const a = dd.querySelector<HTMLElement>('#root .pp');
          if (!a) continue;
          flip(a, () => { const els = startOrder.map((k) => a.querySelector<HTMLElement>(`:scope > [data-block="${k}"]`)).filter(Boolean) as HTMLElement[]; const after = els[els.length - 1]?.nextElementSibling ?? null; els.forEach((el) => a.insertBefore(el, after)); });
        }
      }
      // glide the picked-up block into its slot, then hand over to the real layout
      const slotX = layoutLeft(src) - artLeft, slotY = layoutTop(src) - artTop;
      const land = lift.animate([{ translate: lift.style.translate, scale: '1.02' }, { translate: `${slotX}px ${slotY}px`, scale: '1' }], { duration: 220, easing: EASE, fill: 'forwards' });
      land.onfinish = () => {
        cleanup();
        setSel(id);
        if (commit && changed) {
          // commit exactly the order the previews show
          editBlocks((bs) => { bs.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)); });
          toast(`Moved “${blockLabel(blk)}”.`, 'ok', { label: 'Undo', run: undo });
        } else {
          paintSoon();
          decorateAll();
        }
      };
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); finish(false); } };
    try { html.setPointerCapture(ev.pointerId); } catch { /* not capturable */ }
    html.addEventListener('pointermove', onMove);
    html.addEventListener('pointerup', onUp);
    html.addEventListener('pointercancel', onCancel);
    doc.addEventListener('keydown', onEsc, true);
    window.addEventListener('keydown', onEsc, true);
    place();
    raf = requestAnimationFrame(tick);
  };

  /* ================================================================ keyboard */
  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest?.(FIELD)) return;
    const mod = e.metaKey || e.ctrlKey;
    const id = selRef.current;
    const isBlock = !!id && pRef.current.blocks.some((b) => b.id === id);
    if (e.key === '/' && !mod) { e.preventDefault(); const i = isBlock ? idx(id!) + 1 : pRef.current.blocks.length; openMenuAt(i, innerWidth / 2 - 243, 140); return; }
    if (e.key === 'Escape') { setSel(null); setMenu(null); return; }
    if (mod && (e.key === 'z' || e.key === 'Z')) { if (e.defaultPrevented) return; e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (!isBlock) return;
    if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); dup(id!); }
    else if (mod && e.key === 'ArrowUp') { e.preventDefault(); move(id!, -1); }
    else if (mod && e.key === 'ArrowDown') { e.preventDefault(); move(id!, 1); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(id!); }
  };
  /* ================================================================ clipboard */
  /** Ctrl+C on a selected block (paste it here, in another project or in another tab) */
  const copyBlock = (e: ClipboardEvent) => {
    if ((e.target as Element).closest?.(FIELD) || e.defaultPrevented) return;
    const b = pRef.current.blocks.find((x) => x.id === selRef.current);
    if (!b) return;
    const doc = (e.target as Node).ownerDocument ?? document;
    if (!(doc.getSelection()?.isCollapsed ?? true)) return; // copying some text
    e.preventDefault();
    localStorage.setItem(CLIP_KEY, JSON.stringify(b));
    e.clipboardData?.setData('text/plain', BLOCK_CLIP + JSON.stringify(b));
    toast('Block copied — paste it with ⌘V, also in another project.', 'info');
  };
  const copyBlockRef = useRef(copyBlock); copyBlockRef.current = copyBlock;
  useEffect(() => { const k = (e: ClipboardEvent) => copyBlockRef.current(e); window.addEventListener('copy', k); return () => window.removeEventListener('copy', k); }, []);
  const pasteBlock = (text: string) => {
    if (text && !text.startsWith(BLOCK_CLIP)) return false;
    try {
      const b = JSON.parse(text ? text.slice(BLOCK_CLIP.length) : localStorage.getItem(CLIP_KEY) || 'null');
      if (!b?.type || !b.common) return false;
      b.id = newId();
      const i = idx(selRef.current ?? '');
      editBlocks((bs) => { bs.splice(i >= 0 ? i + 1 : bs.length, 0, b); });
      setSel(b.id); toast('Block pasted.');
      return true;
    } catch { return false; }
  };

  /* ================================================================ planning notes
     Sticky notes, shapes, text and reference pictures on the free canvas around (or over) the
     previews. The same board editor as the Lab on the site; kept in project.notes. */
  const toWorld = (cx: number, cy: number) => { const c = canvasRef.current!.getBoundingClientRect(), v = view.current; return { x: (cx - c.left - v.x) / v.z, y: (cy - c.top - v.y) / v.z }; };
  /** the free spot beside the previews nearest to what's on screen, scrolled into view */
  const place = (w: number, h: number) => {
    const c = canvasRef.current!, v = view.current, W = worldSize().w;
    const mid = { x: (c.clientWidth / 2 - v.x) / v.z, y: (c.clientHeight / 2 - v.y) / v.z };
    const x = mid.x < W / 2 ? Math.min(-GAP / 2 - w, mid.x - w / 2) : Math.max(W + GAP / 2, mid.x - w / 2);
    const y = Math.max(0, mid.y - h / 2);
    const left = x * v.z + v.x, right = left + w * v.z;
    if (left < 20) pan(20 - left, 0); else if (right > c.clientWidth - 20) pan(c.clientWidth - 20 - right, 0);
    return { x, y };
  };
  const live = useRef({ apply, zoomAt, place, pasteBlock }); live.current = { apply, zoomAt, place, pasteBlock };
  useEffect(() => {
    const canvas = canvasRef.current!;
    const slug = p.slug;
    const b: Board = createBoard({
      mode: 'notes',
      api: {
        panel: canvas, viewport: canvas, world: notesRef.current!, view: view.current, editing: true,
        apply: () => live.current.apply(),
        fit: (box) => {
          if (!box) return;
          const W = canvas.clientWidth, H = canvas.clientHeight - PAD_TOP;
          const z = Math.min(ZMAX, Math.max(ZMIN, Math.min(W / box.w, H / box.h) * 0.8));
          Object.assign(view.current, { z, x: (W - box.w * z) / 2 - box.x * z, y: PAD_TOP + (H - box.h * z) / 2 - box.y * z });
          live.current.apply();
        },
        zoomAt: (f, x, y) => { const r = canvas.getBoundingClientRect(); live.current.zoomAt(r.left + x, r.top + y, f); },
        toWorld, refresh: () => {},
      },
      items: JSON.parse(JSON.stringify(state.draft!.projects.find((x) => x.slug === slug)?.notes ?? [])),
      tools: ['select', 'scale', 'note', 'text', 'frame', 'rect', 'ellipse', 'line', 'arrow'],
      propsIn: notePropsRef.current!,
      barEnd: `<button type="button" data-act="hide" title="Show or hide the notes" aria-label="Show or hide the notes">${ic(icEye)}</button>`,
      act: (a) => { if (a === 'hide') b.setEditing(!b.editing); },
      onEditing: (on) => canvas.classList.toggle('is-nonotes', !on),
      onBar: () => { if (board.current && !b.editing && canvas.dataset.tool !== 'select') { const t = canvas.dataset.tool; b.setEditing(true); b.bar.querySelector<HTMLElement>(`[data-tool="${t}"]`)?.click(); } },
      save: (items, key) => updateNotes(slug, items, key),
      history: { undo, redo },
      onStatus: (t, kind) => { if (kind === 'err') toast(t, 'err'); },
      stash: stageRef, url: resolveMedia,
      clip: NOTES_CLIP, clipFrom: ['labx-items:'],
      maxVideo: 25 * 1024 * 1024, imageMax: 1800, thumbs: false,
      skipPress: (e) => e.button === 1 || spaceDownRef.current,
      take: () => {
        setSel(null); setMenu(null);
        if (document.activeElement?.tagName === 'IFRAME') { (document.activeElement as HTMLElement).blur(); window.focus(); }
      },
      busyElsewhere: () => !!selRef.current,
      paste: (t) => live.current.pasteBlock(t),
      place: (w, h) => live.current.place(w, h),
    });
    board.current = b;
    b.setEditing(true);
    b.render();
    return () => { board.current = null; b.destroy(); };
  }, [p.slug]);
  // undo, redo, a reload: the board follows the draft (read from the store: `p` can be a render behind)
  const notes = state.draft?.projects.find((x) => x.slug === p.slug)?.notes;
  useEffect(() => { board.current?.setItems(state.draft?.projects.find((x) => x.slug === p.slug)?.notes ?? []); }, [notes, p.slug]); // the newest: typing may be ahead of this redraw
  useEffect(() => { if (sel) board.current?.clear(); }, [sel]);

  const onKeyRef = useRef(onKey); onKeyRef.current = onKey;
  useEffect(() => { const k = (e: KeyboardEvent) => onKeyRef.current(e); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);

  /* ================================================================ outline drag & drop */
  const dropOutline = () => {
    if (!drag || !over || drag === over.id) return;
    editBlocks((bs) => { const from = bs.findIndex((b) => b.id === drag); const [m] = bs.splice(from, 1); let to = bs.findIndex((b) => b.id === over.id); if (over.pos === 'bottom') to++; bs.splice(to, 0, m); });
  };

  const { w: worldW } = worldSize();
  return (
    <div class="bbody">
      <aside class="boutline">
        <div class="boutline__head"><span>PAGE BLOCKS</span><span>{blocks.length + 2}</span></div>
        <div class="col" style={{ gap: '2px' }}>
          <OutlineItem icon="image" title="Hero" kind="Cover + title" locked sel={sel === 'hero'} onClick={() => setSel('hero')} />
          {(p.display.sections.overview || onPhone(p.display).sections.overview) && <OutlineItem icon="file-text" title="Overview" kind="Statement + facts" locked sel={sel === 'overview'} onClick={() => setSel('overview')} />}
          {blocks.map((b) => (
            <div key={b.id} draggable
              onDragStart={(e) => { setDrag(b.id); e.dataTransfer!.setData('text/plain', b.id); }}
              onDragOver={(e) => { if (!drag) return; e.preventDefault(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setOver({ id: b.id, pos: e.clientY < r.top + r.height / 2 ? 'top' : 'bottom' }); }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => { e.preventDefault(); dropOutline(); setDrag(null); setOver(null); }}
              onDragEnd={() => { setDrag(null); setOver(null); }}>
              <OutlineItem icon={META[b.type].icon} title={blockLabel(b)} kind={blockKind(b)} sel={sel === b.id} hidden={b.common.hidden} phoneOnly={b.common.show} dragging={drag === b.id} over={over?.id === b.id ? over.pos : undefined} onClick={() => setSel(b.id)} />
            </div>
          ))}
          {(p.display.sections.next || onPhone(p.display).sections.next) && <OutlineItem icon="arrow-right" title="Next project" kind={p.display.next === 'auto' ? 'Automatic' : 'Chosen'} locked sel={sel === 'next'} onClick={() => setSel('next')} />}
        </div>
        <button type="button" class="add-block" onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); openMenuAt(selBlock ? idx(selBlock.id) + 1 : blocks.length, r.right + 12, r.top - 100); }}><I n="plus" s={14} />Add block</button>
        <div class="grow" />
      </aside>
      <div class={`bcanvas ${spaceDown ? 'is-space' : ''}`} ref={canvasRef} onPointerDown={onCanvasDown as never}>
        <div class="bworld" ref={worldRef} style={{ width: `${worldW}px`, gap: `${GAP}px` }}>
          {DEVS.map((dv) => (
            <DeviceFrame key={dv.id} dev={dv} site={s.draft!.site} pal={projectBg(p) ?? undefined} active={active === dv.id} height={heights[dv.id]} onDoc={onDoc} onFocus={focusDev} />
          ))}
          <div class="bnotes lab-world" ref={notesRef} />
        </div>
        {spaceDown && <div class="bshield" />}
        <div class="bzoom" role="toolbar" aria-label="Canvas zoom">
          <button type="button" title="Zoom out (⌘−)" onClick={() => { const c = canvasRef.current!.getBoundingClientRect(); zoomAt(c.left + c.width / 2, c.top + c.height / 2, 0.8); }}><I n="minus" s={14} /></button>
          <button type="button" class="bzoom__pct" title="Zoom to 100%" ref={pct} onClick={actualSize} />
          <button type="button" title="Zoom in (⌘+)" onClick={() => { const c = canvasRef.current!.getBoundingClientRect(); zoomAt(c.left + c.width / 2, c.top + c.height / 2, 1.25); }}><I n="plus" s={14} /></button>
          <span class="bzoom__sep" />
          <button type="button" title="Reset view: fit all previews and notes (⌘0)" onClick={() => fit(true)}><I n="maximize" s={14} /><span>Fit all</span></button>
          <span class="bzoom__sep" />
          {DEVS.map((dv) => <button type="button" class={active === dv.id ? 'is-on' : ''} title={`Zoom to the ${dv.label} preview`} onClick={() => focusDev(dv.id)}><I n={dv.icon} s={14} /></button>)}
        </div>
      </div>
      <aside class="binspector">
        <div class="bnoteprops" ref={notePropsRef} />
        <Inspector p={p} sel={sel} block={selBlock} onDup={dup} onRemove={remove} activeDev={active} onDev={setActive} />
      </aside>
      {menu && <AddMenu x={menu.x} y={menu.y} onPick={(t) => insert(t, menu.index)} onClose={() => setMenu(null)} />}
    </div>
  );
}
