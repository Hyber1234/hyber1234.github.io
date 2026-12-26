import { useEffect, useState } from 'preact/hooks';
import { useStore, edit, setSite, state } from '../store';
import type { Project } from '../../lib/types';
import { I, Btn, Card, Pill, Seg, Select, Toggle, useOutside, thumb, ago, Field, Text } from '../ui';
import { TopBar, Header, nav, siteUrl } from '../app';
import { DeleteProjectDialog, duplicateProject } from './dialogs';

export function projectStatus(p: Project): { label: string; kind: 'ok' | 'warn' | 'dim' | 'accent' } {
  const r = state.remote?.projects.find((x) => x.slug === p.slug);
  if (p.status === 'draft') return { label: r?.status === 'published' ? 'Unpublishing' : 'Draft', kind: 'dim' };
  if (!r) return { label: 'New', kind: 'accent' };
  const { updated: _a, notes: _n, ...x } = p, { updated: _b, notes: _m, ...y } = r; // notes aren't on the site
  if (r.status !== 'published' || JSON.stringify(x) !== JSON.stringify(y)) return { label: 'Edited', kind: 'warn' };
  return { label: 'Published', kind: 'ok' };
}
export const isLive = (slug: string) => !!state.remote?.projects.find((x) => x.slug === slug && x.status === 'published');

function RowMenu({ p, onDelete }: { p: Project; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top?: number; bottom?: number; right: number }>({ right: 0 });
  const ref = useOutside(open, () => setOpen(false));
  // the menu is position:fixed so the table's rounded, clipped container can't cut it off;
  // it opens upwards when there isn't room below, and closes if the page scrolls
  const toggle = (e: MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const right = Math.max(8, innerWidth - r.right);
    setPos(r.bottom + 290 > innerHeight ? { bottom: innerHeight - r.top + 6, right } : { top: r.bottom + 6, right });
    setOpen(!open);
  };
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => { window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close); };
  }, [open]);
  return (
    <div ref={ref} style={{ position: 'relative' }} onClick={(e) => e.stopPropagation()}>
      <Btn kind="ghost" sm icon="ellipsis" aria-label={`Actions for ${p.title}`} aria-haspopup="menu" aria-expanded={open} onClick={toggle} />
      {open && (
        <div class="cms-menu" role="menu" style={{ position: 'fixed', zIndex: 150, right: `${pos.right}px`, ...(pos.top != null ? { top: `${pos.top}px` } : { bottom: `${pos.bottom}px` }) }}>
          <a href={`#/projects/${p.slug}/content`}><I n="pencil" s={15} />Edit page</a>
          <a href={`#/projects/${p.slug}/basics`}><I n="file-text" s={15} />Edit basics</a>
          {isLive(p.slug) ? <a href={siteUrl(`/projects/${p.slug}/`)} target="_blank" rel="noopener"><I n="external-link" s={15} />View on site</a> : <button type="button" disabled style={{ opacity: 0.45 }}><I n="external-link" s={15} />Not on the site yet</button>}
          <button type="button" onClick={() => { const s = duplicateProject(p); setOpen(false); nav(`/projects/${s}/basics`); }}><I n="copy" s={15} />Duplicate</button>
          <button type="button" onClick={() => { edit((d) => { const x = d.projects.find((q) => q.slug === p.slug)!; x.status = x.status === 'draft' ? 'published' : 'draft'; }); setOpen(false); }}><I n={p.status === 'draft' ? 'eye' : 'eye-off'} s={15} />{p.status === 'draft' ? 'Publish (make visible)' : 'Set to draft (hide)'}</button>
          <hr />
          <button type="button" class="danger" onClick={() => { setOpen(false); onDelete(); }}><I n="trash-2" s={15} />Delete…</button>
        </div>
      )}
    </div>
  );
}

