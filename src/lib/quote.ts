/**
 * Fine tuning of the quote block. Everything in `look` is optional: what isn't set follows the
 * chosen style (Side line / Large / Card), so untouched quotes keep looking the way they did.
 * Shared by the renderer (render.ts), the CMS panel (blocks-ui.tsx) and scripts/fonts.mjs, which
 * serves every font a quote uses from the site itself.
 */
import { FONTS, type QuoteBlock, type QuoteLook } from './types';

export const QUOTE_FONTS: string[] = [...new Set([...FONTS.heading, ...FONTS.body])];

/** what each style looks like with nothing set: the sliders start here */
export const quoteDefaults = (style: QuoteBlock['style']): Required<QuoteLook> => ({
  font: 'heading', weight: 700, color: 'white',
  size: style === 'large' ? 60 : 40, line: 1.18, tracking: -3.5, width: 960,
  align: style === 'large' ? 'center' : 'left',
  gap: 24, nameSize: 15, roleSize: 14, nameGap: 2, avatar: style === 'large' ? 64 : 52, avatarGap: 14,
  pad: 56,
});
/** limits of every number, for the sliders and as a guard on what gets printed */
export const QUOTE_LIMITS = {
  size: [16, 120], line: [0.9, 2], tracking: [-8, 10], width: [160, 1600], gap: [0, 120], nameSize: [11, 40],
  roleSize: [10, 32], nameGap: [0, 40], avatar: [24, 160], avatarGap: [0, 60], pad: [0, 120],
} as const satisfies Partial<Record<keyof QuoteLook, readonly [number, number]>>;

/** inline styles for each part; '' where nothing was changed */
/** exact = the size was picked for phones, so it's printed as it is */
export function quoteStyles(b: Pick<QuoteBlock, 'style' | 'look'>, exact = false) {
  const l = b.look ?? {};
  const n = (k: keyof typeof QUOTE_LIMITS) => {
    const v = Number(l[k]);
    return l[k] == null || !Number.isFinite(v) ? null : Math.min(QUOTE_LIMITS[k][1], Math.max(QUOTE_LIMITS[k][0], v));
  };
  const css = (o: Record<string, string | number | null | false | undefined>) => Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== false && v !== '').map(([k, v]) => `${k}:${v}`).join(';');
  const px = (v: number | null) => (v === null ? null : `${v}px`);
  const family = l.font && QUOTE_FONTS.includes(l.font) ? l.font : '';
  const size = n('size'), pad = n('pad'), tracking = n('tracking');
  const align = l.align && ['left', 'center', 'right'].includes(l.align) ? l.align : '';
  return {
    family,
    figure: css({ 'max-width': px(n('width')), 'text-align': align, padding: b.style === 'card' && pad !== null && `min(${pad}px,8vw)` }),
    text: css({
      'font-family': family ? `'${family}',var(--font-ui)` : l.font === 'body' ? 'var(--font-ui)' : null,
      'font-weight': l.weight && [400, 500, 600, 700].includes(l.weight) ? l.weight : null,
      // the size set is the desktop one: it eases down with the screen, to about 60% on phones
      'font-size': size === null ? null : exact ? `${size}px` : `clamp(${Math.max(16, Math.round(size * 0.6))}px,${(size / 14.4).toFixed(2)}vw,${size}px)`,
      'line-height': n('line'),
      'letter-spacing': tracking === null ? null : `${+(tracking / 100).toFixed(4)}em`,
      color: l.color === 'accent' ? 'var(--accent)' : l.color === 'muted' ? 'var(--muted)' : null,
    }),
    foot: css({ 'margin-top': px(n('gap')), gap: px(n('avatarGap')), 'justify-content': align ? { left: 'flex-start', center: 'center', right: 'flex-end' }[align] : null }),
    who: css({ gap: px(n('nameGap')) }),
    name: css({ 'font-size': px(n('nameSize')) }),
    role: css({ 'font-size': px(n('roleSize')) }),
    avatar: css({ width: px(n('avatar')), height: px(n('avatar')) }),
    avatarPx: n('avatar') ?? quoteDefaults(b.style).avatar,
  };
}

/** the CMS previews: load the fonts the quotes on show use (the site itself serves its own) */
export function loadQuoteFonts(doc: Document) {
  doc.querySelectorAll<HTMLElement>('.blk-quote[data-font]').forEach((q) => {
    const f = q.dataset.font!, id = `qf-${f.replace(/ /g, '-')}`;
    if (doc.getElementById(id)) return;
    const l = doc.createElement('link');
    l.id = id; l.rel = 'stylesheet';
    l.href = `https://fonts.googleapis.com/css2?family=${f.replace(/ /g, '+')}${f === 'Instrument Serif' ? '' : ':wght@400;500;600;700'}&display=swap`;
    doc.head.append(l);
  });
}
