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
/** the same block with a background (card / glass / accent) */
const BG = (b: Block, bg: 'card' | 'glass' | 'accent'): Block => ({ ...b, common: { ...b.common, bg } });
const STEP = (label: string, title: string, text: string) => ({ label, title, text, image: '' });
const IT = (title: string, desc = '', icon = 'check') => ({ title, desc, icon });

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
      B('gallery', { layout: 'justified', rowHeight: 'm' }, 'Final screens'),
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

  /* ---- case-study frameworks that recruiters and design leads know how to read ---- */
  {
    id: 'star', name: 'Problem → impact (STAR)', icon: 'target', builtIn: true,
    desc: 'Situation, task, action, result: the interview-ready structure. Leads with the problem, ends with numbers and what you learned.',
    display: { hero: 'full', heroHeight: 'short' },
    blocks: () => [
      B('text', { eyebrow: 'Situation', heading: 'Where things stood', body: P('The context in two or three sentences: the company, the product and what was going wrong (with a number if you have one).'), width: 'narrow', size: 'large' }, 'Situation'),
      B('imageText', { eyebrow: 'Task', heading: 'What I was asked to do', body: P('Your role, the goal and how success would be measured. Say who you worked with.'), position: 'left', ratio: '1/2' }, 'Task'),
      B('stats', { eyebrow: 'Constraints', items: [{ value: '4 wk', label: 'timeline' }, { value: '2', label: 'developers' }, { value: '0', label: 'new budget' }], style: 'glass', columns: 3, countUp: false }, 'Constraints'),
      B('timeline', { eyebrow: 'Action', direction: 'vertical', markers: 'numbers', highlight: 0, stepImages: true, steps: [STEP('Step 1', 'Found the real problem', 'What the research showed'), STEP('Step 2', 'Explored directions', 'The options and why one won'), STEP('Step 3', 'Designed and tested', 'What changed after testing'), STEP('Step 4', 'Shipped', 'How it went live')] }, 'Action'),
      B('stats', { eyebrow: 'Result', items: [{ value: '+38%', label: 'sign-ups' }, { value: '−52%', label: 'drop-off' }, { value: '2.1×', label: 'repeat visits' }, { value: '4.7', label: 'rating' }], style: 'cards', columns: 4, countUp: true, color: 'accent' }, 'Result'),
      B('quote', { text: 'What the client or team said about the result.', name: 'Name Surname', role: 'Role, Company', style: 'card', showAvatar: true }, 'Testimonial'),
      B('list', { style: 'numbers', showDesc: true, columns: 1, items: [IT('What worked', 'The decision you would make again'), IT('What I would change', 'Honest, and specific'), IT('What I took away', 'The skill or habit this project gave you')] }, 'Learnings'),
    ],
  },
  {
    id: 'double-diamond', name: 'UX research · Double Diamond', icon: 'search', builtIn: true,
    desc: 'Discover, define, develop, deliver: research methods, insights, a “how might we”, iterations from lo-fi to hi-fi and usability results.',
    display: { hero: 'full', heroHeight: 'tall' },
    blocks: () => [
      B('text', { eyebrow: 'Overview', heading: 'The question behind the project', body: P('One paragraph: the product, the users and the question the research had to answer.'), width: 'narrow' }, 'Overview'),
      B('timeline', { eyebrow: 'Process', direction: 'horizontal', markers: 'numbers', highlight: 0, steps: [STEP('Discover', 'Research', 'Interviews, survey, analytics'), STEP('Define', 'Synthesis', 'Insights and the core problem'), STEP('Develop', 'Ideation', 'Sketches, flows, prototypes'), STEP('Deliver', 'Validation', 'Testing and handoff')] }, 'Double diamond'),
      B('imageText', { eyebrow: 'Discover', heading: 'How I researched it', body: P('Which methods, how many people, and why those methods fit the question.'), position: 'right', ratio: '1/2' }, 'Discover'),
      BG(B('list', { style: 'icons', showDesc: true, columns: 2, items: [IT('8 interviews', 'With people who use it daily', 'users'), IT('120 survey answers', 'To check the patterns at scale', 'layers'), IT('Analytics', 'Where people drop off', 'target'), IT('Competitor audit', 'What others do, and miss', 'star')] }, 'Research methods'), 'card'),
      B('quote', { text: 'A real line from an interview that captures the pain.', name: 'Participant 3', role: 'Persona: busy freelancer', style: 'large', showAvatar: false }, 'Voice of the user'),
      B('list', { style: 'numbers', showDesc: true, columns: 3, items: [IT('Insight one', 'What you learned and the evidence'), IT('Insight two', 'Another pattern that kept coming up'), IT('Insight three', 'The surprise')] }, 'Key insights'),
      BG(B('text', { eyebrow: 'Define', heading: 'How might we…', body: P('…state the problem as an opportunity, in one sentence.'), width: 'narrow', align: 'center', size: 'large' }, 'How might we'), 'glass'),
      B('gallery', { layout: 'justified', rowHeight: 's' }, 'Develop: sketches & wireframes'),
      B('compare', { beforeLabel: 'Lo-fi', afterLabel: 'Hi-fi' }, 'Lo-fi → hi-fi'),
      B('gif', { playback: 'view', frame: 'device', caption: 'The final flow' }, 'Deliver: prototype'),
      B('stats', { eyebrow: 'Usability testing', items: [{ value: '92%', label: 'task success' }, { value: '81', label: 'SUS score' }, { value: '−40%', label: 'time on task' }], style: 'divided', columns: 3, countUp: true }, 'Testing results'),
      B('list', { style: 'checks', showDesc: false, columns: 2, items: [IT('Ship the onboarding changes'), IT('Measure retention after 30 days'), IT('Test the empty states'), IT('Hand off the component specs')] }, 'Next steps'),
    ],
  },
  {
    id: 'redesign', name: 'Redesign · before & after', icon: 'split', builtIn: true,
    desc: 'Show the old and the new side by side, the problems you found, the key changes one by one and what improved.',
    display: { hero: 'full', heroHeight: 'short' },
    blocks: () => [
      B('text', { eyebrow: 'Context', heading: 'Why it needed a redesign', body: P('What the product was, how old the design was and what kept going wrong.'), width: 'narrow' }, 'Context'),
      B('compare', { beforeLabel: 'Before', afterLabel: 'After', hint: true }, 'Before / after'),
      BG(B('list', { style: 'icons', showDesc: true, columns: 3, items: [IT('Hard to scan', 'Everything had the same weight', 'layers'), IT('Slow to act', 'The main action was three taps away', 'zap'), IT('Off-brand', 'It didn\'t look like the company anymore', 'heart')] }, 'What wasn\'t working'), 'card'),
      B('imageText', { eyebrow: 'Change 1', heading: 'A clear hierarchy', body: P('What you changed and why.'), position: 'left', ratio: '1/2' }, 'Change 1'),
      B('imageText', { eyebrow: 'Change 2', heading: 'Fewer steps', body: P('What you changed and why.'), position: 'right', ratio: '1/2' }, 'Change 2'),
      B('imageText', { eyebrow: 'Change 3', heading: 'A design system', body: P('The components and rules that keep it consistent.'), position: 'left', ratio: '1/2' }, 'Change 3'),
      B('stats', { eyebrow: 'What improved', items: [{ value: '+27%', label: 'conversion' }, { value: '−3', label: 'steps to checkout' }, { value: '60%', label: 'fewer components' }], style: 'glass', columns: 3, countUp: true, color: 'accent' }, 'Impact'),
      B('quote', { text: 'What changed for the client or their users.', name: 'Name Surname', role: 'Role, Company', style: 'line', showAvatar: true }, 'Testimonial'),
    ],
  },
  {
    id: 'brand-guidelines', name: 'Brand guidelines', icon: 'palette', builtIn: true,
    desc: 'A full identity system in the order a brand book uses: positioning, values, logo construction, colour, type, iconography, applications and motion.',
    display: { hero: 'full', heroHeight: 'tall', shade: 30 },
    blocks: () => [
      B('text', { showEyebrow: true, eyebrow: 'Positioning', heading: 'One line the whole brand grows from', body: P('Who it\'s for, what it promises, and how it should feel.'), width: 'narrow', align: 'center', size: 'large' }, 'Positioning'),
      B('list', { style: 'icons', showDesc: true, columns: 3, items: [IT('Value one', 'And what it means in practice', 'star'), IT('Value two', 'And what it means in practice', 'zap'), IT('Value three', 'And what it means in practice', 'heart')] }, 'Values'),
      B('imageText', { eyebrow: 'Logo', heading: 'Construction', body: P('The grid, the idea and the details: how the mark was built.'), position: 'right', ratio: '2/3' }, 'Logo construction'),
      B('image', { width: 'wide', aspect: '16:9', caption: 'Clear space and minimum sizes' }, 'Clear space'),
      B('gallery', { layout: 'grid', columns: 4, phoneColumns: 2, gap: 'tight' }, 'Colour palette'),
      B('imageText', { eyebrow: 'Typography', heading: 'Type that does the talking', body: P('The typefaces, the scale and how they pair.'), position: 'left', ratio: '1/2' }, 'Typography'),
      B('gallery', { layout: 'justified', rowHeight: 's' }, 'Iconography & graphic elements'),
      B('carousel', { eyebrow: 'Applications', size: 'l', shape: 'landscape' }, 'Applications'),
      B('gif', { playback: 'view', frame: 'rounded', caption: 'Logo animation' }, 'Motion'),
      B('spacer', { size: 'm', divider: 'lines', dividerWidth: 'content' }, 'Divider'),
      B('list', { style: 'bullets', showDesc: true, columns: 2, items: [IT('Brand strategy', 'Your name'), IT('Identity & guidelines', 'Your name'), IT('Photography', 'Name'), IT('Client', 'Company')] }, 'Credits'),
    ],
  },
  {
    id: 'campaign', name: 'Marketing campaign', icon: 'zap', builtIn: true,
    desc: 'Brief, audience, the big idea, the key visual, every asset across channels and the campaign\'s results.',
    display: { hero: 'full', heroHeight: 'tall' },
    blocks: () => [
      B('text', { eyebrow: 'The brief', heading: 'What the campaign had to do', body: P('The goal, the audience and the moment it launched into.'), width: 'narrow' }, 'Brief'),
      B('stats', { eyebrow: 'At a glance', items: [{ value: '5', label: 'channels' }, { value: '3 wk', label: 'production' }, { value: '40+', label: 'assets' }], style: 'divided', columns: 3, countUp: false }, 'At a glance'),
      BG(B('text', { eyebrow: 'The big idea', heading: 'The idea in one sentence', body: P('And why it works for this audience.'), width: 'narrow', align: 'center', size: 'large' }, 'Big idea'), 'glass'),
      B('image', { width: 'full', aspect: '16:9' }, 'Key visual'),
      B('carousel', { eyebrow: 'Social', size: 'm', shape: 'portrait' }, 'Social posts'),
      B('video', { source: 'youtube', aspect: '16:9', full: true }, 'Campaign film'),
      B('gallery', { layout: 'justified', rowHeight: 'm' }, 'Print & out-of-home'),
      B('stats', { eyebrow: 'Results', items: [{ value: '2.4M', label: 'impressions' }, { value: '6.8%', label: 'engagement' }, { value: '+31%', label: 'sales in launch week' }], style: 'cards', columns: 3, countUp: true, color: 'accent' }, 'Results'),
      B('quote', { text: 'What the client said about the launch.', name: 'Name Surname', role: 'Marketing lead', style: 'large', showAvatar: false }, 'Client quote'),
    ],
  },
  {
    id: 'design-sprint', name: 'Design sprint (5 days)', icon: 'timeline', builtIn: true,
    desc: 'Map, sketch, decide, prototype, test: the five-day sprint with storyboard, prototype and what the tests showed.',
    display: { hero: 'full', heroHeight: 'short' },
    blocks: () => [
      B('text', { eyebrow: 'The challenge', heading: 'The question we had five days to answer', body: P('The team, the long-term goal and the riskiest assumption.'), width: 'narrow' }, 'Challenge'),
      B('timeline', { eyebrow: 'The week', direction: 'horizontal', markers: 'numbers', highlight: 0, steps: [STEP('Mon', 'Map', 'Goal and target'), STEP('Tue', 'Sketch', 'Solutions on paper'), STEP('Wed', 'Decide', 'Vote and storyboard'), STEP('Thu', 'Prototype', 'Realistic facade'), STEP('Fri', 'Test', 'Five users')] }, 'The week'),
      B('gallery', { layout: 'justified', rowHeight: 's' }, 'Sketches'),
      B('imageText', { eyebrow: 'Decide', heading: 'The storyboard', body: P('The winning idea, frame by frame, and why it won the vote.'), position: 'left', ratio: '2/3' }, 'Storyboard'),
      B('embed', { height: 640 }, 'Prototype'),
      B('list', { style: 'numbers', showDesc: true, columns: 1, items: [IT('4 of 5 understood it at once', 'What they said'), IT('Everyone missed the second step', 'What that told us'), IT('Two asked for the feature we cut', 'Why we added it back')] }, 'What testing showed'),
      B('list', { style: 'checks', showDesc: false, columns: 2, items: [IT('Fix the second step'), IT('Build the MVP'), IT('Plan a follow-up sprint'), IT('Share findings with the team')] }, 'Next steps'),
    ],
  },
  {
    id: 'game', name: 'Game / interactive', icon: 'gamepad-2', builtIn: true,
    desc: 'Concept, gameplay video, mechanics, art direction, a dev log and a playable embed.',
    display: { hero: 'full', heroHeight: 'tall' },
    blocks: () => [
      B('text', { eyebrow: 'Concept', heading: 'The idea in one line', body: P('The pitch, the inspiration and who it\'s for.'), width: 'narrow', size: 'large' }, 'Concept'),
      B('video', { source: 'upload', aspect: '16:9', full: true, autoplay: true, loop: true, controls: false }, 'Gameplay'),
      B('list', { style: 'icons', showDesc: true, columns: 3, items: [IT('Core loop', 'What the player does every few seconds', 'zap'), IT('Progression', 'What keeps them playing', 'star'), IT('Twist', 'The mechanic nobody expects', 'sparkles')] }, 'Mechanics'),
      B('gallery', { layout: 'justified', rowHeight: 'm' }, 'Art direction'),
      B('gif', { playback: 'view', frame: 'rounded', caption: 'Moment-to-moment feel' }, 'Interaction'),
      B('timeline', { eyebrow: 'Dev log', direction: 'vertical', markers: 'dots', highlight: 0, steps: [STEP('Week 1', 'Prototype', 'Grey boxes and the core loop'), STEP('Week 3', 'Art pass', 'The look comes together'), STEP('Week 5', 'Playtests', 'What players struggled with'), STEP('Week 6', 'Release', 'Polish and launch')] }, 'Dev log'),
      B('stats', { eyebrow: 'Reception', items: [{ value: '12k', label: 'players' }, { value: '18 min', label: 'average session' }, { value: '4.6', label: 'rating' }], style: 'glass', columns: 3, countUp: true }, 'Reception'),
      B('embed', { height: 600, fullscreen: true }, 'Play it'),
    ],
  },
  {
    id: 'editorial', name: 'Editorial showcase', icon: 'images', builtIn: true,
    desc: 'The Behance-style long scroll: big full-width visuals, short captions, a process note and credits at the end.',
    display: { hero: 'full', heroHeight: 'tall', shade: 20 },
    blocks: () => [
      B('text', { showEyebrow: false, level: 'none', heading: '', body: P('Two lines: what this is and the feeling you were after.'), width: 'narrow', align: 'center', size: 'large' }, 'Intro'),
      B('image', { width: 'full', aspect: 'original' }, 'Opening visual'),
      B('image', { width: 'wide', aspect: 'original' }, 'Detail'),
      B('text', { eyebrow: 'Process', heading: 'Notes from the making', body: P('A short paragraph about the craft: tools, references, a decision that mattered.'), width: 'wide', columns: 2 }, 'Process notes'),
      B('gallery', { layout: 'justified', rowHeight: 'l', gap: 'tight' }, 'Series'),
      B('gif', { playback: 'view', frame: 'none', full: true }, 'In motion'),
      B('carousel', { eyebrow: '', size: 'full', shape: 'original' }, 'More'),
      B('spacer', { size: 'l', divider: 'line', dividerWidth: 'short' }, 'Divider'),
      B('list', { style: 'bullets', showDesc: true, columns: 2, items: [IT('Design', 'Your name'), IT('Client', 'Company'), IT('Year', '2026'), IT('Tools', 'Figma, Blender')] }, 'Credits'),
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
