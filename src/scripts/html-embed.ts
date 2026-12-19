/**
 * HTML embed block: an uploaded .html file shown at a fixed page size (e.g. 1440×900) inside a
 * small browser window — back / forward / refresh on the left of the top bar, focus on the right.
 *
 * The page is never responsive to the block: the iframe always lays out at exactly the set
 * width × height and is scaled down (a plain CSS transform) to fill the project's content width.
 * The focus button grows the same window, same iframe, into a centred viewer over a dark blurred
 * backdrop (like the image viewer) and scales it to fit the screen. Nothing inside the page is
 * reloaded or re-laid-out — the set size only decides the proportions and the layout viewport.
 *
 * Used by the site (initBlocks) and by the CMS builder previews (each preview is its own
 * document, so everything here works on the element's ownerDocument / defaultView).
 */

const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
const ICONS = {
  back: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  fwd: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  reload: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  focus: '<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
};
export const hxIcon = (n: keyof typeof ICONS) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;

interface Hx {
  el: HTMLElement;
  win: HTMLElement;
  stage: HTMLElement;
  frame: HTMLIFrameElement | null;
  w: number;
  h: number;
  /** our own count of the frame's history, so Back never walks out of the frame into the page */
  pos: number;
  max: number;
  pending: 'back' | 'fwd' | 'reload' | null;
  focused: boolean;
  /** the page takes the pointer (wheel, clicks); otherwise it's a picture the page scrolls past */
  live: boolean;
  blobUrl: string;
}
const reduce = (win: Window) => win.matchMedia('(prefers-reduced-motion: reduce)').matches;
const all = new WeakMap<HTMLElement, Hx>();

/** wire every .hx inside root (safe to call again: each one is set up once) */
export function initHtmlEmbeds(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>('.hx:not([data-hx-on])').forEach(setup);
  // leaving the project (in-place navigation) closes a focused embed
  const w = ((root as Node).ownerDocument ?? (root as Document)).defaultView as (Window & { __hxNav?: boolean }) | null;
  if (w && !w.__hxNav) { w.__hxNav = true; w.addEventListener('viewchange', () => { if (open) unfocus(open, true); }); }
}

function setup(el: HTMLElement) {
  el.dataset.hxOn = '';
  const doc = el.ownerDocument, win = doc.defaultView!;
  const hx: Hx = {
    el, win: el.querySelector<HTMLElement>('.hx__win')!, stage: el.querySelector<HTMLElement>('.hx__stage')!, frame: null,
    w: Number(el.dataset.w) || 1440, h: Number(el.dataset.h) || 900, pos: 0, max: 0, pending: null, focused: false, live: false, blobUrl: '',
  };
  all.set(el, hx);
  // contentRect is the layout width (fractional, and not affected by the CMS canvas zoom)
  // the page loads the first time the window has a size (never while hidden, e.g. on phones)
  let loaded = false;
  const ro = new win.ResizeObserver((es) => {
    const w = es[0]?.contentRect.width ?? 0;
    fit(hx, w);
    if (w > 0 && !loaded) { loaded = true; load(hx); }
  });
  ro.observe(hx.stage);
  hx.win.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('.hx__btn');
    if (!b || b.disabled) return;
    e.preventDefault();
    e.stopPropagation();
    const act = b.dataset.act;
    if (act === 'back') go(hx, 'back');
    else if (act === 'fwd') go(hx, 'fwd');
    else if (act === 'reload') go(hx, 'reload');
    else if (act === 'focus') (hx.focused ? unfocus(hx) : focus(hx));
  });
  /* The page is inert until the visitor chooses to use it ("Click to interact"), so scrolling the
     project never gets caught by it. It stays live while the pointer is over the window and
     goes back to sleep once the pointer leaves it (or, on touch, a tap lands elsewhere). */
  const cover = hx.stage.querySelector<HTMLElement>('.hx__cover');
  cover?.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); setLive(hx, true); });
  const outside = (x: number, y: number) => { const r = hx.win.getBoundingClientRect(); return x < r.left || x > r.right || y < r.top || y > r.bottom; };
  // moves inside the page never reach this document, so any move seen here outside the window means it left
  doc.addEventListener('pointermove', (e) => { if (hx.live && !hx.focused && outside(e.clientX, e.clientY)) setLive(hx, false); }, { passive: true });
  doc.addEventListener('pointerdown', (e) => { if (hx.live && !hx.focused && outside(e.clientX, e.clientY)) setLive(hx, false); }, { passive: true });
  doc.documentElement.addEventListener('pointerleave', () => { if (hx.live && !hx.focused) setLive(hx, false); });
  buttons(hx);
}

