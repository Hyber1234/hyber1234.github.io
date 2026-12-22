/**
 * Lab (view "lab", /#lab), driven by router.ts.
 *  open('flip'):  from the home page — the panel grows out of the Lab card until it fills the
 *                 screen, while the board inside scales from the card's miniature to "fit all".
 *  open('fade'):  from another view / a direct visit — fades in, already fitted.
 *  close('flip'): back home — shrinks back into the card.  close('fade'): fades out.
 * Visitors pan (drag / trackpad), zoom (wheel, pinch, + / −), jump between sections and open
 * images in the viewer. A signed-in owner gets an Edit button (lab-editor.ts, loaded on demand).
 */
import type { Mode, ViewController } from './router';
import type { LabItem } from '../lib/types';
import { labBounds, renderLab } from '../lib/lab';
import { openLightbox } from './lightbox';

const EASE = 'cubic-bezier(0.65, 0, 0.25, 1)';
const DUR = 760;
const ZMIN = 0.04, ZMAX = 4;
export interface LabView { x: number; y: number; z: number }

/** the public face of the board, shared with the editor */
export interface LabApi {
  panel: HTMLElement; viewport: HTMLElement; world: HTMLElement;
  view: LabView; apply(): void; fit(box?: { x: number; y: number; w: number; h: number }, animate?: boolean): void;
  zoomAt(f: number, cx: number, cy: number): void; toWorld(cx: number, cy: number): { x: number; y: number };
  refresh(items: LabItem[]): void; editing: boolean;
}

