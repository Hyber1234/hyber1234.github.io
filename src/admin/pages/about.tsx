import { useState } from 'preact/hooks';
import { useStore, content, edit } from '../store';
import type { Site } from '../../lib/types';
import { I, Btn, Card, Field, Text, Area, MediaField, TagInput, FocusGrid, thumb } from '../ui';
import { TopBar, Header } from '../app';

export function AboutPage() {
  const s = useStore(content);
  const a = s.draft!.site.about;
  const set = <K extends keyof Site['about']>(k: K, v: Site['about'][K]) => edit((d) => { d.site.about[k] = v; }, `about.${String(k)}`);
  const [drag, setDrag] = useState(-1);
  const focus = s.draft!.site.media[a.photo]?.focus ?? s.draft!.site.home.aboutFocus;
  return (
    <div class="cms-page">
      <TopBar crumbs={[['Content'], ['About']]} site="/#about" />
      <Header title="About" sub="The About panel: portrait, intro, quick facts, skills and résumé." />
      <div class="row" style={{ alignItems: 'flex-start', gap: '24px' }}>
        <div class="col">
          <Card title="Intro">
            <div class="row" style={{ alignItems: 'flex-start' }}>
              <div class="col" style={{ width: '170px', flex: 'none', gap: '8px' }}>
                <span class="field__label"><span>Portrait</span></span>
                <div style={{ height: '200px', borderRadius: '10px', background: '#ffffff0f', overflow: 'hidden' }}>{a.photo && <img src={thumb(a.photo, 600)} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: focus }} />}</div>
                <MediaField value={a.photo} onChange={(v) => set('photo', v)} allowClear={false} />
                <div class="toggle-row"><div><b>Crop focus</b></div><FocusGrid value={focus} onChange={(v) => edit((d) => { d.site.media[a.photo] = { ...(d.site.media[a.photo] ?? {}), focus: v }; })} /></div>
              </div>
              <div class="col">
                <div class="row"><Field label="Greeting"><Text value={a.intro} onInput={(v) => set('intro', v)} /></Field><Field label="Name" hint="accent colour"><Text value={a.name} onInput={(v) => set('name', v)} /></Field></div>
                <Field label="Lead" hint={`${a.lead.length} chars`}><Area value={a.lead} onInput={(v) => set('lead', v)} rows={4} /></Field>
                <Field label="Body"><Area value={a.body} onInput={(v) => set('body', v)} rows={5} /></Field>
              </div>
            </div>
          </Card>
          <Card title="Quick facts" sub="Shown as a small grid under the intro · drag to reorder" right={<button type="button" class="link-btn" onClick={() => set('facts', [...a.facts, { label: 'Label', value: 'Value' }])}><I n="plus" s={14} />Add fact</button>}>
            {a.facts.map((f, i) => (
              <div class="row" style={{ alignItems: 'center', gap: '10px' }} draggable onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (drag < 0 || drag === i) return; const n = [...a.facts]; const [m] = n.splice(drag, 1); n.splice(i, 0, m); set('facts', n); setDrag(-1); }}>
                <span style={{ flex: 'none', color: '#ffffff33', cursor: 'grab', display: 'grid' }}><I n="grip-vertical" s={14} /></span>
                <span style={{ flex: '0 0 180px' }}><Text value={f.label} onInput={(v) => set('facts', a.facts.map((x, k) => (k === i ? { ...x, label: v } : x)))} /></span>
                <Text value={f.value} onInput={(v) => set('facts', a.facts.map((x, k) => (k === i ? { ...x, value: v } : x)))} />
                <Btn kind="ghost" sm icon="trash-2" aria-label="Remove fact" onClick={() => set('facts', a.facts.filter((_, k) => k !== i))} style={{ flex: 'none' }} />
              </div>
            ))}
            {!a.facts.length && <span class="small faint">No facts — the grid is hidden.</span>}
          </Card>
        </div>
        <div class="col" style={{ width: '400px', flex: 'none' }}>
          <Card title="Skills" sub="Each tag plays a xylophone note on hover"><TagInput value={a.skills} onChange={(v) => set('skills', v)} placeholder="Add a skill and press Enter" /></Card>
          <Card title="Résumé" sub="Downloaded from the About panel">
            <MediaField value={a.resume} onChange={(v) => set('resume', v)} kind="pdf" meta={a.resume ? (a.resume === '/resume.pdf' ? 'Placeholder file — upload your real résumé' : 'PDF') : 'No résumé — the button is hidden'} />
            <Field label="Button label"><Text value={a.resumeLabel} onInput={(v) => set('resumeLabel', v)} /></Field>
          </Card>
          <Card title="Contact button"><Field label="Label"><Text value={a.contactLabel} onInput={(v) => set('contactLabel', v)} icon="mail" /></Field><span class="small faint">Opens an email to {s.draft!.site.contact.email} — <a class="link-btn" href="#/socials">change address</a></span></Card>
        </div>
      </div>
    </div>
  );
}
