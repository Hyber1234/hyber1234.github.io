/**
 * Load sequence:
 *  1. The logo animation (public/intro.mp4) plays centred on black, and is cut the
 *     moment the full logo has formed.
 *  2. The logo shrinks and flies into its place in the header while the black fades
 *     away and every card's border draws itself in (from the top middle, both ways,
 *     all finishing together).
 *  3. Then the images and text come in (text letter by letter).
 *  4. Last, the liquid background fades in slowly.
 *
 * <html> phase classes: `intro` → `drawing` (borders) → `revealing` (content) → `revealed`.
 * Click / tap / any key during the logo animation skips ahead.
 */
import { isLite } from './perf';
export const TIMING = {
  CUT_AT: 2.05, // s into the video where the full logo is complete — the clip stops here
  FLY: 1100, // ms: logo shrinks into the header
  OVERLAY_FADE: 500, // ms: the black behind the logo fades away
  BORDERS: 1300, // ms: border draw-in (all cards finish together)
  CONTENT: 800, // ms: images fade in (after the borders)
  LETTER_STAGGER: 28, // ms between letters
  LETTER_RISE: 650, // ms for one letter to rise into place
  BG_FADE: 2000, // ms: liquid background fade-in, last
  MAX_VIDEO: 6000, // ms safety net if the video stalls
};

// Elements whose outline is drawn during the reveal.
const BORDERED = '.card:not(.mockups), .socials__link, .socials__stripes, .email';
// Text that types in letter by letter, each letter rising from below its own line.
const SPLIT = '.hero__eyebrow, .hero__headline, .nav-card__title, .lab-card__title';
// Where the logo lands.
const LOGO_TARGET = '.header__logo';

export function runIntro(onContent: () => void) {
  const root = document.documentElement;
  const overlay = document.querySelector<HTMLElement>('.intro-overlay');
  const video = overlay?.querySelector<HTMLVideoElement>('video');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // opened straight into a view (project page, /#about, /#projects): no intro at all
  if (!overlay || !video || reduceMotion || isLite() || root.classList.contains('skip-intro')) {
    overlay?.remove();
    // the home text still needs its letters: the hover roll and the hero scatter move them
    // one by one once the visitor goes to the home page from here
    if (!reduceMotion) document.querySelectorAll<HTMLElement>(SPLIT).forEach((el) => splitLetters(el));
    root.classList.remove('intro');
    root.classList.add('revealed', 'logo-landed');
    onContent();
    return;
  }

  let done = false;
  const cut = (skipped = false) => {
    if (done) return;
    done = true;
    window.removeEventListener('pointerdown', skip);
    window.removeEventListener('keydown', skip);
    video.pause();
    if (skipped || video.readyState < 2) {
      // skipped or failed: no fly-in, just clear the overlay and reveal
      overlay.classList.add('is-skipped');
      window.setTimeout(() => overlay.remove(), TIMING.OVERLAY_FADE);
      root.classList.add('logo-landed');
      reveal(onContent);
      return;
    }
    // Always fly from the exact "full logo" frame. If playback overshot (or was already
    // past it / at the end), seek back to that frame first.
    const go = () => { flyToHeader(overlay, video); reveal(onContent); };
    if (Math.abs(video.currentTime - TIMING.CUT_AT) > 0.06) {
      video.addEventListener('seeked', go, { once: true });
      video.currentTime = TIMING.CUT_AT;
    } else {
      go();
    }
  };
  const skip = () => cut(true);

  // stop exactly when the full logo has formed (frame-accurate where supported)
  const watch = () => {
    if (done) return;
    if (video.currentTime >= TIMING.CUT_AT || video.ended) return cut();
    const v = video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number };
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(watch);
    else requestAnimationFrame(watch);
  };
  // watch from the start (not on 'playing', which may already have fired before this ran)
  watch();
  video.addEventListener('playing', watch);
  // backup timer (frame callbacks can be throttled): stop just before the cut point;
  // cut() then lands on the exact frame with a tiny forward seek
  video.addEventListener('playing', () => {
    const ms = ((TIMING.CUT_AT - video.currentTime) / (video.playbackRate || 1)) * 1000 - 40;
    window.setTimeout(() => { if (!done) cut(); }, Math.max(0, ms));
  });
  video.addEventListener('ended', () => cut());
  video.addEventListener('error', () => cut(true));
  window.addEventListener('pointerdown', skip);
  window.addEventListener('keydown', skip);
  window.setTimeout(() => cut(true), TIMING.MAX_VIDEO);
  // coming back from another page of this site (e.g. a project): no logo clip, just the reveal
  try {
    const ref = document.referrer ? new URL(document.referrer) : null;
    if (ref && ref.origin === location.origin && ref.pathname !== location.pathname) { cut(true); return; }
  } catch { /* bad referrer */ }
  video.currentTime = 0;
  video.play().catch(() => cut(true)); // autoplay blocked → go straight to the reveal
}