export function ProjectsPage() {
  const s = useStore();
  const d = s.draft!;
  const [filter, setFilter] = useState<'all' | 'published' | 'drafts'>('all');
  const [q, setQ] = useState('');
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<{ slug: string; pos: 'top' | 'bottom' } | null>(null);
  const [del, setDel] = useState<Project | null>(null);
  const pp = d.site.projectsPage;
  const counts = { all: d.projects.length, published: d.projects.filter((p) => p.status === 'published').length, drafts: d.projects.filter((p) => p.status === 'draft').length };
  const rows = d.projects.filter((p) => (filter === 'all' ? true : filter === 'published' ? p.status === 'published' : p.status === 'draft'))
    .filter((p) => !q || `${p.title} ${p.slug} ${p.tags.join(' ')}`.toLowerCase().includes(q.toLowerCase()));
  const canDrag = filter === 'all' && !q && pp.order === 'manual';
  const drop = (target: string, pos: 'top' | 'bottom') => {
    if (!drag || drag === target) return;
    edit((x) => {
      const from = x.projects.findIndex((p) => p.slug === drag);
      const [m] = x.projects.splice(from, 1);
      let to = x.projects.findIndex((p) => p.slug === target);
      if (pos === 'bottom') to++;
      x.projects.splice(to, 0, m);
    });
  };
  const setPP = (fn: (v: typeof pp) => void) => { const v = JSON.parse(JSON.stringify(pp)); fn(v); setSite('projectsPage', v); };
  return (
    <div class="cms-page">
      <TopBar crumbs={[['Content'], ['Projects']]} site="/#projects" />
      <Header title="Projects" sub={`${counts.all} project${counts.all === 1 ? '' : 's'} · ${canDrag ? 'drag rows to change the order they appear on the site' : pp.order === 'newest' ? 'sorted newest first on the site' : 'clear the search and filter to reorder'}`}>
        <div class="search"><I n="search" s={15} /><input placeholder="Search projects" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} /></div>
        <Seg value={filter} onChange={setFilter} options={[{ value: 'all', label: `All ${counts.all}` }, { value: 'published', label: `Published ${counts.published}` }, { value: 'drafts', label: `Drafts ${counts.drafts}` }]} />
        <Btn kind="primary" icon="plus" onClick={() => nav('/projects/new')}>New project</Btn>
      </Header>

      <div class="table">
        <div class="tr tr--head"><span style={{ width: '24px' }} /><span style={{ width: '80px' }} /><span class="grow">Project</span><span style={{ width: '60px' }}>Year</span><span style={{ width: '230px' }}>Tags</span><span style={{ width: '86px' }} title="Its cover is used on the home Projects card">Home card</span><span style={{ width: '110px' }}>Status</span><span style={{ width: '100px' }}>Updated</span><span style={{ width: '32px' }} /></div>
        {rows.map((p) => {
          const st = projectStatus(p);
          return (
            <div key={p.slug} class={`tr tr--row ${drag === p.slug ? 'is-dragging' : ''} ${over?.slug === p.slug ? `is-over-${over.pos}` : ''}`}
              draggable={canDrag}
              onDragStart={(e) => { setDrag(p.slug); e.dataTransfer!.effectAllowed = 'move'; e.dataTransfer!.setData('text/plain', p.slug); }}
              onDragOver={(e) => { if (!drag) return; e.preventDefault(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setOver({ slug: p.slug, pos: e.clientY < r.top + r.height / 2 ? 'top' : 'bottom' }); }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => { e.preventDefault(); if (over) drop(over.slug, over.pos); setDrag(null); setOver(null); }}
              onDragEnd={() => { setDrag(null); setOver(null); }}
              onClick={() => nav(`/projects/${p.slug}/content`)}>
              <span class="td-drag" title={canDrag ? 'Drag to reorder' : 'Reordering is off while filtering or sorting by newest'} style={{ opacity: canDrag ? 1 : 0.3 }}><I n="grip-vertical" s={16} /></span>
              <span class="td-thumb" style={{ backgroundImage: p.cover ? `url("${thumb(p.cover, 200)}")` : undefined, backgroundPosition: p.coverFocus }} />
              <span class="td-main"><b>{p.title || 'Untitled'}</b><span>/projects/{p.slug}</span></span>
              <span class="mono" style={{ width: '60px', fontSize: '12px', color: '#ffffffb3' }}>{p.year}</span>
              <span class="td-tags">{p.tags.slice(0, 3).map((t) => <span>{t}</span>)}</span>
              <span style={{ width: '86px' }} onClick={(e) => e.stopPropagation()}>
                <button type="button" role="switch" aria-checked={p.homeCover} aria-label={`Use ${p.title} cover on the home Projects card`} class={`toggle ${p.homeCover ? 'is-on' : ''}`} onClick={() => edit((x) => { const q = x.projects.find((y) => y.slug === p.slug); if (q) q.homeCover = !p.homeCover; })} />
              </span>
              <span style={{ width: '110px' }}><Pill kind={st.kind}>{st.label}</Pill></span>
              <span style={{ width: '100px', fontSize: '12px', color: '#ffffff80' }}>{ago(p.updated)}</span>
              <span style={{ width: '32px' }}><RowMenu p={p} onDelete={() => setDel(p)} /></span>
            </div>
          );
        })}
        {!rows.length && <div class="empty">{q ? `No projects match “${q}”.` : 'No projects here yet.'}<Btn kind="primary" icon="plus" onClick={() => nav('/projects/new')}>New project</Btn></div>}
      </div>

      <div class="row" style={{ alignItems: 'stretch' }}>
        <Card title="Projects page layout" sub="How the Projects panel lists your work">
          <div class="row">
            {(['grid', 'catalogue'] as const).map((l) => (
              <button type="button" class="card" style={{ padding: '10px', gap: '8px', cursor: 'pointer', borderColor: pp.layout === l ? '#50ECFF' : undefined, background: pp.layout === l ? '#50ECFF0F' : '#ffffff05', textAlign: 'left' }} onClick={() => setPP((v) => { v.layout = l; })}>
                <div style={{ display: 'grid', gridTemplateColumns: l === 'grid' ? 'repeat(3,1fr)' : '1fr', gap: '4px', height: '44px' }}>
                  {Array.from({ length: l === 'grid' ? 6 : 4 }).map(() => <span style={{ borderRadius: '3px', background: pp.layout === l ? '#50ECFF40' : '#ffffff1a' }} />)}
                </div>
                <span style={{ fontSize: '12px', fontWeight: pp.layout === l ? 600 : 400 }}>{l === 'grid' ? 'Grid' : 'Catalogue'}</span>
              </button>
            ))}
          </div>
          <div class="row"><Field label="Banner eyebrow"><Text value={pp.eyebrow} onInput={(v) => setPP((x) => { x.eyebrow = v; })} /></Field><Field label="Banner title"><Text value={pp.title} onInput={(v) => setPP((x) => { x.title = v; })} /></Field></div>
        </Card>
        <Card title="Card shows" sub="Information printed on each project card">
          <div class="chips">
            {([['year', 'Year pill'], ['title', 'Title'], ['tags', 'Tags'], ['statement', 'Statement']] as const).map(([k, l]) => (
              <button type="button" class="chip" style={{ padding: '6px 10px', cursor: 'pointer', background: pp.fields[k] ? '#ffffff0f' : 'none' }} aria-pressed={pp.fields[k]} onClick={() => setPP((v) => { v.fields[k] = !v.fields[k]; })}>
                <I n={pp.fields[k] ? 'check' : 'plus'} s={13} cls={pp.fields[k] ? 'accent-ic' : ''} />{l}
              </button>
            ))}
          </div>
          <Field label="Hover effect"><Select value={pp.hover} onChange={(v) => setPP((x) => { x.hover = v as typeof pp.hover; })} options={[{ value: 'tilt', label: 'Tilt + outline glow' }, { value: 'glow', label: 'Outline glow only' }, { value: 'none', label: 'None' }]} /></Field>
        </Card>
        <Card title="Order" sub="Which project comes first">
          {([['manual', 'Manual (drag rows)', 'Uses the order in the table above'], ['newest', 'Newest first', 'Sorted by year, then title']] as const).map(([v, l, dsc]) => (
            <button type="button" class="toggle-row" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', textAlign: 'left' }} onClick={() => setPP((x) => { x.order = v; })}>
              <span style={{ width: '16px', height: '16px', borderRadius: '50%', border: `1.5px solid ${pp.order === v ? '#50ECFF' : '#ffffff40'}`, display: 'grid', placeItems: 'center', flex: 'none' }}>{pp.order === v && <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#50ECFF' }} />}</span>
              <div><b>{l}</b><span>{dsc}</span></div>
            </button>
          ))}
          <Toggle on={pp.fields.year} onChange={(v) => setPP((x) => { x.fields.year = v; })} label="Year pill on every card" desc="Per-project override in Display" />
        </Card>
      </div>
      {del && <DeleteProjectDialog project={del} onClose={() => setDel(null)} />}
    </div>
  );
}
