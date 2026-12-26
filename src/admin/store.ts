/**
 * CMS state: GitHub session, the published ("remote") content, your working draft
 * (autosaved to this browser), pending uploads (IndexedDB), undo history, toasts and
 * the publish pipeline.
 */
import { useEffect, useState } from 'preact/hooks';
import { GitHub, GitHubError, b64encode, type Session } from './github';
import type { LabItem, Project, Site } from '../lib/types';
import { setMediaResolver } from '../lib/render';
import { setLabResolver } from '../lib/lab';

export const SITE_PATH = 'src/content/site.json';
export const PROJECTS_PATH = 'src/content/projects.json';
export const MEDIA_DIR = 'public/media';
/** planning notes: { slug: items }. Outside src/ and public/, so the site build never sees them */
export const NOTES_PATH = 'cms/notes.json';
/** pictures on the notes board: cms/refs/<name>, written `ref:<name>` in the notes */
export const REFS_DIR = 'cms/refs';
export const isRef = (u: string) => u.startsWith('ref:');
export const DEFAULT_REPO = 'Hyber1234/hyber1234.github.io';
export const LIVE_URL = 'https://hyber1234.github.io';

export interface Draft { site: Site; projects: Project[] }
export interface Upload { url: string; path: string; name: string; type: string; size: number; base64: string; blob: string; width?: number; height?: number; created: number }
export interface RepoMedia { name: string; path: string; size: number; url: string }
export interface Toast { id: number; kind: 'ok' | 'err' | 'info'; text: string; action?: { label: string; run: () => void } }
export interface PublishState { step: string; progress: number; phase: 'committing' | 'building' | 'live' | 'failed' | 'error'; /** only planning notes: nothing to rebuild */ notesOnly?: boolean; sha?: string; url?: string; error?: string; startedAt: number }
export interface Change { id: string; icon: string; color: string; title: string; desc: string; revert: () => void }

export interface StoredFile { path: string; size: number; sha: string }
export interface Storage { files: StoredFile[]; /** repository with its whole history, bytes */ repo: number; /** the built site, bytes (0 = unknown) */ built: number; at: number; error?: string }

