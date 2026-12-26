import { Still, useStill } from '../stills';
import { useEffect, useState } from 'preact/hooks';
import { useStore, content, inBlocks, state, usageOf, replaceEverywhere, discardUpload, edit, toast, resolveMedia, emit, MEDIA_DIR } from '../store';
import { I, Btn, Field, Text, FocusGrid, Seg, allMedia, fileName, isVid, isHtml, thumb, uploadMany, useDrop, Note } from '../ui';
import { TopBar, Header } from '../app';

type Filter = 'all' | 'covers' | 'galleries' | 'site' | 'unused' | 'new';

let kinds: { d: unknown; ups: unknown; of: Map<string, Filter[]> } | null = null;
function kindOf(u: string): Filter[] {
  if (!kinds || kinds.d !== state.draft || kinds.ups !== state.uploads) kinds = { d: state.draft, ups: state.uploads, of: new Map() };
  let k = kinds.of.get(u);
  if (!k) kinds.of.set(u, (k = findKind(u)));
  return k;
}
function findKind(u: string): Filter[] {
  const d = state.draft!;
  const k: Filter[] = [];
  if (d.projects.some((p) => p.cover === u)) k.push('covers');
  if (inBlocks(u)) k.push('galleries');
  const s = d.site;
  if ([s.home.aboutImage, s.home.projectsCover, s.about.photo, s.meta.shareImage, s.meta.favicon, s.about.resume, ...s.home.mockups].includes(u)) k.push('site');
  if (!usageOf(u).length) k.push('unused');
  if (state.uploads[u]) k.push('new');
  return k;
}
const badge = (u: string) => {
  const k = kindOf(u);
  if (state.uploads[u]) return { t: 'New', c: 'asset__badge--new' };
  if (k.includes('unused')) return { t: 'Unused', c: 'asset__badge--warn' };
  if (k.includes('covers')) return { t: 'Cover', c: '' };
  if (k.includes('galleries')) return { t: 'Page', c: '' };
  return { t: 'Site', c: '' };
};

export function MediaPage() {
  const s = useStore(content);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const all = allMedia();
  const [sel, setSel] = useState<string>(all[0] ?? '');
  const list = all.filter((u) => filter === 'all' || kindOf(u).includes(filter)).filter((u) => fileName(u).toLowerCase().includes(q.toLowerCase()));
  const count = (f: Filter) => (f === 'all' ? all.length : all.filter((u) => kindOf(u).includes(f)).length);
  const upload = async (files: File[]) => {
    const html = files.filter((f) => /\.html?$/i.test(f.name)), rest = files.filter((f) => !html.includes(f));
    const urls = [...(rest.length ? await uploadMany(rest, 'any') : []), ...(html.length ? await uploadMany(html, 'html') : [])];
    if (urls[0]) setSel(urls[0]);
  };
  const d = useDrop(upload);
  const pick = () => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.accept = 'image/*,video/mp4,video/webm,application/pdf,.html,.htm,text/html'; i.onchange = () => upload(Array.from(i.files ?? [])); i.click(); };
  useEffect(() => { if (sel && !all.includes(sel)) setSel(list[0] ?? ''); }, [all]);
  return (
    <div class="cms-page" style={{ height: '100%', minHeight: 0 }}>
      <TopBar crumbs={[['Content'], ['Media library']]} />
      <Header title="Media library" sub="Every image on the site. Replace one and it updates everywhere it's used.">
        <Btn kind="primary" icon="upload" onClick={pick}>Upload files</Btn>
      </Header>
      <div class="filters">
        {([['all', 'All'], ['covers', 'Project covers'], ['galleries', 'Page blocks'], ['site', 'Site images'], ['unused', 'Unused'], ['new', 'Not published yet']] as const).map(([f, l]) => (
          <button type="button" class={`fchip ${filter === f ? 'is-on' : ''}`} onClick={() => setFilter(f)}>{l} {count(f)}</button>
        ))}
        <span class="grow" />
        <div class="search"><I n="search" s={14} /><input placeholder="Search files" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} /></div>
      </div>
      <div class="row" style={{ flex: 1, minHeight: 0, alignItems: 'stretch', gap: '24px' }}>
        <div class="col" style={{ overflowY: 'auto', minHeight: 0, paddingRight: '4px' }} {...d.props}>
          <div class="asset-grid">
            {list.map((u) => {
              const b = badge(u);
              return (
                <button key={u} type="button" class={`asset ${sel === u ? 'is-sel' : ''}`} onClick={() => setSel(u)}>
                  <span class="asset__img" style={{ backgroundImage: isVid(u) || /\.pdf/i.test(u) || isHtml(u) ? undefined : `url("${thumb(u, 400)}")` }}>
                    {isVid(u) && <Still url={u} />}
                    {/\.pdf/i.test(u) && <span style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}><I n="file-text" s={28} /></span>}
                    {isHtml(u) && <span style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}><I n="file-code" s={28} /></span>}
                    <span class={`asset__badge ${b.c}`}>{b.t}</span>
                  </span>
                  <span class="asset__name">{fileName(u)}</span>
                </button>
              );
            })}
          </div>
          {!list.length && <div class="empty">No files match.</div>}
          <div class={`dropzone ${d.over ? 'is-drop' : ''}`} onClick={pick} role="button" tabIndex={0}>
            <I n="upload" s={20} /><b>Drag files here to upload</b><span class="small">JPG, PNG and AVIF are converted to WebP and resized for the site. GIF, SVG, MP4 and PDF are kept as they are.</span>
          </div>
        </div>
        {sel ? <Details url={sel} onReplaced={setSel} /> : <div class="card" style={{ width: '330px', flex: 'none' }}><div class="empty">Select a file to see where it's used.</div></div>}
      </div>
    </div>
  );
}

