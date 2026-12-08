/**
 * Wave text entrance — a GLOBAL DESIGN RULE for the whole site.
 *
 * Any text that newly appears (views, cards, sections, future additions) enters the same way
 * as the home page's intro text: split into letters inside word windows, each letter rising
 * from below its line in a wave (letter-rise, 650ms, same easing). To give new text this
 * behaviour, add its selector to WAVE_SELECTOR (or give the element class "wave" before
 * initWaves runs) and call playWave(container) when the container comes into view.
 * Only skip it where there's a functional reason (inputs, live values, very long copy).
 */
import { splitLetters } from './intro';

export const WAVE_SELECTOR = [
  // Projects panel
  '.projects__eyebrow', '.projects__title', '.pcard__year', '.pcard__title',
  // project pages
  '.pp-back', '.pp-title', '.pp-tags li', '.pp-eyebrow', '.pp-statement', '.pp-body-copy',
  '.pp-facts dt', '.pp-facts dd', '.pp-next__title',
].join(', ');

export function initWaves() {
  document.querySelectorAll<HTMLElement>(WAVE_SELECTOR).forEach((el) => {
    splitLetters(el);
    el.classList.add('wave');
  });
}

/** Play the wave on every .wave element in `root`, one block after another. */
export function playWave(root: Element, base = 0, step = 0.07) {
  const els = Array.from(root.querySelectorAll<HTMLElement>('.wave'));
  if (root instanceof HTMLElement && root.classList.contains('wave')) els.unshift(root);
  els.forEach((el, i) => {
    el.classList.remove('is-waved');
    el.style.setProperty('--wd', `${(base + i * step).toFixed(3)}s`);
  });
  void (root as HTMLElement).offsetWidth; // restart
  els.forEach((el) => el.classList.add('is-waved'));
}

/** Hide the letters again (so the next entrance can play). */
export function resetWave(root: Element) {
  root.querySelectorAll('.wave.is-waved').forEach((el) => el.classList.remove('is-waved'));
}
