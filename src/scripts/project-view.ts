/**
 * Project view (view "project"), driven by router.ts. One <article> per project lives in
 * a fixed container under the header; the open one scrolls inside it.
 *
 * Card transitions are sequenced as one continuous move: the card's photo flies to its
 * destination FIRST, and only when it has landed does the destination page bring in its
 * content (hero text waves in, sections rise as they enter the view). Nothing of the
 * destination shows early, under or over the flying photo.
 *   openProject(slug,'card',pcard)  Projects → project: card photo → hero
 *   openProject(slug,'card',next)   project → next project: "Next project" photo → hero
 *   flyOut(pcard)                   project → Projects: hero → its card in the grid
 *   openProject(slug,'fade') / close()   everything else: fade
 */
import type { Mode, ViewController } from './router';
import { isLite } from './perf';
import { wakeVideos, restVideos } from './project-media';
import { playWave, resetWave, ensureWaves } from './text';

const EASE = 'cubic-bezier(0.65, 0, 0.25, 1)';
const FLY = 650;

export interface ProjectViewController extends ViewController {
  openProject(slug: string, mode: Mode | 'card', from?: HTMLElement | null): void;
  flyOut(target: HTMLElement): Promise<HTMLImageElement | null>;
  current(): string | null;
}

type Rect = { left: number; top: number; width: number; height: number };
const box = (r: DOMRect | Rect) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });

/** a fixed copy of an image that travels between two boxes */
export function flyClone(src: HTMLImageElement, from: Rect, to: () => Rect, dur = FLY) {
  const clone = document.createElement('img');
  clone.className = 'view-clone';
  clone.decoding = 'async';
  clone.src = src.currentSrc || src.src;
  Object.assign(clone.style, box(from));
  document.body.append(clone);
  const go = () => clone.animate([box(from), box(to())], { duration: dur, easing: EASE, fill: 'forwards' }).finished;
  const remove = () => fin(clone.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, fill: 'forwards' }), 140).then(() => clone.remove(), () => clone.remove());
  return { clone, go, remove };
}
/** an animation's end — with a timeout fallback, so a throttled/background tab never stalls a transition */
const fin = (a: Animation, ms: number) =>
  Promise.race([a.finished.then(() => undefined), new Promise<void>((r) => setTimeout(r, ms + 150))]);
/** wait until an image can paint (max ~400ms) so the swap from the clone never blanks */
const ready = (img: HTMLImageElement | null) =>
  img ? Promise.race([img.decode().catch(() => {}), new Promise((r) => setTimeout(r, 400))]) : Promise.resolve();

/** fades an article's sections out one by one. Never fade the article or the view itself: opacity on
 *  anything around a glass card cuts its blur off from the background (blocks.css, .blk-bg-glass) */
const fadeSections = (a: HTMLElement, ms: number) => {
  const on = Array.from(a.children).filter((el) => { const b = el.getBoundingClientRect(); return b.bottom > 0 && b.top < innerHeight; });
  const anims = on.map((el) => el.animate([{ opacity: getComputedStyle(el).opacity }, { opacity: 0 }], { duration: ms, fill: 'forwards' }));
  return { done: Promise.all(anims.map((x) => fin(x, ms))), cancel: () => anims.forEach((x) => x.cancel()) };
};

