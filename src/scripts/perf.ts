/**
 * Adaptive performance governor — measured, per device, proportional.
 *
 * Nothing is reduced up front: every device starts with the full experience (the only
 * exception is a software WebGL renderer, which can't run the fluid at all). While the
 * page runs, the real frame pacing is measured against the display's OWN refresh rate
 * (60 / 90 / 120 / 144 Hz all count as smooth at their native rate). Only when frames
 * are measurably late does the governor step down — one rung at a time (two when the
 * lag is severe), and only along the ladder of the resource that is actually saturated:
 *
 *   GPU ladder (shader background + glass):            CPU ladder (main thread):
 *   0 full                                             0 full
 *   1 glass frost 16 taps, 14 pressure passes          1 no speed trails, fewer blast particles
 *   2 render scale 0.4, 10 passes, small shaders 30fps 2 card shine/tilt at ≤60 Hz, word-wave
 *   3 sim 96 / dye 384, frost 8 taps, scale 0.35         for long paragraphs
 *   4 sim 64 / dye 256, 8 passes, scale 0.3, sim 30 Hz 3 game physics at 45 Hz
 *   5 background frozen on its last frame (still
 *     redrawn on scroll / view changes), glass kept
 *
 * Which ladder? fluid.ts reports GPU time per frame (WebGL timer queries where the
 * browser has them), and the busy loops report their main-thread time. The saturated
 * one is cut first; without timer data the GPU ladder is tried first (it's where nearly
 * all of the cost lives). After a sustained run of smooth frames the governor probes one
 * rung back up; if that probe stutters it steps back and stops probing that rung.
 * The level reached is remembered per device (localStorage) as the next starting point,
 * and is re-verified by the same probing. Override: ?quality=high|low|off|lite.
 *
 * LITE MODE is the emergency step below both ladders, for a device that is still measurably
 * slow (under ~45 fps for five windows in a row, or under ~24 for two). It switches off what
 * the ladders only thin out: the live background and glass blur, drifting and autoplaying
 * things, hover effects, entrances, the drawn cursor. Content always stays (styles/lite.css).
 * It leaves again after a long smooth run; if that turns out slow, it stays for the visit.
 * Browsers that cap every page at a steady 30 fps (battery savers) are recognised and left alone.
 */
export interface Knobs {
  gpu: number; // 0..5
  cpu: number; // 0..3
  sim: number; dye: number; iter: number; scale: number; // fluid
  frost: 24 | 16 | 8; // glass blur taps
  simHz: number; // fluid simulation rate (render still every frame)
  frozen: boolean; // fluid stops animating
  smallFps: number; // stripes / heart shaders (0 = static)
  trails: boolean; particles: number; // logo game
  pointerHz: number; // card shine / tilt update rate cap (0 = every frame)
  waveLite: boolean; // long paragraphs rise word by word instead of letter by letter
  physicsHz: number; // logo game (0 = every frame)
  lite: boolean; // emergency mode: decoration off, content only
}

const GPU_MAX = 5, CPU_MAX = 3;
const LITE_KEY = 'perf-lite-v1', LITE_FOR = 24 * 3600e3; // a device found this slow starts light for a day
const KEY = 'perf-level-v3'; // v3: every device re-measures once with the startup GPU calibration

export function knobsFor(gpu: number, cpu: number, lite = false): Knobs {
  return {
    gpu, cpu, lite,
    sim: gpu >= 4 ? 64 : gpu >= 3 ? 96 : 128,
    dye: gpu >= 4 ? 256 : gpu >= 3 ? 384 : 512,
    iter: gpu >= 4 ? 8 : gpu >= 2 ? 10 : gpu >= 1 ? 14 : 20,
    scale: gpu >= 4 ? 0.4 : gpu >= 3 ? 0.5 : gpu >= 2 ? 0.6 : 0.75, // background render density (× min(dpr, 2)); grain needs ~1 px
    frost: gpu >= 3 ? 8 : gpu >= 1 ? 16 : 24,
    simHz: gpu >= 4 ? 30 : 0,
    frozen: gpu >= 5,
    smallFps: gpu >= 5 ? 0 : gpu >= 2 ? 30 : 0 /* 0 with gpu<5 = native */,
    trails: cpu < 1,
    particles: lite ? 0.3 : cpu >= 1 ? 0.6 : 1,
    pointerHz: cpu >= 2 ? 60 : 0,
    waveLite: cpu >= 2 && !lite, // lite shows text at once
    physicsHz: cpu >= 3 ? 45 : 0,
  };
}

