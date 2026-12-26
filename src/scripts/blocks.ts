/**
 * Behaviour for project-page blocks (markup from src/lib/render.ts): carousels, before/after
 * sliders, lightbox, count-up stats, GIF playback modes, click-to-load video and embeds,
 * parallax images. Event delegation + IntersectionObserver, so it also works for content
 * re-rendered later (draft preview, the CMS builder canvas).
 */
import { isLite } from './perf';
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
import { fitLines } from './fit-line';
import { initHtmlEmbeds } from './html-embed';
import { openLightbox, itemFromMedia, type LightboxItem } from './lightbox';
import { splitLetters } from './intro';
let delegated = false;

/* ---------- carousel ----------
   Paged by where the track can actually scroll to: when several slides fit in view, the last
   few share one final page, so the dots match the real number of stops. */
const carTrack = (car: HTMLElement) => car.querySelector<HTMLElement>('.blk-car__track');
/** scroll positions the carousel can stop at (one per slide start, clamped, de-duplicated) */
function carPages(car: HTMLElement): number[] {
  const track = carTrack(car);
  if (!track) return [0];
  const max = Math.max(0, track.scrollWidth - track.clientWidth);
  const out: number[] = [];
  for (const sl of Array.from(track.querySelectorAll<HTMLElement>('.blk-car__slide'))) {
    const x = Math.min(max, Math.max(0, sl.offsetLeft - track.offsetLeft));
    if (!out.length || x - out[out.length - 1] > 4) out.push(x);
  }
  if (max > 4 && (!out.length || max - out[out.length - 1] > 4)) out.push(max);
  return out.length ? out : [0];
}
function carIndex(car: HTMLElement) {
  const track = carTrack(car)!;
  const pages = carPages(car);
  let best = 0, d = Infinity;
  pages.forEach((x, i) => { const dd = Math.abs(x - track.scrollLeft); if (dd < d) { d = dd; best = i; } });
  return best;
}
function carGo(car: HTMLElement, i: number) {
  const track = carTrack(car), pages = carPages(car);
  if (!track) return;
  track.scrollTo({ left: pages[Math.max(0, Math.min(pages.length - 1, i))], behavior: reduce ? 'auto' : 'smooth' });
}
function carStep(car: HTMLElement, dir: number) {
  const pages = carPages(car);
  if (pages.length < 2) return;
  const loop = car.dataset.loop === '1' || car.dataset.autoplay !== '0';
  let n = carIndex(car) + dir;
  if (n >= pages.length) n = loop ? 0 : pages.length - 1;
  if (n < 0) n = loop ? pages.length - 1 : 0;
  carGo(car, n);
}
function initCarousel(car: HTMLElement) {
  if (car.dataset.ready) return;
  car.dataset.ready = '1';
  const track = carTrack(car);
  if (!track) return;
  const dotsBox = car.querySelector<HTMLElement>('.blk-car__dots');
  const nav = car.querySelector<HTMLElement>('.blk-car__nav');
  // one dot per page, rebuilt whenever the layout changes (images load, resize)
  let count = -1;
  const sync = () => {
    const n = carPages(car).length;
    if (nav) nav.style.visibility = n > 1 ? '' : 'hidden';
    if (!dotsBox || n === count) return;
    count = n;
    dotsBox.hidden = n < 2;
    dotsBox.innerHTML = Array.from({ length: n }, (_, i) => `<button type="button" class="blk-car__dot" data-go="${i}" aria-label="Page ${i + 1} of ${n}"></button>`).join('');
    mark();
  };
  const mark = () => { const i = carIndex(car); dotsBox?.querySelectorAll('.blk-car__dot').forEach((d, k) => d.classList.toggle('is-on', k === i)); };
  new ResizeObserver(sync).observe(track);
  track.querySelectorAll('img').forEach((im) => im.addEventListener('load', sync, { once: true }));
  sync();
  track.addEventListener('scroll', mark, { passive: true });
  // mouse drag to scroll (touch scrolls natively). The pointer is only captured once it's
  // really a drag, so a plain click still reaches the image (and opens it in the viewer).
  let sx = 0, sl = 0, down = false, moved = false, pid = -1;
  track.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse' || e.button !== 0) return; down = true; moved = false; sx = e.clientX; sl = track.scrollLeft; pid = e.pointerId; });
  track.addEventListener('pointermove', (e) => {
    if (!down) return;
    const dx = e.clientX - sx;
    if (!moved && Math.abs(dx) > 4) { moved = true; track.classList.add('is-drag'); try { track.setPointerCapture(pid); } catch { /* gone */ } }
    if (moved) track.scrollLeft = sl - dx;
  });
  const up = () => { if (!down) return; down = false; track.classList.remove('is-drag'); if (moved) { car.dataset.dragEnd = String(performance.now()); carGo(car, carIndex(car)); } };
  track.addEventListener('pointerup', up);
  track.addEventListener('pointercancel', up);
  track.addEventListener('click', (e) => { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } }, true);
  const secs = parseFloat(car.dataset.autoplay || '0');
  if (secs > 0 && !reduce) {
    let hover = false, vis = false;
    car.addEventListener('pointerenter', () => { hover = true; });
    car.addEventListener('pointerleave', () => { hover = false; });
    new IntersectionObserver(([en]) => { vis = en.isIntersecting; }).observe(car);
    setInterval(() => { if (vis && !isLite() && !hover && !document.hidden && !down && !document.documentElement.classList.contains('lb-open')) carStep(car, 1); }, secs * 1000);
  }
}

