import { Still } from '../stills';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { hasPhone, onPhone, phoneLabel, phoneView, setDisplayPhone, type PhoneLook } from '../../lib/phone';
import { useStore, content, state, updateBlock, updateProject, edit, undo, redo, previewPayload, toast, SLUG_RE, isUrl, resolveMedia } from '../store';
import type { Block, BlockType, Project, Site } from '../../lib/types';
import { renderArticle, renderBlock, renderCard, esc, sized } from '../../lib/render';
import { I, Btn, Card, Field, Text, Area, Seg, SegField, Toggle, Slider, MediaField, TagInput, Select, FocusGrid, Note, thumb, ago, Pill, useOutside } from '../ui';
import { nav, siteUrl, PublishButton, ChangesStatus } from '../app';
import { CATALOG, META, newBlock, blockLabel, blockKind } from '../blocks-def';
import { BlockSettings, SharedSettings, makeSetter, setPath, getPath } from '../blocks-ui';
import { MiniFrame, DEVICES, type Device } from '../frame';
import { Builder, DEVS, visibleOn, type Dev } from './builder';
import { DeleteProjectDialog, newId } from './dialogs';
import { projectStatus, isLive } from './projects';
import { ApplyTemplateDialog, SaveTemplateDialog } from './templates';

type Tab = 'basics' | 'content' | 'display' | 'seo';

/* ======================================================================== editor shell */
/** undo, redo and the autosave clock: they change on every edit, so they redraw on their own */
function EditState() {
  const s = useStore((x) => [x.past, x.future, x.savedAt]);
  return <>
    <Btn icon="undo-2" title="Undo (⌘Z)" disabled={!s.past.length} onClick={undo} />
    <Btn icon="redo-2" title="Redo (⇧⌘Z)" disabled={!s.future.length} onClick={redo} />
    <span class="small faint" style={{ minWidth: '70px' }}>{s.savedAt ? `Saved ${ago(s.savedAt)}` : 'Autosave on'}</span>
  </>;
}

export function Editor({ slug, tab }: { slug: string; tab: Tab }) {
  const s = useStore(content);
  const p = s.draft!.projects.find((x) => x.slug === slug);
  const [del, setDel] = useState(false);
  const [tplMenu, setTplMenu] = useState(false);
  const [tplDialog, setTplDialog] = useState<'insert' | 'save' | null>(null);
  const tplRef = useOutside(tplMenu, () => setTplMenu(false));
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
        <EditState />
        <div ref={tplRef} style={{ position: 'relative' }}>
          <Btn icon="layout-template" title="Templates" aria-haspopup="menu" aria-expanded={tplMenu} onClick={() => setTplMenu(!tplMenu)}>Templates</Btn>
          {tplMenu && (
            <div class="cms-menu" role="menu" style={{ position: 'absolute', top: 'calc(100% + 6px)', right: 0, zIndex: 150, minWidth: '240px' }}>
              <button type="button" onClick={() => { setTplMenu(false); setTplDialog('insert'); }}><I n="layout-template" s={15} />Insert a template…</button>
              <button type="button" onClick={() => { setTplMenu(false); setTplDialog('save'); }}><I n="bookmark-plus" s={15} />Save this page as a template…</button>
              <hr />
              <a href="#/templates"><I n="layers" s={15} />All templates</a>
            </div>
          )}
        </div>
        <Btn kind="danger" icon="trash-2" title="Delete project" onClick={() => setDel(true)} />
        <Btn icon="eye" onClick={openPreview} title={isLive(p.slug) ? 'Preview this page on the real site with your changes' : 'Preview this page'}>Preview</Btn>
        {isLive(p.slug) && <a class="btn btn--icon" href={siteUrl(`/projects/${p.slug}/`)} target="_blank" rel="noopener" title="View the live page"><I n="external-link" s={15} /></a>}
        <ChangesStatus />
        <PublishButton />
      </div>
      {tab === 'content' && <Builder p={p} />}
      {tab === 'basics' && <BasicsTab p={p} />}
      {tab === 'display' && <DisplayTab p={p} />}
      {tab === 'seo' && <SeoTab p={p} />}
      {del && <DeleteProjectDialog project={p} onClose={() => setDel(false)} />}
      {tplDialog === 'insert' && <ApplyTemplateDialog slug={p.slug} onClose={() => setTplDialog(null)} />}
      {tplDialog === 'save' && <SaveTemplateDialog project={p} onClose={() => setTplDialog(null)} />}
      {preview && <PreviewOverlay p={p} onClose={() => setPreview(false)} />}
    </div>
  );
}