/* ---------- state ---------- */
const listeners = new Set<(k: Knobs) => void>();
const override = (() => {
  const q = new URLSearchParams(location.search).get('quality') || (document.documentElement.dataset.quality !== 'auto' ? document.documentElement.dataset.quality : null);
  return q === 'high' ? [0, 0] : q === 'low' ? [3, 1] : q === 'off' ? [5, 2] : q === 'lite' ? [GPU_MAX, CPU_MAX] : null;
})();
const forcedLite = !!override && new URLSearchParams(location.search).get('quality') === 'lite';
let gpu = 0, cpu = 0, lite = forcedLite;
let seeded = false; // a remembered level or an override exists — no startup calibration needed
(() => {
  if (override) { [gpu, cpu] = override; seeded = true; try { localStorage.removeItem(KEY); } catch {} return; }
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved && typeof saved.g === 'number') { gpu = Math.min(GPU_MAX, saved.g); cpu = Math.min(CPU_MAX, saved.c); seeded = true; }
  } catch { /* none */ }
  try {
    const at = Number(localStorage.getItem(LITE_KEY) || 0);
    if (at && Date.now() - at < LITE_FOR && window.top === window) { lite = true; gpu = GPU_MAX; cpu = CPU_MAX; seeded = true; }
    else if (at) localStorage.removeItem(LITE_KEY);
  } catch { /* none */ }
  if (isSoftwareGL()) gpu = Math.max(gpu, 4);
})();
let knobs = knobsFor(gpu, cpu, lite);
applyClasses();

function isSoftwareGL() {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|software|microsoft basic render/i.test(name);
  } catch { return false; }
}
function applyClasses() {
  const cl = document.documentElement.classList;
  cl.toggle('perf-wave-lite', knobs.waveLite);
  cl.toggle('perf-frozen', knobs.frozen);
  cl.toggle('perf-min', knobs.lite);
  cl.toggle('perf-lite', knobs.gpu >= 2); // weak GPU: no full-screen blur behind a focused embed
}
function set(g: number, c: number) {
  g = Math.max(0, Math.min(GPU_MAX, g));
  c = Math.max(0, Math.min(CPU_MAX, c));
  if (g === gpu && c === cpu) return;
  gpu = g; cpu = c;
  if (!override) try { localStorage.setItem(KEY, JSON.stringify({ g: gpu, c: cpu })); } catch {}
  apply();
}
function apply() {
  knobs = knobsFor(gpu, cpu, lite);
  applyClasses();
  listeners.forEach((fn) => fn(knobs));
}
function setLite(on: boolean) {
  if (on === lite) return;
  lite = on;
  gpu = GPU_MAX; cpu = CPU_MAX; // leaving goes to the bottom rungs first; the governor climbs from there
  try { if (on) localStorage.setItem(LITE_KEY, String(Date.now())); else localStorage.removeItem(LITE_KEY); } catch {}
  apply();
}
/** the page is in its emergency mode: skip whatever is only decoration */
export const isLite = () => lite;

export const getKnobs = () => knobs;
/** first visit only: fluid.ts measured this GPU's real frame cost before showing anything */
export const needsCalibration = () => !seeded;
export function seedGpu(g: number) { seeded = true; set(g, cpu); }
/** live numbers for the on-device diagnostics overlay (?perf) */
export const stats = { fps: 0, p50: 0, slowPct: 0, target: 16.7, refresh: 16.7, calibration: '' as string };
/** called now and on every change */
export function onKnobs(fn: (k: Knobs) => void) { listeners.add(fn); fn(knobs); return () => listeners.delete(fn); }

/* ---------- cost reports from the busy loops ---------- */
let gpuMs = -1; // latest smoothed GPU ms per frame (fluid), -1 = unknown
let cpuMs = 0; // smoothed main-thread ms per frame from reporting loops
const cpuAcc = new Map<string, number>();
export function reportGpu(ms: number) { gpuMs = gpuMs < 0 ? ms : gpuMs * 0.8 + ms * 0.2; }
export function reportCpu(name: string, ms: number) { cpuAcc.set(name, (cpuAcc.get(name) ?? 0) + ms); }

