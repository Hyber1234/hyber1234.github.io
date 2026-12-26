/**
 * HTML renderer for project pages, shared by the static build (Shell.astro), the CMS
 * page builder canvas and the draft preview (?preview). One source of truth means what you
 * see in the builder is exactly what ships.
 */
import type { Block, Project, BlockCommon, MediaRef, Site } from './types';
import { quoteStyles } from './quote';
import { hasPhone, onPhone } from './phone';

export const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Allow only simple inline formatting in rich text (b, strong, i, em, a, br, p, ul, ol, li, mark). */
export function sanitize(html: string): string {
  const allowed = new Set(['b', 'strong', 'i', 'em', 'a', 'br', 'p', 'ul', 'ol', 'li', 'mark']);
  return String(html ?? '')
    .replace(/<(script|style|iframe|object)[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/?([a-z0-9]+)([^>]*)>/gi, (m, tag: string, attrs: string) => {
      const t = tag.toLowerCase();
      if (!allowed.has(t)) return '';
      if (m.startsWith('</')) return `</${t}>`;
      if (t === 'a') {
        const href = /href\s*=\s*"([^"]*)"/i.exec(attrs)?.[1] ?? /href\s*=\s*'([^']*)'/i.exec(attrs)?.[1] ?? '';
        const safe = /^(https?:|mailto:|#|\/)/i.test(href.trim()) ? href.trim() : '#';
        const ext = /^https?:/i.test(safe);
        return `<a href="${esc(safe)}"${ext ? ' target="_blank" rel="noopener"' : ''}>`;
      }
      return `<${t}>`;
    });
}
/** plain text with paragraphs/line breaks → html */
export const paras = (s: string) => esc(s).replace(/\n{2,}/g, '</p><p>').replace(/\n/g, '<br>');
export const isRich = (s: string) => /<\/?(p|b|strong|i|em|a|br|ul|ol|li|mark)\b/i.test(s ?? '');
export const rich = (s: string) => (isRich(s) ? sanitize(s) : `<p>${paras(s)}</p>`);

/* ---------- images ---------- */
const isUnsplash = (u: string) => /images\.unsplash\.com/.test(u);
/* uploaded images have smaller WebP copies made at build time (scripts/variants.mjs); new uploads
   not built yet simply use the original */
const VARIANTS: Record<string, { w: number; ws: number[] }> = (Object.values(import.meta.glob('./variants.json', { eager: true, import: 'default' }))[0] as Record<string, { w: number; ws: number[] }> | undefined) ?? {};
/** the build made smaller copies of this image, so it's certainly on the live site */
export const hasVariants = (url: string) => !!VARIANTS[url];
const variant = (url: string, w: number) => url.replace(/^\/media\/(.+)\.[^.]+$/, `/media/_w/$1-${w}.webp`);
export const sized = (url: string, w: number) => {
  if (isUnsplash(url)) return url.replace(/([?&])w=\d+/, `$1w=${w}`);
  const v = VARIANTS[url];
  if (!v) return url;
  const pick = v.ws.find((x) => x >= w);
  return pick ? variant(url, pick) : url;
};
export const srcset = (url: string, ws = [480, 800, 1200, 1800]) => {
  if (isUnsplash(url)) return ws.map((w) => `${sized(url, w)} ${w}w`).join(', ');
  const v = VARIANTS[url];
  return v ? [...v.ws.map((w) => `${variant(url, w)} ${w}w`), `${url} ${v.w}w`].join(', ') : '';
};
/** media resolver: the CMS swaps not-yet-published uploads for local blob URLs */
let resolve: (u: string) => string = (u) => u;
export const setMediaResolver = (fn: (u: string) => string) => { resolve = fn; };
export const R = (u: string) => resolve(u || '');
let altOf: (u: string) => string = () => '';
/** default alt text from the media library (used when a block has none) */
export const setAltResolver = (fn: (u: string) => string) => { altOf = fn; };
let ratioOf: (u: string) => number = () => 0;
/** image width/height when known ahead (the build reads local files); 0 = measured in the browser */
export const setRatioResolver = (fn: (u: string) => number) => { ratioOf = fn; };
export function img(src: string, o: { sizes?: string; cls?: string; alt?: string; pos?: string; lazy?: boolean; attrs?: string; ws?: number[]; natural?: boolean } = {}) {
  if (!src) return '';
  const r = R(src);
  if (o.natural) return `<img${o.cls ? ` class="${o.cls}"` : ''} src="${esc(r)}" alt="${esc(o.alt || altOf(src))}"${o.lazy === false ? '' : ' loading="lazy"'} decoding="async"${o.attrs ? ' ' + o.attrs : ''}>`;
  const ss = r === src ? srcset(src, o.ws) : '';
  return `<img${o.cls ? ` class="${o.cls}"` : ''} src="${esc(r === src ? sized(src, 1200) : r)}"${ss ? ` srcset="${ss}" sizes="${esc(o.sizes ?? '100vw')}"` : ''} alt="${esc(o.alt || altOf(src))}"${o.pos ? ` style="object-position:${esc(o.pos)}"` : ''}${o.lazy === false ? '' : ' loading="lazy"'} decoding="async"${o.attrs ? ' ' + o.attrs : ''}>`;
}
export const isVideoFile = (u: string) => /\.(mp4|webm|mov)(\?|$)/i.test(u);

