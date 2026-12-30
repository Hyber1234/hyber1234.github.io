import { playTick } from './audio';
import { homeHidden } from './router';
import { fxOff } from './fx';
import { isLite, onKnobs } from './perf';
import { openLightbox, itemFromImg } from './lightbox';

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
const TOUCH_FRICTION = 0.965; // touch flings glide longer, like native scrolling
const TOUCH_GAIN = 1.0; // touch release speed reads low (uneven events, finger slows at lift-off)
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
  // the drift always runs — on every device, quality tier and motion setting — except in lite mode
  // (a device measured to be too slow), where the strip waits for a hand
  const drift = AUTO_SPEED * (parseFloat(box.dataset.speed || '1') || 1);
  let auto = isLite() ? 0 : drift;

  let horizontal = false;
  let loop = 1;
  let edges: number[] = []; // where each image starts within one loop (the "pegs")
  let view = 0; // visible length of the carousel along its axis
  let origin = 0; // where the first image starts inside the track (padding), so edges and centre share a frame
  let resync = true; // layout changed → re-baseline the click counter without clicking
  const measure = () => {
    resync = true;
    horizontal = getComputedStyle(track).flexDirection === 'row';
    const off = (el: HTMLElement) => (horizontal ? el.offsetLeft : el.offsetTop);
    const start = off(items[0]);
    origin = start;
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
    const c = t + view / 2 - origin;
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
    if (resync) {
      // the loop length changes as images load / the box resizes: re-align the click counter
      // with where the strip actually is, or clicks drift away from the image edges
      resync = false;
      travel = pos;
      lastPeg = pegsAt(travel);
      return;
    }
    const peg = pegsAt(travel);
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
    const centre = pos + view / 2 - origin;
    let best = Infinity;
    for (const base of edges) {
      for (const e of [base - loop, base, base + loop]) {
        const rel = e - centre; // >0: edge is still ahead when moving forward
        if (dir > 0 ? rel >= 0 && rel < best : rel <= 0 && -rel < best) best = Math.abs(rel);
      }
    }
    return best;
  };
  let wasManual = false;
  let wroteFlap = '';
  const updateFlap = (k: number) => {
    if (!flap) return;
    if (manual !== wasManual) { wasManual = manual; box.classList.toggle('is-manual', manual); }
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
    // only restyle the pointer when its angle actually changes (it rests at 0 during the drift)
    const v = `${flapAngle.toFixed(1)}deg`;
    if (!auto && !flapKick && !pushing && Math.abs(flapAngle) < 0.05 && Math.abs(flapVel) < 0.05) flapAngle = flapVel = 0;
    if (v !== wroteFlap) { wroteFlap = v; flap.style.setProperty('--flap', v); }
  };

  /* ---------- Drag / flick ----------
   The strip follows the finger/mouse 1:1 from wherever the gesture starts, along either
   axis (a swipe across or along the strip both move it — whichever way the gesture goes
   first). On release it's thrown with the gesture's own speed. */
  let pointerId = -1, touch = false;
  let lastX = 0, lastY = 0;
  let axis: 'x' | 'y' | null = null; // locked once the gesture has a clear direction
  let travelled = 0; // scalar position along the gesture (forward = positive)
  let samples: { p: number; t: number }[] = [];
  // forward = finger moving left (horizontal strip) or up (vertical strip / cross swipe)
  const along = (dx: number, dy: number) => {
    if (!axis) {
      if (Math.hypot(dx, dy) < 4) return 0;
      axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
    }
    return axis === 'x' ? -dx : -dy;
  };
  // release speed (px per 60fps frame): the fastest ~40ms stretch of the last 120ms —
  // a finger eases off right before lifting, so a plain average undersells the flick
  const releaseVelocity = () => {
    const now = performance.now();
    const recent = samples.filter((q) => now - q.t <= 120);
    if (recent.length < 2) return 0;
    const last = recent[recent.length - 1];
    if (now - last.t > (touch ? 110 : 80)) return 0; // held still before letting go
    let best = 0;
    for (let i = 0; i < recent.length - 1; i++) {
      for (let j = i + 1; j < recent.length; j++) {
        const dt = recent[j].t - recent[i].t;
        if (dt < 24) continue;
        const v = ((recent[j].p - recent[i].p) / dt) * 16.67;
        if (Math.abs(v) > Math.abs(best)) best = v;
        break;
      }
    }
    if (!best) {
      const dt = last.t - recent[0].t;
      if (dt >= 6) best = ((last.p - recent[0].p) / dt) * 16.67;
    }
    return touch ? best * TOUCH_GAIN : best;
  };

  // a press that barely moves is a click: it opens that image in the focused viewer
  let pressImg: HTMLImageElement | null = null, pressAt = 0, pressX = 0, pressY = 0, pressFar = false;
  box.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (dragging) return; // a second finger doesn't restart the gesture
    pressImg = (e.target as Element).closest<HTMLImageElement>('.mockups__item');
    pressAt = performance.now(); pressX = e.clientX; pressY = e.clientY; pressFar = false;
    dragging = true;
    manual = true;
    touch = e.pointerType !== 'mouse';
    pointerId = e.pointerId;
    // capture right away so a fast swipe that leaves the box keeps driving it
    try { box.setPointerCapture(pointerId); } catch { /* pointer already gone */ }
    lastX = e.clientX;
    lastY = e.clientY;
    axis = null;
    travelled = 0;
    vel = 0; // touching a spinning strip catches it, like native scrolling
    samples = [{ p: 0, t: e.timeStamp || performance.now() }];
    box.classList.add('is-dragging');
  });
  box.addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerId !== pointerId) return;
    // touch events arrive in bursts — use every coalesced sample for a true speed
    const evs = e.getCoalescedEvents?.() ?? [];
    let d = 0;
    for (const ce of evs.length ? evs : [e]) {
      const step = along(ce.clientX - lastX, ce.clientY - lastY);
      if (axis) { lastX = ce.clientX; lastY = ce.clientY; }
      if (!step) continue;
      d += step;
      travelled += step;
      samples.push({ p: travelled, t: ce.timeStamp || performance.now() });
    }
    if (!pressFar && Math.hypot(e.clientX - pressX, e.clientY - pressY) > 6) pressFar = true;
    while (samples.length > 64) samples.shift();
    if (d) move(d);
  });
  const end = (e: PointerEvent) => {
    if (!dragging || e.pointerId !== pointerId) return;
    dragging = false;
    try { box.releasePointerCapture(pointerId); } catch { /* already released */ }
    // fling with the measured release speed (fast flicks get amplified); held still → no throw
    vel = clamp(boost(releaseVelocity()));
    box.classList.remove('is-dragging');
    if (e.type === 'pointerup' && pressImg && !pressFar && performance.now() - pressAt < 450) {
      vel = auto;
      manual = false;
      const all = items.slice(0, half) as HTMLImageElement[]; // the track holds the list twice
      const k = items.indexOf(pressImg) % half;
      openLightbox(all.map((im, j) => ({ ...itemFromImg(im), from: j === k ? pressImg : im })), k);
    }
    pressImg = null;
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
    if (fxOff('carousel')) { last = now; raf = visible && !homeHidden() ? requestAnimationFrame(frame) : 0; return; }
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
    track.style.transform = horizontal ? `translate3d(${(-pos).toFixed(2)}px,0,0)` : `translate3d(0,${(-pos).toFixed(2)}px,0)`;
    updateFlap(k);
    const resting = !auto && !dragging && !manual && Math.abs(vel) < 0.02 && !resync;
    raf = visible && !homeHidden() && !resting ? requestAnimationFrame(frame) : 0;
  };
  const resume = () => { if (visible && !homeHidden() && !raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  for (const type of ['viewchange', 'homeback']) window.addEventListener(type, resume); // paused while a view covers the home page
  for (const type of ['pointerdown', 'wheel'] as const) box.addEventListener(type, () => resume(), { passive: true });
  onKnobs((k) => { auto = k.lite ? 0 : drift; resume(); });
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    cancelAnimationFrame(raf);
    raf = 0;
    resume();
  }).observe(box);
}
