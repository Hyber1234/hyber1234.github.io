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
 * Each device can have its own page size (desktop / tablet / phone, same breakpoints as the CSS),
 * so a page with its own responsive layout shows its phone layout on phones. Embeds marked
 * responsive (`.hx--rs`) can also be narrowed in focus view: grab a side edge and the window
 * shrinks around its centre while the page re-lays-out at the new width, at the same scale.
 *
 * On the site nothing of the page is loaded until the visitor uses it (the cover, or Focus): until
 * then the stage holds a picture of it (scripts/posters.mjs). While it's in use the site's own
 * background waits; when the visitor is done the page is held still, and it is removed again when
 * the project is closed. The CMS previews load it straight away.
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
  /** the page size for the current device */
  w: number;
  h: number;
  /** the width the page is laid out at right now (= w, or less while narrowed in focus view) */
  lw: number;
  /** page sizes per device */
  sizes: Record<'d' | 't' | 'p', { w: number; h: number }>;
  /** responsive: may be narrowed in focus view */
  rs: boolean;
  /** on-screen scale in focus view (kept while narrowing) */
  fs: number;
  /** our own count of the frame's history, so Back never walks out of the frame into the page */
  pos: number;
  max: number;
  pending: 'back' | 'fwd' | 'reload' | null;
  focused: boolean;
  /** the page takes the pointer (wheel, clicks); otherwise it's a picture the page scrolls past */
  live: boolean;
  /** chosen by the visitor, still loading; goes live when it has drawn */
  waking: boolean;
  /** the page has been asked for */
  asked: boolean;
  /** pending return to sleep after the pointer left the window */
  sleepT: number;
  /** on (or near) the screen */
  seen: boolean;
  blobUrl: string;
}
const reduce = (win: Window) => win.matchMedia('(prefers-reduced-motion: reduce)').matches;
const all = new WeakMap<HTMLElement, Hx>();
/** CMS previews (or the site shown inside another page): the embed loads by itself, as a preview should */
const isCms = (win: Window) => /^\/admin/.test(win.location.pathname) || win !== win.top;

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
  const n = (k: string, f: number) => Number(el.dataset[k]) || f;
  const d = { w: n('w', 1440), h: n('h', 900) };
  const hx: Hx = {
    el, win: el.querySelector<HTMLElement>('.hx__win')!, stage: el.querySelector<HTMLElement>('.hx__stage')!, frame: null,
    w: d.w, h: d.h, lw: d.w, sizes: { d, t: { w: n('tw', d.w), h: n('th', d.h) }, p: { w: n('pw', 390), h: n('ph', 844) } }, rs: el.hasAttribute('data-rs'), fs: 1,
    pos: 0, max: 0, pending: null, focused: false, live: false, waking: false, asked: false, sleepT: 0, seen: true, blobUrl: '',
  };
  all.set(el, hx);
  // the page size follows the device (re-laid-out in place when the window crosses a breakpoint)
  const mqP = win.matchMedia('(max-width: 639px)'), mqT = win.matchMedia('(max-width: 1099px)');
  const pickSize = () => {
    const sz = hx.sizes[mqP.matches ? 'p' : mqT.matches ? 't' : 'd'];
    if (sz.w === hx.w && sz.h === hx.h) return;
    hx.w = hx.lw = sz.w; hx.h = sz.h;
    sizeFrame(hx);
    if (hx.focused) place(hx); else fit(hx);
  };
  mqP.addEventListener('change', pickSize);
  mqT.addEventListener('change', pickSize);
  pickSize();
  if (hx.rs) grips(hx);
  // contentRect is the layout width (fractional, and not affected by the CMS canvas zoom)
  // in the CMS the page loads the first time the window has a size; on the site, when it's used
  let loaded = false;
  const ro = new win.ResizeObserver((es) => {
    const w = es[0]?.contentRect.width ?? 0;
    fit(hx, w);
    if (w > 0 && !loaded && isCms(win)) { loaded = true; load(hx); }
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
  cover?.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); start(hx); });
  if (!isCms(win)) onSite(hx, cover);
  const outside = (x: number, y: number) => { const r = hx.win.getBoundingClientRect(); return x < r.left || x > r.right || y < r.top || y > r.bottom; };
  // moves inside the page never reach this document, so a move seen here outside the window means
  // it left: the page goes back to sleep SLEEP_MS later, unless the pointer comes back first
  doc.addEventListener('pointermove', (e) => {
    if (!hx.live || hx.focused) return;
    if (outside(e.clientX, e.clientY)) sleepSoon(hx); else wake(hx);
  }, { passive: true });
  // a tap / click somewhere else on the page is a clear "done": sleep at once
  doc.addEventListener('pointerdown', (e) => { if ((hx.live || hx.waking) && !hx.focused && outside(e.clientX, e.clientY)) setLive(hx, false); }, { passive: true });
  doc.documentElement.addEventListener('pointerleave', () => { if (hx.live && !hx.focused) sleepSoon(hx); });
  buttons(hx);
}

