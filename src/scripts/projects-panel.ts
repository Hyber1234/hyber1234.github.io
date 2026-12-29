/**
 * Projects panel (view "projects"), driven by router.ts. Sits under the header (which
 * stays put), over the live shader — no backdrop.
 *  open('flip'):  from home — the Projects card grows up into the banner; cards rise in.
 *  open('fade'):  from another view — the panel fades/rises in, already laid out.
 *  close('flip'): back to home — the banner shrinks back onto the card.
 *  close('fade'): to another view (e.g. a project) — fades out.
 */
import type { Mode, ViewController } from './router';
import { playWave, resetWave } from './text';
import { foldWith } from './nav-fold';

export interface ProjectsPanelController extends ViewController {
  /** laid out and open, but its content held back (a photo is about to land in a card) */
  stage(): void;
  /** the photo has landed on `card`: show it, then bring in everything else */
  reveal(card: HTMLElement): void;
  cardFor(slug: string): HTMLElement | null;
}

const EASE = 'cubic-bezier(0.65, 0, 0.25, 1)';
const DUR = 700;

export function createProjectsPanel(): ProjectsPanelController | null {
  const panel = document.querySelector<HTMLElement>('.projects');
  const card = document.querySelector<HTMLElement>('.nav-card.area-proj');
  if (!panel || !card) return null;
  const banner = panel.querySelector<HTMLElement>('.projects__banner')!;
  // phones: banner and cards scroll together in here, and the header folds away while they do
  const scroll = panel.querySelector<HTMLElement>('.projects__scroll')!;
  const PHONE = '(max-width: 639px)';
  const phone = matchMedia(PHONE);
  foldWith({ frame: panel, scroller: scroll, view: 'projects', media: PHONE, live: () => panel.classList.contains('is-open') && !panel.classList.contains('is-staging') });
  const img = banner.querySelector<HTMLImageElement>('img')!;
  const cover = card.querySelector<HTMLElement>('.nav-card__cover');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dur = reduce ? 1 : DUR;
  const cardTransform = () => (cover ? getComputedStyle(cover).transform : 'none');

  let open = false;
  let anims: Animation[] = [];
  // decode the banner + card photos in idle time (otherwise the first open decodes them mid-animation)
  const idle = (cb: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(cb, { timeout: 5000 }) : setTimeout(cb, 1500));
  idle(() => panel.querySelectorAll<HTMLImageElement>('img').forEach((i) => { i.loading = 'eager'; i.decode().catch(() => {}); }));
  type Box = { left: number; top: number; width: number; height: number };

  // --banner-h is a clamp(): measure what it resolves to
  const bannerH = () => {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;visibility:hidden;height:var(--banner-h)';
    panel.append(probe);
    const h = probe.offsetHeight || 240;
    probe.remove();
    return h;
  };
  const geometry = () => {
    const p = (phone.matches ? scroll : panel).getBoundingClientRect();
    const c = card.getBoundingClientRect();
    const from: Box = { left: c.left - p.left, top: c.top - p.top + (phone.matches ? scroll.scrollTop : 0), width: c.width, height: c.height };
    const to: Box = { left: 0, top: phone.matches ? parseFloat(getComputedStyle(scroll).paddingTop) : 0, width: p.width, height: bannerH() };
    return { from, to };
  };
  const px = (b: Box) => ({ left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px` });
  const place = (to: Box) => Object.assign(banner.style, px(to), phone.matches ? { top: 'calc(var(--view-top) - var(--pad))' } : {});
  window.addEventListener('resize', () => { if (open) place(geometry().to); });
  const settle = () => { anims.forEach((a) => a.cancel()); anims = []; };

  const show = (mode: Mode) => {
    if (open) return;
    open = true;
    settle();
    panel.classList.remove('view-fade-out');
    panel.classList.add('is-animating'); // rendered again (content-visibility) before measuring
    // the card may be cycling covers: the banner grows from whichever one it shows now
    if (card.dataset.covers && cover instanceof HTMLImageElement) {
      if (cover.srcset) img.srcset = cover.srcset; else img.removeAttribute('srcset');
      img.src = cover.src;
      img.style.objectPosition = cover.style.objectPosition;
    }
    if (mode === 'flip') scroll.scrollTop = 0; // the banner lands at the top
    const g = geometry();
    place(g.to);
    panel.removeAttribute('inert');
    panel.setAttribute('aria-hidden', 'false');
    if (mode === 'flip') {
      card.style.visibility = 'hidden';
      anims = [
        banner.animate([px(g.from), px(g.to)], { duration: dur, easing: EASE }),
        img.animate([{ transform: cardTransform() }, { transform: 'none' }], { duration: dur, easing: EASE }),
      ];
    } else {
      panel.classList.add('view-fade-in');
    }
    void panel.offsetWidth;
    panel.classList.add('is-open');
    playWave(panel, mode === 'flip' ? 0.35 : 0.15);
    const done = () => panel.classList.remove('is-animating', 'view-fade-in');
    if (mode === 'flip') anims[0].finished.then(done).catch(() => {});
    else setTimeout(done, 520);
  };

  const hide = (mode: Mode) => {
    if (!open) return;
    open = false;
    panel.classList.remove('is-open', 'view-fade-in');
    panel.classList.add('is-animating');
    panel.setAttribute('inert', '');
    panel.setAttribute('aria-hidden', 'true');
    settle();
    const end = () => {
      card.style.visibility = '';
      panel.classList.remove('is-animating', 'view-fade-out', 'is-staging');
      resetWave(panel);
      settle();
    };
    if (mode === 'flip') {
      const g = geometry();
      // scrolled out of sight (phones): it comes back in from just above the frame
      if (phone.matches) g.to.top = Math.max(g.to.top, scroll.scrollTop + g.to.top - g.to.height);
      const delay = reduce ? 0 : 120;
      anims = [
        banner.animate([px(g.to), px(g.from)], { duration: dur, easing: EASE, delay, fill: 'forwards' }),
        img.animate([{ transform: 'none' }, { transform: cardTransform() }], { duration: dur, easing: EASE, delay, fill: 'forwards' }),
      ];
      anims[0].finished.then(end).catch(() => {});
    } else {
      panel.classList.add('view-fade-out');
      setTimeout(() => { if (!open) end(); }, 300);
    }
  };

  const stage = () => {
    if (open) return;
    open = true;
    settle();
    panel.classList.remove('view-fade-out', 'view-fade-in');
    panel.classList.add('is-staging', 'is-open');
    place(geometry().to);
    panel.removeAttribute('inert');
    panel.setAttribute('aria-hidden', 'false');
  };
  const reveal = (target: HTMLElement) => {
    target.classList.add('is-target'); // the landed card is simply there
    void panel.offsetWidth;
    panel.classList.remove('is-staging');
    playWave(panel, 0.2);
    setTimeout(() => target.classList.remove('is-target'), 1200);
  };
  const cardFor = (slug: string) => panel.querySelector<HTMLElement>(`.pcard[href="/projects/${slug}/"]`);

  return { open: show, close: hide, isOpen: () => open, stage, reveal, cardFor };
}