const publishedList = (p: Project) => state.draft!.projects.filter((x) => x.status === 'published' || x.slug === p.slug);

function PreviewOverlay({ p, onClose }: { p: Project; onClose: () => void }) {
  const s = state; // redrawn by Editor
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

/** who an edit is for. The selected preview decides: Desktop and Tablet edit every device, Phone only
 *  phones. Below it, what phones have of their own, each with a way back */
function DeviceBar({ dev, onDev, look, onReset, visible, children }: { dev: Dev; onDev: (d: Dev) => void; look?: PhoneLook; onReset: (path?: string) => void; visible?: (d: Dev) => boolean; children?: ComponentChildren }) {
  const phone = dev === 'phone', own = Object.keys(look ?? {});
  return (
    <div class="resp">
      <Seg value={phone ? 'phone' : 'all'} onChange={(v) => onDev(v === 'phone' ? 'phone' : phone ? 'desktop' : dev)} options={[{ value: 'all', icon: 'monitor-smartphone', label: 'All devices' }, { value: 'phone', icon: 'smartphone', label: 'Phone only' }]} />
      <span class="resp__note">{phone ? 'Changes here only affect phones. Text and files stay the same everywhere.' : 'Changes apply to every device. To give phones their own look, switch to Phone only or click the Phone preview.'}</span>
      {visible && !phone && <div class="resp__row">
        {DEVS.map((x) => <span class={`resp__dev ${visible(x.id) ? 'is-on' : ''}`} title={visible(x.id) ? `Shown on ${x.label}` : `Hidden on ${x.label}`}><I n={x.icon} s={12} />{x.label}<I n={visible(x.id) ? 'check' : 'eye-off'} s={11} /></span>)}
      </div>}
      {children}
      {own.length > 0 && <div class="resp__own">
        <span>{phone ? 'Set for phones' : 'Phones have their own'}</span>
        <div class="chips">
          {own.map((k) => <button type="button" class="chip" title={`${phoneLabel(k)}: use the same as the other devices`} onClick={() => onReset(k)}>{phoneLabel(k)}<I n="x" s={11} /></button>)}
        </div>
        {own.length > 1 && <button type="button" class="add-line" onClick={() => onReset()}><I n="rotate-ccw" s={13} />Same as the other devices</button>}
      </div>}
    </div>
  );
}
type Upd = (fn: (x: Project) => void, key?: string) => void;
type Put = (path: string, v: unknown, key?: string) => void;
/** writes display settings (banner, overview, next card) for every device or for phones */
const displaySetter = (upd: Upd, phone: boolean): Put => (path, v, key) => upd((x) => {
  if (phone) setDisplayPhone(x.display, path, v);
  else if (v === undefined) delete (x.display as unknown as Record<string, unknown>)[path];
  else setPath(x.display as unknown as Record<string, unknown>, path, v);
}, key ? `${phone ? 'phone.' : ''}${key}` : '');
/** the same bar for the banner, the overview and the next card: `paths` are the settings of that part */
function PhoneBar({ p, upd, paths, dev, onDev }: { p: Project; upd: Upd; paths: string[]; dev: Dev; onDev: (d: Dev) => void }) {
  const look = Object.fromEntries(Object.entries(p.display.phoneLook ?? {}).filter(([k]) => paths.includes(k)));
  return <DeviceBar dev={dev} onDev={onDev} look={look} onReset={(path) => upd((x) => {
    const l = x.display.phoneLook;
    if (!l) return;
    for (const k of path ? [path] : paths) delete l[k];
    if (!hasPhone(x.display)) delete x.display.phoneLook;
  })} />;
}
/** show or hide a block on phones without touching the other devices */
function showOnPhone(b: Block, on: boolean) {
  if (b.type === 'html') { b.phoneOn = on; if (on && !b.phone) b.phone = { w: 390, h: 844 }; } else if (on) { if (b.common.show === 'desktop') b.common.show = 'all'; } else if (b.common.show === 'phone') b.common.hidden = true; else b.common.show = 'desktop';
  if (on) b.common.hidden = false;
}

export function OutlineItem({ icon, title, kind, sel, locked, hidden, phoneOnly, dragging, over, onClick }: { icon: string; title: string; kind: string; sel: boolean; locked?: boolean; hidden?: boolean; phoneOnly?: string; dragging?: boolean; over?: 'top' | 'bottom'; onClick: () => void }) {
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

export function AddMenu({ x, y, onPick, onClose }: { x: number; y: number; onPick: (t: BlockType) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { requestAnimationFrame(() => ref.current?.querySelector<HTMLInputElement>('input')?.focus()); }, []);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    setTimeout(() => document.addEventListener('mousedown', h));
    return () => document.removeEventListener('mousedown', h);
  }, []);
  // measured before it's painted: opens where it was asked for, moved just enough to fit the window
  // (taller than the window: it scrolls inside). While searching it stays put instead of following its height
  const [pos, setPos] = useState({ x, y });
  useLayoutEffect(() => {
    const el = ref.current!, M = 12;
    let at = { x, y };
    const fit = () => {
      at = { x: Math.max(M, Math.min(at.x, innerWidth - el.offsetWidth - M)), y: Math.max(M, Math.min(at.y, innerHeight - el.offsetHeight - M)) };
      setPos(at);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    window.addEventListener('resize', fit);
    return () => { ro.disconnect(); window.removeEventListener('resize', fit); };
  }, [x, y]);
  const byKey = useRef(false); // arrow keys bring the highlighted block into view; hovering never scrolls
  useEffect(() => { if (byKey.current) ref.current?.querySelector('.amenu__item.is-on')?.scrollIntoView({ block: 'nearest' }); byKey.current = false; }, [hi]);
  const groups = CATALOG.map((g) => ({ ...g, items: g.items.filter((i) => `${i.label} ${i.desc} ${i.type}`.toLowerCase().includes(q.toLowerCase())) })).filter((g) => g.items.length);
  const flat = groups.flatMap((g) => g.items);
  return (
    <div class="amenu" ref={ref} style={{ left: `${pos.x}px`, top: `${pos.y}px` }} role="dialog" aria-label="Add a block">
      <div class="input" style={{ borderColor: '#50ECFF' }}><I n="search" s={14} /><input autoFocus placeholder="Search blocks…" value={q} onInput={(e) => { setQ((e.target as HTMLInputElement).value); setHi(0); }}
        onKeyDown={(e) => { byKey.current = /^Arrow(Down|Up)$/.test(e.key); if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(flat.length - 1, h + 1)); } if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); } if (e.key === 'Enter' && flat[hi]) onPick(flat[hi].type); if (e.key === 'Escape') onClose(); e.stopPropagation(); }} /></div>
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

