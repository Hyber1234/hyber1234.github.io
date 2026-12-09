import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useStore, state, updateProject, edit, undo, redo, previewPayload, toast, SLUG_RE, isUrl } from '../store';
import type { Block, BlockType, Project } from '../../lib/types';
import { renderArticle, renderBlock, esc, sized } from '../../lib/render';
import { I, Btn, Card, Field, Text, Area, Seg, SegField, Toggle, Slider, MediaField, TagInput, Select, FocusGrid, Note, thumb, ago, Pill } from '../ui';
import { nav, siteUrl, PublishButton, ChangesStatus } from '../app';
import { CATALOG, META, newBlock, blockLabel, blockKind } from '../blocks-def';
import { BlockSettings, SharedSettings, makeSetter, setPath, getPath } from '../blocks-ui';
import { useFrame, MiniFrame, DEVICES, type Device } from '../frame';
import { DeleteProjectDialog, newId } from './dialogs';
import { projectStatus, isLive } from './projects';

type Tab = 'basics' | 'content' | 'display' | 'seo';

/* ======================================================================== editor shell */
export function Editor({ slug, tab }: { slug: string; tab: Tab }) {
  const s = useStore();
  const p = s.draft!.projects.find((x) => x.slug === slug);
  const [device, setDevice] = useState<Device>('desktop');
  const [del, setDel] = useState(false);
  const [preview, setPreview] = useState(false);
  if (!p) return (
    <div class="builder"><div class="loading"><div class="col" style={{ alignItems: 'center' }}><I n="file-question" s={28} /><b>No project at /projects/{slug}</b><span class="muted">It may have been renamed or deleted.</span><a class="btn btn--primary" href="#/projects">Back to projects</a></div></div></div>
  );
  const st = projectStatus(p);
  const openPreview = () => {
    if (isLive(p.slug) && p.status === 'published') { previewPayload(); window.open(siteUrl(`/projects/${p.slug}/?preview`), '_blank'); }
    else setPreview(true);
  };
  return (
    <div class="builder">
      <div class="btop">
        <a class="btn btn--icon" href="#/projects" aria-label="Back to projects" title="Back to projects"><I n="arrow-left" s={15} /></a>
        <div class="btop__title"><b>{p.title || 'Untitled'}</b><span>/projects/{p.slug}</span></div>
        <Pill kind={st.kind}>{st.label}</Pill>
        <Seg value={tab} onChange={(t) => nav(`/projects/${p.slug}/${t}`)} options={[{ value: 'basics', label: 'Basics' }, { value: 'content', label: 'Content' }, { value: 'display', label: 'Display' }, { value: 'seo', label: 'SEO & sharing' }]} />
        <span class="grow" />
        {tab === 'content' && <Seg value={device} onChange={setDevice} options={[{ value: 'desktop', icon: 'monitor', title: 'Desktop (1440)' }, { value: 'tablet', icon: 'tablet', title: 'Tablet (834)' }, { value: 'phone', icon: 'smartphone', title: 'Phone (390)' }]} />}
        <Btn icon="undo-2" title="Undo (⌘Z)" disabled={!s.past.length} onClick={undo} />
        <Btn icon="redo-2" title="Redo (⇧⌘Z)" disabled={!s.future.length} onClick={redo} />
        <span class="small faint" style={{ minWidth: '70px' }}>{s.savedAt ? `Saved ${ago(s.savedAt)}` : 'Autosave on'}</span>
        <Btn kind="danger" icon="trash-2" title="Delete project" onClick={() => setDel(true)} />
        <Btn icon="eye" onClick={openPreview} title={isLive(p.slug) ? 'Preview this page on the real site with your changes' : 'Preview this page'}>Preview</Btn>
        {isLive(p.slug) && <a class="btn btn--icon" href={siteUrl(`/projects/${p.slug}/`)} target="_blank" rel="noopener" title="View the live page"><I n="external-link" s={15} /></a>}
        <ChangesStatus />
        <PublishButton />
      </div>
      {tab === 'content' && <Builder p={p} device={device} />}
      {tab === 'basics' && <BasicsTab p={p} />}
      {tab === 'display' && <DisplayTab p={p} />}
      {tab === 'seo' && <SeoTab p={p} />}
      {del && <DeleteProjectDialog project={p} onClose={() => setDel(false)} />}
      {preview && <PreviewOverlay p={p} onClose={() => setPreview(false)} />}
    </div>
  );
}

const publishedList = (p: Project) => state.draft!.projects.filter((x) => x.status === 'published' || x.slug === p.slug);

function PreviewOverlay({ p, onClose }: { p: Project; onClose: () => void }) {
  const s = useStore();
  const [device, setDevice] = useState<Device>('desktop');
  const html = useMemo(() => `<article class="pp">${renderArticle(p, publishedList(p))}</article>`, [p]);
  const avail = Math.min(innerWidth - 80, DEVICES[device]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);
  return (
    <div class="overlay" style={{ placeItems: 'start center', overflowY: 'auto', background: '#000000e6' }}>
      <div class="col" style={{ width: `${avail}px`, gap: '12px' }}>
        <div class="row" style={{ alignItems: 'center', flex: 'none' }}>
          <b class="grow">Preview · {p.title} {p.status === 'draft' && <span class="faint">(draft — not on the site yet)</span>}</b>
          <Seg value={device} onChange={setDevice} options={[{ value: 'desktop', icon: 'monitor', title: 'Desktop' }, { value: 'tablet', icon: 'tablet', title: 'Tablet' }, { value: 'phone', icon: 'smartphone', title: 'Phone' }]} />
          <Btn icon="x" onClick={onClose}>Close</Btn>
        </div>
        <MiniFrame html={html} site={s.draft!.site} width={DEVICES[device]} avail={avail} />
      </div>
    </div>
  );
}

