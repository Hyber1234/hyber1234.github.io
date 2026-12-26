/** How much space everything takes: the live site, the GitHub repository and this browser. */
import { useEffect, useState } from 'preact/hooks';
import { useStore, content, state, usageOf, loadStorage, isRef, type StoredFile } from '../store';
import { I, Btn, Card, Note, ago, isVid, isHtml, fileName } from '../ui';
import { TopBar, Header } from '../app';

const MB = 1024 * 1024, GB = 1024 * MB;
/** GitHub Pages: a published site may be at most 1 GB */
const SITE_MAX = GB;
/** GitHub: repositories ideally under 1 GB, strongly recommended under 5 GB */
const REPO_IDEAL = GB, REPO_MAX = 5 * GB;
/** browsers give localStorage about 5 million characters per site */
const LOCAL_MAX = 5 * 1024 * 1024;

export const size = (b: number) => (b >= GB ? `${+(b / GB).toFixed(2)} GB` : b >= 100 * MB ? `${Math.round(b / MB)} MB` : b >= MB ? `${+(b / MB).toFixed(1)} MB` : b > 0 ? `${Math.max(1, Math.round(b / 1024))} KB` : '0 KB');
const pct = (a: number, max: number) => { const p = (a / max) * 100; return p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`; };
const tone = (r: number) => (r > 0.9 ? 'var(--bad)' : r > 0.7 ? 'var(--warn)' : 'var(--accent)');
const sum = (l: { size: number }[]) => l.reduce((a, f) => a + f.size, 0);

/** site files after the next publish: what's in the repository, minus deletions, plus new uploads */
function siteFiles(): StoredFile[] {
  const s = state.storage;
  if (!s) return [];
  return s.files.filter((f) => f.path.startsWith('public/') && !state.deletions.includes(f.path))
    .concat(Object.values(state.uploads).filter((u) => !isRef(u.url)).map((u) => ({ path: u.path, size: u.size, sha: u.path })));
}
/** pages, scripts, fonts and resized images the build adds on top of the uploaded files */
const builtExtra = () => { const s = state.storage; return s?.built ? Math.max(0, s.built - sum(s.files.filter((f) => f.path.startsWith('public/')))) : 0; };

function Meter({ parts, max }: { parts: { c: string; v: number; t: string }[]; max: number }) {
  const all = parts.reduce((a, p) => a + p.v, 0);
  return <div class="stbar" role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(all, max)} aria-label="Storage used">{parts.filter((p) => p.v > 0).map((p) => <i title={`${p.t}: ${size(p.v)}`} style={{ '--c': p.c, width: `${(p.v / Math.max(max, all)) * 100}%` } as Record<string, string>} />)}</div>;
}
function Num({ used, max, left }: { used: number; max: number; left?: string }) {
  return <div class="stnum"><b>{size(used)}</b><span>of {size(max)} · {pct(used, max)} used</span><em style={{ color: tone(used / max) }}>{left ?? (used < max ? `${size(max - used)} left` : `${size(used - max)} over`)}</em></div>;
}

/** the small meter at the bottom of the sidebar */
export function StorageMeter() {
  const s = useStore((x) => [...content(x), x.storage]);
  if (!s.storage?.files.length) return null;
  const used = sum(siteFiles()) + builtExtra();
  return (
    <a class="stmini" href="#/storage" title="See what takes up space">
      <span><b>Storage</b>{size(used)} of 1 GB</span>
      <div class="stbar stbar--sm"><i style={{ '--c': tone(used / SITE_MAX), width: `${Math.min(100, (used / SITE_MAX) * 100)}%` } as Record<string, string>} /></div>
    </a>
  );
}

export function StoragePage() {
  const s = useStore((x) => [...content(x), x.storage]);
  const [busy, setBusy] = useState(false);
  const [browser, setBrowser] = useState<{ usage: number; quota: number } | null>(null);
  const [all, setAll] = useState(false);
  const refresh = async () => { setBusy(true); await loadStorage(); setBusy(false); };
  useEffect(() => { refresh(); }, []);
  useEffect(() => { navigator.storage?.estimate?.().then((e) => setBrowser({ usage: e.usage ?? 0, quota: e.quota ?? 0 })).catch(() => {}); }, [s.uploads]);
  const st = s.storage;
  const head = (
    <>
      <TopBar crumbs={[['Site'], ['Storage']]} />
      <Header title="Storage" sub="What takes up space, and how much is left."><Btn icon="refresh-cw" busy={busy} onClick={refresh}>Refresh</Btn></Header>
    </>
  );
  if (!st?.files.length) return <div class="cms-page">{head}{st?.error ? <Note kind="bad">{st.error}</Note> : <div class="empty"><span class="spin" />Adding everything up…</div>}</div>;

  const files = siteFiles(), extra = builtExtra();
  const kind = (f: StoredFile) => (f.path.startsWith('public/media/lab/') ? 'lab' : !f.path.startsWith('public/media/') ? 'code' : isVid(f.path) ? 'video' : isHtml(f.path) ? 'html' : 'image');
  const of = (k: string) => sum(files.filter((f) => kind(f) === k));
  const parts = [
    { t: 'Videos', c: '#50ecff', v: of('video') },
    { t: 'HTML prototypes', c: '#b77dff', v: of('html') },
    { t: 'Images', c: '#46f08c', v: of('image') },
    { t: 'Lab', c: '#ffb547', v: of('lab') },
    { t: 'Pages, fonts and resized images', c: '#8a94a6', v: of('code') + extra },
  ];
  const used = parts.reduce((a, p) => a + p.v, 0);
  const waiting = Object.values(s.uploads).reduce((a, u) => a + u.size, 0);
  const refs = s.draft!.projects.length ? sum(st.files.filter((f) => f.path.startsWith('cms/'))) : 0;

  const url = (f: StoredFile) => f.path.replace(/^public/, '');
  const media = files.filter((f) => /^public\/media\/[^/]+$/.test(f.path));
  const uses = new Map(media.map((f) => [f.path, usageOf(url(f))]));
  const unused = media.filter((f) => !uses.get(f.path)!.length);
  // the same sha = byte for byte the same file
  const seen = new Set<string>(), copies = media.filter((f) => { const d = seen.has(f.sha); seen.add(f.sha); return d; });
  const projects = s.draft!.projects.map((p) => { const j = JSON.stringify({ ...p, notes: 0 }); return { p, size: sum(media.filter((f) => j.includes(`"${url(f)}"`))) }; }).sort((a, b) => b.size - a.size);
  const big = [...media].sort((a, b) => b.size - a.size).slice(0, all ? 60 : 10);

  let local = 0;
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; local += k.length + (localStorage.getItem(k)?.length ?? 0); } } catch { /* blocked */ }

  return (
    <div class="cms-page">
      {head}
      {st.error && <Note kind="warn">Couldn't refresh: {st.error} Showing the last numbers ({ago(st.at)}).</Note>}
      <Card title="Live site" sub="GitHub Pages allows 1 GB for a published site">
        <Num used={used} max={SITE_MAX} />
        <Meter parts={parts} max={SITE_MAX} />
        <div class="stkey">{parts.map((p) => <div class="strow" style={{ '--c': p.c } as Record<string, string>}><i /><span class="ellipsis">{p.t}</span><span>{size(p.v)}</span></div>)}</div>
        {waiting > 0 && <span class="small faint">Includes files waiting to be published.</span>}
        {!st.built && <span class="small faint">The size of the built pages is added after the next deploy.</span>}
      </Card>
      {(unused.length > 0 || copies.length > 0) && (
        <Card title="Can be freed" sub="Delete unused files in the Media library; they leave the site with your next publish">
          <div class="sttable">
            {unused.length > 0 && <div class="strow"><I n="trash-2" s={15} /><span>{unused.length} file{unused.length > 1 ? 's' : ''} not used on any page</span><span>{size(sum(unused))}</span></div>}
            {copies.length > 0 && <div class="strow"><I n="files" s={15} /><span>{copies.length} extra cop{copies.length > 1 ? 'ies' : 'y'} of a file uploaded more than once{copies.some((c) => unused.includes(c)) ? ' (some are also in the line above)' : ''}</span><span>{size(sum(copies))}</span></div>}
          </div>
          <a class="btn" style={{ alignSelf: 'flex-start' }} href="#/media"><I n="image" s={15} />Open Media library</a>
        </Card>
      )}
      <div class="row" style={{ alignItems: 'flex-start', gap: '24px' }}>
        <div class="col">
          <Card title="Largest files">
            <div class="sttable">
              {big.map((f) => { const u = uses.get(f.path)!; return (
                <div class="strow"><I n={isVid(f.path) ? 'film' : isHtml(f.path) ? 'file-code' : 'image'} s={15} /><span class="ellipsis" title={fileName(f.path)}>{fileName(f.path)}</span>{u[0] ? <a class="link-btn ellipsis" style={{ flex: 'none', maxWidth: '45%' }} href={u[0].href}>{u[0].label}{u.length > 1 ? ` +${u.length - 1}` : ''}</a> : <span style={{ color: 'var(--warn)', flex: 'none' }}>Unused</span>}<span>{size(f.size)}</span></div>
              ); })}
            </div>
            {media.length > 10 && <button type="button" class="link-btn" onClick={() => setAll(!all)}>{all ? 'Show fewer' : 'Show more'}</button>}
          </Card>
        </div>
        <div class="col">
          <Card title="By project" sub="A file used in two projects counts in both">
            <div class="sttable">{projects.map(({ p, size: v }) => <div class="strow"><a class="ellipsis" style={{ textDecoration: 'none' }} href={`#/projects/${p.slug}/content`}>{p.title || 'Untitled'}</a><span>{size(v)}</span></div>)}</div>
          </Card>
          <Card title="GitHub repository" sub="Every version ever published, so deleting a file doesn't shrink it">
            <Num used={st.repo} max={REPO_MAX} />
            <Meter parts={[{ t: 'Repository', c: st.repo > REPO_IDEAL ? 'var(--warn)' : 'var(--accent)', v: st.repo }]} max={REPO_MAX} />
            <span class="small faint">GitHub sets no hard limit here. It suggests staying under 1 GB and strongly recommends staying under 5 GB. Planning notes and their pictures take {size(refs)} of it.</span>
          </Card>
          <Card title="This browser" sub="Unpublished work only; publishing empties it">
            <div class="sttable">
              <div class="strow"><I n="pencil" s={15} /><span>Draft text and settings</span><span>{size(local)} of about {size(LOCAL_MAX)}</span></div>
              <div class="strow"><I n="upload" s={15} /><span>Files waiting to be published</span><span>{size(waiting)}{browser?.quota ? ` · ${size(browser.quota - browser.usage)} free` : ''}</span></div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
