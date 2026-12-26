import { useEffect, useState } from 'preact/hooks';
import { useStore, gh, state, edit, errText, toast, changes, SITE_PATH, PROJECTS_PATH } from '../store';
import type { Project } from '../../lib/types';
import { I, Btn, Pill, Modal, ago } from '../ui';
import { TopBar, Header, siteUrl } from '../app';

interface Row { sha: string; msg: string; date: string; author: string; url: string; status: 'live' | 'deployed' | 'building' | 'failed' | 'none'; runUrl?: string }

export function HistoryPage() {
  const s = useStore();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState('');
  const [files, setFiles] = useState<{ sha: string; list: { filename: string; status: string; additions: number; deletions: number }[]; url: string } | null>(null);
  const [busy, setBusy] = useState('');
  const pending = changes().length;
  const load = async () => {
    setErr('');
    try {
      const g = gh();
      const [cs, runs] = await Promise.all([g.commits('src/content', 100), g.runs()]);
      let liveSet = false;
      const out: Row[] = cs.map((c) => {
        const run = runs.find((r) => r.head_sha === c.sha);
        let status: Row['status'] = 'none';
        if (run) status = run.status !== 'completed' ? 'building' : run.conclusion === 'success' ? 'deployed' : 'failed';
        return { sha: c.sha, msg: c.commit.message.split('\n')[0], date: c.commit.author.date, author: c.author?.login ?? c.commit.author.name, url: c.html_url, status, runUrl: run?.html_url };
      });
      // the newest successful deploy is what's live
      for (const r of out) { if (!liveSet && r.status === 'deployed') { r.status = 'live'; liveSet = true; } }
      setRows(out);
    } catch (e) { setErr(errText(e)); setRows([]); }
  };
  useEffect(() => { load(); const t = setInterval(load, 20000); return () => clearInterval(t); }, [s.publish?.phase]);
  const live = rows?.find((r) => r.status === 'live');
  const building = rows?.find((r) => r.status === 'building');
  const month = rows?.filter((r) => new Date(r.date).getMonth() === new Date().getMonth() && new Date(r.date).getFullYear() === new Date().getFullYear()).length ?? 0;
  const showFiles = async (sha: string) => { setBusy(sha); try { const r = await gh().commitFiles(sha); setFiles({ sha, list: r.files, url: r.html_url }); } catch (e) { toast(errText(e), 'err'); } setBusy(''); };
  const restore = async (r: Row) => {
    if (pending && !confirm(`You have ${pending} unpublished change${pending > 1 ? 's' : ''}. Restoring replaces them with the version from ${new Date(r.date).toLocaleString()}. Continue?`)) return;
    setBusy(r.sha);
    try {
      const g = gh();
      const [sf, pf] = await Promise.all([g.getFile(SITE_PATH, r.sha), g.getFile(PROJECTS_PATH, r.sha)]);
      const site = JSON.parse(sf.content), projects = JSON.parse(pf.content);
      site.media ??= {};
      // planning notes aren't part of a published version: they stay as they are
      edit((d) => { const notes = new Map(d.projects.map((p) => [p.slug, p.notes])); d.site = site; d.projects = projects.map((p: Project) => (notes.get(p.slug) ? { ...p, notes: notes.get(p.slug) } : p)); });
      toast('That version is loaded as unpublished changes. Review it, then publish to make it live.', 'ok', { label: 'Undo', run: () => import('../store').then((m) => m.undo()) });
    } catch (e) { toast(`Couldn't restore: ${errText(e)}`, 'err'); }
    setBusy('');
  };
  return (
    <div class="cms-page">
      <TopBar crumbs={[['Site'], ['Publish history']]}>
        <a class="btn" href={`https://github.com/${s.session?.repo}/commits/${s.session?.branch}`} target="_blank" rel="noopener"><I n="brand-github" s={15} />View on GitHub</a>
      </TopBar>
      <Header title="Publish history" sub="Every publish is saved. Restore any version if something goes wrong." />
      <div class="card" style={{ flexDirection: 'row', alignItems: 'center', gap: '16px', background: building ? '#ffb5470a' : live ? '#46f08c0a' : undefined, borderColor: building ? '#ffb54733' : live ? '#46f08c33' : undefined }}>
        <span style={{ width: '36px', height: '36px', borderRadius: '18px', background: building ? '#ffb5471f' : '#46f08c1f', display: 'grid', placeItems: 'center', flex: 'none' }}>{building ? <span class="spin" style={{ color: '#ffb547' }} /> : <span style={{ width: '12px', height: '12px', borderRadius: '50%', background: live ? '#46f08c' : '#ffffff40' }} />}</span>
        <div class="col grow" style={{ gap: '3px' }}>
          <b style={{ fontSize: '15px' }}>{building ? 'Deploying a new version…' : live ? 'Site is live' : rows ? 'No deploy found yet' : 'Checking…'}</b>
          <span class="small muted">{live ? `Last published ${ago(live.date)} · ${siteUrl('/').replace(/^https?:\/\//, '') || location.host}` : s.session?.branch !== 'main' ? `Branch “${s.session?.branch}” doesn't deploy the live site.` : ''}</span>
        </div>
        {[['PUBLISHES', String(rows?.length ?? '—')], ['THIS MONTH', String(month)], ['PENDING', pending ? `${pending} change${pending > 1 ? 's' : ''}` : 'None']].map(([k, v]) => <div class="stat-box"><span>{k}</span><b>{v}</b></div>)}
      </div>
      {err && <div class="note note--bad"><I n="triangle-alert" s={14} /><span>{err}</span></div>}
      <div class="table">
        {!rows && <div class="empty"><span class="spin" />Loading history…</div>}
        {rows?.map((r) => (
          <div class="tr">
            <span style={{ width: '30px', height: '30px', borderRadius: '8px', background: '#ffffff0a', display: 'grid', placeItems: 'center', flex: 'none' }}><I n={r.status === 'failed' ? 'circle-x' : 'git-commit-horizontal'} s={15} /></span>
            <span class="td-main"><b style={{ fontSize: '13px' }}>{r.msg}</b><span style={{ fontFamily: 'inherit', fontSize: '12px' }}>{r.sha.slice(0, 7)} · {r.author}</span></span>
            <span style={{ width: '140px', fontSize: '12px', color: '#ffffff80' }} title={new Date(r.date).toLocaleString()}>{ago(r.date)}</span>
            <span style={{ width: '96px' }}>{r.status === 'live' ? <Pill kind="ok">Live</Pill> : r.status === 'building' ? <Pill kind="warn">Building</Pill> : r.status === 'failed' ? <Pill kind="bad">Failed</Pill> : r.status === 'deployed' ? <Pill kind="dim">Deployed</Pill> : <Pill kind="dim">Saved</Pill>}</span>
            <span style={{ width: '220px', display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
              {r.runUrl && r.status === 'failed' && <a class="btn btn--sm" href={r.runUrl} target="_blank" rel="noopener">Log</a>}
              <Btn sm busy={busy === r.sha && !files} onClick={() => showFiles(r.sha)}>Changes</Btn>
              {r.status !== 'live' && <Btn sm icon="rotate-ccw" disabled={!!busy} onClick={() => restore(r)}>Restore</Btn>}
            </span>
          </div>
        ))}
        {rows && !rows.length && !err && <div class="empty">No publishes yet.</div>}
      </div>
      {files && (
        <Modal onClose={() => setFiles(null)}>
          <h2>Changes in {files.sha.slice(0, 7)}</h2>
          <div class="change-list">
            {files.list.map((f) => (
              <div class="change"><span class="change__icon" style={{ background: '#ffffff0a' }}><I n={f.filename.startsWith('public/media') ? 'image' : 'file-json'} s={14} /></span><span class="change__text"><b class="mono" style={{ fontSize: '12px', fontWeight: 400 }}>{f.filename}</b><span>{f.status} · +{f.additions} −{f.deletions}</span></span></div>
            ))}
          </div>
          <div class="dialog__actions"><a class="btn grow" style={{ marginRight: 'auto' }} href={files.url} target="_blank" rel="noopener"><I n="brand-github" s={15} />Full diff on GitHub</a><Btn kind="primary" onClick={() => setFiles(null)}>Close</Btn></div>
        </Modal>
      )}
    </div>
  );
}
export { state };