/* ======================================================================== builder */
const INLINE: Partial<Record<BlockType, [string, string, boolean?][]>> = {
  text: [['.blk-eyebrow', 'eyebrow'], ['.blk-heading', 'heading'], ['.blk-rich', 'body', true]],
  imageText: [['.blk-eyebrow', 'eyebrow'], ['.blk-heading', 'heading'], ['.blk-rich', 'body', true]],
  quote: [['blockquote', 'text'], ['figcaption strong', 'name'], ['figcaption span span', 'role']],
  list: [['.blk-list__txt strong', 'items.#.title'], ['.blk-list__txt span', 'items.#.desc']],
  carousel: [['.blk-eyebrow', 'eyebrow']],
  timeline: [['.blk-eyebrow', 'eyebrow'], ['.blk-tl__when', 'steps.#.label'], ['.blk-tl__step strong', 'steps.#.title'], ['.blk-tl__text', 'steps.#.text']],
  stats: [['.blk-eyebrow', 'eyebrow'], ['.blk-stat__v', 'items.#.value'], ['.blk-stat__l', 'items.#.label']],
  image: [['figcaption', 'caption']],
  gif: [['figcaption', 'caption']],
};
const CLIP_KEY = 'cms-clipboard';
const SVG = (d: string) => `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const OV_ICONS: Record<string, string> = {
  up: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>', down: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  hide: '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/>',
  show: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  del: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  grip: '<circle cx="9" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="19" r="1"/>', bold: '<path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"/>',
  italic: '<line x1="19" x2="10" y1="4" y2="4"/><line x1="14" x2="5" y1="20" y2="20"/><line x1="15" x2="9" y1="4" y2="20"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  mark: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
};

function Builder({ p, device }: { p: Project; device: Device }) {
  const s = useStore();
  const [sel, setSel] = useState<string | null>(p.blocks[0]?.id ?? null);
  const [menu, setMenu] = useState<{ index: number; x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<{ id: string; pos: 'top' | 'bottom' } | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState(900);
  useLayoutEffect(() => {
    const el = canvasRef.current!;
    const ro = new ResizeObserver(() => setAvail(el.clientWidth - 80));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const width = DEVICES[device];
  const { ref, doc, h, scale } = useFrame(s.draft!.site, width, avail);
  const editing = useRef(false);
  const selRef = useRef(sel); selRef.current = sel;
  const pRef = useRef(p); pRef.current = p;

  const blocks = p.blocks;
  const selBlock = blocks.find((b) => b.id === sel) ?? null;
  const idx = (id: string) => pRef.current.blocks.findIndex((b) => b.id === id);
  const editBlocks = (fn: (b: Block[]) => void) => updateProject(p.slug, (x) => fn(x.blocks));
  const move = (id: string, d: number) => editBlocks((bs) => { const i = bs.findIndex((b) => b.id === id); const j = i + d; if (i < 0 || j < 0 || j >= bs.length) return; [bs[i], bs[j]] = [bs[j], bs[i]]; });
  const dup = (id: string) => { const nid = newId(); editBlocks((bs) => { const i = bs.findIndex((b) => b.id === id); const c = JSON.parse(JSON.stringify(bs[i])); c.id = nid; bs.splice(i + 1, 0, c); }); setSel(nid); toast('Block duplicated.'); };
  const remove = (id: string) => { const i = idx(id); editBlocks((bs) => { bs.splice(bs.findIndex((b) => b.id === id), 1); }); setSel(pRef.current.blocks[i + 1]?.id ?? pRef.current.blocks[i - 1]?.id ?? null); toast('Block deleted.', 'ok', { label: 'Undo', run: undo }); };
  const toggleHide = (id: string) => editBlocks((bs) => { const b = bs.find((x) => x.id === id); if (b) b.common.hidden = !b.common.hidden; });
  const insert = (type: BlockType, at: number) => { const b = newBlock(type); editBlocks((bs) => { bs.splice(at, 0, b); }); setSel(b.id); setMenu(null); };
  const openMenuAt = (index: number, x: number, y: number) => setMenu({ index, x: Math.min(x, innerWidth - 500), y: Math.min(y, innerHeight - 420) });

  /* ---- render into the frame ---- */
  const html = useMemo(() => renderArticle(p, publishedList(p), {
    blockHtml: (b) => (b.common.hidden ? renderBlock({ ...b, common: { ...b.common, hidden: false } } as Block).replace('class="blk ', 'class="cms-hidden-ph blk ') : renderBlock(b)),
  }), [p, s.uploads]);
  const paint = () => {
    if (!doc || editing.current || doc.body.classList.contains('cms-drag-on')) return;
    const root = doc.getElementById('root')!;
    if (root.dataset.html !== html) {
      root.innerHTML = `<article class="pp cms-editing">${html}</article>`;
      root.dataset.html = html;
      root.querySelector('.pp-hero')?.setAttribute('data-pseudo', 'hero');
      root.querySelector('.pp-overview')?.setAttribute('data-pseudo', 'overview');
      root.querySelector('.pp-next')?.setAttribute('data-pseudo', 'next');
      root.querySelectorAll('a').forEach((a) => a.addEventListener('click', (e) => e.preventDefault()));
    }
    decorate();
  };
  // repaint after every render (cheap when nothing changed; skipped while typing on the canvas)
  const paintRef = useRef(paint); paintRef.current = paint;
  useEffect(() => { paint(); });
  useEffect(() => {
    if (!doc) return;
    let t = 0;
    const imgs = () => { clearTimeout(t); t = window.setTimeout(() => paintRef.current(), 60); };
    doc.addEventListener('load', imgs, true);
    return () => doc.removeEventListener('load', imgs, true);
  }, [doc]);

  /** drag a block on the canvas: a ghost follows the pointer, a line shows where it will land,
      the canvas auto-scrolls near its edges, Escape cancels */
  const startDrag = (id: string, e: PointerEvent) => {
    if (!doc || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const root = doc.getElementById('root')!;
    const art = root.querySelector<HTMLElement>('.pp');
    const src = art?.querySelector<HTMLElement>(`:scope > [data-block="${id}"]`);
    if (!art || !src) return;
    const handle = e.currentTarget as HTMLElement;
    handle.setPointerCapture(e.pointerId);
    const rt = () => root.getBoundingClientRect();
    const sr = src.getBoundingClientRect();
    const offY = Math.min(e.clientY - sr.top, 110);
    src.classList.add('cms-dragging');
    doc.body.classList.add('cms-drag-on');
    const ghost = doc.createElement('div');
    ghost.className = 'ov ov-ghost';
    ghost.style.left = `${sr.left - rt().left}px`;
    ghost.style.width = `${sr.width}px`;
    ghost.style.height = `${Math.min(sr.height, 220)}px`;
    const blk = pRef.current.blocks.find((b) => b.id === id)!;
    ghost.innerHTML = `<span>${esc(blockLabel(blk))}</span>`;
    const line = doc.createElement('div');
    line.className = 'ov ov-drop';
    root.append(ghost, line);
    let target = idx(id), lastY = e.clientY, raf = 0;
    const place = (y: number) => {
      lastY = y;
      const r0 = rt();
      ghost.style.top = `${y - offY - r0.top}px`;
      const others = Array.from(art.querySelectorAll<HTMLElement>(':scope > [data-block]')).filter((el) => el !== src);
      let i = 0;
      for (const el of others) { const r = el.getBoundingClientRect(); if (y > r.top + r.height / 2) i++; }
      target = i;
      const prev = others[i - 1]?.getBoundingClientRect();
      const first = (others[0] ?? src).getBoundingClientRect();
      const ly = i === 0 ? first.top - 9 : prev!.bottom + 7;
      line.style.top = `${ly - r0.top}px`;
    };
    // keep scrolling while the pointer rests near the top / bottom edge of the canvas
    const tick = () => {
      const c = canvasRef.current, f = ref.current;
      if (c && f) {
        const fr = f.getBoundingClientRect(), cr = c.getBoundingClientRect();
        const py = fr.top + lastY * scaleRef.current;
        const edge = 70;
        const v = py < cr.top + edge ? -Math.ceil((cr.top + edge - py) / 4) : py > cr.bottom - edge ? Math.ceil((py - cr.bottom + edge) / 4) : 0;
        if (v) { const before = c.scrollTop; c.scrollTop += v; if (c.scrollTop !== before) place(lastY + (c.scrollTop - before) / scaleRef.current); }
      }
      raf = requestAnimationFrame(tick);
    };
    const finish = (commit: boolean) => {
      cancelAnimationFrame(raf);
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onCancel);
      doc.removeEventListener('keydown', onEsc, true);
      ghost.remove(); line.remove();
      src.classList.remove('cms-dragging');
      doc.body.classList.remove('cms-drag-on');
      const from = idx(id);
      setSel(id);
      if (commit && target !== from) {
        editBlocks((bs) => { const f = bs.findIndex((b) => b.id === id); const [m] = bs.splice(f, 1); bs.splice(target, 0, m); });
        toast(`Moved “${blockLabel(blk)}”.`, 'ok', { label: 'Undo', run: undo });
      } else paintRef.current();
    };
    const onMove = (ev: PointerEvent) => place(ev.clientY);
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    const onEsc = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.stopPropagation(); ev.preventDefault(); finish(false); } };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onCancel);
    doc.addEventListener('keydown', onEsc, true);
    place(e.clientY);
    raf = requestAnimationFrame(tick);
  };

  /** selection outline, toolbar, insert points and inline editing inside the frame */
  const decorate = () => {
    if (!doc) return;
    const root = doc.getElementById('root')!;
    root.querySelectorAll('.ov').forEach((e) => e.remove());
    root.querySelectorAll('.is-sel').forEach((e) => e.classList.remove('is-sel'));
    root.querySelectorAll('[contenteditable]').forEach((e) => e.removeAttribute('contenteditable'));
    const art = root.querySelector<HTMLElement>('.pp');
    if (!art) return;
    const rootTop = root.getBoundingClientRect().top;
    const els = Array.from(art.querySelectorAll<HTMLElement>(':scope > [data-block]'));
    const sid = selRef.current;
    const target = sid ? (sid === 'hero' || sid === 'overview' || sid === 'next' ? art.querySelector<HTMLElement>(`[data-pseudo="${sid}"]`) : art.querySelector<HTMLElement>(`:scope > [data-block="${sid}"]`)) : null;
    // insert points between blocks (and after the overview / before next)
    const anchor = art.querySelector<HTMLElement>('.pp-overview') ?? art.querySelector<HTMLElement>('.pp-hero');
    const points: { y: number; index: number }[] = [];
    if (anchor) points.push({ y: anchor.getBoundingClientRect().bottom - rootTop + 8, index: 0 });
    els.forEach((el, i) => points.push({ y: el.getBoundingClientRect().bottom - rootTop + 8, index: i + 1 }));
    for (const pt of points) {
      const ins = doc.createElement('div');
      ins.className = 'ov ov-ins';
      ins.style.top = `${pt.y}px`;
      ins.innerHTML = `<i></i><button type="button" title="Add a block here">${SVG(OV_ICONS.plus)}</button><i></i>`;
      ins.querySelector('button')!.addEventListener('click', (e) => {
        e.stopPropagation();
        const fr = ref.current!.getBoundingClientRect();
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        openMenuAt(pt.index, fr.left + (r.left + r.width / 2) * scaleRef.current - 243, fr.top + r.bottom * scaleRef.current + 8);
      });
      root.append(ins);
    }
    // drag handle on every block (visible on hover / when selected): drag to reorder on the canvas
    const rootLeft = root.getBoundingClientRect().left;
    els.forEach((el) => {
      const er = el.getBoundingClientRect();
      const g = doc.createElement('button');
      g.type = 'button';
      g.className = 'ov ov-grip' + (el.dataset.block === sid ? ' is-hot' : '');
      g.dataset.grip = el.dataset.block!;
      g.title = 'Drag to move this block';
      g.setAttribute('aria-label', 'Drag to move this block');
      g.style.top = `${er.top - rootTop + Math.max(4, Math.min(er.height / 2 - 15, 40))}px`;
      g.style.left = `${Math.max(0, er.left - rootLeft - 34)}px`;
      g.innerHTML = SVG(OV_ICONS.grip);
      g.addEventListener('pointerdown', (e) => startDrag(el.dataset.block!, e));
      g.addEventListener('click', (e) => e.stopPropagation());
      root.append(g);
    });
    if (!target) return;
    target.classList.add('is-sel');
    const r = target.getBoundingClientRect();
    if (target.dataset.block) {
      const b = pRef.current.blocks.find((x) => x.id === sid)!;
      if (!b) return;
      const bar = doc.createElement('div');
      bar.className = 'ov ov-bar';
      bar.style.top = `${Math.max(0, r.top - rootTop - 34)}px`;
      bar.style.left = `${r.left - root.getBoundingClientRect().left + 12}px`;
      const i = idx(b.id);
      bar.innerHTML = `<button type="button" data-act="drag" class="drag" title="Drag to move">${SVG(OV_ICONS.grip)}</button><b>${esc(META[b.type].label)}</b>` + [['up', 'Move up (⌘↑)', i === 0], ['down', 'Move down (⌘↓)', i === pRef.current.blocks.length - 1], ['copy', 'Duplicate (⌘D)'], [b.common.hidden ? 'show' : 'hide', b.common.hidden ? 'Show on the site' : 'Hide from the site'], ['del', 'Delete (⌫)']]
        .map(([k, t, dis]) => `<button type="button" data-act="${k}" title="${t}"${dis ? ' disabled style="opacity:.35"' : ''}${k === 'del' ? ' class="danger"' : ''}>${SVG(OV_ICONS[k as string])}</button>`).join('');
      bar.querySelector<HTMLElement>('[data-act="drag"]')!.addEventListener('pointerdown', (e) => startDrag(b.id, e));
      bar.addEventListener('click', (e) => {
        e.stopPropagation();
        const act = (e.target as Element).closest<HTMLElement>('button')?.dataset.act;
        if (act === 'up') move(b.id, -1); else if (act === 'down') move(b.id, 1); else if (act === 'copy') dup(b.id); else if (act === 'hide' || act === 'show') toggleHide(b.id); else if (act === 'del') remove(b.id);
      });
      root.append(bar);
      if (b.common.hidden) { const t = doc.createElement('div'); t.className = 'ov ov-tag'; t.style.top = `${r.top - rootTop + 10}px`; t.style.right = '24px'; t.textContent = 'HIDDEN ON THE SITE'; root.append(t); }
      // inline editing
      for (const [selector, path, isRich] of INLINE[b.type] ?? []) {
        target.querySelectorAll<HTMLElement>(selector).forEach((el, n) => {
          const real = path.replace('#', String(n));
          if (getPath(b, real) === undefined) return;
          el.contentEditable = 'true';
          el.spellcheck = true;
          el.addEventListener('focus', () => { editing.current = true; });
          el.addEventListener('blur', () => { editing.current = false; requestAnimationFrame(() => { doc.getElementById('root')!.dataset.html = ''; setRerender((x) => x + 1); }); });
          el.addEventListener('input', () => {
            const v = isRich ? sanitizeRich(el.innerHTML) : el.innerText.replace(/\n+$/, '');
            updateProject(pRef.current.slug, (x) => { const bb = x.blocks.find((q) => q.id === b.id); if (bb) setPath(bb as unknown as Record<string, unknown>, real, v); }, `${b.id}.${real}`);
          });
          el.addEventListener('keydown', (e) => { if (!isRich && e.key === 'Enter') { e.preventDefault(); el.blur(); } if (e.key === 'Escape') el.blur(); e.stopPropagation(); });
          el.addEventListener('paste', (e) => { e.preventDefault(); doc.execCommand('insertText', false, e.clipboardData?.getData('text/plain') ?? ''); });
          if (isRich) el.addEventListener('mouseup', () => richBar(el));
        });
      }
    } else if (target.dataset.pseudo === 'hero' || target.dataset.pseudo === 'overview') {
      const t = doc.createElement('div'); t.className = 'ov ov-tag'; t.style.top = `${r.top - rootTop + 14}px`; t.style.left = `${r.left - root.getBoundingClientRect().left + 14}px`;
      t.textContent = target.dataset.pseudo === 'hero' ? 'HERO · ALWAYS FIRST · EDIT IN BASICS & DISPLAY' : 'OVERVIEW · EDIT IN BASICS'; root.append(t);
    }
  };
  const [, setRerender] = useState(0);
  const scaleRef = useRef(scale); scaleRef.current = scale;

  /** formatting toolbar over a text selection inside a rich block */
  const richBar = (el: HTMLElement) => {
    if (!doc) return;
    doc.querySelectorAll('.ov-rich').forEach((e) => e.remove());
    const selc = doc.getSelection();
    if (!selc || selc.isCollapsed) return;
    const rr = selc.getRangeAt(0).getBoundingClientRect();
    const root = doc.getElementById('root')!;
    const rt = root.getBoundingClientRect();
    const bar = doc.createElement('div');
    bar.className = 'ov ov-rich';
    bar.style.top = `${rr.top - rt.top - 42}px`;
    bar.style.left = `${Math.max(0, rr.left - rt.left)}px`;
    bar.innerHTML = ['bold', 'italic', 'link', 'mark'].map((k) => `<button type="button" data-c="${k}" title="${k}">${SVG(OV_ICONS[k])}</button>`).join('');
    bar.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const c = (e.target as Element).closest<HTMLElement>('button')?.dataset.c;
      if (c === 'bold' || c === 'italic') doc.execCommand(c);
      if (c === 'link') { const u = prompt('Link URL', 'https://'); if (u) doc.execCommand('createLink', false, u); }
      if (c === 'mark') { const s2 = doc.getSelection(); if (s2 && !s2.isCollapsed) { const m = doc.createElement('mark'); try { s2.getRangeAt(0).surroundContents(m); } catch { /* spans nodes */ } } }
      el.dispatchEvent(new Event('input'));
      bar.remove();
    });
    root.append(bar);
  };
  const sanitizeRich = (h: string) => h.replace(/<(?!\/?(b|strong|i|em|a|br|p|ul|ol|li|mark)\b)[^>]*>/gi, '').replace(/\s(style|class)="[^"]*"/gi, '');

  /* ---- frame events: select by click ---- */
  useEffect(() => {
    if (!doc) return;
    const click = (e: MouseEvent) => {
      const t = e.target as Element;
      if (t.closest('.ov')) return;
      const blk = t.closest<HTMLElement>('[data-block]');
      const ps = t.closest<HTMLElement>('[data-pseudo]');
      if (blk) { if (selRef.current !== blk.dataset.block) setSel(blk.dataset.block!); }
      else if (ps) setSel(ps.dataset.pseudo!);
      else setSel(null);
      setMenu(null);
    };
    doc.addEventListener('click', click);
    doc.addEventListener('keydown', onKey as never);
    // the canvas iframe is as tall as the page, so it never scrolls itself: send wheel input to the
    // canvas scroller (zoom gestures and horizontally scrollable blocks keep their own behaviour)
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      const t = e.target as Element;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && t.closest?.('.blk-car__track')) return;
      const el = canvasRef.current;
      if (!el) return;
      const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1;
      e.preventDefault();
      el.scrollBy({ top: e.deltaY * k, left: e.deltaX * k });
    };
    doc.addEventListener('wheel', wheel, { passive: false });
    // show the drag handle of the block under the pointer
    const hover = (ev: MouseEvent) => {
      if (doc.body.classList.contains('cms-drag-on')) return;
      const t = ev.target as Element;
      const id = t.closest?.<HTMLElement>('[data-block]')?.dataset.block ?? t.closest?.<HTMLElement>('[data-grip]')?.dataset.grip;
      doc.querySelectorAll<HTMLElement>('.ov-grip').forEach((g) => g.classList.toggle('is-hover', g.dataset.grip === id));
    };
    doc.addEventListener('mouseover', hover);
    const sc = () => doc.querySelectorAll('.ov-rich').forEach((x) => x.remove());
    doc.addEventListener('selectionchange', () => { const s2 = doc.getSelection(); if (!s2 || s2.isCollapsed) sc(); });
    return () => { doc.removeEventListener('click', click); doc.removeEventListener('keydown', onKey as never); doc.removeEventListener('wheel', wheel); };
  }, [doc]);

  /* ---- keyboard ---- */
  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    const mod = e.metaKey || e.ctrlKey;
    const id = selRef.current;
    const isBlock = !!id && pRef.current.blocks.some((b) => b.id === id);
    if (e.key === '/' && !mod) { e.preventDefault(); const i = isBlock ? idx(id!) + 1 : pRef.current.blocks.length; openMenuAt(i, innerWidth / 2 - 243, 140); return; }
    if (e.key === 'Escape') { setSel(null); setMenu(null); return; }
    if (mod && e.key.toLowerCase() === 'v') { try { const b = JSON.parse(localStorage.getItem(CLIP_KEY) || 'null'); if (b?.type) { b.id = newId(); const at = isBlock ? idx(id!) + 1 : pRef.current.blocks.length; editBlocks((bs) => { bs.splice(at, 0, b); }); setSel(b.id); toast('Block pasted.'); e.preventDefault(); } } catch { /* empty */ } return; }
    if (mod && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (!isBlock) return;
    if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); dup(id!); }
    else if (mod && e.key === 'ArrowUp') { e.preventDefault(); move(id!, -1); }
    else if (mod && e.key === 'ArrowDown') { e.preventDefault(); move(id!, 1); }
    else if (mod && e.key.toLowerCase() === 'c') { const b = pRef.current.blocks.find((x) => x.id === id); localStorage.setItem(CLIP_KEY, JSON.stringify(b)); toast('Block copied — paste it with ⌘V, also in another project.', 'info'); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(id!); }
  };
  useEffect(() => { window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); });

  /* ---- outline drag & drop ---- */
  const dropOutline = () => {
    if (!drag || !over || drag === over.id) return;
    editBlocks((bs) => { const from = bs.findIndex((b) => b.id === drag); const [m] = bs.splice(from, 1); let to = bs.findIndex((b) => b.id === over.id); if (over.pos === 'bottom') to++; bs.splice(to, 0, m); });
  };

  return (
    <div class="bbody">
      <aside class="boutline">
        <div class="boutline__head"><span>PAGE BLOCKS</span><span>{blocks.length + 2}</span></div>
        <div class="col" style={{ gap: '2px' }}>
          <OutlineItem icon="image" title="Hero" kind="Cover + title" locked sel={sel === 'hero'} onClick={() => setSel('hero')} />
          {p.display.sections.overview && <OutlineItem icon="file-text" title="Overview" kind="Statement + facts" locked sel={sel === 'overview'} onClick={() => setSel('overview')} />}
          {blocks.map((b) => (
            <div key={b.id} draggable
              onDragStart={(e) => { setDrag(b.id); e.dataTransfer!.setData('text/plain', b.id); }}
              onDragOver={(e) => { if (!drag) return; e.preventDefault(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setOver({ id: b.id, pos: e.clientY < r.top + r.height / 2 ? 'top' : 'bottom' }); }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => { e.preventDefault(); dropOutline(); setDrag(null); setOver(null); }}
              onDragEnd={() => { setDrag(null); setOver(null); }}>
              <OutlineItem icon={META[b.type].icon} title={blockLabel(b)} kind={blockKind(b)} sel={sel === b.id} hidden={b.common.hidden} phoneOnly={b.common.show} dragging={drag === b.id} over={over?.id === b.id ? over.pos : undefined} onClick={() => setSel(b.id)} />
            </div>
          ))}
          {p.display.sections.next && <OutlineItem icon="arrow-right" title="Next project" kind={p.display.next === 'auto' ? 'Automatic' : 'Chosen'} locked sel={sel === 'next'} onClick={() => setSel('next')} />}
        </div>
        <button type="button" class="add-block" onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); openMenuAt(selBlock ? idx(selBlock.id) + 1 : blocks.length, r.right + 12, r.top - 100); }}><I n="plus" s={14} />Add block</button>
        <div class="grow" />
        <div class="card" style={{ padding: '12px', gap: '6px', background: '#ffffff06' }}>
          <b style={{ fontSize: '12px' }}>Shortcuts</b>
          <span class="small faint" style={{ lineHeight: 1.7 }}><span class="kbd">/</span> add block · <span class="kbd">⌘D</span> duplicate<br /><span class="kbd">⌘↑↓</span> move · <span class="kbd">⌫</span> delete<br /><span class="kbd">⌘C</span>/<span class="kbd">⌘V</span> copy & paste blocks</span>
        </div>
      </aside>
      <div class="bcanvas" ref={canvasRef}>
        <div class="bcanvas__stage">
          <div class="bframe-wrap" style={{ width: `${width * scale}px`, height: `${h * scale}px` }}>
            <iframe ref={ref} class="bframe" title="Page canvas" style={{ width: `${width}px`, height: `${h}px`, transform: `scale(${scale})`, transformOrigin: 'top left' }} />
          </div>
        </div>
      </div>
      <aside class="binspector">
        <Inspector p={p} sel={sel} block={selBlock} onDup={dup} onRemove={remove} />
      </aside>
      {menu && <AddMenu x={menu.x} y={menu.y} onPick={(t) => insert(t, menu.index)} onClose={() => setMenu(null)} />}
    </div>
  );
}

function OutlineItem({ icon, title, kind, sel, locked, hidden, phoneOnly, dragging, over, onClick }: { icon: string; title: string; kind: string; sel: boolean; locked?: boolean; hidden?: boolean; phoneOnly?: string; dragging?: boolean; over?: 'top' | 'bottom'; onClick: () => void }) {
  return (
    <div class={`oitem ${sel ? 'is-sel' : ''} ${hidden ? 'is-hidden' : ''} ${dragging ? 'is-dragging' : ''} ${over ? `is-over-${over}` : ''}`} onClick={onClick} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') onClick(); }}>
      <span class="oitem__grip" title={locked ? 'Fixed position' : 'Drag to reorder'}><I n={locked ? 'lock' : 'grip-vertical'} s={12} /></span>
      <span class="oitem__icon"><I n={icon} s={13} /></span>
      <span class="oitem__text"><b>{title}</b><span>{kind}</span></span>
      {hidden && <span class="oitem__flag" title="Hidden on the site"><I n="eye-off" s={12} /></span>}
      {!hidden && phoneOnly && phoneOnly !== 'all' && <span class="oitem__flag" title={phoneOnly === 'desktop' ? 'Desktop only' : 'Phone only'}><I n={phoneOnly === 'desktop' ? 'monitor' : 'smartphone'} s={12} /></span>}
    </div>
  );
}

function AddMenu({ x, y, onPick, onClose }: { x: number; y: number; onPick: (t: BlockType) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { requestAnimationFrame(() => ref.current?.querySelector<HTMLInputElement>('input')?.focus()); }, []);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    setTimeout(() => document.addEventListener('mousedown', h));
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const groups = CATALOG.map((g) => ({ ...g, items: g.items.filter((i) => `${i.label} ${i.desc} ${i.type}`.toLowerCase().includes(q.toLowerCase())) })).filter((g) => g.items.length);
  const flat = groups.flatMap((g) => g.items);
  return (
    <div class="amenu" ref={ref} style={{ left: `${Math.max(12, x)}px`, top: `${Math.max(12, y)}px` }} role="dialog" aria-label="Add a block">
      <div class="input" style={{ borderColor: '#50ECFF' }}><I n="search" s={14} /><input autoFocus placeholder="Search blocks…" value={q} onInput={(e) => { setQ((e.target as HTMLInputElement).value); setHi(0); }}
        onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(flat.length - 1, h + 1)); } if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); } if (e.key === 'Enter' && flat[hi]) onPick(flat[hi].type); if (e.key === 'Escape') onClose(); e.stopPropagation(); }} /></div>
      {groups.map((g) => (
        <>
          <span class="amenu__group">{g.group}</span>
          <div class="amenu__grid">
            {g.items.map((it) => (
              <button type="button" class={`amenu__item ${flat[hi]?.type === it.type ? 'is-on' : ''}`} onClick={() => onPick(it.type)} onMouseEnter={() => setHi(flat.indexOf(it))}>
                <i><I n={it.icon} s={14} /></i><span><b>{it.label}</b><span>{it.desc}</span></span>
              </button>
            ))}
          </div>
        </>
      ))}
      {!flat.length && <div class="empty">No block matches “{q}”.</div>}
    </div>
  );
}

function Inspector({ p, sel, block, onDup, onRemove }: { p: Project; sel: string | null; block: Block | null; onDup: (id: string) => void; onRemove: (id: string) => void }) {
  const upd = (fn: (x: Project) => void, key = '') => updateProject(p.slug, fn, key);
  if (block) {
    const set = makeSetter(p.slug, block.id);
    const taken = p.blocks.filter((b) => b.id !== block.id).map((b) => b.common.anchor);
    return <>
      <div class="binspector__scroll">
        <div class="ihead"><span class="ihead__icon"><I n={META[block.type].icon} s={15} /></span><div><b>{META[block.type].label}</b><span>Block {p.blocks.indexOf(block) + 1} of {p.blocks.length}{block.common.name ? ` · “${block.common.name}”` : ''}</span></div></div>
        <BlockSettings b={block} set={set} />
        <SharedSettings b={block} set={set} taken={taken} />
      </div>
      <div class="binspector__foot">
        <Btn block icon="copy" onClick={() => onDup(block.id)}>Duplicate</Btn>
        <Btn block kind="danger" icon="trash-2" onClick={() => onRemove(block.id)}>Delete</Btn>
      </div>
    </>;
  }
  if (sel === 'hero') return (
    <div class="binspector__scroll">
      <div class="ihead"><span class="ihead__icon"><I n="image" s={15} /></span><div><b>Hero</b><span>Always first · can't be removed</span></div></div>
      <Note>Title, year, tags and cover come from <a class="link-btn" href={`#/projects/${p.slug}/basics`}>Basics</a>.</Note>
      <HeroOptions p={p} upd={upd} />
    </div>
  );
  if (sel === 'overview') return (
    <div class="binspector__scroll">
      <div class="ihead"><span class="ihead__icon"><I n="file-text" s={15} /></span><div><b>Overview</b><span>Statement, text and project facts</span></div></div>
      <Field label="Statement"><Area value={p.statement} onInput={(v) => upd((x) => { x.statement = v; }, 'statement')} rows={3} /></Field>
      <Field label="Text"><Area value={p.body} onInput={(v) => upd((x) => { x.body = v; }, 'body')} rows={5} /></Field>
      <Toggle on={p.display.sections.facts} onChange={(v) => upd((x) => { x.display.sections.facts = v; })} label="Project facts" desc="Role, services, year and live link" />
      <Toggle on={p.display.sections.live} onChange={(v) => upd((x) => { x.display.sections.live = v; })} label="Live link" />
      <Toggle on={p.display.sections.overview} onChange={(v) => upd((x) => { x.display.sections.overview = v; })} label="Show overview card" />
      <a class="btn" href={`#/projects/${p.slug}/basics`}><I n="pencil" s={14} />Edit role, services & link</a>
    </div>
  );
  if (sel === 'next') return (
    <div class="binspector__scroll">
      <div class="ihead"><span class="ihead__icon"><I n="arrow-right" s={15} /></span><div><b>Next project</b><span>Always last</span></div></div>
      <NextOptions p={p} upd={upd} />
    </div>
  );
  return (
    <div class="binspector__scroll">
      <div class="empty" style={{ padding: '40px 10px' }}><I n="mouse-pointer-click" s={22} /><b style={{ color: '#fff' }}>Select a block</b><span>Click a block on the canvas or in the outline to edit it. Press <span class="kbd">/</span> to add one.</span></div>
    </div>
  );
}

