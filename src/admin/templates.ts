/**
 * Project templates: ready-made page layouts a project can start from or insert.
 * Built-in templates live here (always available, never published). Templates saved from the
 * CMS ("Save as template") are stored in site.json → templates, so they're versioned and
 * shared like the rest of the content.
 */
import type { Block, BlockType, Project, ProjectTemplate } from '../lib/types';
import { newBlock, common, META } from './blocks-def';
import { newId } from './pages/dialogs';
import { state, edit } from './store';

export interface TemplateDef { id: string; name: string; desc: string; icon: string; builtIn: boolean; blocks: () => Block[]; display?: ProjectTemplate['display'] }

type Of<T extends BlockType> = Extract<Block, { type: T }>;
/** a block with its defaults, some fields overridden, and an outline name */
const B = <T extends BlockType>(type: T, patch: Partial<Omit<Of<T>, 'type' | 'id' | 'common'>> = {}, name = ''): Block =>
  ({ ...(newBlock(type) as Of<T>), ...patch, common: common(name) }) as Block;
const P = (t: string) => `<p>${t}</p>`;

export const BUILT_IN: TemplateDef[] = [
  {
    id: 'case-study', name: 'UX case study', icon: 'layers', builtIn: true,
    desc: 'Brief, research, process, explorations, the solution and the results — the classic product-design story.',
    display: { hero: 'full', heroHeight: 'tall' },
    blocks: () => [
      B('text', { eyebrow: 'The brief', heading: 'What needed solving', body: P('Who the client is, what wasn\'t working and what success had to look like. Two or three sentences are enough.'), width: 'narrow' }, 'Brief'),
      B('stats', { eyebrow: 'At a glance', items: [{ value: '6 wk', label: 'from kickoff to launch' }, { value: '3', label: 'platforms' }, { value: '1', label: 'designer — me' }], style: 'divided', columns: 3, countUp: false }, 'At a glance'),
      B('imageText', { eyebrow: 'Research', heading: 'Understanding the problem', body: P('Interviews, audits, analytics — what you looked at and the one insight that shaped everything after.'), position: 'left', ratio: '1/2' }, 'Research'),
      B('timeline', { eyebrow: 'Process', direction: 'horizontal', markers: 'dots', highlight: 3, steps: [{ label: 'Week 1', title: 'Discovery', text: 'Interviews and audit', image: '' }, { label: 'Week 2', title: 'Structure', text: 'Flows and wireframes', image: '' }, { label: 'Week 3–4', title: 'Design', text: 'UI and prototype', image: '' }, { label: 'Week 5–6', title: 'Launch', text: 'Handoff and QA', image: '' }] }, 'Process'),
      B('carousel', { eyebrow: 'Explorations', size: 'm', shape: 'landscape' }, 'Explorations'),
      B('text', { eyebrow: 'The solution', heading: 'What I designed', body: P('Walk through the final design: the key screens and the decisions behind them.'), width: 'narrow' }, 'Solution'),
      B('gallery', { layout: 'mosaic', columns: 3 }, 'Final screens'),
      B('quote', { text: 'A sentence from the client about what changed for them.', name: 'Client name', role: 'Role, Company', style: 'large', showAvatar: false }, 'Client quote'),
      B('stats', { eyebrow: 'Results', items: [{ value: '+42%', label: 'conversion' }, { value: '−30%', label: 'support tickets' }, { value: '4.8', label: 'store rating' }], style: 'cards', columns: 3, countUp: true, color: 'accent' }, 'Results'),
    ],
  },
  {
    id: 'brand-identity', name: 'Brand identity', icon: 'sparkles', builtIn: true,
    desc: 'The story behind a mark: concept, logo, principles, applications and mockups.',
    display: { hero: 'full', heroHeight: 'tall' },
    blocks: () => [
      B('text', { eyebrow: 'The story', heading: 'Where the brand comes from', body: P('The client, their audience and the feeling the identity needed to carry.'), width: 'narrow', size: 'large' }, 'Story'),
      B('imageText', { eyebrow: 'Logo', heading: 'The mark', body: P('How the logo was built — the idea, the grid and the details worth noticing.'), position: 'right', ratio: '1/2' }, 'Logo'),
      B('list', { style: 'icons', showDesc: true, columns: 3, items: [{ title: 'Bold', desc: 'Confident shapes that read at any size', icon: 'zap' }, { title: 'Playful', desc: 'A wink in the details', icon: 'star' }, { title: 'Clear', desc: 'Nothing that doesn\'t earn its place', icon: 'target' }] }, 'Principles'),
      B('gallery', { layout: 'grid', columns: 3, phoneColumns: 2 }, 'Colour, type & assets'),
      B('compare', { beforeLabel: 'Before', afterLabel: 'After' }, 'Before / after'),
      B('carousel', { eyebrow: 'In use', size: 'l', shape: 'landscape' }, 'Mockups'),
      B('quote', { text: 'What the client said when they first saw it.', name: 'Client name', role: 'Founder', style: 'line', showAvatar: false }, 'Client quote'),
    ],
  },
  {
    id: 'product-launch', name: 'Product / app', icon: 'panel-left', builtIn: true,
    desc: 'A product walkthrough: demo video, feature by feature, a live prototype and the numbers.',
    display: { hero: 'full', heroHeight: 'short' },
    blocks: () => [
      B('text', { eyebrow: 'Overview', heading: 'What it does', body: P('One paragraph on the product, who it\'s for and your part in it.'), width: 'narrow' }, 'Overview'),
      B('video', { source: 'youtube', aspect: '16:9', full: true }, 'Demo video'),
      B('imageText', { eyebrow: 'Feature', heading: 'The first thing people use', body: P('What it does and why it\'s designed this way.'), position: 'left', ratio: '1/2' }, 'Feature 1'),
      B('imageText', { eyebrow: 'Feature', heading: 'The part that makes it different', body: P('Show the detail that took the most iterations.'), position: 'right', ratio: '1/2' }, 'Feature 2'),
      B('list', { style: 'checks', showDesc: false, columns: 2, items: [{ title: 'Dashboard with live stats', desc: '', icon: 'check' }, { title: 'Role-based access', desc: '', icon: 'check' }, { title: 'Dark and light themes', desc: '', icon: 'check' }, { title: 'Works on every screen', desc: '', icon: 'check' }] }, 'Feature list'),
      B('embed', { height: 640 }, 'Prototype'),
      B('stats', { eyebrow: 'Impact', items: [{ value: '10k+', label: 'users' }, { value: '99.9%', label: 'uptime' }, { value: '2×', label: 'faster setup' }], style: 'plain', columns: 3, countUp: true }, 'Impact'),
    ],
  },
  {
    id: 'visual-showcase', name: 'Visual showcase', icon: 'image', builtIn: true,
    desc: 'Let the work speak: big images, a short note, a mosaic and a carousel — very little text.',
    display: { hero: 'full', heroHeight: 'tall', shade: 30 },
    blocks: () => [
      B('text', { showEyebrow: false, level: 'none', heading: '', body: P('One or two lines about the piece — what it is and what you were going for.'), width: 'narrow', align: 'center', size: 'large' }, 'Intro'),
      B('image', { width: 'full', aspect: '16:9' }, 'Hero shot'),
      B('gallery', { layout: 'mosaic' }, 'Mosaic'),
      B('spacer', { size: 'm', divider: 'lines', dividerWidth: 'content' }, 'Divider'),
      B('carousel', { eyebrow: '', size: 'l', shape: 'original' }, 'Carousel'),
      B('image', { width: 'wide', aspect: 'original' }, 'Closing image'),
    ],
  },
];

