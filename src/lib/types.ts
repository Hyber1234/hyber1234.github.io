/**
 * Content model shared by the public site (build time + preview) and the CMS (/admin).
 * The source of truth is src/content/site.json and src/content/projects.json in the repo;
 * the CMS edits them and publishes by committing to GitHub, which rebuilds the site.
 */

export type Space = 's' | 'm' | 'l';
export interface BlockCommon {
  name: string;
  anchor: string;
  bg: 'none' | 'card' | 'glass' | 'accent';
  above: Space;
  below: Space;
  entrance: 'wave' | 'fade' | 'none';
  show: 'all' | 'desktop' | 'phone';
  hidden: boolean;
  /** how wide the block's content may get (unset = the block's own default) */
  width?: 'auto' | 'narrow' | 'wide' | 'full';
  /** where narrower content sits in the column (unset = centre) */
  place?: 'left' | 'center' | 'right';
}

export interface MediaRef { src: string; alt?: string; caption?: string }

export type Block =
  | ({ type: 'text' } & TextBlock)
  | ({ type: 'quote' } & QuoteBlock)
  | ({ type: 'list' } & ListBlock)
  | ({ type: 'image' } & ImageBlock)
  | ({ type: 'imageText' } & ImageTextBlock)
  | ({ type: 'carousel' } & CarouselBlock)
  | ({ type: 'gallery' } & GalleryBlock)
  | ({ type: 'gif' } & GifBlock)
  | ({ type: 'video' } & VideoBlock)
  | ({ type: 'compare' } & CompareBlock)
  | ({ type: 'timeline' } & TimelineBlock)
  | ({ type: 'stats' } & StatsBlock)
  | ({ type: 'embed' } & EmbedBlock)
  | ({ type: 'html' } & HtmlBlock)
  | ({ type: 'spacer' } & SpacerBlock);
export type BlockType = Block['type'];

interface Base { id: string; common: BlockCommon; /** settings only phones get (< 640px), path → value: see lib/phone.ts */ phoneLook?: Record<string, unknown> }
export interface TextBlock extends Base { eyebrow: string; showEyebrow: boolean; heading: string; level: 'h2' | 'h3' | 'none'; body: string; width: 'narrow' | 'wide' | 'full'; align: 'left' | 'center' | 'right'; columns: 1 | 2; size: 'body' | 'large' }
export interface QuoteBlock extends Base { text: string; name: string; role: string; avatar: string; style: 'line' | 'large' | 'card'; showAvatar: boolean; marks: boolean; /** fine tuning; unset values follow the style */ look?: QuoteLook }
/** sizes in px, `line` = line height, `tracking` = letter spacing in % of the text size (see lib/quote.ts) */
export interface QuoteLook { /** 'heading' / 'body' = the site's fonts, else a family from FONTS */ font?: string; weight?: 400 | 500 | 600 | 700; color?: 'white' | 'muted' | 'accent'; size?: number; line?: number; tracking?: number; width?: number; align?: 'left' | 'center' | 'right'; gap?: number; nameSize?: number; roleSize?: number; nameGap?: number; avatar?: number; avatarGap?: number; pad?: number }
export interface ListBlock extends Base { style: 'bullets' | 'numbers' | 'checks' | 'icons'; items: { title: string; desc: string; icon: string }[]; showDesc: boolean; columns: 1 | 2 | 3; marker: 'accent' | 'white' | 'muted'; stagger: boolean }
export interface ImageBlock extends Base { src: string; alt: string; width: 'inset' | 'wide' | 'full'; aspect: 'original' | 'true' | '16:9' | '4:3' | '1:1'; focus: string; caption: string; zoom: boolean; parallax: boolean }
export interface ImageTextBlock extends Base { media: { kind: 'image' | 'gif' | 'video' | 'embed'; src: string; poster: string }; position: 'left' | 'right' | 'top' | /** phones only: text first */ 'bottom'; ratio: '1/3' | '1/2' | '2/3'; valign: 'top' | 'center' | 'bottom'; eyebrow: string; heading: string; body: string; stack: boolean }
export interface CarouselBlock extends Base { eyebrow: string; slides: MediaRef[]; size: 's' | 'm' | 'l' | 'full'; shape: 'original' | 'true' | 'landscape' | 'square' | 'portrait'; autoplay: boolean; speed: number; arrows: boolean; dots: boolean; loop: boolean }
export interface GalleryBlock extends Base { images: MediaRef[]; layout: 'mosaic' | 'justified' | 'grid' | 'masonry'; columns: 2 | 3 | 4; phoneColumns: 1 | 2 | 3; gap: 'tight' | 'normal' | 'loose'; lightbox: boolean; /** justified: target row height */ rowHeight?: 's' | 'm' | 'l' }
export interface GifBlock extends Base { src: string; poster: string; playback: 'always' | 'hover' | 'view'; speed: number; frame: 'none' | 'rounded' | 'device'; caption: string; /** unset/'fit' = fill the block width */ aspect?: 'fit' | 'true' | '16:9' | '4:3' | '1:1' | '9:16'; /** fill the content width, height from the aspect ratio */ full?: boolean }
export interface VideoBlock extends Base { source: 'upload' | 'youtube' | 'vimeo'; url: string; poster: string; aspect: 'true' | '16:9' | '4:3' | '1:1' | '9:16'; autoplay: boolean; loop: boolean; controls: boolean; /** fill the content width, height from the aspect ratio */ full?: boolean }
export interface CompareBlock extends Base { before: string; after: string; beforeLabel: string; afterLabel: string; start: number; direction: 'x' | 'y'; hint: boolean }
export interface TimelineBlock extends Base { eyebrow: string; steps: { label: string; title: string; text: string; image: string }[]; direction: 'horizontal' | 'vertical'; markers: 'dots' | 'numbers' | 'icons'; highlight: number; stepImages: boolean; drawLine: boolean }
export interface StatsBlock extends Base { eyebrow: string; items: { value: string; label: string }[]; style: 'cards' | 'glass' | 'plain' | 'divided'; columns: /** phones only */ 1 | 2 | 3 | 4; countUp: boolean; color: 'white' | 'accent' }
export interface EmbedBlock extends Base { url: string; height: number; lazy: boolean; poster: string; fullscreen: boolean }
/** an uploaded .html file shown at a set page size, scaled to the content width.
 *  width × height = the size on desktops; `tablet` / `phone` = the size on those devices
 *  (no `tablet` = same as desktop; phones only show it when `phoneOn`). `responsive` = the page
 *  adapts to its width, so in focus view visitors may drag the window narrower. */