function setLive(hx: Hx, on: boolean) {
  hx.live = on;
  hx.el.classList.toggle('is-live', on);
}

/* ---------------------------------------------------------------- inside the page
   The embedded file is ours (same origin), so it gets the site's thin scrollbar, and — when the
   site's custom cursor is on — no system cursor: its moves are passed up to the site's cursor
   (scaled from the page's own pixels to where they are on screen), so the one cursor carries on
   across the embed, ring and all over links and buttons. */
const INNER_CSS = `
html { scrollbar-width: thin; scrollbar-color: rgb(128 128 128 / 0.45) transparent; }
::-webkit-scrollbar { width: 8px; height: 8px; background: transparent; }
::-webkit-scrollbar-thumb { background: rgb(128 128 128 / 0.45); border-radius: 8px; border: 2px solid transparent; background-clip: padding-box; }
::-webkit-scrollbar-corner { background: transparent; }
html.hx-nocursor, html.hx-nocursor * { cursor: none !important; }
`;
const LINKY = 'a[href], button:not(:disabled), summary, select, label[for], input:is([type="button"], [type="submit"], [type="reset"], [type="checkbox"], [type="radio"], [type="range"], [type="color"], [type="file"]), [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="option"], [role="checkbox"], [role="switch"], [onclick]';
function dressInner(hx: Hx, f: HTMLIFrameElement) {
  let d: Document | null = null;
  try { d = f.contentDocument; } catch { return; }
  if (!d || !d.documentElement || d.getElementById('hx-inner-css')) return;
  const st = d.createElement('style');
  st.id = 'hx-inner-css';
  st.textContent = INNER_CSS;
  (d.head ?? d.documentElement).appendChild(st);
  const top = hx.el.ownerDocument, topWin = top.defaultView!;
  const send = (e: PointerEvent, kind: 'move' | 'down' | 'up') => {
    if (e.pointerType !== 'mouse') return;
    const custom = top.documentElement.classList.contains('has-cursor');
    d!.documentElement.classList.toggle('hx-nocursor', custom);
    if (!custom) return;
    const r = f.getBoundingClientRect();
    const k = r.width / hx.w;
    const t = e.target as Element | null;
    topWin.dispatchEvent(new CustomEvent('hx-pointer', { detail: { kind, x: r.left + e.clientX * k, y: r.top + e.clientY * k, link: !!t?.closest?.(LINKY) } }));
  };
  d.addEventListener('pointermove', (e) => send(e, 'move'), { passive: true });
  d.addEventListener('pointerdown', (e) => send(e, 'down'), { passive: true });
  d.addEventListener('pointerup', (e) => send(e, 'up'), { passive: true });
}

/** the scale that makes the fixed-size page fill the stage's width */
function fit(hx: Hx, width?: number) {
  const sw = width || hx.stage.clientWidth;
  if (!sw) return;
  hx.stage.style.setProperty('--s', String(sw / hx.w));
}

async function load(hx: Hx) {
  const url = hx.stage.dataset.src;
  if (!url) return;
  const doc = hx.el.ownerDocument;
  let src = url;
  // in the CMS, files already in the repo resolve to raw.githubusercontent, which serves HTML as
  // plain text — fetch it and show it from a local copy instead
  if (/^https:\/\/raw\.githubusercontent\.com\//.test(url)) {
    try {
      const text = await (await fetch(url)).text();
      hx.blobUrl = src = URL.createObjectURL(new Blob([text], { type: 'text/html' }));
    } catch { hx.stage.insertAdjacentHTML('beforeend', '<span class="hx__msg">Couldn’t load the file</span>'); return; }
  }
  const f = doc.createElement('iframe');
  f.className = 'hx__frame';
  f.title = hx.el.dataset.title || 'Embedded page';
  f.setAttribute('loading', 'lazy');
  f.setAttribute('allow', 'fullscreen; autoplay; clipboard-write');
  f.style.width = `${hx.w}px`;
  f.style.height = `${hx.h}px`;
  let first = true;
  f.addEventListener('load', () => {
    if (first) { first = false; hx.pos = hx.max = 0; }
    else if (hx.pending === 'back') hx.pos = Math.max(0, hx.pos - 1);
    else if (hx.pending === 'fwd') hx.pos = Math.min(hx.max, hx.pos + 1);
    else if (hx.pending !== 'reload') hx.max = ++hx.pos;
    hx.pending = null;
    watchInner(hx, f);
    dressInner(hx, f);
    buttons(hx);
  });
  f.src = src;
  hx.frame = f;
  hx.stage.insertBefore(f, hx.stage.firstChild);
}

