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
 * LITE MODE is the emergency step below both ladders. It switches off what the ladders only
 * thin out: the live background and glass blur, drifting things, hover effects,
 * entrances, the drawn cursor. Content always stays (styles/lite.css). Two ways in:
 *  1. While the site loads (bootCheck): on EVERY visit the graphics card draws a few real full
 *     quality frames, the processor runs a tiny fixed job and the frame rate behind the intro is
 *     counted. A clearly slow result, or two so-so ones, and the page is revealed light.
 *  2. While it's used: slow stretches add up (short ones too: lag only shows while someone is
 *     moving), and once the ladders have nothing left to give, lite mode takes over.
 * It then stays for the visit. The next visit measures again.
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
const LITE_KEY = 'perf-lite-v3', LITE_FOR = 7 * 24 * 3600e3; // { at, n }: n visits in a row that turned out slow in use
const KEY = 'perf-level-v4'; // v4: levels remembered before the 22 Dec fixes could be wrong (reopening projects pushed fast devices down)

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
let strikes = 0;
let seeded = false; // a remembered level or an override exists — no startup calibration needed
(() => {
  if (override) { [gpu, cpu] = override; seeded = true; try { localStorage.removeItem(KEY); } catch {} return; }
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved && typeof saved.g === 'number') { gpu = Math.min(GPU_MAX, saved.g); cpu = Math.min(CPU_MAX, saved.c); seeded = true; }
  } catch { /* none */ }
  try {
    for (const old of ['perf-lite-v1', 'perf-lite-v2', 'perf-level-v3']) localStorage.removeItem(old);
    const was = JSON.parse(localStorage.getItem(LITE_KEY) || 'null');
    if (was && Date.now() - was.at < LITE_FOR) {
      strikes = was.n;
      // slow twice: start light right away. Slow once: could have been a busy moment, so it's
      // one point in this visit's check, not a verdict
      if (strikes >= 2 && window.top === window) { lite = true; gpu = GPU_MAX; cpu = CPU_MAX; seeded = true; }
    } else if (was) localStorage.removeItem(LITE_KEY);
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
  apply();
}
/** the page is in its emergency mode: skip whatever is only decoration */
export const isLite = () => lite;

export const getKnobs = () => knobs;
/** first visit only: fluid.ts picks the starting rung from this GPU's real frame cost */
export const needsCalibration = () => !seeded;

/* ---------- The check while the site loads ---------- */
const BOOT = {
  GPU_BAD: 13, GPU_SOSO: 8, // ms for one full quality background frame
  CPU_BAD: 3, CPU_SOSO: 1.8, // × the time a normal laptop needs for the fixed job
  PACE_BAD: 25, PACE_SOSO: 20, // ms between frames behind the intro (16.7 = 60 fps)
};
const boot = { gpu: -1, cpu: -1, pace: -1, points: 0, why: [] as string[] };
let introCap = false; // even the nearly empty intro ran at an exact 30: that's the browser's own limit
const canCheck = () => !override && window.top === window;

function cpuJob() {
  // objects, strings, sorting, maths: what the page's own scripts do. ~2.5 ms on a normal laptop
  const t = performance.now();
  const a: { k: string; v: number }[] = [];
  let x = 7;
  for (let i = 0; i < 6000; i++) { x = (x * 16807) % 2147483647; a.push({ k: 'n' + (x % 997), v: Math.sin(x) * Math.sqrt(i) }); }
  a.sort((p, q) => p.v - q.v);
  const m = new Map<string, number>();
  for (const o of a) m.set(o.k, (m.get(o.k) ?? 0) + o.v);
  return performance.now() - t + (m.size ? 0 : 1);
}
function weakHardware() {
  const n = navigator as Navigator & { deviceMemory?: number };
  const cores = n.hardwareConcurrency || 8, mem = n.deviceMemory || 8;
  return cores <= 2 || mem <= 2 || (cores <= 4 && mem <= 4);
}
function judge() {
  if (lite || !canCheck()) return;
  const why: string[] = [];
  let p = 0;
  const add = (n: number, w: string) => { if (n) { p += n; why.push(w); } };
  add(boot.gpu >= BOOT.GPU_BAD ? 2 : boot.gpu >= BOOT.GPU_SOSO ? 1 : 0, 'graphics');
  add(boot.cpu >= BOOT.CPU_BAD ? 2 : boot.cpu >= BOOT.CPU_SOSO ? 1 : 0, 'processor');
  if (!introCap) add(boot.pace >= BOOT.PACE_BAD ? 2 : boot.pace >= BOOT.PACE_SOSO ? 1 : 0, 'intro');
  add(strikes ? 1 : 0, 'last visit');
  // the spec sheet alone never decides, it only tips a measurement that was already so-so
  if (p) add(weakHardware() ? 1 : 0, 'hardware');
  boot.points = p; boot.why = why;
  if (p >= 2) { stats.lite = `loading: ${why.join(' + ')}`; setLite(true); }
}
/** fluid.ts: ms this GPU needs for one full quality frame, glass included (measured on every load) */
export const wantsGpuCheck = () => canCheck() && !lite;
export function bootGpu(ms: number) { boot.gpu = ms; judge(); }
/** both measured comfortably fast while loading: a jerky page change is then the change itself (pictures
 *  decoding, a video starting), and says nothing about the device */
