import { useState } from 'preact/hooks';
import { edit, toast, state } from '../store';
import type { Project } from '../../lib/types';
import { Btn, I, Modal, Field, Text } from '../ui';
import { nav } from '../app';

export function DeleteProjectDialog({ project, onClose, after }: { project: Project; onClose: () => void; after?: () => void }) {
  const [v, setV] = useState('');
  const imgs = new Set(JSON.stringify(project).match(/"(\/media\/[^"]+|https:\/\/images\.unsplash\.com[^"]+)"/g) ?? []).size;
  const ok = v.trim() === project.slug;
  return (
    <Modal onClose={onClose}>
      <span class="change__icon" style={{ width: '40px', height: '40px', borderRadius: '12px', background: '#ff5a631f', color: '#ff5a63' }}><I n="trash-2" s={18} /></span>
      <div class="col" style={{ gap: '6px' }}>
        <h2>Delete {project.title}?</h2>
        <p>The project page and its card are removed from the site when you next publish. Its {imgs} image{imgs === 1 ? '' : 's'} stay in the media library.</p>
      </div>
      <Field label={`Type ${project.slug} to confirm`}><Text value={v} onInput={setV} mono bad={!!v && !ok} autoFocus /></Field>
      {project.status === 'published' && (
        <button type="button" class="note" style={{ cursor: 'pointer', textAlign: 'left', border: '1px solid #ffffff14', background: '#ffffff06' }} onClick={() => { edit((d) => { const p = d.projects.find((x) => x.slug === project.slug); if (p) p.status = 'draft'; }); toast(`${project.title} set to Draft — it disappears from the site after you publish.`, 'info'); onClose(); }}>
          <I n="eye-off" s={14} /><span>Just want it off the site? <b style={{ color: '#fff' }}>Set it to Draft instead.</b></span>
        </button>
      )}
      <div class="dialog__actions">
        <Btn onClick={onClose}>Cancel</Btn>
        <Btn kind="danger-solid" icon="trash-2" disabled={!ok} onClick={() => {
          edit((d) => { d.projects = d.projects.filter((p) => p.slug !== project.slug); d.projects.forEach((p) => { if (p.display.next === project.slug) p.display.next = 'auto'; }); });
          toast(`Deleted ${project.title}. Publish to remove it from the site.`, 'ok', { label: 'Undo', run: () => { import('../store').then((m) => m.undo()); } });
          onClose();
          after?.();
          if (location.hash.startsWith(`#/projects/${project.slug}`)) nav('/projects');
        }}>Delete project</Btn>
      </div>
    </Modal>
  );
}

export function duplicateProject(p: Project) {
  const d = state.draft!;
  let slug = `${p.slug}-copy`, n = 2;
  while (d.projects.some((x) => x.slug === slug)) slug = `${p.slug}-copy-${n++}`;
  edit((x) => {
    const i = x.projects.findIndex((q) => q.slug === p.slug);
    const c: Project = JSON.parse(JSON.stringify(p));
    c.slug = slug; c.title = `${p.title} (copy)`; c.status = 'draft'; c.homeCover = false; c.updated = new Date().toISOString();
    c.blocks.forEach((b) => { b.id = newId(); });
    x.projects.splice(i + 1, 0, c);
  });
  toast(`Duplicated as “${p.title} (copy)” — saved as a draft.`);
  return slug;
}
export const newId = () => 'b' + Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 6);
