/**
 * Project view (view "project"), driven by router.ts. One <article> per project lives in
 * a fixed container under the header; the open one scrolls inside it.
 *  open('card', slug, card): from the Projects panel — the card's photo flies into the hero.
 *  open('fade', slug):       from anywhere else — fades/rises in.
 *  swap(slug):               project → project (Next project) — crossfade, back to the top.
 *  close('fade'):            fades out.
 */
import type { Mode, ViewController } from './router';

const EASE = 'cubic-bezier(0.65, 0, 0.25, 1)';

export interface ProjectViewController extends ViewController {
  openProject(slug: string, mode: Mode | 'card', from?: HTMLElement | null): void;
  current(): string | null;
}

export function createProjectView(): ProjectViewController | null {
  const view = document.querySelector<HTMLElement>('.pview');
  const scroller = view?.querySelector<HTMLElement>('.pview__scroll');
  if (!view || !scroller) return null;
  const articles = Array.from(view.querySelectorAll<HTMLElement>('.pp'));
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let slug: string | null = articles.find((a) => !a.hidden)?.dataset.slug ?? null;
  let open = view.classList.contains('is-active');

  // sections rise in as they scroll into view (inside the view's own scroller)
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
  }, { root: scroller, threshold: 0.08 });
  const arm = (a: HTMLElement) => {
    a.querySelectorAll<HTMLElement>('.pp-reveal').forEach((el) => { el.classList.remove('is-in'); io.observe(el); });
  };
  const activate = (s: string) => {
    for (const a of articles) a.hidden = a.dataset.slug !== s;
    slug = s;
    scroller.scrollTop = 0;
    const a = articles.find((x) => x.dataset.slug === s);
    if (a) {
      a.querySelectorAll<HTMLImageElement>('img[loading="lazy"]').forEach((i) => { i.loading = 'eager'; });
      arm(a);
    }
    return a;
  };
  if (open && slug) { const a = activate(slug); a?.querySelectorAll('.pp-reveal').forEach((el) => el.classList.add('is-in')); }

  const show = (s: string, mode: Mode | 'card', from?: HTMLElement | null) => {
    view.classList.remove('view-fade-out');
    view.removeAttribute('inert');
    view.setAttribute('aria-hidden', 'false');
    if (open && slug && slug !== s) return swap(s);
    open = true;
    const a = activate(s);
    view.classList.add('is-active');
    const hero = a?.querySelector<HTMLElement>('.pp-hero');
    const src = from?.querySelector<HTMLImageElement>('img');
    if (mode === 'card' && hero && src && !reduce) {
      // hand-off: the card photo flies into the hero
      hero.style.transition = 'none'; // land exactly: no rise on the hero itself
      hero.classList.add('is-in');
      void hero.offsetWidth;
      requestAnimationFrame(() => { hero.style.transition = ''; });
      const heroImg = hero.querySelector<HTMLImageElement>('.pp-hero__img');
      const r0 = src.closest<HTMLElement>('.pcard')!.getBoundingClientRect();
      const r1 = hero.getBoundingClientRect();
      const clone = document.createElement('img');
      clone.className = 'view-clone';
      clone.src = src.currentSrc || src.src;
      Object.assign(clone.style, { left: `${r0.left}px`, top: `${r0.top}px`, width: `${r0.width}px`, height: `${r0.height}px` });
      document.body.append(clone);
      if (heroImg) heroImg.style.opacity = '0';
      hero.querySelector<HTMLElement>('.pp-hero__shade')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: 350, easing: 'ease', fill: 'backwards' });
      clone.animate([
        { left: `${r0.left}px`, top: `${r0.top}px`, width: `${r0.width}px`, height: `${r0.height}px` },
        { left: `${r1.left}px`, top: `${r1.top}px`, width: `${r1.width}px`, height: `${r1.height}px` },
      ], { duration: 650, easing: EASE }).finished.then(() => {
        if (heroImg) heroImg.style.opacity = '';
        clone.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120 }).finished.then(() => clone.remove());
      }).catch(() => clone.remove());
    } else {
      view.classList.add('view-fade-in');
      setTimeout(() => view.classList.remove('view-fade-in'), 520);
    }
  };

  const swap = (s: string) => {
    const old = articles.find((a) => a.dataset.slug === slug);
    if (!old || reduce) { activate(s); return; }
    old.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(-10px)' }], { duration: 240, easing: 'ease', fill: 'forwards' })
      .finished.then(() => {
        old.getAnimations().forEach((x) => x.cancel());
        const a = activate(s);
        a?.animate([{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], { duration: 500, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
      }).catch(() => {});
  };

  const hide = () => {
    if (!open) return;
    open = false;
    view.setAttribute('inert', '');
    view.setAttribute('aria-hidden', 'true');
    view.classList.remove('view-fade-in');
    view.classList.add('view-fade-out');
    setTimeout(() => {
      if (open) return;
      view.classList.remove('is-active', 'view-fade-out');
    }, 300);
  };

  return {
    open: () => { if (slug) show(slug, 'fade'); },
    close: hide,
    isOpen: () => open,
    openProject: show,
    current: () => slug,
  };
}