/* ---------- icons (lucide paths, inline so the renderer needs no build step) ---------- */
const svg = (d: string, s = 18) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICON: Record<string, string> = {
  arrowLeft: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  arrowRight: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  move: '<path d="m18 8 4 4-4 4"/><path d="m6 8-4 4 4 4"/><path d="M2 12h20"/>',
  pointer: '<path d="M14 4.1 12 6"/><path d="m5.1 8-2.9-.8"/><path d="m6 12-1.9 2"/><path d="M7.2 2.2 8 5.1"/><path d="M9.04 11.85a.5.5 0 0 1 .63-.65l11.4 4.13a.5.5 0 0 1-.02.95l-4.4 1.32a1 1 0 0 0-.67.67l-1.32 4.4a.5.5 0 0 1-.95.02z"/>',
  star: '<path d="M11.5 2.3a.5.5 0 0 1 1 0l2.3 4.7a2 2 0 0 0 1.5 1.1l5.2.8a.5.5 0 0 1 .3.9l-3.8 3.7a2 2 0 0 0-.6 1.8l.9 5.2a.5.5 0 0 1-.7.5l-4.7-2.4a2 2 0 0 0-1.9 0l-4.6 2.4a.5.5 0 0 1-.8-.5l.9-5.2a2 2 0 0 0-.6-1.8L1.7 9.8a.5.5 0 0 1 .3-.9l5.2-.8a2 2 0 0 0 1.5-1.1z"/>',
  zap: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
  target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
  layers: '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"/><path d="m22 12.5-8.58 3.91a2 2 0 0 1-1.66 0L2 12.5"/><path d="m22 17.5-8.58 3.91a2 2 0 0 1-1.66 0L2 17.5"/>',
  pen: '<path d="M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/>',
  code: '<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  sparkles: '<path d="M9.94 15.5A2 2 0 0 0 8.5 14.06l-6.13-1.58a.5.5 0 0 1 0-.96L8.5 9.94A2 2 0 0 0 9.94 8.5l1.58-6.13a.5.5 0 0 1 .96 0L14.06 8.5A2 2 0 0 0 15.5 9.94l6.13 1.58a.5.5 0 0 1 0 .96L15.5 14.06a2 2 0 0 0-1.44 1.44l-1.58 6.13a.5.5 0 0 1-.96 0z"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  maximize: '<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/>',
};
export const LIST_ICONS = ['star', 'zap', 'target', 'layers', 'pen', 'code', 'users', 'heart', 'sparkles', 'check'];
export const icon = (name: string, s = 18) => svg(ICON[name] ?? ICON.star, s);