export function Inspector({ p, sel, block, onDup, onRemove, activeDev, onDev }: { p: Project; sel: string | null; block: Block | null; onDup: (id: string) => void; onRemove: (id: string) => void; activeDev: Dev; onDev: (d: Dev) => void }) {
  const phone = activeDev === 'phone';
  const upd = (fn: (x: Project) => void, key = '') => updateProject(p.slug, fn, key);
  if (block) {
    const set = makeSetter(p.slug, block.id, phone), shown = phone ? phoneView(block) : block;
    const resetPhone = (path?: string) => updateBlock(p.slug, block.id, (b) => { if (path && b.phoneLook) { delete b.phoneLook[path]; if (hasPhone(b)) return; } delete b.phoneLook; });
    const taken = p.blocks.filter((b) => b.id !== block.id).map((b) => b.common.anchor);
    return <>
      <div class="binspector__scroll">
        <div class="ihead"><span class="ihead__icon"><I n={META[block.type].icon} s={15} /></span><div><b>{META[block.type].label}</b><span>Block {p.blocks.indexOf(block) + 1} of {p.blocks.length}{block.common.name ? ` · “${block.common.name}”` : ''}</span></div></div>
        <DeviceBar dev={activeDev} onDev={onDev} look={block.phoneLook} onReset={resetPhone} visible={(d) => visibleOn(block, d)}>
          {phone && <Toggle on={visibleOn(block, 'phone')} onChange={(v) => updateBlock(p.slug, block.id, (b) => showOnPhone(b, v))} label="Show on phones" />}
        </DeviceBar>
        <BlockSettings b={shown} set={set} phone={phone} />
        <SharedSettings b={shown} set={set} taken={taken} phone={phone} />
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
      <PhoneBar p={p} upd={upd} paths={['hero', 'shade', 'showYear', 'showTags', 'showStatement']} dev={activeDev} onDev={onDev} />
      <Note>Title, year, tags and cover come from <a class="link-btn" href={`#/projects/${p.slug}/basics`}>Basics</a>.</Note>
      <HeroOptions p={p} upd={upd} phone={phone} />
    </div>
  );
  if (sel === 'overview') {
    const d = phone ? onPhone(p.display) : p.display, put = displaySetter(upd, phone);
    return (
    <div class="binspector__scroll">
      <div class="ihead"><span class="ihead__icon"><I n="file-text" s={15} /></span><div><b>Overview</b><span>Statement, text and project facts</span></div></div>
      <PhoneBar p={p} upd={upd} paths={['overviewBg', 'bodyWidth', 'sections.facts', 'sections.live', 'sections.overview']} dev={activeDev} onDev={onDev} />
      <Field label="Statement"><Area value={p.statement} onInput={(v) => upd((x) => { x.statement = v; }, 'statement')} rows={3} /></Field>
      <Field label="Text"><Area value={p.body} onInput={(v) => upd((x) => { x.body = v; }, 'body')} rows={5} /></Field>
      <SegField label="Background" value={d.overviewBg ?? 'glass'} onChange={(v) => put('overviewBg', v)} options={[{ value: 'none', label: 'None' }, { value: 'card', label: 'Card' }, { value: 'glass', label: 'Glass' }, { value: 'accent', label: 'Accent' }]} />
      <BodyWidth w={d.bodyWidth} put={put} phone={phone} />
      <Toggle on={d.sections.facts} onChange={(v) => put('sections.facts', v)} label="Project facts" desc="Role and live link" />
      <Toggle on={d.sections.live} onChange={(v) => put('sections.live', v)} label="Live link" />
      <Toggle on={d.sections.overview} onChange={(v) => put('sections.overview', v)} label={phone ? 'Show on phones' : 'Show overview card'} />
      <a class="btn" href={`#/projects/${p.slug}/basics`}><I n="pencil" s={14} />Edit role & link</a>
    </div>
    );
  }
  if (sel === 'next') return (
    <div class="binspector__scroll">
      <div class="ihead"><span class="ihead__icon"><I n="arrow-right" s={15} /></span><div><b>Next project</b><span>Always last</span></div></div>
      <PhoneBar p={p} upd={upd} paths={['sections.next', 'nextStyle']} dev={activeDev} onDev={onDev} />
      <NextOptions p={p} upd={upd} phone={phone} />
    </div>
  );
  return (
    <div class="binspector__scroll">
      <div class="empty" style={{ padding: '40px 10px' }}><I n="mouse-pointer-click" s={22} /><b style={{ color: '#fff' }}>Select a block</b><span>Click a block on the canvas or in the outline to edit it. Press <span class="kbd">/</span> to add one, or <span class="kbd">N</span> for a sticky note.</span></div>
    </div>
  );
}

