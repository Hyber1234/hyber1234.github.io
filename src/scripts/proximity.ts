import { isAtLeast } from './perf';
/**
 * Pointer-driven card effects (mouse / pen only):
 *  - Border spotlight: a circle of light around the cursor lights up only the parts of
 *    card outlines that fall inside it. The spotlight always works on every card;
 *    hovering a link card (About me / Projects) also lights its whole border.
 *  - Tilt: the About me / Projects photos tilt in 3D towards the cursor.
 *  - Text roll: hovering a card rolls its letters up in a wave, each replaced by the
 *    same letter rising from below.
 */
const GLOW = {
  SELECTOR: '.card:not(.mockups), .socials__link, .socials__stripes, .pcard, [data-glow]', // mockups have no border
  RADIUS: 240, // px — size of the light circle around the cursor
  EASE: 0.25, // smoothing per frame
};
const TILT = {
  SELECTOR: '[data-tilt]', // nav cards, project cards and project page images (photo = [data-tilt-img])
  MAX: 7, // degrees of tilt at the card's edge (corners are capped to the same amount)
  SCALE: 1.16, // zoom so the tilted image always covers the card, even at the corners
  PERSPECTIVE: 1400, // px — flatter perspective keeps the far edge from shrinking away
  EASE: 0.12,
};

export function initPointerEffects() {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cards = Array.from(document.querySelectorAll<HTMLElement>(GLOW.SELECTOR)).map((el) => ({ el, g: 0, f: 0 }));
  const tilts = reduceMotion ? [] : Array.from(document.querySelectorAll<HTMLElement>(TILT.SELECTOR))
    .map((el) => ({ el, img: el.querySelector<HTMLElement>('[data-tilt-img]'), rx: 0, ry: 0, s: 1 }))
    .filter((t) => t.img);

  let mx = -1e5, my = -1e5; // cursor (off-screen until it moves)
  let raf = 0;

  const frame = () => {
    let busy = false;

    // which card (if any) the cursor is in — link cards (About me / Projects) glow fully
    let host: HTMLElement | null = null;
    // cards in a closed view / hidden project don't count (and aren't measured)
    const live = cards.map((c) => !c.el.closest('[inert], [hidden]'));
    const rects = cards.map((c, i) => (live[i] ? c.el.getBoundingClientRect() : null));
    rects.forEach((b, i) => {
      if (b && mx >= b.left && mx <= b.right && my >= b.top && my <= b.bottom) host = cards[i].el;
    });

    cards.forEach((c, i) => {
      const b = rects[i];
      if (!b) {
        if (c.g || c.f) { c.g = c.f = 0; c.el.style.setProperty('--glow', '0'); c.el.style.setProperty('--full', '0'); }
        return;
      }
      c.el.style.setProperty('--mx', `${(mx - b.left).toFixed(1)}px`);
      c.el.style.setProperty('--my', `${(my - b.top).toFixed(1)}px`);
      // is the light circle touching this card at all?
      const dx = Math.max(b.left - mx, 0, mx - b.right);
      const dy = Math.max(b.top - my, 0, my - b.bottom);
      const touching = Math.hypot(dx, dy) < GLOW.RADIUS;
      const target = touching ? 1 : 0;
      const full = c.el === host && c.el.matches('.nav-card') ? 1 : 0;
      c.g += (target - c.g) * GLOW.EASE;
      c.f += (full - c.f) * GLOW.EASE;
      if (Math.abs(target - c.g) > 0.003) busy = true; else c.g = target;
      if (Math.abs(full - c.f) > 0.003) busy = true; else c.f = full;
      c.el.style.setProperty('--glow', c.g.toFixed(3));
      c.el.style.setProperty('--full', c.f.toFixed(3));
    });

    const tiltOn = isAtLeast('low'); // photo tilt is off on the weakest tier
    for (const t of tilts) {
      if (t.el.closest('[inert], [hidden]') && t.s === 1 && !t.rx && !t.ry) continue;
      const b = t.el.getBoundingClientRect();
      // no tilt while the card is hidden behind the open About panel (it rests, ready for the hand-off)
      const inside = tiltOn && t.el.style.visibility !== 'hidden' && !t.el.closest('[inert], [hidden]') && mx >= b.left && mx <= b.right && my >= b.top && my <= b.bottom;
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
      else { t.rx = trx; t.ry = try_; t.s = ts; }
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
  // views scroll inside their own containers: the cards move under a still cursor
  window.addEventListener('scroll', kick, { capture: true, passive: true });
  window.addEventListener('viewchange', kick);

  /* ---------- Text roll on hover (rolls back on leave) ---------- */
  if (reduceMotion) return;
  document.querySelectorAll<HTMLElement>('.card:not(.hero)').forEach((card) => {
    card.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'touch') return;
      if (!document.documentElement.classList.contains('revealed')) return;
      card.classList.add('is-rolled');
    });
    card.addEventListener('pointerleave', () => card.classList.remove('is-rolled'));
  });
}
