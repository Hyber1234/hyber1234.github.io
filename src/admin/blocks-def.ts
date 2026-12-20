/** Block catalogue for the page builder: labels, icons, descriptions and defaults. */
import type { Block, BlockType, BlockCommon, Project } from '../lib/types';
import { newId } from './pages/dialogs';

export const common = (name = ''): BlockCommon => ({ name, anchor: '', bg: 'none', above: 'm', below: 'm', entrance: 'fade', show: 'all', hidden: false });

export const CATALOG: { group: string; items: { type: BlockType; label: string; desc: string; icon: string }[] }[] = [
  { group: 'Text', items: [
    { type: 'text', label: 'Text', desc: 'Heading + paragraph', icon: 'pilcrow' },
    { type: 'quote', label: 'Quote', desc: 'Pull quote or testimonial', icon: 'quote' },
    { type: 'list', label: 'List', desc: 'Steps or bullet points', icon: 'list-ordered' },
  ] },
  { group: 'Media', items: [
    { type: 'imageText', label: 'Image + text', desc: 'Side by side', icon: 'panel-left' },
    { type: 'image', label: 'Full image', desc: 'Edge to edge or inset', icon: 'image' },
    { type: 'carousel', label: 'Carousel', desc: 'Swipe through images', icon: 'gallery-horizontal' },
    { type: 'gallery', label: 'Gallery grid', desc: 'Justified rows, grid, masonry or mosaic', icon: 'layout-grid' },
    { type: 'gif', label: 'GIF', desc: 'Looping animation', icon: 'sparkles' },
    { type: 'video', label: 'Video', desc: 'Upload, YouTube, Vimeo', icon: 'play' },
    { type: 'compare', label: 'Before / after', desc: 'Drag to compare', icon: 'columns-2' },
  ] },
  { group: 'Story', items: [
    { type: 'timeline', label: 'Timeline', desc: 'Phases or milestones', icon: 'git-commit-vertical' },
    { type: 'stats', label: 'Stats', desc: 'Big numbers', icon: 'chart-column' },
    { type: 'embed', label: 'Embed', desc: 'Figma, prototype, code', icon: 'frame' },
    { type: 'html', label: 'HTML embed', desc: 'Your own HTML file at a set size', icon: 'file-code' },
    { type: 'spacer', label: 'Spacer', desc: 'Space or divider', icon: 'separator-horizontal' },
  ] },
];
export const META = Object.fromEntries(CATALOG.flatMap((g) => g.items).map((i) => [i.type, i])) as Record<BlockType, { type: BlockType; label: string; desc: string; icon: string }>;

export function newBlock(type: BlockType): Block {
  const base = { id: newId(), common: common() };
  switch (type) {
    case 'text': return { ...base, type, eyebrow: 'The brief', showEyebrow: true, heading: 'A heading for this section', level: 'h2', body: '<p>Write about the problem, the approach and what you learned. Select text to make it <b>bold</b>, <i>italic</i> or a link.</p>', width: 'narrow', align: 'left', columns: 1, size: 'body' };
    case 'quote': return { ...base, type, text: 'A short quote from the client or a teammate that captures the impact.', name: 'Name Surname', role: 'Role, Company', avatar: '', style: 'line', showAvatar: true, marks: true };
    case 'list': return { ...base, type, style: 'numbers', items: [{ title: 'First step', desc: 'A short description', icon: 'star' }, { title: 'Second step', desc: 'A short description', icon: 'zap' }, { title: 'Third step', desc: 'A short description', icon: 'target' }], showDesc: true, columns: 1, marker: 'accent', stagger: true };
    case 'image': return { ...base, type, src: '', alt: '', width: 'wide', aspect: '16:9', focus: '50% 50%', caption: '', zoom: true, parallax: false };
    case 'imageText': return { ...base, type, media: { kind: 'image', src: '', poster: '' }, position: 'left', ratio: '1/2', valign: 'center', eyebrow: 'Approach', heading: 'What I did', body: '<p>Describe this part of the project.</p>', stack: true };
    case 'carousel': return { ...base, type, eyebrow: 'Process', slides: [], size: 'm', shape: 'landscape', autoplay: false, speed: 4, arrows: true, dots: true, loop: false };
    case 'gallery': return { ...base, type, images: [], layout: 'justified', rowHeight: 'm', columns: 3, phoneColumns: 2, gap: 'normal', lightbox: true };
    case 'gif': return { ...base, type, src: '', poster: '', playback: 'view', speed: 1, frame: 'rounded', caption: '' };
    case 'video': return { ...base, type, source: 'youtube', url: '', poster: '', aspect: '16:9', autoplay: false, loop: false, controls: true };
    case 'compare': return { ...base, type, before: '', after: '', beforeLabel: 'Before', afterLabel: 'After', start: 50, direction: 'x', hint: true };
    case 'timeline': return { ...base, type, eyebrow: 'Timeline', steps: [{ label: 'Week 1', title: 'Discovery', text: 'Research and audit', image: '' }, { label: 'Week 2–3', title: 'Design', text: 'Concepts and prototypes', image: '' }, { label: 'Week 4', title: 'Launch', text: 'Build and ship', image: '' }], direction: 'horizontal', markers: 'dots', highlight: 2, stepImages: false, drawLine: true };
    case 'stats': return { ...base, type, eyebrow: 'Outcome', items: [{ value: '−38%', label: 'design-to-dev time' }, { value: '120+', label: 'components' }, { value: '4', label: 'teams aligned' }], style: 'cards', columns: 3, countUp: true, color: 'white' };
    case 'embed': return { ...base, type, url: '', height: 560, lazy: true, poster: '', fullscreen: true };
    case 'html': return { ...base, common: { ...base.common, show: 'desktop' }, type, src: '', width: 1440, height: 900, tablet: null, phone: null, phoneOn: false, responsive: false };
    case 'spacer': return { ...base, type, size: 'm', divider: 'none', dividerWidth: 'content', phoneSmaller: true };
  }
}

export function newProject(title: string, slug: string, year: string, cover: string): Project {
  return {
    slug, title, year, status: 'draft', homeCover: false, cover, coverFocus: '50% 50%', tags: [],
    statement: '', body: '', role: '', services: '', live: null,
    display: { hero: 'full', heroHeight: 'tall', shade: 45, showYear: true, showTags: true, showStatement: false, cardYear: true, sections: { overview: true, facts: true, live: true, next: true }, next: 'auto', nextStyle: 'image' },
    seo: { title: '', description: '', noindex: false, shareTitle: '', shareText: '', shareImage: '' },
    blocks: [newBlock('text'), newBlock('gallery')],
    updated: new Date().toISOString(),
  };
}
export const blockLabel = (b: Block) => b.common.name || ('heading' in b && b.heading) || ('eyebrow' in b && b.eyebrow) || META[b.type].label;
export const blockKind = (b: Block) => {
  switch (b.type) {
    case 'carousel': return `Image carousel · ${b.slides.length}`;
    case 'gallery': return `Gallery · ${b.images.length} images`;
    case 'timeline': return `Timeline · ${b.steps.length} steps`;
    case 'stats': return `Stats · ${b.items.length}`;
    case 'list': return `List · ${b.items.length}`;
    case 'html': return `HTML · ${b.width}×${b.height}${b.responsive ? ' · responsive' : ''}${b.phoneOn ? ' · phones' : ''}`;
    default: return META[b.type].label;
  }
};
