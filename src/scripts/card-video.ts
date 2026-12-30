/**
 * Project cards: a hover video preview (desktop only).
 *
 * When the cursor enters a card with a `data-video`, the cover dissolves into the video through a
 * halftone field: a grid of dots (like the background shader's halftone) that grow from the exact
 * point where the cursor came in, with a slightly organic edge, until they cover the thumbnail.
 * Leaving dissolves it back out from the exit point; clicking dissolves it out quickly from the
 * click point first, then hands over to the normal card → project flight (which starts from the
 * now plain cover, so nothing snaps).
 *
 * Every cell keeps its own coverage (0–1) and a wave only ever pushes it one way (in: up, out:
 * down), so switching direction half-way never jumps. One video plays at a time; videos are only
 * created on hover, paused when the cursor leaves and released a while later.
 */
import { isLite } from './perf';
const CELL = 9; // css px per halftone cell
const BAND = 150; // css px: how wide the dissolving edge is
const IN_MS = 950, OUT_MS = 650, CLICK_MS = 300;
const RELEASE_MS = 300; // pause shortly after the cover is back (the file stays buffered)
const ACCENT: [number, number, number] = [44, 180, 210]; // the background's teal

type Mode = 'in' | 'out';
type State = {
  card: HTMLElement;
  img: HTMLElement | null;
  cv: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
  mask: HTMLCanvasElement;
  mg: CanvasRenderingContext2D;
  video: HTMLVideoElement | null;
  src: string;
  cols: number; rows: number; s: number; // grid and canvas scale
  cover: Float32Array; // per-cell coverage 0–1
  jit: Float32Array; // per-cell organic offset (px)
  /** per cell for the current wave: distance from its origin (+ jitter), and the edge wobble's phase as sin / cos */
  dist: Float32Array; ws: Float32Array; wc: Float32Array;
  far: number; // farthest corner of the card from the wave's origin
  drawn: number; // the video frame last drawn (-1 = draw again)
  mode: Mode; ox: number; oy: number; t0: number; dur: number;
  full: boolean; empty: boolean;
  releaseAt: number;
  onDone?: () => void;
};

const states = new Map<HTMLElement, State>();
let raf = 0;

