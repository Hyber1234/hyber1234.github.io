/** CMS shell: routing (hash based, no reloads), sidebar, top bar, publish dialog, toasts. */
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useStore, content, state, changes, publish, previewPayload, signOut, undo, redo, saveNow, load, LIVE_URL, toast } from './store';
import { I, Btn, Modal, Field, Area, useOutside, Pill, ago } from './ui';
import { SignIn } from './pages/signin';
import { ProjectsPage } from './pages/projects';
import { NewProject } from './pages/new-project';
import { Editor } from './pages/editor';
import { MediaPage } from './pages/media';
import { HomePage } from './pages/home';
import { AboutPage } from './pages/about';
import { SocialsPage } from './pages/socials';
import { AppearancePage } from './pages/appearance';
import { HistoryPage } from './pages/history';
import { SettingsPage } from './pages/settings';
import { TemplatesPage } from './pages/templates';
import { StoragePage, StorageMeter } from './pages/storage';

/* ---------- routing ---------- */
export const nav = (path: string) => { if (location.hash !== `#${path}`) location.hash = path; };
export function useRoute() {
  const get = () => (location.hash.replace(/^#/, '') || '/projects').split('/').filter(Boolean);
  const [r, set] = useState(get);
  useEffect(() => { const f = () => set(get()); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  return r;
}
/** the live site URL for a CMS path (dev: same origin; deployed admin: same origin) */
export const siteUrl = (path: string) => (location.host.endsWith('github.io') || location.hostname === 'localhost' || location.hostname === '127.0.0.1' ? path : LIVE_URL + path);

/* ---------- publish dialog (global) ---------- */
let openPublish: () => void = () => {};
export const showPublish = () => openPublish();

function PublishDialog({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const [note, setNote] = useState('');
  const list = changes();
  const p = s.publish;
  const busy = p?.phase === 'committing';
  if (p && p.phase !== 'error') {
    const done = p.phase === 'live';
    return (
      <Modal onClose={busy ? () => {} : onClose}>
        <h2>{p.notesOnly ? 'Notes saved' : done ? 'Your changes are live' : p.phase === 'failed' ? 'Build failed' : busy ? 'Publishing…' : 'Building the site…'}</h2>
        <div class="steps">
          <div class="step-line">{done ? <I n="circle-check" s={18} cls="ok-ic" /> : p.phase === 'failed' ? <I n="circle-x" s={18} /> : <span class="spin" />}<span class="grow ellipsis">{p.step}</span></div>
          <div class="progress"><i style={{ width: `${p.phase === 'committing' ? Math.round(p.progress * 70) : p.phase === 'building' ? 85 : 100}%` }} /></div>
          <p>{p.phase === 'building' ? 'GitHub Pages is rebuilding the site — usually 40–60 seconds. You can close this and keep working.' : p.notesOnly ? 'They stay in the CMS. Nothing on the live site changed.' : done ? 'Visitors now see the new version (refresh if a tab was already open).' : p.phase === 'failed' ? 'The commit was saved but the site build failed. Open the build log to see why.' : 'Uploading files and saving one commit to GitHub.'}</p>
        </div>
        <div class="dialog__actions">
          {p.url && <a class="btn btn--ghost grow" href={p.url} target="_blank" rel="noopener"><I n="brand-github" s={15} />{p.phase === 'failed' || p.phase === 'live' ? 'Build log' : 'View commit'}</a>}
          {done && <a class="btn" href={siteUrl('/')} target="_blank" rel="noopener"><I n="external-link" s={15} />Open site</a>}
          <Btn kind={done ? 'primary' : 'secondary'} disabled={busy} onClick={() => { if (!busy) { if (done || p.phase === 'failed') state.publish = null; onClose(); } }}>{done ? 'Done' : 'Close'}</Btn>
        </div>
      </Modal>
    );
  }
  return (
    <Modal onClose={onClose}>
      <div class="col" style={{ gap: '6px' }}>
        <h2>{list.length ? `Publish ${list.length} change${list.length > 1 ? 's' : ''}` : 'Nothing to publish'}</h2>
        <p>{list.length ? `Your changes go live on ${LIVE_URL.replace('https://', '')} in about a minute.` : 'Everything matches the live site.'}</p>
      </div>
      {p?.phase === 'error' && <div class="note note--bad"><I n="triangle-alert" s={14} /><span>{p.error}</span></div>}
      {list.length > 0 && (
        <div class="change-list" style={{ maxHeight: '320px', overflowY: 'auto' }}>
          {list.map((c) => (
            <div class="change">
              <span class="change__icon" style={{ background: `${c.color}1f`, color: c.color }}><I n={c.icon} s={14} /></span>
              <span class="change__text"><b>{c.title}</b><span>{c.desc}</span></span>
              <button type="button" class="link-btn" style={{ color: '#ffffff80' }} onClick={() => { c.revert(); toast(`Reverted “${c.title}”.`, 'info'); }}>Undo</button>
            </div>
          ))}
        </div>
      )}
      {list.length > 0 && <Field label="Note (optional)"><Area rows={2} value={note} onInput={setNote} placeholder="What changed? (shown in Publish history)" /></Field>}
      <div class="dialog__actions">
        {list.length > 0 && <button type="button" class="link-btn grow" onClick={() => { previewPayload(); window.open(siteUrl('/?preview'), '_blank'); }}><I n="eye" s={14} />Preview first</button>}
        <Btn onClick={onClose}>Cancel</Btn>
        {list.length > 0 && <Btn kind="primary" icon="cloud-upload" busy={busy} onClick={() => { state.publish = null; publish(note); }}>Publish now</Btn>}
      </div>
    </Modal>
  );
}

/* ---------- chrome ---------- */
/** what the list of unpublished changes depends on */
const diff = (s: typeof state) => [s.draft, s.remote, s.uploads, s.deletions, s.publish];
export function PublishButton() {
  useStore(diff);
  const n = changes().length;
  return <Btn kind="primary" icon="cloud-upload" onClick={showPublish}>Publish{n ? ` (${n})` : ''}</Btn>;
}
export function ChangesStatus() {
  const s = useStore(diff);
  const n = changes().length;
  const building = s.publish?.phase === 'building' || s.publish?.phase === 'committing';
  return (
    <button type="button" class={`cms-changes ${n ? '' : 'is-clean'}`} onClick={showPublish} title="Review changes">
      {building ? <span class="spin" style={{ width: '10px', height: '10px' }} /> : <i />}
      {building ? 'Publishing…' : n ? `${n} unpublished change${n > 1 ? 's' : ''}` : 'All changes live'}
    </button>
  );
}
export function TopBar({ crumbs, site, children }: { crumbs: [string, string?][]; site?: string; children?: ComponentChildren }) {
  return (
    <div class="cms-top">
      <div class="cms-crumbs">
        {crumbs.map(([label, href], i) => (
          <>
            {i > 0 && <I n="chevron-right" s={14} />}
            {i === crumbs.length - 1 ? <b>{label}</b> : <a href={href ?? '#'}>{label}</a>}
          </>
        ))}
      </div>
      <ChangesStatus />
      {children}
      {site && <Btn icon="eye" title="Preview your unpublished changes on the real site" onClick={() => { previewPayload(); window.open(siteUrl(`${site.split('#')[0] || '/'}?preview${site.includes('#') ? '#' + site.split('#')[1] : ''}`), '_blank'); }}>Preview</Btn>}
      {site && <a class="btn" href={siteUrl(site)} target="_blank" rel="noopener" title="Open the live page"><I n="external-link" s={15} />View on site</a>}
      <PublishButton />
    </div>
  );
}
export function Header({ title, sub, children }: { title: string; sub: string; children?: ComponentChildren }) {
  return <div class="cms-head"><div class="cms-head__text"><h1 class="cms-title">{title}</h1><p class="cms-sub">{sub}</p></div>{children}</div>;
}

function Sidebar({ route }: { route: string[] }) {
  const s = useStore(content);
  const [menu, setMenu] = useState(false);
  const ref = useOutside(menu, () => setMenu(false));
  const d = s.draft;
  const n = changes().length;
  const item = (icon: string, label: string, path: string, count?: string | number, badge?: number) => (
    <a class={`cms-nav ${route[0] === path ? 'is-on' : ''}`} href={`#/${path}`}><I n={icon} s={16} /><span>{label}</span>{badge ? <span class="badge">{badge}</span> : count !== undefined && <em>{count}</em>}</a>
  );
  return (
    <aside class="cms-side">
      <a class="cms-brand" href={siteUrl('/')} target="_blank" rel="noopener" title="Open the live site">
        <span class="cms-logo">G</span>
        <span><b class="cms-brand__name">Portfolio CMS</b><span class="cms-brand__site">{LIVE_URL.replace('https://', '')} ↗</span></span>
      </a>
      <nav class="cms-group">
        <span class="cms-group__label">Content</span>
        {item('layers', 'Projects', 'projects', d?.projects.length)}
        {item('layout-template', 'Templates', 'templates')}
        {item('image', 'Media library', 'media')}
        {item('house', 'Home page', 'home')}
        {item('user', 'About', 'about')}
        {item('at-sign', 'Socials & contact', 'socials')}
      </nav>
      <nav class="cms-group">
        <span class="cms-group__label">Site</span>
        {item('palette', 'Appearance', 'appearance')}
        {item('history', 'Publish history', 'history', undefined, n || undefined)}
        {item('hard-drive', 'Storage', 'storage')}
        {item('settings', 'Settings', 'settings')}
      </nav>
      <nav class="cms-group">
        <span class="cms-group__label">Go to</span>
        <a class="cms-nav" href={siteUrl('/')}><I n="arrow-left" s={16} /><span>Back to homepage</span></a>
        <a class="cms-nav" href={siteUrl('/')} target="_blank" rel="noopener"><I n="external-link" s={16} /><span>Live site in new tab</span></a>
      </nav>
      <div class="cms-side__spacer" />
      <StorageMeter />
      <div ref={ref} style={{ position: 'relative' }}>
        {menu && (
          <div class="cms-menu" style={{ bottom: '56px', left: 0, right: 0 }}>
            <a href={`https://github.com/${s.session?.repo}`} target="_blank" rel="noopener"><I n="brand-github" s={15} />Repository on GitHub</a>
            <a href="#/settings"><I n="settings" s={15} />Settings</a>
            <button type="button" onClick={() => { load(); setMenu(false); }}><I n="refresh-cw" s={15} />Reload from GitHub</button>
            <hr />
            <button type="button" onClick={() => { if (!n || confirm('Sign out? Your unpublished changes stay saved in this browser.')) signOut(); }}><I n="log-out" s={15} />Sign out</button>
            <button type="button" class="danger" onClick={() => { if (confirm('Sign out and discard all unpublished changes in this browser?')) signOut(true); }}><I n="trash-2" s={15} />Sign out & discard draft</button>
          </div>
        )}
        <button type="button" class="cms-account" onClick={() => setMenu(!menu)} aria-haspopup="menu">
          {s.session?.avatar ? <img src={s.session.avatar} alt="" /> : <span class="cms-logo">{(s.session?.login ?? '?')[0].toUpperCase()}</span>}
          <span class="grow" style={{ minWidth: 0 }}><b class="ellipsis">{s.session?.name}</b><span class="ellipsis">@{s.session?.login} · {s.session?.branch}</span></span>
          <I n="chevrons-up-down" s={14} />
        </button>
      </div>
    </aside>
  );
}

function Toasts() {
  const s = useStore((x) => [x.toasts]);
  return (
    <div class="toasts" aria-live="polite">
      {s.toasts.map((t) => (
        <div class={`toast toast--${t.kind}`} key={t.id}>
          <I n={t.kind === 'ok' ? 'circle-check' : t.kind === 'err' ? 'circle-alert' : 'info'} s={16} />
          <span>{t.text}</span>
          {t.action && <button class="link-btn" type="button" onClick={t.action.run}>{t.action.label}</button>}
        </div>
      ))}
    </div>
  );
}

export function App() {
  const s = useStore((x) => [x.session?.token, x.status, x.error, x.prefs]);
  const route = useRoute();
  const [pub, setPub] = useState(false);
  openPublish = () => setPub(true);

  useEffect(() => { if (s.session && s.status === 'signedout') load(); }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const editable = t.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); saveNow(); toast('Draft saved in this browser.', 'info'); }
      if (editable || e.defaultPrevented) return;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  if (!s.session) return <SignIn />;
  if (s.status === 'loading' || (s.status === 'signedout' && s.session)) return <div class="cms-app"><div class="loading"><div><span class="spin" />Loading content from GitHub…</div></div></div>;
  if (s.status === 'error') return (
    <div class="cms-app"><div class="loading"><div class="col" style={{ alignItems: 'center', maxWidth: '460px', textAlign: 'center' }}>
      <I n="cloud-off" s={28} /><b style={{ fontSize: '16px' }}>Couldn't load the content</b><span class="muted">{s.error}</span>
      <div class="row" style={{ flex: 'none' }}><Btn kind="primary" icon="refresh-cw" onClick={load}>Try again</Btn><Btn onClick={() => signOut()}>Sign out</Btn><a class="btn" href={siteUrl('/')}>Back to homepage</a></div>
    </div></div></div>
  );

  const [a, b, c] = route;
  let page: ComponentChildren;
  const full = a === 'projects' && b && b !== 'new';
  if (a === 'projects' && b === 'new') page = <NewProject template={c} />;
  else if (a === 'projects' && b) page = <Editor slug={b} tab={(c as 'basics' | 'content' | 'display' | 'seo') ?? 'content'} />;
  else if (a === 'templates') page = <TemplatesPage />;
  else if (a === 'media') page = <MediaPage />;
  else if (a === 'home') page = <HomePage />;
  else if (a === 'about') page = <AboutPage />;
  else if (a === 'socials') page = <SocialsPage />;
  else if (a === 'appearance') page = <AppearancePage />;
  else if (a === 'history') page = <HistoryPage />;
  else if (a === 'storage') page = <StoragePage />;
  else if (a === 'settings') page = <SettingsPage />;
  else page = <ProjectsPage />;

  return (
    <div class="cms-app" style={{ '--ui': `'${s.prefs.uiFont}'` } as Record<string, string>}>
      {!full && <Sidebar route={route} />}
      {full ? page : <main class="cms-main">{page}</main>}
      {pub && <PublishDialog onClose={() => setPub(false)} />}
      <Toasts />
    </div>
  );
}
export { Pill, ago };
