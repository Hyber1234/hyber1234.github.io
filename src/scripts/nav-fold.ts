/**
 * The folding header: scrolling down folds it up into its top edge, tied to the scroll distance
 * (slow scroll, slow fold), and scrolling up unfolds it the same way in half the distance. Used by the project pages
 * (phones, tablets, laptops) and the home page (phones); never on large desktop screens.
 *
 * A view that takes part is a `frame` (position: fixed under the header, overflow hidden) with a
 * `scroller` inside that hangs from the frame's bottom at its full height and has the header's
 * room as padding on top. Only the frame's top edge moves, so the content never shifts.
 * Looks and layout: global.css, .header.is-folding and the media queries around it.
 */
type Part = { frame: HTMLElement; scroller: HTMLElement; media: MediaQueryList; view: string; live: () => boolean; last: number;
  /** taking part right now (default: its view is open) */ on?: () => boolean;
  /** the header keeps its canvas glass here until it actually folds */ glass?: boolean };

const root = document.documentElement;
const parts: Part[] = [];
const UNFOLD = 240, SETTLE_AFTER = 600; // ms
let header: HTMLElement | null = null;
let fold = 0, raf = 0, goal = 0, run = 0, idle = 0, touching = false;

/** the header and the gap under it */
const room = () => (header ? parseFloat(root.style.getPropertyValue('--view-top')) - header.offsetTop || 0 : 0);
const current = () => parts.find((p) => p.media.matches && (p.on ? p.on() : root.classList.contains(`view-${p.view}`)));
const setFold = (f: number) => {
  fold = Math.max(0, Math.min(1, f));
  const top = fold ? `calc(var(--view-top) - ${(room() * fold).toFixed(2)}px)` : '';
  for (const p of parts) p.frame.style.top = p.media.matches ? top : '';
  header?.style.setProperty('--nav-k', String(Math.max(0.001, 1 - fold)));
  header?.classList.toggle('is-folding', fold > 0);
  header?.classList.toggle('is-folded', fold === 1);
  // its glass is CSS while it can fold (fluid.ts leaves it out): canvas glass would trail it
  root.classList.toggle('nav-hides', fold > 0 || (!!current() && !current()!.glass));
};
const stop = () => { cancelAnimationFrame(raf); raf = 0; };
const foldInto = (to: number, ms: number) => {
  if (raf && goal === to) return;
  stop();
  goal = to;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setFold(to); return; }
  const from = fold, t0 = performance.now();
  const step = (now: number) => {
    const t = Math.max(0, Math.min(1, (now - t0) / ms));
    setFold(from + (to - from) * (1 - (1 - t) ** 3));
    raf = t < 1 ? requestAnimationFrame(step) : 0;
  };
  raf = requestAnimationFrame(step);
};
/** open again at once, without the animation */
export const resetFold = () => { stop(); setFold(0); };

// never left half folded: once the scrolling rests it finishes the way it was going (at the top: open)
const settle = (p: Part) => {
  clearTimeout(idle);
  idle = window.setTimeout(() => {
    if (touching) return settle(p);
    if (fold > 0 && fold < 1 && !raf) foldInto(run > 0 && p.last > room() * 0.6 ? 1 : 0, 450);
  }, SETTLE_AFTER);
};

export function foldWith(o: Omit<Part, 'last' | 'media'> & { media: string }) {
  const p: Part = { ...o, media: matchMedia(o.media), last: 0 };
  const { scroller } = p;
  if (!parts.length) {
    header = document.getElementById('header');
    const onView = () => { run = 0; if (fold) foldInto(0, UNFOLD); else setFold(0); };
    header?.addEventListener('focusin', () => { if (fold) foldInto(0, UNFOLD); });
    window.addEventListener('viewchange', onView);
    window.addEventListener('resize', () => { if (fold) setFold(fold); });
  }
  parts.push(p);
  p.media.addEventListener('change', resetFold);
  scroller.addEventListener('scroll', () => {
    const top = Math.max(0, Math.min(scroller.scrollHeight - scroller.clientHeight, scroller.scrollTop)); // (rubber-banding isn't scrolling)
    const d = top - p.last;
    p.last = top;
    if (!d || current() !== p || !p.live()) return;
    run = Math.sign(d) === Math.sign(run) ? run + d : d;
    if (Math.abs(run) < 3 && top > 0) return; // a trembling finger
    stop();
    // gone after scrolling down twice its height, back after scrolling up half as far; always whole at the very top
    const r = Math.max(1, room()), f = Math.min(fold + d / (d > 0 ? 2 * r : r), top / r);
    if (f !== fold) setFold(f);
    settle(p);
  }, { passive: true });
  scroller.addEventListener('touchstart', () => { touching = true; }, { passive: true });
  for (const t of ['touchend', 'touchcancel']) scroller.addEventListener(t, () => { touching = false; }, { passive: true });
  setFold(fold);
}