export function createProjectView(): ProjectViewController | null {
  const view = document.querySelector<HTMLElement>('.pview');
  const scroller = view?.querySelector<HTMLElement>('.pview__scroll');
  if (!view || !scroller) return null;
  const articles = Array.from(view.querySelectorAll<HTMLElement>('.pp'));
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let slug: string | null = articles.find((a) => !a.hidden)?.dataset.slug ?? null;
  let open = view.classList.contains('is-active');

  /* The project scrolls inside .pview__scroll (so it never slides under the header). Wheel and
     touch input over the empty space around it (side margins, the header) is forwarded to that
     scroller, so the page scrolls the same wherever the pointer is. Listeners live on .page —
     not window — so scrolling inside the view itself stays off the main thread. */
  const page = document.querySelector<HTMLElement>('.page');
  const live = () => view.classList.contains('is-active') && !view.classList.contains('is-staging');
  /* Forwarded wheel input is applied once per frame, not once per event: wheel events don't
     line up with frames, so moving the scroller on every event made it lurch (two moves in one
     frame, none in the next). Mouse-wheel notches (big steps) also glide like native scrolling
     instead of jumping 100 px at a time. Any scroll that isn't ours (the scroller itself under
     the pointer, the scrollbar, keys) takes over at once. */
  let wTarget = 0, wRaf = 0, wSmooth = false, wLast = 0, wOurs = -1;
  const maxTop = () => scroller.scrollHeight - scroller.clientHeight;
  const wStop = () => { cancelAnimationFrame(wRaf); wRaf = 0; };
  const wTick = (now: number) => {
    // frames elapsed (the first frame's timestamp can be older than the wheel event: count it as one)
    const k = wLast ? Math.min(4, Math.max(0.25, (now - wLast) / (1000 / 60))) : 1;
    wLast = now;
    const cur = scroller.scrollTop, diff = wTarget - cur;
    if (Math.abs(diff) < 0.5) { wRaf = 0; return; }
    const next = wSmooth && !reduce ? cur + diff * (1 - Math.pow(1 - 0.2, k)) : wTarget;
    scroller.scrollTop = next;
    wOurs = scroller.scrollTop;
    // pinned at an end (or the browser rounded us onto the target): done
    if (Math.abs(scroller.scrollTop - cur) < 0.01 && Math.abs(next - cur) >= 0.5) { wRaf = 0; return; }
    wRaf = requestAnimationFrame(wTick);
  };
  scroller.addEventListener('scroll', () => { if (wRaf && Math.abs(scroller.scrollTop - wOurs) > 1) wStop(); }, { passive: true });
  scroller.addEventListener('wheel', wStop, { passive: true });
  page?.addEventListener('wheel', (e) => {
    if (!live() || e.ctrlKey) return;
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * scroller.clientHeight : e.deltaY;
    if (!dy) return;
    e.preventDefault();
    const from = wRaf ? wTarget : scroller.scrollTop;
    wTarget = Math.max(0, Math.min(maxTop(), from + dy));
    // a notch-sized step glides; trackpad streams (small, frequent deltas) follow 1:1
    wSmooth = Math.abs(dy) >= 40 || (wRaf !== 0 && wSmooth);
    if (!wRaf) { wLast = 0; wRaf = requestAnimationFrame(wTick); }
  }, { passive: false });
  let ty = 0, tv = 0, tt = 0, coast = 0;
  page?.addEventListener('touchstart', (e) => {
    if (!live()) return;
    cancelAnimationFrame(coast);
    ty = e.touches[0].clientY; tv = 0; tt = performance.now();
  }, { passive: true });
  page?.addEventListener('touchmove', (e) => {
    if (!live()) return;
    const y = e.touches[0].clientY, now = performance.now();
    const dy = ty - y;
    tv = dy / Math.max(1, now - tt);
    ty = y; tt = now;
    if (e.cancelable) e.preventDefault();
    scroller.scrollTop += dy;
  }, { passive: false });
  page?.addEventListener('touchend', () => {
    if (!live() || reduce) return;
    // momentum, like a native fling
    let v = tv * 16, last = performance.now();
    const step = (now: number) => {
      const k = (now - last) / 16; last = now;
      scroller.scrollTop += v * k;
      v *= Math.pow(0.95, k);
      if (Math.abs(v) > 0.3) coast = requestAnimationFrame(step);
    };
    if (Math.abs(v) > 1) coast = requestAnimationFrame(step);
  });
  /* Phones, tablets and laptops: scrolling down a project folds the header up, tied to
     the scroll distance (slow scroll, slow fold), and scrolling up unfolds it the same way.
     Goes by the size of the SCREEN, not the window: a big desktop monitor keeps its header.
     Looks and layout: global.css, .header.is-folding and the same media query. */
  const root = document.documentElement;
  const header = document.getElementById('header');
  const small = matchMedia('(max-device-width: 1800px), (hover: none) and (pointer: coarse)');
  const UNFOLD = 240, SETTLE_AFTER = 600; // ms
  let fold = 0, foldRaf = 0, foldTo = 0, navLast = 0, navRun = 0, navIdle = 0, touching = false;
  const room = () => (header ? parseFloat(root.style.getPropertyValue('--view-top')) - header.offsetTop || 0 : 0); // the header and the gap under it
  const setFold = (f: number) => {
    fold = Math.max(0, Math.min(1, f));
    view.style.top = fold ? `calc(var(--view-top) - ${(room() * fold).toFixed(2)}px)` : '';
    header?.style.setProperty('--nav-k', String(Math.max(0.001, 1 - fold)));
    header?.classList.toggle('is-folding', fold > 0);
    header?.classList.toggle('is-folded', fold === 1);
    // its glass is CSS while it can fold (fluid.ts leaves it out): canvas glass would trail it
    root.classList.toggle('nav-hides', small.matches && (fold > 0 || root.classList.contains('view-project')));
  };
  const stopFold = () => { cancelAnimationFrame(foldRaf); foldRaf = 0; };
  const foldInto = (to: number, ms: number) => {
    if (foldRaf && foldTo === to) return;
    stopFold();
    foldTo = to;
    if (reduce) { setFold(to); return; }
    const from = fold, t0 = performance.now();
    const step = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - t0) / ms));
      setFold(from + (to - from) * (1 - (1 - t) ** 3));
      foldRaf = t < 1 ? requestAnimationFrame(step) : 0;
    };
    foldRaf = requestAnimationFrame(step);
  };
  // never left half folded: once the scrolling rests it finishes the way it was going (at the top: open)
  const settle = () => {
    clearTimeout(navIdle);
    navIdle = window.setTimeout(() => {
      if (touching) return settle();
      if (fold > 0 && fold < 1 && !foldRaf) foldInto(navRun > 0 && navLast > room() * 0.6 ? 1 : 0, 450);
    }, SETTLE_AFTER);
  };
  scroller.addEventListener('scroll', () => {
    const top = Math.max(0, Math.min(maxTop(), scroller.scrollTop)); // (rubber-banding isn't scrolling)
    const d = top - navLast;
    navLast = top;
    if (!d || !small.matches || !live() || !root.classList.contains('view-project')) return;
    navRun = Math.sign(d) === Math.sign(navRun) ? navRun + d : d;
    if (Math.abs(navRun) < 3 && top > 0) return; // a trembling finger
    stopFold();
    // gone after scrolling down twice its height, back after scrolling up as much; always whole at the very top
    const r = Math.max(1, room()), f = Math.min(fold + d / (2 * r), top / r);
    if (f !== fold) setFold(f);
    settle();
  }, { passive: true });
  scroller.addEventListener('touchstart', () => { touching = true; }, { passive: true });
  for (const t of ['touchend', 'touchcancel']) scroller.addEventListener(t, () => { touching = false; }, { passive: true });
  header?.addEventListener('focusin', () => { if (fold) foldInto(0, UNFOLD); });
  const navMode = () => { if (fold) foldInto(0, UNFOLD); else setFold(0); };
  window.addEventListener('viewchange', navMode);
  small.addEventListener('change', () => { stopFold(); setFold(0); });
  window.addEventListener('resize', () => { if (fold) setFold(fold); });
  navMode();

  let token = 0; // newer navigation cancels the follow-ups of an older one

  // sections rise (and their text waves in) as they scroll into view
  const io = new IntersectionObserver((entries) => {
    entries.filter((e) => e.isIntersecting).forEach((e, i) => {
      const el = e.target as HTMLElement;
      el.style.transitionDelay = `${i * 0.08}s`;
      el.classList.add('is-in');
      playWave(el, 0.12 + i * 0.08);
      io.unobserve(el);
    });
  }, { root: scroller, threshold: 0.08 });

  const articleOf = (s: string) => articles.find((a) => a.dataset.slug === s) ?? null;
  const reset = (a: HTMLElement) => {
    a.querySelectorAll<HTMLElement>('.pp-reveal').forEach((el) => { io.unobserve(el); el.classList.remove('is-in'); el.style.transitionDelay = ''; });
    resetWave(a);
    restVideos(a);
  };
  // show one article, staged (laid out, content hidden) until unstage()
  const stage = (s: string) => {
    for (const a of articles) { const hide = a.dataset.slug !== s; if (hide && !a.hidden) restVideos(a); a.hidden = hide; }
    slug = s;
    const a = articleOf(s)!;
    ensureWaves(a); // usually already split in idle time
    reset(a);
    wakeVideos(a);
    // only the hero is needed now; the rest stays lazy (decoding them all at once during the
    // card flight caused 200 ms frames)
    const hi = a.querySelector<HTMLImageElement>('.pp-hero__img');
    if (hi) hi.loading = 'eager';
    view.classList.add('is-active', 'is-staging');
    view.classList.remove('view-fade-out', 'view-fade-in');
    view.removeAttribute('inert');
    view.setAttribute('aria-hidden', 'false');
    scroller.scrollTop = 0;
    // unfolded at once: the photo's landing place is measured right after this
    stopFold();
    setFold(0);
    navLast = 0;
    return a;
  };
  // the photo has landed: bring the page in — hero text waves, sections rise in turn
  const unstage = (a: HTMLElement, instantHero = true) => {
    const hero = a.querySelector<HTMLElement>('.pp-hero');
    if (hero && instantHero) {
      hero.style.transition = 'none';
      hero.classList.add('is-in');
      void hero.offsetWidth;
      requestAnimationFrame(() => { hero.style.transition = ''; });
      io.unobserve(hero);
    }
    view.classList.remove('is-staging');
    hero?.querySelector('.pp-hero__shade')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 450, easing: 'ease' });
    if (hero) playWave(hero, 0.08);
    a.querySelectorAll<HTMLElement>('.pp-reveal:not(.is-in)').forEach((el) => io.observe(el));
  };

  // initial page load straight into a project: everything already in place
  // intent: when a project card / "Next project" is hovered or pressed, start decoding that
  // project's hero so it's ready the moment the card photo lands
  const warm = (s: string | undefined) => {
    const img = s ? articleOf(s)?.querySelector<HTMLImageElement>('.pp-hero__img') : null;
    if (!img || img.dataset.warm) return;
    img.dataset.warm = '1';
    img.loading = 'eager';
    img.decode().catch(() => {});
  };
  const slugOf = (a: HTMLAnchorElement) => a.getAttribute('href')?.split('/')[2];
  for (const type of ['pointerenter', 'pointerdown', 'focusin'] as const) {
    document.addEventListener(type, (e) => {
      const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>('a.pcard, a.pp-next');
      if (a) warm(slugOf(a));
    }, { capture: true, passive: true });
  }

  if (open && slug) {
    const a = articleOf(slug)!;
    a.querySelectorAll('.pp-reveal').forEach((el) => el.classList.add('is-in'));
    wakeVideos(a);
    requestAnimationFrame(() => playWave(a, 0.1, 0.04));
  }

  const openProject = (s: string, mode: Mode | 'card', from?: HTMLElement | null) => {
    const my = ++token;
    const src = from?.querySelector<HTMLImageElement>('[data-tilt-img], img') ?? null;
    const useCard = mode === 'card' && !!src && !reduce && !isLite();
    const wasOpen = open && !!slug;
    open = true;

    if (!useCard) {
      // plain change: fade
      if (wasOpen && slug !== s) {
        const old = articleOf(slug!)!;
        const gone = fadeSections(old, 220);
        gone.done.then(() => {
          gone.cancel();
          if (my !== token) return;
          const a = stage(s);
          unstage(a);
        }).catch(() => {});
      } else {
        const a = stage(s);
        view.classList.add('view-fade-in');
        unstage(a);
        setTimeout(() => view.classList.remove('view-fade-in'), 520);
      }
      return;
    }

    // card hand-off: the source photo flies into the hero, then the page comes in
    const r0 = from!.getBoundingClientRect();
    from!.style.visibility = 'hidden';
    const restore = () => { from!.style.visibility = ''; };
    const f = flyClone(src!, r0, () => r0, FLY);
    const launch = () => {
      if (my !== token) { f.clone.remove(); restore(); return; }
      const a = stage(s);
      const hero = a.querySelector<HTMLElement>('.pp-hero');
      const heroImg = hero?.querySelector<HTMLImageElement>('.pp-hero__img') ?? null;
      const target = hero ? hero.getBoundingClientRect() : r0;
      fin(f.clone.animate([box(r0), box(target)], { duration: FLY, easing: EASE, fill: 'forwards' }), FLY)
        .then(() => ready(heroImg))
        .then(() => {
          restore();
          if (my !== token) { f.clone.remove(); return; }
          unstage(a);
          f.remove();
        }).catch(() => { f.clone.remove(); restore(); });
    };
    if (wasOpen && slug !== s) {
      // project → next project: the old page clears first, the photo waits in place
      const gone = fadeSections(articleOf(slug!)!, 220);
      gone.done.then(() => { gone.cancel(); launch(); })
        .catch(() => {});
    } else {
      launch();
    }
  };

  // project → Projects: the hero photo flies back into its card; resolves when it has landed
  const flyOut = (target: HTMLElement) => {
    const my = ++token;
    const a = slug ? articleOf(slug) : null;
    const heroImg = a?.querySelector<HTMLImageElement>('.pp-hero__img') ?? null;
    const hero = a?.querySelector<HTMLElement>('.pp-hero');
    if (!a || !heroImg || !hero || reduce || isLite()) { close(); return Promise.resolve(null); }
    const r0 = hero.getBoundingClientRect();
    const f = flyClone(heroImg, r0, () => r0, FLY);
    open = false;
    view.setAttribute('inert', '');
    view.setAttribute('aria-hidden', 'true');
    // the page clears around the photo, then the photo travels
    const gone = fadeSections(a, 200);
    return gone.done
      .then(() => {
        view.classList.remove('is-active');
        gone.cancel();
        reset(a);
        if (my !== token) { f.clone.remove(); return null; }
        const r1 = target.getBoundingClientRect();
        return fin(f.clone.animate([box(r0), box(r1)], { duration: FLY, easing: EASE, fill: 'forwards' }), FLY)
          .then(() => ready(target.querySelector('img')))
          .then(() => f.clone);
      })
      .catch(() => { f.clone.remove(); return null; });
  };

  const close = () => {
    if (!open) return;
    ++token;
    open = false;
    view.setAttribute('inert', '');
    view.setAttribute('aria-hidden', 'true');
    view.classList.remove('view-fade-in');
    view.classList.add('view-fade-out');
    setTimeout(() => {
      if (open) return;
      view.classList.remove('is-active', 'view-fade-out', 'is-staging');
      const a = slug ? articleOf(slug) : null;
      if (a) reset(a);
    }, 300);
  };

  return {
    open: () => { if (slug) openProject(slug, 'fade'); },
    close,
    isOpen: () => open,
    openProject,
    flyOut,
    current: () => slug,
  };
}
