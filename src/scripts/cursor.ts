/**
 * Custom cursor (mouse / trackpad only): a white dot that
 * stretches along its direction of travel when it moves fast and rounds back when it
 * slows. It sits exactly on the pointer (no trailing lag); only its shape responds to
 * speed. One composited element, animated only while it moves.
 */
/** hook used by the survival game to resist / pin the cursor; null restores normal tracking */
export let setCursorResist: (fn: ((x: number, y: number) => { dx: number; dy: number }) | null) => void = () => {};

export function initCursor() {
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const dot = document.createElement('div');
  dot.className = 'cursor';
  dot.setAttribute('aria-hidden', 'true');
  document.body.append(dot);
  const html = document.documentElement;

  let x = -100, y = -100, px = -100, py = -100;
  // survival mode: red logos drag the cursor (viewport coords in, offset out)
  let resist: ((x: number, y: number) => { dx: number; dy: number }) | null = null;
  setCursorResist = (fn) => { resist = fn; kick(); };
  let vx = 0, vy = 0; // smoothed velocity, px per frame
  let raf = 0, moved = false;
  const MAX = 1.1; // longest stretch (× the dot's size)

  const frame = () => {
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
    dot.style.transform = `translate3d(${rx}px, ${ry}px, 0) rotate(${angle}rad) scale(${1 + s}, ${1 / (1 + s * 0.45)})`;
    raf = speed > 0.05 || resist ? requestAnimationFrame(frame) : 0;
  };
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };

  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') { dot.classList.remove('is-on'); return; }
    if (!html.classList.contains('has-cursor')) { html.classList.add('has-cursor'); px = e.clientX; py = e.clientY; }
    x = e.clientX; y = e.clientY; moved = true;
    dot.classList.add('is-on');
    kick();
  }, { passive: true });
  // bigger over things you can click
  document.addEventListener('pointerover', (e) => {
    const t = e.target as Element | null;
    dot.classList.toggle('is-link', !!t?.closest?.('a, button, [role="button"], .heart, .pcard, .nav-card, .lab-card, .email, .playground, .mockups'));
  }, { passive: true });
  html.addEventListener('pointerleave', () => dot.classList.remove('is-on'));
  window.addEventListener('blur', () => dot.classList.remove('is-on'));
}