const saved = (): TemplateDef[] => (state.draft?.site.templates ?? []).map((t) => ({ id: t.id, name: t.name, desc: t.desc, icon: 'bookmark-plus', builtIn: false, display: t.display, blocks: () => JSON.parse(JSON.stringify(t.blocks)) as Block[] }));
export const allTemplates = (): TemplateDef[] => [...BUILT_IN, ...saved()];
export const templateById = (id: string) => allTemplates().find((t) => t.id === id);

/** a template's blocks as new blocks (fresh ids) */
export const instantiate = (t: TemplateDef): Block[] => t.blocks().map((b) => ({ ...b, id: newId() }));
/** short outline used on the template cards */
export const outline = (t: TemplateDef) => t.blocks().map((b) => ({ icon: META[b.type].icon, label: b.common.name || META[b.type].label }));

/** put a template's blocks into a project: added after the existing blocks, or replacing them */
export function applyTemplate(slug: string, t: TemplateDef, mode: 'append' | 'replace') {
  edit((d) => {
    const p = d.projects.find((x) => x.slug === slug);
    if (!p) return;
    const blocks = instantiate(t);
    p.blocks = mode === 'replace' ? blocks : [...p.blocks, ...blocks];
    if (mode === 'replace' && t.display) Object.assign(p.display, t.display);
    p.updated = new Date().toISOString();
  });
}

/** save a project's page layout as a new template; media is kept so it can be reused as-is */
export function saveAsTemplate(p: Project, name: string, desc: string, keepMedia: boolean) {
  const strip = (b: Block): Block => {
    if (keepMedia) return b;
    const c = JSON.parse(JSON.stringify(b)) as Record<string, unknown>;
    for (const k of ['src', 'avatar', 'poster', 'before', 'after']) if (typeof c[k] === 'string') c[k] = '';
    if (Array.isArray(c.slides)) c.slides = [];
    if (Array.isArray(c.images)) c.images = [];
    if (c.media && typeof c.media === 'object') (c.media as Record<string, string>).src = '';
    return c as unknown as Block;
  };
  const tpl: ProjectTemplate = {
    id: `t-${newId()}`, name: name.trim(), desc: desc.trim(),
    blocks: JSON.parse(JSON.stringify(p.blocks)).map(strip),
    display: { hero: p.display.hero, heroHeight: p.display.heroHeight, shade: p.display.shade },
    created: new Date().toISOString(),
  };
  edit((d) => { (d.site.templates ??= []).push(tpl); });
  return tpl;
}

export function renameTemplate(id: string, name: string, desc: string) {
  edit((d) => { const t = d.site.templates?.find((x) => x.id === id); if (t) { t.name = name.trim(); t.desc = desc.trim(); } });
}
export function deleteTemplate(id: string) {
  edit((d) => { d.site.templates = (d.site.templates ?? []).filter((x) => x.id !== id); });
}
