/**
 * Project page builder canvas: Desktop, Tablet and Phone previews side by side on a free
 * pan / zoom canvas, all rendering the same content live. Blocks are selected, edited inline,
 * and dragged with a live placement preview (the real layout reflows while you drag, in all
 * three previews), so the drop result is exactly what you saw.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useStore, state, updateProject, undo, redo, toast } from '../store';
import type { Block, BlockType, Project, Site } from '../../lib/types';
import { renderArticle, renderBlock, esc } from '../../lib/render';
import { I } from '../ui';
import { META, newBlock, blockLabel, blockKind } from '../blocks-def';
import { setPath, getPath } from '../blocks-ui';
import { frameDoc } from '../frame';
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
const LABEL_H = 56;
const ZMIN = 0.08, ZMAX = 2;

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
const SVG = (d: string) => `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const OV_ICONS: Record<string, string> = {
  up: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>', down: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  hide: '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/>',
  show: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  del: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  grip: '<circle cx="9" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="19" r="1"/>',
  bold: '<path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"/>',
  italic: '<line x1="19" x2="10" y1="4" y2="4"/><line x1="14" x2="5" y1="20" y2="20"/><line x1="15" x2="9" y1="4" y2="20"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  mark: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
};
const publishedList = (p: Project) => state.draft!.projects.filter((x) => x.status === 'published' || x.slug === p.slug);
const sanitizeRich = (h: string) => h.replace(/<(?!\/?(b|strong|i|em|a|br|p|ul|ol|li|mark)\b)[^>]*>/gi, '').replace(/\s(style|class)="[^"]*"/gi, '');
/** is the block shown at this device (site CSS: "desktop" = ≥640px, "phone" = <640px) */
export const visibleOn = (b: Block, d: Dev) => !b.common.hidden && (b.common.show === 'all' || (b.common.show === 'phone' ? d === 'phone' : d !== 'phone'));

