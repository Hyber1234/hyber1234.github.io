/**
 * Projects panel. Clicking the Projects card (or the header "Projects" link) grows the card
 * up into a full-width banner right under the header — the header itself stays put — and
 * the project cards rise in below it. Close: Esc, browser back, the header "Projects" link
 * again, or the logo. Each project card links to its own page (/projects/<slug>/).
 */
const EASE = 'cubic-bezier(0.65, 0, 0.25, 1)';
const DUR = 700;

export function initProjectsPanel() {
  const panel = document.querySelector<HTMLElement>('.projects');
  const card = document.querySelector<HTMLElement>('.nav-card.area-proj');
  const header = document.querySelector<HTMLElement>('.header');
  if (!panel || !card || !header) return;
  const banner = panel.querySelector<HTMLElement>('.projects__banner')!;
  const img = banner.querySelector<HTMLImageElement>('img')!;
  const cover = card.querySelector<HTMLElement>('.nav-card__cover');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dur = reduce ? 1 : DUR;

  let open = false;
  let anims: Animation[] = [];

  // panel starts one gap below the header
  const setTop = () => {
    const gap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gap')) || 16;
    panel.style.setProperty('--proj-top', `${header.getBoundingClientRect().bottom + gap}px`);
  };
  type Box = { left: number; top: number; width: number; height: number };
  const geometry = () => {
    setTop();
    const p = panel.getBoundingClientRect();
    const c = card.getBoundingClientRect();
    const from: Box = { left: c.left - p.left, top: c.top - p.top, width: c.width, height: c.height };
    const bh = parseFloat(getComputedStyle(panel).getPropertyValue('--banner-h')) || banner.offsetHeight || 240;
    // --banner-h is a clamp(): measure what it resolves to
    const probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;visibility:hidden;height:var(--banner-h)';
    panel.append(probe);
    const h = probe.offsetHeight || bh;
    probe.remove();
    const to: Box = { left: 0, top: 0, width: p.width, height: h };
    return { from, to };
  };
  const px = (b: Box) => ({ left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px` });
  const place = () => { if (open) Object.assign(banner.style, px(geometry().to)); };
  window.addEventListener('resize', place);
  const cardTransform = () => (cover ? getComputedStyle(cover).transform : 'none');

  const show = () => {
    if (open || !document.documentElement.classList.contains('revealed')) return;
    open = true;
    anims.forEach((a) => a.cancel());
    const g = geometry();
    Object.assign(banner.style, px(g.to));
    panel.classList.add('is-animating');
    panel.removeAttribute('inert');
    panel.setAttribute('aria-hidden', 'false');
    card.style.visibility = 'hidden';
    anims = [
      banner.animate([px(g.from), px(g.to)], { duration: dur, easing: EASE }),
      img.animate([{ transform: cardTransform() }, { transform: 'none' }], { duration: dur, easing: EASE }),
    ];
    void panel.offsetWidth;
    panel.classList.add('is-open');
    anims[0].finished.then(() => panel.classList.remove('is-animating')).catch(() => {});
  };

  const hide = (fromHistory = false) => {
    if (!open) return;
    open = false;
    panel.classList.remove('is-open');
    panel.classList.add('is-animating');
    panel.setAttribute('inert', '');
    panel.setAttribute('aria-hidden', 'true');
    anims.forEach((a) => a.cancel());
    const g = geometry();
    const delay = reduce ? 0 : 120;
    anims = [
      banner.animate([px(g.to), px(g.from)], { duration: dur, easing: EASE, delay, fill: 'forwards' }),
      img.animate([{ transform: 'none' }, { transform: cardTransform() }], { duration: dur, easing: EASE, delay, fill: 'forwards' }),
    ];
    anims[0].finished.then(() => {
      card.style.visibility = '';
      panel.classList.remove('is-animating');
      anims.forEach((a) => a.cancel());
      anims = [];
    }).catch(() => {});
    if (!fromHistory && location.hash === '#projects') {
      if (history.state?.projects) history.back();
      else history.replaceState(null, '', location.pathname + location.search);
    }
  };

  document.querySelectorAll<HTMLAnchorElement>('a[href="#projects"]').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      if (open) { hide(); return; } // the header link toggles
      if (location.hash === '#projects') history.replaceState(null, '', location.pathname + location.search);
      history.pushState({ projects: true }, '', '#projects');
      show();
    });
  });
  document.querySelector('.header__logo')?.addEventListener('click', () => hide());
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  window.addEventListener('popstate', () => {
    if (location.hash === '#projects') { if (!open) show(); } else hide(true);
  });
  // arriving on /#projects (e.g. back from a project page): open once the page is revealed
  if (location.hash === '#projects') {
    const html = document.documentElement;
    const tryOpen = () => { if (html.classList.contains('revealed')) { mo.disconnect(); show(); } };
    const mo = new MutationObserver(tryOpen);
    mo.observe(html, { attributes: true, attributeFilter: ['class'] });
    tryOpen();
  }
}
