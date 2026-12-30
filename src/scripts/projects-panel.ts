/**
 * Projects on the home page (view "projects"): scrolling down makes the home Projects card grow
 * downwards. Its bottom edge stays where it is on the screen while the page moves up; below the side
 * columns it spreads to the full width, its title becomes the section's heading and the project
 * cards rise in. Fully open, the section fills the frame under the header (URL /#projects).
 *
 * Two layouts, same section (global.css, "Projects grows out of its home card"):
 *  - large screens (≥ 1100px): the page is moved by this script. The glass panels are painted on the
 *    fixed background canvas, and with native scrolling they would trail their cards (frame-sync.ts).
 *    It never rests half open: when the scrolling stops, it finishes the way it was going.
 *  - tablets and phones: the card is the last one of the page and already full width, so this is plain
 *    native scrolling; the frame's rounded bottom edge is the card's edge.
 *
 * Also the "projects" view for router.ts: open / close scroll there and back; stage / reveal are the
 * landing for a project's photo flying back into its card.
 */
import type { Mode, ViewController } from './router';
import { playWave, resetWave } from './text';
import { foldWith, resetFold } from './nav-fold';
import { onBeforeGlass } from './frame-sync';

export interface ProjectsPanelController extends ViewController {
  /** open at once, its cards held back (a photo is about to land in `card`) */
  stage(card: HTMLElement): void;
  /** the photo has landed on `card`: show it, then bring in everything else */
  reveal(card: HTMLElement): void;
  /** back to the top at once (nothing of the home page is showing) */
  toTop(): void;
  cardFor(slug: string): HTMLElement | null;
}

const GROW = 60; // px: the card first gets this much longer, then the base under it spreads
const SETTLE_AFTER = 170; // ms without input before it finishes opening / closing
const root = document.documentElement;
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const inOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const out = (t: number) => 1 - (1 - t) ** 3;