interface State {
  session: Session | null;
  status: 'signedout' | 'loading' | 'ready' | 'error';
  error: string;
  remote: (Draft & { siteSha: string; projectsSha: string; notesSha: string; loadedAt: number }) | null;
  repoMedia: RepoMedia[];
  draft: Draft | null;
  uploads: Record<string, Upload>;
  deletions: string[];
  savedAt: number;
  past: Draft[];
  future: Draft[];
  toasts: Toast[];
  publish: PublishState | null;
  storage: Storage | null;
  prefs: { optimise: boolean; warnLeave: boolean; uiFont: string };
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const SESSION_KEY = 'cms-session';
const PREFS_KEY = 'cms-prefs';
const OWNER_KEY = 'cms-owner';
const draftKey = (s: Session) => `cms-draft:${s.repo}:${s.branch}`;

const loadSession = (): Session | null => {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; }
};
const loadPrefs = () => { try { return { optimise: true, warnLeave: true, uiFont: 'Inter Tight', ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') }; } catch { return { optimise: true, warnLeave: true, uiFont: 'Inter Tight' }; } };

export const state: State = {
  session: loadSession(),
  status: 'signedout',
  error: '',
  remote: null,
  repoMedia: [],
  draft: null,
  uploads: {},
  deletions: [],
  savedAt: 0,
  past: [],
  future: [],
  toasts: [],
  publish: null,
  storage: null,
  prefs: loadPrefs(),
};

/* ---------- subscription ---------- */
const subs = new Set<() => void>();
let queued = false;
export function emit() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => { queued = false; subs.forEach((f) => f()); });
}
export function useStore() {
  const [, set] = useState(0);
  useEffect(() => { const f = () => set((n) => n + 1); subs.add(f); return () => { subs.delete(f); }; }, []);
  return state;
}
export const gh = () => new GitHub(state.session!);

/* ---------- toasts ---------- */
let toastId = 0;
export function toast(text: string, kind: Toast['kind'] = 'ok', action?: Toast['action']) {
  const t = { id: ++toastId, kind, text, action };
  state.toasts = [...state.toasts, t];
  emit();
  setTimeout(() => { state.toasts = state.toasts.filter((x) => x.id !== t.id); emit(); }, kind === 'err' ? 7000 : action && text.length > 80 ? 15000 : 4000);
}
export const errText = (e: unknown) => (e instanceof GitHubError || e instanceof Error ? e.message : String(e));

/* ---------- media resolution (pending uploads → blob, repo files → raw GitHub) ---------- */
export function resolveMedia(u: string): string {
  if (!u) return '';
  const up = state.uploads[u];
  if (up) return up.blob;
  if (isRef(u)) return state.session ? new GitHub(state.session).rawUrl(`${REFS_DIR}/${u.slice(4)}`) : '';
  if (u.startsWith('/media/') && state.session) return new GitHub(state.session).rawUrl(`public${u}`);
  if (u.startsWith('/') && !u.startsWith('//') && typeof location !== 'undefined' && !location.host.endsWith('github.io')) return LIVE_URL + u;
  return u;
}
setMediaResolver(resolveMedia);
setLabResolver(resolveMedia);

/* ---------- IndexedDB for pending uploads ---------- */
const idb = (): Promise<IDBDatabase> => new Promise((res, rej) => {
  const r = indexedDB.open('cms', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('uploads', { keyPath: 'url' });
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
async function idbAll(): Promise<Upload[]> {
  const db = await idb();
  return new Promise((res) => { const q = db.transaction('uploads').objectStore('uploads').getAll(); q.onsuccess = () => res(q.result as Upload[]); q.onerror = () => res([]); });
}
async function idbPut(u: Upload) { const db = await idb(); db.transaction('uploads', 'readwrite').objectStore('uploads').put({ ...u, blob: '' }); }
async function idbDel(url: string) { const db = await idb(); db.transaction('uploads', 'readwrite').objectStore('uploads').delete(url); }
async function idbClear() { const db = await idb(); db.transaction('uploads', 'readwrite').objectStore('uploads').clear(); }
const blobUrl = (u: Upload) => { const bin = atob(u.base64); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return URL.createObjectURL(new Blob([a], { type: u.type })); };

/* ---------- session / loading ---------- */
export async function signIn(token: string, repo: string, branch: string, remember: boolean) {
  const g = new GitHub({ token, repo, branch });
  const user = await g.user();
  const info = await g.repoInfo();
  if (!info.permissions?.push) throw new Error(`This token can read ${repo} but can't write to it. Give it “Contents: Read and write” access.`);
  const s: Session = { token, repo, branch: branch || info.default_branch, login: user.login, avatar: user.avatar_url, name: user.name || user.login };
  await new GitHub(s).getFile(SITE_PATH).catch(() => { throw new Error(`${SITE_PATH} wasn't found on branch “${s.branch}”.`); });
  await g.canWrite();
  (remember ? localStorage : sessionStorage).setItem(SESSION_KEY, JSON.stringify(s));
  if (!remember) localStorage.removeItem(SESSION_KEY);
  // a non-secret marker so the live site still offers the owner's Edit buttons when this sign-in
  // is tab-only or has expired (they then lead back here instead of vanishing)
  localStorage.setItem(OWNER_KEY, s.login || 'owner');
  state.session = s;
  await load();
}
/** `manual` = the owner pressed Sign out (forget the owner marker too); an expired token keeps it */
export function signOut(forgetDraft = false, manual = true) {
  if (state.session && forgetDraft) { localStorage.removeItem(draftKey(state.session)); idbClear(); }
  if (manual) localStorage.removeItem(OWNER_KEY);
  localStorage.removeItem(SESSION_KEY);
  sessionStorage.removeItem(SESSION_KEY);
  Object.assign(state, { session: null, status: 'signedout', remote: null, draft: null, uploads: {}, deletions: [], past: [], future: [] });
  emit();
}
export async function switchBranch(repo: string, branch: string) {
  if (!state.session) return;
  const s = { ...state.session, repo, branch };
  const g = new GitHub(s);
  const info = await g.repoInfo();
  if (!info.permissions?.push) throw new Error(`No write access to ${repo}.`);
  await g.getFile(SITE_PATH, branch);
  state.session = s;
  (localStorage.getItem(SESSION_KEY) ? localStorage : sessionStorage).setItem(SESSION_KEY, JSON.stringify(s));
  await load();
}

/* ---------- planning notes: `project.notes` while editing, their own file in the repository ---------- */
type NotesFile = Record<string, LabItem[]>;
/** projects without their notes: exactly what the site gets */
export const bare = (l: Project[]): Project[] => l.map(({ notes: _n, ...p }) => p);
const notesOf = (l: Project[]): NotesFile => Object.fromEntries(l.filter((p) => p.notes?.length).map((p) => [p.slug, p.notes!]));
const getNotes = (g: GitHub) => g.getFile(NOTES_PATH).catch((e) => { if (e instanceof GitHubError && e.status === 404) return { content: '{}', sha: '' }; throw e; });
/** changing notes doesn't touch the project's "updated" date: nothing on the site changed */
export const updateNotes = (slug: string, items: LabItem[], key = '') => edit((d) => {
  const p = d.projects.find((x) => x.slug === slug);
  if (!p) return;
  if (items.length) p.notes = clone(items); else delete p.notes;
}, key && `notes.${slug}.${key}`);

export async function load() {
  if (!state.session) { state.status = 'signedout'; emit(); return; }
  state.status = 'loading';
  state.error = '';
  emit();
  try {
    const g = gh();
    const [sf, pf, media, nf] = await Promise.all([g.getFile(SITE_PATH), g.getFile(PROJECTS_PATH), g.listDir(MEDIA_DIR), getNotes(g)]);
    const site = JSON.parse(sf.content) as Site;
    const projects = JSON.parse(pf.content) as Project[];
    const notes = JSON.parse(nf.content) as NotesFile;
    for (const p of projects) if (notes[p.slug]?.length) p.notes = notes[p.slug];
    site.media ??= {};
    state.remote = { site, projects, siteSha: sf.sha, projectsSha: pf.sha, notesSha: nf.sha, loadedAt: Date.now() };
    state.repoMedia = media.filter((m) => m.type === 'file').map((m) => ({ name: m.name, path: m.path, size: m.size, url: `/media/${m.name}` }));
    // restore the autosaved draft (if it was based on this or an older version, keep it)
    let saved: SavedDraft | null = null;
    try { saved = JSON.parse(localStorage.getItem(draftKey(state.session)) || 'null'); } catch { /* none */ }
    // A draft saved on top of an older version of the content (published since — from the
    // CMS in another browser, or by a commit) would hide those changes. Load what's published
    // instead and set the old draft aside, restorable from the toast.
    if (saved && (saved.base?.siteSha !== sf.sha || saved.base?.projectsSha !== pf.sha || (saved.base?.notesSha ?? '') !== nf.sha)) {
      if (same(saved.site, site) && same(saved.projects, projects) && !saved.deletions?.length) saved = null;
      else {
        const stale = saved;
        const bk = `cms-draft-backup:${state.session.repo}:${state.session.branch}`;
        try { localStorage.setItem(bk, JSON.stringify(stale)); } catch { /* storage full */ }
        localStorage.removeItem(draftKey(state.session));
        saved = null;
        setTimeout(() => toast('The site changed since your last unpublished edits, so the CMS loaded the latest published content. Your older draft was set aside.', 'info', { label: 'Restore old draft', run: () => restoreDraft(stale) }), 600);
      }
    }
    state.draft = saved ? { site: saved.site, projects: saved.projects } : clone({ site, projects });
    state.deletions = saved?.deletions ?? [];
    state.savedAt = saved?.savedAt ?? 0;
    const ups = await idbAll().catch(() => [] as Upload[]);
    state.uploads = Object.fromEntries(ups.map((u) => [u.url, { ...u, blob: blobUrl(u) }]));
    state.past = []; state.future = [];
    state.status = 'ready';
    try { const u = await g.user(); state.session = { ...state.session!, login: u.login, avatar: u.avatar_url, name: u.name || u.login }; } catch { /* keep */ }
    loadStorage();
    g.canWrite().catch((e) => toast(errText(e), 'err'));
  } catch (e) {
    state.status = 'error';
    state.error = errText(e);
    if (e instanceof GitHubError && e.status === 401) signOut(false, false);
  }
  emit();
}

/* ---------- editing + undo ---------- */
let saveTimer = 0;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    if (!state.session || !state.draft) return;
    state.savedAt = Date.now();
    try {
      localStorage.setItem(draftKey(state.session), JSON.stringify(draftRecord()));
    } catch {
      toast('Could not autosave — browser storage is full.', 'err');
    }
    emit();
  }, 400);
}
export function saveNow() { persist(); clearTimeout(saveTimer); if (state.session && state.draft) { state.savedAt = Date.now(); localStorage.setItem(draftKey(state.session), JSON.stringify(draftRecord())); emit(); } }
/** what the autosave stores: the draft plus the published version it was made on top of */
type SavedDraft = { site: Site; projects: Project[]; deletions: string[]; savedAt: number; base?: { siteSha: string; projectsSha: string; notesSha?: string } };
const draftRecord = (): SavedDraft => ({ ...state.draft!, deletions: state.deletions, savedAt: state.savedAt, base: { siteSha: state.remote?.siteSha ?? '', projectsSha: state.remote?.projectsSha ?? '', notesSha: state.remote?.notesSha ?? '' } });
/** bring back a draft that was set aside because the published content had moved on */
export function restoreDraft(d: SavedDraft) {
  if (!state.session) return;
  state.past = state.draft ? [...state.past, clone(state.draft)] : state.past;
  state.draft = { site: d.site, projects: d.projects };
  state.deletions = d.deletions ?? [];
  saveNow();
  toast('Old draft restored. Publishing it will replace the newer published content.', 'info');
}

let lastKey = '', lastAt = 0;
/** mutate the draft; edits with the same key within a second merge into one undo step */
export function edit(fn: (d: Draft) => void, key = '') {
  if (!state.draft) return;
  const now = Date.now();
  if (!(key && key === lastKey && now - lastAt < 1000)) {
    state.past = [...state.past.slice(-99), clone(state.draft)];
    state.future = [];
  }
  lastKey = key; lastAt = now;
  const d = clone(state.draft);
  fn(d);
  state.draft = d;
  persist();
  emit();
}
export function undo() {
  if (!state.past.length || !state.draft) return;
  state.future = [clone(state.draft), ...state.future];
  state.draft = state.past[state.past.length - 1];
  state.past = state.past.slice(0, -1);
  lastKey = '';
  persist(); emit();
}
export function redo() {
  if (!state.future.length || !state.draft) return;
  state.past = [...state.past, clone(state.draft)];
  state.draft = state.future[0];
  state.future = state.future.slice(1);
  lastKey = '';
  persist(); emit();
}
export const setSite = <K extends keyof Site>(k: K, v: Site[K], key = `site.${String(k)}`) => edit((d) => { d.site[k] = v; }, key);
export const updateProject = (slug: string, fn: (p: Project) => void, key = '') => edit((d) => { const p = d.projects.find((x) => x.slug === slug); if (p) { fn(p); p.updated = new Date().toISOString(); } }, key);

/* ---------- uploads ---------- */
const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 40) || 'file';
const readB64 = (blob: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
async function toWebp(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  const bmp = await createImageBitmap(file);
  const max = 2400, k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/webp', 0.86));
  if (!blob) throw new Error('Could not convert the image.');
  return { blob, width: w, height: h };
}
export const ACCEPT = { image: 'image/png,image/jpeg,image/webp,image/avif,image/gif,image/svg+xml', video: 'video/mp4,video/webm', gif: 'image/gif,image/webp,video/mp4,video/webm', any: 'image/*,video/mp4,video/webm,application/pdf', html: '.html,.htm,text/html' };
const MAX_MB = 25;

/** stage a file for publishing; returns its final site URL (/media/…) */
export async function uploadFile(file: File, opts: { kind?: 'image' | 'video' | 'gif' | 'any' | 'pdf' | 'html' } = {}): Promise<string> {
  const kind = opts.kind ?? 'image';
  const isHtml = /^text\/html/.test(file.type) || /\.html?$/i.test(file.name);
  const okType = kind === 'html' ? isHtml
    : kind === 'pdf' ? /pdf/.test(file.type)
    : kind === 'video' ? /^video\//.test(file.type)
    : kind === 'gif' ? /^(image\/(gif|webp)|video\/)/.test(file.type)
    : kind === 'any' ? /^(image|video)\/|pdf/.test(file.type)
    : /^image\//.test(file.type);
  if (!okType) throw new Error(`“${file.name}” isn't a supported ${kind === 'pdf' ? 'PDF' : kind === 'html' ? 'HTML' : kind} file.`);
  if (file.size > MAX_MB * 1024 * 1024) throw new Error(`“${file.name}” is ${(file.size / 1048576).toFixed(1)} MB — the limit is ${MAX_MB} MB.`);
  let blob: Blob = isHtml && kind === 'html' ? new Blob([file], { type: 'text/html' }) : file, ext = (file.name.split('.').pop() || 'bin').toLowerCase(), width: number | undefined, height: number | undefined;
  const convertible = /^image\/(png|jpeg|avif)$/.test(file.type) || (file.type === 'image/webp' && kind !== 'gif');
  if (isHtml) ext = 'html';
  else if (state.prefs.optimise && convertible) {
    const r = await toWebp(file);
    blob = r.blob; ext = 'webp'; width = r.width; height = r.height;
  } else if (/^image\//.test(file.type) && file.type !== 'image/svg+xml') {
    try { const b = await createImageBitmap(file); width = b.width; height = b.height; } catch { /* svg etc */ }
  }
  const base = slugify(file.name.replace(/\.[^.]+$/, ''));
  const name = `${base}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
  const url = `/media/${name}`;
  const up: Upload = { url, path: `${MEDIA_DIR}/${name}`, name, type: blob.type || file.type, size: blob.size, base64: await readB64(blob), blob: URL.createObjectURL(blob), width, height, created: Date.now() };
  state.uploads = { ...state.uploads, [url]: up };
  await idbPut(up).catch(() => toast('Upload kept in memory only (browser storage unavailable) — publish before closing the tab.', 'info'));
  emit();
  return url;
}
/** stage a picture for the notes board (kept in cms/refs, never on the site) */
export async function stageRef(name: string, blob: Blob, type: string): Promise<string> {
  if (blob.size > MAX_MB * 1024 * 1024) throw new Error(`“${name}” is too big (${(blob.size / 1048576).toFixed(1)} MB, the limit is ${MAX_MB} MB).`);
  const url = `ref:${name}`;
  const up: Upload = { url, path: `${REFS_DIR}/${name}`, name, type, size: blob.size, base64: await readB64(blob), blob: URL.createObjectURL(blob), created: Date.now() };
  state.uploads = { ...state.uploads, [url]: up };
  await idbPut(up).catch(() => toast('Picture kept in memory only (browser storage unavailable) — publish before closing the tab.', 'info'));
  emit();
  return url;
}
const refUsed = (url: string, ...drafts: (Draft | null)[]) => drafts.some((d) => d?.projects.some((p) => p.notes?.some((i) => i.src === url || i.poster === url)));
export function discardUpload(url: string) {
  const u = state.uploads[url];
  if (u) URL.revokeObjectURL(u.blob);
  const { [url]: _, ...rest } = state.uploads;
  state.uploads = rest;
  idbDel(url);
  emit();
}

/* ---------- media usage ---------- */
export interface Usage { label: string; href: string }
export function usageOf(url: string, d: Draft | null = state.draft): Usage[] {
  if (!d || !url) return [];
  const out: Usage[] = [];
  const s = d.site;
  if (s.home.aboutImage === url) out.push({ label: 'Home · About me card', href: '#/home' });
  if (s.home.projectsCover === url) out.push({ label: 'Home · Projects card', href: '#/home' });
  if (s.home.mockups.includes(url)) out.push({ label: 'Home · Mockups carousel', href: '#/home' });
  if (s.about.photo === url) out.push({ label: 'About panel · portrait', href: '#/about' });
  if (s.about.resume === url) out.push({ label: 'About · résumé', href: '#/about' });
  if (s.meta.shareImage === url) out.push({ label: 'Settings · share image', href: '#/settings' });
  if (s.meta.favicon === url) out.push({ label: 'Settings · favicon', href: '#/settings' });
  for (const p of d.projects) {
    if (p.cover === url) out.push({ label: `${p.title} · cover`, href: `#/projects/${p.slug}/basics` });
    if (p.logo === url) out.push({ label: `${p.title} · logo`, href: `#/projects/${p.slug}/basics` });
    if (p.hoverVideo === url) out.push({ label: `${p.title} · hover video`, href: `#/projects/${p.slug}/basics` });
    if (p.seo.shareImage === url) out.push({ label: `${p.title} · share image`, href: `#/projects/${p.slug}/seo` });
    const n = p.blocks.filter((b) => JSON.stringify(b).includes(`"${url}"`)).length;
    if (n) out.push({ label: `${p.title} · ${n} block${n > 1 ? 's' : ''}`, href: `#/projects/${p.slug}/content` });
  }
  for (const t of s.templates ?? []) if (JSON.stringify(t).includes(`"${url}"`)) out.push({ label: `Template · ${t.name}`, href: '#/templates' });
  return out;
}
export function replaceEverywhere(from: string, to: string) {
  edit((d) => {
    const s = JSON.stringify({ site: d.site, projects: d.projects }).split(JSON.stringify(from)).join(JSON.stringify(to));
    const r = JSON.parse(s);
    d.site = r.site; d.projects = r.projects;
    if (d.site.media[from]) { d.site.media[to] = { ...d.site.media[from], ...(d.site.media[to] ?? {}) }; }
  });
}

