/**
 * Videos on project pages. The build leaves their addresses in data-hold-* (Shell.astro), so
 * nothing downloads for a project nobody opened. Opening one hands them over: the browser then
 * reads each video's size and first frame, and autoplaying ones start loading as they come near
 * the screen. Leaving the project pauses whatever was still playing.
 */
let io: IntersectionObserver | null = null;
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

const phone = matchMedia('(max-width: 639px)');
/** a block with its own look on phones is in the page twice (lib/render.ts): the version this screen
    never shows doesn't load its video. Turning the screen past the breakpoint wakes the other one */
const off = (el: Element) => !!el.closest(phone.matches ? '.blk-only-desktop' : '.blk-only-phone');
let awake: HTMLElement | null = null;
phone.addEventListener('change', () => { if (awake && !awake.hidden) wakeVideos(awake); });

export function wakeVideos(article: HTMLElement) {
  awake = article;
  article.querySelectorAll<HTMLVideoElement>('video').forEach((v) => {
    if (off(v)) return;
    const { holdSrc, holdPoster } = v.dataset;
    if (holdPoster) { v.poster = holdPoster; delete v.dataset.holdPoster; }
    if (holdSrc) {
      delete v.dataset.holdSrc;
      const auto = v.dataset.holdAutoplay !== undefined;
      if (auto) { v.muted = v.defaultMuted = true; v.preload = 'metadata'; }
      const speed = parseFloat(v.dataset.speed || '') || 0;
      if (speed) v.defaultPlaybackRate = v.playbackRate = speed; // loading a file resets the rate to the default
      v.src = holdSrc;
    }
    if (v.dataset.holdAutoplay !== undefined) near(v);
  });
}
export function restVideos(article: HTMLElement) {
  article.querySelectorAll<HTMLVideoElement>('video').forEach((v) => { io?.unobserve(v); if (!v.paused) v.pause(); });
}
