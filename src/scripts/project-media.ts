/**
 * Videos on project pages. The build leaves their addresses in data-hold-* (Shell.astro), so
 * nothing downloads for a project nobody opened. Opening one hands them over: the browser then
 * reads each video's size and first frame, and autoplaying ones start loading as they come near
 * the screen. Leaving the project pauses whatever was still playing.
 */
import { isLite, onKnobs } from './perf';

/* Lite mode (perf.ts, a device measured to be too slow): videos that would play by themselves
   wait on their first frame with the player's own controls, so they can all still be watched. */
let io: IntersectionObserver | null = null;
const held = new Set<HTMLVideoElement>();
export function holdForLite(v: HTMLVideoElement) {
  if (held.has(v)) return;
  if (!v.controls) { v.controls = true; v.dataset.liteControls = ''; }
  v.autoplay = false;
  v.pause();
  held.add(v);
}
onKnobs((k) => {
  if (k.lite) {
    document.querySelectorAll<HTMLVideoElement>('.pp video[data-hold-autoplay], .pp video[data-playback="view"]').forEach((v) => {
      if (!v.paused) holdForLite(v);
      else if (v.closest('.pp:not([hidden])') && !v.dataset.holdSrc) { io?.unobserve(v); holdForLite(v); }
    });
  } else {
    for (const v of held) {
      if (v.dataset.liteControls !== undefined) { v.controls = false; delete v.dataset.liteControls; }
      if (v.closest('.pp:not([hidden])') && v.offsetParent) near(v);
    }
    held.clear();
  }
});

const near = (v: HTMLVideoElement) => {
  io ??= new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    const el = e.target as HTMLVideoElement;
    io!.unobserve(el);
    el.autoplay = true; // from here the browser runs it: plays on screen, rests off screen
    el.play().catch(() => {});
  }), { rootMargin: '60% 0px' });
  io.observe(v);
};

export function wakeVideos(article: HTMLElement) {
  article.querySelectorAll<HTMLVideoElement>('video').forEach((v) => {
    const { holdSrc, holdPoster } = v.dataset;
    if (holdPoster) { v.poster = holdPoster; delete v.dataset.holdPoster; }
    if (holdSrc) {
      delete v.dataset.holdSrc;
      const auto = v.dataset.holdAutoplay !== undefined;
      if (auto) { v.muted = v.defaultMuted = true; v.preload = 'metadata'; }
      const speed = parseFloat(v.dataset.speed || '') || 0;
      if (speed) v.defaultPlaybackRate = v.playbackRate = speed; // loading a file resets the rate to the default
      // (#t: phones only paint a first frame when asked for one)
      v.src = isLite() && auto && !v.poster ? `${holdSrc}#t=0.01` : holdSrc;
    }
    if (v.dataset.holdAutoplay !== undefined) { if (isLite()) holdForLite(v); else near(v); }
  });
}
export function restVideos(article: HTMLElement) {
  article.querySelectorAll<HTMLVideoElement>('video').forEach((v) => { io?.unobserve(v); if (!v.paused) v.pause(); });
}
