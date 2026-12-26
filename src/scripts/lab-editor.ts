/**
 * Lab editor — only loaded for the owner (a browser signed in to the CMS). Edits the board in
 * place on the live site. The editing itself (tools, selection, clipboard, shortcuts…) is
 * board-editor.ts, shared with the planning notes in the CMS; this file is what's particular to
 * the Lab: everything autosaves in this browser as a draft; Publish commits lab.json and the new
 * media in one commit (the same way the CMS publishes) and the site rebuilds in about a minute.
 */
import type { LabItem } from '../lib/types';
import { setLabResolver } from '../lib/lab';
import type { LabApi } from './lab';
import { createBoard, ic } from './board-editor';
import { GitHub, type Session } from '../admin/github';
import icUpload from 'lucide-static/icons/cloud-upload.svg?raw';
import icCheck from 'lucide-static/icons/check.svg?raw';
import icPencil from 'lucide-static/icons/pencil.svg?raw';

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const LAB_PATH = 'src/content/lab.json';
const MEDIA_DIR = 'public/media/lab';
const MAX_VIDEO = 40 * 1024 * 1024;

/* ---------- tiny IndexedDB store for uploads waiting to be published ---------- */
type Pending = { path: string; base64: string; type: string };
const idb = (): Promise<IDBDatabase> => new Promise((res, rej) => { const r = indexedDB.open('lab-uploads', 1); r.onupgradeneeded = () => r.result.createObjectStore('files', { keyPath: 'path' }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const idbAll = async (): Promise<Pending[]> => { const db = await idb(); return new Promise((res) => { const q = db.transaction('files').objectStore('files').getAll(); q.onsuccess = () => res(q.result as Pending[]); q.onerror = () => res([]); }); };
const idbPut = async (p: Pending) => { const db = await idb(); return new Promise<void>((res) => { const t = db.transaction('files', 'readwrite'); t.objectStore('files').put(p); t.oncomplete = () => res(); t.onerror = () => res(); }); };
const idbClear = async () => { const db = await idb(); return new Promise<void>((res) => { const t = db.transaction('files', 'readwrite'); t.objectStore('files').clear(); t.oncomplete = () => res(); t.onerror = () => res(); }); };
const b64 = (blob: Blob) => new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] ?? ''); r.readAsDataURL(blob); });

