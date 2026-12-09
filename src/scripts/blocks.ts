/**
 * Behaviour for project-page blocks (markup from src/lib/render.ts): carousels, before/after
 * sliders, lightbox, count-up stats, GIF playback modes, click-to-load video and embeds,
 * parallax images. Event delegation + IntersectionObserver, so it also works for content
 * re-rendered later (draft preview, the CMS builder canvas).
 */
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let delegated = false;

/* ---------- carousel ---------- */
function carStep(car: HTMLElement, dir: number) {
  const track = car.querySelector<HTMLElement>('.blk-car__track');
  const slides = track ? Array.from(track.querySelectorAll<HTMLElement>('.blk-car__slide')) : [];
  if (!track || !slides.length) return;
  const i = carIndex(car);
  let n = i + dir;
  const loop = car.dataset.loop === '1' || car.dataset.autoplay !== '0';
  if (n >= slides.length) n = loop ? 0 : slides.length - 1;
  if (n < 0) n = loop ? slides.length - 1 : 0;
  track.scrollTo({ left: slides[n].offsetLeft - track.offsetLeft, behavior: reduce ? 'auto' : 'smooth' });
}
function carIndex(car: HTMLElement) {
  const track = car.querySelector<HTMLElement>('.blk-car__track')!;
  const slides = Array.from(track.querySelectorAll<HTMLElement>('.blk-car__slide'));
  let best = 0, d = Infinity;
  slides.forEach((s, i) => { const dd = Math.abs(s.offsetLeft - track.offsetLeft - track.scrollLeft); if (dd < d) { d = dd; best = i; } });
  return best;
}
function initCarousel(car: HTMLElement) {
  if (car.dataset.ready) return;
  car.dataset.ready = '1';
  const track = car.querySelector<HTMLElement>('.blk-car__track');
  if (!track) return;
  const dots = Array.from(car.querySelectorAll<HTMLElement>('.blk-car__dot'));
  track.addEventListener('scroll', () => {
    const i = carIndex(car);
    dots.forEach((d, k) => d.classList.toggle('is-on', k === i));
  }, { passive: true });
  // mouse drag to scroll (touch scrolls natively)
  let sx = 0, sl = 0, down = false, moved = false;
  track.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') return; down = true; moved = false; sx = e.clientX; sl = track.scrollLeft; track.setPointerCapture(e.pointerId); });
  track.addEventListener('pointermove', (e) => { if (!down) return; const dx = e.clientX - sx; if (Math.abs(dx) > 4) { moved = true; track.classList.add('is-drag'); } track.scrollLeft = sl - dx; });
  const up = () => { if (!down) return; down = false; track.classList.remove('is-drag'); if (moved) { const i = carIndex(car); const s = track.querySelectorAll<HTMLElement>('.blk-car__slide')[i]; s && track.scrollTo({ left: s.offsetLeft - track.offsetLeft, behavior: 'smooth' }); } };
  track.addEventListener('pointerup', up);
  track.addEventListener('pointercancel', up);
  track.addEventListener('click', (e) => { if (moved) { e.preventDefault(); e.stopPropagation(); } }, true);
  const secs = parseFloat(car.dataset.autoplay || '0');
  if (secs > 0 && !reduce) {
    let hover = false, vis = false;
    car.addEventListener('pointerenter', () => { hover = true; });
    car.addEventListener('pointerleave', () => { hover = false; });
    new IntersectionObserver(([en]) => { vis = en.isIntersecting; }).observe(car);
    setInterval(() => { if (vis && !hover && !document.hidden && !down) carStep(car, 1); }, secs * 1000);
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

/* ---------- lightbox ---------- */
function lightbox(imgs: HTMLImageElement[], start: number) {
  const box = document.createElement('div');
  box.className = 'blk-lightbox';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  const pic = document.createElement('img');
  const count = document.createElement('span');
  count.className = 'lb-count';
  const btn = (cls: string, label: string, path: string) => { const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.setAttribute('aria-label', label); b.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">${path}</svg>`; return b; };
  const close = btn('lb-close', 'Close', '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>');
  const prev = btn('lb-prev', 'Previous', '<path d="m15 18-6-6 6-6"/>');
  const next = btn('lb-next', 'Next', '<path d="m9 18 6-6-6-6"/>');
  let i = start;
  const show = () => { const s = imgs[i]; pic.src = s.currentSrc || s.src; pic.alt = s.alt; count.textContent = `${i + 1} / ${imgs.length}`; };
  const go = (d: number) => { i = (i + d + imgs.length) % imgs.length; show(); };
  box.append(pic, close, count);
  if (imgs.length > 1) box.append(prev, next);
  const done = () => { box.classList.remove('is-open'); window.removeEventListener('keydown', key); setTimeout(() => box.remove(), 250); };
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape') done(); if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); };
  close.onclick = done; prev.onclick = () => go(-1); next.onclick = () => go(1);
  box.addEventListener('click', (e) => { if (e.target === box) done(); });
  window.addEventListener('keydown', key);
  show();
  document.body.append(box);
  requestAnimationFrame(() => box.classList.add('is-open'));
  close.focus();
}

/* ---------- count-up ---------- */
function countUp(el: HTMLElement) {
  const raw = el.dataset.count || el.textContent || '';
  const m = /-?\d[\d,.]*/.exec(raw.replace('−', '-'));
  if (!m || reduce) return;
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

export function initBlocks(root: ParentNode = document) {
  io ??= new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { onView(e.target); io!.unobserve(e.target); } }), { threshold: 0.25 });
  root.querySelectorAll<HTMLElement>('.blk-car').forEach(initCarousel);
  root.querySelectorAll<HTMLElement>('.blk-compare').forEach(initCompare);
  root.querySelectorAll('[data-count], img[data-playback="view"], video[data-playback="view"], .blk:not(.pp-reveal)').forEach((el) => io!.observe(el));
  root.querySelectorAll<HTMLVideoElement>('video[data-speed]').forEach((v) => { v.playbackRate = parseFloat(v.dataset.speed!) || 1; });
  if (delegated) return;
  delegated = true;
  document.addEventListener('click', (e) => {
    const t = e.target as Element;
    const nav = t.closest<HTMLElement>('.blk-car__btn');
    if (nav) { carStep(nav.closest('.blk-car')!, Number(nav.dataset.dir)); return; }
    const dot = t.closest<HTMLElement>('.blk-car__dot');
    if (dot) { const car = dot.closest<HTMLElement>('.blk-car')!; const s = car.querySelectorAll<HTMLElement>('.blk-car__slide')[Number(dot.dataset.go)]; const tr = car.querySelector<HTMLElement>('.blk-car__track')!; s && tr.scrollTo({ left: s.offsetLeft - tr.offsetLeft, behavior: 'smooth' }); return; }
    const vp = t.closest<HTMLElement>('.blk-video__poster');
    if (vp) { const f = document.createElement('iframe'); f.src = vp.dataset.src!; f.allow = 'autoplay; fullscreen; picture-in-picture'; f.allowFullscreen = true; f.title = 'Video'; vp.replaceWith(f); return; }
    const ld = t.closest<HTMLElement>('.blk-embed__load');
    if (ld) { const f = document.createElement('iframe'); f.src = ld.dataset.src!; f.title = 'Embedded content'; if (ld.dataset.fs !== undefined) f.allowFullscreen = true; ld.replaceWith(f); return; }
    const z = t.closest<HTMLImageElement>('img[data-zoom]');
    if (z && !t.closest('.cms-canvas')) {
      const scope = z.closest('.blk') ?? document;
      const imgs = Array.from(scope.querySelectorAll<HTMLImageElement>('img[data-zoom]'));
      e.preventDefault();
      lightbox(imgs, Math.max(0, imgs.indexOf(z)));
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
    document.addEventListener('scroll', () => {
      document.querySelectorAll<HTMLElement>('.blk-image.is-parallax img').forEach((im) => {
        const r = im.parentElement!.getBoundingClientRect();
        const k = (r.top + r.height / 2 - innerHeight / 2) / innerHeight;
        im.style.transform = `translate3d(0, ${(k * -6).toFixed(2)}%, 0)`;
      });
    }, { capture: true, passive: true });
  }
}
