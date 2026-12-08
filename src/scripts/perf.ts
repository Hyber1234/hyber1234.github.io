/**
 * Performance tiers — heavy visual effects step down on weaker devices.
 *
 *  high → everything on
 *  low  → lighter fluid sim (smaller grids, fewer pressure passes, lower render res),
 *         stripes shader at 30 fps / 1× pixels, no speed trails, fewer blast particles
 *  off  → fluid background and stripes freeze on their current frame, no photo tilt
 *
 * The starting tier comes from device hints (CPU cores, memory, Save-Data, software
 * WebGL). After the page is revealed the real frame rate is watched; if it stays low the
 * tier steps down (never up during a visit). The tier reached is remembered for the next
 * visit. Override with ?quality=high|low|off (also resets the memory).
 *
 * `<html>` gets `q-high` / `q-low` / `q-off` for CSS.
 */
export type Quality = 'high' | 'low' | 'off';

const ORDER: Quality[] = ['high', 'low', 'off'];
const KEY = 'perf-quality';
const WATCH = {
  START_DELAY: 1500, // ms after reveal before measuring (intro work settles)
  WINDOW: 2500, // ms per measurement window
  LOW_FPS: 42, // below this → step down to 'low'
  OFF_FPS: 24, // below this → step down to 'off'
  GAP: 250, // ms — longer frame gaps are throttling (hidden/off-screen), not slowness
  MAX_WINDOWS: 6, // stop watching after this many good windows
};

const listeners = new Set<(q: Quality) => void>();
let current: Quality = detect();
apply();

function detect(): Quality {
  const param = new URLSearchParams(location.search).get('quality') as Quality | null;
  if (param && ORDER.includes(param)) {
    try { localStorage.removeItem(KEY); } catch {}
    return param;
  }
  let q: Quality = 'high';
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  const cores = nav.hardwareConcurrency || 8;
  const mem = nav.deviceMemory ?? 8;
  if (cores <= 4 || mem <= 4 || nav.connection?.saveData) q = 'low';
  if (cores <= 2 || mem <= 2) q = 'off';
  if (isSoftwareGL()) q = 'off';
  try {
    const saved = localStorage.getItem(KEY) as Quality | null;
    if (saved && ORDER.indexOf(saved) > ORDER.indexOf(q)) q = saved;
  } catch {}
  return q;
}

/** Software rasterisers (no GPU) can't keep up with the fluid sim at all. */
function isSoftwareGL() {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|software|microsoft basic render/i.test(name);
  } catch {
    return false;
  }
}

function apply() {
  const cl = document.documentElement.classList;
  ORDER.forEach((q) => cl.toggle(`q-${q}`, q === current));
}

export const quality = () => current;
export const isAtLeast = (q: Quality) => ORDER.indexOf(current) <= ORDER.indexOf(q);

/** Called now with the current tier and again whenever it changes. */
export function onQuality(fn: (q: Quality) => void) {
  listeners.add(fn);
  fn(current);
  return () => listeners.delete(fn);
}

function lower(to: Quality) {
  if (ORDER.indexOf(to) <= ORDER.indexOf(current)) return;
  current = to;
  apply();
  try { localStorage.setItem(KEY, to); } catch {}
  listeners.forEach((fn) => fn(to));
}

/** Watch the real frame rate once the page is up; step down if it can't keep up. */
export function watchFrameRate() {
  if (current === 'off') return;
  let frames = 0, busy = 0, windowStart = 0, prev = 0, good = 0;
  const tick = (now: number) => {
    if (prev) {
      const dt = now - prev;
      if (dt < WATCH.GAP && !document.hidden) { frames++; busy += dt; }
    }
    prev = now;
    if (now - windowStart >= WATCH.WINDOW) {
      // only judge windows that were mostly actively rendered
      if (busy > WATCH.WINDOW * 0.6) {
        const fps = (frames * 1000) / busy;
        if (fps < WATCH.OFF_FPS) lower('off');
        else if (fps < WATCH.LOW_FPS) lower(current === 'high' ? 'low' : 'off');
        else good++;
      }
      frames = 0; busy = 0; windowStart = now;
      if (current === 'off' || good >= WATCH.MAX_WINDOWS) return;
    }
    requestAnimationFrame(tick);
  };
  setTimeout(() => requestAnimationFrame((t) => { windowStart = prev = t; requestAnimationFrame(tick); }), WATCH.START_DELAY);
}
