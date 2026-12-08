/**
 * Pointer-driven card effects (mouse / pen only):
 *  - Border spotlight: a circle of light around the cursor lights up only the parts of
 *    card outlines that fall inside it. Inside a card, only that card lights up — unless
 *    the cursor is close to its edge, where the neighbours' nearby edges join in.
 *  - Tilt: the About me / Projects photos tilt in 3D towards the cursor.
 *  - Text roll: hovering a card rolls its letters up in a wave, each replaced by the
 *    same letter rising from below.
 */
const GLOW = {
  SELECTOR: '.card, .socials__link, .socials__stripes',
  RADIUS: 150, // px — size of the light circle around the cursor
  EDGE: 46, // px — inside a card, neighbours only light up when the cursor is this close to its edge
  EASE: 0.25, // smoothing per frame
};
const TILT = {
  SELECTOR: '.nav-card',
  MAX: 7, // degrees of tilt at the card's edge (corners are capped to the same amount)
  SCALE: 1.16, // zoom so the tilted image always covers the card, even at the corners
  PERSPECTIVE: 1400, // px — flatter perspective keeps the far edge from shrinking away
  EASE: 0.12,
};

export function initPointerEffects() {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cards = Array.from(document.querySelectorAll<HTMLElement>(GLOW.SELECTOR)).map((el) => ({ el, g: 0 }));
  const tilts = reduceMotion ? [] : Array.from(document.querySelectorAll<HTMLElement>(TILT.SELECTOR))
    .map((el) => ({ el, img: el.querySelector<HTMLElement>('.nav-card__cover'), rx: 0, ry: 0, s: 1 }))
    .filter((t) => t.img);

  let mx = -1e5, my = -1e5; // cursor (off-screen until it moves)
  let raf = 0;

  const frame = () => {
    let busy = false;

    // which card (if any) the cursor is in, and how deep inside it is
    let host: HTMLElement | null = null;
    let depth = Infinity;
    const rects = cards.map((c) => c.el.getBoundingClientRect());
    rects.forEach((b, i) => {
      if (mx >= b.left && mx <= b.right && my >= b.top && my <= b.bottom) {
        host = cards[i].el;
        depth = Math.min(mx - b.left, b.right - mx, my - b.top, b.bottom - my);
      }
    });
    // near its own edge, neighbours fade in; deep inside, only the host glows
    const neighbour = host ? Math.max(0, 1 - depth / GLOW.EDGE) : 1;

    cards.forEach((c, i) => {
      const b = rects[i];
      c.el.style.setProperty('--mx', `${(mx - b.left).toFixed(1)}px`);
      c.el.style.setProperty('--my', `${(my - b.top).toFixed(1)}px`);
      // is the light circle touching this card at all?
      const dx = Math.max(b.left - mx, 0, mx - b.right);
      const dy = Math.max(b.top - my, 0, my - b.bottom);
      const touching = Math.hypot(dx, dy) < GLOW.RADIUS;
      const target = !touching ? 0 : c.el === host ? 1 : neighbour;
      c.g += (target - c.g) * GLOW.EASE;
      if (Math.abs(target - c.g) > 0.003) busy = true;
      else c.g = target;
      c.el.style.setProperty('--glow', c.g.toFixed(3));
    });

    for (const t of tilts) {
      const b = t.el.getBoundingClientRect();
      const inside = mx >= b.left && mx <= b.right && my >= b.top && my <= b.bottom;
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

  /* ---------- Text roll on hover ---------- */
  if (reduceMotion) return;
  document.querySelectorAll<HTMLElement>('.card').forEach((card) => {
    card.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'touch') return;
      if (!document.documentElement.classList.contains('revealed')) return;
      if (card.classList.contains('is-rolling') || !card.querySelector('.split-char')) return;
      card.classList.add('is-rolling');
      const chars = card.querySelectorAll<HTMLElement>('.split-char');
      const lastChar = chars[chars.length - 1];
      lastChar.addEventListener('animationend', () => card.classList.remove('is-rolling'), { once: true });
    });
  });
}
