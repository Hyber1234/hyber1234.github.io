/**
 * On-device diagnostics: open the site with ?perf to see live numbers in a corner —
 * frame rate, frame time vs target, the governor's level and what it measured, the
 * startup GPU calibration, the background canvas size and the GPU name. Lets a real
 * phone report what is actually happening on it.
 */
import { stats, getKnobs } from './perf';

export function initPerfOverlay() {
  if (!new URLSearchParams(location.search).has('perf')) return;
  const box = document.createElement('pre');
  box.style.cssText = 'position:fixed;left:6px;bottom:6px;z-index:9999;margin:0;padding:6px 8px;font:11px/1.35 ui-monospace,monospace;color:#50ecff;background:rgba(0,0,0,.78);border-radius:8px;pointer-events:none;white-space:pre';
  document.body.append(box);
  let renderer = '?';
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const e = gl?.getExtension('WEBGL_debug_renderer_info');
    renderer = e ? String(gl!.getParameter(e.UNMASKED_RENDERER_WEBGL)) : 'hidden by browser';
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch { /* none */ }
  const bg = document.querySelector<HTMLCanvasElement>('.liquid-bg');
  setInterval(() => {
    const p = (window as unknown as { __perf?: { state(): { gpu: number; cpu: number; gpuMs: number; cpuMs: number } } }).__perf?.state();
    const k = getKnobs();
    const b = (p as unknown as { boot: { gpu: number; cpu: number; pace: number; points: number } }).boot;
    box.textContent = [
      `fps ${stats.fps}  p50 ${stats.p50}ms / target ${stats.target}ms  slow ${stats.slowPct}%`,
      `level gpu ${p?.gpu} cpu ${p?.cpu}${k.lite ? '  LITE' : ''}  gpu ${p?.gpuMs}ms  cpu ${p?.cpuMs}ms`,
      `load check: gpu ${b.gpu.toFixed(1)}ms  cpu ${b.cpu.toFixed(1)}x  intro ${b.pace.toFixed(1)}ms  = ${b.points} pts`,
      k.lite ? `lite because ${stats.lite || 'remembered / forced'}` : `lag score ${stats.score}`,
      `calib ${stats.calibration || '(remembered level)'}`,
      `canvas ${bg?.width}x${bg?.height}  dpr ${devicePixelRatio}  frost ${k.frost}  sim ${k.sim}/${k.dye}${k.frozen ? ' FROZEN' : ''}`,
      renderer.slice(0, 48),
    ].join('\n');
  }, 500);
}
