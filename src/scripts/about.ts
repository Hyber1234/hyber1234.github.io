/**
 * About me panel (view "about"), driven by router.ts.
 *  open('flip'):  from the home page — the photo travels from the About card to the panel's
 *                 left side (top on phones) while the panel grows out of the card's outline;
 *                 then the text rises in letter by letter.
 *  open('fade'):  from another view — the panel simply fades/rises in, already expanded.
 *  close('flip'): back to home — the reverse hand-off onto the card.
 *  close('fade'): to another view — fades out.
 */
import { playBlip } from './audio';
import { splitLetters } from './intro';
import { WORD_SELECTOR } from './text';
import type { Mode, ViewController } from './router';

const EASE = 'cubic-bezier(0.65, 0, 0.25, 1)';
const DUR = 700;

export function createAbout(onClose: () => void): ViewController | null {
  document.querySelectorAll<HTMLElement>('.about__eyebrow, .about__title, .about__lead, .about__body, .about__facts dt, .about__facts dd')
    .forEach((el) => splitLetters(el, el.matches(WORD_SELECTOR)));
  // skill tags: an electric guitar power chord that climbs a pentatonic riff with every hover
  document.querySelectorAll<HTMLElement>('.about__skills li').forEach((li) => {
    li.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') playBlip(); });
  });

  const panel = document.querySelector<HTMLElement>('.about');
  const card = document.querySelector<HTMLElement>('.nav-card.area-about');
  if (!panel || !card) return null;
  const bg = panel.querySelector<HTMLElement>('.about__bg')!;
  const photo = panel.querySelector<HTMLElement>('.about__photo')!;
  const close = panel.querySelector<HTMLButtonElement>('.about__close')!;
  const img = photo.querySelector<HTMLImageElement>('img')!;
  const cover = card.querySelector<HTMLElement>('.nav-card__cover');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dur = reduce ? 1 : DUR;
  const restPos = () => getComputedStyle(img).objectPosition;
  const cardPos = () => (cover ? getComputedStyle(cover).objectPosition : 'center bottom');
  const cardTransform = () => (cover ? getComputedStyle(cover).transform : 'none');
  const R = () => parseFloat(getComputedStyle(bg).borderTopLeftRadius) || 22;

  let open = false;
  let settleTimer = 0;
  let anims: Animation[] = [];
  let returnFocus: HTMLElement | null = null;
  type Box = { left: number; top: number; width: number; height: number };

  const geometry = () => {
    const p = panel.getBoundingClientRect();
    const c = card.getBoundingClientRect();
    // the card's photo area: inside its 1px border
    const from: Box = { left: c.left - p.left + card.clientLeft, top: c.top - p.top + card.clientTop, width: card.clientWidth, height: card.clientHeight };
    const stacked = getComputedStyle(panel).gridTemplateRows.split(' ').length > 1;
    const to: Box = stacked
      ? { left: 0, top: 0, width: p.width, height: p.height * 0.42 }
      : { left: 0, top: 0, width: p.width * (0.9 / 2), height: p.height };
    const clip = `inset(${from.top}px ${p.width - from.left - from.width}px ${p.height - from.top - from.height}px ${from.left}px round ${R()}px)`;
    return { from, to, clip };
  };
  const px = (b: Box) => ({ left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px` });
  window.addEventListener('resize', () => { if (open) Object.assign(photo.style, px(geometry().to)); });
  const settle = () => { anims.forEach((a) => a.cancel()); anims = []; };

  const show = (mode: Mode) => {
    if (open) return;
    open = true;
    returnFocus = document.activeElement as HTMLElement | null;
    settle();
    panel.classList.remove('view-fade-out');
    panel.classList.add('is-animating'); // rendered again (content-visibility) before measuring
    const g = geometry();
    Object.assign(photo.style, px(g.to));
    panel.removeAttribute('inert');
    panel.setAttribute('aria-hidden', 'false');
    if (mode === 'flip') {
      card.style.visibility = 'hidden';
      anims = [
        photo.animate([px(g.from), px(g.to)], { duration: dur, easing: EASE }),
        img.animate([{ objectPosition: cardPos(), transform: cardTransform() }, { objectPosition: restPos(), transform: 'none' }], { duration: dur, easing: EASE }),
        bg.animate([{ clipPath: g.clip, opacity: 0.6 }, { clipPath: `inset(0px 0px 0px 0px round ${R()}px)`, opacity: 1 }], { duration: dur, easing: EASE }),
      ];
    } else {
      panel.classList.add('view-fade-in');
      anims = [panel.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1 })];
    }
    void panel.offsetWidth; // commit the hidden state so the text transitions in
    panel.classList.add('is-open');
    const done = () => { panel.classList.remove('is-animating', 'view-fade-in'); close.focus({ preventScroll: true }); };
    // after the text has risen in, drop its finished animations
    clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => { if (open) panel.classList.add('is-settled'); }, 3200);
    if (mode === 'flip') anims[0].finished.then(done).catch(() => {});
    else setTimeout(done, 520);
  };

  const hide = (mode: Mode) => {
    if (!open) return;
    open = false;
    panel.classList.remove('is-open', 'view-fade-in', 'is-settled');
    clearTimeout(settleTimer);
    panel.classList.add('is-animating');
    panel.setAttribute('inert', '');
    panel.setAttribute('aria-hidden', 'true');
    settle();
    const end = () => {
      card.style.visibility = '';
      panel.classList.remove('is-animating', 'view-fade-out');
      settle();
    };
    if (mode === 'flip') {
      const g = geometry();
      const delay = reduce ? 0 : 180;
      anims = [
        photo.animate([px(g.to), px(g.from)], { duration: dur, easing: EASE, delay, fill: 'forwards' }),
        img.animate([{ objectPosition: restPos(), transform: 'none' }, { objectPosition: cardPos(), transform: cardTransform() }], { duration: dur, easing: EASE, delay, fill: 'forwards' }),
        bg.animate([{ clipPath: `inset(0px 0px 0px 0px round ${R()}px)`, opacity: 1 }, { clipPath: g.clip, opacity: 0.6 }], { duration: dur, easing: EASE, delay, fill: 'forwards' }),
      ];
      anims[0].finished.then(() => { end(); returnFocus?.focus({ preventScroll: true }); }).catch(() => {});
    } else {
      panel.classList.add('view-fade-out');
      setTimeout(() => { if (!open) end(); }, 300);
    }
  };

  close.addEventListener('click', onClose);
  return { open: show, close: hide, isOpen: () => open };
}
