/**
 * Focused media viewer, shared by the home mockups carousel and every image / GIF on project
 * pages. The picture grows out of the one that was clicked, centred on a darkened, blurred
 * backdrop, then swaps to a higher-resolution file. Arrows / keys / swipes step through the
 * set; the ✕, Esc or a click anywhere off the picture closes it (it shrinks back into its
 * thumbnail when that is still on screen), and the page is exactly where it was.
 *
 * Zoom: the wheel or a pinch zooms around the pointer, a double-click (or double-tap) toggles
 * 2.5×, the + / − / fit buttons and the + − 0 keys work too; while zoomed, dragging pans and
 * swipes don't change pictures.
 */
export interface LightboxItem {
  /** shown at once (usually what the thumbnail already loaded) */
  src: string;
  /** higher-resolution file, swapped in once it has loaded */
  full?: string;
  alt?: string;
  /** 'video' for MP4 / WebM GIFs (played muted on a loop) */
  kind?: 'image' | 'video';
  poster?: string;
  /** the on-page element this item came from: the open / close animation starts / ends there */
  from?: HTMLElement | null;
}

const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
const MAX_ZOOM = 5;
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const ICONS = {
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  prev: '<path d="m15 18-6-6 6-6"/>',
  next: '<path d="m9 18 6-6-6-6"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  fit: '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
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
  // GIFs that only play on hover / in view keep the animated file in data-anim
  full: img.dataset.anim || img.dataset.full || largestSrc(img),
  alt: img.alt,
  from: img,
});
export const itemFromVideo = (v: HTMLVideoElement): LightboxItem => ({
  kind: 'video', src: v.currentSrc || v.src, poster: v.poster || undefined, from: v,
});
export const itemFromMedia = (el: HTMLElement): LightboxItem =>
  el instanceof HTMLVideoElement ? itemFromVideo(el) : itemFromImg(el as HTMLImageElement);