/** same-page navigation inside the file (#hash links, pushState apps) doesn't fire 'load' */
function watchInner(hx: Hx, f: HTMLIFrameElement) {
  try {
    const w = f.contentWindow as (Window & { __hxWatched?: boolean }) | null;
    if (!w || w.__hxWatched) return;
    w.__hxWatched = true;
    const step = () => {
      if (hx.pending === 'back') hx.pos = Math.max(0, hx.pos - 1);
      else if (hx.pending === 'fwd') hx.pos = Math.min(hx.max, hx.pos + 1);
      else hx.max = ++hx.pos;
      hx.pending = null;
      buttons(hx);
    };
    const push = w.history.pushState.bind(w.history);
    w.history.pushState = (...a: Parameters<History['pushState']>) => { push(...a); hx.max = ++hx.pos; buttons(hx); };
    // a #link fires popstate then hashchange; Back / Forward fire both too — count each move once
    let skipHash = false;
    w.addEventListener('popstate', () => { if (hx.pending) { step(); skipHash = true; setTimeout(() => { skipHash = false; }, 0); } });
    w.addEventListener('hashchange', () => { if (skipHash) { skipHash = false; return; } if (!hx.pending) step(); });
  } catch { /* another origin: only full page loads are counted */ }
}

function go(hx: Hx, act: 'back' | 'fwd' | 'reload') {
  const f = hx.frame;
  if (!f) return;
  if (act === 'back' && hx.pos <= 0) return;
  if (act === 'fwd' && hx.pos >= hx.max) return;
  hx.pending = act;
  try {
    const w = f.contentWindow!;
    if (act === 'back') w.history.back();
    else if (act === 'fwd') w.history.forward();
    else w.location.reload();
  } catch {
    hx.pending = null;
    // the frame's page isn't ours to drive: a refresh starts it over
    if (act === 'reload') { const s = f.src; f.src = 'about:blank'; f.src = s; hx.pos = hx.max = 0; }
  }
}

function buttons(hx: Hx) {
  const set = (act: string, on: boolean) => { const b = hx.win.querySelector<HTMLButtonElement>(`.hx__btn[data-act="${act}"]`); if (b) b.disabled = !on; };
  set('back', hx.pos > 0);
  set('fwd', hx.pos < hx.max);
  set('reload', !!hx.frame);
}

/* ---------------------------------------------------------------- focus mode */
let open: Hx | null = null;

/** where the window sits when focused: as big as fits the screen, centred */
function target(hx: Hx) {
  const win = hx.el.ownerDocument.defaultView!;
  const vw = win.innerWidth, vh = win.innerHeight;
  const pad = vw < 700 ? 14 : Math.max(24, Math.min(64, vw * 0.04));
  const bar = hx.win.querySelector<HTMLElement>('.hx__bar')!.offsetHeight;
  const s = Math.min((vw - pad * 2) / hx.w, (vh - pad * 2 - bar) / hx.h);
  const w = hx.w * s, h = hx.h * s + bar;
  return { x: (vw - w) / 2, y: (vh - h) / 2, w, h };
}
function place(hx: Hx) {
  const t = target(hx);
  Object.assign(hx.win.style, { left: `${t.x}px`, top: `${t.y}px`, width: `${t.w}px`, height: `${t.h}px` });
  fit(hx, t.w);
}