function HeroOptions({ p, upd }: { p: Project; upd: (fn: (x: Project) => void, key?: string) => void }) {
  const d = p.display;
  return <>
    <SegField label="Style" value={d.hero} onChange={(v) => upd((x) => { x.display.hero = v; })} options={[{ value: 'full', label: 'Full image' }, { value: 'split', label: 'Split' }, { value: 'text', label: 'Text only' }]} />
    <SegField label="Height" value={d.heroHeight} onChange={(v) => upd((x) => { x.display.heroHeight = v; })} options={[{ value: 'short', label: 'Short' }, { value: 'tall', label: 'Tall' }, { value: 'full', label: 'Full screen' }]} />
    {d.hero === 'full' && <Slider label="Shade over image" value={d.shade} min={0} max={51} step={1} onInput={(v) => upd((x) => { x.display.shade = v; }, 'shade')} fmt={(v) => `${Math.round(v / 0.51)}%`} />}
    <Toggle on={d.showYear} onChange={(v) => upd((x) => { x.display.showYear = v; })} label="Show year pill" />
    <Toggle on={d.showTags} onChange={(v) => upd((x) => { x.display.showTags = v; })} label="Show tags" />
    <Toggle on={d.showStatement} onChange={(v) => upd((x) => { x.display.showStatement = v; })} label="Show statement" desc="The large intro line under the title" />
  </>;
}
function NextOptions({ p, upd }: { p: Project; upd: (fn: (x: Project) => void, key?: string) => void }) {
  const d = p.display;
  const others = state.draft!.projects.filter((x) => x.slug !== p.slug && x.status === 'published');
  return <>
    <Toggle on={d.sections.next} onChange={(v) => upd((x) => { x.display.sections.next = v; })} label="Show next project" />
    <SegField label="Mode" value={d.next === 'auto' ? 'auto' : 'choose'} onChange={(v) => upd((x) => { x.display.next = v === 'auto' ? 'auto' : others[0]?.slug ?? 'auto'; })} options={[{ value: 'auto', label: 'Automatic' }, { value: 'choose', label: 'Choose' }]} />
    {d.next !== 'auto' && <Field label="Project"><Select value={d.next} onChange={(v) => upd((x) => { x.display.next = v; })} options={others.map((o) => ({ value: o.slug, label: o.title }))} icon="arrow-right" /></Field>}
    {d.next === 'auto' && <span class="small faint">Follows your project order (next published project).</span>}
    <SegField label="Style" value={d.nextStyle} onChange={(v) => upd((x) => { x.display.nextStyle = v; })} options={[{ value: 'image', label: 'Image card' }, { value: 'text', label: 'Text link' }]} />
  </>;
}

