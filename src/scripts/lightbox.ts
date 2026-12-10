/**
 * Focused image viewer, shared by the home mockups carousel and every image on project pages.
 * The picture grows out of the image that was clicked, centred on a darkened, blurred backdrop,
 * then swaps to a higher-resolution file. Arrows / keys / swipes step through the set; the ✕,
 * Esc or a click anywhere off the picture closes it (it shrinks back into its thumbnail when
 * that is still on screen).
 */
export interface LightboxItem {
  /** shown at once (usually what the thumbnail already loaded) */
  src: string;
  /** higher-resolution file, swapped in once it has loaded */
  full?: string;
  alt?: string;
  /** the on-page image this item came from: the open / close animation starts / ends there */
  from?: HTMLElement | null;
}

const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const ICONS = {
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  prev: '<path d="m15 18-6-6 6-6"/>',
  next: '<path d="m9 18 6-6-6-6"/>',
};
let current: { close: () => void } | null = null;

/** the largest file an <img> offers: its biggest srcset candidate, else its src */
export function largestSrc(img: HTMLImageElement): string {
  const set = img.getAttribute('srcset');
  if (set) {
    let best = '', bw = 0;
    for (const part of set.split(',')) {
      const [url, d] = part.trim().split(/\s+/);
      const w = d ? parseFloat(d) * (d.endsWith('x') ? 1000 : 1) : 1;
      if (url && w >= bw) { bw = w; best = url; }
    }
    if (best) return best;
  }
  return img.currentSrc || img.src;
}

export const itemFromImg = (img: HTMLImageElement): LightboxItem => ({
  src: img.currentSrc || img.src,
  full: img.dataset.full || largestSrc(img),
  alt: img.alt,
  from: img,
});

export function openLightbox(items: LightboxItem[], start = 0) {
  if (!items.length) return;
  current?.close();
  const root = document.documentElement;
  const box = document.createElement('div');
  box.className = 'lightbox';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', 'Image viewer');
  const stage = document.createElement('div');
  stage.className = 'lightbox__stage';
  const pic = document.createElement('img');
  pic.className = 'lightbox__img';
  pic.draggable = false;
  stage.append(pic);
  const btn = (cls: string, label: string, path: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `lightbox__btn ${cls}`;
    b.setAttribute('aria-label', label);
    b.innerHTML = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
    return b;
  };
  const closeBtn = btn('lightbox__close', 'Close', ICONS.close);
  const prevBtn = btn('lightbox__prev', 'Previous image', ICONS.prev);
  const nextBtn = btn('lightbox__next', 'Next image', ICONS.next);
  const count = document.createElement('span');
  count.className = 'lightbox__count';
  box.append(stage, closeBtn, count);
  const many = items.length > 1;
  if (many) box.append(prevBtn, nextBtn); else count.hidden = true;

  let i = Math.min(Math.max(start, 0), items.length - 1);
  let token = 0;
  const show = (dir = 0) => {
    const it = items[i];
    const t = ++token;
    count.textContent = `${i + 1} / ${items.length}`;
    pic.alt = it.alt || '';
    pic.src = it.src;
    // swap in the sharper file once it's ready (never block on it)
    if (it.full && it.full !== it.src) {
      const hi = new Image();
      hi.decoding = 'async';
      hi.onload = () => { if (t === token) pic.src = it.full!; };
      hi.src = it.full;
    }
    // warm the neighbours so stepping through feels instant
    for (const k of [i + 1, i - 1]) { const n = items[(k + items.length) % items.length]; if (n?.full) new Image().src = n.full; }
    if (dir && !reduce()) pic.animate([{ opacity: 0, translate: `${dir * 48}px 0`, scale: '0.97' }, { opacity: 1, translate: '0 0', scale: '1' }], { duration: 320, easing: EASE });
  };
  const go = (d: number) => { if (!many) return; i = (i + d + items.length) % items.length; show(d); };

  /** the thumbnail's box relative to where the picture sits, for the grow / shrink */
  const flipFrom = (el?: HTMLElement | null) => {
    if (!el || !el.isConnected) return null;
    const a = el.getBoundingClientRect(), b = pic.getBoundingClientRect();
    if (!a.width || !b.width || a.bottom < 0 || a.top > innerHeight || a.right < 0 || a.left > innerWidth) return null;
    const s = Math.max(a.width / b.width, a.height / b.height);
    return { x: a.left + a.width / 2 - (b.left + b.width / 2), y: a.top + a.height / 2 - (b.top + b.height / 2), s };
  };

  let closing = false;
  const close = () => {
    if (closing) return;
    closing = true;
    current = null;
    window.removeEventListener('keydown', onKey, true);
    box.classList.remove('is-open');
    root.classList.remove('lb-open');
    const f = reduce() ? null : flipFrom(items[i].from);
    const anim = f
      ? pic.animate([{ translate: '0 0', scale: '1', opacity: 1 }, { translate: `${f.x}px ${f.y}px`, scale: String(f.s), opacity: 0.35 }], { duration: 320, easing: EASE, fill: 'forwards' })
      : pic.animate([{ opacity: 1, scale: '1' }, { opacity: 0, scale: '0.96' }], { duration: 220, easing: 'ease-out', fill: 'forwards' });
    anim.onfinish = () => box.remove();
    setTimeout(() => box.remove(), 600);
    (items[i].from as HTMLElement | null)?.focus?.({ preventScroll: true });
  };
  current = { close };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
  };
  closeBtn.addEventListener('click', close);
  prevBtn.addEventListener('click', (e) => { e.stopPropagation(); go(-1); });
  nextBtn.addEventListener('click', (e) => { e.stopPropagation(); go(1); });
  // a click anywhere but the picture (or a button) closes
  box.addEventListener('click', (e) => { if (e.target !== pic && !(e.target as Element).closest('.lightbox__btn')) close(); });
  // swipe on touch screens: sideways steps, a pull down closes
  let sx = 0, sy = 0, touching = false;
  box.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') return; touching = true; sx = e.clientX; sy = e.clientY; });
  box.addEventListener('pointerup', (e) => {
    if (!touching) return;
    touching = false;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
    else if (dy > 90 && dy > Math.abs(dx)) close();
  });
  // the page underneath doesn't scroll / zoom while focused
  box.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
  box.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  window.addEventListener('keydown', onKey, true);

  show();
  document.body.append(box);
  root.classList.add('lb-open');
  // wait for the first picture to have a size, so the grow starts exactly on the thumbnail
  pic.decode().catch(() => {}).then(() => requestAnimationFrame(() => {
    if (closing) return;
    box.classList.add('is-open');
    const f = reduce() ? null : flipFrom(items[i].from);
    if (f) pic.animate([{ translate: `${f.x}px ${f.y}px`, scale: String(f.s), opacity: 0.6 }, { translate: '0 0', scale: '1', opacity: 1 }], { duration: 420, easing: EASE });
    else pic.animate([{ opacity: 0, scale: '0.96' }, { opacity: 1, scale: '1' }], { duration: 280, easing: EASE });
  }));
  // focus the dialog itself (keys work at once) without lighting up the ✕ for mouse users
  box.tabIndex = -1;
  box.focus({ preventScroll: true });
}
