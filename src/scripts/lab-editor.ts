/**
 * Lab editor — only loaded for the owner (a browser signed in to the CMS). Edits the board in
 * place on the live site: draw frames (sections), rectangles, ellipses, lines, arrows and text;
 * drop, paste or upload images and videos; move, resize, reorder, duplicate, delete; undo.
 * Everything autosaves in this browser as a draft; Publish commits lab.json and the new media
 * in one commit (the same way the CMS publishes) and the site rebuilds in about a minute.
 */
import type { LabItem, LabKind } from '../lib/types';
import { renderLab, renderLabItem, labOrder, setLabResolver } from '../lib/lab';
import type { LabApi } from './lab';
import { GitHub, type Session } from '../admin/github';
import icPointer from 'lucide-static/icons/mouse-pointer-2.svg?raw';
import icFrame from 'lucide-static/icons/frame.svg?raw';
import icRect from 'lucide-static/icons/square.svg?raw';
import icEllipse from 'lucide-static/icons/circle.svg?raw';
import icLine from 'lucide-static/icons/minus.svg?raw';
import icArrow from 'lucide-static/icons/move-up-right.svg?raw';
import icText from 'lucide-static/icons/type.svg?raw';
import icImage from 'lucide-static/icons/image-up.svg?raw';
import icUndo from 'lucide-static/icons/undo-2.svg?raw';
import icRedo from 'lucide-static/icons/redo-2.svg?raw';
import icUpload from 'lucide-static/icons/cloud-upload.svg?raw';
import icCheck from 'lucide-static/icons/check.svg?raw';
import icTrash from 'lucide-static/icons/trash-2.svg?raw';
import icCopy from 'lucide-static/icons/copy.svg?raw';
import icFront from 'lucide-static/icons/bring-to-front.svg?raw';
import icBack from 'lucide-static/icons/send-to-back.svg?raw';
import icPencil from 'lucide-static/icons/pencil.svg?raw';
import icScale from 'lucide-static/icons/scaling.svg?raw';
import icBold from 'lucide-static/icons/bold.svg?raw';
import icItalic from 'lucide-static/icons/italic.svg?raw';
import icUnder from 'lucide-static/icons/underline.svg?raw';
import icStrike from 'lucide-static/icons/strikethrough.svg?raw';
import icAL from 'lucide-static/icons/align-left.svg?raw';
import icAC from 'lucide-static/icons/align-center.svg?raw';
import icAR from 'lucide-static/icons/align-right.svg?raw';
import icAJ from 'lucide-static/icons/align-justify.svg?raw';
import icVT from 'lucide-static/icons/align-vertical-justify-start.svg?raw';
import icVM from 'lucide-static/icons/align-vertical-justify-center.svg?raw';
import icVB from 'lucide-static/icons/align-vertical-justify-end.svg?raw';
import icLink from 'lucide-static/icons/link-2.svg?raw';
import icUnlink from 'lucide-static/icons/link-2-off.svg?raw';