/** the card's room for text in each preview (frame width − page padding − card padding) */
const TEXT_ROOM = [['Desktop', 1326], ['Tablet', 724], ['Phone', 324]] as const;
function BodyWidth({ w, put, phone }: { w?: number; put: Put; phone: boolean }) {
  const full = w ? TEXT_ROOM.filter(([, room]) => room <= w).map(([n]) => n.toLowerCase()) : [];
  return <div class="col" style={{ gap: '8px' }}>
    <Slider label="Text width" value={phone ? Math.min(340, w ?? 340) : w ?? 610} min={phone ? 160 : 240} max={phone ? 340 : 1360} step={10} onInput={(v) => put('bodyWidth', v, 'bodyWidth')} fmt={(v) => (w ? `${v} px` : 'Default')} />
    {!phone && <span class="small faint">{!w ? 'Drag to set how wide the text runs. Screens with less room use their full width.' : full.length === 3 ? 'Full width on every device.' : full.length ? `${w} px where it fits · full width on ${full.join(' and ')}.` : `${w} px on every device.`}</span>}
    {w && <button type="button" class="add-line" onClick={() => put('bodyWidth', undefined)}><I n="rotate-ccw" s={13} />Back to the default width</button>}
  </div>;
}

const HERO_H: { value: 'short' | 'tall' | 'full'; label: string }[] = [{ value: 'short', label: 'Short' }, { value: 'tall', label: 'Tall' }, { value: 'full', label: 'Full screen' }];
function HeroOptions({ p, upd, phone = false }: { p: Project; upd: Upd; phone?: boolean }) {
  const d = phone ? onPhone(p.display) : p.display, put = displaySetter(upd, phone);
  return <>
    <SegField label="Style" value={d.hero} onChange={(v) => put('hero', v)} options={[{ value: 'full', label: 'Full image' }, { value: 'split', label: 'Split' }, { value: 'text', label: 'Text only' }]} />
    {!phone && <SegField label="Height · Desktop" value={d.heroHeight} onChange={(v) => upd((x) => { x.display.heroHeight = v; })} options={HERO_H} />}
    {!phone && <SegField label="Height · Tablet" value={d.heroHeightTablet ?? d.heroHeight} onChange={(v) => upd((x) => { x.display.heroHeightTablet = v; })} options={HERO_H} />}
    {!(phone && d.hero === 'split') && <SegField label={phone ? 'Height' : 'Height · Phone'} value={d.heroHeightPhone ?? d.heroHeight} onChange={(v) => upd((x) => { x.display.heroHeightPhone = v; })} options={HERO_H} />}
    {d.hero === 'full' && <Slider label="Shade over image" value={d.shade} min={0} max={51} step={1} onInput={(v) => put('shade', v, 'shade')} fmt={(v) => `${Math.round(v / 0.51)}%`} />}
    <Toggle on={d.showYear} onChange={(v) => put('showYear', v)} label="Show year pill" />
    <Toggle on={d.showTags} onChange={(v) => put('showTags', v)} label="Show tags" />
    <Toggle on={d.showStatement} onChange={(v) => put('showStatement', v)} label="Show statement" desc="The large intro line under the title" />
  </>;
}
function NextOptions({ p, upd, phone = false }: { p: Project; upd: Upd; phone?: boolean }) {
  const d = phone ? onPhone(p.display) : p.display, put = displaySetter(upd, phone);
  const others = state.draft!.projects.filter((x) => x.slug !== p.slug && x.status === 'published');
  return <>
    <Toggle on={d.sections.next} onChange={(v) => put('sections.next', v)} label={phone ? 'Show on phones' : 'Show next project'} />
    {!phone && <SegField label="Mode" value={d.next === 'auto' ? 'auto' : 'choose'} onChange={(v) => upd((x) => { x.display.next = v === 'auto' ? 'auto' : others[0]?.slug ?? 'auto'; })} options={[{ value: 'auto', label: 'Automatic' }, { value: 'choose', label: 'Choose' }]} />}
    {!phone && d.next !== 'auto' && <Field label="Project"><Select value={d.next} onChange={(v) => upd((x) => { x.display.next = v; })} options={others.map((o) => ({ value: o.slug, label: o.title }))} icon="arrow-right" /></Field>}
    {!phone && d.next === 'auto' && <span class="small faint">Follows your project order (next published project).</span>}
    <SegField label="Style" value={d.nextStyle} onChange={(v) => put('nextStyle', v)} options={[{ value: 'image', label: 'Image card' }, { value: 'text', label: 'Text link' }]} />
  </>;
}