export function openLightbox(items: LightboxItem[], start = 0) {
  if (!items.length) return;
  current?.close();
  const root = document.documentElement;
  const box = document.createElement('div');
  box.className = 'lightbox';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', 'Media viewer');
  const stage = document.createElement('div');
  stage.className = 'lightbox__stage';
  // zoom / pan live on this wrapper; the grow / shrink animation runs on the media inside it
  const zoomer = document.createElement('div');
  zoomer.className = 'lightbox__zoom';
  stage.append(zoomer);
  const img = document.createElement('img');
  img.className = 'lightbox__img';
  img.draggable = false;
  const vid = document.createElement('video');
  vid.className = 'lightbox__img lightbox__video';
  vid.muted = true; vid.loop = true; vid.playsInline = true; vid.autoplay = true;
  let pic: HTMLImageElement | HTMLVideoElement = img;
  const btn = (cls: string, label: string, path: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `lightbox__btn ${cls}`;
    b.setAttribute('aria-label', label);
    b.innerHTML = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
    return b;
  };
  const closeBtn = btn('lightbox__close', 'Close', ICONS.close);
  const prevBtn = btn('lightbox__prev', 'Previous', ICONS.prev);
  const nextBtn = btn('lightbox__next', 'Next', ICONS.next);
  const tools = document.createElement('div');
  tools.className = 'lightbox__tools';
  const outBtn = btn('lightbox__tool', 'Zoom out', ICONS.minus);
  const level = document.createElement('span');
  level.className = 'lightbox__level';
  const inBtn = btn('lightbox__tool', 'Zoom in', ICONS.plus);
  const fitBtn = btn('lightbox__tool', 'Fit to screen', ICONS.fit);
  tools.append(outBtn, level, inBtn, fitBtn);
  const count = document.createElement('span');
  count.className = 'lightbox__count';
  box.append(stage, closeBtn, tools, count);
  const many = items.length > 1;
  if (many) box.append(prevBtn, nextBtn); else count.hidden = true;

  /* ---------- zoom & pan ---------- */
  let z = 1, tx = 0, ty = 0;
  const clampPan = () => {
    // never let the picture leave the screen: at most half its overflow on each side
    const w = pic.offsetWidth, h = pic.offsetHeight;
    const mx = Math.max(0, (w * z - innerWidth) / 2 + 40, (w * z - w) / 2);
    const my = Math.max(0, (h * z - innerHeight) / 2 + 40, (h * z - h) / 2);
    tx = Math.max(-mx, Math.min(mx, tx));
    ty = Math.max(-my, Math.min(my, ty));
  };
  const applyZoom = (animate = false) => {
    if (z <= 1.001) { z = 1; tx = 0; ty = 0; } else clampPan();
    zoomer.style.transition = animate && !reduce() ? 'transform 0.32s cubic-bezier(0.2, 0.8, 0.2, 1)' : 'none';
    zoomer.style.transform = `translate(${tx}px, ${ty}px) scale(${z})`;
    box.classList.toggle('is-zoomed', z > 1);
    level.textContent = `${Math.round(z * 100)}%`;
    outBtn.disabled = z <= 1;
    inBtn.disabled = z >= MAX_ZOOM;
  };
  /** zoom to `nz` keeping the screen point (px, py) still */
  const zoomAt = (nz: number, px: number, py: number, animate = false) => {
    nz = Math.max(1, Math.min(MAX_ZOOM, nz));
    const r = stage.getBoundingClientRect();
    const cx = r.left + r.width / 2 + tx, cy = r.top + r.height / 2 + ty; // picture centre now
    const k = nz / z;
    tx += (px - cx) * (1 - k);
    ty += (py - cy) * (1 - k);
    z = nz;
    applyZoom(animate);
  };
  const centre = () => ({ x: innerWidth / 2, y: innerHeight / 2 });
  const resetZoom = (animate = false) => { z = 1; tx = 0; ty = 0; applyZoom(animate); };

  let i = Math.min(Math.max(start, 0), items.length - 1);
  let token = 0;
  const show = (dir = 0) => {
    const it = items[i];
    const t = ++token;
    resetZoom();
    count.textContent = `${i + 1} / ${items.length}`;
    const next = it.kind === 'video' ? vid : img;
    if (next !== pic || !pic.isConnected) { pic.remove(); pic = next; zoomer.append(pic); }
    if (pic === vid) {
      if (it.poster) vid.poster = it.poster; else vid.removeAttribute('poster');
      vid.src = it.src;
      vid.play().catch(() => {});
    } else {
      vid.pause();
      img.alt = it.alt || '';
      img.src = it.src;
      // swap in the sharper file once it's ready (never block on it)
      if (it.full && it.full !== it.src) {
        const hi = new Image();
        hi.decoding = 'async';
        hi.onload = () => { if (t === token) img.src = it.full!; };
        hi.src = it.full;
      }
    }
    // warm the neighbours so stepping through feels instant
    for (const k of [i + 1, i - 1]) { const n = items[(k + items.length) % items.length]; if (n?.full && n.kind !== 'video') new Image().src = n.full; }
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
    resetZoom(); // shrink back from the un-zoomed picture
    const f = reduce() ? null : flipFrom(items[i].from);
    const anim = f
      ? pic.animate([{ translate: '0 0', scale: '1', opacity: 1 }, { translate: `${f.x}px ${f.y}px`, scale: String(f.s), opacity: 0.35 }], { duration: 320, easing: EASE, fill: 'forwards' })
      : pic.animate([{ opacity: 1, scale: '1' }, { opacity: 0, scale: '0.96' }], { duration: 220, easing: 'ease-out', fill: 'forwards' });
    anim.onfinish = () => box.remove();
    setTimeout(() => { vid.pause(); box.remove(); }, 600);
    (items[i].from as HTMLElement | null)?.focus?.({ preventScroll: true });
  };
  current = { close };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowRight' && z === 1) { e.preventDefault(); go(1); }
    else if (e.key === 'ArrowLeft' && z === 1) { e.preventDefault(); go(-1); }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); const c = centre(); zoomAt(z * 1.5, c.x, c.y, true); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); const c = centre(); zoomAt(z / 1.5, c.x, c.y, true); }
    else if (e.key === '0') { e.preventDefault(); resetZoom(true); }
  };
  closeBtn.addEventListener('click', close);
  prevBtn.addEventListener('click', (e) => { e.stopPropagation(); go(-1); });
  nextBtn.addEventListener('click', (e) => { e.stopPropagation(); go(1); });
  inBtn.addEventListener('click', (e) => { e.stopPropagation(); const c = centre(); zoomAt(z * 1.5, c.x, c.y, true); });
  outBtn.addEventListener('click', (e) => { e.stopPropagation(); const c = centre(); zoomAt(z / 1.5, c.x, c.y, true); });
  fitBtn.addEventListener('click', (e) => { e.stopPropagation(); resetZoom(true); });
  tools.addEventListener('click', (e) => e.stopPropagation());

  // a click anywhere but the picture (or a control) closes; a drag that started on it doesn't
  // (pointer capture while panning retargets click events to the box, so remember where the
  // press actually started)
  let dragged = false, downOnPic = false;
  box.addEventListener('click', (e) => {
    if (dragged) { dragged = false; return; }
    if (!downOnPic && e.target !== pic && !(e.target as Element).closest('.lightbox__btn, .lightbox__tools')) close();
  });
  box.addEventListener('dblclick', (e) => {
    if (!downOnPic && e.target !== pic) return;
    e.preventDefault();
    if (z > 1) resetZoom(true); else zoomAt(2.5, e.clientX, e.clientY, true);
  });
  // wheel / trackpad pinch (ctrl+wheel) zoom round the pointer; the page underneath never scrolls
  box.addEventListener('wheel', (e) => {
    e.preventDefault();
    const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018));
    zoomAt(z * k, e.clientX, e.clientY);
  }, { passive: false });
  box.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

  // pointers: drag pans while zoomed; two fingers pinch; on touch a swipe steps / pulls down closes
  const pts = new Map<number, { x: number; y: number }>();
  let sx = 0, sy = 0, panX = 0, panY = 0, pinch0 = 0, pinchZ = 1, lastTap = 0, moved = 0;
  box.addEventListener('pointerdown', (e) => {
    downOnPic = e.target === pic;
    if ((e.target as Element).closest('.lightbox__btn, .lightbox__tools')) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    sx = e.clientX; sy = e.clientY; panX = tx; panY = ty; moved = 0;
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      pinch0 = Math.hypot(a.x - b.x, a.y - b.y) || 1; pinchZ = z;
    }
    if (z > 1 && e.target === pic) { try { box.setPointerCapture(e.pointerId); } catch { /* ignore */ } box.classList.add('is-panning'); }
  });
  box.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX; p.y = e.clientY;
    moved = Math.max(moved, Math.hypot(e.clientX - sx, e.clientY - sy));
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      zoomAt(pinchZ * (d / pinch0), (a.x + b.x) / 2, (a.y + b.y) / 2);
      return;
    }
    if (z > 1 && box.classList.contains('is-panning')) {
      tx = panX + (e.clientX - sx); ty = panY + (e.clientY - sy);
      applyZoom();
    }
  });
  const end = (e: PointerEvent) => {
    if (!pts.has(e.pointerId)) return;
    const wasPinch = pts.size > 1;
    pts.delete(e.pointerId);
    box.classList.remove('is-panning');
    if (moved > 6) dragged = true; // the click that follows a drag must not close
    if (wasPinch || e.type === 'pointercancel') return;
    if (e.pointerType !== 'mouse') {
      const dx = e.clientX - sx, dy = e.clientY - sy;
      // double-tap toggles zoom
      if (moved < 10 && e.target === pic) {
        const now = performance.now();
        if (now - lastTap < 300) { lastTap = 0; if (z > 1) resetZoom(true); else zoomAt(2.5, e.clientX, e.clientY, true); dragged = true; return; }
        lastTap = now;
      }
      if (z > 1) return; // zoomed: that was a pan
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) { go(dx < 0 ? 1 : -1); dragged = true; }
      else if (dy > 90 && dy > Math.abs(dx)) close();
    }
  };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
  window.addEventListener('keydown', onKey, true);

  show();
  applyZoom();
  document.body.append(box);
  root.classList.add('lb-open');
  // wait for the first picture to have a size, so the grow starts exactly on the thumbnail
  const ready = pic === img ? img.decode().catch(() => {}) : new Promise<void>((res) => {
    if (vid.readyState >= 1) res(); else { vid.addEventListener('loadedmetadata', () => res(), { once: true }); setTimeout(res, 600); }
  });
  ready.then(() => requestAnimationFrame(() => {
    if (closing) return;
    box.classList.add('is-open');
    const f = reduce() ? null : flipFrom(items[i].from);
    if (f) pic.animate([{ translate: `${f.x}px ${f.y}px`, scale: String(f.s), opacity: 0.6 }, { translate: '0 0', scale: '1', opacity: 1 }], { duration: 420, easing: EASE });
    else pic.animate([{ opacity: 0, scale: '0.96' }, { opacity: 1, scale: '1' }], { duration: 280, easing: EASE });
  }));
  addEventListener('resize', () => { if (!closing) applyZoom(); });
  // focus the dialog itself (keys work at once) without lighting up the ✕ for mouse users
  box.tabIndex = -1;
  box.focus({ preventScroll: true });
}