type Tool = 'select' | 'scale' | 'frame' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'text';
type Box = { x: number; y: number; w: number; h: number };
const ic = (svg: string, s = 18) => svg.replace(/width="24"/, `width="${s}"`).replace(/height="24"/, `height="${s}"`).replace(/class="[^"]*"/, '');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const uid = () => Math.random().toString(36).slice(2, 9);
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const SWATCHES = ['transparent', '#ffffff0a', '#ffffff1f', '#ffffff', '#0b0c0e', '#50ecff', '#46f08c', '#ffb547', '#ff5a63', '#814ef4'];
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
  const { panel, viewport, world, view } = api;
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
  let items: LabItem[] = draft ? draft.items : clone(live.items);
  let base = draft?.base ?? live.updated;
  let published = draft?.published ?? !draft;
  const save = () => {
    const d: Draft = { items, updated: new Date().toISOString(), base, published };
    try { localStorage.setItem(DRAFT, JSON.stringify(d)); } catch { status('Browser storage is full — publish to keep your changes', 'err'); }
  };
  const render = () => { world.innerHTML = renderLab(items); api.refresh(items); measureTexts(); overlay(); };
  // a saved draft is shown once everything below exists: render() uses measureTexts / overlay, which
  // are declared further down (calling it right here threw "cannot access before initialization" and
  // the editor never started — the missing Edit button whenever an unpublished Lab draft was saved)
  if (draft) queueMicrotask(render);

  /* ---------- history ---------- */
  let past: string[] = [], future: string[] = [];
  const snap = () => { past.push(JSON.stringify(items)); if (past.length > 100) past.shift(); future = []; };
  const commit = () => { published = false; save(); render(); updateBar(); props(); };
  const undo = () => { const p = past.pop(); if (!p) return; future.push(JSON.stringify(items)); items = JSON.parse(p); sel = new Set([...sel].filter((id) => items.some((i) => i.id === id))); commit(); };
  const redo = () => { const f = future.pop(); if (!f) return; past.push(JSON.stringify(items)); items = JSON.parse(f); commit(); };

  /* ---------- UI ---------- */
  const editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.className = 'labx-edit lab__chrome';
  editBtn.innerHTML = `${ic(icPencil, 16)}<span>Edit</span>${published ? '' : '<i class="labx-dot"></i>'}`;
  panel.append(editBtn);
  const bar = document.createElement('div');
  bar.className = 'labx-bar';
  const tools: [Tool, string, string, string][] = [
    ['select', icPointer, 'Select', 'V'], ['scale', icScale, 'Scale: resizing also scales text size, strokes and corners', 'K'], ['frame', icFrame, 'Section (frame)', 'F'], ['rect', icRect, 'Rectangle', 'R'], ['ellipse', icEllipse, 'Ellipse', 'O'],
    ['line', icLine, 'Line', 'L'], ['arrow', icArrow, 'Arrow', 'A'], ['text', icText, 'Text', 'T'],
  ];
  bar.innerHTML = `<div class="labx-group">${tools.map(([t, i, l, k]) => `<button type="button" data-tool="${t}" title="${l} (${k})" aria-label="${l}">${ic(i)}</button>`).join('')}
    <button type="button" data-act="upload" title="Add images or videos (or drop / paste them)" aria-label="Add images or videos">${ic(icImage)}</button></div>
    <div class="labx-group"><button type="button" data-act="undo" title="Undo (Ctrl+Z)" aria-label="Undo">${ic(icUndo)}</button><button type="button" data-act="redo" title="Redo (Ctrl+Shift+Z)" aria-label="Redo">${ic(icRedo)}</button></div>
    <span class="labx-status" aria-live="polite"></span>
    <button type="button" class="labx-publish" data-act="publish">${ic(icUpload, 16)}<span>Publish</span></button>
    <button type="button" class="labx-done" data-act="done">${ic(icCheck, 16)}<span>Done</span></button>`;
  panel.append(bar);
  const propsEl = document.createElement('div');
  propsEl.className = 'labx-props';
  panel.append(propsEl);
  const ov = document.createElement('div');
  ov.className = 'labx-overlay';
  panel.append(ov);
  const file = document.createElement('input');
  file.type = 'file'; file.multiple = true; file.accept = 'image/*,video/mp4,video/webm'; file.hidden = true;
  panel.append(file);
  const statusEl = bar.querySelector<HTMLElement>('.labx-status')!;
  const status = (t: string, kind: 'ok' | 'err' | 'busy' = 'ok') => { statusEl.textContent = t; statusEl.dataset.kind = kind; };
  const updateBar = () => {
    bar.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => b.classList.toggle('is-on', b.dataset.tool === tool));
    panel.dataset.tool = tool;
    bar.querySelector<HTMLButtonElement>('[data-act="undo"]')!.disabled = !past.length;
    bar.querySelector<HTMLButtonElement>('[data-act="redo"]')!.disabled = !future.length;
    bar.querySelector<HTMLButtonElement>('[data-act="publish"]')!.disabled = published && !pending.size;
    if (!busy) status(published && !pending.size ? 'All changes are live' : 'Draft saved in this browser');
    editBtn.querySelector('.labx-dot')?.remove();
    if (!published || pending.size) editBtn.insertAdjacentHTML('beforeend', '<i class="labx-dot"></i>');
  };

  let editing = false, tool: Tool = 'select', sel = new Set<string>(), busy = false;
  const setEditing = (on: boolean) => {
    editing = on; api.editing = on;
    panel.classList.toggle('is-editing', on);
    // editing is for the owner only: the normal system cursor, with its resize / text / crosshair states
    document.documentElement.classList.toggle('native-cursor', on);
    if (!on) { sel.clear(); tool = 'select'; stopText(); }
    overlay(); props(); updateBar();
    // leaving the editor publishes what changed: no more forgotten drafts
    if (!on && (!published || pending.size)) autoPublish();
  };
  /** publish on the way out; the Edit button reports how it went (the bar is gone by then) */
  const autoPublish = async () => {
    const label = editBtn.querySelector('span');
    const say = (t: string) => { if (label) label.textContent = t; };
    say('Publishing…'); editBtn.classList.add('is-busy');
    await publish();
    editBtn.classList.remove('is-busy');
    const ok = published && !pending.size;
    say(ok ? 'Published' : 'Publish failed · Edit');
    editBtn.title = ok ? 'Published — the live Lab updates in about a minute' : statusEl.textContent || 'Publishing failed: open Edit and press Publish';
    window.setTimeout(() => { if (!editing) say('Edit'); }, ok ? 2600 : 8000);
  };
  // the Lab closing (close button, Esc, back to home…) ends editing, which publishes
  window.addEventListener('viewchange', (e) => { if (editing && (e as CustomEvent<{ kind?: string }>).detail?.kind !== 'lab') setEditing(false); });
  // closing the tab mid-edit: try to publish (the draft is kept either way)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && editing && (!published || pending.size)) publish(); });
  editBtn.addEventListener('click', () => setEditing(true));

  /* ---------- geometry ---------- */
  const byId = (id: string) => items.find((i) => i.id === id);
  const isLine = (i: LabItem) => i.kind === 'line' || i.kind === 'arrow';
  const boxOf = (i: LabItem): Box => (isLine(i) ? { x: Math.min(i.x, i.x + i.w), y: Math.min(i.y, i.y + i.h), w: Math.abs(i.w), h: Math.abs(i.h) } : i);
  const inside = (p: { x: number; y: number }, b: Box, pad = 0) => p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad;
  const segDist = (p: { x: number; y: number }, i: LabItem) => {
    const ax = i.x, ay = i.y, bx = i.x + i.w, by = i.y + i.h, l2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
    const t = Math.max(0, Math.min(1, ((p.x - ax) * (bx - ax) + (p.y - ay) * (by - ay)) / l2));
    return Math.hypot(p.x - (ax + t * (bx - ax)), p.y - (ay + t * (by - ay)));
  };
  /** topmost item under a world point: everything above frames first, frames last */
  const hit = (p: { x: number; y: number }) => {
    const order = labOrder(items).reverse();
    const tol = 8 / view.z;
    for (const i of order) {
      if (i.kind === 'frame') continue;
      if (isLine(i) ? segDist(p, i) <= tol + (i.strokeW ?? 2) / 2 : inside(p, boxOf(i))) return i;
    }
    for (const i of order) if (i.kind === 'frame' && (inside(p, i) || inside(p, { x: i.x, y: i.y - 34 / view.z, w: Math.min(i.w, 260 / view.z), h: 34 / view.z }))) return i;
    return null;
  };
  const center = (i: LabItem) => { const b = boxOf(i); return { x: b.x + b.w / 2, y: b.y + b.h / 2 }; };
  /** items sitting inside a frame (they move with it) */
  const childrenOf = (f: LabItem) => items.filter((i) => i !== f && !(i.kind === 'frame' && i.w * i.h >= f.w * f.h) && inside(center(i), f));
  const toScreen = (x: number, y: number) => ({ x: x * view.z + view.x, y: y * view.z + view.y });

  /* text boxes grow with their content — keep their stored height in step */
  const measureTexts = () => {
    for (const i of items) if (i.kind === 'text') {
      const el = world.querySelector<HTMLElement>(`[data-id="${i.id}"]`);
      if (!el) continue;
      const sz = i.sizing || 'auto-h';
      if (sz === 'auto-w') i.w = Math.max(4, Math.round(el.offsetWidth));
      if (sz !== 'fixed') i.h = Math.max(10, Math.round(el.offsetHeight));
    }
  };

  /* ---------- selection overlay (screen space, so handles stay one size) ---------- */
  /** Alt / Option held over another item: red distance lines (Figma's measure) */
  let measure = '';
  /** smart guides shown while moving / resizing (world coordinates) */
  let guides: { x: number[]; y: number[] } = { x: [], y: [] };
  /** the box that resize handles act on: the item, or the union of a multi-selection */
  const selBox = (list: LabItem[]): Box => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const i of list) { const b = boxOf(i); x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  };
  const overlay = () => {
    if (!editing) { ov.innerHTML = ''; return; }
    const parts: string[] = [];
    const list = [...sel].map(byId).filter(Boolean) as LabItem[];
    const single = list.length === 1 ? list[0] : null;
    for (const i of list) {
      if (isLine(i)) {
        const a = toScreen(i.x, i.y), b = toScreen(i.x + i.w, i.y + i.h);
        parts.push(`<svg class="labx-lsel"><line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/></svg>`);
        if (single) parts.push(`<span class="labx-h" data-h="p1" style="left:${a.x}px;top:${a.y}px"></span><span class="labx-h" data-h="p2" style="left:${b.x}px;top:${b.y}px"></span>`);
        continue;
      }
      const a = toScreen(i.x, i.y);
      parts.push(`<div class="labx-sel${single ? '' : ' is-thin'}" style="left:${a.x}px;top:${a.y}px;width:${i.w * view.z}px;height:${i.h * view.z}px"></div>`);
    }
    if (list.length && !(single && isLine(single))) {
      // Figma-style: drag any edge or corner of the selection (one item or many)
      const B = selBox(list), a = toScreen(B.x, B.y), W = B.w * view.z, H = B.h * view.z;
      if (!single) parts.push(`<div class="labx-sel is-group" style="left:${a.x}px;top:${a.y}px;width:${W}px;height:${H}px"></div>`);
      parts.push(`<span class="labx-edge" data-h="n" style="left:${a.x}px;top:${a.y - 4}px;width:${W}px;height:8px"></span><span class="labx-edge" data-h="s" style="left:${a.x}px;top:${a.y + H - 4}px;width:${W}px;height:8px"></span><span class="labx-edge" data-h="w" style="left:${a.x - 4}px;top:${a.y}px;width:8px;height:${H}px"></span><span class="labx-edge" data-h="e" style="left:${a.x + W - 4}px;top:${a.y}px;width:8px;height:${H}px"></span>`);
      for (const h of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
        const x = a.x + (h.includes('w') ? 0 : h.includes('e') ? W : W / 2);
        const y = a.y + (h.includes('n') ? 0 : h.includes('s') ? H : H / 2);
        parts.push(`<span class="labx-h${h.length === 1 ? ' is-side' : ''}" data-h="${h}" style="left:${x}px;top:${y}px"></span>`);
      }
      parts.push(`<span class="labx-size" style="left:${a.x + W / 2}px;top:${a.y + H + 10}px">${Math.round(B.w)} × ${Math.round(B.h)}${tool === 'scale' ? ' · scale' : ''}</span>`);
    }
    // smart guides
    const r = viewport.getBoundingClientRect();
    for (const gx of guides.x) { const p2 = toScreen(gx, 0); parts.push(`<i class="labx-guide is-v" style="left:${p2.x}px;height:${r.height}px"></i>`); }
    for (const gy of guides.y) { const p2 = toScreen(0, gy); parts.push(`<i class="labx-guide is-h" style="top:${p2.y}px;width:${r.width}px"></i>`); }
    if (measure) parts.push(measure);
    if (marquee) parts.push(`<div class="labx-marquee" style="left:${marquee.x}px;top:${marquee.y}px;width:${marquee.w}px;height:${marquee.h}px"></div>`);
    if (draw) parts.push(draw);
    ov.innerHTML = parts.join('');
  };
  panel.addEventListener('labview', () => { if (editing) overlay(); });
  const apply0 = api.apply;
  api.apply = () => { apply0(); if (editing) overlay(); };

  /* ---------- properties panel ---------- */
  const swatches = (key: string, cur?: string) => `<div class="labx-sw">${SWATCHES.map((c) => `<button type="button" data-set="${key}" data-v="${c}" class="${(cur || 'transparent').toLowerCase() === c ? 'is-on' : ''}" style="--c:${c}" title="${c}"></button>`).join('')}<label class="labx-custom" title="Custom colour"><input type="color" data-set="${key}" value="${/^#[0-9a-f]{6}$/i.test(cur || '') ? cur : '#50ecff'}"></label></div>`;
  const num = (key: string, label: string, v: number | undefined, min: number, max: number, step = 1) => `<label class="labx-f"><span>${label}</span><input type="number" data-set="${key}" value="${v ?? ''}" min="${min}" max="${max}" step="${step}"></label>`;
  const seg = (key: string, label: string, cur: string, opts: [string, string][]) => `<div class="labx-f"><span>${label}</span><div class="labx-seg">${opts.map(([v, l]) => `<button type="button" data-set="${key}" data-v="${v}" class="${cur === v ? 'is-on' : ''}">${l}</button>`).join('')}</div></div>`;
  /** icon segment: [value, icon, title] */
  const iseg = (key: string, cur: string, opts: [string, string, string][]) => `<div class="labx-seg is-icons">${opts.map(([v, i, t]) => `<button type="button" data-set="${key}" data-v="${v}" class="${cur === v ? 'is-on' : ''}" title="${t}" aria-label="${t}">${ic(i, 15)}</button>`).join('')}</div>`;
  const tog = (key: string, on: boolean, i: string, t: string) => `<button type="button" data-set="${key}" data-v="${on ? '' : '1'}" class="${on ? 'is-on' : ''}" title="${t}" aria-label="${t}" aria-pressed="${on}">${ic(i, 15)}</button>`;
  const pair = (a: string, b: string) => `<div class="labx-pair">${a}${b}</div>`;
  const keepsRatio = (i: LabItem) => i.lockRatio ?? (i.kind === 'image' || i.kind === 'video');
  const props = () => {
    const list = [...sel].map(byId).filter(Boolean) as LabItem[];
    if (!editing || !list.length) { propsEl.hidden = true; return; }
    propsEl.hidden = false;
    const i = list[0];
    const one = list.length === 1;
    const kinds: Record<LabKind, string> = { frame: 'Section', image: 'Image', video: 'Video', text: 'Text', rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line', arrow: 'Arrow' };
    let h = `<b class="labx-title">${one ? kinds[i.kind] : `${list.length} items`}</b>`;
    if (one) {
      // position and size (Figma's design panel); the link keeps the proportions
      h += `<div class="labx-geo">${num('x', 'X', Math.round(i.x), -1e6, 1e6)}${num('y', 'Y', Math.round(i.y), -1e6, 1e6)}${num('w', 'W', Math.round(i.w), isLine(i) ? -1e6 : 1, 1e6)}${num('h', 'H', Math.round(i.h), isLine(i) ? -1e6 : 1, 1e6)}${isLine(i) ? '' : `<button type="button" class="labx-lock${keepsRatio(i) ? ' is-on' : ''}" data-set="lockRatio" data-v="${keepsRatio(i) ? '' : '1'}" title="Constrain proportions (Shift while resizing flips it)" aria-label="Constrain proportions">${ic(keepsRatio(i) ? icLink : icUnlink, 15)}</button>`}</div>`;
      if (i.kind === 'frame') h += `<label class="labx-f"><span>Name</span><input type="text" data-set="name" value="${esc(i.name || '')}"></label><div class="labx-f"><span>Fill</span>${swatches('fill', i.fill)}</div>${num('radius', 'Corner radius', i.radius ?? 28, 0, 200)}`;
      if (i.kind === 'rect' || i.kind === 'ellipse') h += `<div class="labx-f"><span>Fill</span>${swatches('fill', i.fill)}</div><div class="labx-f"><span>Stroke</span>${swatches('stroke', i.stroke)}</div>${num('strokeW', 'Stroke width', i.strokeW ?? 1, 0, 40)}${i.kind === 'rect' ? num('radius', 'Corner radius', i.radius ?? 0, 0, 400) : ''}`;
      if (isLine(i)) h += `<div class="labx-f"><span>Colour</span>${swatches('stroke', i.stroke)}</div>${num('strokeW', 'Width', i.strokeW ?? 2, 1, 40)}${seg('kind', 'End', i.kind, [['line', 'Plain'], ['arrow', 'Arrow']])}`;
      if (i.kind === 'text') {
        const sz = i.sizing || 'auto-h';
        h += `<label class="labx-f"><span>Text</span><textarea data-set="text" rows="3">${esc(i.text || '')}</textarea></label>`
          + seg('font', 'Font', i.font || 'ui', [['display', 'Display'], ['ui', 'Body'], ['mono', 'Mono']])
          + seg('weight', 'Weight', String(i.weight ?? 400), [['400', 'Regular'], ['500', 'Medium'], ['600', 'Semi'], ['700', 'Bold']])
          + pair(num('size', 'Size', i.size ?? 24, 1, 1000), `<label class="labx-f"><span>Line height</span><input type="number" data-set="leading" value="${i.leading ?? ''}" placeholder="Auto" min="50" max="400" step="5" title="% of the font size"></label>`)
          + pair(`<label class="labx-f"><span>Letter spacing</span><input type="number" data-set="tracking" value="${i.tracking ?? ''}" placeholder="0" min="-50" max="200" step="0.5" title="% of the font size"></label>`, `<div class="labx-f"><span>Case</span><div class="labx-seg">${([['', '—', 'As typed'], ['upper', 'AA', 'UPPERCASE'], ['lower', 'aa', 'lowercase'], ['title', 'Aa', 'Title Case']] as const).map(([v, l, t]) => `<button type="button" data-set="textCase" data-v="${v}" class="${(i.textCase || '') === v ? 'is-on' : ''}" title="${t}">${l}</button>`).join('')}</div></div>`)
          + `<div class="labx-f"><span>Style</span><div class="labx-seg is-icons">${tog('weight', (i.weight ?? 400) >= 700, icBold, 'Bold (Ctrl+B)').replace('data-v=""', 'data-v="400"').replace('data-v="1"', 'data-v="700"')}${tog('italic', !!i.italic, icItalic, 'Italic (Ctrl+I)')}${tog('deco', i.deco === 'underline', icUnder, 'Underline (Ctrl+U)').replace('data-v="1"', 'data-v="underline"')}${tog('deco', i.deco === 'strike', icStrike, 'Strikethrough (Ctrl+Shift+X)').replace('data-v="1"', 'data-v="strike"')}</div></div>`
          + `<div class="labx-f"><span>Alignment</span>${pair(iseg('align', i.align || 'left', [['left', icAL, 'Align left'], ['center', icAC, 'Align centre'], ['right', icAR, 'Align right'], ['justify', icAJ, 'Justify']]), iseg('valign', i.valign || 'top', [['top', icVT, 'Top'], ['middle', icVM, 'Middle'], ['bottom', icVB, 'Bottom']]))}</div>`
          + seg('sizing', 'Resizing', sz, [['auto-w', 'Auto width'], ['auto-h', 'Auto height'], ['fixed', 'Fixed size']])
          + `<div class="labx-f"><span>Colour</span>${swatches('color', i.color || '#f2f2f0')}</div>`;
      }
      if (i.kind === 'image' || i.kind === 'video') h += `<label class="labx-f"><span>Alt text</span><input type="text" data-set="alt" value="${esc(i.alt || '')}" placeholder="Describe it for screen readers"></label>${seg('fit', 'Fit', i.fit || 'cover', [['cover', 'Fill'], ['contain', 'Whole']])}${num('radius', 'Corner radius', i.radius ?? 0, 0, 400)}<button type="button" class="labx-btn" data-act="natural">Original proportions</button>`;
      if (i.kind !== 'frame') h += `<label class="labx-f"><span>Opacity</span><input type="range" data-set="opacity" min="0.05" max="1" step="0.05" value="${i.opacity ?? 1}"></label>`;
    }
    h += `<div class="labx-row"><button type="button" class="labx-ib" data-act="front" title="Bring to front" aria-label="Bring to front">${ic(icFront, 16)}</button><button type="button" class="labx-ib" data-act="back" title="Send to back" aria-label="Send to back">${ic(icBack, 16)}</button><button type="button" class="labx-ib" data-act="dup" title="Duplicate (Ctrl+D)" aria-label="Duplicate">${ic(icCopy, 16)}</button><button type="button" class="labx-ib labx-danger" data-act="del" title="Delete (Del)" aria-label="Delete">${ic(icTrash, 16)}</button></div>`;
    propsEl.innerHTML = h;
  };
  const setProp = (key: string, raw: string, live = false) => {
    const list = [...sel].map(byId).filter(Boolean) as LabItem[];
    if (!list.length) return;
    if (!live) snap();
    for (const i of list) {
      const t = i as unknown as Record<string, unknown>;
      if (['radius', 'strokeW', 'size', 'opacity', 'weight', 'tracking', 'leading'].includes(key)) t[key] = raw === '' || !Number.isFinite(Number(raw)) ? undefined : Number(raw);
      else if (key === 'x' || key === 'y') { const v = Number(raw); if (Number.isFinite(v)) t[key] = v; }
      else if (key === 'w' || key === 'h') {
        const v = Number(raw);
        if (!Number.isFinite(v) || (!isLine(i) && v < 1)) continue;
        const ar = i.w / (i.h || 1);
        if (key === 'w') { if (!isLine(i) && keepsRatio(i)) i.h = Math.round(v / ar); i.w = v; if (i.kind === 'text' && i.sizing === 'auto-w') i.sizing = 'auto-h'; }
        else { if (!isLine(i) && keepsRatio(i)) i.w = Math.round(v * ar); i.h = v; if (i.kind === 'text') i.sizing = 'fixed'; }
      }
      else if (key === 'italic' || key === 'lockRatio') t[key] = raw ? true : key === 'lockRatio' ? false : undefined;
      else if (key === 'textCase' || key === 'deco') t[key] = raw || undefined;
      else if (key === 'kind') i.kind = raw as LabKind;
      else t[key] = raw;
    }
    published = false; save(); world.innerHTML = renderLab(items); api.refresh(items); measureTexts(); overlay(); updateBar();
    if (!live) props();
  };
  let typing = false;
  propsEl.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('button');
    if (!b) return;
    if (b.dataset.set && b.dataset.v != null) setProp(b.dataset.set, b.dataset.v);
    if (b.dataset.act) act(b.dataset.act);
  });
  propsEl.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (!t.dataset.set) return;
    if (!typing) { snap(); typing = true; } // one undo step per field edit
    setProp(t.dataset.set, t.value, true);
  });
  // refresh the panel after a field is done — but not while focus has moved on to another field in
  // it (rebuilding would swap that field out from under the cursor)
  propsEl.addEventListener('change', () => { typing = false; setTimeout(() => { if (!(document.activeElement instanceof HTMLElement && propsEl.contains(document.activeElement) && document.activeElement.matches('input:not([type="color"]), textarea'))) props(); }, 0); });
  propsEl.addEventListener('focusout', (e) => { if (!propsEl.contains(e.relatedTarget as Node)) setTimeout(() => { if (!propsEl.contains(document.activeElement)) props(); }, 0); });
  propsEl.addEventListener('focusout', () => { typing = false; });

  /* ---------- clipboard (Ctrl+C / X / V), copy and paste properties (Ctrl+Alt+C / V) ---------- */
  const CLIP = 'labx-items:';
  let clip: LabItem[] = [], pasteN = 0, lastDup: { from: string[]; to: string[] } | null = null;
  let styleClip: Record<string, unknown> | null = null;
  /** the selection plus what sits inside its frames (a frame copies with its content) */
  const withChildren = (list: LabItem[]) => {
    const out = new Map<string, LabItem>();
    for (const i of list) { out.set(i.id, i); if (i.kind === 'frame') childrenOf(i).forEach((c) => out.set(c.id, c)); }
    return items.filter((i) => out.has(i.id)); // keep the stacking order
  };
  const copySel = () => {
    const list = [...sel].map(byId).filter(Boolean) as LabItem[];
    if (!list.length) return null;
    clip = clone(withChildren(list)); pasteN = 0;
    return clip;
  };
  const STYLE_KEYS = ['fill', 'stroke', 'strokeW', 'radius', 'opacity', 'font', 'size', 'weight', 'italic', 'deco', 'textCase', 'tracking', 'leading', 'align', 'valign', 'color', 'fit'] as const;
  const pickStyle = (i: LabItem) => { const o: Record<string, unknown> = {}; for (const k of STYLE_KEYS) { const v = (i as unknown as Record<string, unknown>)[k]; if (v !== undefined) o[k] = v; } return o; };
  /** only the properties that make sense on that kind of item */
  const styleFor = (i: LabItem, st: Record<string, unknown>) => {
    const ok: Record<LabKind, string[]> = {
      text: ['font', 'size', 'weight', 'italic', 'deco', 'textCase', 'tracking', 'leading', 'align', 'valign', 'color', 'opacity'],
      rect: ['fill', 'stroke', 'strokeW', 'radius', 'opacity'], ellipse: ['fill', 'stroke', 'strokeW', 'opacity'], frame: ['fill', 'radius'],
      line: ['stroke', 'strokeW', 'opacity'], arrow: ['stroke', 'strokeW', 'opacity'], image: ['radius', 'opacity', 'fit'], video: ['radius', 'opacity', 'fit'],
    };
    const o: Record<string, unknown> = {};
    for (const k of ok[i.kind]) if (k in st) o[k] = st[k];
    return o;
  };
  /** paste: on top of the originals (one step further each time) while they are in view, else in the
      middle of the screen; `at` pastes at a point (the context menu), `inPlace` exactly where they were */
  const pasteItems = (src: LabItem[], inPlace: boolean, at?: { x: number; y: number }) => {
    if (!src.length) return;
    snap();
    const B = selBox(src), r = viewport.getBoundingClientRect();
    const tl = api.toWorld(r.left, r.top), br = api.toWorld(r.right, r.bottom);
    const visible = B.x < br.x && B.x + B.w > tl.x && B.y < br.y && B.y + B.h > tl.y;
    let dx = 0, dy = 0;
    if (at) { dx = at.x - B.x; dy = at.y - B.y; }
    else if (!inPlace) {
      if (visible) { pasteN++; dx = dy = 24 * pasteN; }
      else { const c = api.toWorld(r.left + r.width / 2, r.top + r.height / 2); dx = c.x - (B.x + B.w / 2); dy = c.y - (B.y + B.h / 2); }
    }
    const add = clone(src).map((i) => ({ ...i, id: uid(), x: Math.round(i.x + dx), y: Math.round(i.y + dy) }));
    for (const c of add) { if (c.kind === 'frame') items.unshift(c); else items.push(c); }
    sel = new Set(add.map((i) => i.id)); tool = 'select';
    commit();
  };
  const inFieldNow = () => !!document.activeElement?.closest?.('input, textarea, [contenteditable="true"], [contenteditable="plaintext-only"]') || !!textEl;
  document.addEventListener('copy', (e) => {
    if (!editing || inFieldNow() || !sel.size) return;
    const c = copySel(); if (!c) return;
    e.preventDefault(); e.clipboardData?.setData('text/plain', CLIP + JSON.stringify(c));
    status(`Copied ${c.length} item${c.length > 1 ? 's' : ''}`);
  });
  document.addEventListener('cut', (e) => {
    if (!editing || inFieldNow() || !sel.size) return;
    const c = copySel(); if (!c) return;
    e.preventDefault(); e.clipboardData?.setData('text/plain', CLIP + JSON.stringify(c));
    snap(); items = items.filter((i) => !sel.has(i.id)); sel.clear(); commit();
  });
  let shiftHeld = false;
  window.addEventListener('keydown', (e) => { shiftHeld = e.shiftKey; }, true);

  /* ---------- context menu (right-click), like Figma's ---------- */
  const menu = document.createElement('div');
  menu.className = 'labx-menu'; menu.hidden = true; menu.setAttribute('role', 'menu');
  panel.append(menu);
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
  const kb = (k: string) => k.replace('Mod', isMac ? '⌘' : 'Ctrl').replace('Alt', isMac ? '⌥' : 'Alt').replace('Shift', isMac ? '⇧' : 'Shift').replace(/\+/g, isMac ? '' : '+');
  let menuAt = { x: 0, y: 0 };
  const showMenu = (e: MouseEvent) => {
    const has = sel.size > 0;
    const row = (a: string, label: string, key = '', on = true) => `<button type="button" role="menuitem" data-m="${a}"${on ? '' : ' disabled'}><span>${label}</span><kbd>${key ? kb(key) : ''}</kbd></button>`;
    const sep = '<hr>';
    menu.innerHTML = [
      row('copy', 'Copy', 'Mod+C', has), row('cut', 'Cut', 'Mod+X', has), row('pasteHere', 'Paste here', '', clip.length > 0), row('paste', 'Paste', 'Mod+V', clip.length > 0), row('dup', 'Duplicate', 'Mod+D', has), row('del', 'Delete', 'Del', has), sep,
      row('front', 'Bring to front', 'Mod+Shift+]', has), row('forward', 'Bring forward', 'Mod+]', has), row('backward', 'Send backward', 'Mod+[', has), row('back', 'Send to back', 'Mod+Shift+[', has), sep,
      row('copyStyle', 'Copy properties', 'Mod+Alt+C', has), row('pasteStyle', 'Paste properties', 'Mod+Alt+V', has && !!styleClip), sep,
      row('zoomSel', 'Zoom to selection', 'Shift+2', has), row('selectAll', 'Select all', 'Mod+A'),
    ].join('');
    const r = panel.getBoundingClientRect();
    menu.hidden = false;
    const mw = menu.offsetWidth, mh = menu.offsetHeight;
    menu.style.left = `${Math.min(e.clientX - r.left, r.width - mw - 8)}px`;
    menu.style.top = `${Math.min(e.clientY - r.top, r.height - mh - 8)}px`;
    menuAt = api.toWorld(e.clientX, e.clientY);
  };
  const hideMenu = () => { menu.hidden = true; };
  viewport.addEventListener('contextmenu', (e) => {
    if (!editing) return;
    e.preventDefault();
    stopText();
    const t = hit(api.toWorld(e.clientX, e.clientY));
    if (t && !sel.has(t.id)) sel = new Set([t.id]);
    overlay(); props(); showMenu(e);
  });
  menu.addEventListener('pointerdown', (e) => e.stopPropagation());
  menu.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button[data-m]');
    if (!b || b.disabled) return;
    hideMenu();
    const m = b.dataset.m!;
    if (m === 'pasteHere') pasteItems(clip, false, menuAt);
    else if (m === 'zoomSel') zoomToSel();
    else act(m);
  });
  window.addEventListener('pointerdown', (e) => { if (!menu.hidden && !menu.contains(e.target as Node)) hideMenu(); }, true);
  const zoomToSel = () => { const list = [...sel].map(byId).filter(Boolean) as LabItem[]; if (list.length) api.fit(selBox(list)); };

  /* ---------- actions ---------- */
  const act = (a: string) => {
    const list = [...sel].map(byId).filter(Boolean) as LabItem[];
    if (a === 'undo') undo();
    else if (a === 'redo') redo();
    else if (a === 'upload') file.click();
    else if (a === 'paste') pasteItems(clip, false);
    else if (a === 'selectAll') { sel = new Set(items.map((i) => i.id)); overlay(); props(); }
    else if (a === 'publish') publish();
    else if (a === 'done') setEditing(false);
    else if (!list.length) return;
    else if (a === 'del') { snap(); items = items.filter((i) => !sel.has(i.id)); sel.clear(); commit(); }
    else if (a === 'dup') {
      // the same step again: if this selection is the copy from the last duplicate and was moved,
      // the next copy goes the same distance further (Figma's smart duplicate)
      let dx = 24, dy = 24;
      if (lastDup && lastDup.to.length === list.length && list.every((i, k) => i.id === lastDup!.to[k])) {
        const a0 = byId(lastDup.from[0]), b0 = byId(lastDup.to[0]);
        if (a0 && b0) { dx = b0.x - a0.x; dy = b0.y - a0.y; }
      }
      snap();
      const src = withChildren(list), ids = list.map((i) => i.id);
      const add = src.map((i) => ({ ...clone(i), id: uid(), x: i.x + dx, y: i.y + dy }));
      for (const c of add) { if (c.kind === 'frame') items.unshift(c); else items.push(c); }
      const newSel = ids.map((id) => add[src.findIndex((i) => i.id === id)]?.id).filter(Boolean) as string[];
      lastDup = { from: ids, to: newSel };
      sel = new Set(newSel); commit();
    }
    else if (a === 'forward' || a === 'backward') {
      // one step up or down the stack (Ctrl+] / Ctrl+[)
      snap();
      const order = [...items];
      const idx = (id: string) => order.findIndex((i) => i.id === id);
      const ids = [...sel].sort((x, y) => (a === 'forward' ? idx(y) - idx(x) : idx(x) - idx(y)));
      for (const id of ids) {
        const k = idx(id), j = a === 'forward' ? k + 1 : k - 1;
        if (j < 0 || j >= order.length || sel.has(order[j].id)) continue;
        [order[k], order[j]] = [order[j], order[k]];
      }
      items = order; commit();
    }
    else if (a === 'copy') copySel();
    else if (a === 'cut') { copySel(); snap(); items = items.filter((i) => !sel.has(i.id)); sel.clear(); commit(); }
    else if (a === 'copyStyle') { styleClip = pickStyle(list[0]); status('Properties copied'); }
    else if (a === 'pasteStyle') { if (!styleClip) return; snap(); for (const i of list) Object.assign(i, styleFor(i, styleClip)); commit(); }
    else if (a === 'front') { snap(); items = [...items.filter((i) => !sel.has(i.id)), ...list]; commit(); }
    else if (a === 'back') { snap(); items = [...list, ...items.filter((i) => !sel.has(i.id))]; commit(); }
    else if (a === 'natural') {
      const i = list[0];
      const m = world.querySelector<HTMLElement>(`[data-id="${i.id}"]`)?.querySelector<HTMLImageElement | HTMLVideoElement>('img, video');
      const nw = m instanceof HTMLImageElement ? m.naturalWidth : (m as HTMLVideoElement | null)?.videoWidth, nh = m instanceof HTMLImageElement ? m.naturalHeight : (m as HTMLVideoElement | null)?.videoHeight;
      if (nw && nh) { snap(); i.h = Math.round((i.w * nh) / nw); commit(); }
    }
  };
  bar.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button');
    if (!b) return;
    if (b.dataset.tool) { tool = b.dataset.tool as Tool; updateBar(); }
    else if (b.dataset.act) act(b.dataset.act);
  });

  /* ---------- text editing in place ---------- */
  let textEl: HTMLElement | null = null;
  const startText = (i: LabItem) => {
    stopText();
    const el = world.querySelector<HTMLElement>(`[data-id="${i.id}"]`);
    if (!el) return;
    textEl = el;
    el.contentEditable = 'plaintext-only';
    el.classList.add('is-typing');
    el.focus();
    const r = document.createRange(); r.selectNodeContents(el); const ws = getSelection(); ws?.removeAllRanges(); ws?.addRange(r);
    snap();
    el.addEventListener('input', () => { i.text = el.innerText.replace(/\n$/, ''); i.h = el.offsetHeight; published = false; save(); overlay(); });
    el.addEventListener('blur', () => stopText(), { once: true });
  };
  const stopText = () => {
    if (!textEl) return;
    const el = textEl; textEl = null;
    el.contentEditable = 'false'; el.classList.remove('is-typing');
    const i = byId(el.dataset.id!);
    if (i && !i.text?.trim()) { items = items.filter((x) => x !== i); sel.delete(i.id); }
    commit();
  };

  /* ---------- pointer: select / move / resize / draw / marquee / pan ---------- */
  let spaceDown = false;
  let marquee: Box | null = null;
  let draw = '';
  type Drag =
    | { k: 'pan'; lx: number; ly: number }
    | { k: 'move'; start: { x: number; y: number }; orig: Map<string, { x: number; y: number }>; moved: boolean; dup?: { copies: string[]; before: Set<string> } }
    | { k: 'resize'; h: string; ids: string[]; start: { x: number; y: number }; orig: Map<string, LabItem>; box: Box }
    | { k: 'draw'; start: { x: number; y: number } }
    | { k: 'marquee'; sx: number; sy: number; add: boolean; before: Set<string> };
  let drag: Drag | null = null;
  /** edges and centres of everything not being dragged: the smart-guide lines */
  const guideLines = (skip: Set<string>) => {
    const x: number[] = [], y: number[] = [];
    for (const i of items) { if (skip.has(i.id)) continue; const b = boxOf(i); x.push(b.x, b.x + b.w / 2, b.x + b.w); y.push(b.y, b.y + b.h / 2, b.y + b.h); }
    return { x, y };
  };
  /** the nearest guide within 6 screen px of any of `vals` */
  const snapAxis = (vals: number[], lines: number[]) => {
    const tol = 6 / view.z;
    let best: { d: number; at: number } | null = null;
    for (const v of vals) for (const l of lines) { const d = l - v; if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, at: l }; }
    return best;
  };
  const rel = (e: PointerEvent | MouseEvent) => { const r = viewport.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

  const onDown = (e: PointerEvent) => {
    if (!editing || e.button === 2) return;
    if ((e.target as Element).closest('.labx-bar, .labx-props, .lab__chrome, .lab__close')) return;
    if (textEl && textEl.contains(e.target as Node)) return; // typing: let the caret move
    stopText();
    e.preventDefault();
    viewport.setPointerCapture?.(e.pointerId);
    const pt = rel(e);
    const w = api.toWorld(e.clientX, e.clientY);
    if (e.button === 1 || spaceDown) { drag = { k: 'pan', lx: e.clientX, ly: e.clientY }; panel.classList.add('is-panning'); return; }
    const handle = (e.target as Element).closest<HTMLElement>('.labx-h, .labx-edge');
    if (handle && sel.size) {
      const list = [...sel].map(byId).filter(Boolean) as LabItem[];
      snap();
      drag = { k: 'resize', h: handle.dataset.h!, ids: list.map((i) => i.id), start: w, orig: new Map(list.map((i) => [i.id, clone(i)])), box: selBox(list) };
      return;
    }
    if (tool !== 'select') {
      if (tool === 'text') {
        snap();
        const t: LabItem = { id: uid(), kind: 'text', x: Math.round(w.x), y: Math.round(w.y - 14), w: 360, h: 34, text: 'Text', size: 28, weight: 600, font: 'ui', color: '#f2f2f0', align: 'left' };
        items.push(t); sel = new Set([t.id]); tool = 'select'; published = false; render(); updateBar(); props();
        startText(t);
        return;
      }
      drag = { k: 'draw', start: w };
      return;
    }
    const target = hit(w);
    if (target) {
      if (e.shiftKey) { sel.has(target.id) ? sel.delete(target.id) : sel.add(target.id); }
      else if (!sel.has(target.id)) sel = new Set([target.id]);
      // frames carry what's inside them
      let moving = new Set(sel);
      for (const id of sel) { const f = byId(id); if (f?.kind === 'frame') childrenOf(f).forEach((c) => moving.add(c.id)); }
      // Alt / Option + drag: drag out copies (Figma); a click without moving leaves nothing behind
      let dup: { copies: string[]; before: Set<string> } | undefined;
      if (e.altKey) {
        snap();
        const before = new Set(sel), map = new Map<string, string>();
        const copies = items.filter((i) => moving.has(i.id)).map((i) => { const c = { ...clone(i), id: uid() }; map.set(i.id, c.id); return c; });
        for (const c of copies) { if (c.kind === 'frame') items.unshift(c); else items.push(c); }
        sel = new Set([...sel].map((id) => map.get(id)!).filter(Boolean));
        moving = new Set(copies.map((c) => c.id));
        dup = { copies: copies.map((c) => c.id), before };
        world.innerHTML = renderLab(items);
      }
      drag = { k: 'move', start: w, orig: new Map([...moving].map((id) => [id, { x: byId(id)!.x, y: byId(id)!.y }])), moved: !!dup, dup };
      overlay(); props();
      return;
    }
    drag = { k: 'marquee', sx: pt.x, sy: pt.y, add: e.shiftKey, before: new Set(e.shiftKey ? sel : []) };
    if (!e.shiftKey) sel.clear();
    overlay(); props();
  };
  const onMove = (e: PointerEvent) => {
    if (!drag) return;
    const w = api.toWorld(e.clientX, e.clientY);
    if (drag.k === 'pan') { view.x += e.clientX - drag.lx; view.y += e.clientY - drag.ly; drag.lx = e.clientX; drag.ly = e.clientY; api.apply(); return; }
    if (drag.k === 'move') {
      let dx = w.x - drag.start.x, dy = w.y - drag.start.y;
      if (!drag.moved && Math.hypot(dx * view.z, dy * view.z) < 3) return;
      if (!drag.moved) { snap(); drag.moved = true; }
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      // smart guides: edges and centres snap to other items' (hold Ctrl / Cmd to move freely)
      guides = { x: [], y: [] };
      if (!(e.ctrlKey || e.metaKey)) {
        const orig = drag.orig, ids = new Set(orig.keys());
        const B = selBox([...ids].map((id) => ({ ...byId(id)!, ...orig.get(id)! } as LabItem)));
        const g = guideLines(ids);
        const sx = snapAxis([B.x + dx, B.x + B.w / 2 + dx, B.x + B.w + dx], g.x), sy = snapAxis([B.y + dy, B.y + B.h / 2 + dy, B.y + B.h + dy], g.y);
        if (sx && !(e.shiftKey && dx === 0)) { dx += sx.d; guides.x = [sx.at]; }
        if (sy && !(e.shiftKey && dy === 0)) { dy += sy.d; guides.y = [sy.at]; }
      }
      for (const [id, o] of drag.orig) {
        const i = byId(id)!; i.x = Math.round(o.x + dx); i.y = Math.round(o.y + dy);
        const el = world.querySelector<HTMLElement>(`[data-id="${id}"]`);
        if (el) { const b = boxOf(i); el.style.left = `${b.x}px`; el.style.top = `${b.y}px`; }
      }
      overlay();
      return;
    }
    if (drag.k === 'resize') {
      const h = drag.h, dx = w.x - drag.start.x, dy = w.y - drag.start.y;
      // a single line: move either end (Shift: 45° steps)
      if (h === 'p1' || h === 'p2') {
        const i = byId(drag.ids[0])!, o = drag.orig.get(i.id)!;
        let ex = (h === 'p1' ? o.x : o.x + o.w) + dx, ey = (h === 'p1' ? o.y : o.y + o.h) + dy;
        const fx = h === 'p1' ? o.x + o.w : o.x, fy = h === 'p1' ? o.y + o.h : o.y;
        if (e.shiftKey) { const a = Math.round(Math.atan2(ey - fy, ex - fx) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(ex - fx, ey - fy); ex = fx + Math.cos(a) * len; ey = fy + Math.sin(a) * len; }
        if (h === 'p1') { i.x = Math.round(ex); i.y = Math.round(ey); i.w = Math.round(fx - ex); i.h = Math.round(fy - ey); }
        else { i.w = Math.round(ex - o.x); i.h = Math.round(ey - o.y); }
        const el = world.querySelector<HTMLElement>(`[data-id="${i.id}"]`);
        if (el) el.outerHTML = renderLabItem(i);
        overlay();
        return;
      }
      /* Figma's resize: Shift keeps the proportions (or frees locked ones), Alt / Option resizes
         from the centre, Ctrl / Cmd ignores the smart guides. The Scale tool (K) always keeps the
         proportions and scales text size, strokes and corner radii with the box. */
      const B = drag.box, list = drag.ids.map((id) => byId(id)!).filter(Boolean);
      const one = list.length === 1 ? drag.orig.get(list[0].id)! : null;
      const scaling = tool === 'scale';
      const keep = scaling || ((one ? keepsRatio(one) : false) !== e.shiftKey);
      const fromCentre = e.altKey;
      const cx = B.x + B.w / 2, cy = B.y + B.h / 2;
      let x0 = B.x, y0 = B.y, x1 = B.x + B.w, y1 = B.y + B.h;
      if (h.includes('w')) x0 += dx; if (h.includes('e')) x1 += dx;
      if (h.includes('n')) y0 += dy; if (h.includes('s')) y1 += dy;
      guides = { x: [], y: [] };
      if (!(e.ctrlKey || e.metaKey) && !keep) {
        const g = guideLines(new Set(drag.ids));
        if (h.includes('w')) { const m = snapAxis([x0], g.x); if (m) { x0 += m.d; guides.x.push(m.at); } }
        if (h.includes('e')) { const m = snapAxis([x1], g.x); if (m) { x1 += m.d; guides.x.push(m.at); } }
        if (h.includes('n')) { const m = snapAxis([y0], g.y); if (m) { y0 += m.d; guides.y.push(m.at); } }
        if (h.includes('s')) { const m = snapAxis([y1], g.y); if (m) { y1 += m.d; guides.y.push(m.at); } }
      }
      if (fromCentre) {
        if (h.includes('w')) x1 = 2 * cx - x0; if (h.includes('e')) x0 = 2 * cx - x1;
        if (h.includes('n')) y1 = 2 * cy - y0; if (h.includes('s')) y0 = 2 * cy - y1;
      }
      if (keep && B.w > 0 && B.h > 0) {
        const ar = B.w / B.h;
        let nw = Math.abs(x1 - x0), nh = Math.abs(y1 - y0);
        if (h.length === 2) { if (nw / ar > nh) nh = nw / ar; else nw = nh * ar; }
        else if (h === 'e' || h === 'w') nh = nw / ar; else nw = nh * ar;
        // corners grow away from the opposite corner; sides (and Alt) grow around the centre line
        if (h.length === 2 && !fromCentre) {
          if (h.includes('w')) x0 = x1 - nw; else x1 = x0 + nw;
          if (h.includes('n')) y0 = y1 - nh; else y1 = y0 + nh;
        } else {
          if (h === 'e' || h === 'w' || fromCentre) { y0 = cy - nh / 2; y1 = cy + nh / 2; }
          if (h === 'n' || h === 's' || fromCentre) { x0 = cx - nw / 2; x1 = cx + nw / 2; }
          if (!fromCentre && (h === 'e' || h === 'w')) { if (h === 'w') x0 = x1 - nw; else x1 = x0 + nw; }
          if (!fromCentre && (h === 'n' || h === 's')) { if (h === 'n') y0 = y1 - nh; else y1 = y0 + nh; }
        }
      }
      const N = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.max(1, Math.abs(x1 - x0)), h: Math.max(1, Math.abs(y1 - y0)) };
      const sx = B.w ? N.w / B.w : 1, sy = B.h ? N.h / B.h : 1, su = Math.sqrt(sx * sy);
      for (const i of list) {
        const o = drag.orig.get(i.id)!;
        i.x = Math.round(N.x + (o.x - B.x) * sx); i.y = Math.round(N.y + (o.y - B.y) * sy);
        if (isLine(i)) { i.w = Math.round(o.w * sx); i.h = Math.round(o.h * sy); }
        else { i.w = Math.max(1, Math.round(o.w * sx)); i.h = Math.max(1, Math.round(o.h * sy)); }
        if (scaling) {
          if (o.size != null || i.kind === 'text') i.size = Math.max(1, Math.round((o.size ?? 24) * su * 10) / 10);
          if (o.strokeW != null) i.strokeW = Math.max(0.5, Math.round(o.strokeW * su * 10) / 10);
          if (o.radius != null) i.radius = Math.round(o.radius * su);
        }
        if (i.kind === 'text' && !scaling) {
          // text boxes: a side handle fixes the width (the height follows the text); pulling the top
          // or bottom fixes the box (Figma's Auto width → Auto height → Fixed size)
          const sz = o.sizing || 'auto-h';
          if (h === 'e' || h === 'w') { if (sz === 'auto-w') i.sizing = 'auto-h'; }
          else if (list.length === 1) i.sizing = 'fixed';
        }
        const el = world.querySelector<HTMLElement>(`[data-id="${i.id}"]`);
        if (el) el.outerHTML = renderLabItem(i);
      }
      if (list.some((i) => i.kind === 'text')) measureTexts();
      overlay();
      return;
    }
    if (drag.k === 'draw') {
      const b = drawBox(drag.start, w, e.shiftKey);
      const a = toScreen(b.x, b.y);
      draw = tool === 'line' || tool === 'arrow'
        ? (() => { const p = toScreen(drag.start.x, drag.start.y), q = toScreen(drag.start.x + b.w, drag.start.y + b.h); return `<svg class="labx-lsel"><line x1="${p.x}" y1="${p.y}" x2="${q.x}" y2="${q.y}"/></svg>`; })()
        : `<div class="labx-sel labx-ghost${tool === 'ellipse' ? ' is-round' : ''}" style="left:${a.x}px;top:${a.y}px;width:${b.w * view.z}px;height:${b.h * view.z}px"></div>`;
      overlay();
      return;
    }
    if (drag.k === 'marquee') {
      const p = rel(e);
      marquee = { x: Math.min(drag.sx, p.x), y: Math.min(drag.sy, p.y), w: Math.abs(p.x - drag.sx), h: Math.abs(p.y - drag.sy) };
      const r = viewport.getBoundingClientRect();
      const a = api.toWorld(marquee.x + r.left, marquee.y + r.top), b = api.toWorld(marquee.x + marquee.w + r.left, marquee.y + marquee.h + r.top);
      const mb = { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
      sel = new Set(drag.before);
      for (const i of items) { const ib = boxOf(i); if (ib.x < mb.x + mb.w && ib.x + ib.w > mb.x && ib.y < mb.y + mb.h && ib.y + ib.h > mb.y && !(i.kind === 'frame' && !(ib.x >= mb.x && ib.y >= mb.y && ib.x + ib.w <= mb.x + mb.w && ib.y + ib.h <= mb.y + mb.h))) sel.add(i.id); }
      overlay();
    }
  };
  /** the box being drawn; for lines (x, y) is the start and (w, h) the run */
  const drawBox = (s0: { x: number; y: number }, w: { x: number; y: number }, square: boolean): Box => {
    let dx = w.x - s0.x, dy = w.y - s0.y;
    if (tool === 'line' || tool === 'arrow') {
      if (square) { const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), l = Math.hypot(dx, dy); dx = Math.cos(a) * l; dy = Math.sin(a) * l; }
      return { x: s0.x, y: s0.y, w: dx, h: dy };
    }
    if (square) { const m = Math.max(Math.abs(dx), Math.abs(dy)); dx = Math.sign(dx || 1) * m; dy = Math.sign(dy || 1) * m; }
    return { x: Math.min(s0.x, s0.x + dx), y: Math.min(s0.y, s0.y + dy), w: Math.abs(dx), h: Math.abs(dy) };
  };
  const onUp = (e: PointerEvent) => {
    const d = drag;
    drag = null;
    panel.classList.remove('is-panning');
    if (!d) return;
    if (d.k === 'move') {
      guides = { x: [], y: [] };
      if (d.dup) {
        const c = d.dup.copies;
        const still = c.every((id) => { const i = byId(id), o = d.orig.get(id); return i && o && i.x === o.x && i.y === o.y; });
        if (still) { items = items.filter((i) => !c.includes(i.id)); sel = d.dup.before; past.pop(); render(); overlay(); props(); updateBar(); }
        else { lastDup = { from: [...d.dup.before], to: [...sel] }; commit(); }
        return;
      }
      if (d.moved) commit();
      else if (!e.shiftKey && d.orig.size) { const t = hit(api.toWorld(e.clientX, e.clientY)); if (t) sel = new Set([t.id]); overlay(); props(); }
      else overlay();
    }
    else if (d.k === 'resize') { guides = { x: [], y: [] }; commit(); }
    else if (d.k === 'marquee') { marquee = null; overlay(); props(); }
    else if (d.k === 'draw') {
      draw = '';
      const w = api.toWorld(e.clientX, e.clientY);
      let b = drawBox(d.start, w, e.shiftKey);
      const tiny = Math.hypot(b.w, b.h) * view.z < 6;
      const kind = tool as LabKind;
      if (tiny) b = kind === 'line' || kind === 'arrow' ? { x: d.start.x, y: d.start.y, w: 240, h: 0 } : kind === 'frame' ? { x: d.start.x, y: d.start.y, w: 900, h: 600 } : { x: d.start.x, y: d.start.y, w: 240, h: 160 };
      snap();
      const n: LabItem = { id: uid(), kind, ...{ x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) } };
      if (kind === 'frame') Object.assign(n, { name: `Section ${items.filter((i) => i.kind === 'frame').length + 1}`, fill: '#ffffff08', radius: 28 });
      if (kind === 'rect') Object.assign(n, { fill: '#ffffff14', radius: 16 });
      if (kind === 'ellipse') Object.assign(n, { fill: '#ffffff14' });
      if (kind === 'line' || kind === 'arrow') Object.assign(n, { stroke: '#ffffff', strokeW: 2 });
      // a new frame goes underneath everything; other shapes on top
      if (kind === 'frame') items.unshift(n); else items.push(n);
      sel = new Set([n.id]); tool = 'select';
      commit();
    }
  };
  viewport.addEventListener('pointerdown', onDown);
  viewport.addEventListener('pointermove', onMove);
  viewport.addEventListener('pointerup', onUp);
  viewport.addEventListener('pointercancel', onUp);
  ov.addEventListener('pointerdown', onDown); // resize handles live on the overlay; the viewport captures the rest
  viewport.addEventListener('dblclick', (e) => {
    if (!editing) return;
    const t = hit(api.toWorld(e.clientX, e.clientY));
    if (t?.kind === 'text') { sel = new Set([t.id]); props(); startText(t); }
    else if (t?.kind === 'frame') { sel = new Set([t.id]); props(); propsEl.querySelector<HTMLInputElement>('[data-set="name"]')?.select(); }
  });

  /* ---------- keyboard (captured before the router, so Esc doesn't close the Lab) ---------- */
  window.addEventListener('keydown', (e) => {
    if (!editing) return;
    const inField = (e.target as Element).closest?.('input, textarea, [contenteditable="true"], [contenteditable="plaintext-only"]');
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape') {
      e.stopImmediatePropagation(); e.preventDefault();
      if (textEl) { textEl.blur(); return; }
      if (inField) { (e.target as HTMLElement).blur(); return; }
      if (tool !== 'select') { tool = 'select'; updateBar(); return; }
      if (sel.size) { sel.clear(); overlay(); props(); return; }
      setEditing(false);
      return;
    }
    if (inField) return;
    if (e.key === ' ') { spaceDown = true; panel.classList.add('is-space'); e.preventDefault(); return; }
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); act('dup'); return; }
    if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); sel = new Set(items.map((i) => i.id)); overlay(); props(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); act('del'); return; }
    if (e.key.startsWith('Arrow') && sel.size) {
      e.preventDefault(); snap();
      const s2 = e.shiftKey ? 10 : 1, dx = e.key === 'ArrowLeft' ? -s2 : e.key === 'ArrowRight' ? s2 : 0, dy = e.key === 'ArrowUp' ? -s2 : e.key === 'ArrowDown' ? s2 : 0;
      for (const id of sel) { const i = byId(id)!; i.x += dx; i.y += dy; }
      commit(); return;
    }
    if (!menu.hidden) hideMenu();
    // Figma's stacking and property shortcuts
    if (mod && (e.code === 'BracketRight' || e.code === 'BracketLeft')) { e.preventDefault(); act(e.code === 'BracketRight' ? (e.shiftKey ? 'front' : 'forward') : (e.shiftKey ? 'back' : 'backward')); return; }
    if (mod && e.altKey && e.code === 'KeyC') { e.preventDefault(); act('copyStyle'); return; }
    if (mod && e.altKey && e.code === 'KeyV') { e.preventDefault(); act('pasteStyle'); return; }
    // zoom: Shift+1 everything, Shift+2 the selection, Shift+0 100 %, Ctrl + / − around the centre
    if (e.shiftKey && !mod && e.code === 'Digit1') { e.preventDefault(); api.fit(); return; }
    if (e.shiftKey && !mod && e.code === 'Digit2') { e.preventDefault(); zoomToSel(); return; }
    if (e.shiftKey && !mod && e.code === 'Digit0') { e.preventDefault(); const r = viewport.getBoundingClientRect(); api.zoomAt(1 / view.z, r.width / 2, r.height / 2); return; }
    if (mod && (e.key === '=' || e.key === '+' || e.key === '-')) { e.preventDefault(); const r = viewport.getBoundingClientRect(); api.zoomAt(e.key === '-' ? 0.8 : 1.25, r.width / 2, r.height / 2); return; }
    // Enter: edit a text, or step into a frame (select what's inside); Shift+Enter: back out to the frame
    if (e.key === 'Enter' && sel.size) {
      e.preventDefault();
      const list = [...sel].map(byId).filter(Boolean) as LabItem[];
      if (e.shiftKey) { const f = items.filter((x) => x.kind === 'frame' && list.every((i) => i !== x && inside(center(i), x))).sort((a2, b2) => a2.w * a2.h - b2.w * b2.h)[0]; if (f) { sel = new Set([f.id]); overlay(); props(); } return; }
      if (list.length === 1 && list[0].kind === 'text') { startText(list[0]); return; }
      const kids = list.filter((i) => i.kind === 'frame').flatMap((f) => childrenOf(f));
      if (kids.length) { sel = new Set(kids.map((i) => i.id)); overlay(); props(); }
      return;
    }
    // Tab / Shift+Tab: the next / previous item in the stack
    if (e.key === 'Tab' && items.length) {
      e.preventDefault();
      const order = labOrder(items), cur = [...sel].pop();
      const k = cur ? order.findIndex((i) => i.id === cur) : -1;
      const n = order[(k + (e.shiftKey ? -1 : 1) + order.length) % order.length];
      sel = new Set([n.id]); overlay(); props(); return;
    }
    // Ctrl+R: rename a section
    if (mod && e.code === 'KeyR' && sel.size === 1 && byId([...sel][0])?.kind === 'frame') { e.preventDefault(); propsEl.querySelector<HTMLInputElement>('[data-set="name"]')?.select(); return; }
    // text formatting like Figma: Ctrl+B / I / U, Ctrl+Shift+X strikethrough, Ctrl+Shift+> / < size
    const texts = [...sel].map(byId).filter((i) => i?.kind === 'text') as LabItem[];
    if (mod && texts.length) {
      const k = e.key.toLowerCase();
      const all = (f: (i: LabItem) => boolean) => texts.every(f);
      if (k === 'b' && !e.shiftKey) { e.preventDefault(); setProp('weight', all((i) => (i.weight ?? 400) >= 700) ? '400' : '700'); return; }
      if (k === 'i' && !e.shiftKey) { e.preventDefault(); setProp('italic', all((i) => !!i.italic) ? '' : '1'); return; }
      if (k === 'u' && !e.shiftKey) { e.preventDefault(); setProp('deco', all((i) => i.deco === 'underline') ? '' : 'underline'); return; }
      if (k === 'x' && e.shiftKey) { e.preventDefault(); setProp('deco', all((i) => i.deco === 'strike') ? '' : 'strike'); return; }
      if (e.shiftKey && (e.key === '>' || e.key === '.' || e.key === '<' || e.key === ',')) {
        e.preventDefault(); snap();
        const up = e.key === '>' || e.key === '.';
        for (const i of texts) i.size = Math.max(1, (i.size ?? 24) + (up ? 1 : -1));
        commit(); return;
      }
    }
    const keys: Record<string, Tool> = { v: 'select', k: 'scale', f: 'frame', r: 'rect', o: 'ellipse', l: 'line', a: 'arrow', t: 'text' };
    if (!mod && keys[e.key.toLowerCase()]) { tool = keys[e.key.toLowerCase()]; updateBar(); }
  }, true);
  window.addEventListener('keyup', (e) => { if (e.key === ' ') { spaceDown = false; panel.classList.remove('is-space'); } if (e.key === 'Alt' && measure) { measure = ''; overlay(); } });
  window.addEventListener('blur', () => { if (measure) { measure = ''; overlay(); } });
  /* Alt / Option over another item shows the distances to it (Figma's measure); over nothing, to
     the frame the selection sits in */
  viewport.addEventListener('pointermove', (e) => {
    if (!editing || drag || !sel.size) return;
    if (!e.altKey) { if (measure) { measure = ''; overlay(); } return; }
    const list = [...sel].map(byId).filter(Boolean) as LabItem[];
    const S = selBox(list);
    let t = hit(api.toWorld(e.clientX, e.clientY));
    if (t && sel.has(t.id)) t = null;
    if (!t) t = items.filter((x) => x.kind === 'frame' && !sel.has(x.id) && list.every((i) => inside(center(i), x))).sort((a2, b2) => a2.w * a2.h - b2.w * b2.h)[0] ?? null;
    const m = t ? measureLines(S, boxOf(t)) : '';
    if (m !== measure) { measure = m; overlay(); }
  });
  const measureLines = (S: Box, T: Box) => {
    const out: string[] = [];
    const line = (x1: number, y1: number, x2: number, y2: number) => {
      const d = Math.round(Math.abs(x2 - x1) + Math.abs(y2 - y1));
      if (d <= 0) return;
      const a = toScreen(x1, y1), b = toScreen(x2, y2), vert = x1 === x2;
      out.push(`<i class="labx-measure${vert ? ' is-v' : ''}" style="left:${Math.min(a.x, b.x)}px;top:${Math.min(a.y, b.y)}px;${vert ? `height:${Math.abs(b.y - a.y)}px` : `width:${Math.abs(b.x - a.x)}px`}"></i><span class="labx-mlabel" style="left:${(a.x + b.x) / 2}px;top:${(a.y + b.y) / 2}px">${d}</span>`);
    };
    const cx = S.x + S.w / 2, cy = S.y + S.h / 2;
    const contains = T.x <= S.x && T.y <= S.y && T.x + T.w >= S.x + S.w && T.y + T.h >= S.y + S.h;
    if (contains) {
      line(T.x, cy, S.x, cy); line(S.x + S.w, cy, T.x + T.w, cy); line(cx, T.y, cx, S.y); line(cx, S.y + S.h, cx, T.y + T.h);
    } else {
      const oy = Math.max(S.y, T.y), oy2 = Math.min(S.y + S.h, T.y + T.h), my = oy < oy2 ? (oy + oy2) / 2 : cy;
      const ox = Math.max(S.x, T.x), ox2 = Math.min(S.x + S.w, T.x + T.w), mx = ox < ox2 ? (ox + ox2) / 2 : cx;
      if (T.x >= S.x + S.w) line(S.x + S.w, my, T.x, my); else if (T.x + T.w <= S.x) line(T.x + T.w, my, S.x, my);
      if (T.y >= S.y + S.h) line(mx, S.y + S.h, mx, T.y); else if (T.y + T.h <= S.y) line(mx, T.y + T.h, mx, S.y);
    }
    const tb = toScreen(T.x, T.y);
    out.push(`<div class="labx-mbox" style="left:${tb.x}px;top:${tb.y}px;width:${T.w * view.z}px;height:${T.h * view.z}px"></div>`);
    return out.join('');
  };

  /* ---------- files: upload button, drop, paste ---------- */
  const toWebp = async (src: Blob, max: number): Promise<{ blob: Blob; w: number; h: number }> => {
    const bmp = await createImageBitmap(src);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob>((res) => c.toBlob((b) => res(b!), 'image/webp', 0.86));
    return { blob, w: bmp.width, h: bmp.height };
  };
  const stash = async (name: string, blob: Blob, type: string) => {
    const path = `${MEDIA_DIR}/${name}`;
    const p: Pending = { path, base64: await b64(blob), type };
    pending.set(path, p);
    await idbPut(p);
    const url = '/' + path.replace(/^public\//, '');
    local.set(url, URL.createObjectURL(blob));
    return url;
  };
  const slug = (n: string) => n.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'file';
  const addFiles = async (files: File[], at?: { x: number; y: number }) => {
    if (!files.length) return;
    if (!editing) setEditing(true);
    const r = viewport.getBoundingClientRect();
    let p = at ?? api.toWorld(r.left + r.width / 2, r.top + r.height / 2);
    busy = true;
    const added: LabItem[] = [];
    snap();
    for (const f of files) {
      try {
        status(`Adding ${f.name}…`, 'busy');
        const id = uid(), base = `${slug(f.name)}-${id}`;
        if (f.type.startsWith('video/')) {
          if (f.size > MAX_VIDEO) { status(`${f.name} is over 40 MB — export a smaller MP4`, 'err'); continue; }
          const src = await stash(`${base}.${f.type.includes('webm') ? 'webm' : 'mp4'}`, f, f.type);
          // a poster frame for the home card and while it loads
          const v = document.createElement('video');
          v.muted = true; v.src = local.get(src)!; v.preload = 'auto';
          await new Promise<void>((res) => { v.onloadeddata = () => res(); v.onerror = () => res(); setTimeout(res, 5000); });
          v.currentTime = Math.min(0.5, (v.duration || 1) / 3);
          await new Promise<void>((res) => { v.onseeked = () => res(); setTimeout(res, 2000); });
          const vw = v.videoWidth || 1280, vh = v.videoHeight || 720;
          const c = document.createElement('canvas'); c.width = Math.min(960, vw); c.height = Math.round((c.width * vh) / vw);
          c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
          const pb = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/webp', 0.8));
          const poster = pb ? await stash(`${base}-poster.webp`, pb, 'image/webp') : '';
          const k = Math.min(1, 640 / Math.max(vw, vh));
          added.push({ id, kind: 'video', x: Math.round(p.x), y: Math.round(p.y), w: Math.round(vw * k), h: Math.round(vh * k), src, poster, radius: 16 });
        } else if (f.type.startsWith('image/')) {
          const keepAsIs = /svg|gif/.test(f.type);
          let w = 0, h = 0, src = '', thumb: string | undefined;
          if (keepAsIs) {
            src = await stash(`${base}.${f.type.includes('svg') ? 'svg' : 'gif'}`, f, f.type);
            const im = new Image(); im.src = local.get(src)!; await im.decode().catch(() => {});
            w = im.naturalWidth || 400; h = im.naturalHeight || 300;
          } else {
            const full = await toWebp(f, 2400);
            w = full.w; h = full.h;
            src = await stash(`${base}.webp`, full.blob, 'image/webp');
            if (Math.max(w, h) > 600) thumb = await stash(`${base}-thumb.webp`, (await toWebp(f, 480)).blob, 'image/webp');
          }
          const k = Math.min(1, 640 / Math.max(w, h));
          added.push({ id, kind: 'image', x: Math.round(p.x), y: Math.round(p.y), w: Math.round(w * k), h: Math.round(h * k), src, thumb, alt: f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '), radius: 16 });
        } else continue;
        p = { x: p.x + 40, y: p.y + 40 };
      } catch { status(`Couldn't read ${f.name}`, 'err'); }
    }
    busy = false;
    if (!added.length) { past.pop(); updateBar(); return; }
    items.push(...added);
    sel = new Set(added.map((i) => i.id));
    commit();
  };
  file.addEventListener('change', () => { addFiles(Array.from(file.files || [])); file.value = ''; });
  panel.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); panel.classList.add('is-drop'); } });
  panel.addEventListener('dragleave', (e) => { if (e.target === panel || !panel.contains(e.relatedTarget as Node)) panel.classList.remove('is-drop'); });
  panel.addEventListener('drop', (e) => {
    if (!e.dataTransfer?.files.length) return;
    e.preventDefault(); panel.classList.remove('is-drop');
    addFiles(Array.from(e.dataTransfer.files), api.toWorld(e.clientX, e.clientY));
  });
  window.addEventListener('paste', (e) => {
    if (!editing || (e.target as Element).closest?.('input, textarea, [contenteditable="true"], [contenteditable="plaintext-only"]')) return;
    const files = Array.from(e.clipboardData?.files || []);
    if (files.length) { e.preventDefault(); addFiles(files); return; }
    const txt = e.clipboardData?.getData('text/plain') || '';
    if (txt.startsWith(CLIP)) {
      e.preventDefault();
      try { const got = JSON.parse(txt.slice(CLIP.length)) as LabItem[]; if (JSON.stringify(got) !== JSON.stringify(clip)) pasteN = 0; clip = got; } catch { /* keep the last copy */ }
      pasteItems(clip, shiftHeld); // Ctrl+Shift+V pastes in place
    } else if (clip.length && !txt) { e.preventDefault(); pasteItems(clip, shiftHeld); }
  });

  /* ---------- publish ---------- */
  const publish = async () => {
    if (busy) return;
    busy = true;
    const btn = bar.querySelector<HTMLButtonElement>('[data-act="publish"]')!;
    btn.disabled = true;
    try {
      status('Checking GitHub…', 'busy');
      let remoteUpdated = '';
      try { const f = await gh.getFile(LAB_PATH); remoteUpdated = JSON.parse(f.content).updated; } catch { /* first publish */ }
      if (remoteUpdated && base && remoteUpdated !== base && !confirm('The Lab was changed on GitHub after you started editing here. Publishing replaces that version with yours. Continue?')) { busy = false; updateBar(); return; }
      measureTexts();
      const updated = new Date().toISOString();
      // drop uploads that were deleted from the board before publishing
      const used = JSON.stringify(items);
      const files = [...pending.values()].filter((p) => used.includes('/' + p.path.replace(/^public\//, ''))).map((p) => ({ path: p.path, base64: p.base64 }));
      files.push({ path: LAB_PATH, text: JSON.stringify({ updated, items }, null, 2) + '\n' } as never);
      await gh.commit(files as never, `Lab: update the board${files.length > 1 ? ` (+${files.length - 1} file${files.length > 2 ? 's' : ''})` : ''}\n\nPublished from the Lab editor.`, (step, n, t) => status(`${step} (${n + 1}/${t + 1})`, 'busy'));
      // new files are served from GitHub until the site has rebuilt with them
      for (const p of pending.values()) recent['/' + p.path.replace(/^public\//, '')] = Date.now();
      localStorage.setItem(RECENT, JSON.stringify(recent));
      pending.clear(); await idbClear();
      base = updated; published = true;
      const d: Draft = { items, updated, base, published: true };
      localStorage.setItem(DRAFT, JSON.stringify(d));
      busy = false;
      status('Published — the live Lab updates in about a minute', 'ok');
      updateBar();
      status('Published — the live Lab updates in about a minute', 'ok');
    } catch (err) {
      busy = false;
      updateBar();
      status(`Publish failed: ${(err as Error).message}`, 'err');
    }
  };

  // leaving with unpublished work: a gentle reminder (the draft is kept either way)
  window.addEventListener('beforeunload', (e) => { if (!published && editing) { e.preventDefault(); } });
  updateBar();
}