const provenFast = () => boot.gpu >= 0 && boot.gpu < BOOT.GPU_SOSO && boot.cpu >= 0 && boot.cpu < BOOT.CPU_SOSO;
/** counts frames from the first script until the page is revealed; call the result right before that */
export function bootCheck() {
  if (!canCheck() || lite) return () => {};
  let best = Infinity;
  for (let i = 0; i < 6; i++) best = Math.min(best, cpuJob()); // the best round: the others can be interrupted by loading
  boot.cpu = best / CPU_REF;
  judge();
  const iv: number[] = [];
  let prev = 0, on = true;
  const tick = (now: number) => {
    if (!on) return;
    if (prev && !document.hidden && now - prev < 1000) iv.push(now - prev);
    prev = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return () => {
    on = false;
    const s = iv.slice(Math.floor(iv.length * 0.25)).sort((a, b) => a - b); // the first frames compete with loading itself
    if (s.length < 15) return;
    const at = (q: number) => s[Math.floor(s.length * q)];
    boot.pace = at(0.5);
    introCap = at(0.1) > 30.5 && at(0.9) < 36.5;
    judge();
  };
}
export function seedGpu(g: number) { seeded = true; set(g, cpu); }
/** live numbers for the on-device diagnostics overlay (?perf) */
export const stats = { fps: 0, p50: 0, slowPct: 0, target: 16.7, refresh: 16.7, calibration: '' as string, lite: '' as string, score: 0 };
const CPU_REF = 2.5;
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
  WINDOW: 1000, // ms: short, because lag comes in bursts (a hover, a scroll)
  GAP: 250, // longer gaps = throttled/hidden tab, ignored
  BAD_P50: 1.35, // × refresh interval → frames are late
  SEVERE_P50: 2.2,
  BAD_SLOW: 0.2, // share of frames slower than 2× refresh
  GOOD_FOR_UPGRADE: 10, // consecutive good windows before probing a rung back up
  SLOW_FPS: 50, LITE_SCORE: 5, // lite mode: every slow second adds 1, every smooth one takes a little off …
  FORGET: 0.12,
  LITE_ALWAYS: 9, // … and at this score it no longer matters whether the ladders have rungs left
  DIRE_FPS: 24, DIRE_WINDOWS: 2, // … or this slow for this many seconds in a row
  TRANSITION_FPS: 28, // a view change that averages less than this counts as slow too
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
  let longs: number[] = []; // gaps over GAP: one is a hiccup, several in a window are the real pace
  let slowRun = 0, direRun = 0, score = 0;
  let capMs = introCap ? 1000 / 30 : 0; // > 0: this browser holds every page at a steady 30 fps
  let steadyFrom: null | { g: number; c: number } = null, liteForSteady = 0;
  const canLite = window.top === window; // never inside the CMS preview
  const goLite = (why: string) => {
    stats.lite = why;
    probe = null;
    strikes++;
    try { localStorage.setItem(LITE_KEY, JSON.stringify({ at: Date.now(), n: strikes })); } catch {}
    setLite(true);
  };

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

    const fps = 1000 / (s.reduce((a, b) => a + b, 0) / s.length), limit = 0.85 * (1000 / target);
    /* An exact, steady 30 is either the browser's own limit (iOS Low Power Mode, Chrome's Energy
       Saver) or a graphics card that just misses every other frame. The intro tells them apart
       (introCap). Without one, lite mode does: if the page is still at an exact 30 with next to
       nothing left to draw, it was the browser, and everything comes back. */
    const steady = !capMs && p10 > 30.5 && p90 < 36.5;
    if (lite) {
      if (liteForSteady && now - liteForSteady > 2500) {
        const f = steadyFrom;
        liteForSteady = 0;
        if (steady && f) {
          capMs = 1000 / 30; score = 0; stats.lite = '';
          strikes = Math.max(0, strikes - 1);
          try { localStorage.removeItem(LITE_KEY); } catch {}
          setLite(false); set(f.g, f.c);
        }
      }
      return;
    }
    if (steady) steadyFrom ??= { g: gpu, c: cpu };

    // (someone using an embedded page: that page sets the pace, not this one)
    const own = canLite && !document.documentElement.classList.contains('hx-live');
    const isSlow = own && (isBad || fps < Math.min(W.SLOW_FPS, limit));
    slowRun = isSlow ? slowRun + 1 : 0;
    direRun = own && fps < Math.min(W.DIRE_FPS, limit) ? direRun + 1 : 0;
    score = isSlow ? score + 1 : Math.max(0, score - W.FORGET);
    stats.score = +score.toFixed(1);
    // (merely slow: the ladders get their say first — they may be all it needs)
    if (direRun >= W.DIRE_WINDOWS || score >= W.LITE_ALWAYS || (score >= W.LITE_SCORE && isSlow && (gpu >= GPU_MAX || cpu >= CPU_MAX))) {
      if (steady) liteForSteady = now; else steadyFrom = null;
      slowRun = direRun = bad = good = 0;
      goLite(`in use: ${Math.round(fps)} fps`);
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
        if (!banned.has(`${g},${c}`)) { probe = { g: gpu, c: cpu, until: now + 6000 }; set(g, c); }
      }
    }
  };

  let settleUntil = 0;
  const restart = (now: number) => { ivs = []; longs = []; frames = 0; windowStart = now; cpuAcc.clear(); };
  let moveFrom = 0, moveFrames = 0;
  window.addEventListener('viewchange', () => { settleUntil = performance.now() + W.SETTLE; moveFrom = 0; });
  // a desktop window behind another one is slowed down by the browser: its pace isn't the device's
  const desk = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const tick = (now: number) => {
    if (desk && !document.hasFocus()) { prev = moveFrom = 0; restart(now); requestAnimationFrame(tick); return; }
    if (now < settleUntil) {
      if (!moveFrom) { moveFrom = now; moveFrames = 0; } else moveFrames++;
      prev = now; restart(now); requestAnimationFrame(tick); return;
    }
    if (moveFrom) {
      // the transition just ended: opening a page this jerkily is lag as well
      const f = moveFrames / ((now - moveFrom) / 1000);
      moveFrom = 0;
      if (!lite && canLite && !document.hidden && !provenFast() && f < Math.min(W.TRANSITION_FPS, 0.75 * (1000 / Math.max(1000 / 60, capMs)))) {
        score += 2;
        if (score >= W.LITE_ALWAYS) goLite(`opening pages: ${Math.round(f)} fps`);
      }
    }
    if (prev && !document.hidden) {
      const dt = now - prev;
      if (dt < W.GAP) { ivs.push(dt); frames++; } else if (dt < 2000) { longs.push(dt); frames++; }
    }
    prev = now;
    const span = now - windowStart;
    // under 12 frames a second the window stays open until there is enough to judge
    if (span >= W.WINDOW && (ivs.length >= 12 || span >= W.MAX_WINDOW)) {
      decide(now);
      restart(now);
    }
    requestAnimationFrame(tick);
  };
  document.addEventListener('visibilitychange', () => { prev = 0; ivs = []; longs = []; windowStart = performance.now(); });
  setTimeout(() => requestAnimationFrame((t) => { windowStart = prev = t; requestAnimationFrame(tick); }), 700);
}

// inspection hook (also in production, for diagnosing a visitor's device): window.__perf.state()
{
  (window as unknown as { __perf: unknown }).__perf = {
    state: () => ({ gpu, cpu, lite, gpuMs: +gpuMs.toFixed(2), cpuMs: +cpuMs.toFixed(2), knobs, boot, stats }),
    set: (g: number, c: number) => set(g, c),
    lite: (on = true) => setLite(on),
  };
}