function focus(hx: Hx) {
  if (hx.focused) return;
  open?.focused && unfocus(open, true);
  const doc = hx.el.ownerDocument, win = doc.defaultView!;
  const from = hx.win.getBoundingClientRect();
  // hold the block's height while the window is lifted out of the page
  hx.el.style.height = `${hx.el.offsetHeight}px`;
  hx.focused = true;
  open = hx;
  // the layer goes into the top layer (a popover) without leaving the DOM, so the iframe keeps
  // its page, state and history; older browsers get a fixed overlay
  const layer = hx.el.querySelector<HTMLElement>('.hx__layer')!;
  const shade = hx.el.querySelector<HTMLElement>('.hx__shade')!;
  layer.setAttribute('popover', 'manual');
  try { layer.showPopover(); } catch { layer.removeAttribute('popover'); }
  hx.el.classList.add('is-focused');
  setLive(hx, true);
  doc.documentElement.classList.add('hx-open');
  place(hx);
  const to = hx.win.getBoundingClientRect();
  if (!reduce(win)) {
    const k = from.width / to.width;
    hx.win.animate([
      { translate: `${from.left - to.left}px ${from.top - to.top}px`, scale: `${k}` },
      { translate: '0 0', scale: '1' },
    ], { duration: 460, easing: EASE });
    shade.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease' });
  }
  const btn = hx.win.querySelector<HTMLElement>('.hx__btn[data-act="focus"]');
  if (btn) { btn.innerHTML = hxIcon('close'); btn.title = 'Close'; btn.setAttribute('aria-label', 'Close'); }
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); unfocus(hx); } };
  const onResize = () => place(hx);
  const onDown = (e: PointerEvent) => { if (e.target === shade) unfocus(hx); };
  const onWheel = (e: WheelEvent) => { if (!hx.win.contains(e.target as Node)) e.preventDefault(); };
  doc.addEventListener('keydown', onKey);
  win.addEventListener('resize', onResize);
  layer.addEventListener('pointerdown', onDown);
  layer.addEventListener('wheel', onWheel, { passive: false });
  (hx as Hx & { off?: () => void }).off = () => {
    doc.removeEventListener('keydown', onKey);
    win.removeEventListener('resize', onResize);
    layer.removeEventListener('pointerdown', onDown);
    layer.removeEventListener('wheel', onWheel);
  };
}

function unfocus(hx: Hx, instant = false) {
  if (!hx.focused) return;
  const doc = hx.el.ownerDocument, win = doc.defaultView!;
  const layer = hx.el.querySelector<HTMLElement>('.hx__layer')!;
  const shade = hx.el.querySelector<HTMLElement>('.hx__shade')!;
  (hx as Hx & { off?: () => void }).off?.();
  hx.focused = false;
  if (open === hx) open = null;
  const btn = hx.win.querySelector<HTMLElement>('.hx__btn[data-act="focus"]');
  if (btn) { btn.innerHTML = hxIcon('focus'); btn.title = 'Focus'; btn.setAttribute('aria-label', 'Focus'); }
  const done = () => {
    hx.el.classList.remove('is-focused');
    doc.documentElement.classList.remove('hx-open');
    if (layer.hasAttribute('popover')) { try { layer.hidePopover(); } catch { /* already closed */ } layer.removeAttribute('popover'); }
    Object.assign(hx.win.style, { left: '', top: '', width: '', height: '' });
    hx.el.style.height = '';
    setLive(hx, false);
    fit(hx);
  };
  if (instant || reduce(win)) { done(); return; }
  // shrink back into the block's slot (measured where the window will land)
  const slot = hx.el.getBoundingClientRect();
  const now = hx.win.getBoundingClientRect();
  const k = slot.width / now.width;
  shade.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease', fill: 'forwards' });
  hx.win.animate([
    { translate: '0 0', scale: '1' },
    { translate: `${slot.left - now.left}px ${slot.top - now.top}px`, scale: `${k}` },
  ], { duration: 380, easing: EASE, fill: 'forwards' }).finished.then(() => {
    done();
    hx.win.getAnimations().forEach((a) => a.cancel());
    shade.getAnimations().forEach((a) => a.cancel());
  }, done);
}

export const htmlEmbedOf = (el: HTMLElement) => all.get(el);
