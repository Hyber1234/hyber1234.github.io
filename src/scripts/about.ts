/**
 * About me panel. Clicking the About card (or the header "About" link) expands the card to
 * fill the screen: the photo travels from the card's exact spot to the panel's left side
 * (top on phones) while the panel grows out of the card's outline; then the text slides
 * in from the right. Close (button, Esc, browser back) plays it in reverse.
 */
const EASE = 'cubic-bezier(0.65, 0, 0.25, 1)';
const DUR = 700; // ms for the expand / collapse

import { playBlip } from './audio';
import { splitLetters } from './intro';

export function initAbout() {
  // text rises in letter by letter, like the page's own intro
  document.querySelectorAll<HTMLElement>('.about__eyebrow, .about__title, .about__lead, .about__body, .about__facts dt, .about__facts dd')
    .forEach(splitLetters);
  // skill tags: an 8-bit note that climbs the scale with every hover
  document.querySelectorAll<HTMLElement>('.about__skills li').forEach((li) => {
    li.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') playBlip(); });
  });

  const panel = document.querySelector<HTMLElement>('.about');
  const card = document.querySelector<HTMLElement>('.nav-card.area-about');
  if (!panel || !card) return;
  const bg = panel.querySelector<HTMLElement>('.about__bg')!;
  const photo = panel.querySelector<HTMLElement>('.about__photo')!;
  const close = panel.querySelector<HTMLButtonElement>('.about__close')!;
  const img = photo.querySelector<HTMLImageElement>('img')!;
  const cover = card.querySelector<HTMLElement>('.nav-card__cover');
  const restPos = () => getComputedStyle(img).objectPosition; // panel crop
  const cardPos = () => (cover ? getComputedStyle(cover).objectPosition : 'center bottom');
  // the card photo's current 3D tilt/zoom (from the hover effect), so the hand-off is exact
  const cardTransform = () => (cover ? getComputedStyle(cover).transform : 'none');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dur = reduce ? 1 : DUR;

  const R = () => parseFloat(getComputedStyle(bg).borderTopLeftRadius) || 22;
  let open = false;
  let returnFocus: HTMLElement | null = null;
  let anims: Animation[] = [];

  // the card's box relative to the panel, and the photo's resting box inside the panel
  const geometry = () => {
    const p = panel.getBoundingClientRect();
    // the card's photo area: inside its 1px border, which the photo doesn't cover
    const c = card.getBoundingClientRect();
    const from = { left: c.left - p.left + card.clientLeft, top: c.top - p.top + card.clientTop, width: card.clientWidth, height: card.clientHeight };
    const stacked = getComputedStyle(panel).gridTemplateRows.split(' ').length > 1;
    const to = stacked
      ? { left: 0, top: 0, width: p.width, height: p.height * 0.42 }
      : { left: 0, top: 0, width: p.width * (0.9 / 2), height: p.height };
    const clip = `inset(${from.top}px ${p.width - from.left - from.width}px ${p.height - from.top - from.height}px ${from.left}px round ${R()}px)`;
    return { from, to, clip };
  };
  const px = (b: { left: number; top: number; width: number; height: number }) => ({
    left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px`,
  });
  const place = () => { if (open) Object.assign(photo.style, px(geometry().to)); };
  window.addEventListener('resize', place);

  const show = () => {
    if (open || !document.documentElement.classList.contains('revealed')) return;
    open = true;
    returnFocus = document.activeElement as HTMLElement | null;
    anims.forEach((a) => a.cancel());
    const g = geometry();
    Object.assign(photo.style, px(g.to));
    panel.classList.add('is-animating');
    panel.removeAttribute('inert');
    panel.setAttribute('aria-hidden', 'false');
    card.style.visibility = 'hidden';
    const pos = restPos();
    anims = [
      photo.animate([px(g.from), px(g.to)], { duration: dur, easing: EASE }),
      img.animate([{ objectPosition: cardPos(), transform: cardTransform() }, { objectPosition: pos, transform: 'none' }], { duration: dur, easing: EASE }),
      bg.animate([{ clipPath: g.clip, opacity: 0.6 }, { clipPath: `inset(0px 0px 0px 0px round ${R()}px)`, opacity: 1 }], { duration: dur, easing: EASE }),
    ];
    // text starts coming in while the panel is still settling (CSS delays)
    void panel.offsetWidth; // commit the hidden state so the text transitions in
    panel.classList.add('is-open');
    anims[0].finished.then(() => { panel.classList.remove('is-animating'); close.focus({ preventScroll: true }); }).catch(() => {});
  };

  const hide = (fromHistory = false) => {
    if (!open) return;
    open = false;
    panel.classList.remove('is-open'); // text slides back out to the right
    panel.classList.add('is-animating');
    panel.setAttribute('inert', '');
    panel.setAttribute('aria-hidden', 'true');
    anims.forEach((a) => a.cancel());
    const g = geometry();
    const delay = reduce ? 0 : 180;
    // land on the card photo's exact crop and tilt (normally at rest: tilt is off while hidden)
    anims = [
      photo.animate([px(g.to), px(g.from)], { duration: dur, easing: EASE, delay, fill: 'forwards' }),
      img.animate([{ objectPosition: restPos(), transform: 'none' }, { objectPosition: cardPos(), transform: cardTransform() }], { duration: dur, easing: EASE, delay, fill: 'forwards' }),
      bg.animate([{ clipPath: `inset(0px 0px 0px 0px round ${R()}px)`, opacity: 1 }, { clipPath: g.clip, opacity: 0.6 }], { duration: dur, easing: EASE, delay, fill: 'forwards' }),
    ];
    anims[0].finished.then(() => {
      card.style.visibility = '';
      panel.classList.remove('is-animating');
      anims.forEach((a) => a.cancel());
      anims = [];
      returnFocus?.focus({ preventScroll: true });
    }).catch(() => {});
    if (!fromHistory && location.hash === '#about') {
      // our own history entry → step back (so Back/Forward stay consistent); otherwise just
      // drop the hash, so closing never lands on another #about entry and reopens
      if (history.state?.about) history.back();
      else history.replaceState(null, '', location.pathname + location.search);
    }
  };

  // every link to #about opens the panel instead of jumping
  document.querySelectorAll<HTMLAnchorElement>('a[href="#about"]').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      if (open) return;
      if (location.hash === '#about') history.replaceState(null, '', location.pathname + location.search);
      history.pushState({ about: true }, '', '#about');
      show();
    });
  });
  close.addEventListener('click', () => hide());
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  // arriving on /#about: open once the intro has revealed the page
  if (location.hash === '#about') {
    const html = document.documentElement;
    const tryOpen = () => { if (html.classList.contains('revealed')) { mo.disconnect(); show(); } };
    const mo = new MutationObserver(tryOpen);
    mo.observe(html, { attributes: true, attributeFilter: ['class'] });
    tryOpen();
  }
  window.addEventListener('popstate', () => {
    if (location.hash === '#about') { if (!open) show(); } else hide(true);
  });
}
