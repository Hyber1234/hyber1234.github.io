/**
 * "Phone only" settings. Everything in the CMS applies to every device; a setting changed while the
 * Phone preview is selected is kept apart, in `phoneLook` on the block (or on project.display), as
 * path → value: { 'common.bg': 'glass', columns: 2 }. Below 640px those win over the main settings.
 *
 * Words and files are never phone-only (see SHARED), so a text only ever has to be edited once.
 * Shared by the renderer (render.ts), the CMS and nothing else on the live site.
 */
import type { Block, BlockType, ProjectDisplay } from './types';
import { quoteDefaults } from './quote';

export type PhoneLook = Record<string, unknown>;

/** content, and settings that already are about phones: always written to the block itself */
const SHARED: Partial<Record<BlockType, string[]>> = {
  text: ['eyebrow', 'heading', 'body'],
  quote: ['text', 'name', 'role', 'avatar'],
  list: ['items'],
  image: ['src', 'alt', 'caption'],
  imageText: ['media', 'eyebrow', 'heading', 'body'],
  carousel: ['eyebrow', 'slides'],
  gallery: ['images', 'phoneColumns'],
  gif: ['src', 'poster', 'caption'],
  video: ['source', 'url', 'poster'],
  compare: ['before', 'after', 'beforeLabel', 'afterLabel'],
  timeline: ['eyebrow', 'steps'],
  stats: ['eyebrow', 'items'],
  embed: ['url', 'poster'],
  html: ['src', 'width', 'height', 'tablet', 'phone', 'phoneOn', 'responsive'],
};
const COMMON_SHARED = ['name', 'anchor', 'show', 'hidden'];
export function isShared(type: BlockType, path: string) {
  const [a, b] = path.split('.');
  return a === 'common' ? COMMON_SHARED.includes(b) : !!SHARED[type]?.includes(a);
}

export const readPath = (o: unknown, path: string): unknown => path.split('.').reduce<unknown>((a, k) => (a == null ? a : (a as Record<string, unknown>)[k]), o);
/** a copy of `o` with these paths set (only what's on the way is copied; null = not set) */
export function withPaths<T extends object>(o: T, set: PhoneLook): T {
  const out = { ...o } as Record<string, unknown>;
  for (const [path, v] of Object.entries(set)) {
    const ks = path.split('.');
    let cur = out;
    for (let i = 0; i < ks.length - 1; i++) { cur[ks[i]] = { ...((cur[ks[i]] as object | undefined) ?? {}) }; cur = cur[ks[i]] as Record<string, unknown>; }
    if (v === null || v === undefined) delete cur[ks[ks.length - 1]]; else cur[ks[ks.length - 1]] = v;
  }
  return out as T;
}
export const hasPhone = (o: { phoneLook?: PhoneLook }) => !!o.phoneLook && Object.keys(o.phoneLook).length > 0;
/** the block, or the display settings, as phones get it */
export const onPhone = <T extends { phoneLook?: PhoneLook }>(o: T): T => (hasPhone(o) ? withPaths(o, o.phoneLook!) : o);

/** what phones show by themselves where the layout adapts (columns stack, big text eases down) and
 *  nothing was chosen for them. Undefined = simply the main setting */