export interface HtmlBlock extends Base { src: string; width: number; height: number; tablet?: { w: number; h: number } | null; phone?: { w: number; h: number } | null; phoneOn?: boolean; responsive?: boolean }
export interface SpacerBlock extends Base { size: 's' | 'm' | 'l' | 'xl'; divider: 'none' | 'line' | 'dots' | 'lines'; dividerWidth: 'short' | 'content' | 'full'; phoneSmaller: boolean }

export interface ProjectDisplay {
  /** background colours while this project is open (5, darkest → lightest); unset = the site's */
  bg?: string[];
  hero: 'full' | 'split' | 'text';
  /** banner height on desktop (≥1100px); also the fallback for the two below */
  heroHeight: 'short' | 'tall' | 'full';
  /** banner height on tablets (640–1099px); unset = heroHeight */
  heroHeightTablet?: 'short' | 'tall' | 'full';
  /** banner height on phones (≤639px); unset = heroHeight */
  heroHeightPhone?: 'short' | 'tall' | 'full';
  shade: number;
  showYear: boolean;
  showTags: boolean;
  showStatement: boolean;
  cardYear: boolean;
  sections: { overview: boolean; facts: boolean; live: boolean; next: boolean };
  /** overview card: width of the body text in px. Applies wherever it fits; narrower screens use their full width. Unset = 60 characters */
  bodyWidth?: number;
  /** overview card background; unset = glass */
  overviewBg?: 'none' | 'card' | 'glass' | 'accent';
  /** settings only phones get (< 640px), path → value: see lib/phone.ts */
  phoneLook?: Record<string, unknown>;
  next: string; // 'auto' or a slug
  nextStyle: 'image' | 'text';
}
export interface ProjectSeo { title: string; description: string; noindex: boolean; shareTitle: string; shareText: string; shareImage: string }
export interface Project {
  slug: string;
  title: string;
  year: string;
  status: 'published' | 'draft';
  homeCover: boolean;
  cover: string;
  coverFocus: string;
  tags: string[];
  statement: string;
  body: string;
  role: string;
  services: string;
  live: { label: string; href: string } | null;
  display: ProjectDisplay;
  seo: ProjectSeo;
  blocks: Block[];
  updated: string;
  /** planning notes around the previews in the page builder. Never part of the site: kept in
   *  cms/notes.json (outside src/content and public) and split off projects.json when publishing */
  notes?: LabItem[];
  /** small brand mark shown beside the title on the project card (optional) */
  logo?: string;
  /** short muted loop that replaces the cover on hover (desktop only) */
  hoverVideo?: string;
  /** where the mark sits relative to the title: beside it (default) or above it */
  logoPosition?: LogoPosition;
  logoSize?: LogoSize;
}
export type LogoPosition = 'left' | 'top';
export type LogoSize = 's' | 'm' | 'l';

export interface SocialLink { platform: string; href: string; visible: boolean }
/** a reusable page layout: a set of blocks (plus optional hero settings) a project can start from */
export interface ProjectTemplate { id: string; name: string; desc: string; blocks: Block[]; display?: Partial<Pick<ProjectDisplay, 'hero' | 'heroHeight' | 'shade'>>; created: string }