const SLEEP_MS = 2000;
function sleepSoon(hx: Hx) {
  if (hx.sleepT) return;
  hx.sleepT = hx.el.ownerDocument.defaultView!.setTimeout(() => { hx.sleepT = 0; if (!hx.focused) setLive(hx, false); }, SLEEP_MS);
}
function wake(hx: Hx) {
  if (hx.sleepT) { clearTimeout(hx.sleepT); hx.sleepT = 0; }
}
function setLive(hx: Hx, on: boolean) {
  wake(hx);
  hx.live = on;
  hx.waking = false;
  hx.el.classList.toggle('is-live', on);
  applyRest(hx);
  yieldSite(hx);
}

/* ---------------------------------------------------------------- loading on demand (site only) */
/** the visitor wants to use it: load the page if it isn't there yet, then hand it the pointer */
function start(hx: Hx) {
  if (hx.el.classList.contains('is-ready')) { setLive(hx, true); return; }
  hx.waking = true;
  yieldSite(hx);
  if (!hx.stage.dataset.src) return;
  hx.el.classList.add('is-loading');
  load(hx);
}
/** the page has loaded: once it has really drawn, swap it in for its picture */
function reveal(hx: Hx, f: HTMLIFrameElement) {
  const win = hx.el.ownerDocument.defaultView!;
  let done = false;
  const show = () => {
    if (done || hx.frame !== f) return;
    done = true;
    hx.el.classList.remove('is-loading');
    hx.el.classList.add('is-ready');
    if (hx.waking || hx.focused) setLive(hx, true); else applyRest(hx);
  };
  if (isCms(win)) { show(); return; }
  win.setTimeout(show, 900); // whatever happens, don't keep them waiting
  let fonts: Promise<unknown> = Promise.resolve();
  try { fonts = f.contentDocument!.fonts.ready; } catch { /* another origin */ }
  fonts.then(() => win.requestAnimationFrame(() => win.requestAnimationFrame(show)), show);
}
/** the project was closed: let go of the page (its memory, timers, sounds) and show the picture again */
function unload(hx: Hx) {
  if (!hx.frame) return;
  setLive(hx, false);
  hx.frame.remove();
  hx.frame = null;
  hx.asked = false;
  hx.stage.querySelector('.hx__sb')?.remove();
  hx.el.classList.remove('is-ready', 'is-loading');
  hx.pos = hx.max = 0;
  hx.pending = null;
  buttons(hx);
}
const gone = (hx: Hx) => { const view = hx.el.closest('.pview'); return !hx.el.isConnected || (!!view && !view.classList.contains('is-active')) || !!hx.el.closest('[hidden]'); };
function onSite(hx: Hx, cover: HTMLElement | null) {
  const win = hx.el.ownerDocument.defaultView!;
  // resting on the cover is a good sign it will be clicked: fetch the file ahead of time
  let t = 0, got = false;
  const ahead = () => {
    const c = (win.navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (got || hx.frame || c?.saveData || !hx.stage.dataset.src) return;
    got = true;
    win.fetch(hx.stage.dataset.src, { priority: 'low' } as RequestInit).then((r) => r.blob()).catch(() => { got = false; });
  };
  cover?.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') t = win.setTimeout(ahead, 150); });
  cover?.addEventListener('pointerleave', () => clearTimeout(t));
  win.addEventListener('viewchange', () => { for (const ms of [400, 1500]) win.setTimeout(() => { if (gone(hx)) unload(hx); }, ms); });
}
/** while an embed is in use the site's animated background waits (fluid.ts) */
const using = new Set<Hx>();
function yieldSite(hx: Hx) {
  const doc = hx.el.ownerDocument;
  if (isCms(doc.defaultView!)) return;
  if (hx.live || hx.waking || hx.focused) using.add(hx); else using.delete(hx);
  if (doc.documentElement.classList.contains('hx-live') !== using.size > 0) doc.documentElement.classList.toggle('hx-live', using.size > 0);
}

/* ---------------------------------------------------------------- inside the page
   The embedded file is ours (same origin), so it gets the site's thin scrollbar, and — when the
   site's custom cursor is on — no system cursor: its moves are passed up to the site's cursor
   (scaled from the page's own pixels to where they are on screen), so the one cursor carries on
   across the embed, ring and all over links and buttons. */
const INNER_CSS = `
html { scrollbar-width: none; }
html::-webkit-scrollbar { display: none; }
body * { scrollbar-width: thin; scrollbar-color: rgb(255 255 255 / 0.2) transparent; }
html.hx-nocursor, html.hx-nocursor * { cursor: none !important; }
html.hx-rest *, html.hx-rest *::before, html.hx-rest *::after { animation-play-state: paused !important; }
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
    const custom = top.documentElement.classList.contains('has-cursor') && !top.documentElement.matches('.native-fs, .perf-min');
    d!.documentElement.classList.toggle('hx-nocursor', custom);
    if (!custom) return;
    const r = f.getBoundingClientRect();
    const k = r.width / hx.lw;
    const t = e.target as Element | null;
    topWin.dispatchEvent(new CustomEvent('hx-pointer', { detail: { kind, x: r.left + e.clientX * k, y: r.top + e.clientY * k, link: !!t?.closest?.(LINKY) } }));
  };
  d.addEventListener('pointermove', (e) => { wake(hx); send(e, 'move'); }, { passive: true });
  scrollbar(hx, f, d);
  d.addEventListener('pointerdown', (e) => send(e, 'down'), { passive: true });
  d.addEventListener('pointerup', (e) => send(e, 'up'), { passive: true });
}

/* The page's own scrollbar is hidden and drawn here instead, the same as the project view's: a
   thin thumb with no track that shows while the page scrolls (or the pointer is on it) and fades
   out when it stops. It can be dragged. */
function scrollbar(hx: Hx, f: HTMLIFrameElement, d: Document) {
  const top = hx.el.ownerDocument, w = f.contentWindow!;
  hx.stage.querySelector('.hx__sb')?.remove();
  const bar = top.createElement('div');
  bar.className = 'hx__sb';
  bar.innerHTML = '<i class="hx__sb-thumb"></i>';
  hx.stage.appendChild(bar);
  const thumb = bar.firstElementChild as HTMLElement;
  let hideT = 0, dragging = false;
  const se = () => d.scrollingElement ?? d.documentElement;
  const draw = () => {
    const el = se(), view = el.clientHeight || hx.h, full = el.scrollHeight;
    const can = full > view + 1;
    bar.classList.toggle('is-none', !can);
    if (!can) return;
    const track = hx.stage.clientHeight - 8;
    const th = Math.max(28, track * (view / full));
    const y = (track - th) * (el.scrollTop / (full - view));
    thumb.style.height = `${th}px`;
    thumb.style.transform = `translateY(${y}px)`;
  };
  const show = () => {
    draw();
    bar.classList.add('is-on');
    clearTimeout(hideT);
    hideT = top.defaultView!.setTimeout(() => { if (!dragging && !bar.matches(':hover')) bar.classList.remove('is-on'); }, 900);
  };
  w.addEventListener('scroll', show, { passive: true });
  w.addEventListener('resize', draw);
  bar.addEventListener('pointerenter', show);
  bar.addEventListener('pointerleave', show);
  thumb.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    dragging = true;
    thumb.setPointerCapture(e.pointerId);
    const el = se(), y0 = e.clientY, s0 = el.scrollTop;
    const r = hx.stage.getBoundingClientRect(), k = r.height / (hx.stage.clientHeight || 1); // on-screen px per layout px
    const track = hx.stage.clientHeight - 8, th = thumb.offsetHeight;
    const per = (el.scrollHeight - el.clientHeight) / Math.max(1, track - th);
    const move = (ev: PointerEvent) => { el.scrollTop = s0 + ((ev.clientY - y0) / k) * per; };
    const up = () => { dragging = false; thumb.removeEventListener('pointermove', move); show(); };
    thumb.addEventListener('pointermove', move);
    thumb.addEventListener('pointerup', up, { once: true });
    thumb.addEventListener('pointercancel', up, { once: true });
  });
  draw();
}

/** the scale that makes the fixed-size page fill the stage's width */
function fit(hx: Hx, width?: number) {
  const sw = width || hx.stage.clientWidth;
  if (!sw) return;
  hx.stage.style.setProperty('--s', String(sw / hx.lw));
}
function sizeFrame(hx: Hx) {
  if (!hx.frame) return;
  hx.frame.style.width = `${hx.lw}px`;
  hx.frame.style.height = `${hx.h}px`;
}

async function load(hx: Hx) {
  const url = hx.stage.dataset.src;
  if (!url || hx.asked) return;
  hx.asked = true;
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
  if (isCms(doc.defaultView!)) f.setAttribute('loading', 'lazy');
  f.setAttribute('allow', 'fullscreen; autoplay; clipboard-write');
  f.style.width = `${hx.lw}px`;
  f.style.height = `${hx.h}px`;
  let first = true;
  f.addEventListener('load', () => {
    if (first) { first = false; hx.pos = hx.max = 0; }
    else if (hx.pending === 'back') hx.pos = Math.max(0, hx.pos - 1);
    else if (hx.pending === 'fwd') hx.pos = Math.min(hx.max, hx.pos + 1);
    else if (hx.pending !== 'reload') hx.max = ++hx.pos;
    hx.pending = null;
    restable(hx, f);
    watchInner(hx, f);
    dressInner(hx, f);
    applyRest(hx);
    buttons(hx);
    if (!hx.el.classList.contains('is-ready')) reveal(hx, f);
  });
  f.src = src;
  hx.frame = f;
  hx.stage.insertBefore(f, hx.stage.querySelector('.hx__cover'));
}

/* An embedded page keeps its animations running even when it is scrolled away or nobody is using it
   (browsers only pause frames from other sites), and a prototype can cost several ms per frame.
   Unless it's in use and on screen, its requestAnimationFrame callbacks are held (and handed back,
   in order, afterwards) and its CSS animations are paused: it stands still, like its picture. */
type Rest = { off: boolean; held: Map<number, FrameRequestCallback>; flush: () => void };
const rests = new WeakMap<Window, Rest>();
function restable(hx: Hx, f: HTMLIFrameElement) {
  const top = hx.el.ownerDocument.defaultView!;
  if (isCms(top) || !('IntersectionObserver' in top)) return; // the CMS previews stay as they are
  try {
    const w = f.contentWindow as (Window & typeof globalThis) | null;
    if (!w || rests.has(w) || !w.document?.documentElement) return;
    const raf = w.requestAnimationFrame.bind(w), caf = w.cancelAnimationFrame.bind(w);
    const given = new Map<number, number>(); // our id → the browser's, for callbacks handed back
    let id = 0;
    const rest: Rest = {
      off: false, held: new Map(),
      flush: () => { const h = [...rest.held]; rest.held.clear(); for (const [n, cb] of h) given.set(n, raf((t) => { given.delete(n); cb(t); })); },
    };
    w.requestAnimationFrame = (cb) => { if (!rest.off) return raf(cb); rest.held.set(--id, cb); return id; };
    w.cancelAnimationFrame = (n) => { if (n >= 0) { caf(n); return; } rest.held.delete(n); const g = given.get(n); if (g !== undefined) { caf(g); given.delete(n); } };
    rests.set(w, rest);
    watchRest(hx);
  } catch { /* another origin: the browser already pauses it */ }
}
const watched = new WeakSet<HTMLElement>();
function applyRest(hx: Hx, seen = hx.seen) {
  const w = hx.frame?.contentWindow, r = w && rests.get(w);
  if (!r) return;
  // (a page that is still drawing itself for the first time always runs)
  const on = hx.focused || !hx.el.classList.contains('is-ready') || (hx.live && seen && !gone(hx) && !hx.el.ownerDocument.documentElement.classList.contains('survival-open'));
  if (r.off === !on) return;
  r.off = !on;
  w!.document?.documentElement?.classList.toggle('hx-rest', !on);
  if (on) r.flush();
}
function watchRest(hx: Hx) {
  if (watched.has(hx.el)) { applyRest(hx, hx.seen); return; }
  watched.add(hx.el);
  const top = hx.el.ownerDocument.defaultView!;
  new top.IntersectionObserver(([e]) => { hx.seen = e.isIntersecting; applyRest(hx, hx.seen); }, { rootMargin: '200px' }).observe(hx.stage);
  top.addEventListener('viewchange', () => { for (const ms of [0, 400, 1500]) top.setTimeout(() => applyRest(hx, hx.seen), ms); });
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
  let pad = vw < 700 ? 14 : Math.max(24, Math.min(64, vw * 0.04));
  // responsive: room beside the window for the resize grips and below it for the tip
  if (hx.rs) pad = Math.max(pad, vw < 700 ? 26 : 40);
  const tip = hx.rs ? 48 : 0;
  const bar = hx.win.querySelector<HTMLElement>('.hx__bar')!.offsetHeight;
  const s = Math.min((vw - pad * 2) / hx.w, (vh - pad * 2 - bar - tip) / hx.h);
  const w = hx.lw * s, h = hx.h * s + bar;
  return { x: (vw - w) / 2, y: (vh - h - tip) / 2, w, h, s };
}
function place(hx: Hx) {
  const t = target(hx);
  hx.fs = t.s;
  Object.assign(hx.win.style, { left: `${t.x}px`, top: `${t.y}px`, width: `${t.w}px`, height: `${t.h}px` });
  const layer = hx.el.querySelector<HTMLElement>('.hx__layer')!;
  layer.style.setProperty('--wx', `${t.x}px`);
  layer.style.setProperty('--wy', `${t.y}px`);
  layer.style.setProperty('--ww', `${t.w}px`);
  layer.style.setProperty('--wh', `${t.h}px`);
  fit(hx, t.w);
}

/* ---------------------------------------------------------------- narrowing (responsive only)
   Either grip drags both edges symmetrically, so the window stays centred. The page keeps its
   focus-view scale and is laid out at the new width (down to 320 px); double-click resets. */
const MIN_W = 320;
const TIP = 'Try scaling it down to see the responsiveness';
function grips(hx: Hx) {
  const tipT = hx.el.querySelector<HTMLElement>('.hx__tip-t');
  let tipT0 = 0;
  const label = (live: boolean) => {
    if (!tipT) return;
    clearTimeout(tipT0);
    const w = Math.round(hx.lw);
    if (live) tipT.textContent = w >= hx.w ? `${w} px · full width` : `${w} px`;
    else tipT0 = hx.el.ownerDocument.defaultView!.setTimeout(() => { tipT.textContent = TIP; }, 1400);
  };
  const setW = (lw: number) => {
    hx.lw = Math.round(Math.min(hx.w, Math.max(Math.min(MIN_W, hx.w), lw)));
    sizeFrame(hx);
    place(hx);
  };
  hx.el.querySelectorAll<HTMLElement>('.hx__grip').forEach((g) => {
    const side = Number(g.dataset.side) || 1;
    g.addEventListener('pointerdown', (e) => {
      if (!hx.focused || e.button > 0) return;
      e.preventDefault();
      e.stopPropagation();
      g.setPointerCapture(e.pointerId);
      const x0 = e.clientX, w0 = hx.lw * hx.fs;
      hx.el.classList.add('is-sizing');
      label(true);
      const move = (ev: PointerEvent) => { setW((w0 + side * 2 * (ev.clientX - x0)) / hx.fs); label(true); };
      const up = () => {
        hx.el.classList.remove('is-sizing');
        g.removeEventListener('pointermove', move);
        g.removeEventListener('pointerup', up);
        g.removeEventListener('pointercancel', up);
        label(false);
      };
      g.addEventListener('pointermove', move);
      g.addEventListener('pointerup', up);
      g.addEventListener('pointercancel', up);
    });
    g.addEventListener('dblclick', (e) => { e.preventDefault(); setW(hx.w); label(true); label(false); });
  });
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
  if (hx.el.classList.contains('is-ready')) setLive(hx, true); else start(hx);
  quietVideos(hx);
  // the top layer paints above every z-index: the site's cursor joins it, above the window
  const cur = doc.querySelector<HTMLElement>('.cursor');
  if (cur && layer.matches(':popover-open')) { cur.setAttribute('popover', 'manual'); try { cur.showPopover(); } catch { cur.removeAttribute('popover'); } }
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
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); unfocus(hx); } }; // (not the router's too: that would leave the project)
  const onResize = () => place(hx);
  const onDown = (e: PointerEvent) => { if (e.target === shade) unfocus(hx); };
  const onWheel = (e: WheelEvent) => { if (!hx.win.contains(e.target as Node)) e.preventDefault(); };
  win.addEventListener('keydown', onKey, true);
  win.addEventListener('resize', onResize);
  layer.addEventListener('pointerdown', onDown);
  layer.addEventListener('wheel', onWheel, { passive: false });
  (hx as Hx & { off?: () => void }).off = () => {
    win.removeEventListener('keydown', onKey, true);
    win.removeEventListener('resize', onResize);
    layer.removeEventListener('pointerdown', onDown);
    layer.removeEventListener('wheel', onWheel);
  };
}

/** videos of the project that are playing behind the focused window wait until it's closed */
let quieted: HTMLVideoElement[] = [];
function quietVideos(hx: Hx) {
  quieted = Array.from(hx.el.closest('.pp')?.querySelectorAll('video') ?? []).filter((v) => !v.paused);
  quieted.forEach((v) => v.pause());
}

function unfocus(hx: Hx, instant = false) {
  if (!hx.focused) return;
  const doc = hx.el.ownerDocument, win = doc.defaultView!;
  const layer = hx.el.querySelector<HTMLElement>('.hx__layer')!;
  const shade = hx.el.querySelector<HTMLElement>('.hx__shade')!;
  (hx as Hx & { off?: () => void }).off?.();
  // back to the full page width first, so it shrinks into its slot at the right shape
  if (hx.lw !== hx.w) { hx.lw = hx.w; sizeFrame(hx); place(hx); }
  hx.el.classList.remove('is-sizing');
  const tipT = hx.el.querySelector<HTMLElement>('.hx__tip-t');
  if (tipT) tipT.textContent = TIP;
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
    const cur = doc.querySelector<HTMLElement>('.cursor[popover]');
    if (cur) { try { cur.hidePopover(); } catch { /* closed */ } cur.removeAttribute('popover'); }
    setLive(hx, false);
    fit(hx);
    if (!instant && !gone(hx)) quieted.forEach((v) => v.play().catch(() => {}));
    quieted = [];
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