/* ---------- video / embed urls ---------- */
export function youtubeId(u: string) {
  const m = /(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([\w-]{6,})/.exec(u);
  return m?.[1] ?? '';
}
export function vimeoId(u: string) { return /vimeo\.com\/(?:video\/)?(\d+)/.exec(u)?.[1] ?? ''; }
export function embedUrl(u: string) {
  const url = (u || '').trim();
  if (!/^https:\/\//i.test(url)) return '';
  if (/figma\.com\/(proto|file|design|board)/.test(url)) return `https://www.figma.com/embed?embed_host=share&url=${encodeURIComponent(url)}`;
  const yt = youtubeId(url); if (yt) return `https://www.youtube-nocookie.com/embed/${yt}`;
  const vm = vimeoId(url); if (vm) return `https://player.vimeo.com/video/${vm}`;
  if (/codepen\.io\/[^/]+\/pen\//.test(url)) return url.replace('/pen/', '/embed/') + (url.includes('?') ? '&' : '?') + 'default-tab=result';
  if (/loom\.com\/share\//.test(url)) return url.replace('/share/', '/embed/');
  return url;
}
export function embedKind(u: string) {
  if (/figma\.com/.test(u)) return 'Figma';
  if (youtubeId(u)) return 'YouTube';
  if (vimeoId(u)) return 'Vimeo';
  if (/codepen\.io/.test(u)) return 'CodePen';
  if (/spline\.design/.test(u)) return 'Spline';
  if (/framer\.(app|website|com)/.test(u)) return 'Framer';
  if (/loom\.com/.test(u)) return 'Loom';
  return 'Web page';
}

/* ---------- html embed ---------- */
/** the page size an HTML embed lays out at (clamped to something sane) */
export const htmlSize = (b: { width: number; height: number }) => ({
  w: Math.round(Math.min(3840, Math.max(320, Number(b.width) || 1440))),
  h: Math.round(Math.min(4320, Math.max(240, Number(b.height) || 900))),
});
/** the page size on each device: desktop, tablet (falls back to desktop), phone (falls back to 390 × 844) */
export const htmlSizes = (b: { width: number; height: number; tablet?: { w: number; h: number } | null; phone?: { w: number; h: number } | null }) => {
  const d = htmlSize(b);
  const t = b.tablet ? htmlSize({ width: b.tablet.w, height: b.tablet.h }) : d;
  const p = b.phone ? htmlSize({ width: b.phone.w, height: b.phone.h }) : { w: 390, h: 844 };
  return { d, t, p };
};
/* what an embed shows until it's used: a picture of its page at each device's size, made at build
   time (scripts/posters.mjs). None yet (a new upload in the CMS): a plain dark window. */
const POSTERS: Record<string, { base: string; ws: number[] }> = (Object.values(import.meta.glob('./posters.json', { eager: true, import: 'default' }))[0] as Record<string, { base: string; ws: number[] }> | undefined) ?? {};
/** a build-time picture exists for this file at this page size */
export const hasPoster = (src: string, w: number, h: number) => !!POSTERS[`${src}|${w}x${h}`];
function hxPoster(src: string, s: ReturnType<typeof htmlSizes>, phone: boolean) {
  const at = (z: { w: number; h: number }) => {
    const p = POSTERS[`${src}|${z.w}x${z.h}`];
    return p && { set: p.ws.map((w) => `/media/_p/${esc(p.base)}-${w}.webp ${w}w`).join(', '), one: `/media/_p/${esc(p.base)}-${p.ws[Math.min(2, p.ws.length - 1)]}.webp` };
  };
  const d = at(s.d), t = at(s.t), p = phone ? at(s.p) : undefined;
  if (!d) return '';
  const sizes = '(min-width: 1520px) 1440px, 95vw';
  return `<picture>${p ? `<source media="(max-width: 639px)" srcset="${p.set}" sizes="95vw">` : ''}${t && t.one !== d.one ? `<source media="(max-width: 1099px)" srcset="${t.set}" sizes="95vw">` : ''}<img class="hx__poster" src="${d.one}" srcset="${d.set}" sizes="${sizes}" alt="" loading="lazy" decoding="async" draggable="false"></picture>`;
}
const HX_PATHS: Record<string, string> = {
  back: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  fwd: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  reload: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  hand: '<path d="M14 4.1 12 6"/><path d="m5.1 8-2.9-.8"/><path d="m6 12-1.9 2"/><path d="M7.2 2.2 8 5.1"/><path d="M9.037 9.69a.498.498 0 0 1 .653-.653l11 4.5a.5.5 0 0 1-.074.949l-4.349 1.041a1 1 0 0 0-.74.739l-1.04 4.35a.5.5 0 0 1-.95.074z"/>',
  focus: '<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/>',
};
const HX_ICON = (n: string) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${HX_PATHS[n]}</svg>`;

/* ---------- blocks ---------- */
/** settings picked for phones get a class (ph-columns …): blocks.css then lets them win over what a
 *  phone would do by itself, like stacking columns */
const phoneCls = (b: { phoneLook?: Record<string, unknown> }) => Object.keys(b.phoneLook ?? {}).map((k) => `ph-${k.replace('.', '-')}`);
const wrapCls = (b: { common: BlockCommon; type: string; phoneLook?: Record<string, unknown> }, phone = false) => {
  const c = b.common;
  return [
    'blk', `blk--${b.type}`, `blk-bg-${c.bg}`, `blk-above-${c.above}`, `blk-below-${c.below}`,
    b.type === 'html' ? ((b as { phoneOn?: boolean }).phoneOn ? '' : 'blk-only-desktop') : c.show !== 'all' ? `blk-only-${c.show}` : '',
    c.width && c.width !== 'auto' && b.type !== 'text' ? `bw-${c.width}` : '',
    c.place && c.place !== 'center' && b.type !== 'text' ? `bp-${c.place}` : '',
    c.entrance !== 'none' ? 'pp-reveal' : '',
    c.entrance === 'wave' ? 'blk--wave' : '',
    ...(phone ? phoneCls(b) : []),
  ].filter(Boolean).join(' ');
};
const eyebrow = (t: string) => (t ? `<p class="blk-eyebrow">${esc(t)}</p>` : '');

function media(kind: string, src: string, poster: string, sizes: string) {
  if (!src) return '<div class="blk-empty">No media yet</div>';
  if (kind === 'embed') {
    const e = embedUrl(src);
    return e ? `<iframe class="blk-embed__frame" src="${esc(e)}" loading="lazy" allowfullscreen title="Embedded content"></iframe>` : '<div class="blk-empty">Invalid embed link</div>';
  }
  if (kind === 'video' || isVideoFile(src)) {
    const yt = youtubeId(src), vm = vimeoId(src);
    if (yt || vm) return `<iframe class="blk-embed__frame" src="${esc(embedUrl(src))}" loading="lazy" allowfullscreen title="Video"></iframe>`;
    return `<video src="${esc(R(src))}"${poster ? ` poster="${esc(R(poster))}"` : ''} muted loop playsinline autoplay></video>`;
  }
  return img(src, { sizes });
}

/** phone = `b` holds the phone settings (onPhone) and is only for phones */
export function renderBlock(b: Block, phone = false): string {
  if (b.common.hidden) return '';
  const id = b.common.anchor ? ` id="${esc(b.common.anchor.replace(/^#/, ''))}"` : '';
  const open = (extra = '') => `<section class="${wrapCls(b, phone)}${extra ? ' ' + extra : ''}"${id} data-block="${esc(b.id)}">`;
  switch (b.type) {
    case 'text': {
      const h = b.level === 'none' || !b.heading ? '' : `<${b.level} class="blk-heading">${esc(b.heading)}</${b.level}>`;
      return `${open()}<div class="blk-text w-${b.width} a-${b.align} c-${b.columns} s-${b.size}">${b.showEyebrow ? eyebrow(b.eyebrow) : ''}${h}<div class="blk-rich">${rich(b.body)}</div></div></section>`;
    }
    case 'quote': {
      const q = quoteStyles(b, phone && b.phoneLook?.['look.size'] !== undefined);
      const st = (v: string) => (v ? ` style="${esc(v)}"` : '');
      const av = b.showAvatar && b.avatar ? img(b.avatar, { cls: 'blk-quote__avatar', sizes: `${q.avatarPx}px`, ws: [96, 160, 320], attrs: st(q.avatar).trim() }) : '';
      return `${open()}<figure class="blk-quote q-${b.style}${b.marks ? ' q-marks' : ''}"${q.family ? ` data-font="${esc(q.family)}"` : ''}${st(q.figure)}><blockquote${st(q.text)}>${esc(b.text)}</blockquote>${b.name || b.role || av ? `<figcaption${st(q.foot)}>${av}<span${st(q.who)}><strong${st(q.name)}>${esc(b.name)}</strong>${b.role ? `<span${st(q.role)}>${esc(b.role)}</span>` : ''}</span></figcaption>` : ''}</figure></section>`;
    }
    case 'list': {
      const tag = b.style === 'numbers' ? 'ol' : 'ul';
      const items = b.items.map((it, i) => {
        const mk = b.style === 'numbers' ? `<span class="blk-list__mk">${i + 1}</span>` : b.style === 'checks' ? `<span class="blk-list__mk">${icon('check', 14)}</span>` : b.style === 'icons' ? `<span class="blk-list__mk">${icon(it.icon || 'star', 16)}</span>` : '<span class="blk-list__mk blk-list__dot"></span>';
        return `<li style="--i:${i}">${mk}<span class="blk-list__txt"><strong>${esc(it.title)}</strong>${b.showDesc && it.desc ? `<span>${esc(it.desc)}</span>` : ''}</span></li>`;
      }).join('');
      return `${open()}<${tag} class="blk-list l-${b.style} c-${b.columns} m-${b.marker}${b.stagger ? ' l-stagger' : ''}">${items}</${tag}></section>`;
    }
    case 'image': {
      const tru = b.aspect === 'true';
      const ar = b.aspect === 'original' || tru ? '' : ` style="aspect-ratio:${b.aspect.replace(':', '/')}"`;
      return `${open()}<figure class="blk-image w-${b.width}${b.parallax && !tru ? ' is-parallax' : ''}${tru ? ' is-true' : ''}"><div class="blk-image__frame${b.zoom ? ' is-zoom' : ''}"${ar}>${img(b.src, { alt: b.alt, pos: tru ? undefined : b.focus, natural: tru, sizes: b.width === 'inset' ? 'min(100vw, 960px)' : 'min(100vw, 1440px)', attrs: b.zoom ? 'data-zoom' : '' })}</div>${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ''}</figure></section>`;
    }
    case 'imageText': {
      const m = media(b.media.kind, b.media.src, b.media.poster, '(max-width: 639px) 100vw, 50vw');
      return `${open()}<div class="blk-split p-${b.position} r-${b.ratio.replace('/', '-')} v-${b.valign}${b.stack ? ' is-stack' : ''}"><div class="blk-split__media">${m}</div><div class="blk-split__text">${eyebrow(b.eyebrow)}${b.heading ? `<h2 class="blk-heading">${esc(b.heading)}</h2>` : ''}<div class="blk-rich">${rich(b.body)}</div></div></div></section>`;
    }
    case 'carousel': {
      const slides = b.slides.map((s, i) => `<figure class="blk-car__slide" data-i="${i}">${img(s.src, { alt: s.alt, sizes: '(max-width: 639px) 85vw, 40vw', ws: [480, 800, 1200], natural: b.shape === 'true' })}${s.caption ? `<figcaption>${esc(s.caption)}</figcaption>` : ''}</figure>`).join('');
      const nav = b.arrows ? `<span class="blk-car__nav"><button type="button" class="blk-car__btn" data-dir="-1" aria-label="Previous">${icon('chevronLeft', 16)}</button><button type="button" class="blk-car__btn" data-dir="1" aria-label="Next">${icon('chevronRight', 16)}</button></span>` : '';
      const dots = b.dots && b.slides.length > 1 ? `<div class="blk-car__dots">${b.slides.map((_, i) => `<button type="button" class="blk-car__dot${i ? '' : ' is-on'}" data-go="${i}" aria-label="Slide ${i + 1}"></button>`).join('')}</div>` : '';
      return `${open()}<div class="blk-car z-${b.size} sh-${b.shape}" data-autoplay="${b.autoplay ? b.speed : 0}" data-loop="${b.loop ? 1 : 0}">${b.eyebrow || nav ? `<div class="blk-car__head">${eyebrow(b.eyebrow)}${nav}</div>` : ''}<div class="blk-car__track">${slides || '<div class="blk-empty">Add slides</div>'}</div>${dots}</div></section>`;
    }
    case 'gallery': {
      const lb = b.lightbox ? ' data-zoom' : '';
      if (b.layout === 'mosaic') {
        const [m, d1, d2, w, ...rest] = b.images;
        const shot = (s: MediaRef | undefined, cls: string, sizes: string, ws?: number[]) => (s ? `<div class="pp-shot${cls}" data-glow data-tilt>${img(s.src, { alt: s.alt, sizes, ws, attrs: `data-tilt-img${lb}` })}</div>` : '');
        const extra = rest.length ? `<div class="blk-gallery g-grid" style="--cols:3;--pcols:${b.phoneColumns}">${rest.map((s) => shot(s, '', '33vw', [400, 600, 900])).join('')}</div>` : '';
        return `${open('pp-gallery')}${m || d1 || d2 ? `<div class="pp-gallery__row${d1 || d2 ? '' : ' is-single'}">${shot(m, ' pp-shot--main', '(max-width: 639px) 100vw, min(66vw, 960px)')}${d1 || d2 ? `<div class="pp-gallery__stack">${shot(d1, '', '(max-width: 639px) 50vw, min(33vw, 480px)', [400, 600, 900])}${shot(d2, '', '(max-width: 639px) 50vw, min(33vw, 480px)', [400, 600, 900])}</div>` : ''}</div>` : '<div class="blk-empty">Add images</div>'}${shot(w, ' pp-shot--wide', 'min(100vw, 1440px)')}${extra}</section>`;
      }
      if (b.layout === 'justified') {
        // rows of equal height that fill the width (each tile flexes by its image's proportions);
        // proportions unknown ahead are measured as the image loads
        const jt = b.images.map((s) => {
          const r = ratioOf(s.src) || 1.5;
          return `<figure class="blk-gallery__tile" style="--r:${r.toFixed(4)}">${img(s.src, { alt: s.alt, sizes: '(max-width: 639px) 100vw, 50vw', ws: [400, 600, 900, 1200], attrs: `${lb} onload="this.parentNode.style.setProperty('--r',(this.naturalWidth/this.naturalHeight)||1.5)"` })}${s.caption ? `<figcaption>${esc(s.caption)}</figcaption>` : ''}</figure>`;
        }).join('');
        return `${open()}<div class="blk-gallery g-justified gap-${b.gap} rh-${b.rowHeight ?? 'm'}">${jt || '<div class="blk-empty">Add images</div>'}</div></section>`;
      }
      const tiles = b.images.map((s) => `<figure class="blk-gallery__tile">${img(s.src, { alt: s.alt, sizes: `${Math.round(100 / b.columns)}vw`, ws: [400, 600, 900, 1200], attrs: lb })}${s.caption ? `<figcaption>${esc(s.caption)}</figcaption>` : ''}</figure>`).join('');
      return `${open()}<div class="blk-gallery g-${b.layout} gap-${b.gap}" style="--cols:${b.columns};--pcols:${b.phoneColumns}">${tiles || '<div class="blk-empty">Add images</div>'}</div></section>`;
    }
    case 'gif': {
      const vid = isVideoFile(b.src);
      const inner = !b.src ? '<div class="blk-empty">Add a GIF, WebP or MP4</div>'
        : vid ? `<video src="${esc(R(b.src))}"${b.poster ? ` poster="${esc(R(b.poster))}"` : ''} muted loop playsinline preload="metadata" data-playback="${b.playback}" data-speed="${b.speed}"${b.playback === 'always' ? ' autoplay' : ''}></video>`
        : b.playback === 'always' ? img(b.src)
        : `<img src="${esc(R(b.poster || b.src))}" data-anim="${esc(R(b.src))}" data-playback="${b.playback}" alt="" loading="lazy" decoding="async">`;
      const asp = b.aspect ?? 'fit';
      const gar = asp === 'fit' || asp === 'true' ? '' : ` style="aspect-ratio:${asp.replace(':', '/')}"`;
      return `${open()}<figure class="blk-gif f-${b.frame}${asp === 'true' ? ' is-true' : asp !== 'fit' ? ' is-ratio' : ''}${b.full ? ' is-full' : ''}"><div class="blk-gif__frame"${gar}>${inner}</div>${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ''}</figure></section>`;
    }
    case 'video': {
      const tru = b.aspect === 'true' && b.source === 'upload';
      const full = b.full ? ' is-full' : '';
      const ar = tru ? `class="blk-video is-true${full}"` : `class="blk-video${full}${b.aspect === '16:9' || b.aspect === 'true' || b.aspect === '4:3' ? ' is-landscape' : ''}" style="aspect-ratio:${(b.aspect === 'true' ? '16:9' : b.aspect).replace(':', '/')};--ar:${(() => { const [w, h] = (b.aspect === 'true' ? '16:9' : b.aspect).split(':').map(Number); return (w / h).toFixed(4); })()}"`;
      let inner = '<div class="blk-empty">Add a video</div>';
      if (b.source === 'upload' && b.url) inner = `<video src="${esc(R(b.url))}"${b.poster ? ` poster="${esc(R(b.poster))}"` : ''}${b.controls ? ' controls' : ''}${b.loop ? ' loop' : ''}${b.autoplay ? ' autoplay muted' : ''} playsinline preload="metadata"></video>`;
      else if (b.url) {
        const base = embedUrl(b.url);
        if (base) {
          const q = new URLSearchParams();
          if (b.autoplay) { q.set('autoplay', '1'); q.set('mute', '1'); q.set('muted', '1'); }
          if (b.loop) q.set('loop', '1');
          if (!b.controls) q.set('controls', '0');
          const yt = youtubeId(b.url);
          if (b.loop && yt) q.set('playlist', yt);
          const src = `${base}?${q}`;
          const poster = b.poster ? R(b.poster) : yt ? `https://i.ytimg.com/vi/${yt}/hqdefault.jpg` : '';
          inner = b.autoplay ? `<iframe src="${esc(src)}" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen title="Video"></iframe>`
            : `<button type="button" class="blk-video__poster" data-src="${esc(src + (src.includes('autoplay=1') ? '' : (q.toString() ? '&' : '') + 'autoplay=1'))}" aria-label="Play video">${poster ? `<img src="${esc(poster)}" alt="" loading="lazy">` : ''}<span class="blk-video__play">${icon('play', 22)}</span></button>`;
        } else inner = '<div class="blk-empty">Invalid video link</div>';
      }
      return `${open()}<div ${ar}>${inner}</div></section>`;
    }
    case 'compare': {
      return `${open()}<div class="blk-compare d-${b.direction}${b.hint ? ' has-hint' : ''}" style="--pos:${b.start}%">${img(b.after, { cls: 'blk-compare__after' })}<div class="blk-compare__before">${img(b.before)}</div><span class="blk-compare__line"></span><span class="blk-compare__handle" role="slider" tabindex="0" aria-label="Compare" aria-valuenow="${b.start}" aria-valuemin="0" aria-valuemax="100">${icon('move', 16)}</span>${b.beforeLabel ? `<span class="blk-compare__label is-a">${esc(b.beforeLabel)}</span>` : ''}${b.afterLabel ? `<span class="blk-compare__label is-b">${esc(b.afterLabel)}</span>` : ''}</div></section>`;
    }
    case 'timeline': {
      const steps = b.steps.map((s, i) => {
        const mk = b.markers === 'numbers' ? `<span class="blk-tl__mk">${i + 1}</span>` : b.markers === 'icons' ? `<span class="blk-tl__mk">${icon(LIST_ICONS[i % LIST_ICONS.length], 12)}</span>` : '<span class="blk-tl__mk"></span>';
        return `<li class="blk-tl__step${i <= b.highlight ? ' is-done' : ''}" style="--i:${i}">${mk}<span class="blk-tl__when">${esc(s.label)}</span><strong>${esc(s.title)}</strong>${s.text ? `<span class="blk-tl__text">${esc(s.text)}</span>` : ''}${b.stepImages && s.image ? img(s.image, { cls: 'blk-tl__img', sizes: '25vw', ws: [400, 800] }) : ''}</li>`;
      }).join('');
      return `${open()}<div class="blk-tl ${phone && b.direction === 'horizontal' && b.phoneLook?.direction ? 't-swipe' : `t-${b.direction}`} mk-${b.markers}${b.drawLine ? ' is-draw' : ''}${b.steps.length > 4 ? ' is-many' : ''}" style="--n:${b.steps.length}">${eyebrow(b.eyebrow)}<ol class="blk-tl__steps">${steps}</ol></div></section>`;
    }
    case 'stats': {
      const items = b.items.map((it) => `<div class="blk-stat"><span class="blk-stat__v"${b.countUp ? ` data-count="${esc(it.value)}"` : ''}>${esc(it.value)}</span><span class="blk-stat__l">${esc(it.label)}</span></div>`).join('');
      return `${open()}<div class="blk-stats-wrap">${eyebrow(b.eyebrow)}<div class="blk-stats st-${b.style} col-${b.color}" style="--cols:${b.columns}">${items}</div></div></section>`;
    }
    case 'embed': {
      const e = embedUrl(b.url);
      const inner = !e ? '<div class="blk-empty">Paste a https:// link to embed</div>'
        : b.lazy ? `<button type="button" class="blk-embed__load" data-src="${esc(e)}"${b.fullscreen ? ' data-fs' : ''}>${b.poster ? `<img src="${esc(R(b.poster))}" alt="" loading="lazy">` : ''}<span class="blk-embed__cta">${icon('pointer', 15)} Load interactive ${esc(embedKind(b.url).toLowerCase())}</span></button>`
        : `<iframe src="${esc(e)}" loading="lazy"${b.fullscreen ? ' allowfullscreen' : ''} title="Embedded content"></iframe>`;
      return `${open()}<div class="blk-embed" style="height:${Math.max(200, Math.min(1200, b.height || 560))}px">${inner}</div></section>`;
    }
    case 'html': {
      const { d, t, p } = htmlSizes(b);
      const rs = !!b.responsive;
      const btn = (act: string, label: string, ic: string) => `<button type="button" class="hx__btn" data-act="${act}" title="${label}" aria-label="${label}">${HX_ICON(ic)}</button>`;
      const stage = b.src ? `<div class="hx__stage" data-src="${esc(R(b.src))}">${hxPoster(b.src, { d, t, p }, !!b.phoneOn)}<button type="button" class="hx__cover" aria-label="Interact with the embedded page"><span class="hx__cta">${HX_ICON('hand')}<span class="hx__cta-t">Click to interact</span></span></button></div>` : '<div class="hx__stage"><span class="hx__msg">Upload an HTML file</span></div>';
      const grips = rs ? `<span class="hx__grip hx__grip--l" data-side="-1" title="Drag to resize · double-click to reset"><i></i></span><span class="hx__grip hx__grip--r" data-side="1" title="Drag to resize · double-click to reset"><i></i></span><span class="hx__tip" aria-live="polite"><span class="hx__tip-t">Try scaling it down to see the responsiveness</span></span>` : '';
      return `${open()}<div class="hx${rs ? ' hx--rs' : ''}" data-w="${d.w}" data-h="${d.h}" data-tw="${t.w}" data-th="${t.h}" data-pw="${p.w}" data-ph="${p.h}"${rs ? ' data-rs' : ''} style="--hw:${d.w};--hh:${d.h};--tw:${t.w};--th:${t.h};--pw:${p.w};--ph:${p.h}"><div class="hx__layer"><div class="hx__shade"></div>${grips}<div class="hx__win"><div class="hx__bar"><span class="hx__nav">${btn('back', 'Back', 'back')}${btn('fwd', 'Forward', 'fwd')}${btn('reload', 'Refresh', 'reload')}</span>${btn('focus', 'Focus', 'focus')}</div>${stage}</div></div></div></section>`;
    }
    case 'spacer':
      return `${open()}<div class="blk-spacer z-${b.size}${b.phoneSmaller && !(phone && b.phoneLook?.size) ? ' is-shrink' : ''}">${b.divider !== 'none' ? `<span class="blk-divider d-${b.divider} w-${b.dividerWidth}"></span>` : ''}</div></section>`;
  }
  return '';
}