/* ---------- changes vs published ---------- */
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const SITE_SECTIONS: { keys: (keyof Site)[]; title: string; icon: string }[] = [
  { keys: ['hero', 'home'], title: 'Home page', icon: 'house' },
  { keys: ['about'], title: 'About', icon: 'user' },
  { keys: ['contact', 'socials', 'linesBar'], title: 'Socials & contact', icon: 'at-sign' },
  { keys: ['appearance'], title: 'Appearance', icon: 'palette' },
  { keys: ['projectsPage'], title: 'Projects page settings', icon: 'layout-grid' },
  { keys: ['meta'], title: 'Site settings', icon: 'settings' },
  { keys: ['media'], title: 'Media details (alt text, crop)', icon: 'images' },
  { keys: ['templates'], title: 'Templates', icon: 'layout-template' },
];
export function changes(): Change[] {
  const r = state.remote, d = state.draft;
  if (!r || !d) return [];
  const out: Change[] = [];
  for (const sec of SITE_SECTIONS) {
    const changed = sec.keys.filter((k) => !same(r.site[k], d.site[k]));
    if (changed.length) out.push({
      id: `site:${sec.title}`, icon: sec.icon, color: '#50ECFF', title: sec.title, desc: `Edited ${changed.map(String).join(', ')}`,
      revert: () => edit((x) => { for (const k of sec.keys) (x.site as unknown as Record<string, unknown>)[k] = clone(r.site[k]); }),
    });
  }
  for (const p of d.projects) {
    const rp = r.projects.find((x) => x.slug === p.slug);
    if (!rp) {
      out.push({ id: `p:${p.slug}`, icon: 'plus', color: '#46F08C', title: p.title || p.slug, desc: p.status === 'draft' ? 'New project · stays a draft (hidden)' : 'New project · goes live', revert: () => edit((x) => { x.projects = x.projects.filter((q) => q.slug !== p.slug); }) });
      continue;
    }
    const { updated: _u1, ...a } = p, { updated: _u2, ...b } = rp;
    if (!same(a, b)) {
      const parts: string[] = [];
      if (p.status !== rp.status) parts.push(p.status === 'draft' ? 'unpublished (set to draft)' : 'published');
      if (!same(p.blocks, rp.blocks)) parts.push('page content');
      if (!same(p.display, rp.display)) parts.push('display');
      if (!same(p.seo, rp.seo)) parts.push('SEO');
      if (!same(p.notes, rp.notes)) parts.push('planning notes (only in the CMS)');
      if (['title', 'slug', 'year', 'cover', 'coverFocus', 'tags', 'statement', 'body', 'role', 'services', 'live', 'homeCover', 'logo', 'logoPosition', 'logoSize', 'hoverVideo'].some((k) => !same((p as never)[k], (rp as never)[k]))) parts.push('basics');
      out.push({ id: `p:${p.slug}`, icon: 'pencil', color: '#FFB547', title: p.title, desc: `Edited ${parts.join(', ')}`, revert: () => edit((x) => { const i = x.projects.findIndex((q) => q.slug === p.slug); if (i >= 0) x.projects[i] = clone(rp); }) });
    }
  }
  for (const rp of r.projects) if (!d.projects.find((x) => x.slug === rp.slug)) {
    out.push({ id: `p:${rp.slug}`, icon: 'trash-2', color: '#FF5A63', title: rp.title, desc: 'Deleted', revert: () => edit((x) => { const i = r.projects.findIndex((q) => q.slug === rp.slug); x.projects.splice(Math.min(i, x.projects.length), 0, clone(rp)); }) });
  }
  const order = (l: Project[]) => l.filter((p) => r.projects.some((q) => q.slug === p.slug) && d.projects.some((q) => q.slug === p.slug)).map((p) => p.slug).join();
  if (order(d.projects) !== order(r.projects)) out.push({ id: 'order', icon: 'arrow-up-down', color: '#50ECFF', title: 'Project order', desc: 'Projects were reordered', revert: () => edit((x) => { x.projects.sort((a, b) => { const ia = r.projects.findIndex((q) => q.slug === a.slug), ib = r.projects.findIndex((q) => q.slug === b.slug); return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib); }); }) });
  // pictures on the notes board come with their project's notes
  for (const u of Object.values(state.uploads)) if (!isRef(u.url)) out.push({ id: `u:${u.url}`, icon: 'upload', color: '#50ECFF', title: u.name, desc: `New file · ${(u.size / 1024).toFixed(0)} KB${usageOf(u.url).length ? '' : ' · not used yet'}`, revert: () => { if (usageOf(u.url).length) { toast('That file is still used — remove it from the page first.', 'err'); return; } discardUpload(u.url); } });
  for (const path of state.deletions) out.push({ id: `del:${path}`, icon: 'trash-2', color: '#FF5A63', title: path.split('/').pop()!, desc: 'File deleted from the media library', revert: () => { state.deletions = state.deletions.filter((x) => x !== path); persist(); emit(); } });
  return out;
}