export interface Site {
  meta: { title: string; description: string; shareImage: string; favicon: string; url: string };
  hero: { eyebrow: string; line1: string; line2: string; scatter: boolean; fitOneLine: boolean };
  home: { aboutImage: string; aboutFocus: string; aboutTitle: string; projectsTitle: string; projectsCover: string; mockups: string[]; carouselSpeed: number; survival: boolean; /** world-record server for survival mode (worker/ in the repo); empty = no record */ recordApi?: string };
  about: { intro: string; name: string; lead: string; body: string; facts: { label: string; value: string }[]; skills: string[]; photo: string; resume: string; resumeLabel: string; contactLabel: string };
  contact: { email: string; showCopy: boolean; mailto: boolean };
  socials: SocialLink[];
  linesBar: boolean;
  projectsPage: { eyebrow: string; title: string; layout: 'grid' | 'catalogue'; fields: { year: boolean; title: boolean; tags: boolean; statement: boolean }; hover: 'tilt' | 'glow' | 'none'; order: 'manual' | 'newest' };
  appearance: {
    accent: string; palette: string[]; speed: number; grain: number; opacity: number; halftone: boolean;
    glassStrength: number; frost: number; refraction: number; headingFont: string; bodyFont: string;
    intro: boolean; wave: boolean; cursor: boolean; gameSounds: boolean; quality: 'auto' | 'high' | 'low';
  };
  media: Record<string, { alt?: string; focus?: string }>;
  /** templates saved from the CMS (the built-in ones live in src/admin/templates.ts) */
  templates?: ProjectTemplate[];
}

export const SOCIAL_PLATFORMS: Record<string, { label: string; icon: string; host: string }> = {
  linkedin: { label: 'LinkedIn', icon: 'linkedin-logo', host: 'linkedin.com' },
  behance: { label: 'Behance', icon: 'behance-logo', host: 'behance.net' },
  instagram: { label: 'Instagram', icon: 'instagram-logo', host: 'instagram.com' },
  dribbble: { label: 'Dribbble', icon: 'dribbble-logo', host: 'dribbble.com' },
  github: { label: 'GitHub', icon: 'github-logo', host: 'github.com' },
  x: { label: 'X', icon: 'x-logo', host: 'x.com' },
  youtube: { label: 'YouTube', icon: 'youtube-logo', host: 'youtube.com' },
  tiktok: { label: 'TikTok', icon: 'tiktok-logo', host: 'tiktok.com' },
  figma: { label: 'Figma', icon: 'figma-logo', host: 'figma.com' },
  medium: { label: 'Medium', icon: 'medium-logo', host: 'medium.com' },
};

export const FONTS = {
  heading: ['Syne', 'Poppins', 'Space Grotesk', 'Unbounded', 'Bricolage Grotesque', 'Instrument Serif', 'Inter Tight'],
  body: ['Inter Tight', 'Poppins', 'Inter', 'Manrope', 'DM Sans', 'Instrument Sans', 'IBM Plex Sans'],
  /** CMS interface only (stored per browser, never published) */
  cms: ['Inter Tight', 'Poppins', 'Inter', 'Manrope', 'DM Sans'],
};

/* ---------- Lab: a free canvas of experiments (src/content/lab.json) ---------- */
/** 'note' (a sticky note) is only used on the CMS planning boards */
export type LabKind = 'note' | 'frame' | 'image' | 'video' | 'text' | 'rect' | 'ellipse' | 'line' | 'arrow';
/** one thing on the Lab canvas, in canvas pixels. Lines / arrows run from (x, y) to (x + w, y + h). */
export interface LabItem {
  id: string; kind: LabKind; x: number; y: number; w: number; h: number;
  name?: string; // frames: the section name
  src?: string; thumb?: string; poster?: string; alt?: string; fit?: 'cover' | 'contain';
  text?: string; size?: number; weight?: 400 | 500 | 600 | 700; font?: 'display' | 'ui' | 'mono'; color?: string; align?: 'left' | 'center' | 'right' | 'justify';
  /** text, Figma-style: italic, letter spacing (% of the size), line height (% of the size; unset = auto),
      case, decoration, vertical alignment in a fixed box, and how the box sizes itself */
  italic?: boolean; tracking?: number; leading?: number; textCase?: 'upper' | 'lower' | 'title'; deco?: 'underline' | 'strike';
  valign?: 'top' | 'middle' | 'bottom'; sizing?: 'auto-w' | 'auto-h' | 'fixed';
  /** keep the width/height ratio while resizing (Figma's "constrain proportions") */
  lockRatio?: boolean;
  fill?: string; stroke?: string; strokeW?: number; radius?: number; opacity?: number;
}
export interface Lab { updated: string; items: LabItem[] }