/* ---------- the governor ---------- */
const W = {
  WINDOW: 2000, // ms (1000 during the first 12 s, so a struggling device is helped quickly)
  GAP: 250, // longer gaps = throttled/hidden tab, ignored
  BAD_P50: 1.35, // × refresh interval → frames are late
  SEVERE_P50: 2.2,
  BAD_SLOW: 0.2, // share of frames slower than 2× refresh
  GOOD_FOR_UPGRADE: 5, // consecutive good windows before probing a rung back up
  SLOW_FPS: 45, SLOW_WINDOWS: 5, // lite mode: this slow for this many windows in a row …
  DIRE_FPS: 24, DIRE_WINDOWS: 2, // … or this slow for this many
  LITE_GOOD: 20, // smooth windows in lite mode before trying the full page again
  MAX_WINDOW: 3000, // ms: a very slow page needs longer to collect enough frames to judge
  SETTLE: 1400, // ms ignored after a view change: the transition itself isn't the device's pace
};

export function startGovernor() {
  if (override) return;
  let ivs: number[] = [];
  let prev = 0, windowStart = 0, frames = 0;
  let bad = 0, good = 0;
  let probe: null | { g: number; c: number; until: number } = null;
  const banned = new Set<string>(); // rungs that failed a probe this visit
  let refresh = 1000 / 60;
  const startedAt = performance.now();
  let longs: number[] = []; // gaps over GAP: one is a hiccup, several in a window are the real pace
  let slowRun = 0, direRun = 0, liteGood = 0;
  let trial = false; // just left lite mode: falling back into it is final for this visit
  let stuck = false;
  let capMs = 0; // > 0: this browser holds every page at a steady 30 fps
  let steadyFrom: null | { g: number; c: number } = null;
  const canLite = window.top === window; // never inside the CMS preview

  const decide = (now: number) => {
    if (longs.length >= 3) ivs.push(...longs);
    if (ivs.length < (now - windowStart >= W.MAX_WINDOW ? 6 : 12)) return;
    const s = ivs.slice().sort((a, b) => a - b);
    // the display's own frame interval ≈ the fastest steady frames
    refresh = Math.min(refresh * 0.9 + s[Math.floor(s.length * 0.1)] * 0.1, s[Math.floor(s.length * 0.1)]);
    refresh = Math.max(refresh, 1000 / 240);
    const p50 = s[Math.floor(s.length * 0.5)];
    // smooth = keeping up with the display, but never chasing more than 60 fps: a 120/144 Hz
    // screen running steadily at 60+ is smooth and keeps its full effects
    const p10 = s[Math.floor(s.length * 0.1)], p90 = s[Math.floor(s.length * 0.9)];
    if (capMs && p50 < 25) capMs = 0; // the cap was lifted
    const target = Math.max(refresh, 1000 / 60, capMs);
    const slow = s.filter((v) => v > target * 2).length / s.length;
    const cpuPerFrame = [...cpuAcc.values()].reduce((a, b) => a + b, 0) / Math.max(1, frames);
    cpuMs = cpuMs * 0.5 + cpuPerFrame * 0.5;
    cpuAcc.clear();
    stats.fps = Math.round(ivs.length / ((now - windowStart) / 1000)); stats.p50 = +p50.toFixed(1); stats.slowPct = Math.round(slow * 100); stats.target = +target.toFixed(1); stats.refresh = +refresh.toFixed(1);
    const isBad = p50 > target * W.BAD_P50 || slow > W.BAD_SLOW;
    const severe = p50 > target * W.SEVERE_P50;

    /* A steady 30 that doesn't react to three lighter rungs isn't a slow device: the browser is
       pacing the page (iOS Low Power Mode, Chrome's Energy Saver). Give everything back. */
    const steady = !capMs && !lite && p10 > 30.5 && p90 < 36.5;
    if (steady) {
      steadyFrom ??= { g: gpu, c: cpu };
      if (gpu + cpu >= steadyFrom.g + steadyFrom.c + 3 || (gpu >= GPU_MAX && cpu >= CPU_MAX)) {
        capMs = 1000 / 30; bad = good = slowRun = direRun = 0; probe = null;
        const f = steadyFrom; steadyFrom = null;
        set(f.g, f.c);
        return;
      }
    } else steadyFrom = null;

    // lite mode: in when it is really slow, out after a long smooth run
    const fps = 1000 / (s.reduce((a, b) => a + b, 0) / s.length), limit = 0.75 * (1000 / target);
    if (lite) {
      liteGood = p50 < target * 1.15 && slow < 0.06 ? liteGood + 1 : 0;
      if (!stuck && liteGood >= W.LITE_GOOD) { liteGood = 0; trial = true; bad = good = 0; setLite(false); }
      return;
    }
    // (someone using an embedded page: that page sets the pace, not this one)
    const own = canLite && !steady && !document.documentElement.classList.contains('hx-live');
    slowRun = own && fps < Math.min(W.SLOW_FPS, limit) ? slowRun + 1 : 0;
    direRun = own && fps < Math.min(W.DIRE_FPS, limit) ? direRun + 1 : 0;
    // (merely slow: the ladders get their full say first — they may be all it needs)
    if ((slowRun >= W.SLOW_WINDOWS && (gpu >= GPU_MAX || cpu >= CPU_MAX)) || direRun >= W.DIRE_WINDOWS) {
      slowRun = direRun = bad = good = 0; probe = null;
      if (trial) stuck = true;
      setLite(true);
      return;
    }

    if (probe) {
      if (isBad) { banned.add(`${gpu},${cpu}`); set(probe.g, probe.c); probe = null; good = 0; bad = 0; return; }
      if (now > probe.until) probe = null; // probe held: keep it
    }
    if (isBad) {
      good = 0;
      if (++bad < 2 && !severe && slowRun < 2) return; // one bad window can be a one-off (decode, GC)
      bad = 0;
      const n = severe || slowRun >= 2 ? 2 : 1;
      // which resource is saturated?
      // which resource is saturated? GPU time comes from timer queries (when available);
      // a GPU that is measurably idle means the main thread is the bottleneck
      const gpuBound = gpuMs >= 0 ? gpuMs > target * 0.6 : null; // null = no timer data
      const mainBound = gpuBound === false || cpuMs > target * 0.45;
      if (mainBound && cpu < CPU_MAX) set(gpu, cpu + n);
      else if (gpu < GPU_MAX) set(gpu + n, cpu); // GPU-bound / unknown — or CPU rungs used up (a lighter or frozen fluid also frees main-thread time)
      else if (cpu < CPU_MAX) set(gpu, cpu + n);
    } else {
      bad = 0;
      const headroom = p50 < target * 1.1 && slow < 0.04;
      if (headroom && (gpu > 0 || cpu > 0) && ++good >= W.GOOD_FOR_UPGRADE) {
        good = 0;
        // restore the GPU rungs first (they carry the most visible effects), then the CPU rungs
        const g = gpu > 0 ? gpu - 1 : 0;
        const c = g === gpu ? Math.max(0, cpu - 1) : cpu;
        if (!banned.has(`${g},${c}`)) { probe = { g: gpu, c: cpu, until: now + W.WINDOW * 3 }; set(g, c); }
      }
    }
  };

  let settleUntil = 0;
  const restart = (now: number) => { ivs = []; longs = []; frames = 0; windowStart = now; cpuAcc.clear(); };
  window.addEventListener('viewchange', () => { settleUntil = performance.now() + W.SETTLE; });
  const tick = (now: number) => {
    if (now < settleUntil) { prev = now; restart(now); requestAnimationFrame(tick); return; }
    if (prev && !document.hidden) {
      const dt = now - prev;
      if (dt < W.GAP) { ivs.push(dt); frames++; } else if (dt < 2000) { longs.push(dt); frames++; }
    }
    prev = now;
    const span = now - windowStart;
    // under 12 frames a second the window stays open until there is enough to judge
    if (span >= (now - startedAt < 12000 ? 1000 : W.WINDOW) && (ivs.length >= 12 || span >= W.MAX_WINDOW)) {
      decide(now);
      restart(now);
    }
    requestAnimationFrame(tick);
  };
  document.addEventListener('visibilitychange', () => { prev = 0; ivs = []; longs = []; windowStart = performance.now(); });
  setTimeout(() => requestAnimationFrame((t) => { windowStart = prev = t; requestAnimationFrame(tick); }), 1500);
}

// inspection hook (also in production, for diagnosing a visitor's device): window.__perf.state()
{
  (window as unknown as { __perf: unknown }).__perf = {
    state: () => ({ gpu, cpu, lite, gpuMs: +gpuMs.toFixed(2), cpuMs: +cpuMs.toFixed(2), knobs }),
    set: (g: number, c: number) => set(g, c),
    lite: (on = true) => setLite(on),
  };
}
