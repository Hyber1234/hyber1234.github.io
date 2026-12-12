/**
 * Phone-style rubber-band overscroll at the bottom of the page.
 * Pulling past the end stretches the page up with resistance and reveals a
 * message underneath. When the user stops, the message is held on screen for
 * at least HOLD_MS (even after a tiny nudge) before the page springs back.
 */
const HOLD_MS = 550; // minimum time the message stays readable
const IDLE_MS = 140; // no wheel input for this long = "stopped scrolling"
const GESTURE_GAP = 320; // ms of wheel silence that ends a gesture — trackpad momentum
                         // keeps firing wheel events after the fingers lift; those must not
                         // start a second pull once the page has sprung back
const REVEAL = 64; // px the page settles at so the message is fully visible
const DIMENSION = 320; // rubber-band resistance (bigger = stretchier)
const SPRING = 'transform 0.55s cubic-bezier(0.18, 0.89, 0.32, 1.12)';
const SETTLE = 'transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1)';

// iOS-style rubber band: grows quickly at first, then resists more and more.
const rubber = (raw: number) => DIMENSION * (1 - 1 / ((raw * 0.55) / DIMENSION + 1));

type Opts = {
  /** the gesture may run (default: the home page, i.e. no view open) */
  enabled?: () => boolean;
  /** the content can't scroll any further down (default: the window is at its bottom) */
  atBottom?: () => boolean;
  /** handle touch too (default true) */
  touch?: boolean;
  /** stacking for the message while this target pulls (a view sits above the home page) */
  labelZ?: string;
};
export function initOverscroll(page: HTMLElement, label: HTMLElement, opts: Opts = {}) {
  let raw = 0; // accumulated pull distance
  let offset = 0; // rendered offset
  let shownAt = 0; // when the message became readable
  let idleTimer = 0;
  let holdTimer = 0;
  let releasing = false;

  const atBottom = opts.atBottom ?? (() =>
    window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 1);

  const render = (o: number, transition = 'none') => {
    offset = o;
    page.style.transition = transition;
    page.style.transform = o ? `translate3d(0, ${-o}px, 0)` : '';
    label.style.setProperty('--reveal', String(Math.min(1, o / REVEAL)));
    if (opts.labelZ) label.style.zIndex = o ? opts.labelZ : '';
    if (o >= REVEAL * 0.85 && !shownAt) shownAt = performance.now();
  };

  const springBack = () => {
    spent = performance.now() - lastWheel < GESTURE_GAP; // still mid-gesture → ignore the rest of it
    releasing = true;
    raw = 0;
    shownAt = 0;
    render(0, SPRING);
    window.setTimeout(() => { releasing = false; }, 550);
  };

  const release = () => {
    clearTimeout(idleTimer);
    clearTimeout(holdTimer);
    if (!offset) return;
    // make sure the message is actually visible, then keep it up long enough to read
    if (offset < REVEAL) {
      render(REVEAL, SETTLE);
      shownAt = shownAt || performance.now();
    }
    const left = HOLD_MS - (performance.now() - shownAt);
    holdTimer = window.setTimeout(springBack, Math.max(0, left));
  };

  const pull = (amount: number) => {
    clearTimeout(holdTimer);
    releasing = false;
    raw = Math.max(0, raw + amount);
    render(rubber(raw));
  };

  /* ---------- Mouse wheel / trackpad ---------- */
  let lastWheel = 0;
  let spent = false; // this gesture already showed the message
  // a view (projects, about, a project) is open: its own container scrolls — stay out of it
  const viewOpen = opts.enabled ? () => !opts.enabled!() : () => document.documentElement.classList.contains('view-open');
  // Listeners sit on the home page element, not the window: a non-passive wheel/touchmove
  // listener on the window makes the browser wait for the main thread before scrolling
  // ANY scroller — the project / about views would scroll on the main thread too.
  page.addEventListener('wheel', (e) => {
    if (viewOpen()) return;
    if (e.defaultPrevented) return; // the carousel handled it
    const now = performance.now();
    const newGesture = now - lastWheel > GESTURE_GAP;
    lastWheel = now;
    if (newGesture) spent = false;
    if (spent) { if (e.cancelable) e.preventDefault(); return; } // swallow the momentum tail
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    const pulling = dy > 0 && atBottom();
    if (!pulling && !(offset > 0 && dy < 0)) return;
    if (releasing && dy > 0) {
      // grabbing it again mid-spring continues from where it is
      raw = offset * 2;
    }
    e.preventDefault();
    pull(dy);
    clearTimeout(idleTimer);
    idleTimer = window.setTimeout(release, IDLE_MS);
  }, { passive: false });

  /* ---------- Touch ---------- */
  if (opts.touch === false) return { reset: () => { clearTimeout(idleTimer); clearTimeout(holdTimer); raw = 0; shownAt = 0; render(0); } };
  let startY = 0;
  let touching = false;
  let ignore = false;
  page.addEventListener('touchstart', (e) => {
    const t = e.target as Element | null;
    // let the carousel and the logo playground keep their own gestures
    ignore = !!t?.closest('.mockups, .playground') || viewOpen();
    startY = e.touches[0].clientY;
    touching = true;
    raw = offset * 2;
  }, { passive: true });
  page.addEventListener('touchmove', (e) => {
    if (!touching || ignore) return;
    const y = e.touches[0].clientY;
    const dy = startY - y; // >0 = finger moving up = scrolling down
    startY = y;
    if ((dy > 0 && atBottom()) || offset > 0) {
      e.preventDefault();
      pull(dy * 1.4);
    }
  }, { passive: false });
  const touchEnd = () => {
    if (!touching) return;
    touching = false;
    if (!ignore) release();
  };
  window.addEventListener('touchend', touchEnd);
  window.addEventListener('touchcancel', touchEnd);
  return { reset: () => { clearTimeout(idleTimer); clearTimeout(holdTimer); raw = 0; shownAt = 0; render(0); } };
}
