/**
 * Bridge between the live site and the CMS (/admin):
 *  - ?preview: swaps in the unpublished draft saved by the CMS (same browser), so you can
 *    check changes on the real site before publishing. Runs before the router starts.
 *  - an owner-only "Edit" chip (only when signed in to the CMS in this browser) that opens
 *    the CMS on the section you're looking at.
 */
import { loadQuoteFonts } from '../lib/quote';
import { renderArticle, renderCard, projectBg, setMediaResolver } from '../lib/render';
import type { Project, Site } from '../lib/types';
import { initBlocks } from './blocks';

const SESSION_KEY = 'cms-session';
const PREVIEW_KEY = 'cms-preview';

const get = (o: unknown, path: string): unknown => path.split('.').reduce<unknown>((a, k) => (a == null ? a : (a as Record<string, unknown>)[k]), o);

export function applyPreview() {
  if (!new URLSearchParams(location.search).has('preview')) return false;
  let data: { site: Site; projects: Project[]; media?: Record<string, string> } | null = null;
  try { data = JSON.parse(localStorage.getItem(PREVIEW_KEY) || 'null'); } catch { /* bad json */ }
  if (!data) return false;
  const media = data.media ?? {};
  setMediaResolver((u) => media[u] ?? u);
  const s = data.site;
  document.querySelectorAll<HTMLElement>('[data-cms]').forEach((el) => {
    const key = el.dataset.cms!.replace(/^home\.about\.title$/, 'home.aboutTitle').replace(/^home\.projects\.title$/, 'home.projectsTitle');
    const v = get(s, key);
    if (typeof v === 'string') el.textContent = v;
  });
  document.querySelectorAll<HTMLElement>('[data-cms-html="hero.line1"]').forEach((el) => {
    el.innerHTML = s.hero.line1.replace(/[<>]/g, '').replace(/&/g, '<span class="hero__amp">&amp;</span>');
  });
  const aboutImg = document.querySelector<HTMLImageElement>('[data-cms-img="home.about.image"]');
  if (aboutImg) { aboutImg.src = media[s.home.aboutImage] ?? s.home.aboutImage; aboutImg.removeAttribute('srcset'); aboutImg.style.objectPosition = s.home.aboutFocus; }
  const ap = document.querySelector<HTMLImageElement>('.about__photo img');
  if (ap) ap.src = media[s.about.photo] ?? s.about.photo;
  const facts = document.querySelector('[data-cms-list="about.facts"]');
  if (facts) facts.innerHTML = s.about.facts.map((f) => `<div><dt>${f.label.replace(/</g, '&lt;')}</dt><dd>${f.value.replace(/</g, '&lt;')}</dd></div>`).join('');
  const skills = document.querySelector('[data-cms-list="about.skills"]');
  if (skills) skills.innerHTML = s.about.skills.map((k) => `<li>${k.replace(/</g, '&lt;')}</li>`).join('');
  document.documentElement.style.setProperty('--accent', s.appearance.accent);
  document.documentElement.style.setProperty('--glass-tint', String(s.appearance.glassStrength));
  document.documentElement.style.setProperty('--glass-frost', String(s.appearance.frost));
  // project pages: re-render every published article from the draft
  const pub = data.projects.filter((p) => p.status === 'published');
  // Projects grid: same card renderer as the build (titles, order, covers, logos, tags)
  const grid = document.querySelector<HTMLElement>('.projects__grid');
  if (grid) grid.innerHTML = pub.map((p, i) => renderCard(p, i, s.projectsPage, { tilt: s.projectsPage.hover === 'tilt' })).join('');
  document.querySelectorAll<HTMLElement>('.pp').forEach((a) => {
    const p = data!.projects.find((x) => x.slug === a.dataset.slug);
    if (p) { a.innerHTML = renderArticle(p, pub); const bg = projectBg(p); if (bg) a.dataset.bg = bg.join(','); else delete a.dataset.bg; }
  });
  loadQuoteFonts(document);
  initBlocks();
  const bar = document.createElement('div');
  bar.className = 'cms-preview-bar';
  bar.innerHTML = '<span>Previewing unpublished changes</span><a href="/admin/">Back to CMS</a>';
  document.body.append(bar);
  return true;
}

export function initEditChip() {
  let signed = false;
  try { signed = !!localStorage.getItem(SESSION_KEY); } catch { /* private mode */ }
  if (!signed || new URLSearchParams(location.search).has('preview')) return;
  const a = document.createElement('a');
  a.className = 'cms-edit-chip';
  a.innerHTML = '<span class="dot"></span><span>Edit</span>';
  const html = document.documentElement;
  const update = () => {
    const slug = location.pathname.match(/^\/projects\/([^/]+)/)?.[1];
    const target = slug ? `#/projects/${slug}` : html.classList.contains('view-about') ? '#/about' : html.classList.contains('view-projects') ? '#/projects' : '#/home';
    a.href = `/admin/${target}`;
    a.setAttribute('aria-label', `Edit this page in the CMS`);
  };
  update();
  window.addEventListener('viewchange', update);
  window.addEventListener('popstate', update);
  new MutationObserver(update).observe(html, { attributes: true, attributeFilter: ['class'] });
  document.body.append(a);
}
