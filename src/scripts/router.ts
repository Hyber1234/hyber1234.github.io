/**
 * In-place navigation between the site's views — no page loads, so the shader, audio and
 * game keep running and every change animates from what's on screen.
 *
 *   home            /
 *   projects        /#projects   (the home page, scrolled down to its opened Projects card)
 *   about           /#about
 *   lab             /#lab   (fullscreen canvas, grows out of its home card)
 *   project <slug>  /projects/<slug>/   (also a real static page for direct visits)
 *
 * Transitions: home ⇄ panel hand off through the panel's card ('flip'); between two views
 * the old one fades out while the new one fades in ('fade'); Projects → project flies the
 * card's photo into the project hero ('card'). The header never moves (it only narrows to
 * the project view's margins). While any other view is open, the home page fades away and its
 * animations pause; each view scrolls inside its own container under the header. Projects is part
 * of the home page: links scroll to it, and scrolling there updates the address (projects-panel.ts).
 */
import { createAbout } from './about';
import { createProjectsPanel } from './projects-panel';
import { createProjectView } from './project-view';
import { createLab } from './lab';
import { isLite } from './perf';
import { inkFor } from '../lib/color';

export type Mode = 'flip' | 'fade';
export interface ViewController { open(mode: Mode): void; close(mode: Mode): void; isOpen(): boolean }
type View = { kind: 'home' } | { kind: 'projects' } | { kind: 'about' } | { kind: 'lab' } | { kind: 'project'; slug: string };

const html = document.documentElement;
import { site } from '../lib/content';
const TITLE = site.meta.title;

/** true while the home grid is hidden (behind a view, or scrolled away) — loops on it can pause */
export const homeHidden = () => html.classList.contains('view-open') || html.classList.contains('home-away') || html.classList.contains('home-holding') || html.classList.contains('survival-open');