/* ======================================================================== basics / display / seo */
function FormLayout({ children, side }: { children: ComponentChildren; side: ComponentChildren }) {
  return <div class="eform"><div class="eform__inner"><div class="eform__main">{children}</div><div class="eform__side">{side}</div></div></div>;
}
const heroHtml = (p: Project) => `<article class="pp">${renderArticle({ ...p, blocks: [], display: { ...p.display, sections: { ...p.display.sections, next: false } } }, publishedList(p))}</article>`;
const cardHtml = (p: Project) => {
  const s = state.draft!.site.projectsPage;
  // the real card renderer (same as the site), at the size a card has on a desktop grid
  return `<div class="projects is-open hover-${s.hover}" style="position:relative;visibility:visible;opacity:1;inset:auto"><div style="display:grid;grid-template-columns:1fr;height:320px">${renderCard(p, 0, s, { eager: true, style: 'opacity:1;transform:none;height:320px', attrs: 'onclick="return false"' })}</div></div>`;
};

function BasicsTab({ p }: { p: Project }) {
  const s = state; // redrawn by Editor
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
      <LogoCard p={p} upd={upd} />
      <Card title="Hover preview video" sub="Plays in place of the cover when the cursor is on the project card (desktop only, muted, looping). Short MP4 clips of a few seconds work best.">
        <MediaField kind="video" value={p.hoverVideo ?? ''} onChange={(v) => upd((x) => { if (v) x.hoverVideo = v; else delete x.hoverVideo; })} meta={p.hoverVideo ? undefined : 'No video · the card keeps its cover · drop an MP4 or browse'} />
        {p.hoverVideo && <Still class="hv-preview" url={p.hoverVideo} />}
      </Card>
      <Card title="Visibility">
        <Toggle on={p.status === 'published'} onChange={(v) => upd((x) => { x.status = v ? 'published' : 'draft'; })} label="Published" desc={p.status === 'published' ? 'Visible on the site after you publish' : 'Draft — hidden from the site'} />
      </Card>
    </FormLayout>
  );
}