function Details({ url, onReplaced }: { url: string; onReplaced: (u: string) => void }) {
  const s = useStore(content);
  const [dims, setDims] = useState('');
  const up = s.uploads[url];
  const repo = s.repoMedia.find((m) => m.url === url);
  const uses = usageOf(url);
  const meta = s.draft!.site.media[url] ?? {};
  const local = url.startsWith('/media/');
  const ext = (fileName(url).split('.').pop() || '').toUpperCase();
  useEffect(() => {
    setDims('');
    if (isVid(url) || /\.pdf/i.test(url) || isHtml(url)) return;
    const im = new Image();
    im.onload = () => setDims(`${im.naturalWidth}×${im.naturalHeight}`);
    im.src = thumb(url, 2400);
  }, [url]);
  const setMeta = (k: 'alt' | 'focus', v: string) => edit((d) => {
    d.site.media[url] = { ...(d.site.media[url] ?? {}), [k]: v };
    if (k === 'focus') {
      if (d.site.home.aboutImage === url) d.site.home.aboutFocus = v;
      d.projects.forEach((p) => { if (p.cover === url) p.coverFocus = v; });
    }
  }, `media.${url}.${k}`);
  const replace = () => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = isVid(url) ? 'video/mp4,video/webm' : /\.pdf/i.test(url) ? 'application/pdf' : isHtml(url) ? '.html,.htm,text/html' : 'image/*';
    i.onchange = async () => {
      const f = i.files?.[0];
      if (!f) return;
      const [nu] = await uploadMany([f], isVid(url) ? 'video' : /\.pdf/i.test(url) ? 'pdf' : isHtml(url) ? 'html' : 'image');
      if (!nu) return;
      replaceEverywhere(url, nu);
      toast(`Replaced in ${uses.length} place${uses.length === 1 ? '' : 's'}. Publish to update the site.`);
      onReplaced(nu);
    };
    i.click();
  };
  const remove = () => {
    if (uses.length) return;
    if (up) { discardUpload(url); toast('Removed the unpublished upload.'); return; }
    if (repo && confirm(`Delete ${fileName(url)} from the media library? It's removed from the repository when you publish.`)) {
      state.deletions = [...state.deletions, repo.path];
      emit();
      import('../store').then((m) => m.saveNow());
      toast('File will be deleted when you publish.', 'ok', { label: 'Undo', run: () => { state.deletions = state.deletions.filter((p) => p !== repo.path); emit(); } });
    }
  };
  const size = up?.size ?? repo?.size;
  const pic = useStill(isVid(url) ? url : ''); // the file itself only loads if you press play
  return (
    <div class="card" style={{ width: '330px', flex: 'none', overflowY: 'auto' }}>
      <div class="row" style={{ alignItems: 'center', flex: 'none' }}><b class="ellipsis grow" style={{ fontSize: '14px' }} title={fileName(url)}>{fileName(url)}</b></div>
      <div style={{ height: '180px', borderRadius: '10px', background: `#ffffff0f ${isVid(url) ? '' : `url("${thumb(url, 800)}")`} center / ${/\.svg/i.test(url) ? 'contain' : 'cover'} no-repeat`, flex: 'none', position: 'relative', overflow: 'hidden' }}>
        {isVid(url) && <video key={url} src={resolveMedia(url)} poster={pic || undefined} preload="none" muted controls style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
        {/\.pdf/i.test(url) && <span style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}><I n="file-text" s={40} /></span>}
        {isHtml(url) && <span style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}><I n="file-code" s={40} /></span>}
      </div>
      <div class="row" style={{ gap: '8px', flex: 'none' }}>
        {[['SIZE', dims || '—'], ['FILE', size ? `${(size / 1024).toFixed(0)} KB` : local ? '—' : 'External'], ['TYPE', ext.slice(0, 5) || '—']].map(([k, v]) => (
          <div style={{ padding: '8px 10px', borderRadius: '8px', background: '#ffffff06', display: 'flex', flexDirection: 'column', gap: '3px' }}><span class="mono" style={{ fontSize: '9px', letterSpacing: '1px', color: '#ffffff4d' }}>{k}</span><span style={{ fontSize: '12px' }}>{v}</span></div>
        ))}
      </div>
      {up && <Note>Not published yet — it goes live with your next publish.</Note>}
      <div class="col" style={{ gap: '8px' }}>
        <span class="field__label"><span>{uses.length ? `Used in ${uses.length} place${uses.length === 1 ? '' : 's'}` : 'Not used anywhere'}</span></span>
        {uses.map((u) => (
          <a class="mfield" href={u.href} style={{ textDecoration: 'none', padding: '8px 10px' }}><I n="link" s={14} /><span class="grow small">{u.label}</span><I n="arrow-up-right" s={13} /></a>
        ))}
      </div>
      {!/\.pdf/i.test(url) && !isHtml(url) && <Field label="Alt text" hint={meta.alt ? '' : 'recommended'} hintKind="warn"><Text value={meta.alt ?? ''} onInput={(v) => setMeta('alt', v)} placeholder="Describe the image for screen readers" /></Field>}
      {!isVid(url) && !/\.pdf/i.test(url) && !isHtml(url) && (
        <div class="toggle-row"><div><b>Crop focus</b><span>Applied where this image is a cover or the About card</span></div><FocusGrid value={meta.focus ?? '50% 50%'} onChange={(v) => setMeta('focus', v)} /></div>
      )}
      <div class="col mt-auto" style={{ gap: '8px' }}>
        <Btn kind="primary" icon="replace" block onClick={replace}>Replace everywhere</Btn>
        <div class="row" style={{ gap: '8px' }}>
          <a class="btn" href={resolveMedia(url)} download={fileName(url)} target="_blank" rel="noopener"><I n="download" s={15} />Download</a>
          <Btn kind="danger" icon="trash-2" disabled={!!uses.length || (!up && !repo)} onClick={remove}>Delete</Btn>
        </div>
        <span class="small faint">{uses.length ? 'In use — replace it or remove it from those places before deleting.' : !up && !repo ? 'External image — remove it where it is used instead.' : 'Unused — safe to delete.'}</span>
      </div>
    </div>
  );
}
export { MEDIA_DIR, Seg };