export function initRouter() {
  const header = document.querySelector<HTMLElement>('.header');
  const home = document.querySelector<HTMLElement>('.home');
  const projectsPanel = createProjectsPanel((open) => scrolled(open));
  const projectView = createProjectView();
  const slugs = new Set(Array.from(document.querySelectorAll<HTMLElement>('.pp')).map((a) => a.dataset.slug!));
  const titles = new Map(Array.from(document.querySelectorAll<HTMLElement>('.pp')).map((a) => [a.dataset.slug!, a.dataset.title!]));
  const about = createAbout(() => go({ kind: 'home' }));
  const lab = createLab(() => go({ kind: 'home' }));

  // views start one gap below the header
  const setTop = () => {
    if (!header) return;
    const gap = parseFloat(getComputedStyle(html).getPropertyValue('--gap')) || 16;
    html.style.setProperty('--view-top', `${header.offsetTop + header.offsetHeight + gap}px`);
  };
  setTop();
  window.addEventListener('resize', setTop);
  if (header) new ResizeObserver(setTop).observe(header);

  const parse = (url: URL): View | null => {
    if (url.origin !== location.origin) return null;
    const m = url.pathname.match(/^\/projects\/([^/]+)\/?$/);
    if (m && slugs.has(m[1])) return { kind: 'project', slug: m[1] };
    if (url.pathname !== '/' && url.pathname !== '/index.html') return null;
    if (url.hash === '#projects') return { kind: 'projects' };
    if (url.hash === '#about') return { kind: 'about' };
    if ((url.hash === '#playground' || url.hash === '#lab') && lab) return { kind: 'lab' };
    return { kind: 'home' };
  };
  const urlOf = (v: View) =>
    v.kind === 'project' ? `/projects/${v.slug}/` : v.kind === 'home' ? '/' : v.kind === 'lab' ? '/#playground' : `/#${v.kind}`;
  const same = (a: View, b: View) => a.kind === b.kind && (a.kind !== 'project' || a.slug === (b as { slug: string }).slug);

  let current: View = parse(new URL(location.href)) ?? { kind: 'home' };

  let baseAccent: string | undefined;
  const onHome = (v: View) => v.kind === 'home' || v.kind === 'projects';
  /** which view it is: the classes and the header's active link */
  const mark = (v: View) => {
    html.classList.toggle('view-open', !onHome(v));
    for (const k of ['projects', 'about', 'project', 'lab']) html.classList.toggle(`view-${k}`, v.kind === k);
    home?.toggleAttribute('inert', !onHome(v));
    document.querySelectorAll<HTMLElement>('.header__link').forEach((a) => {
      const on = a.dataset.view === v.kind || (a.dataset.view === 'projects' && v.kind === 'project');
      a.classList.toggle('is-active', on);
    });
  };
  /** the visitor scrolled Projects open or closed: same page, so only the link and the address follow */
  const scrolled = (open: boolean) => {
    const next: View = { kind: open ? 'projects' : 'home' };
    if (!onHome(current) || same(current, next)) return;
    current = next;
    mark(next);
    history.replaceState({ view: next }, '', urlOf(next));
  };
  const setChrome = (v: View) => {
    mark(v);
    document.title = v.kind === 'project' ? titles.get(v.slug) ?? TITLE : TITLE;
    // the background blends to the open project's colours (or back to the site's)
    const bg = v.kind === 'project' ? document.querySelector<HTMLElement>(`.pp[data-slug="${CSS.escape(v.slug)}"]`)?.dataset.bg : '';
    const detail = bg ? bg.split(',') : null;
    (window as unknown as { __bgPalette?: string[] | null }).__bgPalette = detail; // for a background that starts later
    // the accent follows the project's main colour (the middle one of its five)
    baseAccent ??= getComputedStyle(html).getPropertyValue('--accent').trim() || '#50ecff';
    const acc = detail ? detail[2] : baseAccent;
    html.style.setProperty('--accent', acc);
    html.style.setProperty('--accent-ink', inkFor(acc)); // text on accent fills (year badge, buttons)
    window.dispatchEvent(new CustomEvent('bgpalette', { detail }));
    window.dispatchEvent(new CustomEvent('viewchange', { detail: v }));
  };

  const ctl = (v: View) => (v.kind === 'projects' ? projectsPanel : v.kind === 'about' ? about : v.kind === 'lab' ? lab : v.kind === 'project' ? projectView : null);

  function go(next: View, opts: { push?: boolean; from?: HTMLElement | null } = {}) {
    const push = opts.push ?? true;
    if (same(current, next)) return;
    if (!html.classList.contains('revealed')) return; // mid-intro: ignore
    const prev = current;
    current = next;
    if (push) history.pushState({ view: next }, '', urlOf(next));
    html.classList.remove('skip-intro');
    setChrome(next);

    // project → project: the "Next project" photo flies into the new hero (or a crossfade)
    if (prev.kind === 'project' && next.kind === 'project') {
      projectView?.openProject(next.slug, opts.from ? 'card' : 'fade', opts.from);
      return;
    }
    // project → Projects: the hero photo flies back into its card, then the grid comes in
    if (prev.kind === 'project' && next.kind === 'projects' && projectView && projectsPanel) {
      const card = projectsPanel.cardFor(prev.slug);
      if (card) {
        projectsPanel.stage(card);
        projectView.flyOut(card).then((clone) => {
          if (current.kind !== 'projects') { clone?.remove(); return; }
          projectsPanel.reveal(card);
          clone?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' });
          setTimeout(() => clone?.remove(), 200);
        });
        return;
      }
    }

    // project → home: the project clears around its hero, the hero flies back into the home
    // Projects card, and only then does the home page fade in around it — nothing of the
    // project stays visible over the home page, and home content doesn't show early
    if (prev.kind === 'project' && next.kind === 'home' && projectView) {
      const card = document.querySelector<HTMLElement>('.nav-card.area-proj');
      if (card) {
        projectsPanel?.toTop();
        html.classList.add('home-holding');
        window.dispatchEvent(new CustomEvent('homecover', { detail: prev.slug })); // cycling covers: land on this one
        card.style.visibility = 'hidden';
        projectView.flyOut(card).then((clone) => {
          card.style.visibility = '';
          html.classList.remove('home-holding');
          window.dispatchEvent(new CustomEvent('viewchange', { detail: current })); // home loops resume
          // the card (a different photo) fades in under the landed hero photo
          clone?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 380, easing: 'ease', fill: 'forwards' });
          setTimeout(() => clone?.remove(), 420);
        });
        return;
      }
    }

    const fromHome = prev.kind === 'home';
    const toHome = next.kind === 'home';
    if (toHome && prev.kind !== 'projects') projectsPanel?.toTop(); // (the card a view shrinks back into has to be there)
    const scrolls = onHome(prev) && onHome(next); // home ⇄ Projects: the page scrolls, on every device
    ctl(prev)?.close(scrolls || (toHome && prev.kind !== 'project' && !isLite()) ? 'flip' : 'fade');
    if (next.kind === 'project') {
      projectView?.openProject(next.slug, prev.kind === 'projects' && opts.from ? 'card' : 'fade', opts.from);
    } else if (!toHome) {
      ctl(next)?.open(scrolls || (fromHome && !isLite()) ? 'flip' : 'fade');
    }
  }

  // start in the view the URL asks for (already styled open by the page / head script)
  setChrome(current);
  if (current.kind === 'projects' || current.kind === 'about' || current.kind === 'lab') ctl(current)?.open('fade');

  // every internal link to a view navigates in place
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element).closest<HTMLAnchorElement>('a[href]');
    if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
    const v = parse(new URL(a.href, location.href));
    if (!v) return;
    e.preventDefault();
    // the header "Projects" link leads back up when it's already open
    if (v.kind === current.kind && v.kind !== 'project' && a.classList.contains('header__link')) { go({ kind: 'home' }); return; }
    go(v, { from: a.matches('.pcard, .pp-next') ? a : null });
  });
  // the logo (its own hover handler stops the default) always leads home
  document.querySelector('.header__logo')?.addEventListener('click', () => go({ kind: 'home' }));
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    go(current.kind === 'project' ? { kind: 'projects' } : { kind: 'home' });
  });
  window.addEventListener('popstate', () => {
    const v = parse(new URL(location.href));
    if (v) go(v, { push: false });
  });
  history.replaceState({ view: current }, '', location.href);
}