import { isLite, onKnobs } from './perf';
export function createLab(onClose: () => void): (ViewController & { api: LabApi }) | null {
  const panel = document.querySelector<HTMLElement>('.lab');
  const card = document.querySelector<HTMLElement>('.lab-card');
  if (!panel) return null;
  const viewport = panel.querySelector<HTMLElement>('.lab__viewport')!;
  const world = panel.querySelector<HTMLElement>('.lab__world')!;
  const logo = panel.querySelector<HTMLElement>('.lab__logo')!;
  const pct = panel.querySelector<HTMLElement>('.lab__pct');
  const sections = panel.querySelector<HTMLElement>('.lab__sections');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let bounds = JSON.parse(panel.dataset.bounds || '{"x":0,"y":0,"w":1200,"h":800}') as { x: number; y: number; w: number; h: number };
  let items: LabItem[] = [];
  const view: LabView = { x: 0, y: 0, z: 1 };
  let open = false;

  /* ---------- home card: a slowly drifting miniature ---------- */
  const cardWorld = card?.querySelector<HTMLElement>('.lab-card__world');
  const drift = card?.querySelector<HTMLElement>('.lab-card__drift');
  let cardZ = 1;
  // the card shows the board tiled like wallpaper and scrolls it in one straight direction forever:
  // drift (x, linear loop of one tile width) > driftY (y, one tile height) > the original board + clones
  const driftY = document.createElement('span');
  driftY.className = 'lab-card__drifty';
  if (drift && cardWorld) { drift.insertBefore(driftY, cardWorld); driftY.appendChild(cardWorld); }
  let clones: HTMLElement[] = [];
  let tileB = { x: 0, y: 0, w: 1, h: 1 };
  let cardBounds: { x: number; y: number; w: number; h: number } = JSON.parse(cardWorld?.dataset.bounds || JSON.stringify(bounds));
  const SPEED = 26; // px / s along the path
  const DIR = { x: -0.94, y: -0.34 }; // up-left, a shallow straight diagonal
  const layoutCard = () => {
    if (!card || !cardWorld || !drift) return;
    const w = card.clientWidth, h = card.clientHeight;
    if (!w || !h) return;
    const b = cardBounds;
    tileB = b;
    const cover = Math.max(w / b.w, h / b.h), contain = Math.min(w / b.w, h / b.h);
    void cover;
    cardZ = contain * 0.86; // the whole board fits on the card; the copies around it fill the rest
    // one tile = the board plus a canvas-like gap, so the copies read as more of the same canvas
    const gap = Math.max(90, Math.min(b.w, b.h) * 0.3);
    const px = (b.w + gap) * cardZ, py = (b.h + gap) * cardZ;
    const ox = -b.x * cardZ + gap * cardZ / 2, oy = -b.y * cardZ + gap * cardZ / 2;
    cardWorld.style.transform = `translate(${ox}px, ${oy}px) scale(${cardZ})`;
    // tiles from one period before the card to one after, so nothing is ever empty while it wraps
    const nx = Math.ceil(w / px) + 1, ny = Math.ceil(h / py) + 1;
    clones.forEach((c) => c.remove());
    clones = [];
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      if ((!i && !j) || clones.length > 40) continue;
      const c = cardWorld.cloneNode(true) as HTMLElement;
      c.classList.add('lab-card__clone');
      c.removeAttribute('data-bounds');
      c.style.transform = `translate(${ox + i * px}px, ${oy + j * py}px) scale(${cardZ})`;
      driftY.appendChild(c);
      clones.push(c);
    }
    // a seamless loop per axis: move exactly one tile, then the next tile is where the first one was
    drift.style.setProperty('--tx', `${(-px).toFixed(2)}px`);
    drift.style.setProperty('--tx-t', `${(px / (SPEED * Math.abs(DIR.x))).toFixed(2)}s`);
    driftY.style.setProperty('--ty', `${(-py).toFixed(2)}px`);
    driftY.style.setProperty('--ty-t', `${(py / (SPEED * Math.abs(DIR.y))).toFixed(2)}s`);
  };
  layoutCard();
  if (card) new ResizeObserver(layoutCard).observe(card);

  /* ---------- view ---------- */
  let lastZ = NaN;
  const paint = () => { world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`; };
  /* the board is a GPU layer only while it moves: once a pan / zoom settles the layer is dropped and
     the browser redraws it sharp at the new scale. (Kept as a layer, it stayed rasterised at its old
     scale and was just shrunk — thin straight lines then vanished completely when zoomed out.) */
  let settleT = 0;
  const moving = () => {
    world.classList.add('is-moving');
    clearTimeout(settleT);
    settleT = window.setTimeout(() => { if (!tween) world.classList.remove('is-moving'); }, 220);
  };
  const apply = () => {
    paint();
    moving();
    if (view.z !== lastZ) {
      lastZ = view.z;
      if (pct) pct.textContent = `${Math.round(view.z * 100)}%`;
      panel.style.setProperty('--z', String(view.z));
    }
    upgradeSoon();
    // the editor's selection box follows every pan / zoom (its handles live in screen space)
    panel.dispatchEvent(new Event('labview'));
  };
  const fitView = (box = bounds, pad = 0.9) => {
    const W = viewport.clientWidth || innerWidth, H = viewport.clientHeight || innerHeight;
    const top = 90, bottom = 80; // room for the logo / close button and the bottom bars
    const availH = Math.max(100, H - top - bottom);
    const z = Math.min(ZMAX, Math.max(ZMIN, Math.min(W / box.w, availH / box.h) * pad));
    return { z, x: (W - box.w * z) / 2 - box.x * z, y: top + (availH - box.h * z) / 2 - box.y * z };
  };
  let tween: Animation | null = null;
  const go = (t: LabView, ms = 560) => {
    tween?.cancel();
    const from = `translate(${view.x}px, ${view.y}px) scale(${view.z})`;
    Object.assign(view, t);
    apply();
    if (!reduce && ms) {
      const a = world.animate([{ transform: from }, { transform: world.style.transform }], { duration: ms, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
      tween = a;
      // the selection box can't follow a CSS animation frame by frame: it hides until it lands
      panel.classList.add('is-tweening');
      const end = () => { if (tween === a) { tween = null; panel.classList.remove('is-tweening'); panel.dispatchEvent(new Event('labview')); moving(); } };
      a.finished.then(end).catch(end);
    }
  };
  const fit = (box?: { x: number; y: number; w: number; h: number }, animate = true) => {
    const t = fitView(box ?? bounds, box ? 0.86 : 0.6);
    // the opening view never starts zoomed in past 100 %: you see the board with room around it
    if (!box && t.z > 1) { const W = viewport.clientWidth || innerWidth, H = viewport.clientHeight || innerHeight, k = 1 / t.z; t.x = W / 2 - (W / 2 - t.x) * k; t.y = (H + 10) / 2 - ((H + 10) / 2 - t.y) * k; t.z = 1; }
    if (animate) go(t); else { Object.assign(view, t); apply(); }
  };
  const zoomAt = (f: number, cx: number, cy: number) => {
    const z = Math.min(ZMAX, Math.max(ZMIN, view.z * f));
    const k = z / view.z;
    view.x = cx - (cx - view.x) * k; view.y = cy - (cy - view.y) * k; view.z = z;
    apply();
  };
  const toWorld = (cx: number, cy: number) => { const r = viewport.getBoundingClientRect(); return { x: (cx - r.left - view.x) / view.z, y: (cy - r.top - view.y) / view.z }; };

  /* sharper images once they're shown larger than their thumbnail */
  let upT = 0;
  const upgradeSoon = () => { clearTimeout(upT); upT = window.setTimeout(upgrade, 180); };
  const upgrade = () => {
    if (!open) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    world.querySelectorAll<HTMLImageElement>('img[data-full]').forEach((im) => {
      const r = im.getBoundingClientRect();
      if (r.width * dpr < 520 || r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight) return;
      const full = im.dataset.full!;
      im.removeAttribute('data-full');
      const hi = new Image();
      hi.onload = () => { im.src = full; };
      hi.src = full;
    });
  };

  /* ---------- sections ---------- */
  const frames = () => items.filter((i) => i.kind === 'frame').sort((a, b) => a.y - b.y || a.x - b.x);
  /* The section strip shows up to five names; the arrows (and ← / → keys) step through the rest.
     The highlight slides to the chosen section and stretches on the way: its leading edge runs
     ahead, the trailing edge catches up. */
  const secbar = panel.querySelector<HTMLElement>('.lab__secbar');
  const secview = panel.querySelector<HTMLElement>('.lab__secview');
  const SEC_VISIBLE = 5;
  let secFirst = 0, secOn = -1;
  const secButtons = () => (sections ? [...sections.querySelectorAll<HTMLButtonElement>('button[data-frame]')] : []);
  const layoutSections = (animate = true) => {
    if (!sections || !secview || !secbar) return;
    const bs = secButtons();
    secbar.hidden = !bs.length;
    if (!bs.length) return;
    const many = bs.length > SEC_VISIBLE;
    secbar.classList.toggle('is-many', many);
    secFirst = Math.max(0, Math.min(secFirst, bs.length - SEC_VISIBLE));
    const first = bs[secFirst], last = bs[Math.min(bs.length, secFirst + SEC_VISIBLE) - 1];
    const off = first.offsetLeft - bs[0].offsetLeft;
    // exactly the visible names: the bar's own 5 px padding is the same on every side
    secview.style.width = `${Math.ceil(last.offsetLeft + last.offsetWidth - first.offsetLeft)}px`;
    sections.style.transition = animate ? '' : 'none';
    sections.style.transform = `translateX(${-off}px)`;
    secview.classList.toggle('has-left', many && secFirst > 0);
    secview.classList.toggle('has-right', many && secFirst + SEC_VISIBLE < bs.length);
    secbar.querySelector<HTMLButtonElement>('[data-dir="-1"]')!.disabled = !(many && secFirst > 0);
    secbar.querySelector<HTMLButtonElement>('[data-dir="1"]')!.disabled = !(many && secFirst + SEC_VISIBLE < bs.length);
  };
  const highlight = (i: number) => {
    const hl = sections?.querySelector<HTMLElement>('.lab__sechl');
    const bs = secButtons();
    if (!hl || !sections) return;
    bs.forEach((x, k) => x.classList.toggle('is-on', k === i));
    if (i < 0 || !bs[i]) { hl.style.opacity = '0'; secOn = -1; return; }
    const b = bs[i], L = b.offsetLeft, R = sections.scrollWidth - (b.offsetLeft + b.offsetWidth);
    const dir = secOn < 0 ? 0 : Math.sign(i - secOn);
    // the edge in the direction of travel moves fast, the other one lags behind: a stretch
    hl.style.transition = dir === 0 ? 'none' : dir > 0
      ? 'left 0.42s cubic-bezier(0.5, 0, 0.2, 1) 0.06s, right 0.3s cubic-bezier(0.3, 0, 0.2, 1), opacity 0.2s'
      : 'left 0.3s cubic-bezier(0.3, 0, 0.2, 1), right 0.42s cubic-bezier(0.5, 0, 0.2, 1) 0.06s, opacity 0.2s';
    hl.style.left = `${L}px`; hl.style.right = `${R}px`; hl.style.opacity = '1';
    secOn = i;
    // keep the chosen one in view
    if (i < secFirst) secFirst = i; else if (i >= secFirst + SEC_VISIBLE) secFirst = i - SEC_VISIBLE + 1;
    layoutSections();
  };
  const goSection = (i: number) => {
    const bs = secButtons(), b = bs[i];
    const f = b && items.find((x) => x.id === b.dataset.frame);
    if (!f) return;
    highlight(i);
    fit({ x: f.x, y: f.y - 36, w: f.w, h: f.h + 36 });
  };
  const buildSections = () => {
    if (!sections) return;
    sections.innerHTML = '<span class="lab__sechl" aria-hidden="true"></span>' + frames().map((f) => `<button type="button" data-frame="${f.id}"></button>`).join('');
    secButtons().forEach((b, i) => { b.textContent = frames()[i].name || 'Section'; });
    secOn = -1;
    requestAnimationFrame(() => layoutSections(false));
  };
  sections?.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button[data-frame]');
    if (b) goSection(secButtons().indexOf(b));
  });
  secbar?.addEventListener('click', (e) => {
    const a = (e.target as Element).closest<HTMLButtonElement>('.lab__secarrow');
    if (!a) return;
    secFirst += Number(a.dataset.dir);
    layoutSections();
  });
  document.fonts?.ready.then(() => layoutSections(false));
  panel.querySelector('.lab__zoom')?.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button[data-zoom]');
    if (!b) return;
    const d = Number(b.dataset.zoom);
    if (!d) { highlight(-1); fit(); return; }
    const r = viewport.getBoundingClientRect();
    const cx = r.width / 2, cy = r.height / 2;
    const z = Math.min(ZMAX, Math.max(ZMIN, view.z * (d > 0 ? 1.5 : 1 / 1.5))), k = z / view.z;
    go({ z, x: cx - (cx - view.x) * k, y: cy - (cy - view.y) * k }, 300);
  });

  /* ---------- pan / pinch / click ---------- */
  const api: LabApi = { panel, viewport, world, view, apply, fit, zoomAt, toWorld, refresh: (l) => setItems(l), editing: false };
  if (import.meta.env.DEV) (window as unknown as { __lab: LabApi }).__lab = api;
  const pointers = new Map<number, { x: number; y: number }>();
  let downAt = { x: 0, y: 0, t: 0 }, moved = false, pinch: { d: number; cx: number; cy: number } | null = null;
  viewport.addEventListener('pointerdown', (e) => {
    if (api.editing) return; // the editor handles its own pointer work
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;
    tween?.cancel();
    viewport.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) { downAt = { x: e.clientX, y: e.clientY, t: performance.now() }; moved = false; }
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; moved = true; }
    panel.classList.add('is-panning');
  });
  viewport.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p || api.editing) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      const r = viewport.getBoundingClientRect();
      view.x += cx - pinch.cx; view.y += cy - pinch.cy;
      zoomAt(d / pinch.d, cx - r.left, cy - r.top);
      pinch = { d, cx, cy };
      return;
    }
    if (!moved && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 5) moved = true;
    if (moved) { view.x += dx; view.y += dy; apply(); }
  });
  const up = (e: PointerEvent) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size) return;
    panel.classList.remove('is-panning');
    if (e.type === 'pointerup' && !moved && performance.now() - downAt.t < 500) click(e);
  };
  viewport.addEventListener('pointerup', up);
  viewport.addEventListener('pointercancel', up);
  /** a click (not a drag): images open in the viewer, videos toggle sound */
  const click = (e: PointerEvent) => {
    const el = document.elementsFromPoint(e.clientX, e.clientY).find((x) => x.closest('.lab-image, .lab-video'))?.closest<HTMLElement>('.lab-it');
    if (!el) return;
    if (el.classList.contains('lab-video')) {
      const v = el.querySelector('video');
      // lite mode: videos wait for a click, and a second one stops them
      if (v && isLite()) { if (v.paused) { v.muted = false; v.play().catch(() => {}); } else v.pause(); return; }
      if (v) { v.muted = !v.muted; v.play().catch(() => {}); }
      return;
    }
    // every image on the board, in reading order within its section
    const imgs = Array.from(world.querySelectorAll<HTMLElement>('.lab-image')).filter((x) => x.querySelector('img'))
      .sort((a, b) => (parseFloat(a.style.top) - parseFloat(b.style.top)) || (parseFloat(a.style.left) - parseFloat(b.style.left)));
    const list = imgs.map((x) => { const im = x.querySelector('img')!; return { src: im.currentSrc || im.src, full: im.dataset.full || im.src, alt: im.alt, from: im as HTMLElement }; });
    openLightbox(list, Math.max(0, imgs.indexOf(el)));
  };
  /* Figma-like wheel zoom: fixed steps (wheel notch 14.2 %, pinch event 5–10.5 %; +75 % on the original 8.1 / 3–6 %), never accelerating; the view eases to the target */
  const WHEEL_STEP = 0.081 * 1.75;
  const pinchStep = (dy: number) => Math.min(0.06, Math.max(0.03, Math.abs(dy) * 0.0122)) * 1.75;
  let zt: { z: number; cx: number; cy: number } | null = null, zRaf = 0;
  const zoomStep = (dir: 1 | -1, cx: number, cy: number, step = 0.04) => {
    const base = zt ? zt.z : view.z;
    zt = { z: Math.min(ZMAX, Math.max(ZMIN, base * (dir > 0 ? 1 + step : 1 / (1 + step)))), cx, cy };
    if (reduce) { zoomAt(zt.z / view.z, cx, cy); zt = null; return; }
    if (!zRaf) zRaf = requestAnimationFrame(zoomTick);
  };
  const zoomTick = () => {
    zRaf = 0;
    if (!zt) return;
    const d = Math.log(zt.z / view.z);
    if (Math.abs(d) < 0.0004) { zoomAt(zt.z / view.z, zt.cx, zt.cy); zt = null; return; }
    zoomAt(Math.exp(d * 0.3), zt.cx, zt.cy);
    zRaf = requestAnimationFrame(zoomTick);
  };


  viewport.addEventListener('wheel', (e) => {
    e.preventDefault();
    tween?.cancel();
    const r = viewport.getBoundingClientRect();
    const cx = e.clientX - r.left, cy = e.clientY - r.top;
    // pinch on a trackpad / ctrl+wheel zooms; a mouse wheel (whole notches) zooms; two-finger scroll pans
    const mouseWheel = e.deltaMode === 1 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY));
    // a mouse-wheel notch = 14.2 %; a pinch event = 5.25–10.5 % by its size (pinches send many small events)
    if (mouseWheel && !e.ctrlKey && e.deltaY) zoomStep(e.deltaY < 0 ? 1 : -1, cx, cy, WHEEL_STEP);
    else if ((e.ctrlKey || e.metaKey) && e.deltaY) zoomStep(e.deltaY < 0 ? 1 : -1, cx, cy, pinchStep(e.deltaY));
    else { zt = null; view.x -= e.deltaX; view.y -= e.deltaY; apply(); }
  }, { passive: false });
  viewport.addEventListener('dblclick', (e) => {
    if (api.editing) return;
    const r = viewport.getBoundingClientRect();
    const cx = e.clientX - r.left, cy = e.clientY - r.top, z = Math.min(ZMAX, view.z * 2), k = z / view.z;
    go({ z, x: cx - (cx - view.x) * k, y: cy - (cy - view.y) * k }, 320);
  });
  window.addEventListener('keydown', (e) => {
    if (!open || api.editing || (e.target as Element).closest?.('input, textarea, [contenteditable="true"]')) return;
    const r = viewport.getBoundingClientRect();
    if (e.key === '+' || e.key === '=') zoomAt(1.25, r.width / 2, r.height / 2);
    else if (e.key === '-') zoomAt(0.8, r.width / 2, r.height / 2);
    else if (e.key === '0') fit();
    // ← / → step through the sections (Shift+← / → still pans)
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.shiftKey && secButtons().length) {
      e.preventDefault();
      const n = secButtons().length;
      goSection(secOn < 0 ? (e.key === 'ArrowRight' ? 0 : n - 1) : Math.max(0, Math.min(n - 1, secOn + (e.key === 'ArrowRight' ? 1 : -1))));
    }
    else if (e.key.startsWith('Arrow')) { const s = e.shiftKey ? 200 : 60; if (e.key === 'ArrowLeft') view.x += s; if (e.key === 'ArrowRight') view.x -= s; if (e.key === 'ArrowUp') view.y += s; if (e.key === 'ArrowDown') view.y -= s; apply(); }
  });
  panel.querySelector('.lab__close')?.addEventListener('click', () => onClose());
  window.addEventListener('resize', () => { if (open && !api.editing) fit(undefined, false); });

  /* ---------- content ---------- */
  /** re-render the home card's miniature from the board as it is now (published or being edited) */
  let lastSample = '', sampleT = 0;
  const resampleCard = (list: LabItem[]) => {
    if (!cardWorld) return;
    const key = JSON.stringify(list);
    if (key === lastSample) return;
    const first = !lastSample;
    lastSample = key;
    cardBounds = labBounds(list.length ? list : [{ id: '_', kind: 'rect', x: 0, y: 0, w: 1200, h: 800 }]);
    if (!(first && cardWorld.childElementCount)) { // the build already rendered the published board
      cardWorld.innerHTML = renderLab(list, { thumbs: true });
      cardWorld.dataset.bounds = JSON.stringify(cardBounds);
    }
    layoutCard();
  };
  const setItems = (list: LabItem[]) => {
    items = list;
    bounds = labBounds(list.length ? list : [{ id: '_', kind: 'rect', x: 0, y: 0, w: 1200, h: 800 }]);
    buildSections();
    // edits can arrive every frame while dragging: resample the card once they settle
    clearTimeout(sampleT);
    if (!lastSample) resampleCard(list); else sampleT = window.setTimeout(() => resampleCard(items), 300);
  };
  // the board as built (the editor may swap in a draft)
  try { setItems(JSON.parse(document.getElementById('lab-data')?.textContent || '{"items":[]}').items); } catch { setItems([]); }

  /* ---------- open / close ---------- */
  const placeLogo = () => {
    const h = document.querySelector<HTMLElement>('.header__logo');
    if (!h) return;
    const r = h.getBoundingClientRect();
    Object.assign(logo.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  };
  /** re-set the board's transform so the browser paints it (it sometimes skips a board that was hidden) */
  const repaint = () => { world.style.transform = 'none'; void world.offsetWidth; apply(); };
  /** the board's videos get their files when the board is about to open (see project-media.ts) */
  const wakeBoard = () => world.querySelectorAll<HTMLVideoElement>('video[data-hold-src]').forEach((v) => { v.src = v.dataset.holdSrc!; delete v.dataset.holdSrc; });
  for (const type of ['pointerenter', 'pointerdown', 'focus'] as const) card?.addEventListener(type, wakeBoard, { once: true, passive: true });
  const playVideos = (on: boolean) => world.querySelectorAll('video').forEach((v) => (on && !isLite() ? v.play().catch(() => {}) : v.pause()));
  onKnobs(() => { if (open) playVideos(true); });
  let anims: Animation[] = [];
  const settle = () => { anims.forEach((a) => a.cancel()); anims = []; };
  /** the tile closest to the card's centre: the board flies out of / back into that one */
  const nearestTile = (c: DOMRect) => {
    const cx = c.left + c.width / 2, cy = c.top + c.height / 2;
    let best = cardWorld!.getBoundingClientRect(), bd = Infinity;
    for (const t of [cardWorld!, ...clones]) {
      const r = t.getBoundingClientRect(), d = Math.hypot(r.left + (tileB.x + tileB.w / 2) * cardZ - cx, r.top + (tileB.y + tileB.h / 2) * cardZ - cy);
      if (d < bd) { bd = d; best = r; }
    }
    return best;
  };
  const cardBox = () => {
    const c = card!.getBoundingClientRect();
    const R = parseFloat(getComputedStyle(card!).borderTopLeftRadius) || 22;
    return { clip: `inset(${c.top}px ${innerWidth - c.right}px ${innerHeight - c.bottom}px ${c.left}px round ${R}px)`, origin: nearestTile(c) };
  };

  const show = (mode: Mode) => {
    if (open) return;
    open = true;
    wakeBoard();
    settle();
    placeLogo();
    panel.removeAttribute('inert');
    panel.setAttribute('aria-hidden', 'false');
    panel.classList.add('is-open');
    layoutSections(false);
    fit(undefined, false);
    const flip = mode === 'flip' && card && cardWorld && !reduce;
    if (flip) {
      const g = cardBox();
      panel.classList.add('is-animating');
      card!.style.visibility = 'hidden';
      const end = world.style.transform;
      anims = [
        panel.animate([{ clipPath: g.clip }, { clipPath: 'inset(0px 0px 0px 0px round 0px)' }], { duration: DUR, easing: EASE }),
        world.animate([{ transform: `translate(${g.origin.left}px, ${g.origin.top}px) scale(${cardZ})` }, { transform: end }], { duration: DUR, easing: EASE }),
      ];
      anims[0].finished.then(() => { panel.classList.remove('is-animating'); card!.style.visibility = ''; settle(); repaint(); upgrade(); }).catch(() => {});
    } else {
      anims = [panel.animate([{ opacity: 0 }, { opacity: 1 }], { duration: reduce ? 1 : 320, easing: 'ease' })];
      requestAnimationFrame(repaint);
      setTimeout(() => { repaint(); upgrade(); }, 350);
    }
    playVideos(true);
    requestAnimationFrame(() => panel.querySelector<HTMLElement>('.lab__close')?.focus({ preventScroll: true }));
  };
  const hide = (mode: Mode) => {
    if (!open) return;
    open = false;
    settle();
    zt = null;
    playVideos(false);
    const done = () => {
      panel.classList.remove('is-open', 'is-animating');
      panel.setAttribute('inert', '');
      panel.setAttribute('aria-hidden', 'true');
      if (card) card.style.visibility = '';
      settle();
    };
    if (mode === 'flip' && card && cardWorld && !reduce) {
      panel.classList.add('is-animating');
      card.style.visibility = 'hidden';
      const g = cardBox();
      anims = [
        panel.animate([{ clipPath: 'inset(0px 0px 0px 0px round 0px)' }, { clipPath: g.clip }], { duration: DUR * 0.85, easing: EASE, fill: 'forwards' }),
        world.animate([{ transform: world.style.transform }, { transform: `translate(${g.origin.left}px, ${g.origin.top}px) scale(${cardZ})` }], { duration: DUR * 0.85, easing: EASE, fill: 'forwards' }),
      ];
      anims[0].finished.then(done).catch(done);
    } else {
      anims = [panel.animate([{ opacity: 1 }, { opacity: 0 }], { duration: reduce ? 1 : 260, easing: 'ease', fill: 'forwards' })];
      anims[0].finished.then(done).catch(done);
    }
  };

  // the owner (signed in to the CMS in this browser) can edit the board right here.
  // The Edit button used to vanish whenever the CMS sign-in wasn't visible to this tab: "Keep me signed in"
  // off (the session lives only in the CMS tab), or the token expired (the CMS signs out on a 401).
  // Now: a live session starts the editor; the owner marker alone shows Edit leading to sign-in;
  // signing in from another tab starts the editor here without a reload.
  const hasSession = () => { try { return !!(localStorage.getItem('cms-session') || sessionStorage.getItem('cms-session')); } catch { return false; } };
  const isOwner = () => { try { return !!localStorage.getItem('cms-owner'); } catch { return false; } };
  let editor: 'none' | 'starting' | 'live' = 'none';
  let signInBtn: HTMLAnchorElement | null = null;
  const startEditor = () => {
    if (editor !== 'none') return;
    editor = 'starting';
    signInBtn?.remove(); signInBtn = null;
    import('./lab-editor').then((m) => m.initLabEditor(api)).then(() => {
      editor = 'live';
      if (new URLSearchParams(location.search).get('edit') === 'lab') {
        history.replaceState(history.state, '', location.pathname + location.hash);
        const tryOpen = () => { const b = panel.querySelector<HTMLButtonElement>('.labx-edit'); if (open && b) b.click(); else if (!open) setTimeout(tryOpen, 300); };
        setTimeout(tryOpen, 900);
      }
    }).catch((e) => { editor = 'none'; console.error('[lab] editor failed to start', e); });
  };
  const offerSignIn = () => {
    if (signInBtn || editor !== 'none') return;
    signInBtn = document.createElement('a');
    signInBtn.className = 'labx-edit lab__chrome';
    signInBtn.href = '/admin/?return=lab';
    signInBtn.title = 'Your CMS sign-in isn’t active in this tab — sign in to edit';
    signInBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/><path d="m15 5 4 4"/></svg><span>Edit</span><i class="labx-dot labx-dot--signin"></i>';
    panel.append(signInBtn);
  };
  if (hasSession()) {
    // sessions from before the marker existed: remember the owner from now on
    try { if (!isOwner()) localStorage.setItem('cms-owner', JSON.parse(localStorage.getItem('cms-session') || sessionStorage.getItem('cms-session') || '{}').login || 'owner'); } catch { /* private mode */ }
    startEditor();
  } else if (isOwner()) offerSignIn();
  window.addEventListener('storage', (e) => {
    if (e.key === 'cms-session' && e.newValue) startEditor();
    else if (e.key === 'cms-owner' && e.newValue && !hasSession()) offerSignIn();
  });

  return { open: show, close: hide, isOpen: () => open, api };
}
