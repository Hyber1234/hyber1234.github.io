/**
 * Pointer-driven card effects (mouse / pen only):
 *  - Proximity: every card's outline gets brighter and slightly thicker as the cursor
 *    approaches it (CSS reads the 0..1 value from --p).
 *  - Tilt: the About me / Projects photos tilt in 3D towards the cursor.
 */
const PROX = {
  SELECTOR: '.card, .socials__link',
  RANGE: 220, // px from a card's edge where the effect starts
  EASE: 0.18, // smoothing per frame (higher = snappier)
};
const TILT = {
  SELECTOR: '.nav-card',
  MAX: 7, // degrees of tilt at the card's edge (corners are capped to the same amount)
  SCALE: 1.16, // zoom so the tilted image always covers the card, even at the corners
  PERSPECTIVE: 1400, // px — flatter perspective keeps the far edge from shrinking away
  EASE: 0.12,
};

export function initPointerEffects() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const cards = Array.from(document.querySelectorAll<HTMLElement>(PROX.SELECTOR)).map((el) => ({ el, p: 0 }));
  const tilts = Array.from(document.querySelectorAll<HTMLElement>(TILT.SELECTOR))
    .map((el) => ({ el, img: el.querySelector<HTMLElement>('.nav-card__cover'), rx: 0, ry: 0, s: 1 }))
    .filter((t) => t.img);

  let mx = -1e5, my = -1e5; // cursor (off-screen until it moves)
  let raf = 0;

  const frame = () => {
    let busy = false;

    for (const c of cards) {
      const b = c.el.getBoundingClientRect();
      // distance from the cursor to the card's box (0 when inside)
      const dx = Math.max(b.left - mx, 0, mx - b.right);
      const dy = Math.max(b.top - my, 0, my - b.bottom);
      const d = Math.hypot(dx, dy);
      const t = Math.max(0, 1 - d / PROX.RANGE);
      const target = t * t * (3 - 2 * t); // smoothstep: gentle far away, strong up close
      c.p += (target - c.p) * PROX.EASE;
      if (Math.abs(target - c.p) > 0.002) busy = true;
      else c.p = target;
      c.el.style.setProperty('--p', c.p.toFixed(3));
    }

    for (const t of tilts) {
      const b = t.el.getBoundingClientRect();
      const inside = mx >= b.left && mx <= b.right && my >= b.top && my <= b.bottom;
      // -1..1 across the card; the side under the cursor presses away from the viewer
      let nx = inside ? ((mx - b.left) / b.width) * 2 - 1 : 0;
      let ny = inside ? ((my - b.top) / b.height) * 2 - 1 : 0;
      // in a corner both axes would max out at once and pull the image off the edges —
      // cap the combined tilt to the same amount as a straight edge
      const len = Math.hypot(nx, ny);
      if (len > 1) { nx /= len; ny /= len; }
      const try_ = nx * TILT.MAX;
      const trx = -ny * TILT.MAX;
      const ts = inside ? TILT.SCALE : 1;
      t.rx += (trx - t.rx) * TILT.EASE;
      t.ry += (try_ - t.ry) * TILT.EASE;
      t.s += (ts - t.s) * TILT.EASE;
      if (Math.abs(trx - t.rx) + Math.abs(try_ - t.ry) + Math.abs(ts - t.s) > 0.01) busy = true;
      t.img!.style.transform = `perspective(${TILT.PERSPECTIVE}px) rotateX(${t.rx.toFixed(2)}deg) rotateY(${t.ry.toFixed(2)}deg) scale(${t.s.toFixed(3)})`;
    }

    raf = busy ? requestAnimationFrame(frame) : 0;
  };
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };

  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    mx = e.clientX;
    my = e.clientY;
    kick();
  }, { passive: true });
  // cursor left the window: everything eases back
  document.documentElement.addEventListener('pointerleave', () => { mx = my = -1e5; kick(); });
  window.addEventListener('blur', () => { mx = my = -1e5; kick(); });
  window.addEventListener('resize', kick);
}
