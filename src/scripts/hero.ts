/**
 * Hero headline:
 *  - Fit: sized to the card, and never more than the two written lines (the text can't wrap
 *    by itself). Two lines when they fit at a readable size; when the card is
 *    too short for that (phones), it switches to one line so the text stays large.
 *  - Scatter: the cursor (or a finger) sweeping through the letters knocks them along its
 *    direction of travel, with a little spin; springs pull them back home. A letter can be
 *    pushed at most up to the card's edge.
 */
const FIT = {
  MAX: 61, // px — largest headline
  MIN: 42, // px — two lines smaller than this switch to one line (if one line is bigger)
  LINE: 1.08, // height of one line, in em (line-height 1 + a little for descenders)
};
const SCATTER = {
  RADIUS: 46, // px — reach of the cursor
  FORCE: 0.28, // share of the cursor's speed passed to a letter it sweeps through
  MAX_KICK: 14, // px/frame cap on a single push
  SPIN: 0.9, // degrees of rotation per px/frame of sideways push
  SPRING: 0.022, // gentle pull back home per frame
  RETURN_DAMP: 0.7, // velocity kept per frame on the way home (overdamped: eases in, no overshoot)
  HOLD: 200, // ms a knocked letter drifts to a stop before the spring pulls it home
  DAMP: 0.84, // velocity kept per frame
  EDGE: 4, // px — letters stop this far inside the card's border
};