/** Find the logo's bounding box inside the current video frame (0..1 units). */
function logoBox(video: HTMLVideoElement) {
  const fallback = { x: 0.163, y: 0.17, w: 0.667, h: 0.66 }; // measured from the clip
  try {
    const S = 180;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return fallback;
    ctx.drawImage(video, 0, 0, S, S);
    const d = ctx.getImageData(0, 0, S, S).data;
    let x0 = S, y0 = S, x1 = -1, y1 = -1;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] < 128) continue;
      const p = i / 4, x = p % S, y = (p / S) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (x1 < 0) return fallback;
    return { x: x0 / S, y: y0 / S, w: (x1 - x0 + 1) / S, h: (y1 - y0 + 1) / S };
  } catch {
    return fallback;
  }
}

/** Shrink the paused video so the logo in it lands exactly on the header logo. */
function flyToHeader(overlay: HTMLElement, video: HTMLVideoElement) {
  const root = document.documentElement;
  const target = document.querySelector<HTMLElement>(LOGO_TARGET);
  root.classList.remove('intro'); // page becomes visible (header logo still hidden)
  overlay.classList.add('is-leaving'); // black fades → the video's own black blends away (screen)
  if (!target) {
    window.setTimeout(() => overlay.remove(), TIMING.OVERLAY_FADE);
    root.classList.add('logo-landed');
    return;
  }
  const v = video.getBoundingClientRect();
  const t = target.getBoundingClientRect();
  const b = logoBox(video);
  // logo's on-screen box inside the video right now
  const lx = v.left + b.x * v.width, ly = v.top + b.y * v.height;
  const lw = b.w * v.width, lh = b.h * v.height;
  const s = Math.min(t.width / lw, t.height / lh);
  // move so the logo's centre lands on the target's centre
  const dx = t.left + t.width / 2 - (lx + lw / 2) * 1;
  const dy = t.top + t.height / 2 - (ly + lh / 2) * 1;
  // transform-origin at the logo's centre so scale and move are independent
  video.style.transformOrigin = `${lx + lw / 2 - v.left}px ${ly + lh / 2 - v.top}px`;
  video.style.transition = `transform ${TIMING.FLY}ms cubic-bezier(0.7, 0, 0.2, 1)`;
  void video.offsetWidth; // commit the start state so the transition always runs
  video.style.transform = `translate(${dx}px, ${dy}px) scale(${s})`;
  window.setTimeout(() => {
    root.classList.add('logo-landed'); // real header logo takes over seamlessly
    overlay.remove();
  }, TIMING.FLY);
}

/**
 * Split text into letters inside word "windows" (overflow hidden) so each letter can
 * rise up from below its own line. Keeps <br>s, and an aria-label with the real text.
 */
export function splitLetters(el: HTMLElement, words = false) {
  // words = true (long paragraphs): each word rises as one piece, delayed exactly as its
  // first letter would be — at a 4–8 ms letter stagger this looks the same as letters, with
  // one animated element per word instead of one per letter (5–6× fewer on mobile)
  if (el.dataset.split) return;
  el.dataset.split = '1';
  const copy = el.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('br').forEach((b) => b.replaceWith(' ')); // <br> reads as a space
  el.setAttribute('aria-label', (copy.textContent ?? '').replace(/\s+/g, ' ').trim());
  let i = 0, w = 0;
  const walk = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        const frag = document.createDocumentFragment();
        for (const part of (child.textContent ?? '').split(/(\s+)/)) {
          if (!part) continue;
          if (/^\s+$/.test(part)) { frag.append(' '); continue; }
          const word = document.createElement('span');
          word.className = 'split-word';
          word.setAttribute('aria-hidden', 'true');
          word.style.setProperty('--w', String(w++));
          if (words) {
            const inner = document.createElement('span');
            inner.className = 'split-inner';
            inner.textContent = part;
            inner.style.setProperty('--wi', String(i));
            i += part.length;
            word.append(inner);
            frag.append(word);
            continue;
          }
          for (const ch of part) {
            const c = document.createElement('span');
            c.className = 'split-char';
            c.textContent = ch;
            c.style.setProperty('--i', String(i++));
            word.append(c);
          }
          frag.append(word);
        }
        child.replaceWith(frag);
      } else if (child.nodeType === Node.ELEMENT_NODE && (child as Element).tagName !== 'BR') {
        walk(child);
      }
    }
  };
  walk(el);
}

