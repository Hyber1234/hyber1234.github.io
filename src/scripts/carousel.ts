import { playTick } from './audio';

/**
 * Infinite mockups carousel: drifts on its own, and can be dragged, flicked
 * or wheel-scrolled by hand with momentum. Works vertically (desktop) and
 * horizontally (tablet/phone), based on the track's flex direction.
 * Manual scrolling makes a prize-wheel click each time an image edge passes
 * the centre line, so the rhythm follows how many images go by.
 */
const AUTO_SPEED = 0.6; // px per frame (60fps) when left alone
const HOVER_DRIFT = 0.35; // share of the drift speed kept while the mouse is over it
const FRICTION = 0.955; // momentum decay per frame (closer to 1 = longer spin)
const TOUCH_FRICTION = 0.972; // touch flings glide longer, like native scrolling
const TOUCH_GAIN = 1.5; // touch release speed reads low (uneven events, finger slows at lift-off)
const RETURN = 0.03; // how fast velocity eases back to the auto drift
const WHEEL = 0.1; // wheel delta → velocity
const BOOST = 22; // lower = fast flicks get amplified more (non-linear)
const MAX_VEL = 320; // px per frame cap
const MIN_TICK_GAP = 14; // ms between clicks — fast spins rattle quickly but never buzz
const MAX_TICKS_PER_FRAME = 3; // edges passing within one frame get spread across that frame
const FLAP_REACH = 26; // px before the pointer where an approaching edge starts lifting it
const FLAP_MAX = 40; // deg the pointer lifts right before an edge slips past

const boost = (v: number) => v * (1 + Math.abs(v) / BOOST);
const clamp = (v: number) => Math.max(-MAX_VEL, Math.min(MAX_VEL, v));

