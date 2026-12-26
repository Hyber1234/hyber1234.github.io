import { useEffect, useState } from 'preact/hooks';
import { useStore, content, edit, switchBranch, signOut, setPref, gh, errText, toast, changes } from '../store';
import type { Site } from '../../lib/types';
import { I, Btn, Card, Field, Text, Area, MediaField, Toggle, Select, thumb } from '../ui';
import { TopBar, Header } from '../app';

export function SettingsPage() {
  const s = useStore(content);
  const m = s.draft!.site.meta;
  const set = <K extends keyof Site['meta']>(k: K, v: Site['meta'][K]) => edit((d) => { d.site.meta[k] = v; }, `meta.${String(k)}`);
  const [repo, setRepo] = useState(s.session!.repo);
  const [branch, setBranch] = useState(s.session!.branch);
  const [branches, setBranches] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { gh().branches().then((b) => setBranches(b.map((x) => x.name))).catch(() => {}); }, [s.session?.repo]);
  const urlBad = !/^https:\/\/[^\s/]+\.[^\s/]+\/?$/.test(m.url);
  const change = async () => {
    if (changes().length && !confirm('Switching loads the content of that branch. Your unpublished changes stay saved for this branch. Continue?')) return;
    setBusy(true);
    try { await switchBranch(repo.trim(), branch.trim()); toast(`Now editing ${repo} · ${branch}.`); } catch (e) { toast(errText(e), 'err'); }
    setBusy(false);
  };
  return (
    <div class="cms-page">
      <TopBar crumbs={[['Site'], ['Settings']]} site="/" />
      <Header title="Settings" sub="Site details, sharing, the GitHub connection and your login." />
      <div class="row" style={{ alignItems: 'flex-start', gap: '24px' }}>
        <div class="col">
          <Card title="Site details" sub="Used in the browser tab, search results and link previews">
            <Field label="Site title" hint={`${m.title.length} / 60`} hintKind={m.title.length > 60 ? 'warn' : 'ok'} error={!m.title.trim() ? 'The site needs a title.' : ''}><Text value={m.title} onInput={(v) => set('title', v)} bad={!m.title.trim()} /></Field>
            <Field label="Description" hint={`${m.description.length} / 160`} hintKind={m.description.length > 160 ? 'warn' : 'ok'}><Area value={m.description} onInput={(v) => set('description', v)} rows={3} /></Field>
            <div class="row" style={{ alignItems: 'flex-start' }}>
              <div class="col" style={{ width: '240px', flex: 'none', gap: '8px' }}>
                <span class="field__label"><span>Share image</span></span>
                <div style={{ height: '120px', borderRadius: '9px', background: `#ffffff0f url("${thumb(m.shareImage, 600)}") center / cover`, border: '1px solid #ffffff14' }} />
                <MediaField value={m.shareImage} onChange={(v) => set('shareImage', v)} />
              </div>
              <div class="col">
                <div class="field"><span class="field__label"><span>Favicon</span></span>
                  <MediaField value={m.favicon} onChange={(v) => set('favicon', v || '/favicon.svg')} allowClear={false} meta="SVG or a 512×512 PNG" />
                </div>
                <Field label="Site address" error={urlBad ? 'Use the full https:// address without a path.' : ''} hint="for share links"><Text value={m.url} onInput={(v) => set('url', v.trim())} mono icon="globe" bad={urlBad} /></Field>
              </div>
            </div>
          </Card>
          <Card title="Editor">
            <Toggle on={s.prefs.optimise} onChange={(v) => setPref('optimise', v)} label="Optimise images on upload" desc="Converts JPG/PNG to WebP and resizes to max 2400 px" />
            <Toggle on={s.prefs.warnLeave} onChange={(v) => setPref('warnLeave', v)} label="Warn before leaving with unpublished changes" />
          </Card>
        </div>
        <div class="col" style={{ width: '440px', flex: 'none' }}>
          <Card title="GitHub connection" sub="Publishing commits your changes to this repo; GitHub Pages rebuilds the site">
            <div class="mfield" style={{ background: '#46f08c0a', borderColor: '#46f08c33', padding: '12px' }}>
              <I n="brand-github" s={18} />
              <span class="mfield__text"><span class="mfield__name">{s.session?.repo}</span><span class="mfield__meta" style={{ color: '#46F08C' }}>Connected · branch {s.session?.branch}</span></span>
              <a class="link-btn" href={`https://github.com/${s.session?.repo}`} target="_blank" rel="noopener">Open</a>
            </div>
            <div class="row">
              <Field label="Repository"><Text value={repo} onInput={setRepo} mono /></Field>
              <Field label="Branch">{branches.length && repo === s.session?.repo ? <Select value={branch} onChange={setBranch} options={branches.map((b) => ({ value: b, label: b }))} icon="git-branch" /> : <Text value={branch} onInput={setBranch} mono />}</Field>
            </div>
            <Btn icon="refresh-cw" busy={busy} disabled={repo === s.session?.repo && branch === s.session?.branch} onClick={change}>Switch repository / branch</Btn>
            <span class="small faint">Only <b>main</b> deploys to the live site; other branches are useful for trying things out.</span>
          </Card>
          <Card title="Login">
            <div class="mfield" style={{ padding: '10px' }}>
              {s.session?.avatar && <img src={s.session.avatar} alt="" style={{ width: '36px', height: '36px', borderRadius: '50%' }} />}
              <span class="mfield__text"><span style={{ fontSize: '13px', fontWeight: 600 }}>{s.session?.name}</span><span class="mfield__meta">@{s.session?.login} · signed in with a GitHub access token</span></span>
            </div>
            <a class="btn" href="https://github.com/settings/personal-access-tokens" target="_blank" rel="noopener"><I n="key-round" s={15} />Manage tokens on GitHub</a>
            <div class="row">
              <Btn icon="log-out" onClick={() => { if (!changes().length || confirm('Sign out? Unpublished changes stay saved in this browser.')) signOut(); }}>Sign out</Btn>
              <Btn kind="danger" icon="trash-2" onClick={() => { if (confirm('Sign out and discard all unpublished changes in this browser?')) signOut(true); }}>Sign out & discard draft</Btn>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