/* ---------- before / after ---------- */
function initCompare(el: HTMLElement) {
  if (el.dataset.ready) return;
  el.dataset.ready = '1';
  const handle = el.querySelector<HTMLElement>('.blk-compare__handle');
  const y = el.classList.contains('d-y');
  const set = (p: number) => {
    const v = Math.max(0, Math.min(100, p));
    el.style.setProperty('--pos', `${v}%`);
    handle?.setAttribute('aria-valuenow', String(Math.round(v)));
  };
  const at = (e: PointerEvent) => { const r = el.getBoundingClientRect(); set(y ? ((e.clientY - r.top) / r.height) * 100 : ((e.clientX - r.left) / r.width) * 100); };
  let drag = false;
  el.addEventListener('pointerdown', (e) => { drag = true; el.setPointerCapture(e.pointerId); at(e); });
  el.addEventListener('pointermove', (e) => { if (drag) at(e); });
  el.addEventListener('pointerup', () => { drag = false; });
  el.addEventListener('pointercancel', () => { drag = false; });
  handle?.addEventListener('keydown', (e) => {
    const cur = parseFloat(getComputedStyle(el).getPropertyValue('--pos')) || 50;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { set(cur - 5); e.preventDefault(); }
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { set(cur + 5); e.preventDefault(); }
  });
}

/* ---------- count-up ---------- */
function countUp(el: HTMLElement) {
  const raw = el.dataset.count || el.textContent || '';
  const m = /-?\d[\d,.]*/.exec(raw.replace('−', '-'));
  if (!m || reduce || isLite()) return;
  const target = parseFloat(m[0].replace(/,/g, ''));
  const dec = (m[0].split('.')[1] || '').length;
  const pre = raw.slice(0, m.index), post = raw.slice(m.index + m[0].length);
  const t0 = performance.now(), dur = 1400;
  const tick = (now: number) => {
    const t = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - t, 3);
    el.textContent = `${pre}${(target * e).toFixed(dec)}${post}`;
    if (t < 1) requestAnimationFrame(tick); else el.textContent = raw;
  };
  requestAnimationFrame(tick);
}

/* ---------- in-view ---------- */
let io: IntersectionObserver | null = null;
const seen = new WeakSet<Element>();
function onView(el: Element) {
  if (seen.has(el)) return;
  seen.add(el);
  const h = el as HTMLElement;
  if (h.matches('[data-count]')) countUp(h);
  if (h.matches('img[data-playback="view"]')) h.setAttribute('src', h.dataset.anim!);
  if (h.matches('video[data-playback="view"]')) (h as HTMLVideoElement).play().catch(() => {});
  if (h.matches('.blk')) h.classList.add('is-in');
}

/* ---------- timeline entrance ----------
   Once per page load, the first time its section comes in: each piece of line draws, its
   marker pops, then that step's text rises in with the site's wave (same letter-rise as
   everywhere else, timed per step). Afterwards it stays drawn — reopening the project shows
   it complete. Static in the CMS canvas and with reduced motion. */