export function initCarousel(box: HTMLElement) {
  const track = box.querySelector<HTMLElement>('.mockups__track');
  if (!track) return;
  const items = Array.from(track.children) as HTMLElement[];
  const half = items.length / 2; // track holds the list twice for a seamless loop
  // the drift always runs — on every device, quality tier and motion setting
  const auto = AUTO_SPEED;

  let horizontal = false;
  let loop = 1;
  let edges: number[] = []; // where each image starts within one loop (the "pegs")
  let view = 0; // visible length of the carousel along its axis
  let resync = true; // layout changed → re-baseline the click counter without clicking
  const measure = () => {
    resync = true;
    horizontal = getComputedStyle(track).flexDirection === 'row';
    const off = (el: HTMLElement) => (horizontal ? el.offsetLeft : el.offsetTop);
    const start = off(items[0]);
    loop = off(items[half]) - start;
    if (loop <= 0) loop = 1;
    const gap = parseFloat(getComputedStyle(track).gap) || 0;
    // pegs sit in the middle of the gaps between images
    edges = items.slice(1, half + 1).map((el) => off(el) - start - gap / 2);
    view = horizontal ? box.clientWidth : box.clientHeight;
  };
  measure();
  const ro = new ResizeObserver(measure);
  ro.observe(box);
  ro.observe(track); // images have natural proportions, so re-measure as they load

  let pos = 0; // wrapped scroll offset
  let travel = 0; // unwrapped distance, drives the ratchet clicks
  let vel = auto;
  let hovering = false;
  let dragging = false;
  let manual = false; // true while the user is driving it (and during the coast after)

  /* ---------- Prize-wheel click: one per image passing the centre ---------- */
  // Number of image edges that have crossed the centre line after `t` px of travel.
  const pegsAt = (t: number) => {
    const c = t + view / 2;
    const laps = Math.floor(c / loop);
    const rem = c - laps * loop;
    let n = 0;
    for (const e of edges) if (e <= rem) n++;
    return laps * edges.length + n;
  };
  let lastPeg = 0;
  let lastTick = 0;
  let dir = 1; // last direction of travel
  let frameMs = 16.67; // duration of the current frame, for spreading clicks
  let stepPx = 0; // distance moved this frame, for a speed-aware pointer
  const move = (d: number) => {
    pos += d;
    travel += d;
    if (d) dir = Math.sign(d);
    stepPx += Math.abs(d);
    const peg = pegsAt(travel);
    if (resync) {
      resync = false;
      lastPeg = peg;
    }
    if (peg !== lastPeg) {
      const passed = Math.abs(peg - lastPeg);
      lastPeg = peg;
      if (manual) {
        flapKick = true;
        // one click per edge, spread over this frame so a fast spin rattles in time with the images
        const n = Math.min(passed, MAX_TICKS_PER_FRAME);
        const span = Math.max(frameMs, 16.67) / 1000;
        const now = performance.now();
        for (let i = 0; i < n; i++) {
          const at = now + (i * span * 1000) / n;
          if (at - lastTick < MIN_TICK_GAP) continue;
          lastTick = at;
          playTick((at - now) / 1000);
        }
      }
    }
  };

  /* ---------- Pointer flapper ---------- */
  const flap = box.querySelector<HTMLElement>('.mockups__pointer');
  let flapAngle = 0;
  let flapVel = 0;
  let flapKick = false;
  // signed distance (px, along the scroll axis) from the pointer to the next edge coming towards it
  const incoming = () => {
    const centre = pos + view / 2;
    let best = Infinity;
    for (const base of edges) {
      for (const e of [base - loop, base, base + loop]) {
        const rel = e - centre; // >0: edge is still ahead when moving forward
        if (dir > 0 ? rel >= 0 && rel < best : rel <= 0 && -rel < best) best = Math.abs(rel);
      }
    }
    return best;
  };
  const updateFlap = (k: number) => {
    if (!flap) return;
    box.classList.toggle('is-manual', manual);
    const speed = stepPx / Math.max(k, 0.1); // px per 60fps frame
    stepPx = 0;
    // at speed, edges are "seen" from further away so the lift still shows between frames
    const reach = Math.min(FLAP_REACH + speed * 1.5, 90);
    const dist = incoming();
    // the edge pushes the tip ahead of it as it closes in
    const target = dist < reach ? dir * FLAP_MAX * (1 - dist / reach) : 0;
    const pushing = target !== 0 && Math.abs(target) > Math.abs(flapAngle) && Math.sign(target) === Math.sign(flapAngle || target);
    if (flapKick) {
      // an edge just slipped past: tip is fully lifted and starts snapping back right away
      flapKick = false;
      flapAngle = dir * FLAP_MAX;
      flapVel = -dir * Math.min(speed * 0.3, 12);
    } else if (pushing) {
      flapAngle = target;
      flapVel = 0;
    }
    if (!pushing || flapVel !== 0) {
      // spring back with a little wobble — stiffer when spinning fast so it keeps up
      const stiff = 0.28 + Math.min(speed / 60, 0.5);
      flapVel += -flapAngle * stiff * k;
      flapVel *= Math.pow(0.55, k);
      flapAngle += flapVel * k;
    }
    flap.style.setProperty('--flap', `${flapAngle.toFixed(2)}deg`);
  };

  /* ---------- Drag / flick ---------- */
  let lastP = 0, lastT = 0, pointerId = -1, moved = 0, rawVel = 0;
  let touch = false; // last drag was a finger (glides longer)
  // recent finger/mouse samples — release speed is measured over the last ~100ms, which is
  // reliable for touch (whose events arrive in uneven bursts) as well as the mouse
  let samples: { p: number; t: number }[] = [];
  const releaseVelocity = () => {
    const now = performance.now();
    const recent = samples.filter((q) => now - q.t <= 120);
    if (recent.length < 2) return 0;
    const b = recent[recent.length - 1];
    if (now - b.t > (touch ? 140 : 90)) return 0; // held still before letting go
    // fastest ~50ms stretch of the last moments — a finger eases off right before lifting,
    // so averaging the whole window would undersell the flick
    let best = 0;
    for (let i = 0; i < recent.length - 1; i++) {
      const a = recent[i];
      for (let j = i + 1; j < recent.length; j++) {
        const dt = recent[j].t - a.t;
        if (dt < 30) continue;
        const v = ((a.p - recent[j].p) / dt) * 16.67; // px per 60fps frame (left/up = forward)
        if (Math.abs(v) > Math.abs(best)) best = v;
        break;
      }
    }
    if (!best) {
      const a = recent[0], dt = b.t - a.t;
      if (dt < 8) return 0;
      best = ((a.p - b.p) / dt) * 16.67;
    }
    return touch ? best * TOUCH_GAIN : best;
  };
  const coord = (e: PointerEvent) => (horizontal ? e.clientX : e.clientY);

  box.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    dragging = true;
    manual = true;
    touch = e.pointerType !== 'mouse';
    pointerId = e.pointerId;
    lastP = coord(e);
    lastT = performance.now();
    moved = 0;
    vel = rawVel = 0;
    samples = [{ p: lastP, t: e.timeStamp || lastT }];
    box.classList.add('is-dragging');
  });
  box.addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerId !== pointerId) return;
    // touch events arrive in bursts — record every coalesced sample for a true release speed
    const evs = e.getCoalescedEvents?.() ?? [];
    for (const ce of evs.length ? evs : [e]) samples.push({ p: coord(ce), t: ce.timeStamp || performance.now() });
    while (samples.length > 48) samples.shift();
    const p = coord(e);
    const now = performance.now();
    const d = lastP - p;
    moved += Math.abs(d);
    if (moved > 3 && !box.hasPointerCapture(pointerId)) {
      try { box.setPointerCapture(pointerId); } catch { /* pointer already gone */ }
    }
    const dt = Math.max(now - lastT, 1);
    // velocity in px/frame, smoothed so a flick carries its speed
    rawVel = rawVel * 0.5 + (d / dt) * 16.67 * 0.5;
    vel = rawVel;
    move(d);
    lastP = p;
    lastT = now;
  });
  const end = (e: PointerEvent) => {
    if (!dragging || e.pointerId !== pointerId) return;
    dragging = false;
    // fling with the measured release speed (fast flicks get amplified); held still → no throw
    vel = clamp(boost(releaseVelocity()));
    box.classList.remove('is-dragging');
  };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
  box.addEventListener('lostpointercapture', end);
  box.addEventListener('dragstart', (e) => e.preventDefault());

  /* ---------- Wheel / trackpad ---------- */
  box.addEventListener('wheel', (e) => {
    const d = horizontal ? (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : 0) : e.deltaY;
    if (!d) return; // let vertical wheel scroll the page on the horizontal layout
    e.preventDefault();
    manual = true;
    touch = false;
    const px = e.deltaMode === 1 ? d * 16 : d;
    vel = clamp(vel + boost(px * WHEEL));
  }, { passive: false });

  box.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') hovering = true; });
  box.addEventListener('pointerleave', () => { hovering = false; });
  // the mouse can leave the window without a pointerleave on the box
  window.addEventListener('blur', () => { hovering = false; });
  document.documentElement.addEventListener('pointerleave', () => { hovering = false; });

  /* ---------- Loop ---------- */
  let visible = true;
  let raf = 0;
  let last = performance.now();
  const frame = (now: number) => {
    frameMs = now - last;
    const k = Math.min(frameMs / 16.67, 3);
    last = now;
    if (!dragging) {
      const target = hovering ? auto * HOVER_DRIFT : auto; // slows under the mouse, never stops
      // momentum fades out, then eases back into the gentle drift
      vel = target + (vel - target) * Math.pow(touch ? TOUCH_FRICTION : FRICTION, k);
      if (Math.abs(vel - target) < 2) vel += (target - vel) * RETURN * k;
      if (manual && Math.abs(vel - target) < 1.2) manual = false; // coast over → silent drift
      move(vel * k);
    } else {
      move(0); // flush queued clicks while held
    }
    pos = ((pos % loop) + loop) % loop;
    track.style.transform = horizontal ? `translate3d(${-pos}px,0,0)` : `translate3d(0,${-pos}px,0)`;
    updateFlap(k);
    if (visible) raf = requestAnimationFrame(frame);
  };
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    cancelAnimationFrame(raf);
    if (visible) { last = performance.now(); raf = requestAnimationFrame(frame); }
  }).observe(box);
}