export function initHero(hero: HTMLElement) {
  const head = hero.querySelector<HTMLElement>('.hero__headline');
  const eyebrow = hero.querySelector<HTMLElement>('.hero__eyebrow');
  if (!head) return;

  /* ---------- Fit ---------- */
  const fit = () => {
    const cs = getComputedStyle(hero);
    const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    const gap = parseFloat(cs.rowGap) || 0;
    const W = hero.clientWidth - padX;
    const H = hero.clientHeight - padY - (eyebrow?.offsetHeight ?? 0) - gap;
    if (W <= 0 || H <= 0) return;
    // measure the text's width at 100px, both as two lines and as one
    const prev = head.style.cssText;
    head.style.fontSize = '100px';
    head.style.width = 'max-content';
    head.style.maxWidth = 'none';
    head.classList.remove('is-one-line');
    const w2 = Math.max(1, Math.ceil(head.getBoundingClientRect().width) + 1); // +1: a rounded-off pixel must never push past the edge
    head.classList.add('is-one-line');
    const w1 = Math.max(1, Math.ceil(head.getBoundingClientRect().width) + 1);
    head.style.cssText = prev;
    const size2 = Math.min((W / w2) * 100, H / (2 * FIT.LINE), FIT.MAX);
    const size1 = Math.min((W / w1) * 100, H / FIT.LINE, FIT.MAX);
    const one = hero.dataset.fit !== '0' && size2 < FIT.MIN && size1 > size2;
    head.classList.toggle('is-one-line', one);
    head.style.fontSize = `${(one ? size1 : size2).toFixed(2)}px`;
    measure();
  };

  /* ---------- Scatter ---------- */
  type L = { el: HTMLElement; bx: number; by: number; w: number; h: number; x: number; y: number; vx: number; vy: number; r: number; vr: number; hit: number };
  let letters: L[] = [];
  let box = { l: 0, t: 0, r: 0, b: 0 }; // card bounds, page px
  const measure = () => {
    const hb = hero.getBoundingClientRect();
    box = { l: hb.left + SCATTER.EDGE, t: hb.top + SCATTER.EDGE, r: hb.right - SCATTER.EDGE, b: hb.bottom - SCATTER.EDGE };
    const chars = Array.from(head.querySelectorAll<HTMLElement>('.split-char'));
    const old = new Map(letters.map((l) => [l.el, l]));
    // home positions come from layout offsets, which ignore transforms — measuring the
    // painted position mid-intro (letters still rising) would shift every home and clamp
    // the letters out of place
    const layoutPos = (el: HTMLElement) => {
      let x = 0, y = 0;
      let n: HTMLElement | null = el;
      while (n && n !== hero) {
        x += n.offsetLeft; y += n.offsetTop;
        n = n.offsetParent as HTMLElement | null;
        if (n && !hero.contains(n) && n !== hero) { // offsetParent above the hero: re-base
          const hb2 = hero.getBoundingClientRect(), pb = n.getBoundingClientRect();
          x -= hb2.left - pb.left; y -= hb2.top - pb.top;
          break;
        }
      }
      return { x: hb.left + hero.clientLeft + x, y: hb.top + hero.clientTop + y };
    };
    letters = chars.map((el) => {
      const o = old.get(el);
      const home = layoutPos(el);
      const x = o?.x ?? 0, y = o?.y ?? 0;
      return { el, bx: home.x, by: home.y, w: el.offsetWidth, h: el.offsetHeight, x, y, vx: o?.vx ?? 0, vy: o?.vy ?? 0, r: o?.r ?? 0, vr: o?.vr ?? 0, hit: o?.hit ?? 0 };
    });
  };

  let px = 0, py = 0, has = false;
  let raf = 0;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ready = () => document.documentElement.classList.contains('revealed');

  const step = () => {
    let busy = false;
    const now = performance.now();
    for (const l of letters) {
      // just knocked: let it glide to a stop first, then spring back home
      const home = now - l.hit > SCATTER.HOLD;
      if (home) {
        l.vx += -l.x * SCATTER.SPRING;
        l.vy += -l.y * SCATTER.SPRING;
        l.vr += -l.r * SCATTER.SPRING;
      }
      const damp = home ? SCATTER.RETURN_DAMP : SCATTER.DAMP;
      l.vx *= damp; l.vy *= damp; l.vr *= damp;
      l.x += l.vx; l.y += l.vy; l.r += l.vr;
      // stay inside the card: bounce softly off its edges
      const minX = box.l - l.bx, maxX = box.r - (l.bx + l.w);
      const minY = box.t - l.by, maxY = box.b - (l.by + l.h);
      if (l.x < minX) { l.x = minX; l.vx = Math.abs(l.vx) * 0.3; }
      if (l.x > maxX) { l.x = maxX; l.vx = -Math.abs(l.vx) * 0.3; }
      if (l.y < minY) { l.y = minY; l.vy = Math.abs(l.vy) * 0.3; }
      if (l.y > maxY) { l.y = maxY; l.vy = -Math.abs(l.vy) * 0.3; }
      const moving = Math.abs(l.x) + Math.abs(l.y) + Math.abs(l.r) + Math.abs(l.vx) + Math.abs(l.vy) > 0.05;
      if (moving || now - l.hit < SCATTER.HOLD) busy = true;
      else { l.x = l.y = l.r = l.vx = l.vy = l.vr = 0; }
      l.el.style.translate = moving ? `${l.x.toFixed(2)}px ${l.y.toFixed(2)}px` : '';
      l.el.style.rotate = moving ? `${l.r.toFixed(2)}deg` : '';
    }
    raf = busy ? requestAnimationFrame(step) : 0;
  };

  const sweep = (x: number, y: number) => {
    if (!has) { px = x; py = y; has = true; return; }
    const dx = x - px, dy = y - py;
    px = x; py = y;
    const speed = Math.hypot(dx, dy);
    if (speed < 0.5 || !ready() || reduce) return;
    let hit = false;
    for (const l of letters) {
      // closest distance from the letter's centre to this stretch of the cursor path
      const cx = l.bx + l.x + l.w / 2, cy = l.by + l.y + l.h / 2;
      const ax = x - dx, ay = y - dy;
      const t = Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / (speed * speed)));
      const d = Math.hypot(ax + dx * t - cx, ay + dy * t - cy);
      const reach = SCATTER.RADIUS + Math.max(l.w, l.h) / 2;
      if (d > reach) continue;
      const f = (1 - d / reach) * SCATTER.FORCE;
      const k = Math.min(1, SCATTER.MAX_KICK / speed);
      l.vx += dx * f * k;
      l.vy += dy * f * k;
      // spin depends on which side of the path the letter sits
      const side = Math.sign((cx - ax) * dy - (cy - ay) * dx) || 1;
      l.vr += side * speed * k * f * SCATTER.SPIN;
      l.hit = performance.now();
      hit = true;
    }
    if (hit && !raf) raf = requestAnimationFrame(step);
  };

  if (hero.dataset.scatter === '0') { new ResizeObserver(fit).observe(hero); document.fonts?.ready.then(fit); fit(); return; }
  hero.addEventListener('pointerenter', (e) => {
    px = e.clientX; py = e.clientY; has = true;
    if (!raf) measure(); // letters at rest: refresh their home positions (split / layout may have changed)
  });
  hero.addEventListener('pointermove', (e) => {
    const evs = e.getCoalescedEvents?.() ?? [];
    for (const ce of evs.length ? evs : [e]) sweep(ce.clientX, ce.clientY);
  });
  hero.addEventListener('pointerleave', () => { has = false; });
  hero.addEventListener('pointerdown', (e) => { px = e.clientX; py = e.clientY; has = true; });

  new ResizeObserver(fit).observe(hero);
  window.addEventListener('resize', measure);
  document.fonts?.ready.then(fit);
  fit();
}