const TL_STEP = 0.38; // s between steps — matches the CSS delays
function initTimeline(tl: HTMLElement) {
  if (tl.dataset.tl) return;
  tl.dataset.tl = '1';
  if (tl.closest('.cms-editing, .cms-canvas') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const section = tl.closest<HTMLElement>('.blk') ?? tl;
  const texts = (li: Element) => Array.from(li.querySelectorAll<HTMLElement>('.blk-tl__when, strong, .blk-tl__text')).filter((t) => t.textContent?.trim());
  tl.classList.add('tl-anim');
  tl.querySelectorAll<HTMLElement>('.blk-tl__step').forEach((li) => texts(li).forEach((t) => { splitLetters(t, t.classList.contains('blk-tl__text') && (t.textContent?.length ?? 0) > 60); t.classList.add('wave'); }));
  const play = () => {
    tl.classList.add('tl-go');
    let end = 0;
    tl.querySelectorAll<HTMLElement>('.blk-tl__step').forEach((li, i) => {
      texts(li).forEach((t, j) => {
        const d = i * TL_STEP + 0.22 + j * 0.09;
        t.style.setProperty('--wd', `${d.toFixed(2)}s`);
        t.classList.add('is-waved');
        end = Math.max(end, d + (t.textContent?.length ?? 0) * 0.022 + 0.8);
      });
    });
    // done: leave the letters plain, so later project reopenings don't hide / replay them
    window.setTimeout(() => tl.querySelectorAll<HTMLElement>('.wave').forEach((t) => t.classList.remove('wave', 'is-waved')), end * 1000);
  };
  if (section.classList.contains('is-in')) { requestAnimationFrame(play); return; }
  const mo = new MutationObserver(() => { if (section.classList.contains('is-in')) { mo.disconnect(); play(); } });
  mo.observe(section, { attributes: true, attributeFilter: ['class'] });
}

/** project media that open in the viewer on a click: content images, GIFs and videos without
 *  controls (ones with controls have their own fullscreen button), not linked images or avatars.
 *  What needs its clicks for itself (video links, embeds, the compare slider)
 *  gets a focus button in its corner instead: see addFocusButtons */
const ZOOMABLE = '.pp .blk img:not(.blk-compare img):not(a img):not(.blk-quote__avatar):not(.blk-video img):not(.blk-embed img), .pp .pp-gallery img, .pp .blk-gif video, .pp .blk-split__media video, .pp .blk-video video:not([controls])';
const FRAMED = '.pp .blk-video:has(iframe, .blk-video__poster), .pp .blk-embed, .pp .blk-split__media:has(iframe), .pp .blk-compare';
function addFocusButtons(root: ParentNode) {
  root.querySelectorAll<HTMLElement>(FRAMED).forEach((el) => {
    if (el.dataset.focusable !== undefined || el.closest('.cms-canvas, .cms-editing')) return;
    el.dataset.focusable = '';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'blk-focus';
    b.setAttribute('aria-label', 'Focus');
    b.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/></svg>';
    // the slider follows the pointer from the first press: this press isn't for it
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.append(b);
  });
}
function itemFromFramed(el: HTMLElement): LightboxItem {
  return {
    kind: 'node', src: '', from: el,
    make: () => {
      if (el.matches('.blk-compare')) {
        const c = el.cloneNode(true) as HTMLElement;
        c.querySelector('.blk-focus')?.remove();
        delete c.dataset.ready;
        c.classList.remove('has-hint');
        c.querySelectorAll('img').forEach((im) => { im.loading = 'eager'; im.sizes = '100vw'; });
        initCompare(c);
        return c;
      }
      const f = document.createElement('iframe');
      f.src = el.querySelector('iframe')?.src || el.querySelector<HTMLElement>('[data-src]')?.dataset.src || '';
      f.allow = 'autoplay; fullscreen; picture-in-picture';
      f.allowFullscreen = true;
      f.title = el.matches('.blk-video') ? 'Video' : 'Embedded content';
      if (el.matches('.blk-video')) f.style.setProperty('--ar', el.style.getPropertyValue('--ar') || '1.7778'); else f.classList.add('is-page');
      return f;
    },
  };
}
const itemFrom = (el: HTMLElement) => (el.dataset.focusable !== undefined ? itemFromFramed(el) : itemFromMedia(el));
/** open the viewer on this one; arrows step through everything on the page */
function focusOn(z: HTMLElement) {
  const scope = z.closest('.pp') ?? z.closest('.blk') ?? document;
  const all = Array.from(scope.querySelectorAll<HTMLElement>('[data-zoomable], [data-focusable]')).filter((el) => el.offsetParent !== null || el === z);
  openLightbox(all.map(itemFrom), Math.max(0, all.indexOf(z)));
}
/** a block with its own look on phones is in the page twice; links to it (#name) go to the one on show */
const phoneMq = window.matchMedia('(max-width: 639px)');
function placeAnchors(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>(phoneMq.matches ? '.blk-only-phone[data-anchor]' : '.blk-only-desktop[data-anchor]').forEach((el) => {
    const twin = (phoneMq.matches ? el.previousElementSibling : el.nextElementSibling) as HTMLElement | null;
    if (twin && twin.id === el.dataset.anchor) { twin.dataset.anchor = twin.id; twin.removeAttribute('id'); }
    el.id = el.dataset.anchor!;
    delete el.dataset.anchor;
  });
}
export function initBlocks(root: ParentNode = document) {
  placeAnchors(root);
  root.querySelectorAll<HTMLElement>(ZOOMABLE).forEach((im) => { im.dataset.zoomable = ''; });
  addFocusButtons(root);
  io ??= new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { onView(e.target); io!.unobserve(e.target); } }), { threshold: 0.25 });
  root.querySelectorAll<HTMLElement>('.blk-car').forEach(initCarousel);
  root.querySelectorAll<HTMLElement>('.blk-compare').forEach(initCompare);
  root.querySelectorAll<HTMLElement>('.blk-tl').forEach(initTimeline);
  initHtmlEmbeds(root);
  fitLines(root);
  root.querySelectorAll('[data-count], img[data-playback="view"], video[data-playback="view"], .blk:not(.pp-reveal)').forEach((el) => io!.observe(el));
  root.querySelectorAll<HTMLVideoElement>('video[data-speed]').forEach((v) => { v.playbackRate = parseFloat(v.dataset.speed!) || 1; });
  if (delegated) return;
  delegated = true;
  phoneMq.addEventListener('change', () => placeAnchors());
  document.addEventListener('click', (e) => {
    const t = e.target as Element;
    const nav = t.closest<HTMLElement>('.blk-car__btn');
    if (nav) { carStep(nav.closest('.blk-car')!, Number(nav.dataset.dir)); return; }
    const dot = t.closest<HTMLElement>('.blk-car__dot');
    if (dot) { carGo(dot.closest<HTMLElement>('.blk-car')!, Number(dot.dataset.go)); return; }
    const vp = t.closest<HTMLElement>('.blk-video__poster');
    if (vp) { const f = document.createElement('iframe'); f.src = vp.dataset.src!; f.allow = 'autoplay; fullscreen; picture-in-picture'; f.allowFullscreen = true; f.title = 'Video'; vp.replaceWith(f); return; }
    const ld = t.closest<HTMLElement>('.blk-embed__load');
    if (ld) { const f = document.createElement('iframe'); f.src = ld.dataset.src!; f.title = 'Embedded content'; if (ld.dataset.fs !== undefined) f.allowFullscreen = true; ld.replaceWith(f); return; }
    // every image and video on a project page opens in the focused viewer; arrows step through the page
    // carousel images ignore the pointer (for dragging), so a click on their slide counts too
    const z = t.closest('.blk-focus')?.closest<HTMLElement>('[data-focusable]') ?? t.closest<HTMLElement>('[data-zoomable]') ?? t.closest('.blk-car__slide')?.querySelector<HTMLElement>('[data-zoomable]') ?? null;
    if (z && !t.closest('.cms-canvas, .cms-editing')) {
      const car = z.closest<HTMLElement>('.blk-car');
      if (car && performance.now() - Number(car.dataset.dragEnd || 0) < 350) return; // that was a drag
      e.preventDefault();
      focusOn(z);
    }
  });
  // GIF "on hover": swap to the animated file while hovered
  document.addEventListener('pointerover', (e) => {
    const im = (e.target as Element).closest?.<HTMLImageElement>('img[data-playback="hover"]');
    if (im && im.dataset.anim && im.getAttribute('src') !== im.dataset.anim) { im.dataset.still = im.getAttribute('src')!; im.src = im.dataset.anim; }
    const v = (e.target as Element).closest?.<HTMLVideoElement>('video[data-playback="hover"]');
    v?.play().catch(() => {});
  });
  document.addEventListener('pointerout', (e) => {
    const im = (e.target as Element).closest?.<HTMLImageElement>('img[data-playback="hover"]');
    if (im?.dataset.still) im.src = im.dataset.still;
    const v = (e.target as Element).closest?.<HTMLVideoElement>('video[data-playback="hover"]');
    v?.pause();
  });
  // parallax images inside the project scroller
  if (!reduce) {
    let queued = false;
    document.addEventListener('scroll', () => {
      if (queued || isLite()) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; parallax(); });
    }, { capture: true, passive: true });
    const parallax = () => {
      document.querySelectorAll<HTMLElement>('.pp:not([hidden]) .blk-image.is-parallax img').forEach((im) => {
        const r = im.parentElement!.getBoundingClientRect();
        const k = (r.top + r.height / 2 - innerHeight / 2) / innerHeight;
        im.style.transform = `translate3d(0, ${(k * -6).toFixed(2)}%, 0)`;
      });
    };
  }
}