function drawBorders() {
  // drawn in one layer above the page so the cards' own overflow clipping can't cut them off
  const layer = document.createElement('div');
  layer.className = 'reveal-layer';
  layer.setAttribute('aria-hidden', 'true');
  document.body.append(layer);
  document.querySelectorAll<HTMLElement>(BORDERED).forEach((el) => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const cs = getComputedStyle(el);
    const radius = parseFloat(cs.borderTopLeftRadius) || 0;
    // real borders are transparent until the draw-in finishes, so use the theme's border colour
    const color = getComputedStyle(document.documentElement).getPropertyValue('--intro-stroke').trim() || '#ffffff40';
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'reveal-border');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`);
    svg.style.left = `${r.left + window.scrollX}px`;
    svg.style.top = `${r.top + window.scrollY}px`;
    svg.style.width = `${r.width}px`;
    svg.style.height = `${r.height}px`;
    // two strokes start together at the top middle, run down both sides and meet at the bottom middle
    const x0 = 0.5, y0 = 0.5, x1 = r.width - 0.5, y1 = r.height - 0.5;
    const rad = Math.max(0, Math.min(radius - 0.5, (x1 - x0) / 2, (y1 - y0) / 2));
    const cx = r.width / 2;
    const halves = [
      `M${cx},${y0} H${x1 - rad} A${rad},${rad} 0 0 1 ${x1},${y0 + rad} V${y1 - rad} A${rad},${rad} 0 0 1 ${x1 - rad},${y1} H${cx}`,
      `M${cx},${y0} H${x0 + rad} A${rad},${rad} 0 0 0 ${x0},${y0 + rad} V${y1 - rad} A${rad},${rad} 0 0 0 ${x0 + rad},${y1} H${cx}`,
    ];
    for (const d of halves) {
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', d);
      path.setAttribute('pathLength', '1');
      path.style.stroke = color;
      svg.append(path);
    }
    layer.append(svg);
  });
  return layer;
}

function reveal(onContent: () => void) {
  const root = document.documentElement;
  document.querySelectorAll<HTMLElement>(SPLIT).forEach((el) => splitLetters(el));
  root.style.setProperty('--reveal-borders', `${TIMING.BORDERS}ms`);
  root.style.setProperty('--reveal-content', `${TIMING.CONTENT}ms`);
  root.style.setProperty('--reveal-bg', `${TIMING.BG_FADE}ms`);
  root.style.setProperty('--letter-stagger', `${TIMING.LETTER_STAGGER}ms`);
  root.style.setProperty('--letter-rise', `${TIMING.LETTER_RISE}ms`);

  // 1) strokes
  root.classList.remove('intro');
  root.classList.add('drawing');
  const layer = drawBorders();

  window.setTimeout(() => {
    // 2) images + text; the drawn outlines fade away (the site has no strokes)
    layer.classList.add('is-leaving');
    window.setTimeout(() => layer.remove(), 650);
    root.classList.remove('drawing');
    root.classList.add('revealing');
    onContent();

    // longest text run decides when the content phase is over
    let letters = 0;
    document.querySelectorAll<HTMLElement>(SPLIT).forEach((el) => {
      letters = Math.max(letters, el.querySelectorAll('.split-char').length);
    });
    const contentEnd = Math.max(TIMING.CONTENT, letters * TIMING.LETTER_STAGGER + TIMING.LETTER_RISE);
    window.setTimeout(() => {
      // 3) liquid background fades in last
      root.classList.remove('revealing');
      root.classList.add('revealed');
    }, contentEnd);
  }, TIMING.BORDERS);
}