/* ======================================================================== basics / display / seo */
function FormLayout({ children, side }: { children: ComponentChildren; side: ComponentChildren }) {
  return <div class="eform"><div class="eform__inner"><div class="eform__main">{children}</div><div class="eform__side">{side}</div></div></div>;
}
const heroHtml = (p: Project) => `<article class="pp">${renderArticle({ ...p, blocks: [], display: { ...p.display, sections: { ...p.display.sections, next: false } } }, publishedList(p))}</article>`;
const cardHtml = (p: Project) => {
  const s = state.draft!.site.projectsPage;
  return `<div class="projects is-open hover-${s.hover}" style="position:relative;visibility:visible;opacity:1;inset:auto"><div style="display:grid;grid-template-columns:1fr;height:320px"><a class="pcard" style="opacity:1;transform:none;height:320px"><img class="pcard__img" src="${esc(thumb(p.cover, 900))}" style="object-position:${esc(p.coverFocus)}">${s.fields.year && p.display.cardYear ? `<span class="pcard__year">${esc(p.year)}</span>` : ''}<span class="pcard__foot"><span class="pcard__text">${s.fields.title ? `<span class="pcard__title">${esc(p.title)}</span>` : ''}${s.fields.tags ? `<span class="pcard__tags">${esc(p.tags.join(' · '))}</span>` : ''}${s.fields.statement ? `<span class="pcard__statement">${esc(p.statement)}</span>` : ''}</span></span></a></div></div>`;
};