/** project logo: a small mark beside the title on the project card (and optionally the hero) */
function LogoCard({ p, upd }: { p: Project; upd: (fn: (x: Project) => void, key?: string) => void }) {
  const has = !!p.logo;
  return (
    <Card title="Logo" sub="A small mark shown beside the title on the project card. SVG or a transparent PNG works best.">
      <MediaField value={p.logo ?? ''} onChange={(v) => upd((x) => { if (v) { x.logo = v; x.logoPosition ??= 'left'; x.logoSize ??= 'm'; } else delete x.logo; })} meta={has ? undefined : 'No logo · drop an SVG or PNG, or browse'} />
      {has && <>
        <div class="row">
          <SegField label="Position" value={p.logoPosition ?? 'left'} onChange={(v) => upd((x) => { x.logoPosition = v; })} options={[{ value: 'left', label: 'Beside title' }, { value: 'top', label: 'Above title' }]} />
          <SegField label="Size" value={p.logoSize ?? 'm'} onChange={(v) => upd((x) => { x.logoSize = v; })} options={[{ value: 's', label: 'Small' }, { value: 'm', label: 'Medium' }, { value: 'l', label: 'Large' }]} />
        </div>
      </>}
    </Card>
  );
}

/** a dark → light background palette (5 colours) built around one colour */
function paletteFrom(hexIn: string): string[] {
  const n = parseInt(hexIn.slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  const sat = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  const hsl = (S: number, L: number) => {
    const c = (1 - Math.abs(2 * L - 1)) * S, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = L - c / 2;
    const [a, bb, cc] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return '#' + [a, bb, cc].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('');
  };
  return [hsl(sat * 0.55, 0.045), hsl(sat * 0.85, 0.16), hexIn.toLowerCase(), hsl(Math.min(1, sat * 0.9), 0.68), hsl(Math.min(1, sat * 0.7), 0.88)];
}

/** the site's background blends to these colours while this project is open */
function BgCard({ p, upd, site }: { p: Project; upd: (fn: (x: Project) => void, key?: string) => void; site: Site }) {
  const own = !!p.display.bg && p.display.bg.length === 5;
  const pal = own ? p.display.bg! : site.appearance.palette;
  const [seed, setSeed] = useState(pal[2]);
  const setAt = (i: number, v: string) => upd((x) => { x.display.bg = pal.map((c, k) => (k === i ? v : c)); }, `bg${i}`);
  return (
    <Card title="Background colours" sub="While this project is open, the site's background smoothly blends to these colours (darkest → lightest).">
      <Toggle on={own} onChange={(v) => upd((x) => { if (v) x.display.bg = [...site.appearance.palette]; else delete x.display.bg; })} label="Use this project's own colours" desc={own ? 'Click a colour to change it' : 'Off: the site colours from Appearance'} />
      <div style={{ display: 'flex', height: '40px', borderRadius: '9px', overflow: 'hidden', opacity: own ? 1 : 0.45 }}>
        {pal.map((c, i) => (
          <label style={{ flex: 1, background: c, position: 'relative', cursor: own ? 'pointer' : 'default' }} title={own ? `Colour ${i + 1} — click to change` : ''}>
            {own && <input type="color" value={c} onInput={(e) => setAt(i, (e.target as HTMLInputElement).value)} style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }} />}
          </label>
        ))}
      </div>
      <div style={{ display: 'flex' }}>{pal.map((c) => <span class="mono small faint" style={{ flex: 1 }}>{c.toUpperCase()}</span>)}</div>
      {own && (
        <div class="row" style={{ alignItems: 'center', gap: '10px' }}>
          <label style={{ width: '34px', height: '34px', borderRadius: '9px', background: seed, position: 'relative', flex: 'none', boxShadow: 'inset 0 0 0 1px #ffffff26' }} title="Pick a colour">
            <input type="color" value={seed} onInput={(e) => setSeed((e.target as HTMLInputElement).value)} style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }} />
          </label>
          <Btn sm icon="sparkles" onClick={() => upd((x) => { x.display.bg = paletteFrom(seed); }, 'bg-gen')}>Build palette from this colour</Btn>
        </div>
      )}
    </Card>
  );
}

