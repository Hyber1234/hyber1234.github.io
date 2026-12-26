/**
 * Lab canvas renderer — one function for the static build (Shell.astro), the home card's
 * miniature and the live editor, so the board looks the same everywhere.
 * Frames draw first (they're the sections the rest sits in), then everything else in order.
 */
import type { LabItem } from './types';
import { inkFor } from './color';

/** default sticky-note paper */
export const NOTE_FILL = '#ffd966';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
let resolve: (u: string) => string = (u) => u;
/** the editor maps not-yet-published uploads to local blob URLs */
export const setLabResolver = (fn: (u: string) => string) => { resolve = fn; };
const R = (u = '') => resolve(u);
const FONTS = { display: 'var(--font-display)', ui: 'var(--font-ui)', mono: 'var(--font-mono)' } as const;

export const labOrder = (items: LabItem[]) => [...items.filter((i) => i.kind === 'frame'), ...items.filter((i) => i.kind !== 'frame')];
/** bounding box of everything on the board */
export function labBounds(items: LabItem[]) {
  if (!items.length) return { x: 0, y: 0, w: 1200, h: 800 };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const i of items) {
    const ax = Math.min(i.x, i.x + i.w), ay = Math.min(i.y, i.y + i.h), bx = Math.max(i.x, i.x + i.w), by = Math.max(i.y, i.y + i.h);
    x0 = Math.min(x0, ax); y0 = Math.min(y0, ay - (i.kind === 'frame' ? 32 : 0)); x1 = Math.max(x1, bx); y1 = Math.max(y1, by);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function renderLabItem(i: LabItem, o: { thumbs?: boolean } = {}): string {
  const line = i.kind === 'line' || i.kind === 'arrow';
  const box = line
    // a perfectly straight line still gets a 1 px box: a 0-size box isn't painted at all
    ? { x: Math.min(i.x, i.x + i.w), y: Math.min(i.y, i.y + i.h), w: Math.max(1, Math.abs(i.w)), h: Math.max(1, Math.abs(i.h)) }
    : { x: i.x, y: i.y, w: i.w, h: i.h };
  // text grows with its content (its stored height is just the last measured one)
  const sz = i.kind === 'text' ? i.sizing || 'auto-h' : '';
  const st = [`left:${box.x}px`, `top:${box.y}px`,
    ...(sz === 'auto-w' ? [] : [`width:${box.w}px`]),
    ...(i.kind === 'text' && sz !== 'fixed' ? [] : [`height:${box.h}px`])];
  if (i.opacity != null && i.opacity < 1) st.push(`opacity:${i.opacity}`);
  const r = i.radius ? `border-radius:${i.radius}px;` : '';
  let inner = '';
  switch (i.kind) {
    case 'frame':
      st.push(`background:${i.fill || '#ffffff08'}`, `border-radius:${i.radius ?? 28}px`);
      if (i.stroke) st.push(`box-shadow:inset 0 0 0 ${i.strokeW ?? 1}px ${i.stroke}`);
      inner = `<span class="lab-frame__name">${esc(i.name || 'Section')}</span>`;
      break;
    case 'image': {
      // the small thumbnail first; the full file is swapped in once it's shown large enough
      const src = i.thumb ? i.thumb : i.src;
      const full = i.thumb && !o.thumbs ? ` data-full="${esc(R(i.src))}"` : '';
      inner = src ? `<img src="${esc(R(src))}" alt="${esc(i.alt || '')}" draggable="false" decoding="async" style="${r}object-fit:${i.fit || 'cover'}"${full}>` : '<span class="lab-empty">Image</span>';
      break;
    }
    case 'video':
      inner = o.thumbs
        ? (i.poster ? `<img src="${esc(R(i.poster))}" alt="" draggable="false" style="${r}object-fit:cover">` : `<span class="lab-empty" style="${r}">▶</span>`)
        : `<video src="${esc(R(i.src))}"${i.poster ? ` poster="${esc(R(i.poster))}"` : ''} muted loop playsinline preload="metadata" style="${r}object-fit:${i.fit || 'cover'}"></video>`;
      break;
    case 'text':
      st.push(`font-family:${FONTS[i.font || 'ui']}`, `font-size:${i.size ?? 24}px`, `font-weight:${i.weight ?? 400}`, `color:${i.color || '#f2f2f0'}`, `text-align:${i.align || 'left'}`);
      if (i.italic) st.push('font-style:italic');
      if (i.tracking != null) st.push(`letter-spacing:${i.tracking / 100}em`);
      if (i.leading != null) st.push(`line-height:${i.leading / 100}`);
      if (i.textCase) st.push(`text-transform:${({ upper: 'uppercase', lower: 'lowercase', title: 'capitalize' } as const)[i.textCase]}`);
      if (i.deco) st.push(`text-decoration:${i.deco === 'strike' ? 'line-through' : 'underline'}`);
      if (sz === 'auto-w') st.push('white-space:pre', 'width:max-content');
      if (sz === 'fixed') st.push('display:flex', 'flex-direction:column', `justify-content:${({ top: 'flex-start', middle: 'center', bottom: 'flex-end' } as const)[i.valign || 'top']}`);
      inner = sz === 'fixed' ? `<span>${esc(i.text || '').replace(/\n/g, '<br>')}</span>` : esc(i.text || '').replace(/\n/g, '<br>');
      break;
    case 'note': {
      const s = i.size ?? 24, fill = i.fill || NOTE_FILL;
      st.push(`background:${fill}`, `color:${inkFor(fill)}`, `font-size:${s}px`, `font-weight:${i.weight ?? 500}`, `text-align:${i.align || 'left'}`, `padding:${Math.round(s * 0.9)}px ${s}px`);
      inner = esc(i.text || '').replace(/\n/g, '<br>');
      break;
    }
    case 'rect': case 'ellipse':
      st.push(`background:${i.fill || 'transparent'}`, `border-radius:${i.kind === 'ellipse' ? '50%' : `${i.radius ?? 0}px`}`);
      if (i.stroke && (i.strokeW ?? 1) > 0) st.push(`box-shadow:inset 0 0 0 ${i.strokeW ?? 1}px ${i.stroke}`);
      break;
    case 'line': case 'arrow': {
      // the SVG is padded on every side: Chrome skips drawing a line that lies on the edge of a
      // 0 / 1 px tall (or wide) SVG — a perfectly straight line simply vanished
      const sw = i.strokeW ?? 2, col = i.stroke || '#ffffff', P = Math.ceil(sw * 6 + 12);
      const x1 = i.x - box.x + P, y1 = i.y - box.y + P, x2 = x1 + i.w, y2 = y1 + i.h;
      const ang = Math.atan2(y2 - y1, x2 - x1), hl = Math.max(10, sw * 5);
      // the line is a filled shape (a quad with round ends), not a stroked <line>: Chrome drops a
      // thin stroke that is exactly horizontal or vertical on the scaled board
      const nx = (-Math.sin(ang) * sw) / 2, ny = (Math.cos(ang) * sw) / 2, f = (v: number) => +v.toFixed(2);
      const seg = `<path d="M${f(x1 + nx)} ${f(y1 + ny)}L${f(x2 + nx)} ${f(y2 + ny)}L${f(x2 - nx)} ${f(y2 - ny)}L${f(x1 - nx)} ${f(y1 - ny)}Z" fill="${col}"/><circle cx="${f(x1)}" cy="${f(y1)}" r="${sw / 2}" fill="${col}"/><circle cx="${f(x2)}" cy="${f(y2)}" r="${sw / 2}" fill="${col}"/>`;
      const head = i.kind === 'arrow'
        ? `<path d="M${x2 - hl * Math.cos(ang - 0.45)},${y2 - hl * Math.sin(ang - 0.45)} L${x2},${y2} L${x2 - hl * Math.cos(ang + 0.45)},${y2 - hl * Math.sin(ang + 0.45)}" fill="none" stroke="${col}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`
        : '';
      inner = `<svg width="${box.w + 2 * P}" height="${box.h + 2 * P}" overflow="visible" shape-rendering="geometricPrecision" style="left:${-P}px;top:${-P}px">${seg}${head}</svg>`;
      break;
    }
  }
  return `<div class="lab-it lab-${i.kind}" data-id="${esc(i.id)}" style="${st.join(';')}">${inner}</div>`;
}
export const renderLab = (items: LabItem[], o: { thumbs?: boolean } = {}) => labOrder(items).map((i) => renderLabItem(i, o)).join('');
