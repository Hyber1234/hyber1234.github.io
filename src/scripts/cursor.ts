/**
 * Custom cursor (mouse / trackpad only): a white dot that
 * stretches along its direction of travel when it moves fast and rounds back when it
 * slows. It sits exactly on the pointer (no trailing lag); only its shape responds to
 * speed. Over anything interactive it morphs into a ring with a small dot in the middle
 * (the dot shrinks while a ring grows out of its edge). It blends by difference, so it is
 * white on dark backgrounds and dark on light ones.
 */
import { isLite } from './perf';
/** hook used by the survival game to resist / pin the cursor; null restores normal tracking */
export let setCursorResist: (fn: ((x: number, y: number) => { dx: number; dy: number }) | null) => void = () => {};

export function initCursor() {
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const dot = document.createElement('div');
  dot.className = 'cursor';
  dot.setAttribute('aria-hidden', 'true');
  const shape = document.createElement('div');
  shape.className = 'cursor__shape';
  shape.innerHTML = '<span class="cursor__ring"></span><span class="cursor__dot"></span>';
  dot.append(shape);
  document.body.append(dot);
  const html = document.documentElement;

  let x = -100, y = -100, px = -100, py = -100;
  // survival mode: red logos drag the cursor (viewport coords in, offset out)
  let resist: ((x: number, y: number) => { dx: number; dy: number }) | null = null;
  setCursorResist = (fn) => { resist = fn; kick(); };
  let vx = 0, vy = 0; // smoothed velocity, px per frame
  let raf = 0, moved = false;
  const MAX = 1.1; // longest stretch (× the dot's size)

  let look = false; // the pointer moved / something slid under it: see what's below, once per frame
  // lite mode shows the system cursor instead; survival still needs this one (it's the weapon)
  const off = () => isLite() && !html.classList.contains('survival-open');
  const frame = () => {
    if (off()) { raf = 0; return; }
    if (look) { look = false; probe(); }
    const dx = moved ? x - px : 0, dy = moved ? y - py : 0;
    moved = false;
    px = x; py = y;
    vx += (dx - vx) * 0.35;
    vy += (dy - vy) * 0.35;
    const speed = Math.hypot(vx, vy);
    const s = Math.min(speed / 28, MAX);
    const angle = Math.atan2(vy, vx);
    const r = resist ? resist(x, y) : null;
    const rx = x + (r?.dx ?? 0), ry = y + (r?.dy ?? 0);
    dot.style.transform = `translate3d(${rx}px, ${ry}px, 0)`;
    // stretch along the direction of travel without turning the shape itself
    shape.style.transform = s > 0.002 ? `rotate(${angle}rad) scale(${1 + s}, ${1 / (1 + s * 0.45)}) rotate(${-angle}rad)` : '';
    raf = speed > 0.05 || resist ? requestAnimationFrame(frame) : 0;
  };
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };

  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') { dot.classList.remove('is-on'); return; }
    if (!html.classList.contains('has-cursor')) { html.classList.add('has-cursor'); px = e.clientX; py = e.clientY; }
    x = e.clientX; y = e.clientY; moved = true;
    dot.classList.add('is-on');
    look = true;
    kick();
  }, { passive: true });
  // ring + dot over anything you can click: links, buttons, cards, every image that opens in
  // the viewer, carousel slides … The game areas keep their own cursor (a bigger dot: in
  // survival mode it is the weapon, and its size is its hit area).
  const INTERACTIVE = [
    'a[href]', 'button:not(:disabled)', 'summary', 'select', 'label[for]',
    'input:is([type="button"], [type="submit"], [type="reset"], [type="checkbox"], [type="radio"], [type="range"], [type="color"], [type="file"])',
    '[role="button"]', '[role="link"]', '[role="tab"]', '[role="menuitem"]', '[role="option"]', '[role="checkbox"]', '[role="switch"]',
    '[onclick]', '[data-zoom]', '[data-zoomable]', '[data-lightbox]', '.heart', '.pcard', '.nav-card', '.lab-card', '.email',
    '.mockups', '.mockups__item', '.blk-car__slide', '.blk-split__media img', '.blk-split__media video', '.lightbox__img', '.lab__viewport img',
  ].join(', ');
  const GAME = '.playground, .survival__stage';
  let lastEl: Element | null = null;
  let frameLink = false; // what's under the pointer inside an HTML embed (reported by the embed)
  const classify = (t: Element | null) => {
    if (t === lastEl) return;
    lastEl = t;
    if (t?.classList?.contains('hx__frame')) { dot.classList.remove('is-game'); dot.classList.toggle('is-link', frameLink); return; }
    const game = !!t?.closest?.(GAME) && !t?.closest?.('button, a[href]');
    dot.classList.toggle('is-game', game);
    dot.classList.toggle('is-link', !game && !!t?.closest?.(INTERACTIVE));
  };
  // what's under the cursor: the element itself (never just its container), re-checked as the
  // pointer moves and a few times a second while it rests, so content that slides underneath a
  // still cursor (the drifting carousel, a view opening) is picked up too
  const probe = () => { if (!off() && x >= 0 && dot.classList.contains('is-on')) classify(document.elementFromPoint(x, y)); };
  document.addEventListener('pointerover', () => { look = true; kick(); }, { passive: true });
  window.addEventListener('scroll', () => { look = true; kick(); }, { passive: true, capture: true });
  setInterval(probe, 160);
  // HTML embeds (scripts/html-embed.ts) hide the system cursor inside their page and pass its
  // moves up here, already mapped to this window's coordinates, so the same cursor carries on
  window.addEventListener('hx-pointer', (e) => {
    const d = (e as CustomEvent<{ x: number; y: number; link: boolean }>).detail;
    if (!html.classList.contains('has-cursor')) return;
    x = d.x; y = d.y; moved = true;
    frameLink = d.link;
    look = false;
    lastEl = document.elementFromPoint(x, y);
    dot.classList.add('is-on');
    dot.classList.remove('is-game');
    dot.classList.toggle('is-link', d.link);
    kick();
  });
  // a fullscreen video (or embed) covers the whole page, this cursor included, and nothing can be
  // drawn on top of it: hand back the system cursor until it closes. Survival mode puts the whole
  // page in fullscreen, so the dot is still inside it and stays.
  const fsChange = () => {
    const d = document as Document & { webkitFullscreenElement?: Element };
    const fs = d.fullscreenElement ?? d.webkitFullscreenElement;
    html.classList.toggle('native-fs', !!fs && !fs.contains(dot));
  };
  document.addEventListener('fullscreenchange', fsChange);
  document.addEventListener('webkitfullscreenchange', fsChange);
  const inEmbed = () => !!(document.activeElement as Element | null)?.classList?.contains('hx__frame');
  html.addEventListener('pointerleave', () => dot.classList.remove('is-on'));
  // clicking into an embed moves focus into its page (the window "blurs"): keep the cursor
  window.addEventListener('blur', () => setTimeout(() => { if (!inEmbed()) dot.classList.remove('is-on'); }, 0));
}
