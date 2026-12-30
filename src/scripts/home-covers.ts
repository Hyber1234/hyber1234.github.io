/**
 * Home Projects card with several projects picked (CMS → Projects → Home card): the card
 * cross-fades through their covers. The card keeps its one cover <img> (tilt, the card →
 * Projects flight and the project → home flight all use it); a second image fades in on top
 * and then becomes the cover.
 */
import { isLite } from './perf';
import { homeHidden } from './router';

type Cover = { slug: string; src: string; srcset: string; pos: string };
const EVERY = 5500;
const FADE = 900;

export function initHomeCovers() {
  const card = document.querySelector<HTMLElement>('.nav-card.area-proj[data-covers]');
  const cover = card?.querySelector<HTMLImageElement>('.nav-card__cover');
  if (!card || !cover) return;
  let list: Cover[] = [];
  try { list = JSON.parse(card.dataset.covers!); } catch { return; }
  if (list.length < 2) return;
  const html = document.documentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let at = 0, busy = false, hover = false;
  card.addEventListener('pointerenter', () => { hover = true; });
  card.addEventListener('pointerleave', () => { hover = false; });
  // decode the others ahead, in idle time
  const idle = (cb: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(cb, { timeout: 6000 }) : setTimeout(cb, 2500));
  idle(() => list.slice(1).forEach((c) => { const i = new Image(); i.sizes = '(max-width: 639px) 50vw, 25vw'; if (c.srcset) i.srcset = c.srcset; i.src = c.src; i.decode().catch(() => {}); }));

  const setCover = (c: Cover) => {
    cover.sizes = '(max-width: 639px) 50vw, 25vw';
    cover.srcset = c.srcset;
    cover.src = c.src;
    cover.style.objectPosition = c.pos;
  };

  const step = async () => {
    if (busy || hover || html.classList.contains('home-scrolled') || document.hidden || homeHidden() || !html.classList.contains('revealed') || html.classList.contains('revealing')) return;
    busy = true;
    const next = list[(at + 1) % list.length];
    const top = document.createElement('img');
    top.className = 'nav-card__cover nav-card__fade';
    top.alt = '';
    top.sizes = '(max-width: 639px) 50vw, 25vw';
    if (next.srcset) top.srcset = next.srcset;
    top.src = next.src;
    top.style.objectPosition = next.pos;
    top.style.opacity = '0';
    top.style.pointerEvents = 'none';
    try { await top.decode(); } catch { busy = false; return; }
    if (hover || homeHidden()) { busy = false; return; }
    cover.after(top);
    await top.animate([{ opacity: 0 }, { opacity: 1 }], { duration: reduce || isLite() ? 1 : FADE, easing: 'ease', fill: 'forwards' }).finished.catch(() => {});
    setCover(next);
    at = (at + 1) % list.length;
    try { await cover.decode(); } catch { /* shown anyway */ }
    top.remove();
    busy = false;
  };
  setInterval(step, EVERY);

  // the project → home flight lands on this card: show that project's cover there, no fade
  window.addEventListener('homecover', (e) => {
    const i = list.findIndex((c) => c.slug === (e as CustomEvent<string>).detail);
    if (i < 0 || i === at) return;
    card.querySelectorAll('.nav-card__fade').forEach((n) => n.remove());
    at = i;
    setCover(list[i]);
  });
}