function BasicsTab({ p }: { p: Project }) {
  const s = useStore();
  const upd = (fn: (x: Project) => void, key = '') => updateProject(p.slug, fn, key);
  const [slugDraft, setSlugDraft] = useState(p.slug);
  useEffect(() => setSlugDraft(p.slug), [p.slug]);
  const slugTaken = s.draft!.projects.some((x) => x.slug === slugDraft && x !== p);
  const slugErr = !SLUG_RE.test(slugDraft) ? 'Use lowercase letters, numbers and dashes.' : slugTaken ? 'Another project already uses this URL.' : '';
  const live = isLive(p.slug);
  const commitSlug = () => {
    if (slugDraft === p.slug || slugErr) return;
    if (live && !confirm(`Change the URL from /projects/${p.slug}/ to /projects/${slugDraft}/? Links to the old address will stop working after you publish.`)) { setSlugDraft(p.slug); return; }
    const old = p.slug;
    edit((d) => { const x = d.projects.find((q) => q.slug === old)!; x.slug = slugDraft; d.projects.forEach((q) => { if (q.display.next === old) q.display.next = slugDraft; }); });
    nav(`/projects/${slugDraft}/basics`);
  };
  return (
    <FormLayout side={<>
      <Card title="Hero preview"><MiniFrame html={heroHtml(p)} site={s.draft!.site} width={1440} avail={360} maxH={900} /></Card>
      <Card title="Project card"><MiniFrame html={cardHtml(p)} site={s.draft!.site} width={520} avail={360} /></Card>
    </>}>
      <Card title="Basics" sub="Shown on the project card and at the top of the project page">
        <div class="row">
          <Field label="Title" error={!p.title.trim() ? 'A title is required.' : ''}><Text value={p.title} onInput={(v) => upd((x) => { x.title = v; }, 'title')} bad={!p.title.trim()} /></Field>
          <Field label="URL slug" error={slugErr}><Text value={slugDraft} onInput={(v) => setSlugDraft(v.toLowerCase().replace(/[^a-z0-9-]/g, '-'))} onBlur={commitSlug} prefix="/projects/" mono bad={!!slugErr} /></Field>
        </div>
        <div class="row">
          <Field label="Year" error={!/^\d{4}$/.test(p.year) ? 'Use a 4-digit year.' : ''}><Text value={p.year} onInput={(v) => upd((x) => { x.year = v.replace(/\D/g, '').slice(0, 4); }, 'year')} icon="calendar" /></Field>
          <Field label="Role"><Text value={p.role} onInput={(v) => upd((x) => { x.role = v; }, 'role')} /></Field>
          <Field label="Services"><Text value={p.services} onInput={(v) => upd((x) => { x.services = v; }, 'services')} /></Field>
        </div>
        <div class="row">
          <Field label="Live link label"><Text value={p.live?.label ?? ''} icon="link" placeholder="e.g. northwind.design" onInput={(v) => upd((x) => { x.live = v || x.live?.href ? { label: v, href: x.live?.href ?? '' } : null; }, 'livel')} /></Field>
          <Field label="Live link URL" error={p.live?.href && p.live.href !== '#' && !isUrl(p.live.href) ? 'Use a full URL starting with https://' : ''}><Text value={p.live?.href ?? ''} mono placeholder="https://" bad={!!p.live?.href && p.live.href !== '#' && !isUrl(p.live.href)} onInput={(v) => upd((x) => { x.live = v || x.live?.label ? { label: x.live?.label ?? '', href: v } : null; }, 'liveh')} /></Field>
        </div>
        <Field label="Tags"><TagInput value={p.tags} onChange={(v) => upd((x) => { x.tags = v; })} /></Field>
      </Card>
      <Card title="Story" sub="The statement is the large intro line; the text sits in the Overview card">
        <Field label="Statement" hint={`${p.statement.length} / 160`} hintKind={p.statement.length > 160 ? 'warn' : undefined}><Area value={p.statement} onInput={(v) => upd((x) => { x.statement = v; }, 'statement')} rows={3} /></Field>
        <Field label="Overview text"><Area value={p.body} onInput={(v) => upd((x) => { x.body = v; }, 'body')} rows={5} /></Field>
      </Card>
      <Card title="Cover" sub="Used on the Projects grid, the hero and the next-project card" right={<a class="link-btn" href="#/media"><I n="images" s={14} />Media library</a>}>
        <div class="row" style={{ alignItems: 'center' }}>
          <MediaField value={p.cover} onChange={(v) => upd((x) => { x.cover = v; })} allowClear={false} />
          <div class="toggle-row" style={{ flex: 'none' }}><div><b>Crop focus</b><span>Which part stays in view</span></div><FocusGrid value={p.coverFocus} onChange={(v) => upd((x) => { x.coverFocus = v; })} /></div>
        </div>
        {!p.cover && <Note kind="warn">Add a cover image — a project can't be published without one.</Note>}
      </Card>
      <Card title="Visibility">
        <Toggle on={p.status === 'published'} onChange={(v) => upd((x) => { x.status = v ? 'published' : 'draft'; })} label="Published" desc={p.status === 'published' ? 'Visible on the site after you publish' : 'Draft — hidden from the site'} />
      </Card>
    </FormLayout>
  );
}

function DisplayTab({ p }: { p: Project }) {
  const s = useStore();
  const upd = (fn: (x: Project) => void, key = '') => updateProject(p.slug, fn, key);
  const gal = p.blocks.find((b) => b.type === 'gallery') as Extract<Block, { type: 'gallery' }> | undefined;
  return (
    <FormLayout side={<>
      <Card title="Live preview"><MiniFrame html={heroHtml(p)} site={s.draft!.site} width={1440} avail={360} maxH={1400} /></Card>
    </>}>
      <Card title="Project card" sub="How this project appears in the Projects grid and on the home Projects card">
        <div class="row" style={{ alignItems: 'flex-start' }}>
          <div style={{ width: '300px', flex: 'none' }}><MiniFrame html={cardHtml(p)} site={s.draft!.site} width={520} avail={300} /></div>
          <div class="col">
            <Toggle on={p.homeCover} onChange={(v) => edit((d) => { d.projects.forEach((q) => { q.homeCover = q.slug === p.slug ? v : false; }); })} label="Use as home Projects card" desc="Its cover replaces the home Projects card photo" />
            <Toggle on={p.display.cardYear} onChange={(v) => upd((x) => { x.display.cardYear = v; })} label="Year pill" desc="Top-left badge" />
            <div class="toggle-row"><div><b>Cover crop focus</b><span>Applies to the card, hero and next card</span></div><FocusGrid value={p.coverFocus} onChange={(v) => upd((x) => { x.coverFocus = v; })} /></div>
          </div>
        </div>
      </Card>
      <Card title="Hero" sub="Top of the project page"><HeroOptions p={p} upd={upd} /></Card>
      <Card title="Sections">
        <Toggle on={p.display.sections.overview} onChange={(v) => upd((x) => { x.display.sections.overview = v; })} label="Overview card" desc="Statement and overview text" />
        <Toggle on={p.display.sections.facts} onChange={(v) => upd((x) => { x.display.sections.facts = v; })} label="Role & services" desc="Facts list in the overview card" />
        <Toggle on={p.display.sections.live} onChange={(v) => upd((x) => { x.display.sections.live = v; })} label="Live link" />
      </Card>
      <Card title="Gallery arrangement" sub={gal ? 'For the first gallery block on this page' : 'This page has no gallery block'}>
        {gal ? <>
          <SegField label="Layout" value={gal.layout} onChange={(v) => upd((x) => { const g = x.blocks.find((b) => b.id === gal.id) as typeof gal; g.layout = v; })} options={[{ value: 'mosaic', label: 'Mosaic' }, { value: 'grid', label: 'Grid' }, { value: 'masonry', label: 'Masonry' }]} />
          <Toggle on={gal.lightbox} onChange={(v) => upd((x) => { const g = x.blocks.find((b) => b.id === gal.id) as typeof gal; g.lightbox = v; })} label="Open images full screen" desc="Click an image to view it large" />
          <a class="link-btn" href={`#/projects/${p.slug}/content`}><I n="layout-grid" s={13} />Edit images in the page builder</a>
        </> : <Btn icon="plus" onClick={() => { upd((x) => { x.blocks.push(newBlock('gallery')); }); nav(`/projects/${p.slug}/content`); }}>Add a gallery block</Btn>}
      </Card>
      <Card title="Next project" sub="The card at the bottom of the page"><NextOptions p={p} upd={upd} /></Card>
    </FormLayout>
  );
}

function SeoTab({ p }: { p: Project }) {
  const s = useStore();
  const upd = (fn: (x: Project) => void, key = '') => updateProject(p.slug, fn, key);
  const seo = p.seo;
  const title = seo.title || `${p.title} — Gordan Golubović`;
  const desc = seo.description || p.statement || s.draft!.site.meta.description;
  const share = seo.shareImage || p.cover;
  const host = s.draft!.site.meta.url.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const cnt = (n: number, max: number) => ({ hint: `${n} / ${max}`, hintKind: (n > max ? 'warn' : n ? 'ok' : undefined) as 'warn' | 'ok' | undefined });
  return (
    <FormLayout side={<>
      <Card title="Search result">
        <div style={{ padding: '16px', borderRadius: '10px', background: '#F2F2F0', display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}><span style={{ width: '20px', height: '20px', borderRadius: '50%', background: '#08080A', color: '#fff', display: 'grid', placeItems: 'center', fontSize: '10px', fontWeight: 700 }}>G</span><span style={{ display: 'flex', flexDirection: 'column' }}><span style={{ fontSize: '12px', color: '#202124' }}>Gordan Golubović</span><span style={{ fontSize: '11px', color: '#4D5156' }}>{host} › projects › {p.slug}</span></span></div>
          <span style={{ fontFamily: 'Arial, sans-serif', fontSize: '18px', color: '#1A0DAB', lineHeight: 1.3 }}>{title.length > 60 ? title.slice(0, 58) + '…' : title}</span>
          <span style={{ fontFamily: 'Arial, sans-serif', fontSize: '13px', color: '#4D5156', lineHeight: 1.45 }}>{desc.length > 160 ? desc.slice(0, 157) + '…' : desc}</span>
        </div>
        {seo.noindex && <Note kind="warn">Hidden from search engines.</Note>}
      </Card>
      <Card title="Shared link">
        <div style={{ borderRadius: '10px', overflow: 'hidden', background: '#1B1B20', border: '1px solid #ffffff1a' }}>
          <div style={{ height: '190px', background: `#ffffff0f url("${thumb(share, 800)}") center / cover` }} />
          <div style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '4px' }}><span class="mono small faint">{host.toUpperCase()}</span><b style={{ fontSize: '13px' }}>{seo.shareTitle || title}</b><span class="small muted">{seo.shareText || desc}</span></div>
        </div>
      </Card>
    </>}>
      <Card title="Search" sub="What Google shows for this project">
        <Field label="Page title" {...cnt(seo.title.length, 60)}><Text value={seo.title} placeholder={`${p.title} — Gordan Golubović`} onInput={(v) => upd((x) => { x.seo.title = v; }, 'seot')} /></Field>
        <Field label="Meta description" {...cnt(seo.description.length, 160)}><Area value={seo.description} placeholder={p.statement || 'Describe the project in one or two sentences.'} onInput={(v) => upd((x) => { x.seo.description = v; }, 'seod')} rows={3} /></Field>
        <Field label="URL"><Text value={p.slug} onInput={() => {}} prefix={`${host}/projects/`} mono trail={<a class="link-btn" href={`#/projects/${p.slug}/basics`}>Change</a>} /></Field>
        <Toggle on={seo.noindex} onChange={(v) => upd((x) => { x.seo.noindex = v; })} label="Hide from search engines" desc="Adds noindex — the page still works with a direct link" />
      </Card>
      <Card title="Link preview" sub="The image and text shown when the link is shared on LinkedIn, Slack or iMessage">
        <div class="row" style={{ alignItems: 'flex-start' }}>
          <div style={{ width: '240px', flex: 'none' }}><MediaField label="Share image" value={seo.shareImage} onChange={(v) => upd((x) => { x.seo.shareImage = v; })} meta={seo.shareImage ? undefined : 'Using the cover'} /></div>
          <div class="col">
            <Field label="Share title"><Text value={seo.shareTitle} placeholder={title} onInput={(v) => upd((x) => { x.seo.shareTitle = v; }, 'seost')} /></Field>
            <Field label="Share text"><Area value={seo.shareText} placeholder={desc} onInput={(v) => upd((x) => { x.seo.shareText = v; }, 'seosx')} rows={2} /></Field>
          </div>
        </div>
      </Card>
    </FormLayout>
  );
}
export { sized };