/* ---------- project card (Projects grid) ----------
   One renderer for the static build, the CMS card previews and ?preview, so a card looks the
   same everywhere. The logo is a small mark beside (or above) the title, sized relative to
   the title so it scales with the card. */
export const logoHtml = (p: Project, cls: string) => (p.logo ? `<img class="${cls}" src="${esc(R(p.logo))}" alt="" decoding="async" draggable="false">` : '');
const logoMods = (p: Project, base: string) => (p.logo ? ` ${base}--logo ${base}--logo-${p.logoPosition ?? 'left'} ${base}--logo-${p.logoSize ?? 'm'}` : '');
export function renderCard(p: Project, i: number, pp: Site['projectsPage'], o: { tilt?: boolean; eager?: boolean; style?: string; attrs?: string } = {}): string {
  const f = pp.fields;
  const text = `${f.title ? `<span class="pcard__title">${esc(p.title)}</span>` : ''}${f.tags && p.tags.length ? `<span class="pcard__tags">${esc(p.tags.join(' · '))}</span>` : ''}${f.statement && p.statement ? `<span class="pcard__statement">${esc(p.statement)}</span>` : ''}`;
  const cover = img(p.cover, { cls: 'pcard__img', sizes: '(max-width: 1099px) 50vw, 33vw', pos: p.coverFocus, ws: [400, 600, 800, 1200], lazy: !o.eager, attrs: 'data-tilt-img' });
  return `<a class="pcard${logoMods(p, 'pcard')}" href="/projects/${esc(p.slug)}/" style="--k:${i}${o.style ? ';' + o.style : ''}"${o.tilt ? ' data-tilt' : ''}${p.hoverVideo ? ` data-video="${esc(R(p.hoverVideo))}"` : ''}${o.attrs ? ' ' + o.attrs : ''}>${cover}${f.year && p.display.cardYear ? `<span class="pcard__year">${esc(p.year)}</span>` : ''}<span class="pcard__foot"><span class="pcard__id">${logoHtml(p, 'pcard__logo')}<span class="pcard__text">${text}</span></span></span></a>`;
}