/* ---------- publish ---------- */
const fmt = (o: unknown) => JSON.stringify(o, null, 2) + '\n';
export async function publish(note: string) {
  if (!state.remote || !state.draft || state.publish?.phase === 'committing') return;
  const list = changes();
  if (!list.length) { toast('Nothing to publish.', 'info'); return; }
  const problems = validate(state.draft);
  if (problems.length) { toast(problems[0], 'err'); return; }
  state.publish = { step: 'Checking for newer changes on GitHub…', progress: 0, phase: 'committing', startedAt: Date.now() };
  emit();
  try {
    const g = gh();
    const [sf, pf, nf] = await Promise.all([g.getFile(SITE_PATH), g.getFile(PROJECTS_PATH), getNotes(g)]);
    if (sf.sha !== state.remote.siteSha || pf.sha !== state.remote.projectsSha || nf.sha !== state.remote.notesSha) {
      if (!confirm('The content on GitHub changed since the CMS loaded it (another tab or a commit). Publishing will overwrite those changes. Continue?')) {
        state.publish = null; emit(); return;
      }
    }
    const files: { path: string; text?: string; base64?: string; delete?: boolean }[] = [];
    const draft = clone(state.draft);
    if (!same(draft.site, state.remote.site)) files.push({ path: SITE_PATH, text: fmt(draft.site) });
    if (!same(bare(draft.projects), bare(state.remote.projects))) files.push({ path: PROJECTS_PATH, text: fmt(bare(draft.projects)) });
    if (!same(notesOf(draft.projects), notesOf(state.remote.projects))) files.push({ path: NOTES_PATH, text: fmt(notesOf(draft.projects)) });
    // pictures removed from the notes before publishing aren't uploaded; ones already in the
    // repository go once nothing (undo steps included) refers to them any more
    const ups = Object.values(state.uploads).filter((u) => !isRef(u.url) || refUsed(u.url, draft));
    const stored = await g.listDir(REFS_DIR).catch(() => []);
    const old = stored.filter((f) => f.type === 'file' && !refUsed(`ref:${f.name}`, draft, ...state.past, ...state.future));
    for (const f of old) files.push({ path: f.path, delete: true });
    for (const u of ups) files.unshift({ path: u.path, base64: u.base64 });
    for (const p of state.deletions) files.push({ path: p, delete: true });
    const msg = (note.trim() || `CMS: ${list.slice(0, 3).map((c) => c.title).join(', ')}${list.length > 3 ? ` +${list.length - 3} more` : ''}`) + '\n\nPublished from the portfolio CMS.';
    const notesOnly = files.every((f) => f.path.startsWith('cms/'));
    // notes never reach the site, so there is nothing to rebuild
    const c = await g.commit(files, notesOnly ? `${msg}\n\n[skip ci]` : msg, (step, done, total) => { state.publish = { ...state.publish!, step, progress: total ? done / total : 0 }; emit(); });
    // what's published is now the draft
    state.remote = { ...draft, siteSha: '', projectsSha: '', notesSha: '', loadedAt: Date.now() };
    const [nsf, npf, nnf] = await Promise.all([g.getFile(SITE_PATH), g.getFile(PROJECTS_PATH), getNotes(g)]);
    state.remote.siteSha = nsf.sha; state.remote.projectsSha = npf.sha; state.remote.notesSha = nnf.sha;
    state.repoMedia = [...state.repoMedia.filter((m) => !state.deletions.includes(m.path)), ...ups.filter((u) => !isRef(u.url)).map((u) => ({ name: u.name, path: u.path, size: u.size, url: u.url }))];
    state.deletions = [];
    await idbClear().catch(() => {});
    state.uploads = {};
    saveNow();
    loadStorage();
    if (notesOnly) {
      state.publish = { ...state.publish!, phase: 'live', notesOnly: true, step: 'Notes saved to GitHub', progress: 1, sha: c.sha, url: c.html_url };
      emit();
      toast('Notes saved. The live site is unchanged.');
      return;
    }
    state.publish = { ...state.publish!, phase: 'building', step: 'Committed — GitHub is building the site…', progress: 1, sha: c.sha, url: c.html_url };
    emit();
    toast('Published. The site updates in about a minute.');
    watchBuild(c.sha);
  } catch (e) {
    state.publish = { ...(state.publish ?? { startedAt: Date.now(), progress: 0, step: '' }), phase: 'error', error: errText(e), step: 'Publishing failed' } as PublishState;
    emit();
    toast(`Publish failed: ${errText(e)}`, 'err');
  }
}
async function watchBuild(sha: string) {
  const g = gh();
  const t0 = Date.now();
  while (Date.now() - t0 < 6 * 60_000) {
    await new Promise((r) => setTimeout(r, 6000));
    if (state.publish?.sha !== sha) return;
    const runs = await g.runs();
    const run = runs.find((r) => r.head_sha === sha);
    if (!run) { if (Date.now() - t0 > 90_000) { state.publish = { ...state.publish!, phase: 'live', step: 'Committed (no deploy workflow ran for this branch)' }; emit(); return; } continue; }
    if (run.status === 'completed') {
      const ok = run.conclusion === 'success';
      state.publish = { ...state.publish!, phase: ok ? 'live' : 'failed', step: ok ? 'Live on the site' : `Build ${run.conclusion}`, url: run.html_url };
      emit();
      toast(ok ? 'Your changes are live.' : 'The site build failed — open Publish history for details.', ok ? 'ok' : 'err');
      return;
    }
    state.publish = { ...state.publish!, step: run.status === 'queued' ? 'Build queued…' : 'Building the site…' };
    emit();
  }
}