/** @param onScrolled the visitor scrolled the section open or closed (no link, no router involved) */
export function createProjectsPanel(onScrolled: (open: boolean) => void): ProjectsPanelController | null {
  const q = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s);
  const page = q('.page'), home = q('.home'), scroller = q('.home__scroll'), track = q('.home__track'), grid = q('.home .grid');
  const section = q('#projects'), card = q('.nav-card.area-proj'), title = q('.projects__title');
  if (!page || !home || !scroller || !track || !grid || !section || !card || !title) return null;
  const neck = q('.projects__neck')!;
  const corners = Array.from(document.querySelectorAll<HTMLElement>('.projects__corner'));
  const melt = card.querySelector<HTMLElement>('.nav-card__melt')!, cue = card.querySelector<HTMLElement>('.nav-card__cue')!;
  const cardTitle = card.querySelector<HTMLElement>('.nav-card__title')!, cardIcon = card.querySelector<Element>('.nav-card__footer .card-px')!;
  const cards = () => Array.from(section.querySelectorAll<HTMLElement>('.pcard'));
  const stackedMq = matchMedia('(max-width: 1099px)');
  const calmMq = matchMedia('(prefers-reduced-motion: reduce)');
  const stacked = () => stackedMq.matches;
  /** something else is on screen: hands off */
  const busy = () => !root.classList.contains('revealed') || root.matches('.view-open, .home-holding, .survival-open') || !!document.querySelector('.lightbox');

  /* ---------- Measures (all relative to the track, so they hold wherever it is scrolled to) ---------- */
  type Item = { el: HTMLElement; top: number; from: number; shown: number; waved: boolean };
  let H = 0, W = 0, room = 0, gap = 16, L = 0, S = 0, R = 22, head = 100; // frame, the header's room inside it (phones), gap, the card's left edge, section height, corner radius, heading row
  let D = 1, max = 0, cardTop = 0; // scroll distance to fully open / to the end; the card's top
  let t0 = 22, t1 = 54, titleH = 54, x0 = 0, c0 = 0; // title: size on the card / as the heading, where it sits on the card
  let items: Item[] = [];
  const measure = () => {
    const t = track.getBoundingClientRect(), c = card.getBoundingClientRect();
    const ti = cardTitle.getBoundingClientRect(), ic = cardIcon.getBoundingClientRect();
    if (!c.width) return;
    const cs = getComputedStyle(title);
    room = parseFloat(getComputedStyle(scroller).paddingTop) || 0;
    H = scroller.clientHeight - room; W = t.width;
    gap = parseFloat(getComputedStyle(grid).rowGap) || 16;
    R = parseFloat(getComputedStyle(card).borderTopLeftRadius) || 22;
    L = c.left - t.left; cardTop = c.top - t.top;
    S = section.offsetHeight;
    head = parseFloat(getComputedStyle(section).paddingTop) || 100;
    t0 = parseFloat(getComputedStyle(cardTitle).fontSize); t1 = parseFloat(cs.fontSize); titleH = title.offsetHeight;
    title.style.setProperty('--icon', `${(ic.width / t0).toFixed(3)}em`);
    title.style.setProperty('--icon-gap', `${((ti.left - ic.right) / t0).toFixed(3)}em`);
    x0 = ic.left - t.left; c0 = (ic.top + ic.bottom) / 2 - t.top;
    D = Math.max(1, grid.offsetHeight + gap);
    max = stacked() ? Math.max(0, scroller.scrollHeight - scroller.clientHeight) : D + Math.max(0, S - H);
    const old = new Map(items.map((i) => [i.el, i]));
    const list = cards(), firstTop = list[0]?.offsetTop ?? 0;
    items = list.map((el) => {
      // large screens: when each card comes in, as a share of the opening: middle ones first, the second row later
      const row = el.offsetTop > firstTop + 4 ? 1 : 0;
      const side = Math.abs(el.offsetLeft + el.offsetWidth / 2 - W / 2) > el.offsetWidth / 2;
      const from = row ? (side ? 0.62 : 0.56) : side ? 0.19 : 0.1;
      const was = old.get(el);
      return { el, top: section.offsetTop + el.offsetTop, from, shown: -1, waved: was?.waved ?? false };
    });
  };

  /* ---------- Painting one scroll position ---------- */
  let y = 0; // px scrolled
  const show = (i: Item, v: number, rise: number) => {
    if (v === i.shown) return;
    i.shown = v;
    i.el.style.opacity = v === 1 ? '' : v.toFixed(3);
    i.el.style.translate = v === 1 ? '' : `0 ${((1 - v) * rise).toFixed(1)}px`;
    if (v > 0.35 && !i.waved) { i.waved = true; playWave(i.el, 0.05); }
  };
  const paint = () => {
    const up = y > 0.5, st = stacked();
    if (root.classList.contains('home-scrolled') !== up) {
      root.classList.toggle('home-scrolled', up);
      if (up) window.dispatchEvent(new Event('projectsnear')); // hover previews can start loading
      else { resetWave(section); for (const i of items) i.waved = false; }
    }
    root.classList.toggle('home-rides', up && st); // its glass is CSS while the browser scrolls it (fluid.ts leaves it out)
    const k = clamp(y / D);
    // square bottom corners once the base is behind them: rounded ones would show as a hairline on it
    card.style.borderBottomLeftRadius = card.style.borderBottomRightRadius = up ? `${st ? 0 : Math.max(0, R - y)}px` : '';
    if (st) {
      const e = clamp(y / 220), s = mix(t0 / t1, 1, e);
      track.style.transform = '';
      section.style.clipPath = '';
      title.style.transform = `translate(${x0.toFixed(2)}px, ${(c0 - titleH / 2 - ((s * t1 - t0) / 2)).toFixed(2)}px) scale(${s.toFixed(4)})`;
      melt.style.opacity = String(clamp(y / 60));
      cue.style.opacity = String(1 - clamp(y / 60));
      for (const i of items) show(i, clamp((y + H - i.top - 20) / 150), 40);
      if (section.inert) section.inert = false;
      if (grid.inert) grid.inert = false;
      root.classList.remove('home-away');
      return;
    }
    const w = clamp((k - 0.09) / 0.41), e = w * w * (3 - 2 * w); // how far the base has spread
    const g = Math.min(y, GROW), side = L * (1 - e), r = Math.min(R, e * L);
    track.style.transform = up ? `translate3d(0, ${(-y).toFixed(2)}px, 0)` : '';
    section.style.clipPath = `inset(0 ${side.toFixed(2)}px ${Math.max(0, S - Math.max(0, y - gap)).toFixed(2)}px ${side.toFixed(2)}px round ${r.toFixed(2)}px ${r.toFixed(2)}px ${R}px ${R}px)`;
    Object.assign(neck.style, { left: `${L}px`, width: `${W - 2 * L}px`, top: `${H - 2 * R}px`, height: `${2 * R + g}px` });
    corners.forEach((c, i) => {
      c.style.left = `${i ? W - L : L - gap}px`;
      c.style.top = `${H}px`;
      c.style.transform = `scale(${clamp(e * 12).toFixed(3)})`;
    });
    const end = H + gap + head * 0.46;
    title.style.transform = `translate(${mix(x0, 28, e).toFixed(2)}px, ${(c0 + g + (end - c0 - GROW) * e - titleH / 2).toFixed(2)}px) scale(${mix(t0 / t1, 1, e).toFixed(4)})`;
    melt.style.opacity = String(clamp(k * 8));
    cue.style.opacity = String(clamp(1 - k * 9));
    for (const i of items) show(i, clamp((k - i.from) / 0.24), 56);
    if (section.inert !== k < 0.5) section.inert = k < 0.5;
    if (grid.inert !== k >= 0.5) grid.inert = k >= 0.5;
    // fully open: nothing of the grid shows, so what runs in it (game, carousel, covers) rests
    const away = k > 0.985;
    if (root.classList.contains('home-away') !== away) {
      root.classList.toggle('home-away', away);
      if (!away && !root.classList.contains('view-open')) window.dispatchEvent(new Event('homeback'));
    }
    window.dispatchEvent(new Event('homemove'));
  };

  /* ---------- Open or closed, and telling the router ---------- */
  let open = false, byLink = false;
  const past = () => (stacked() ? y >= cardTop * 0.6 : y >= D * 0.5);
  const track_ = () => {
    if (byLink || busy()) return;
    const now = past();
    if (now === open) return;
    open = now;
    onScrolled(open);
  };

  /* ---------- Moving (large screens: this script; else only for links) ---------- */
  let goal = 0, glide = true, moving = false, raf = 0, lastT = 0, ranAt = -1;
  let tween: { from: number; to: number; t0: number; ms: number; ease: (t: number) => number } | null = null;
  const place = (v: number) => {
    y = clamp(v, 0, max);
    if (y < 0.5) y = 0;
    if (stacked()) { scroller.scrollTop = y; }
    paint();
    track_();
  };
  const run = (now: number) => {
    if (now === ranAt) return; // already done this frame (frame-sync.ts)
    ranAt = now;
    if (tween) {
      if (!tween.t0) tween.t0 = now;
      const p = clamp((now - tween.t0) / tween.ms), to = tween.to;
      place(mix(tween.from, to, tween.ease(p)));
      if (p >= 1) { tween = null; byLink = false; goal = to; moving = false; track_(); }
      return;
    }
    const n = lastT ? clamp((now - lastT) / (1000 / 60), 0.25, 4) : 1;
    lastT = now;
    const d = goal - y;
    if (Math.abs(d) < 0.4) { place(goal); moving = false; return; }
    place(glide && !calmMq.matches ? y + d * (1 - 0.8 ** n) : goal);
  };
  const loop = (now: number) => { raf = 0; if (moving) run(now); if (moving) raf = requestAnimationFrame(loop); };
  const start = () => { if (!moving) lastT = 0; moving = true; if (!raf) raf = requestAnimationFrame(loop); };
  onBeforeGlass((now) => { if (moving) run(now); });
  const stop = () => { moving = false; tween = null; byLink = false; };
  const goTo = (to: number, ms: number, ease = inOut) => {
    moving = false;
    to = clamp(to, 0, max);
    if (calmMq.matches || Math.abs(to - y) < 1) { tween = null; goal = to; place(to); byLink = false; return; }
    tween = { from: y, to, t0: 0, ms, ease };
    start();
  };
  const openAt = () => (stacked() ? Math.min(max, cardTop + room) : D);

  let dir = 1, idle = 0;
  const settle = () => {
    clearTimeout(idle);
    idle = window.setTimeout(() => {
      if (tween || stacked() || busy() || calmMq.matches || goal <= 0 || goal >= D) return;
      // a tiny nudge doesn't count
      const to = dir > 0 ? (goal > D * 0.04 ? D : 0) : goal < D * 0.96 ? 0 : D;
      goTo(to, 380 + 420 * Math.abs(to - y) / D, out);
    }, SETTLE_AFTER);
  };
  /** the visitor scrolls by dy (large screens) */
  const push = (dy: number, smooth: boolean) => {
    if (tween) {
      if (Math.sign(dy) === Math.sign(tween.to - tween.from)) return; // on its way there already (a trackpad's momentum)
      stop();
      goal = y;
    }
    dir = Math.sign(dy);
    if (!moving) goal = y;
    goal = clamp(goal + dy, 0, max);
    glide = smooth;
    start();
    settle();
  };

  page.addEventListener('wheel', (e) => {
    if (busy() || e.ctrlKey) return;
    if (stacked()) { // over the header and margins too
      if (!(e.target as Element).closest('.home__scroll')) scroller.scrollTop += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      return;
    }
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * H : e.deltaY;
    if (!dy || Math.abs(e.deltaX) > Math.abs(dy)) return;
    // at the top the mockups strip keeps its own wheel; once the page has moved, the wheel is the page's
    if (y === 0 && goal === 0 && (dy < 0 || (e.target as Element).closest('.mockups'))) return;
    e.preventDefault();
    e.stopPropagation();
    push(dy, Math.abs(dy) >= 40 || (moving && glide));
  }, { passive: false, capture: true });

  // touch on a large screen (a tablet held sideways): the finger moves the page, letting go settles it
  let ty = 0, touching = false;
  page.addEventListener('touchstart', (e) => {
    touching = !stacked() && !busy() && e.touches.length === 1 && !(y === 0 && (e.target as Element).closest('.mockups, .playground'));
    ty = e.touches[0].clientY;
  }, { passive: true });
  page.addEventListener('touchmove', (e) => {
    if (!touching) return;
    const dy = ty - e.touches[0].clientY;
    ty = e.touches[0].clientY;
    if (!dy || (y === 0 && dy < 0)) return;
    if (e.cancelable) e.preventDefault();
    push(dy, false);
    clearTimeout(idle); // not while the finger is down
  }, { passive: false });
  for (const t of ['touchend', 'touchcancel']) page.addEventListener(t, () => { if (touching) { touching = false; if (y > 0) settle(); } });

  scroller.addEventListener('scroll', () => {
    if (!stacked()) { if (scroller.scrollTop) scroller.scrollTop = 0; return; }
    if (tween) return;
    y = clamp(scroller.scrollTop, 0, max);
    paint();
    track_();
  }, { passive: true });
  for (const t of ['wheel', 'touchstart'] as const) scroller.addEventListener(t, () => { if (stacked() && tween) { stop(); track_(); } }, { passive: true });

  // keyboard
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || busy()) return;
    const el = e.target as HTMLElement;
    if (el.closest('input, textarea, select, [contenteditable]') || (e.key === ' ' && el.closest('a, button'))) return;
    const by = { ArrowDown: 90, ArrowUp: -90, PageDown: H * 0.9, PageUp: -H * 0.9, ' ': (e.shiftKey ? -1 : 1) * H * 0.9, End: 1e6, Home: -1e6 }[e.key];
    if (!by) return;
    e.preventDefault();
    if (stacked()) scroller.scrollBy({ top: by, behavior: calmMq.matches ? 'auto' : 'smooth' });
    else push(by, true);
  });

  /* ---------- Layout changes ---------- */
  const relay = () => {
    measure();
    if (tween) return;
    // keeps what it was showing: open stays open, closed stays closed. (Never write scrollTop where the
    // browser scrolls: that would stop a fling)
    goal = y = stacked() ? clamp(scroller.scrollTop, 0, max) : open ? clamp(y, D, max) : 0;
    for (const i of items) i.shown = -1;
    paint();
  };
  stackedMq.addEventListener('change', () => { stop(); measure(); y = goal = open ? openAt() : 0; scroller.scrollTop = stacked() ? y : 0; for (const i of items) i.shown = -1; paint(); });
  new ResizeObserver(relay).observe(grid); // (not the frame: that one changes while the header folds)
  document.fonts?.ready.then(relay);
  measure();
  paint();
  root.classList.add('home-ready');

  foldWith({ frame: home, scroller, view: 'home', media: '(max-width: 639px)', live: () => !busy(), on: () => !root.matches('.view-open, .survival-open'), glass: true });
  // decode the project photos in idle time, before they're scrolled in
  const later = (cb: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(cb, { timeout: 5000 }) : setTimeout(cb, 1500));
  later(() => section.querySelectorAll<HTMLImageElement>('img').forEach((i) => { i.loading = 'eager'; i.decode().catch(() => {}); }));

  /* ---------- As a view ---------- */
  let clearing = 0;
  const jump = (to: number) => { stop(); clearTimeout(clearing); clearTimeout(idle); goal = clamp(to, 0, max); for (const i of items) i.shown = -1; place(goal); };
  const show_ = (mode: Mode) => {
    clearTimeout(clearing);
    measure();
    open = true;
    if (mode === 'flip') {
      byLink = true;
      const kb = document.activeElement === card && card.matches(':focus-visible');
      goTo(openAt(), 950);
      if (kb) section.focus({ preventScroll: true });
    } else jump(openAt());
  };
  const hide = (mode: Mode) => {
    open = false;
    if (mode === 'flip') { byLink = true; goTo(0, 850); return; }
    // to another view: the home page fades out as it is, and goes back to the top once it's gone
    clearing = window.setTimeout(() => { if (root.classList.contains('view-open')) jump(0); }, 420);
  };
  const toTop = () => { open = false; jump(0); };
  const stage = (target: HTMLElement) => {
    measure();
    open = true;
    section.classList.add('is-staging');
    const i = items.find((v) => v.el === target);
    if (stacked()) {
      resetFold();
      const seen = i && i.top >= y && i.top + target.offsetHeight <= y + H; // where it was left, if the card is there
      jump(seen ? y : clamp((i?.top ?? cardTop) - (H - target.offsetHeight) / 2, openAt(), max));
    } else jump(Math.max(openAt(), i ? i.top + target.offsetHeight + gap - H : 0));
  };
  const reveal = (target: HTMLElement) => {
    target.classList.add('is-target'); // the landed card is simply there
    section.classList.remove('is-staging');
    section.classList.add('is-arriving');
    playWave(section, 0.2);
    setTimeout(() => { target.classList.remove('is-target'); section.classList.remove('is-arriving'); }, 1300);
  };
  const cardFor = (slug: string) => section.querySelector<HTMLElement>(`.pcard[href="/projects/${slug}/"]`);

  return { open: show_, close: hide, isOpen: () => open, stage, reveal, toTop, cardFor };
}
