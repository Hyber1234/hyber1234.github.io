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
  '.pp-facts dt', '.pp-facts dd', '.pp-next__title', '.pp-hero__statement',
  // page-builder blocks with the wave entrance
  '.blk--wave .blk-heading', '.blk--wave .blk-eyebrow',
].join(', ');

/** Split one container's wave text (idempotent). */
// long paragraphs animate word by word (same timing as their letters would have)
export const WORD_SELECTOR = '.pp-statement, .pp-body-copy, .about__lead, .about__body';
const split = (el: HTMLElement) => {
  const words = el.matches(WORD_SELECTOR);
  splitLetters(el, words);
  if (words) el.classList.add('wave-words');
};
export function ensureWaves(root: ParentNode) {
  if (document.documentElement.classList.contains('no-wave')) return;
  root.querySelectorAll<HTMLElement>(WAVE_SELECTOR).forEach((el) => {
    if (el.classList.contains('wave')) return;
    split(el);
    el.classList.add('wave');
  });
}
/**
 * Text that's visible early is split now; project pages (thousands of letters, mostly never
 * opened) are split in idle time one by one — or right away when one is opened first.
 */
export function initWaves() {
  document.querySelectorAll<HTMLElement>(WAVE_SELECTOR).forEach((el) => {
    if (el.closest('.pp[hidden]')) return;
    split(el);
    el.classList.add('wave');
  });
  const pending = Array.from(document.querySelectorAll<HTMLElement>('.pp[hidden]'));
  const idle = (cb: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(cb, { timeout: 4000 }) : setTimeout(cb, 300));
  const next = () => { const a = pending.shift(); if (!a) return; ensureWaves(a); idle(next); };
  idle(next);
}
// per-class letter stagger (ms) — mirrors the CSS, so playing a wave never has to read styles
const STAGGER: [string, number][] = [['pp-body-copy', 4], ['pp-statement', 8], ['pp-facts', 14], ['pp-tags', 14]];
const staggerOf = (el: HTMLElement) => {
  for (const [cls, ms] of STAGGER) if (el.classList.contains(cls) || el.closest(`.${cls}`)) return ms;
  return 22;
};

/** Play the wave on every .wave element in `root`, one block after another. */
const settleTimers = new WeakMap<HTMLElement, number>();
export function playWave(root: Element, base = 0, step = 0.07) {
  const els = Array.from(root.querySelectorAll<HTMLElement>('.wave'));
  if (root instanceof HTMLElement && root.classList.contains('wave')) els.unshift(root);
  els.forEach((el, i) => {
    el.classList.remove('is-waved', 'is-settled');
    el.style.setProperty('--wd', `${(base + i * step).toFixed(3)}s`);
  });
  void (root as HTMLElement).offsetWidth; // restart
  els.forEach((el, i) => {
    el.classList.add('is-waved');
    // once every letter has landed, drop the finished animations (they'd otherwise stay
    // "filled" and keep hundreds of tiny animated layers alive)
    const letters = el.querySelectorAll('.split-char').length + (el.textContent?.length ?? 0) * (el.classList.contains('wave-words') ? 1 : 0);
    const ms = (base + i * step) * 1000 + letters * staggerOf(el) + 700;
    clearTimeout(settleTimers.get(el));
    settleTimers.set(el, window.setTimeout(() => {
      if (!el.classList.contains('is-waved')) return;
      el.classList.add('is-settled');
      el.classList.remove('is-waved');
    }, ms));
  });
}

/** Hide the letters again (so the next entrance can play). */
export function resetWave(root: Element) {
  root.querySelectorAll<HTMLElement>('.wave').forEach((el) => {
    clearTimeout(settleTimers.get(el));
    el.classList.remove('is-waved', 'is-settled');
  });
}