const desktop = () => matchMedia('(hover: hover) and (pointer: fine)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches && !isLite();

function setup(card: HTMLElement): State {
  let st = states.get(card);
  const r = card.getBoundingClientRect();
  const s = Math.min(1.5, window.devicePixelRatio || 1);
  const W = Math.max(1, Math.round(r.width * s)), H = Math.max(1, Math.round(r.height * s));
  if (st && st.cv.width === W && st.cv.height === H && st.cv.isConnected) return st;
  const cv = st?.cv ?? document.createElement('canvas');
  cv.className = 'pcard__vid';
  cv.setAttribute('aria-hidden', 'true');
  cv.width = W; cv.height = H;
  const img = card.querySelector<HTMLElement>('.pcard__img');
  if (!cv.isConnected) (img ?? card.firstElementChild)?.after(cv);
  const mask = st?.mask ?? document.createElement('canvas');
  mask.width = W; mask.height = H;
  const cols = Math.ceil(r.width / CELL) + 1, rows = Math.ceil(r.height / CELL) + 1;
  const cover = new Float32Array(cols * rows);
  if (st && st.cover.length === cover.length) cover.set(st.cover);
  const jit = Float32Array.from({ length: cols * rows }, (_, i) => { const h = Math.sin(i * 12.9898 + 4.1) * 43758.5453; return (h - Math.floor(h)) * 34; });
  st = {
    card, img, cv, g: cv.getContext('2d')!, mask, mg: mask.getContext('2d')!,
    video: st?.video ?? null, src: card.dataset.video || '',
    cols, rows, s, cover, jit, dist: new Float32Array(cols * rows), ws: new Float32Array(cols * rows), wc: new Float32Array(cols * rows), far: 0, drawn: -1,
    mode: st?.mode ?? 'out', ox: 0, oy: 0, t0: 0, dur: IN_MS, full: false, empty: true, releaseAt: 0,
  };
  states.set(card, st);
  return st;
}

/* Every preview video is fetched right after the page has loaded (desktop only), so the first
   hover already has frames to show. One element per file, kept in a hidden holder. */
const pool = new Map<string, HTMLVideoElement>();
const frames = new WeakMap<HTMLVideoElement, number>();
let holder: HTMLElement | null = null;
function videoBySrc(src: string) {
  let v = pool.get(src);
  if (v) return v;
  if (!holder) {
    holder = document.createElement('div');
    holder.className = 'pcard__vidpool';
    holder.setAttribute('aria-hidden', 'true');
    document.body.append(holder);
  }
  v = document.createElement('video');
  v.muted = true; v.defaultMuted = true; v.loop = true; v.playsInline = true; v.preload = 'auto';
  v.setAttribute('muted', ''); v.setAttribute('playsinline', '');
  v.dataset.src = src;
  v.src = src;
  // count the frames the browser really shows, so a 30 fps clip isn't redrawn 60–144 times a second
  if ('requestVideoFrameCallback' in v) {
    const el = v, count = () => { frames.set(el, (frames.get(el) ?? 0) + 1); el.requestVideoFrameCallback(count); };
    frames.set(el, 0);
    el.requestVideoFrameCallback(count);
  }
  holder.append(v); // kept in the DOM (invisible) so the browser keeps decoding frames
  pool.set(src, v);
  return v;
}
/** the card's video (muted, looping, inline — never with sound) */
function videoFor(st: State) {
  if (st.video && st.video.dataset.src === st.src) return st.video;
  st.video = videoBySrc(st.src);
  return st.video;
}
/** a preloaded video stays buffered; it only stops playing */
function release(st: State) { st.video?.pause(); }
const preloadAll = () => {
  if (!desktop()) return;
  for (const c of document.querySelectorAll<HTMLElement>('.pcard[data-video]')) if (c.dataset.video) videoBySrc(c.dataset.video);
};

/** start a wave: `in` fills from (x, y), `out` empties from (x, y) */
function wave(st: State, mode: Mode, x: number, y: number, dur: number) {
  const r = st.card.getBoundingClientRect();
  st.mode = mode;
  st.ox = x - r.left; st.oy = y - r.top;
  st.t0 = performance.now();
  st.dur = dur;
  st.drawn = -1;
  // everything about this wave that doesn't change from frame to frame, worked out once
  for (let j = 0; j < st.rows; j++) for (let i = 0; i < st.cols; i++) {
    const n = j * st.cols + i, dx = (i + 0.5) * CELL - st.ox, dy = (j + 0.5) * CELL - st.oy, a = Math.atan2(dy, dx) * 5;
    st.dist[n] = Math.hypot(dx, dy) + st.jit[n]; st.ws[n] = Math.sin(a); st.wc[n] = Math.cos(a);
  }
  // so are its reach and the card's size
  const w = st.card.clientWidth, h = st.card.clientHeight;
  st.far = Math.max(Math.hypot(st.ox, st.oy), Math.hypot(w - st.ox, st.oy), Math.hypot(st.ox, h - st.oy), Math.hypot(w - st.ox, h - st.oy));
  st.releaseAt = 0;
  if (!raf) raf = requestAnimationFrame(frame);
}

function enter(card: HTMLElement, x: number, y: number) {
  const st = setup(card);
  // only one video plays at a time
  for (const o of states.values()) if (o !== st && o.video && !o.video.paused) o.video.pause();
  const v = videoFor(st);
  v.play().catch(() => {});
  wave(st, 'in', x, y, IN_MS);
}
function leave(card: HTMLElement, x: number, y: number, dur = OUT_MS, done?: () => void) {
  const st = states.get(card);
  if (!st) { done?.(); return; }
  st.onDone = done;
  wave(st, 'out', x, y, dur);
}

const ease = (k: number) => 1 - (1 - k) ** 2;
function frame(now: number) {
  raf = 0;
  let busy = false;
  for (const st of states.values()) {
    const v = st.video;
    // a card back on its cover has nothing to draw
    if (st.empty && st.mode === 'out' && !st.onDone) {
      if (st.releaseAt) { if (now >= st.releaseAt) { release(st); st.releaseAt = 0; } else busy = true; }
      continue;
    }
    // fully open: only the video itself changes, so draw when it has a new frame
    if (st.full && st.mode === 'in') {
      const f = v ? frames.get(v) : undefined;
      if (f === undefined || f !== st.drawn) { draw(st, now); st.drawn = f ?? -1; }
      if (v && !v.paused) busy = true;
      continue;
    }
    const k = Math.min(1, (now - st.t0) / st.dur);
    const ready = !!v && v.readyState >= 2;
    // the wave front (css px); it waits for the first video frame before it starts to fill
    if (st.mode === 'in' && !ready) { st.t0 = now; busy = true; continue; }
    const R = ease(k) * (st.far + BAND + 40);
    let all = 1, none = 1;
    const wob = now / 1000, cw = Math.cos(wob) * 6, sw = Math.sin(wob) * 6;
    for (let n = 0; n < st.cover.length; n++) {
      const d = st.dist[n] + st.ws[n] * cw + st.wc[n] * sw; // sin(angle × 5 + wob) × 6
      const f = Math.max(0, Math.min(1, (R - d) / BAND));
      const c = st.mode === 'in' ? Math.max(st.cover[n], f) : Math.min(st.cover[n], 1 - f);
      st.cover[n] = c;
      if (c < 1) all = 0;
      if (c > 0) none = 0;
    }
    st.full = !!all; st.empty = !!none;
    draw(st, now);
    if (st.mode === 'in' ? !st.full : !st.empty) busy = true;
    else if (st.mode === 'out' && st.empty) {
      // fully back to the cover: stop the video now, free it a bit later (it may be hovered again)
      v?.pause();
      if (!st.releaseAt) st.releaseAt = now + RELEASE_MS;
      const cb = st.onDone; st.onDone = undefined; cb?.();
    }
    if (st.full && v && !v.paused) busy = true; // keep drawing video frames while it plays
    if (st.releaseAt) { if (now >= st.releaseAt) { release(st); st.releaseAt = 0; } else busy = true; }
  }
  if (busy) raf = requestAnimationFrame(frame);
}

/** video (cover-fit) through the halftone mask, plus a faint teal glint on the growing dots */
function draw(st: State, now: number) {
  const { g, cv, mg, mask, s } = st;
  // the video stays flat and unscaled (the cover keeps its own hover zoom/tilt underneath)
  g.clearRect(0, 0, cv.width, cv.height);
  if (st.empty) return;
  const v = st.video;
  if (v && v.readyState >= 2 && v.videoWidth) {
    const vr = v.videoWidth / v.videoHeight, cr = cv.width / cv.height;
    let sw = v.videoWidth, sh = v.videoHeight, sx = 0;
    const sy = 0;
    // cover-fit anchored to the top edge: a too-wide clip is trimmed equally left/right, a
    // too-tall one only loses its bottom (sy stays 0), so the top of the footage always shows
    if (vr > cr) { sw = sh * cr; sx = (v.videoWidth - sw) / 2; } else { sh = sw / cr; }
    g.drawImage(v, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
  }
  if (st.full) return;
  // the mask: one dot per cell, its radius = that cell's coverage (full = the dots overlap)
  mg.clearRect(0, 0, mask.width, mask.height);
  mg.fillStyle = '#fff';
  mg.beginPath();
  const rMax = CELL * 0.74 * s;
  for (let j = 0; j < st.rows; j++) for (let i = 0; i < st.cols; i++) {
    const c = st.cover[j * st.cols + i];
    if (c <= 0.02) continue;
    const x = (i + 0.5) * CELL * s, y = (j + 0.5) * CELL * s, r = Math.pow(c, 0.85) * rMax;
    mg.moveTo(x + r, y); mg.arc(x, y, r, 0, Math.PI * 2);
  }
  mg.fill();
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(mask, 0, 0);
  g.globalCompositeOperation = 'source-over';
  // a light teal sparkle on the dots still forming: the halftone "particles" of the edge
  g.fillStyle = `rgba(${ACCENT[0]},${ACCENT[1]},${ACCENT[2]},0.55)`;
  g.beginPath();
  for (let j = 0; j < st.rows; j++) for (let i = 0; i < st.cols; i++) {
    const c = st.cover[j * st.cols + i];
    if (c <= 0.06 || c >= 0.55) continue;
    const x = (i + 0.5) * CELL * s, y = (j + 0.5) * CELL * s, r = c * CELL * 0.32 * s;
    g.moveTo(x + r, y); g.arc(x, y, r, 0, Math.PI * 2);
  }
  g.fill();
  void now;
}

export function initCardVideo() {
  {
    // fetch the previews only once Projects is on its way (scrolling to it, or the cursor on
    // the home Projects card): fetching and decoding ~10 MB of video in the background while the
    // home page ran its hover effects made the home page lag
    let started = false;
    const go = () => { if (started) return; started = true; if ('requestIdleCallback' in window) requestIdleCallback(preloadAll, { timeout: 1500 }); else setTimeout(preloadAll, 300); };
    window.addEventListener('viewchange', (e) => { const k = (e as CustomEvent<{ kind?: string }>).detail?.kind; if (k === 'projects' || k === 'project') go(); });
    document.querySelector('.nav-card.area-proj')?.addEventListener('pointerenter', () => setTimeout(go, 400), { once: true });
    window.addEventListener('projectsnear', go, { once: true });
    if (/^\/projects\b|#projects/.test(location.pathname + location.hash)) go();
  }
  const active = new Set<HTMLElement>();
  const cardOf = (t: EventTarget | null) => (t instanceof Element ? t.closest<HTMLElement>('.pcard[data-video]') : null);
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse' || !desktop()) return;
    const card = cardOf(e.target);
    if (!card || active.has(card) || card.dataset.leaving) return;
    active.add(card);
    enter(card, e.clientX, e.clientY);
  });
  document.addEventListener('pointerout', (e) => {
    const card = cardOf(e.target);
    if (!card || !active.has(card)) return;
    if (e.relatedTarget instanceof Node && card.contains(e.relatedTarget)) return; // still inside
    active.delete(card);
    leave(card, e.clientX, e.clientY);
  });
  // clicking while the video shows: dissolve it back to the cover first, then let the card fly
  document.addEventListener('click', (e) => {
    const card = cardOf(e.target);
    if (!card || card.dataset.passClick) return;
    const st = states.get(card);
    if (!st || st.empty || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (card.dataset.leaving) return;
    card.dataset.leaving = '1';
    active.delete(card);
    leave(card, e.clientX, e.clientY, CLICK_MS, () => {
      delete card.dataset.leaving;
      card.dataset.passClick = '1';
      card.click(); // the router takes it from here
      delete card.dataset.passClick;
    });
  }, true);
  // a view change (or the panel closing) with a preview still showing: clear it at once
  window.addEventListener('viewchange', () => {
    for (const st of states.values()) {
      if (st.empty) continue;
      st.cover.fill(0); st.empty = true; st.full = false;
      st.mode = 'out'; // (it used to start filling again behind the new view)
      st.video?.pause();
      st.g.clearRect(0, 0, st.cv.width, st.cv.height);
      st.releaseAt = performance.now() + RELEASE_MS;
      if (!raf) raf = requestAnimationFrame(frame);
    }
    active.clear();
  });
}