export function autoOnPhone(b: Block, path: string): unknown {
  if (b.type === 'text' && path === 'columns') return 1;
  if (b.type === 'list' && path === 'columns') return 1;
  if (b.type === 'stats' && path === 'columns') return 2;
  if (b.type === 'timeline' && path === 'direction') return 'vertical';
  if (b.type === 'imageText' && path === 'position') return 'top';
  if (b.type === 'spacer' && path === 'size' && b.phoneSmaller) return undefined;
  if (b.type === 'quote' && path === 'look.size') return b.look?.size ? Math.max(16, Math.round(b.look.size * 0.6)) : b.style === 'large' ? 27 : 24;
  if (b.type === 'quote' && path === 'look.width') return Math.min(350, b.look?.width ?? 350);
  if (b.type === 'quote' && path === 'look.pad') return Math.min(31, b.look?.pad ?? 28);
  return undefined;
}
const AUTO: Partial<Record<BlockType, string[]>> = { text: ['columns'], list: ['columns'], stats: ['columns'], timeline: ['direction'], imageText: ['position'], quote: ['look.size', 'look.width', 'look.pad'] };
/** for the CMS panel: the settings phones really have right now */
export function phoneView(b: Block): Block {
  const auto: PhoneLook = {};
  for (const path of AUTO[b.type] ?? []) auto[path] = autoOnPhone(b, path);
  return withPaths(b, { ...auto, ...b.phoneLook });
}
/** quote sizes follow the style, so what a slider shows with nothing set does too */
export const phoneQuoteDefaults = (style: 'line' | 'large' | 'card') => ({ ...quoteDefaults(style), size: style === 'large' ? 27 : 24, width: 350, pad: 28 });

/** change one phone setting in place. Back to what phones show anyway = no phone setting */
export function setPhone(b: Block, path: string, v: unknown) {
  const look: PhoneLook = { ...b.phoneLook };
  // "back to the defaults" of a group (quote fine tuning): its phone settings go
  if (v === undefined) { for (const k of Object.keys(look)) if (k === path || k.startsWith(`${path}.`)) delete look[k]; }
  else {
    const plain = autoOnPhone(b, path) ?? readPath(b, path) ?? (path === 'common.width' ? 'auto' : path === 'common.place' ? 'center' : undefined);
    if (JSON.stringify(plain) === JSON.stringify(v)) delete look[path]; else look[path] = v;
  }
  if (Object.keys(look).length) b.phoneLook = look; else delete b.phoneLook;
}
export function setDisplayPhone(d: ProjectDisplay, path: string, v: unknown) {
  const look: PhoneLook = { ...d.phoneLook };
  const plain = readPath(d, path) ?? (path === 'overviewBg' ? 'glass' : null);
  if (JSON.stringify(plain) === JSON.stringify(v ?? null)) delete look[path]; else look[path] = v ?? null;
  if (Object.keys(look).length) d.phoneLook = look; else delete d.phoneLook;
}

const LABELS: Record<string, string> = {
  'common.bg': 'Background', 'common.width': 'Width', 'common.place': 'Placement', 'common.above': 'Space above', 'common.below': 'Space below', 'common.entrance': 'Entrance',
  valign: 'Vertical align', showDesc: 'Descriptions', showEyebrow: 'Eyebrow', level: 'Heading', size: 'Size', width: 'Width', showAvatar: 'Profile picture', marks: 'Quote marks',
  'look.size': 'Text size', 'look.line': 'Row spacing', 'look.tracking': 'Letter spacing', 'look.width': 'Max width', 'look.gap': 'Gap under quote', 'look.nameSize': 'Name size', 'look.roleSize': 'Role size',
  'look.nameGap': 'Name gap', 'look.avatar': 'Picture size', 'look.avatarGap': 'Picture gap', 'look.pad': 'Card padding', stagger: 'One by one', marker: 'Marker colour', focus: 'Crop focus', full: 'Full width',
  rowHeight: 'Row height', countUp: 'Count up', color: 'Number colour', stepImages: 'Step images', highlight: 'Progress', lazy: 'Load on click', fullscreen: 'Full screen', dividerWidth: 'Divider width',
  hero: 'Style', shade: 'Shade', showYear: 'Year pill', showTags: 'Tags', showStatement: 'Statement', bodyWidth: 'Text width', overviewBg: 'Background', 'sections.facts': 'Project facts', 'sections.live': 'Live link',
  'sections.overview': 'Shown', 'sections.next': 'Shown', nextStyle: 'Style', zoom: 'Click to zoom',
};
export const phoneLabel = (path: string) => LABELS[path] ?? (path.split('.').pop()!.replace(/^./, (c) => c.toUpperCase()));
