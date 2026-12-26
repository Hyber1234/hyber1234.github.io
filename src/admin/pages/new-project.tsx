import { useState } from 'preact/hooks';
import { useStore, content, edit, SLUG_RE, toast } from '../store';
import { Btn, Field, Text, MediaField, Select, I } from '../ui';
import { nav } from '../app';
import { newProject } from '../blocks-def';
import { newId } from './dialogs';
import { allTemplates, templateById, instantiate, outline } from '../templates';

const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-');

export function NewProject({ template }: { template?: string }) {
  const s = useStore(content);
  const d = s.draft!;
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [touched, setTouched] = useState(false);
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [cover, setCover] = useState('');
  const [tpl, setTpl] = useState<'blank' | 'template' | 'copy'>(template && templateById(template) ? 'template' : 'blank');
  const [tid, setTid] = useState(template && templateById(template) ? template : allTemplates()[0].id);
  const [src, setSrc] = useState(d.projects[0]?.slug ?? '');
  const [tried, setTried] = useState(false);
  const sl = touched ? slug : slugify(title);
  const errs = {
    title: !title.trim() ? 'Give the project a title.' : '',
    slug: !sl ? 'Add a URL slug.' : !SLUG_RE.test(sl) ? 'Use lowercase letters, numbers and dashes.' : d.projects.some((p) => p.slug === sl) ? 'Another project already uses this URL.' : '',
    year: !/^\d{4}$/.test(year) ? 'Use a 4-digit year.' : '',
  };
  const create = () => {
    setTried(true);
    if (errs.title || errs.slug || errs.year) return;
    const p = newProject(title.trim(), sl, year, cover);
    if (tpl === 'template') {
      const t = templateById(tid);
      if (t) { p.blocks = instantiate(t); if (t.display) Object.assign(p.display, t.display); }
    }
    if (tpl === 'copy') {
      const from = d.projects.find((x) => x.slug === src);
      if (from) { p.display = JSON.parse(JSON.stringify(from.display)); p.blocks = JSON.parse(JSON.stringify(from.blocks)).map((b: { id: string }) => ({ ...b, id: newId() })); p.tags = [...from.tags]; p.role = from.role; p.services = from.services; p.display.next = 'auto'; }
    }
    edit((x) => { x.projects.push(p); });
    toast(`Created “${p.title}” as a draft. It stays hidden until you set it to published.`);
    nav(`/projects/${p.slug}/content`);
  };
  return (
    <div class="cms-page" style={{ alignItems: 'center' }}>
      <div class="cms-top" style={{ alignSelf: 'stretch' }}>
        <div class="cms-crumbs"><a class="btn btn--icon" href="#/projects" aria-label="Back to projects"><I n="arrow-left" s={15} /></a><a href="#/projects">Projects</a><I n="chevron-right" s={14} /><b>New project</b></div>
      </div>
      <div class="col" style={{ width: '640px', paddingTop: '32px', gap: '22px' }}>
        <div class="col" style={{ gap: '8px' }}>
          <span class="mono small" style={{ letterSpacing: '1px', color: '#50ECFF' }}>STEP 1 OF 2</span>
          <h1 class="cms-title" style={{ fontSize: '30px' }}>Start a new project</h1>
          <p class="cms-sub" style={{ lineHeight: 1.5 }}>Just the essentials. You'll add the story, gallery and display options next — it stays a draft until you publish it.</p>
        </div>
        <div class="card">
          <Field label="Project title" error={tried ? errs.title : ''}><Text value={title} onInput={setTitle} autoFocus bad={tried && !!errs.title} placeholder="e.g. Orbit Music" /></Field>
          <div class="row">
            <Field label="URL slug" error={(tried || touched) ? errs.slug : ''} hint={touched ? '' : 'auto'}><Text value={sl} onInput={(v) => { setTouched(true); setSlug(slugify(v)); }} prefix="/projects/" mono bad={(tried || touched) && !!errs.slug} /></Field>
            <Field label="Year" error={tried ? errs.year : ''}><Text value={year} onInput={setYear} maxLength={4} bad={tried && !!errs.year} /></Field>
          </div>
          <MediaField label="Cover image" value={cover} onChange={setCover} meta={cover ? undefined : 'Drop a file, browse, or pick from the library · 16:9 works best'} />
          <div class="field">
            <span class="field__label"><span>Start from</span></span>
            <div class="row">
              {([['blank', 'Blank', 'A text block and an empty gallery'], ['template', 'Template', 'A ready-made page layout'], ['copy', 'Copy a project', 'Duplicate its layout & settings']] as const).map(([v, l, dsc]) => (
                <button type="button" class="card" style={{ padding: '12px', gap: '3px', cursor: 'pointer', textAlign: 'left', borderColor: tpl === v ? '#50ECFF' : undefined, background: tpl === v ? '#50ECFF0F' : '#ffffff05' }} onClick={() => setTpl(v)}>
                  <b style={{ fontSize: '13px' }}>{l}</b><span class="small faint">{dsc}</span>
                </button>
              ))}
            </div>
            {tpl === 'template' && (
              <div class="tpl-pick">
                {allTemplates().map((t) => (
                  <button type="button" class={`tpl-pick__item ${tid === t.id ? 'is-on' : ''}`} onClick={() => setTid(t.id)} aria-pressed={tid === t.id}>
                    <span class="tpl-pick__head"><I n={t.icon} s={14} /><b>{t.name}</b><span class="small faint">{t.blocks().length} blocks</span></span>
                    <span class="small faint">{t.desc}</span>
                    <span class="tpl-pick__outline">{outline(t).map((r) => <span title={r.label}><I n={r.icon} s={11} /></span>)}</span>
                  </button>
                ))}
              </div>
            )}
            {tpl === 'copy' && <Select value={src} onChange={setSrc} options={d.projects.map((p) => ({ value: p.slug, label: p.title }))} icon="copy" />}
          </div>
        </div>
        <div class="dialog__actions">
          <a class="btn" href="#/projects">Cancel</a>
          <Btn kind="primary" onClick={create}>Create draft <I n="arrow-right" s={14} /></Btn>
        </div>
      </div>
    </div>
  );
}
