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
 * and is re-verified by the same probing. Override: ?quality=high|low|off.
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
}

const GPU_MAX = 5, CPU_MAX = 3;
const KEY = 'perf-level-v3'; // v3: every device re-measures once with the startup GPU calibration

export function knobsFor(gpu: number, cpu: number): Knobs {
  return {
    gpu, cpu,
    sim: gpu >= 4 ? 64 : gpu >= 3 ? 96 : 128,
    dye: gpu >= 4 ? 256 : gpu >= 3 ? 384 : 512,
    iter: gpu >= 4 ? 8 : gpu >= 2 ? 10 : gpu >= 1 ? 14 : 20,
    scale: gpu >= 4 ? 0.4 : gpu >= 3 ? 0.5 : gpu >= 2 ? 0.6 : 0.75, // background render density (× min(dpr, 2)); grain needs ~1 px
    frost: gpu >= 3 ? 8 : gpu >= 1 ? 16 : 24,
    simHz: gpu >= 4 ? 30 : 0,
    frozen: gpu >= 5,
    smallFps: gpu >= 5 ? 0 : gpu >= 2 ? 30 : 0 /* 0 with gpu<5 = native */,
    trails: cpu < 1,
    particles: cpu >= 1 ? 0.6 : 1,
    pointerHz: cpu >= 2 ? 60 : 0,
    waveLite: cpu >= 2,
    physicsHz: cpu >= 3 ? 45 : 0,
  };
}

/* ---------- state ---------- */
const listeners = new Set<(k: Knobs) => void>();
const override = (() => {
  const q = new URLSearchParams(location.search).get('quality') || (document.documentElement.dataset.quality !== 'auto' ? document.documentElement.dataset.quality : null);
  return q === 'high' ? [0, 0] : q === 'low' ? [3, 1] : q === 'off' ? [5, 2] : null;
})();
let gpu = 0, cpu = 0;
let seeded = false; // a remembered level or an override exists — no startup calibration needed
(() => {
  if (override) { [gpu, cpu] = override; seeded = true; try { localStorage.removeItem(KEY); } catch {} return; }
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved && typeof saved.g === 'number') { gpu = Math.min(GPU_MAX, saved.g); cpu = Math.min(CPU_MAX, saved.c); seeded = true; }
  } catch { /* none */ }
  if (isSoftwareGL()) gpu = Math.max(gpu, 4);
})();
let knobs = knobsFor(gpu, cpu);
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
  cl.toggle('perf-lite', knobs.gpu >= 2); // weak GPU: no full-screen blur behind a focused embed
}
function set(g: number, c: number) {
  g = Math.max(0, Math.min(GPU_MAX, g));
  c = Math.max(0, Math.min(CPU_MAX, c));
  if (g === gpu && c === cpu) return;
  gpu = g; cpu = c;
  knobs = knobsFor(gpu, cpu);
  applyClasses();
  if (!override) try { localStorage.setItem(KEY, JSON.stringify({ g: gpu, c: cpu })); } catch {}
  listeners.forEach((fn) => fn(knobs));
}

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

  const decide = (now: number) => {
    if (ivs.length < 12) return;
    const s = ivs.slice().sort((a, b) => a - b);
    // the display's own frame interval ≈ the fastest steady frames
    refresh = Math.min(refresh * 0.9 + s[Math.floor(s.length * 0.1)] * 0.1, s[Math.floor(s.length * 0.1)]);
    refresh = Math.max(refresh, 1000 / 240);
    const p50 = s[Math.floor(s.length * 0.5)];
    // smooth = keeping up with the display, but never chasing more than 60 fps: a 120/144 Hz
    // screen running steadily at 60+ is smooth and keeps its full effects
    const target = Math.max(refresh, 1000 / 60);
    const slow = s.filter((v) => v > target * 2).length / s.length;
    const cpuPerFrame = [...cpuAcc.values()].reduce((a, b) => a + b, 0) / Math.max(1, frames);
    cpuMs = cpuMs * 0.5 + cpuPerFrame * 0.5;
    cpuAcc.clear();
    stats.fps = Math.round(ivs.length / ((now - windowStart) / 1000)); stats.p50 = +p50.toFixed(1); stats.slowPct = Math.round(slow * 100); stats.target = +target.toFixed(1); stats.refresh = +refresh.toFixed(1);
    const isBad = p50 > target * W.BAD_P50 || slow > W.BAD_SLOW;
    const severe = p50 > target * W.SEVERE_P50;

    if (probe) {
      if (isBad) { banned.add(`${gpu},${cpu}`); set(probe.g, probe.c); probe = null; good = 0; bad = 0; return; }
      if (now > probe.until) probe = null; // probe held: keep it
    }
    if (isBad) {
      good = 0;
      if (++bad < 2 && !severe) return; // one bad window can be a one-off (decode, GC)
      bad = 0;
      const n = severe ? 2 : 1;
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

  const tick = (now: number) => {
    if (prev) {
      const dt = now - prev;
      if (dt < W.GAP && !document.hidden) { ivs.push(dt); frames++; }
    }
    prev = now;
    if (now - windowStart >= (now - startedAt < 12000 ? 1000 : W.WINDOW)) {
      decide(now);
      ivs = []; frames = 0; windowStart = now;
    }
    requestAnimationFrame(tick);
  };
  document.addEventListener('visibilitychange', () => { prev = 0; ivs = []; });
  setTimeout(() => requestAnimationFrame((t) => { windowStart = prev = t; requestAnimationFrame(tick); }), 1500);
}

// inspection hook (also in production, for diagnosing a visitor's device): window.__perf.state()
{
  (window as unknown as { __perf: unknown }).__perf = {
    state: () => ({ gpu, cpu, gpuMs: +gpuMs.toFixed(2), cpuMs: +cpuMs.toFixed(2), knobs }),
    set: (g: number, c: number) => set(g, c),
  };
}