function DisplayTab({ p }: { p: Project }) {
  const s = state; // redrawn by Editor
  const upd = (fn: (x: Project) => void, key = '') => updateProject(p.slug, fn, key);
  const gal = p.blocks.find((b) => b.type === 'gallery') as Extract<Block, { type: 'gallery' }> | undefined;
  return (
    <FormLayout side={<>
      <Card title="Live preview"><MiniFrame html={heroHtml(p)} site={s.draft!.site} width={1440} avail={360} maxH={1400} /></Card>
    </>}>
      <BgCard p={p} upd={upd} site={s.draft!.site} />
      <Card title="Project card" sub="How this project appears in the Projects grid and on the home Projects card">
        <div class="row" style={{ alignItems: 'flex-start' }}>
          <div style={{ width: '300px', flex: 'none' }}><MiniFrame html={cardHtml(p)} site={s.draft!.site} width={520} avail={300} /></div>
          <div class="col">
            <Toggle on={p.homeCover} onChange={(v) => edit((d) => { const q = d.projects.find((x) => x.slug === p.slug); if (q) q.homeCover = v; })} label="Show on the home Projects card" desc="Its cover is shown on the home Projects card — pick several and the card cycles through them" />
            <Toggle on={p.display.cardYear} onChange={(v) => upd((x) => { x.display.cardYear = v; })} label="Year pill" desc="Top-left badge" />
            <div class="toggle-row"><div><b>Cover crop focus</b><span>Applies to the card, hero and next card</span></div><FocusGrid value={p.coverFocus} onChange={(v) => upd((x) => { x.coverFocus = v; })} /></div>
          </div>
        </div>
      </Card>
      <Card title="Hero" sub="Top of the project page"><HeroOptions p={p} upd={upd} /></Card>
      <Card title="Sections">
        <Toggle on={p.display.sections.overview} onChange={(v) => upd((x) => { x.display.sections.overview = v; })} label="Overview card" desc="Statement and overview text" />
        <Toggle on={p.display.sections.facts} onChange={(v) => upd((x) => { x.display.sections.facts = v; })} label="Role" desc="Facts list in the overview card" />
        <Toggle on={p.display.sections.live} onChange={(v) => upd((x) => { x.display.sections.live = v; })} label="Live link" />
      </Card>
      <Card title="Gallery arrangement" sub={gal ? 'For the first gallery block on this page' : 'This page has no gallery block'}>
        {gal ? <>
          <SegField label="Layout" value={gal.layout} onChange={(v) => upd((x) => { const g = x.blocks.find((b) => b.id === gal.id) as typeof gal; g.layout = v; })} options={[{ value: 'mosaic', label: 'Mosaic' }, { value: 'grid', label: 'Grid' }, { value: 'masonry', label: 'Masonry' }]} />
          <a class="link-btn" href={`#/projects/${p.slug}/content`}><I n="layout-grid" s={13} />Edit images in the page builder</a>
        </> : <Btn icon="plus" onClick={() => { upd((x) => { x.blocks.push(newBlock('gallery')); }); nav(`/projects/${p.slug}/content`); }}>Add a gallery block</Btn>}
      </Card>
      <Card title="Next project" sub="The card at the bottom of the page"><NextOptions p={p} upd={upd} /></Card>
    </FormLayout>
  );
}

function SeoTab({ p }: { p: Project }) {
  const s = state; // redrawn by Editor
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