/* ---------- per-project background ---------- */
/** a project's own background palette, or null for the site's */
export const projectBg = (p: Project): string[] | null => (p.display.bg && p.display.bg.length === 5 && p.display.bg.every((c) => /^#[0-9a-f]{6}$/i.test(c)) ? p.display.bg : null);

/* ---------- whole article ---------- */
export function nextProject(p: Project, all: Project[]): Project | undefined {
  const pub = all.filter((x) => x.status === 'published' && x.slug !== p.slug);
  if (p.display.next !== 'auto') { const n = pub.find((x) => x.slug === p.display.next); if (n) return n; }
  const order = all.filter((x) => x.status === 'published' || x.slug === p.slug);
  const i = order.findIndex((x) => x.slug === p.slug);
  for (let k = 1; k <= order.length; k++) { const n = order[(i + k) % order.length]; if (n && n.slug !== p.slug) return n; }
  return undefined;
}

/** which screens the HTML is for: 'wide' (≥ 640px) or 'phone', as in the CMS previews, or every
 *  screen: then a part phones get differently is there twice, and blocks.css shows the right one */
export type For = 'wide' | 'phone' | 'all';
/** one piece of the page: the hero, the overview, a block, the next card */
export interface Part { key: string; html: string }

const markFor = (html: string, cls: string) => html.replace(/ class="/, ` class="${cls} `);
/** the same part for large screens and for phones, or once if they're equal */
function both(wide: string, phone: string) {
  if (wide === phone) return wide;
  // an id can only be there once: blocks.ts hands it to the version on screen
  return (wide && markFor(wide, 'blk-only-desktop')) + (phone && markFor(phone.replace(/^(<\w+ class="[^"]*") id="([^"]*)"/, '$1 data-anchor="$2"'), 'blk-only-phone'));
}
export function renderBlockFor(b: Block, device: For): string {
  if (!hasPhone(b)) return renderBlock(b);
  if (device === 'wide') return renderBlock(b);
  if (device === 'phone' || (b.type !== 'html' && b.common.show === 'phone')) return renderBlock(onPhone(b), true);
  if (b.type === 'html' ? !b.phoneOn : b.common.show === 'desktop') return renderBlock(b);
  return both(renderBlock(b), renderBlock(onPhone(b), true));
}

function heroPart(p: Project, eager?: boolean) {
  const d = p.display, m = onPhone(d);
  // in the page once, whatever phones get (the project card's photo flies into it): what differs is
  // switched by class
  const on = (a: boolean, b: boolean) => (a === b ? '' : a ? 'blk-only-desktop' : 'blk-only-phone');
  const cls = (c: string) => (c ? ` class="${c}"` : '');
  const tags = [
    ...(d.showTags || m.showTags ? p.tags.map((t) => `<li${cls(on(d.showTags, m.showTags))}>${esc(t)}</li>`) : []),
    d.showYear || m.showYear ? `<li${cls(['pp-tags__year', on(d.showYear, m.showYear)].filter(Boolean).join(' '))}>${esc(p.year)}</li>` : '',
  ].join('');
  const shade = (d.shade ?? 45) / 100, shadeP = (m.shade ?? 45) / 100;
  const st = [on(d.showStatement, m.showStatement)].filter(Boolean).map((c) => ` ${c}`).join('');
  return `<section class="pp-hero pp-reveal pp-hero--${d.hero} pp-hero--p-${m.hero} pp-hero--h-${d.heroHeight} pp-hero--ht-${d.heroHeightTablet ?? d.heroHeight} pp-hero--hp-${d.heroHeightPhone ?? d.heroHeight}" data-glow style="--shade-w:${shade}${shadeP !== shade ? `;--shade-p:${shadeP}` : ''}">
    ${img(p.cover, { cls: 'pp-hero__img', sizes: 'min(100vw, 1440px)', pos: p.coverFocus, lazy: !eager, attrs: eager ? 'fetchpriority="high"' : '' })}
    <a class="pp-back" href="/#projects" aria-label="All projects">${icon('arrowLeft', 20)}<span class="pp-back__label" aria-hidden="true">All Projects</span></a>
    <div class="pp-hero__shade"><div class="pp-hero__text"><h1 class="pp-title" style="--len:${Math.max(4, ...p.title.split(/\s+/).map((w) => [...w].length))}">${esc(p.title)}</h1>${(d.showStatement || m.showStatement) && p.statement ? `<p class="pp-hero__statement${st}">${esc(p.statement)}</p>` : ''}</div>${tags ? `<ul class="pp-tags">${tags}</ul>` : ''}</div></section>`;
}
function overviewPart(p: Project, d: Project['display']) {
  if (!d.sections.overview) return '';
  const facts = d.sections.facts ? `<dl class="pp-facts">${p.role ? `<div><dt>Role:</dt><dd>${esc(p.role)}</dd></div>` : ''}${d.sections.live && p.live?.href ? `<div><dt>Live site:</dt><dd><a href="${esc(p.live.href)}" target="_blank" rel="noopener">${esc(p.live.label || p.live.href)} ↗</a></dd></div>` : ''}</dl>` : '';
  const bodyW = Number(d.bodyWidth) > 0 ? Math.round(Math.min(1360, Math.max(160, Number(d.bodyWidth)))) : 0;
  const bg = d.overviewBg && d.overviewBg !== 'glass' ? ` ov-plain ov-${d.overviewBg}` : '';
  return `<section class="card pp-overview pp-reveal${bg}${bodyW ? ' has-body-w' : ''}${p.statement ? ' has-statement' : ''}"${bodyW ? ` style="--body-w:${bodyW}px"` : ''}><div class="pp-overview__lead"><p class="pp-eyebrow">Overview</p>${p.statement ? `<p class="pp-statement">${esc(p.statement)}</p>` : ''}${p.body ? `<p class="pp-body-copy">${esc(p.body.trim()).replace(/\r?\n/g, '<br>')}</p>` : ''}</div>${facts}</section>`;
}
function nextPart(p: Project, all: Project[], d: Project['display']) {
  const next = d.sections.next ? nextProject(p, all) : undefined;
  if (!next) return '';
  return d.nextStyle === 'text'
    ? `<a class="pp-next pp-next--text pp-reveal" href="/projects/${esc(next.slug)}/"><span class="pp-next__text"><span class="pp-eyebrow">Next project</span><span class="pp-next__id">${logoHtml(next, 'pp-next__logo')}<span class="pp-next__title">${esc(next.title)}</span></span></span><span class="pp-next__arrow">${icon('arrowRight', 22)}</span></a>`
    : `<a class="pp-next pp-reveal" href="/projects/${esc(next.slug)}/" data-glow data-tilt>${img(next.cover, { cls: 'pp-next__img', sizes: 'min(100vw, 1440px)', pos: next.coverFocus, attrs: 'data-tilt-img' })}<span class="pp-next__shade"><span class="pp-next__text"><span class="pp-eyebrow">Next project</span><span class="pp-next__id">${logoHtml(next, 'pp-next__logo')}<span class="pp-next__title">${esc(next.title)}</span></span></span><span class="pp-next__arrow">${icon('arrowRight', 22)}</span></span></a>`;
}

/** the page in pieces, so the CMS can redraw just the one that changed */
export function renderParts(p: Project, all: Project[], opts: { eager?: boolean; device?: For; blockHtml?: (b: Block, device: For) => string } = {}): Part[] {
  const dev = opts.device ?? 'all', d = p.display, m = onPhone(d);
  const pick = (f: (x: Project['display']) => string) => (dev === 'wide' ? f(d) : dev === 'phone' ? f(m) : d === m ? f(d) : both(f(d), f(m)));
  return [
    { key: 'hero', html: heroPart(p, opts.eager) },
    { key: 'overview', html: pick((x) => overviewPart(p, x)) },
    ...p.blocks.map((b) => ({ key: b.id, html: (opts.blockHtml ?? renderBlockFor)(b, dev) })),
    { key: 'next', html: pick((x) => nextPart(p, all, x)) },
  ].filter((x) => x.html);
}
export const renderArticle = (p: Project, all: Project[], opts: Parameters<typeof renderParts>[2] = {}): string => renderParts(p, all, opts).map((x) => x.html).join('');
