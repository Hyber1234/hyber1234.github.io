import { getKnobs, isLite, onKnobs, reportCpu } from './perf';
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
  // last values written, so unchanged ones aren't written again (each write restyles the card)
  const cards = Array.from(document.querySelectorAll<HTMLElement>(GLOW.SELECTOR)).map((el) => {
    const s = document.createElement('span');
    s.className = 'shine';
    s.setAttribute('aria-hidden', 'true');
    el.append(s);
    return { el, s, g: 0, f: 0, wg: '0', wf: '0', wm: '', lit: false };
  });
  const tilts = reduceMotion ? [] : Array.from(document.querySelectorAll<HTMLElement>(TILT.SELECTOR))
    .map((el) => ({ el, img: el.querySelector<HTMLElement>('[data-tilt-img]'), rx: 0, ry: 0, s: 1, at: true, keep: el.classList.contains('lab-card') }))
    .filter((t) => t.img);

  let mx = -1e5, my = -1e5; // cursor (off-screen until it moves)
  let raf = 0;

  /* The cards sit still nearly all the time, so their boxes are measured only when something can be
     moving them — a view change, scrolling, dragging, a resize — and a few times a second in case
     anything else did. Measuring every card on every frame forced a full layout pass each time. */
  let liveUntil = 0, measuredAt = -1e9;
  const live = (ms: number) => { liveUntil = Math.max(liveUntil, performance.now() + ms); };
  const boxes = new Map<HTMLElement, DOMRect | null>();
  const boxOf = (el: HTMLElement) => {
    let b = boxes.get(el);
    // cards in a closed view / hidden project don't count (and aren't measured)
    if (b === undefined) { b = el.closest('[inert], [hidden]') ? null : el.getBoundingClientRect(); boxes.set(el, b); }
    return b;
  };

  let lastRun = 0;
  const frame = (now: number) => {
    // a CPU-limited device may get these updates capped (governor); others run every frame
    const hz = getKnobs().pointerHz;
    if (hz && now - lastRun < 1000 / hz - 2) { raf = requestAnimationFrame(frame); return; }
    lastRun = now;
    const t0 = performance.now();
    let busy = false;
    if (now < liveUntil || now - measuredAt > 200) { boxes.clear(); measuredAt = now; }

    // which card (if any) the cursor is in — link cards (About me / Projects) glow fully
    let host: HTMLElement | null = null;
    const rects = cards.map((c) => boxOf(c.el));
    rects.forEach((b, i) => {
      if (b && mx >= b.left && mx <= b.right && my >= b.top && my <= b.bottom) host = cards[i].el;
    });

    cards.forEach((c, i) => {
      const b = rects[i];
      if (!b) {
        if (c.lit) { c.g = c.f = 0; c.wg = c.wf = '0'; c.lit = false; c.s.classList.remove('is-lit'); }
        return;
      }
      // is the light circle touching this card at all?
      const dx = Math.max(b.left - mx, 0, mx - b.right);
      const dy = Math.max(b.top - my, 0, my - b.bottom);
      const touching = Math.hypot(dx, dy) < GLOW.RADIUS;
      const target = touching ? 1 : 0;
      const full = c.el === host && c.el.matches('.nav-card, .pcard, .lab-card') ? 1 : 0; // link cards: whole outline glows on hover
      c.g += (target - c.g) * GLOW.EASE;
      c.f += (full - c.f) * GLOW.EASE;
      if (Math.abs(target - c.g) > 0.003) busy = true; else c.g = target;
      if (Math.abs(full - c.f) > 0.003) busy = true; else c.f = full;
      const g = c.g.toFixed(3), f = c.f.toFixed(3);
      // the light only needs to follow the cursor while it's visible on this card
      if (c.g > 0 || c.f > 0) {
        const m = `${(mx - b.left).toFixed(0)},${(my - b.top).toFixed(0)}`;
        if (m !== c.wm) { c.wm = m; c.s.style.setProperty('--mx', `${(mx - b.left).toFixed(0)}px`); c.s.style.setProperty('--my', `${(my - b.top).toFixed(0)}px`); }
      }
      if (g !== c.wg) { c.wg = g; c.s.style.setProperty('--glow', g); }
      if (f !== c.wf) { c.wf = f; c.s.style.setProperty('--full', f); }
      const lit = c.g > 0.002 || c.f > 0.002;
      if (lit !== c.lit) { c.lit = lit; c.s.classList.toggle('is-lit', lit); }
    });

    for (const t of tilts) {
      if (t.at && mx < -1e4) continue; // resting and can't be hovered: skip
      const b = boxOf(t.el);
      if (!b && t.at) continue;
      // no tilt while the card is hidden behind the open About panel (it rests, ready for the hand-off)
      const inside = !!b && t.el.style.visibility !== 'hidden' && mx >= b.left && mx <= b.right && my >= b.top && my <= b.bottom;
      let nx = inside && b ? ((mx - b.left) / b.width) * 2 - 1 : 0;
      let ny = inside && b ? ((my - b.top) / b.height) * 2 - 1 : 0;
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
      const rest = !inside && t.s === 1 && t.rx === 0 && t.ry === 0;
      if (rest) {
        // layer released at rest. Not the Lab card's: its miniature board (and the copies tiling it)
        // re-rasterised whenever that layer was made or dropped, which stalled every hover in and out;
        // it keeps one permanent layer instead (CSS)
        if (!t.at) { t.at = true; t.img!.style.transform = ''; if (!t.keep) t.img!.style.willChange = ''; }
      } else {
        if (t.at) { t.at = false; if (!t.keep) t.img!.style.willChange = 'transform'; } // its own layer only while it moves
        t.img!.style.transform = `perspective(${TILT.PERSPECTIVE}px) rotateX(${t.rx.toFixed(2)}deg) rotateY(${t.ry.toFixed(2)}deg) scale(${t.s.toFixed(3)})`;
      }
    }

    reportCpu('pointer', performance.now() - t0);
    raf = busy ? requestAnimationFrame(frame) : 0;
  };
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };

  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' || isLite()) return;
    mx = e.clientX;
    my = e.clientY;
    kick();
  }, { passive: true });
  onKnobs((k) => { if (k.lite) { mx = my = -1e5; kick(); } }); // lite mode: whatever was tilted eases back flat
  // cursor left the window: everything eases back
  document.documentElement.addEventListener('pointerleave', () => { mx = my = -1e5; kick(); });
  window.addEventListener('blur', () => { mx = my = -1e5; kick(); });
  window.addEventListener('resize', () => { live(400); kick(); });
  // views scroll inside their own containers: the cards move under a still cursor
  window.addEventListener('scroll', () => { if (isLite()) return; live(300); kick(); }, { capture: true, passive: true });
  window.addEventListener('viewchange', () => { live(2600); kick(); });
  // the rubber band at the bottom of the page moves the cards without scrolling anything
  for (const type of ['wheel', 'touchmove'] as const) window.addEventListener(type, () => live(1200), { passive: true, capture: true });

  /* ---------- Text roll on hover (rolls back on leave) ---------- */
  if (reduceMotion) return;
  document.querySelectorAll<HTMLElement>('.card:not(.hero), .pcard').forEach((card) => {
    card.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'touch') return;
      if (!document.documentElement.classList.contains('revealed')) return;
      // only text built to roll (home card titles; project cards carry the copy too)
      if (!card.matches('.pcard') && !card.querySelector('.split-char:not(.wave .split-char)')) return;
      card.classList.add('is-rolled');
    });
    card.addEventListener('pointerleave', () => card.classList.remove('is-rolled'));
  });
}