/* ---------- storage ---------- */
/** sizes of everything in the repository and of the site as it was last built */
export async function loadStorage() {
  if (!state.session) return;
  const g = gh();
  try {
    const [t, info, built] = await Promise.all([
      g.tree(), g.repoInfo(),
      fetch('/build-size.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j: { bytes?: number } | null) => j?.bytes ?? 0).catch(() => 0),
    ]);
    state.storage = { files: t.tree.filter((f) => f.type === 'blob').map((f) => ({ path: f.path, size: f.size ?? 0, sha: f.sha })), repo: (info.size ?? 0) * 1024, built, at: Date.now() };
  } catch (e) { state.storage = { ...(state.storage ?? { files: [], repo: 0, built: 0, at: 0 }), error: errText(e) }; }
  emit();
}

/* ---------- validation ---------- */
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const isUrl = (u: string) => /^https?:\/\/[^\s.]+\.[^\s]+$/i.test(u.trim());
export const isEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());
export function validate(d: Draft): string[] {
  const out: string[] = [];
  const slugs = new Set<string>();
  for (const p of d.projects) {
    if (!p.title.trim()) out.push(`A project has no title (${p.slug}).`);
    if (!SLUG_RE.test(p.slug)) out.push(`“${p.title}” has an invalid URL slug.`);
    if (slugs.has(p.slug)) out.push(`Two projects use the slug “${p.slug}”.`);
    slugs.add(p.slug);
    if (p.status === 'published' && !p.cover) out.push(`“${p.title}” needs a cover image before it can be published.`);
    if (p.live?.href && p.live.href !== '#' && !isUrl(p.live.href)) out.push(`“${p.title}”: the live link isn't a valid URL.`);
  }
  if (!isEmail(d.site.contact.email)) out.push('The contact email address is not valid.');
  if (!d.site.meta.title.trim()) out.push('The site title is empty (Settings).');
  return out;
}

/* ---------- leaving with unpublished work ---------- */
window.addEventListener('beforeunload', (e) => {
  if (state.prefs.warnLeave && state.status === 'ready' && changes().length) { e.preventDefault(); e.returnValue = ''; }
});
export function setPref<K extends keyof State['prefs']>(k: K, v: State['prefs'][K]) {
  state.prefs = { ...state.prefs, [k]: v };
  localStorage.setItem(PREFS_KEY, JSON.stringify(state.prefs));
  emit();
}
export function previewPayload() {
  const media: Record<string, string> = {};
  for (const u of Object.values(state.uploads)) media[u.url] = u.blob;
  if (state.draft) localStorage.setItem('cms-preview', JSON.stringify({ ...state.draft, projects: bare(state.draft.projects), media }));
}
export { b64encode };