export async function initLabEditor(api: LabApi) {
  let session: Session | null = null;
  try { session = JSON.parse(localStorage.getItem('cms-session') || sessionStorage.getItem('cms-session') || 'null'); } catch { /* none */ }
  if (!session?.token) return;
  const s = session;
  const { panel } = api;
  const DRAFT = `lab-draft:${s.repo}:${s.branch}`;
  const RECENT = `lab-recent:${s.repo}`;
  const live = JSON.parse(document.getElementById('lab-data')?.textContent || '{"updated":"","items":[]}') as { updated: string; items: LabItem[] };

  /* ---------- media: local files until published, then GitHub's raw copy until deployed ---------- */
  const local = new Map<string, string>(); // /media/lab/x.webp → blob: URL
  const pending = new Map<string, Pending>();
  for (const p of await idbAll().catch(() => [] as Pending[])) {
    pending.set(p.path, p);
    const bin = Uint8Array.from(atob(p.base64), (c) => c.charCodeAt(0));
    local.set('/' + p.path.replace(/^public\//, ''), URL.createObjectURL(new Blob([bin], { type: p.type })));
  }
  let recent: Record<string, number> = {};
  try { recent = JSON.parse(localStorage.getItem(RECENT) || '{}'); } catch { /* none */ }
  const gh = new GitHub(s);
  setLabResolver((u) => local.get(u) ?? (recent[u] && Date.now() - recent[u] < 15 * 60_000 ? gh.rawUrl('public' + u) : u));

  /* ---------- draft ---------- */
  type Draft = { items: LabItem[]; updated: string; base: string; published?: boolean };
  let draft: Draft | null = null;
  try { draft = JSON.parse(localStorage.getItem(DRAFT) || 'null'); } catch { /* none */ }
  // a draft older than what's live (published from elsewhere, or already deployed) is dropped
  if (draft && draft.updated <= live.updated) { localStorage.removeItem(DRAFT); draft = null; }
  let base = draft?.base ?? live.updated;
  let published = draft?.published ?? !draft;
  const dirty = () => !published || pending.size > 0;

  const editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.className = 'labx-edit lab__chrome';
  editBtn.innerHTML = `${ic(icPencil, 16)}<span>Edit</span>`;
  panel.append(editBtn);

  const board = createBoard({
    mode: 'lab', api,
    items: draft ? draft.items : clone(live.items),
    tools: ['select', 'scale', 'frame', 'rect', 'ellipse', 'line', 'arrow', 'text'],
    barEnd: `<button type="button" class="labx-publish" data-act="publish">${ic(icUpload, 16)}<span>Publish</span></button>
    <button type="button" class="labx-done" data-act="done">${ic(icCheck, 16)}<span>Done</span></button>`,
    act: (a) => { if (a === 'publish') publish(); else if (a === 'done') board.setEditing(false); },
    save: (items) => {
      published = false;
      const d: Draft = { items, updated: new Date().toISOString(), base, published };
      try { localStorage.setItem(DRAFT, JSON.stringify(d)); } catch { board.status('Browser storage is full — publish to keep your changes', 'err'); }
    },
    idle: () => (dirty() ? 'Draft saved in this browser' : 'All changes are live'),
    onBar: () => {
      const p = panel.querySelector<HTMLButtonElement>('.labx-publish');
      if (p) p.disabled = !dirty();
      editBtn.querySelector('.labx-dot')?.remove();
      if (dirty()) editBtn.insertAdjacentHTML('beforeend', '<i class="labx-dot"></i>');
    },
    // leaving the editor publishes what changed: no more forgotten drafts
    onEditing: (on) => { if (!on && dirty()) autoPublish(); },
    leave: () => board.setEditing(false),
    stash: async (name, blob, type) => {
      const path = `${MEDIA_DIR}/${name}`;
      const p: Pending = { path, base64: await b64(blob), type };
      pending.set(path, p);
      await idbPut(p);
      const url = '/' + path.replace(/^public\//, '');
      local.set(url, URL.createObjectURL(blob));
      return url;
    },
    url: (u) => local.get(u) ?? u,
    clip: 'labx-items:',
    maxVideo: MAX_VIDEO, imageMax: 2400, thumbs: true,
  });
  if (draft) board.render(); // a saved draft replaces the published board

  /** publish on the way out; the Edit button reports how it went (the bar is gone by then) */
  const autoPublish = async () => {
    const label = editBtn.querySelector('span');
    const say = (t: string) => { if (label) label.textContent = t; };
    say('Publishing…'); editBtn.classList.add('is-busy');
    await publish();
    editBtn.classList.remove('is-busy');
    const ok = published && !pending.size;
    say(ok ? 'Published' : 'Publish failed · Edit');
    editBtn.title = ok ? 'Published — the live Lab updates in about a minute' : board.bar.querySelector('.labx-status')?.textContent || 'Publishing failed: open Edit and press Publish';
    window.setTimeout(() => { if (!board.editing) say('Edit'); }, ok ? 2600 : 8000);
  };
  // the Lab closing (close button, Esc, back to home…) ends editing, which publishes
  window.addEventListener('viewchange', (e) => { if (board.editing && (e as CustomEvent<{ kind?: string }>).detail?.kind !== 'lab') board.setEditing(false); });
  // closing the tab mid-edit: try to publish (the draft is kept either way)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && board.editing && dirty()) publish(); });
  editBtn.addEventListener('click', () => board.setEditing(true));

  /* ---------- publish ---------- */
  const publish = async () => {
    if (board.busy) return;
    board.busy = true;
    const btn = board.bar.querySelector<HTMLButtonElement>('[data-act="publish"]')!;
    btn.disabled = true;
    try {
      board.status('Checking GitHub…', 'busy');
      let remoteUpdated = '';
      try { const f = await gh.getFile(LAB_PATH); remoteUpdated = JSON.parse(f.content).updated; } catch { /* first publish */ }
      if (remoteUpdated && base && remoteUpdated !== base && !confirm('The Lab was changed on GitHub after you started editing here. Publishing replaces that version with yours. Continue?')) { board.busy = false; board.updateBar(); return; }
      board.measureTexts();
      const items = board.items;
      const updated = new Date().toISOString();
      // drop uploads that were deleted from the board before publishing
      const used = JSON.stringify(items);
      const files = [...pending.values()].filter((p) => used.includes('/' + p.path.replace(/^public\//, ''))).map((p) => ({ path: p.path, base64: p.base64 }));
      files.push({ path: LAB_PATH, text: JSON.stringify({ updated, items }, null, 2) + '\n' } as never);
      await gh.commit(files as never, `Lab: update the board${files.length > 1 ? ` (+${files.length - 1} file${files.length > 2 ? 's' : ''})` : ''}\n\nPublished from the Lab editor.`, (step, n, t) => board.status(`${step} (${n + 1}/${t + 1})`, 'busy'));
      // new files are served from GitHub until the site has rebuilt with them
      for (const p of pending.values()) recent['/' + p.path.replace(/^public\//, '')] = Date.now();
      localStorage.setItem(RECENT, JSON.stringify(recent));
      pending.clear(); await idbClear();
      base = updated; published = true;
      const d: Draft = { items, updated, base, published: true };
      localStorage.setItem(DRAFT, JSON.stringify(d));
      board.busy = false;
      board.status('Published — the live Lab updates in about a minute', 'ok');
      board.updateBar();
      board.status('Published — the live Lab updates in about a minute', 'ok');
    } catch (err) {
      board.busy = false;
      board.updateBar();
      board.status(`Publish failed: ${(err as Error).message}`, 'err');
    }
  };

  // leaving with unpublished work: a gentle reminder (the draft is kept either way)
  window.addEventListener('beforeunload', (e) => { if (!published && board.editing) { e.preventDefault(); } });
}