/* ------------------------------------------------------------------ one device preview */
function DeviceFrame({ dev, site, active, height, onDoc, onFocus }: { dev: (typeof DEVS)[number]; site: Site; active: boolean; height: number; onDoc: (d: Dev, doc: Document, el: HTMLIFrameElement) => void; onFocus: (d: Dev) => void }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const key = `${site.appearance.accent}|${site.appearance.bodyFont}|${site.appearance.headingFont}|${site.appearance.palette.join()}`;
  useLayoutEffect(() => {
    const f = ref.current!;
    const load = () => onDoc(dev.id, f.contentDocument!, f);
    f.addEventListener('load', load);
    f.srcdoc = frameDoc(site);
    return () => f.removeEventListener('load', load);
  }, [key]);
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
  const s = useStore();
  const [sel, setSel] = useState<string | null>(p.blocks[0]?.id ?? null);
  const [active, setActive] = useState<Dev>('desktop');
  const [menu, setMenu] = useState<{ index: number; x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<{ id: string; pos: 'top' | 'bottom' } | null>(null);
  const [heights, setHeights] = useState<Record<Dev, number>>({ desktop: 1200, tablet: 1600, phone: 2400 });
  const [docVer, setDocVer] = useState(0);
  const [zoomPct, setZoomPct] = useState(30);
  const [spaceDown, setSpaceDown] = useState(false);
  const [, setRerender] = useState(0);
  const canvasRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const docs = useRef<Partial<Record<Dev, Document>>>({});
  const frames = useRef<Partial<Record<Dev, HTMLIFrameElement>>>({});
  const view = useRef({ x: PAD, y: PAD, z: 0.3 });
  const fitted = useRef(false);
  const editingDev = useRef<Dev | null>(null);
  const dragging = useRef(false);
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
  const toggleHide = (id: string) => editBlocks((bs) => { const b = bs.find((x) => x.id === id); if (b) b.common.hidden = !b.common.hidden; });
  const insert = (type: BlockType, at: number) => { const b = newBlock(type); editBlocks((bs) => { bs.splice(at, 0, b); }); setSel(b.id); setMenu(null); };
  const openMenuAt = (index: number, x: number, y: number) => setMenu({ index, x: Math.min(x, innerWidth - 500), y: Math.min(y, innerHeight - 420) });

  /* ================================================================ pan & zoom */
  const apply = () => {
    const v = view.current, w = worldRef.current;
    if (!w) return;
    w.style.transform = `translate3d(${v.x}px, ${v.y}px, 0) scale(${v.z})`;
    const inv = Math.min(4, 1 / v.z);
    w.style.setProperty('--inv', String(inv));
    // overlays inside the previews stay a usable size at any zoom
    for (const d of Object.values(docs.current)) d?.documentElement.style.setProperty('--ovs', String(Math.min(3, Math.max(1, 1 / v.z))));
    setZoomPct(Math.round(v.z * 100));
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
  const fit = () => {
    const c = canvasRef.current;
    if (!c) return;
    const { w } = worldSize();
    const z = Math.min(1, Math.max(ZMIN, (c.clientWidth - PAD * 2) / w));
    view.current = { x: (c.clientWidth - w * z) / 2, y: PAD, z };
    apply();
  };
  const focusDev = (d: Dev) => {
    const c = canvasRef.current;
    if (!c) return;
    let x = 0;
    for (const dv of DEVS) { if (dv.id === d) break; x += dv.w + GAP; }
    const w = DEVS.find((dv) => dv.id === d)!.w;
    const z = Math.min(1, Math.max(ZMIN, (c.clientWidth - PAD * 2) / w));
    view.current = { x: (c.clientWidth - w * z) / 2 - x * z, y: PAD - 0, z };
    setActive(d);
    apply();
  };
  const actualSize = () => {
    const c = canvasRef.current!.getBoundingClientRect();
    zoomAt(c.left + c.width / 2, c.top + c.height / 3, 1 / view.current.z);
  };
  useLayoutEffect(() => { apply(); }, []);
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

  /** wheel: pinch / ctrl+wheel / mouse wheel → zoom at cursor; trackpad two-finger scroll → pan */
  const onWheelAt = (e: { deltaX: number; deltaY: number; deltaMode: number; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }, cx: number, cy: number) => {
    const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 600 : 1;
    let dx = e.deltaX * k, dy = e.deltaY * k;
    const mouseWheel = e.deltaMode === 1 || (dx === 0 && Math.abs(dy) >= 40 && Number.isInteger(e.deltaY));
    if (e.shiftKey && mouseWheel) { pan(-dy, 0); return; }
    if (e.ctrlKey || e.metaKey || mouseWheel) {
      dy = Math.max(-120, Math.min(120, dy));
      zoomAt(cx, cy, Math.exp(-dy * (e.ctrlKey && !mouseWheel ? 0.012 : 0.0018)));
      return;
    }
    pan(-dx, -dy);
  };
  useEffect(() => {
    const c = canvasRef.current!;
    const wheel = (e: WheelEvent) => { e.preventDefault(); onWheelAt(e, e.clientX, e.clientY); };
    c.addEventListener('wheel', wheel, { passive: false });
    return () => c.removeEventListener('wheel', wheel);
  }, [heights]);

  /** drag-to-pan using screen coordinates (works for drags that start inside a preview too) */
  const startPan = (e: PointerEvent, target: Element) => {
    e.preventDefault();
    let lx = e.screenX, ly = e.screenY;
    target.setPointerCapture?.(e.pointerId);
    canvasRef.current?.classList.add('is-panning');
    const mv = (ev: PointerEvent) => { pan(ev.screenX - lx, ev.screenY - ly); lx = ev.screenX; ly = ev.screenY; };
    const up = () => {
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
    if (t.closest('.bzoom')) return;
    // empty canvas, the gaps between previews and the preview labels pan; middle button pans anywhere
    if (e.button === 1 || (e.button === 0 && (spaceDown || t === canvasRef.current || t === worldRef.current || t.closest('.bdev__label') || t.classList.contains('bdev') || t.classList.contains('bshield')))) {
      setMenu(null);
      startPan(e, t.closest('.bshield') ?? canvasRef.current!);
    }
  };
  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (e.code === 'Space' && !e.repeat) { e.preventDefault(); setSpaceDown(true); }
      if ((e.metaKey || e.ctrlKey) && e.key === '0') { e.preventDefault(); fit(); }
      if ((e.metaKey || e.ctrlKey) && (e.key === '=' || e.key === '+')) { e.preventDefault(); const c = canvasRef.current!.getBoundingClientRect(); zoomAt(c.left + c.width / 2, c.top + c.height / 2, 1.25); }
      if ((e.metaKey || e.ctrlKey) && e.key === '-') { e.preventDefault(); const c = canvasRef.current!.getBoundingClientRect(); zoomAt(c.left + c.width / 2, c.top + c.height / 2, 0.8); }
      if (e.shiftKey && e.key === '!') { e.preventDefault(); fit(); }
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
  const html = useMemo(() => renderArticle(p, publishedList(p), {
    blockHtml: (b) => (b.common.hidden ? renderBlock({ ...b, common: { ...b.common, hidden: false } } as Block).replace('class="blk ', 'class="cms-hidden-ph blk ') : renderBlock(b)),
  }), [p, s.uploads]);

  const ratioOf = (d: Dev) => { const f = frames.current[d]; if (!f) return { r: 1, rect: new DOMRect() }; const rect = f.getBoundingClientRect(); return { r: rect.width / (f.offsetWidth || 1), rect }; };

  const paint = () => {
    if (dragging.current) return;
    for (const dv of DEVS) {
      const doc = docs.current[dv.id];
      if (!doc || editingDev.current === dv.id) continue;
      const root = doc.getElementById('root');
      if (!root) continue;
      if (root.dataset.html !== html) {
        root.innerHTML = `<article class="pp cms-editing">${html}</article>`;
        root.dataset.html = html;
        root.querySelector('.pp-hero')?.setAttribute('data-pseudo', 'hero');
        root.querySelector('.pp-overview')?.setAttribute('data-pseudo', 'overview');
        root.querySelector('.pp-next')?.setAttribute('data-pseudo', 'next');
        root.querySelectorAll('a').forEach((a) => a.addEventListener('click', (e) => e.preventDefault()));
      }
      decorate(doc, dv.id);
    }
  };
  const paintRef = useRef(paint); paintRef.current = paint;
  useEffect(() => { paint(); });

  const onDoc = (d: Dev, doc: Document, el: HTMLIFrameElement) => {
    docs.current[d] = doc;
    frames.current[d] = el;
    const root = doc.getElementById('root')!;
    root.dataset.html = '';
    const ro = new ResizeObserver(() => {
      const h = Math.max(400, root.scrollHeight + 40);
      setHeights((hs) => (Math.abs(hs[d] - h) > 2 ? { ...hs, [d]: h } : hs));
    });
    ro.observe(root);
    let t = 0;
    doc.addEventListener('load', () => { clearTimeout(t); t = window.setTimeout(() => paintRef.current(), 80); }, true);
    bindDoc(d, doc);
    apply();
    setDocVer((v) => v + 1);
  };

  /** interactions inside one preview */
  const bindDoc = (d: Dev, doc: Document) => {
    doc.addEventListener('pointerdown', (e) => {
      if (e.button === 1) { startPan(e, doc.documentElement); return; }
      if (activeRef.current !== d) setActive(d);
    }, true);
    doc.addEventListener('click', (e) => {
      const t = e.target as Element;
      if (t.closest('.ov')) return;
      const blk = t.closest<HTMLElement>('[data-block]');
      const ps = t.closest<HTMLElement>('[data-pseudo]');
      if (blk) { if (selRef.current !== blk.dataset.block) setSel(blk.dataset.block!); }
      else if (ps) setSel(ps.dataset.pseudo!);
      else setSel(null);
      setMenu(null);
    });
    doc.addEventListener('keydown', (e) => onKeyRef.current(e));
    doc.addEventListener('wheel', (e) => {
      const t = e.target as Element;
      // a horizontally scrolling carousel keeps its own sideways swipes
      if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) && t.closest?.('.blk-car__track')) return;
      e.preventDefault();
      const { r, rect } = ratioOf(d);
      onWheelAtRef.current(e, rect.left + e.clientX * r, rect.top + e.clientY * r);
    }, { passive: false });
    doc.addEventListener('mouseover', (ev) => {
      if (dragging.current) return;
      const t = ev.target as Element;
      const id = t.closest?.<HTMLElement>('[data-block]')?.dataset.block ?? t.closest?.<HTMLElement>('[data-grip]')?.dataset.grip;
      doc.querySelectorAll<HTMLElement>('.ov-grip').forEach((g) => g.classList.toggle('is-hover', g.dataset.grip === id));
    });
    doc.addEventListener('selectionchange', () => { const s2 = doc.getSelection(); if (!s2 || s2.isCollapsed) doc.querySelectorAll('.ov-rich').forEach((x) => x.remove()); });
  };
  const onWheelAtRef = useRef(onWheelAt); onWheelAtRef.current = onWheelAt;

  /** selection outline, toolbar, insert points, drag handles and inline editing in one preview */
  const decorate = (doc: Document, d: Dev) => {
    const root = doc.getElementById('root')!;
    root.querySelectorAll('.ov').forEach((e) => e.remove());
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
    for (const pt of points) {
      const ins = doc.createElement('div');
      ins.className = 'ov ov-ins';
      ins.style.top = `${pt.y}px`;
      ins.innerHTML = `<i></i><button type="button" title="Add a block here">${SVG(OV_ICONS.plus)}</button><i></i>`;
      ins.querySelector('button')!.addEventListener('click', (e) => {
        e.stopPropagation();
        const { r, rect } = ratioOf(d);
        const br = (e.currentTarget as HTMLElement).getBoundingClientRect();
        openMenuAt(pt.index, rect.left + (br.left + br.width / 2) * r - 243, rect.top + br.bottom * r + 8);
      });
      root.append(ins);
    }
    // a drag handle beside every block (shown on hover / for the selected block)
    els.forEach((el) => {
      const er = el.getBoundingClientRect();
      const g = doc.createElement('button');
      g.type = 'button';
      g.className = 'ov ov-grip' + (el.dataset.block === sid ? ' is-hot' : '');
      g.dataset.grip = el.dataset.block!;
      g.title = 'Drag to move this block';
      g.setAttribute('aria-label', 'Drag to move this block');
      g.style.top = `${er.top - rr.top + Math.max(4, Math.min(er.height / 2 - 15, 40))}px`;
      g.style.left = `${Math.max(2, er.left - rr.left - 34)}px`;
      g.innerHTML = SVG(OV_ICONS.grip);
      g.addEventListener('pointerdown', (e) => startDrag(d, el.dataset.block!, e));
      g.addEventListener('click', (e) => e.stopPropagation());
      root.append(g);
    });
    if (!target) return;
    target.classList.add('is-sel');
    const r = target.getBoundingClientRect();
    if (target.dataset.block) {
      const b = pRef.current.blocks.find((x) => x.id === sid);
      if (!b) return;
      if (isActive) {
        const bar = doc.createElement('div');
        bar.className = 'ov ov-bar';
        bar.style.top = `${Math.max(0, r.top - rr.top - 34)}px`;
        bar.style.left = `${r.left - rr.left + 12}px`;
        const i = idx(b.id);
        bar.innerHTML = `<button type="button" data-act="drag" class="drag" title="Drag to move">${SVG(OV_ICONS.grip)}</button><b>${esc(META[b.type].label)}</b>` + [['up', 'Move up (⌘↑)', i === 0], ['down', 'Move down (⌘↓)', i === pRef.current.blocks.length - 1], ['copy', 'Duplicate (⌘D)'], [b.common.hidden ? 'show' : 'hide', b.common.hidden ? 'Show on the site' : 'Hide from the site'], ['del', 'Delete (⌫)']]
          .map(([k, t, dis]) => `<button type="button" data-act="${k}" title="${t}"${dis ? ' disabled style="opacity:.35"' : ''}${k === 'del' ? ' class="danger"' : ''}>${SVG(OV_ICONS[k as string])}</button>`).join('');
        bar.querySelector<HTMLElement>('[data-act="drag"]')!.addEventListener('pointerdown', (e) => startDrag(d, b.id, e));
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
          el.addEventListener('focus', () => { editingDev.current = d; });
          el.addEventListener('blur', () => { editingDev.current = null; requestAnimationFrame(() => { root.dataset.html = ''; setRerender((x) => x + 1); }); });
          el.addEventListener('input', () => {
            const v = isRich ? sanitizeRich(el.innerHTML) : el.innerText.replace(/\n+$/, '');
            updateProject(pRef.current.slug, (x) => { const bb = x.blocks.find((q) => q.id === b.id); if (bb) setPath(bb as unknown as Record<string, unknown>, real, v); }, `${b.id}.${real}`);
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

  /* ================================================================ drag with live placement preview */
  const startDrag = (d: Dev, id: string, e: PointerEvent) => {
    const doc = docs.current[d];
    if (!doc || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const root = doc.getElementById('root')!;
    const art = root.querySelector<HTMLElement>('.pp');
    const src = art?.querySelector<HTMLElement>(`:scope > [data-block="${id}"]`);
    if (!art || !src) return;
    const handle = e.currentTarget as HTMLElement;
    handle.setPointerCapture(e.pointerId);
    dragging.current = true;
    const blk = pRef.current.blocks.find((b) => b.id === id)!;
    const allDocs = DEVS.map((dv) => docs.current[dv.id]).filter(Boolean) as Document[];
    for (const dd of allDocs) {
      dd.body.classList.add('cms-drag-on');
      dd.querySelector(`.pp > [data-block="${id}"]`)?.classList.add('cms-dragging');
    }
    // floating chip that follows the pointer
    const chip = doc.createElement('div');
    chip.className = 'ov ov-dragchip';
    chip.innerHTML = `${SVG(OV_ICONS.grip)}<span>${esc(blockLabel(blk))}</span>`;
    root.append(chip);
    const { r: r0, rect: f0 } = ratioOf(d);
    let screenY = f0.top + e.clientY * r0, screenX = f0.left + e.clientX * r0, raf = 0;
    const startOrder = Array.from(art.querySelectorAll<HTMLElement>(':scope > [data-block]')).map((el) => el.dataset.block!);
    /** move the block (in every preview) so the layout shows exactly where it will land */
    const reorder = (y: number) => {
      const others = Array.from(art.querySelectorAll<HTMLElement>(':scope > [data-block]')).filter((el) => el !== src && el.offsetParent !== null);
      let i = 0;
      for (const el of others) { const r = el.getBoundingClientRect(); if (y > r.top + r.height / 2) i++; }
      const before = others[i] ?? null;
      const wantBefore = before ? before.dataset.block! : null;
      const cur = (() => { let n = src.nextElementSibling as HTMLElement | null; while (n && (!n.dataset.block || n.offsetParent === null)) n = n.nextElementSibling as HTMLElement | null; return n?.dataset.block ?? null; })();
      if (cur === wantBefore) return;
      for (const dd of allDocs) {
        const a = dd.querySelector<HTMLElement>('.pp');
        const me = a?.querySelector<HTMLElement>(`:scope > [data-block="${id}"]`);
        if (!a || !me) continue;
        const ref = wantBefore ? a.querySelector<HTMLElement>(`:scope > [data-block="${wantBefore}"]`) : (Array.from(a.querySelectorAll<HTMLElement>(':scope > [data-block]')).pop()?.nextElementSibling ?? null);
        if (ref === me) continue;
        a.insertBefore(me, wantBefore ? ref : (ref as HTMLElement | null));
      }
    };
    const place = () => {
      const { r, rect } = ratioOf(d);
      const y = (screenY - rect.top) / r, x = (screenX - rect.left) / r;
      const rt = root.getBoundingClientRect();
      chip.style.top = `${y - rt.top + 14}px`;
      chip.style.left = `${x - rt.left + 14}px`;
      reorder(y);
    };
    // pan the canvas while the pointer rests near its edges
    const tick = () => {
      const c = canvasRef.current?.getBoundingClientRect();
      if (c) {
        const edge = 60;
        const vy = screenY < c.top + edge ? (c.top + edge - screenY) / 3 : screenY > c.bottom - edge ? -(screenY - c.bottom + edge) / 3 : 0;
        const vx = screenX < c.left + edge ? (c.left + edge - screenX) / 3 : screenX > c.right - edge ? -(screenX - c.right + edge) / 3 : 0;
        if (vx || vy) { pan(vx, vy); place(); }
      }
      raf = requestAnimationFrame(tick);
    };
    const finish = (commit: boolean) => {
      cancelAnimationFrame(raf);
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onCancel);
      doc.removeEventListener('keydown', onEsc, true);
      chip.remove();
      const order = Array.from(art.querySelectorAll<HTMLElement>(':scope > [data-block]')).map((el) => el.dataset.block!);
      for (const dd of allDocs) { dd.body.classList.remove('cms-drag-on'); dd.querySelector('.cms-dragging')?.classList.remove('cms-dragging'); }
      dragging.current = false;
      setSel(id);
      const changed = order.join() !== startOrder.join();
      if (commit && changed) {
        // commit exactly the order the previews show
        editBlocks((bs) => { bs.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)); });
        toast(`Moved “${blockLabel(blk)}”.`, 'ok', { label: 'Undo', run: undo });
      } else {
        for (const dv of DEVS) { const r = docs.current[dv.id]?.getElementById('root'); if (r) r.dataset.html = ''; }
        paintRef.current();
      }
    };
    const onMove = (ev: PointerEvent) => { const { r, rect } = ratioOf(d); screenY = rect.top + ev.clientY * r; screenX = rect.left + ev.clientX * r; place(); };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    const onEsc = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.stopPropagation(); ev.preventDefault(); finish(false); } };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onCancel);
    doc.addEventListener('keydown', onEsc, true);
    place();
    raf = requestAnimationFrame(tick);
  };

  /* ================================================================ keyboard */
  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    const mod = e.metaKey || e.ctrlKey;
    const id = selRef.current;
    const isBlock = !!id && pRef.current.blocks.some((b) => b.id === id);
    if (e.key === '/' && !mod) { e.preventDefault(); const i = isBlock ? idx(id!) + 1 : pRef.current.blocks.length; openMenuAt(i, innerWidth / 2 - 243, 140); return; }
    if (e.key === 'Escape') { setSel(null); setMenu(null); return; }
    if (mod && e.key.toLowerCase() === 'v') { try { const b = JSON.parse(localStorage.getItem(CLIP_KEY) || 'null'); if (b?.type) { b.id = newId(); const at = isBlock ? idx(id!) + 1 : pRef.current.blocks.length; editBlocks((bs) => { bs.splice(at, 0, b); }); setSel(b.id); toast('Block pasted.'); e.preventDefault(); } } catch { /* empty */ } return; }
    if (mod && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (!isBlock) return;
    if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); dup(id!); }
    else if (mod && e.key === 'ArrowUp') { e.preventDefault(); move(id!, -1); }
    else if (mod && e.key === 'ArrowDown') { e.preventDefault(); move(id!, 1); }
    else if (mod && e.key.toLowerCase() === 'c') { const b = pRef.current.blocks.find((x) => x.id === id); localStorage.setItem(CLIP_KEY, JSON.stringify(b)); toast('Block copied — paste it with ⌘V, also in another project.', 'info'); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(id!); }
  };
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
          {p.display.sections.overview && <OutlineItem icon="file-text" title="Overview" kind="Statement + facts" locked sel={sel === 'overview'} onClick={() => setSel('overview')} />}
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
          {p.display.sections.next && <OutlineItem icon="arrow-right" title="Next project" kind={p.display.next === 'auto' ? 'Automatic' : 'Chosen'} locked sel={sel === 'next'} onClick={() => setSel('next')} />}
        </div>
        <button type="button" class="add-block" onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); openMenuAt(selBlock ? idx(selBlock.id) + 1 : blocks.length, r.right + 12, r.top - 100); }}><I n="plus" s={14} />Add block</button>
        <div class="grow" />
        <div class="card" style={{ padding: '12px', gap: '6px', background: '#ffffff06' }}>
          <b style={{ fontSize: '12px' }}>Canvas</b>
          <span class="small faint" style={{ lineHeight: 1.7 }}>Drag empty space to pan · wheel or pinch to zoom · <span class="kbd">Space</span> + drag pans anywhere · <span class="kbd">⌘0</span> fit<br /><span class="kbd">/</span> add block · <span class="kbd">⌘D</span> duplicate · <span class="kbd">⌫</span> delete</span>
        </div>
      </aside>
      <div class={`bcanvas ${spaceDown ? 'is-space' : ''}`} ref={canvasRef} onPointerDown={onCanvasDown as never}>
        <div class="bworld" ref={worldRef} style={{ width: `${worldW}px`, gap: `${GAP}px` }}>
          {DEVS.map((dv) => (
            <DeviceFrame key={dv.id} dev={dv} site={s.draft!.site} active={active === dv.id} height={heights[dv.id]} onDoc={onDoc} onFocus={focusDev} />
          ))}
        </div>
        {spaceDown && <div class="bshield" />}
        <div class="bzoom" role="toolbar" aria-label="Canvas zoom">
          <button type="button" title="Zoom out (⌘−)" onClick={() => { const c = canvasRef.current!.getBoundingClientRect(); zoomAt(c.left + c.width / 2, c.top + c.height / 2, 0.8); }}><I n="minus" s={14} /></button>
          <button type="button" class="bzoom__pct" title="Zoom to 100%" onClick={actualSize}>{zoomPct}%</button>
          <button type="button" title="Zoom in (⌘+)" onClick={() => { const c = canvasRef.current!.getBoundingClientRect(); zoomAt(c.left + c.width / 2, c.top + c.height / 2, 1.25); }}><I n="plus" s={14} /></button>
          <span class="bzoom__sep" />
          <button type="button" title="Reset view: fit all previews (⌘0)" onClick={fit}><I n="maximize" s={14} /><span>Fit all</span></button>
          <span class="bzoom__sep" />
          {DEVS.map((dv) => <button type="button" class={active === dv.id ? 'is-on' : ''} title={`Zoom to the ${dv.label} preview`} onClick={() => focusDev(dv.id)}><I n={dv.icon} s={14} /></button>)}
        </div>
      </div>
      <aside class="binspector">
        <Inspector p={p} sel={sel} block={selBlock} onDup={dup} onRemove={remove} activeDev={active} />
      </aside>
      {menu && <AddMenu x={menu.x} y={menu.y} onPick={(t) => insert(t, menu.index)} onClose={() => setMenu(null)} />}
    </div>
  );
}
