import { useState } from 'preact/hooks';
import { useStore, content, toast } from '../store';
import type { Project } from '../../lib/types';
import { I, Btn, Field, Text, Area, Select, Seg, Toggle, Modal, Pill } from '../ui';
import { TopBar, Header, nav } from '../app';
import { allTemplates, outline, applyTemplate, saveAsTemplate, renameTemplate, deleteTemplate, type TemplateDef } from '../templates';

/** the block outline of a template, drawn as a little page skeleton */
function Skeleton({ t }: { t: TemplateDef }) {
  const rows = outline(t);
  return (
    <div class="tpl__skel" aria-hidden="true">
      <div class="tpl__hero" />
      {rows.map((r) => <div class="tpl__row"><I n={r.icon} s={12} /><span>{r.label}</span></div>)}
    </div>
  );
}

export function TemplatesPage() {
  const s = useStore(content);
  const d = s.draft!;
  const list = allTemplates();
  const [use, setUse] = useState<TemplateDef | null>(null);
  const [save, setSave] = useState(false);
  const [editing, setEditing] = useState<TemplateDef | null>(null);
  const mine = list.filter((t) => !t.builtIn).length;
  return (
    <div class="cms-page">
      <TopBar crumbs={[['Content'], ['Templates']]} />
      <Header title="Templates" sub={`Ready-made page layouts for project pages · ${list.length - mine} built in${mine ? `, ${mine} of yours` : ''}. Start a new project from one, or add one to an existing page.`}>
        <Btn icon="bookmark-plus" onClick={() => setSave(true)} disabled={!d.projects.length}>Save a project as template</Btn>
        <Btn kind="primary" icon="plus" onClick={() => nav('/projects/new')}>New project</Btn>
      </Header>
      <div class="tpl-grid">
        {list.map((t) => (
          <div class="tpl card" key={t.id}>
            <Skeleton t={t} />
            <div class="tpl__body">
              <div class="tpl__head">
                <I n={t.icon} s={16} />
                <b>{t.name}</b>
                <Pill kind={t.builtIn ? 'dim' : 'accent'}>{t.builtIn ? 'Built in' : 'Yours'}</Pill>
              </div>
              <p class="small faint" style={{ margin: 0, lineHeight: 1.5 }}>{t.desc || 'No description'}</p>
              <span class="small faint">{t.blocks().length} blocks</span>
            </div>
            <div class="tpl__actions">
              <Btn kind="primary" sm icon="file-plus" onClick={() => nav(`/projects/new/${t.id}`)}>New project</Btn>
              <Btn sm icon="layout-template" onClick={() => setUse(t)} disabled={!d.projects.length}>Add to a project…</Btn>
              {!t.builtIn && <Btn sm kind="ghost" icon="pencil" title="Rename or delete" aria-label={`Edit ${t.name}`} onClick={() => setEditing(t)} />}
            </div>
          </div>
        ))}
      </div>
      {use && <ApplyTemplateDialog t={use} onClose={() => setUse(null)} />}
      {save && <SaveTemplateDialog onClose={() => setSave(false)} />}
      {editing && <EditTemplateDialog t={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** add a template's blocks to a project (after its blocks, or replacing them) */
export function ApplyTemplateDialog({ t, slug, onClose }: { t?: TemplateDef; slug?: string; onClose: () => void }) {
  const s = useStore(content);
  const d = s.draft!;
  const list = allTemplates();
  const [tid, setTid] = useState(t?.id ?? list[0].id);
  const [target, setTarget] = useState(slug ?? d.projects[0]?.slug ?? '');
  const [mode, setMode] = useState<'append' | 'replace'>('append');
  const tpl = list.find((x) => x.id === tid)!;
  const proj = d.projects.find((p) => p.slug === target);
  const go = () => {
    if (!proj) return;
    applyTemplate(proj.slug, tpl, mode);
    toast(mode === 'replace' ? `“${proj.title}” now uses the ${tpl.name} layout.` : `Added the ${tpl.name} blocks to “${proj.title}”.`);
    onClose();
    if (!slug) nav(`/projects/${proj.slug}/content`);
  };
  return (
    <Modal onClose={onClose}>
      <h2>{t ? `Use “${t.name}”` : 'Insert a template'}</h2>
      {!t && <Field label="Template"><Select value={tid} onChange={setTid} options={list.map((x) => ({ value: x.id, label: `${x.name}${x.builtIn ? '' : ' (yours)'}` }))} icon="layout-template" /></Field>}
      {!slug && <Field label="Project"><Select value={target} onChange={setTarget} options={d.projects.map((p) => ({ value: p.slug, label: p.title }))} icon="layers" /></Field>}
      <Field label="How">
        <Seg value={mode} onChange={setMode} options={[{ value: 'append', label: 'Add after the current blocks' }, { value: 'replace', label: 'Replace the page' }]} />
      </Field>
      <p>{mode === 'replace'
        ? `The ${proj?.blocks.length ?? 0} current block${proj?.blocks.length === 1 ? '' : 's'} are replaced by ${tpl.blocks().length} new ones (undo with ⌘Z). The title, cover, tags and settings stay.`
        : `${tpl.blocks().length} blocks are added at the end of the page, filled with placeholder text and empty image slots to replace.`}</p>
      <div class="dialog__actions">
        <Btn onClick={onClose}>Cancel</Btn>
        <Btn kind={mode === 'replace' ? 'danger' : 'primary'} onClick={go} disabled={!proj}>{mode === 'replace' ? 'Replace page' : 'Add blocks'}</Btn>
      </div>
    </Modal>
  );
}

/** save one project's page (its blocks and hero style) as a reusable template */
export function SaveTemplateDialog({ project, onClose }: { project?: Project; onClose: () => void }) {
  const s = useStore(content);
  const d = s.draft!;
  const [slug, setSlug] = useState(project?.slug ?? d.projects[0]?.slug ?? '');
  const p = d.projects.find((x) => x.slug === slug);
  const [name, setName] = useState(project ? `${project.title} layout` : '');
  const [desc, setDesc] = useState('');
  const [keep, setKeep] = useState(false);
  const [tried, setTried] = useState(false);
  const taken = allTemplates().some((t) => t.name.toLowerCase() === name.trim().toLowerCase());
  const err = !name.trim() ? 'Give the template a name.' : taken ? 'A template with this name already exists.' : '';
  const go = () => {
    setTried(true);
    if (err || !p) return;
    saveAsTemplate(p, name, desc, keep);
    toast(`Saved “${name.trim()}” as a template. Publish to keep it for good.`);
    onClose();
  };
  return (
    <Modal onClose={onClose}>
      <h2>Save as template</h2>
      <p>The page's blocks and hero style become a template you can start new projects from. It's saved with your content, so it's published like any other change.</p>
      {!project && <Field label="Project"><Select value={slug} onChange={(v) => { setSlug(v); if (!name) setName(`${d.projects.find((x) => x.slug === v)?.title ?? ''} layout`); }} options={d.projects.map((x) => ({ value: x.slug, label: x.title }))} icon="layers" /></Field>}
      <Field label="Name" error={tried ? err : ''}><Text value={name} onInput={setName} autoFocus bad={tried && !!err} placeholder="e.g. Discord bot case study" /></Field>
      <Field label="Description"><Area value={desc} onInput={setDesc} rows={2} placeholder="When to use it (optional)" /></Field>
      <Toggle on={keep} onChange={setKeep} label="Keep the images and videos" desc={keep ? 'The template reuses this project\'s media' : 'Media slots are left empty, text stays as placeholder to rewrite'} />
      <div class="dialog__actions">
        <Btn onClick={onClose}>Cancel</Btn>
        <Btn kind="primary" icon="bookmark-plus" onClick={go}>Save template</Btn>
      </div>
    </Modal>
  );
}

function EditTemplateDialog({ t, onClose }: { t: TemplateDef; onClose: () => void }) {
  const [name, setName] = useState(t.name);
  const [desc, setDesc] = useState(t.desc);
  const [confirm, setConfirm] = useState(false);
  return (
    <Modal onClose={onClose}>
      <h2>Edit template</h2>
      <Field label="Name"><Text value={name} onInput={setName} autoFocus /></Field>
      <Field label="Description"><Area value={desc} onInput={setDesc} rows={2} /></Field>
      <div class="dialog__actions">
        {confirm
          ? <Btn kind="danger" class="grow" icon="trash-2" onClick={() => { deleteTemplate(t.id); toast(`Deleted “${t.name}”.`); onClose(); }}>Really delete</Btn>
          : <Btn kind="ghost" class="grow" icon="trash-2" onClick={() => setConfirm(true)}>Delete</Btn>}
        <Btn onClick={onClose}>Cancel</Btn>
        <Btn kind="primary" disabled={!name.trim()} onClick={() => { renameTemplate(t.id, name, desc); onClose(); }}>Save</Btn>
      </div>
    </Modal>
  );
}
