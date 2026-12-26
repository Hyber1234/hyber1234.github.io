/** Settings panel (inspector) for every page-builder block. */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Block, QuoteBlock, QuoteLook } from '../lib/types';
import { QUOTE_FONTS, QUOTE_LIMITS, quoteDefaults } from '../lib/quote';
import { isShared, phoneQuoteDefaults, setPhone } from '../lib/phone';
import { state, updateBlock, resolveMedia } from './store';
import { I, Field, Text, Area, Seg, SegField, Toggle, Slider, MediaField, MediaStrip, Note, Select, FocusGrid, fileName } from './ui';
import { LIST_ICONS, youtubeId, vimeoId, embedUrl, embedKind, sanitize } from '../lib/render';

export function setPath(o: Record<string, unknown>, path: string, v: unknown) {
  const ks = path.split('.');
  let cur: Record<string, unknown> = o;
  for (let i = 0; i < ks.length - 1; i++) cur = (cur[ks[i]] ??= {}) as Record<string, unknown>;
  cur[ks[ks.length - 1]] = v;
}
export function getPath(o: unknown, path: string): unknown { return path.split('.').reduce<unknown>((a, k) => (a == null ? a : (a as Record<string, unknown>)[k]), o); }

/** all = for every device, also while the phone settings are being edited */
type Setter = (path: string, v: unknown, key?: string, all?: boolean) => void;
const Sec = ({ label, children }: { label: string; children: ComponentChildren }) => <div class="isec"><span class="isec__label">{label}</span>{children}</div>;

/* ---------- rich text editor (contenteditable + toolbar) ---------- */
export function RichEditor({ value, onChange }: { value: string; onChange: (html: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const focused = useRef(false);
  useEffect(() => { if (ref.current && !focused.current && ref.current.innerHTML !== value) ref.current.innerHTML = value; }, [value]);
  const cmd = (c: string, arg?: string) => { ref.current?.focus(); document.execCommand(c, false, arg); onChange(sanitize(ref.current!.innerHTML)); };
  const link = () => { const url = prompt('Link URL (https://…, mailto: or #anchor)', 'https://'); if (url) cmd('createLink', url); };
  return (
    <div class="input" style={{ flexDirection: 'column', alignItems: 'stretch', padding: 0, gap: 0 }}>
      <div style={{ display: 'flex', gap: '2px', padding: '4px', borderBottom: '1px solid #ffffff14' }}>
        {[['bold', 'bold', 'Bold (⌘B)'], ['italic', 'italic', 'Italic (⌘I)']].map(([c, ic, t]) => <button type="button" class="btn btn--ghost btn--sm btn--icon" title={t} onMouseDown={(e) => { e.preventDefault(); cmd(c); }}><I n={ic} s={13} /></button>)}
        <button type="button" class="btn btn--ghost btn--sm btn--icon" title="Link" onMouseDown={(e) => { e.preventDefault(); link(); }}><I n="link" s={13} /></button>
        <button type="button" class="btn btn--ghost btn--sm btn--icon" title="Highlight" onMouseDown={(e) => { e.preventDefault(); const sel = getSelection(); if (sel && !sel.isCollapsed) { const r = sel.getRangeAt(0); const m = document.createElement('mark'); try { r.surroundContents(m); } catch { /* across nodes */ } onChange(sanitize(ref.current!.innerHTML)); } }}><I n="highlighter" s={13} /></button>
        <button type="button" class="btn btn--ghost btn--sm btn--icon" title="Bulleted list" onMouseDown={(e) => { e.preventDefault(); cmd('insertUnorderedList'); }}><I n="list" s={13} /></button>
        <button type="button" class="btn btn--ghost btn--sm btn--icon" title="Remove formatting" onMouseDown={(e) => { e.preventDefault(); cmd('removeFormat'); cmd('unlink'); }}><I n="remove-formatting" s={13} /></button>
      </div>
      <div ref={ref} contentEditable class="rich-area" style={{ padding: '10px 12px', minHeight: '90px', outline: 0, lineHeight: 1.55, fontSize: '13px' }}
        onFocus={() => { focused.current = true; }} onBlur={() => { focused.current = false; if (ref.current) onChange(sanitize(ref.current.innerHTML)); }}
        onInput={() => onChange(sanitize(ref.current!.innerHTML))}
        onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); link(); } }}
        onPaste={(e) => { e.preventDefault(); const t = e.clipboardData?.getData('text/plain') ?? ''; document.execCommand('insertText', false, t); }} />
    </div>
  );
}

/* ---------- actual media dimensions ---------- */
function MediaDims({ url, mode, video }: { url: string; mode: string; video?: boolean }) {
  const [d, setD] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    setD(null);
    const src = resolveMedia(url);
    if (video) { const v = document.createElement('video'); v.preload = 'metadata'; v.onloadedmetadata = () => setD({ w: v.videoWidth, h: v.videoHeight }); v.src = src; return; }
    const im = new Image(); im.onload = () => setD({ w: im.naturalWidth, h: im.naturalHeight }); im.src = src;
  }, [url]);
  const g = (a: number, b: number): number => (b ? g(b, a % b) : a);
  const ratio = d ? (() => { const k = g(d.w, d.h); const rw = d.w / k, rh = d.h / k; return rw <= 32 ? `${rw}:${rh}` : (d.w / d.h).toFixed(2) + ':1'; })() : '';
  return (
    <div class="mfield" style={{ padding: '8px 10px' }}>
      <I n="ruler" s={14} />
      <span class="mfield__text"><span class="mfield__name">{d ? `${d.w} × ${d.h} px · ${ratio}` : 'Reading size…'}</span><span class="mfield__meta">{mode === 'true' ? 'Shown at this size (scaled down only if the page is narrower)' : 'Actual size of the file'}</span></span>
    </div>
  );
}

/* ---------- reorderable sub-item list ---------- */
function Items<T>({ items, onChange, title, meta, render, make, addLabel, max = 50 }: { items: T[]; onChange: (v: T[]) => void; title: (t: T, i: number) => string; meta?: (t: T, i: number) => string; render: (t: T, set: (patch: Partial<T>) => void, i: number) => ComponentChildren; make: () => T; addLabel: string; max?: number }) {
  const [open, setOpen] = useState(0);
  const [drag, setDrag] = useState(-1);
  const [over, setOver] = useState(-1);
  return (
    <div class="col" style={{ gap: '8px' }}>
      {items.map((it, i) => (
        <div class={`sub-item ${open === i ? 'is-open' : ''} ${drag === i ? 'is-dragging' : ''} ${over === i ? 'is-over' : ''}`}
          onDragOver={(e) => { if (drag >= 0) { e.preventDefault(); setOver(i); } }} onDragLeave={() => setOver(-1)}
          onDrop={(e) => { e.preventDefault(); if (drag < 0) return; const n = [...items]; const [m] = n.splice(drag, 1); n.splice(i, 0, m); onChange(n); setOpen(i); setDrag(-1); setOver(-1); }}>
          <div class="sub-item__head" onClick={() => setOpen(open === i ? -1 : i)}>
            <span draggable onDragStart={(e) => { setDrag(i); e.dataTransfer!.setData('text/plain', String(i)); }} onDragEnd={() => { setDrag(-1); setOver(-1); }} style={{ cursor: 'grab', color: '#ffffff40', display: 'grid' }} title="Drag to reorder"><I n="grip-vertical" s={12} /></span>
            <b>{title(it, i) || 'Untitled'}</b>
            {meta && <span>{meta(it, i)}</span>}
            <button type="button" class="btn btn--ghost btn--sm btn--icon" style={{ width: '22px', height: '22px' }} aria-label="Remove" title="Remove" onClick={(e) => { e.stopPropagation(); onChange(items.filter((_, k) => k !== i)); }}><I n="x" s={12} /></button>
            <I n={open === i ? 'chevron-up' : 'chevron-down'} s={13} />
          </div>
          {open === i && render(it, (patch) => onChange(items.map((x, k) => (k === i ? { ...x, ...patch } : x))), i)}
        </div>
      ))}
      {items.length < max && <button type="button" class="add-line" onClick={() => { onChange([...items, make()]); setOpen(items.length); }}><I n="plus" s={13} />{addLabel}</button>}
    </div>
  );
}
const Mini = ({ k, v, set, multi }: { k: string; v: string; set: (s: string) => void; multi?: boolean }) => (
  <div class="input" style={{ minHeight: '32px', padding: '0 10px', alignItems: multi ? 'start' : 'center' }}>
    <span class="mono" style={{ fontSize: '9px', color: '#ffffff4d', width: '44px', flex: 'none', paddingTop: multi ? '9px' : 0 }}>{k.toUpperCase()}</span>
    {multi ? <textarea rows={2} value={v} onInput={(e) => set((e.target as HTMLTextAreaElement).value)} style={{ minHeight: '40px', padding: '7px 0' }} /> : <input value={v} onInput={(e) => set((e.target as HTMLInputElement).value)} style={{ padding: '7px 0' }} />}
  </div>
);

/* ---------- quote: fine tuning ---------- */
function QuoteTuning({ b, set, phone }: { b: { type: 'quote' } & QuoteBlock; set: Setter; phone: boolean }) {
  const ap = state.draft!.site.appearance;
  const d = phone ? phoneQuoteDefaults(b.style) : quoteDefaults(b.style), l = { ...d, ...b.look };
  const own = phone ? Object.keys(b.phoneLook ?? {}).some((k) => k.startsWith('look.')) : !!b.look && Object.keys(b.look).length > 0;
  const put = <K extends keyof QuoteLook>(key: K) => (v: QuoteLook[K]) => set(`look.${key}`, v, `${b.id}.look.${key}`);
  const num = (key: keyof typeof QUOTE_LIMITS, label: string, step = 1, fmt = (v: number) => `${v} px`) =>
    <Slider label={label} value={l[key]} min={QUOTE_LIMITS[key][0]} max={QUOTE_LIMITS[key][1]} step={step} onInput={put(key)} fmt={fmt} />;
  const serif = (l.font === 'heading' ? ap.headingFont : l.font) === 'Instrument Serif';
  return <>
    <Sec label="Quote text">
      <Field label="Font"><Select value={l.font} onChange={put('font')} options={[{ value: 'heading', label: `Site heading font (${ap.headingFont})` }, { value: 'body', label: `Site body font (${ap.bodyFont})` }, ...QUOTE_FONTS.map((f) => ({ value: f, label: f }))]} /></Field>
      {serif ? <Note>Instrument Serif comes in one weight only.</Note>
        : <SegField label="Weight" value={l.weight} onChange={put('weight')} options={[{ value: 400, label: 'Regular' }, { value: 500, label: 'Medium' }, { value: 600, label: 'Semi' }, { value: 700, label: 'Bold' }]} />}
      {num('size', 'Text size')}
      {num('line', 'Row spacing', 0.01, (v) => `${v.toFixed(2)}×`)}
      {num('tracking', 'Letter spacing', 0.5, (v) => `${v} %`)}
      {phone ? <Slider label="Max width" value={l.width} min={160} max={390} step={10} onInput={put('width')} fmt={(v) => `${v} px`} /> : <Slider label="Max width" value={l.width} min={320} max={1600} step={10} onInput={put('width')} fmt={(v) => `${v} px`} />}
      <SegField label="Alignment" value={l.align} onChange={put('align')} options={[{ value: 'left', icon: 'text-align-start', title: 'Left' }, { value: 'center', icon: 'text-align-center', title: 'Centre' }, { value: 'right', icon: 'text-align-end', title: 'Right' }]} />
      <SegField label="Colour" value={l.color} onChange={put('color')} options={[{ value: 'white', label: 'White' }, { value: 'muted', label: 'Muted' }, { value: 'accent', label: 'Accent' }]} />
      {b.style === 'card' && num('pad', 'Card padding')}
    </Sec>
    <Sec label="Name & role">
      {num('gap', 'Gap under the quote')}
      {num('nameSize', 'Name size')}
      {num('roleSize', 'Role size')}
      {num('nameGap', 'Gap between name and role')}
      {b.avatar && b.showAvatar && <>{num('avatar', 'Picture size')}{num('avatarGap', 'Gap beside the picture')}</>}
      {own && <button type="button" class="add-line" onClick={() => set('look', undefined, `${b.id}.look`)}><I n="rotate-ccw" s={13} />{phone ? 'Same as the other devices' : "Back to the style's defaults"}</button>}
    </Sec>
  </>;
}

/* ---------- per-block settings ---------- */
/** phone = `b` holds what phones show (phoneView) and `set` writes phone settings */
export function BlockSettings({ b, set, phone = false }: { b: Block; set: Setter; phone?: boolean }) {
  const k = (p: string) => `${b.id}.${p}`;
  const S = (p: string) => (v: unknown) => set(p, v, k(p));
  switch (b.type) {
    case 'text': return <>
      <Sec label="Content">
        <Toggle on={b.showEyebrow} onChange={S('showEyebrow')} label="Eyebrow label" desc="Small accent line above the heading" />
        {b.showEyebrow && <Text value={b.eyebrow} onInput={S('eyebrow')} placeholder="01 — The brief" />}
        <SegField label="Heading" value={b.level} onChange={S('level')} options={[{ value: 'h2', label: 'H2' }, { value: 'h3', label: 'H3' }, { value: 'none', label: 'None' }]} />
        {b.level !== 'none' && <Text value={b.heading} onInput={S('heading')} placeholder="Heading" />}
        <Field label="Text"><RichEditor key={b.id} value={b.body} onChange={S('body')} /></Field>
      </Sec>
      <Sec label="Layout">
        <SegField label="Text width" value={b.width} onChange={S('width')} options={[{ value: 'narrow', label: 'Narrow' }, { value: 'wide', label: 'Wide' }, { value: 'full', label: 'Full' }]} />
        <SegField label="Alignment" value={b.align} onChange={S('align')} options={[{ value: 'left', icon: 'text-align-start', title: 'Left' }, { value: 'center', icon: 'text-align-center', title: 'Centre' }, { value: 'right', icon: 'text-align-end', title: 'Right' }]} />
        <SegField label="Columns" value={b.columns} onChange={S('columns')} options={[{ value: 1, label: '1' }, { value: 2, label: '2' }]} />
        <SegField label="Text size" value={b.size} onChange={S('size')} options={[{ value: 'body', label: 'Body' }, { value: 'large', label: 'Large intro' }]} />
      </Sec>
    </>;
    case 'quote': return <>
      <Sec label="Content">
        <Field label="Quote"><Area value={b.text} onInput={S('text')} rows={4} /></Field>
        <div class="row"><Field label="Name"><Text value={b.name} onInput={S('name')} /></Field><Field label="Role"><Text value={b.role} onInput={S('role')} /></Field></div>
      </Sec>
      <Sec label="Profile picture">
        <MediaField value={b.avatar} onChange={(v) => { set('avatar', v); set('showAvatar', !!v, undefined, true); }} meta={b.avatar ? 'Shown as a round picture beside the name' : 'Optional · a photo or logo of the person quoted'} />
        {b.avatar && <Toggle on={b.showAvatar} onChange={S('showAvatar')} label="Show profile picture" />}
      </Sec>
      <Sec label="Style">
        <Seg value={b.style} onChange={S('style')} options={[{ value: 'line', label: 'Side line' }, { value: 'large', label: 'Large' }, { value: 'card', label: 'Card' }]} />
        <Toggle on={b.marks} onChange={S('marks')} label="Quote marks" />
      </Sec>
      <QuoteTuning b={b} set={set} phone={phone} />
    </>;
    case 'list': return <>
      <Sec label="Style">
        <Seg value={b.style} onChange={S('style')} options={[{ value: 'bullets', icon: 'list', title: 'Bullets' }, { value: 'numbers', icon: 'list-ordered', title: 'Numbers' }, { value: 'checks', icon: 'list-checks', title: 'Checks' }, { value: 'icons', icon: 'shapes', title: 'Icons' }]} />
        <Toggle on={b.showDesc} onChange={S('showDesc')} label="Item descriptions" desc="Second line of smaller text under each item" />
      </Sec>
      <Sec label={`Items · ${b.items.length}`}>
        <Items items={b.items} onChange={(v) => set('items', v)} title={(t) => t.title} addLabel="Add item" make={() => ({ title: 'New item', desc: '', icon: 'star' })}
          render={(t, up) => <>
            <Mini k="Title" v={t.title} set={(v) => up({ title: v })} />
            {b.showDesc && <Mini k="Text" v={t.desc} set={(v) => up({ desc: v })} multi />}
            {b.style === 'icons' && <Select value={t.icon} onChange={(v) => up({ icon: v })} options={LIST_ICONS.map((x) => ({ value: x, label: `Icon: ${x}` }))} />}
          </>} />
      </Sec>
      <Sec label="Layout">
        <SegField label="Columns" value={b.columns} onChange={S('columns')} options={[{ value: 1, label: '1' }, { value: 2, label: '2' }, { value: 3, label: '3' }]} />
        <SegField label="Marker colour" value={b.marker} onChange={S('marker')} options={[{ value: 'accent', label: 'Accent' }, { value: 'white', label: 'White' }, { value: 'muted', label: 'Muted' }]} />
        <Toggle on={b.stagger} onChange={S('stagger')} label="Reveal one by one" desc="Items rise in as you scroll" />
      </Sec>
    </>;
    case 'image': return <>
      <Sec label="Image">
        <MediaField value={b.src} onChange={S('src')} />
        <Field label="Alt text" hint={b.alt ? '' : 'recommended'} hintKind="warn"><Text value={b.alt} onInput={S('alt')} placeholder="Describe the image for screen readers" /></Field>
        <Field label="Caption"><Text value={b.caption} onInput={S('caption')} placeholder="Optional" /></Field>
      </Sec>
      <Sec label="Layout">
        <SegField label="Width" value={b.width} onChange={S('width')} options={[{ value: 'inset', label: 'Inset' }, { value: 'wide', label: 'Wide' }, { value: 'full', label: 'Full bleed' }]} />
        <SegField label="Aspect" value={b.aspect} onChange={S('aspect')} options={[{ value: 'true', label: 'True size', title: 'Original pixel size and proportions — never cropped or upscaled' }, { value: 'original', label: 'Fit width' }, { value: '16:9', label: '16:9' }, { value: '4:3', label: '4:3' }, { value: '1:1', label: '1:1' }]} />
        {b.src && <MediaDims url={b.src} mode={b.aspect} />}
        {b.aspect !== 'original' && b.aspect !== 'true' && <div class="toggle-row"><div><b>Crop focus</b><span>Which part stays in view when cropped</span></div><FocusGrid value={b.focus} onChange={S('focus')} /></div>}
        <Toggle on={b.zoom} onChange={S('zoom')} label="Click to zoom" desc="Opens the image full screen" />
        {b.aspect !== 'true' && <Toggle on={b.parallax} onChange={S('parallax')} label="Parallax on scroll" desc="Image drifts slightly slower than the page" />}
      </Sec>
    </>;
    case 'imageText': return <>
      <Sec label="Media">
        <Seg value={b.media.kind} onChange={(v) => set('media', { ...b.media, kind: v, src: v === 'embed' || (v === 'video' && /^https?:/.test(b.media.src) === false) ? '' : b.media.src })} options={[{ value: 'image', icon: 'image', label: 'Image' }, { value: 'gif', icon: 'sparkles', label: 'GIF' }, { value: 'video', icon: 'play', label: 'Video' }, { value: 'embed', icon: 'frame', label: 'Embed' }]} />
        {b.media.kind === 'embed' ? <UrlField value={b.media.src} onChange={(v) => set('media', { ...b.media, src: v }, k('media'))} placeholder="https://www.figma.com/proto/…" />
          : b.media.kind === 'video' ? <>
            <MediaField value={/^https?:/.test(b.media.src) ? '' : b.media.src} kind="video" onChange={(v) => set('media', { ...b.media, src: v })} meta={/^https?:/.test(b.media.src) ? 'Using the link below' : undefined} />
            <UrlField value={/^https?:/.test(b.media.src) ? b.media.src : ''} onChange={(v) => set('media', { ...b.media, src: v }, k('media'))} placeholder="…or a YouTube / Vimeo link" />
          </>
          : <MediaField value={b.media.src} kind={b.media.kind === 'gif' ? 'gif' : 'image'} onChange={(v) => set('media', { ...b.media, src: v })} />}
      </Sec>
      <Sec label="Text">
        <Field label="Eyebrow"><Text value={b.eyebrow} onInput={S('eyebrow')} /></Field>
        <Field label="Heading"><Text value={b.heading} onInput={S('heading')} /></Field>
        <Field label="Text"><RichEditor key={b.id} value={b.body} onChange={S('body')} /></Field>
      </Sec>
      <Sec label="Layout">
        <SegField label="Media position" value={b.position} onChange={S('position')} options={[...(phone ? [{ value: 'top' as const, icon: 'panel-top', label: 'Top' }, { value: 'bottom' as const, icon: 'panel-bottom', label: 'Below' }] : []), { value: 'left', icon: 'panel-left', label: 'Left' }, { value: 'right', icon: 'panel-right', label: 'Right' }, ...(phone ? [] : [{ value: 'top' as const, icon: 'panel-top', label: 'Top' }])]} />
        {b.position !== 'top' && b.position !== 'bottom' && <SegField label="Media width" value={b.ratio} onChange={S('ratio')} options={[{ value: '1/3', label: '⅓' }, { value: '1/2', label: '½' }, { value: '2/3', label: '⅔' }]} />}
        {b.position !== 'top' && b.position !== 'bottom' && <SegField label="Vertical align" value={b.valign} onChange={S('valign')} options={[{ value: 'top', label: 'Top' }, { value: 'center', label: 'Centre' }, { value: 'bottom', label: 'Bottom' }]} />}
        {!phone && <Toggle on={b.stack} onChange={S('stack')} label="Stack on tablets" desc="Media above text below 800 px — phones stack unless you pick another position in the Phone preview" />}
      </Sec>
    </>;
    case 'carousel': return <CarouselSettings b={b} set={set} S={S} />;
    case 'gallery': return <GallerySettings b={b} set={set} S={S} phone={phone} />;
    case 'gif': return <>
      <Sec label="File">
        <MediaField value={b.src} kind="gif" onChange={S('src')} meta={b.src ? (/\.(mp4|webm)/i.test(b.src) ? 'Video loop (smallest, smoothest)' : 'Animated image') : 'GIF, animated WebP or a short MP4'} />
        {!/\.(mp4|webm)/i.test(b.src) && b.playback !== 'always' && <MediaField label="Still frame (shown before it plays)" value={b.poster} onChange={S('poster')} />}
        {/\.(mp4|webm)/i.test(b.src) && <MediaField label="Poster frame" value={b.poster} onChange={S('poster')} />}
        <Field label="Caption"><Text value={b.caption} onInput={S('caption')} placeholder="Optional" /></Field>
      </Sec>
      <Sec label="Playback">
        <Seg value={b.playback} onChange={S('playback')} options={[{ value: 'always', label: 'Always' }, { value: 'hover', label: 'On hover' }, { value: 'view', label: 'In view' }]} />
        {/\.(mp4|webm)/i.test(b.src) && <SegField label="Speed" value={b.speed} onChange={S('speed')} options={[{ value: 0.5, label: '0.5×' }, { value: 1, label: '1×' }, { value: 1.5, label: '1.5×' }, { value: 2, label: '2×' }]} />}
        <SegField label="Aspect" value={b.aspect ?? 'fit'} onChange={S('aspect')} options={[{ value: 'fit', label: 'Fit', title: 'Fills the block width at its own proportions' }, { value: 'true', label: 'True size', title: 'At its own size and proportions' }, { value: '16:9', label: '16:9' }, { value: '4:3', label: '4:3' }, { value: '1:1', label: '1:1' }, { value: '9:16', label: '9:16' }]} />
        <Toggle on={!!b.full} onChange={S('full')} label="Full width" desc="Fills the page width; the height follows its proportions" />
        <SegField label="Frame" value={b.frame} onChange={S('frame')} options={[{ value: 'none', label: 'None' }, { value: 'rounded', label: 'Rounded' }, { value: 'device', label: 'Device' }]} />
        {b.src && !/\.(mp4|webm)/i.test(b.src) && <Note>Tip: upload an MP4 instead of a big GIF — it's usually 5–10× smaller and plays smoother.</Note>}
      </Sec>
    </>;
    case 'video': {
      const okLink = b.source === 'youtube' ? !!youtubeId(b.url) : b.source === 'vimeo' ? !!vimeoId(b.url) : true;
      return <>
        <Sec label="Source">
          <Seg value={b.source} onChange={(v) => set('source', v)} options={[{ value: 'upload', icon: 'upload', label: 'Upload' }, { value: 'youtube', icon: 'brand-youtube', label: 'YouTube' }, { value: 'vimeo', icon: 'video', label: 'Vimeo' }]} />
          {b.source === 'upload' ? <MediaField value={b.url} kind="video" onChange={S('url')} />
            : <Field label="Link" error={b.url && !okLink ? `That doesn't look like a ${b.source === 'youtube' ? 'YouTube' : 'Vimeo'} link.` : ''}><Text value={b.url} onInput={S('url')} mono icon="link" placeholder={b.source === 'youtube' ? 'https://youtu.be/…' : 'https://vimeo.com/…'} bad={!!b.url && !okLink} /></Field>}
          <MediaField label="Poster image" value={b.poster} onChange={S('poster')} meta={!b.poster && b.source === 'youtube' && youtubeId(b.url) ? 'Using the YouTube thumbnail' : undefined} />
        </Sec>
        <Sec label="Playback">
          <SegField label="Aspect" value={b.aspect} onChange={S('aspect')} options={[...(b.source === 'upload' ? [{ value: 'true' as const, label: 'True size', title: 'The video at its own size and proportions' }] : []), { value: '16:9', label: '16:9' }, { value: '4:3', label: '4:3' }, { value: '1:1', label: '1:1' }, { value: '9:16', label: '9:16' }]} />
          {b.source === 'upload' && b.url && b.aspect === 'true' && <MediaDims url={b.url} mode="true" video />}
          {b.source !== 'upload' && b.aspect === 'true' && <Note>YouTube and Vimeo don't report their size — showing 16:9.</Note>}
          <Toggle on={!!b.full} onChange={S('full')} label="Full width" desc="Fills the page width; the height follows the video's proportions" />
          <Toggle on={b.autoplay} onChange={S('autoplay')} label="Autoplay muted" desc="Starts silently when the page loads" />
          <Toggle on={b.loop} onChange={S('loop')} label="Loop" />
          <Toggle on={b.controls} onChange={S('controls')} label="Show controls" />
        </Sec>
      </>;
    }
    case 'compare': return <>
      <Sec label="Images">
        <MediaField label="Before" value={b.before} onChange={S('before')} />
        <MediaField label="After" value={b.after} onChange={S('after')} />
        <div class="row"><Field label="Left label"><Text value={b.beforeLabel} onInput={S('beforeLabel')} /></Field><Field label="Right label"><Text value={b.afterLabel} onInput={S('afterLabel')} /></Field></div>
      </Sec>
      <Sec label="Slider">
        <Slider label="Divider starts at" value={b.start} min={5} max={95} step={1} onInput={S('start')} fmt={(v) => `${v}%`} />
        <SegField label="Direction" value={b.direction} onChange={S('direction')} options={[{ value: 'x', label: 'Side by side' }, { value: 'y', label: 'Top / bottom' }]} />
        <Toggle on={b.hint} onChange={S('hint')} label="Hint animation" desc="Divider wiggles once so visitors know to drag it" />
      </Sec>
    </>;
    case 'timeline': return <>
      <Sec label="Content">
        <Field label="Eyebrow"><Text value={b.eyebrow} onInput={S('eyebrow')} /></Field>
        <SegField label="Direction" value={b.direction} onChange={S('direction')} options={[{ value: 'horizontal', icon: 'move-horizontal', label: 'Horizontal' }, { value: 'vertical', icon: 'move-vertical', label: 'Vertical' }]} />
      </Sec>
      <Sec label={`Steps · ${b.steps.length}`}>
        <Items items={b.steps} onChange={(v) => set('steps', v)} title={(t) => t.title} meta={(t) => t.label} addLabel="Add step" max={8} make={() => ({ label: 'Next', title: 'New step', text: '', image: '' })}
          render={(t, up) => <>
            <Mini k="Label" v={t.label} set={(v) => up({ label: v })} />
            <Mini k="Title" v={t.title} set={(v) => up({ title: v })} />
            <Mini k="Text" v={t.text} set={(v) => up({ text: v })} multi />
            {b.stepImages && <MediaField value={t.image} kind="gif" onChange={(v) => up({ image: v })} />}
          </>} />
      </Sec>
      <Sec label="Style">
        <SegField label="Markers" value={b.markers} onChange={S('markers')} options={[{ value: 'dots', label: 'Dots' }, { value: 'numbers', label: 'Numbers' }, { value: 'icons', label: 'Icons' }]} />
        <Field label="Highlight progress up to"><Select value={String(b.highlight)} onChange={(v) => set('highlight', Number(v))} options={[{ value: '-1', label: 'Nothing highlighted' }, ...b.steps.map((s, i) => ({ value: String(i), label: s.title || `Step ${i + 1}` }))]} /></Field>
        <Toggle on={b.stepImages} onChange={S('stepImages')} label="Step images" desc="Show an image or GIF under each step" />
        <Note>{phone ? 'Horizontal steps keep a readable width and swipe sideways.' : 'On phones a horizontal timeline becomes vertical, unless you pick Horizontal in the Phone preview.'}</Note>
      </Sec>
    </>;
    case 'stats': return <>
      <Sec label="Content"><Field label="Eyebrow"><Text value={b.eyebrow} onInput={S('eyebrow')} /></Field></Sec>
      <Sec label={`Stats · ${b.items.length}`}>
        <Items items={b.items} onChange={(v) => set('items', v)} title={(t) => t.value} meta={(t) => t.label} addLabel="Add stat" max={8} make={() => ({ value: '100%', label: 'new stat' })}
          render={(t, up) => <><Mini k="Value" v={t.value} set={(v) => up({ value: v })} /><Mini k="Label" v={t.label} set={(v) => up({ label: v })} /></>} />
      </Sec>
      <Sec label="Style">
        <Seg value={b.style} onChange={S('style')} options={[{ value: 'cards', label: 'Cards' }, { value: 'glass', label: 'Glass' }, { value: 'plain', label: 'Plain' }, { value: 'divided', label: 'Divided' }]} />
        <SegField label="Columns" value={b.columns} onChange={S('columns')} options={[...(phone ? [{ value: 1 as const, label: '1' }] : []), { value: 2, label: '2' }, { value: 3, label: '3' }, { value: 4, label: '4' }]} />
        <Toggle on={b.countUp} onChange={S('countUp')} label="Count up on scroll" desc="Numbers animate from zero; −, %, × and + are kept" />
        <SegField label="Number colour" value={b.color} onChange={S('color')} options={[{ value: 'white', label: 'White' }, { value: 'accent', label: 'Accent' }]} />
      </Sec>
    </>;
    case 'embed': return <>
      <Sec label="Embed">
        <UrlField value={b.url} onChange={S('url')} placeholder="https://www.figma.com/proto/…" />
        <Slider label="Height" value={b.height} min={200} max={1200} step={10} onInput={S('height')} fmt={(v) => `${v} px`} />
        <Toggle on={b.lazy} onChange={S('lazy')} label="Load on click" desc="Keeps the page fast; shows a poster until clicked" />
        {b.lazy && <MediaField label="Poster" value={b.poster} onChange={S('poster')} />}
        <Toggle on={b.fullscreen} onChange={S('fullscreen')} label="Allow full screen" />
        <Note kind="warn">Works with Figma, YouTube, Vimeo, CodePen, Spline, Framer and Loom. Other sites must allow embedding.</Note>
      </Sec>
    </>;
    case 'html': return <HtmlSettings key={String(phone)} b={b} set={set} phone={phone} />;
    case 'spacer': return <>
      <Sec label="Spacer">
        <SegField label="Size" value={b.size} onChange={S('size')} options={[{ value: 's', label: 'S' }, { value: 'm', label: 'M' }, { value: 'l', label: 'L' }, { value: 'xl', label: 'XL' }]} />
        <SegField label="Divider" value={b.divider} onChange={S('divider')} options={[{ value: 'none', label: 'None' }, { value: 'line', label: 'Line' }, { value: 'dots', label: 'Dots' }, { value: 'lines', label: 'Lines bar' }]} />
        {b.divider !== 'none' && <SegField label="Divider width" value={b.dividerWidth} onChange={S('dividerWidth')} options={[{ value: 'short', label: 'Short' }, { value: 'content', label: 'Content' }, { value: 'full', label: 'Full' }]} />}
        {!phone && <Toggle on={b.phoneSmaller} onChange={S('phoneSmaller')} label="Smaller on phones" desc="Uses about 60% of the height on small screens" />}
      </Sec>
    </>;
  }
}

type HxDev = 'desktop' | 'tablet' | 'phone';
const HX_PRESETS: Record<HxDev, { value: string; label: string; title: string }[]> = {
  desktop: [
    { value: '1440x900', label: 'Desktop', title: '1440 × 900' },
    { value: '1280x800', label: 'Laptop', title: '1280 × 800' },
    { value: '1920x1080', label: 'Full HD', title: '1920 × 1080' },
  ],
  tablet: [
    { value: '1194x834', label: 'Landscape', title: '1194 × 834' },
    { value: '834x1194', label: 'Portrait', title: '834 × 1194' },
  ],
  phone: [
    { value: '390x844', label: 'iPhone', title: '390 × 844' },
    { value: '430x932', label: 'Large', title: '430 × 932' },
    { value: '375x667', label: 'Small', title: '375 × 667' },
  ],
};
function HtmlSettings({ b, set, phone }: { b: Extract<Block, { type: 'html' }>; set: Setter; phone: boolean }) {
  const [dev, setDev] = useState<HxDev>(phone ? 'phone' : 'desktop');
  // the size being edited: desktop lives in width/height, tablet and phone in their own objects
  const cur = dev === 'desktop' ? { w: b.width, h: b.height } : dev === 'tablet' ? (b.tablet ?? null) : (b.phone ?? { w: 390, h: 844 });
  const put = (w: number, h: number, key?: string) => {
    if (dev === 'desktop') { set('width', w, key && `${key}.w`); set('height', h, key && `${key}.h`); }
    else set(dev, { w, h }, key);
  };
  const preset = cur ? HX_PRESETS[dev].find((o) => o.value === `${cur.w}x${cur.h}`)?.value ?? 'custom' : 'custom';
  const num = (axis: 'w' | 'h') => (v: string) => { const n = Math.round(Number(v)); if (cur && Number.isFinite(n) && n > 0) put(axis === 'w' ? n : cur.w, axis === 'h' ? n : cur.h, `${b.id}.${dev}`); };
  const bad = (n: number, lo: number, hi: number) => !(n >= lo && n <= hi);
  const sizeFields = cur && <>
    <Seg value={preset} onChange={(v) => { if (v === 'custom') return; const [w, h] = String(v).split('x').map(Number); put(w, h); }} options={[...HX_PRESETS[dev], { value: 'custom', label: 'Custom' }]} />
    <div class="row">
      <Field label="Width" error={bad(cur.w, 320, 3840) ? '320–3840 px' : ''}><Text type="number" value={String(cur.w)} onInput={num('w')} trail={<span class="input__prefix">px</span>} mono /></Field>
      <Field label="Height" error={bad(cur.h, 240, 4320) ? '240–4320 px' : ''}><Text type="number" value={String(cur.h)} onInput={num('h')} trail={<span class="input__prefix">px</span>} mono /></Field>
    </div>
  </>;
  return <>
    <Sec label="HTML file">
      <MediaField value={b.src} kind="html" onChange={(v) => set('src', v)} />
      <Note>Use one self-contained .html file (styles and scripts inside it, images as https:// links or inline). Other files next to it on your computer aren't uploaded.</Note>
    </Sec>
    <Sec label="Page size per device">
      <Seg value={dev} onChange={setDev} options={[{ value: 'desktop', icon: 'monitor', label: 'Desktop' }, { value: 'tablet', icon: 'tablet', label: 'Tablet' }, { value: 'phone', icon: 'smartphone', label: 'Phone' }]} />
      {dev === 'desktop' && <>
        {sizeFields}
        <Note>Screens 1100 px and wider. The page lays out at exactly this size and is scaled to fill the project's width.</Note>
      </>}
      {dev === 'tablet' && <>
        <Toggle on={!b.tablet} onChange={(v) => set('tablet', v ? null : { w: 1194, h: 834 })} label="Same as desktop" desc={`Screens 640–1099 px use the ${b.width} × ${b.height} page`} />
        {sizeFields}
      </>}
      {dev === 'phone' && <>
        <Toggle on={!!b.phoneOn} onChange={(v) => { set('phoneOn', v); if (v && !b.phone) set('phone', { w: 390, h: 844 }); }} label="Show on phones" desc="Screens under 640 px. Off: the block is hidden there" />
        {b.phoneOn && sizeFields}
        {b.phoneOn && <Note>Pick a phone-sized page when the file has its own mobile layout, so visitors get that instead of the desktop page shrunk down.</Note>}
      </>}
    </Sec>
    <Sec label="Responsiveness">
      <Toggle on={!!b.responsive} onChange={(v) => set('responsive', v)} label="Resizable in focus view" desc="For pages with their own responsive layout. In focus view visitors can drag the window's edge to narrow it (it stays centred) and watch the layout adapt; a tip below the window invites them to try" />
      {!b.responsive && <Note>Fixed size: the page never reflows, it's only scaled. Leave this off for designs made for one size, or they'd break when narrowed.</Note>}
    </Sec>
  </>;
}

function UrlField({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const bad = !!value && !embedUrl(value);
  return <Field label="Link" hint={value && !bad ? embedKind(value) : ''} hintKind="ok" error={bad ? 'Use a full https:// link.' : ''}><Text value={value} onInput={onChange} mono icon="link" placeholder={placeholder} bad={bad} /></Field>;
}

function CarouselSettings({ b, set, S }: { b: Extract<Block, { type: 'carousel' }>; set: Setter; S: (p: string) => (v: unknown) => void }) {
  const [sel, setSel] = useState(0);
  const cur = b.slides[sel];
  return <>
    <Sec label="Content"><Field label="Eyebrow"><Text value={b.eyebrow} onInput={S('eyebrow')} /></Field></Sec>
    <Sec label={`Slides · ${b.slides.length}`}>
      <MediaStrip items={b.slides.map((s) => s.src)} selected={sel} onSelect={setSel}
        onChange={(urls) => set('slides', urls.map((u) => b.slides.find((s) => s.src === u) ?? { src: u, alt: '', caption: '' }))} />
      {cur && <div class="sub-item is-open"><span class="small faint ellipsis">Slide {sel + 1} · {fileName(cur.src)}</span>
        <Mini k="Caption" v={cur.caption ?? ''} set={(v) => set('slides', b.slides.map((s, i) => (i === sel ? { ...s, caption: v } : s)), `${b.id}.cap${sel}`)} />
        <Mini k="Alt" v={cur.alt ?? ''} set={(v) => set('slides', b.slides.map((s, i) => (i === sel ? { ...s, alt: v } : s)), `${b.id}.alt${sel}`)} />
      </div>}
    </Sec>
    <Sec label="Layout">
      <SegField label="Slide size" value={b.size} onChange={S('size')} options={[{ value: 's', label: 'S' }, { value: 'm', label: 'M' }, { value: 'l', label: 'L' }, { value: 'full', label: 'Full' }]} />
      <SegField label="Image shape" value={b.shape} onChange={S('shape')} options={[{ value: 'true', label: 'True size', title: 'Each image keeps its own proportions, no cropping' }, { value: 'original', label: 'Original' }, { value: 'landscape', label: 'Landscape' }, { value: 'square', label: 'Square' }, { value: 'portrait', label: 'Portrait' }]} />
      {b.shape === 'true' && b.slides[0] && <MediaDims url={b.slides[sel]?.src ?? b.slides[0].src} mode="true" />}
    </Sec>
    <Sec label="Behaviour">
      <Toggle on={b.autoplay} onChange={S('autoplay')} label="Autoplay" desc="Moves on its own, pauses on hover" />
      {b.autoplay && <Slider label="Speed" value={b.speed} min={2} max={10} step={0.5} onInput={S('speed')} fmt={(v) => `${v} s per slide`} />}
      <Toggle on={b.arrows} onChange={S('arrows')} label="Arrows" />
      <Toggle on={b.dots} onChange={S('dots')} label="Dots" />
      <Toggle on={b.loop} onChange={S('loop')} label="Loop" desc="After the last slide, go back to the first" />
    </Sec>
  </>;
}
function GallerySettings({ b, set, S, phone }: { b: Extract<Block, { type: 'gallery' }>; set: Setter; S: (p: string) => (v: unknown) => void; phone: boolean }) {
  const [sel, setSel] = useState(0);
  const cur = b.images[sel];
  return <>
    <Sec label={`Images · ${b.images.length}`}>
      <MediaStrip items={b.images.map((s) => s.src)} selected={sel} onSelect={setSel}
        onChange={(urls) => set('images', urls.map((u) => b.images.find((s) => s.src === u) ?? { src: u, alt: '', caption: '' }))} />
      {b.layout === 'mosaic' && <span class="small faint">Mosaic: 1 large + 2 small + 1 wide, extra images follow in a grid.</span>}
      {cur && <div class="sub-item is-open"><span class="small faint ellipsis">Image {sel + 1} · {fileName(cur.src)}</span>
        {b.layout !== 'mosaic' && <Mini k="Caption" v={cur.caption ?? ''} set={(v) => set('images', b.images.map((s, i) => (i === sel ? { ...s, caption: v } : s)), `${b.id}.cap${sel}`)} />}
        <Mini k="Alt" v={cur.alt ?? ''} set={(v) => set('images', b.images.map((s, i) => (i === sel ? { ...s, alt: v } : s)), `${b.id}.alt${sel}`)} />
      </div>}
    </Sec>
    <Sec label="Layout">
      <SegField label="Layout" value={b.layout} onChange={S('layout')} options={[{ value: 'justified', label: 'Justified', title: 'Rows of equal height that fill the width, each image at its own proportions' }, { value: 'grid', label: 'Grid' }, { value: 'masonry', label: 'Masonry' }, { value: 'mosaic', label: 'Mosaic' }]} />
      {b.layout === 'justified' && <SegField label="Row height" value={b.rowHeight ?? 'm'} onChange={S('rowHeight')} options={[{ value: 's', label: 'Small' }, { value: 'm', label: 'Medium' }, { value: 'l', label: 'Large' }]} />}
      {!phone && b.layout !== 'mosaic' && b.layout !== 'justified' && <SegField label="Columns" value={b.columns} onChange={S('columns')} options={[{ value: 2, label: '2' }, { value: 3, label: '3' }, { value: 4, label: '4' }]} />}
      {b.layout !== 'justified' && (b.layout !== 'mosaic' || b.images.length > 4) && <SegField label={phone ? 'Columns' : 'On phones'} value={b.phoneColumns} onChange={S('phoneColumns')} options={phone ? [{ value: 1, label: '1' }, { value: 2, label: '2' }, { value: 3, label: '3' }] : [{ value: 1, label: '1 column' }, { value: 2, label: '2 columns' }, { value: 3, label: '3 columns' }]} />}
      {b.layout !== 'mosaic' && <SegField label="Gap" value={b.gap} onChange={S('gap')} options={[{ value: 'tight', label: 'Tight' }, { value: 'normal', label: 'Normal' }, { value: 'loose', label: 'Loose' }]} />}
    </Sec>
  </>;
}

/* ---------- shared settings ---------- */
export function SharedSettings({ b, set, taken, phone = false }: { b: Block; set: Setter; taken: string[]; phone?: boolean }) {
  const c = b.common;
  const anchorBad = !!c.anchor && (!/^[a-z0-9-]+$/.test(c.anchor.replace(/^#/, '')) || taken.includes(c.anchor.replace(/^#/, '')));
  return (
    <Sec label="Shared settings">
      <Field label="Block name" hint="shown in the outline"><Text value={c.name} onInput={(v) => set('common.name', v, `${b.id}.name`)} placeholder="e.g. Approach" icon="pencil" /></Field>
      <Field label="Anchor link" error={anchorBad ? 'Use lowercase letters, numbers and dashes; must be unique on the page.' : ''}><Text value={c.anchor} onInput={(v) => set('common.anchor', v.replace(/^#/, '').toLowerCase().replace(/[^a-z0-9-]/g, '-'), `${b.id}.anchor`)} prefix="#" mono placeholder="approach" bad={anchorBad} /></Field>
      <SegField label="Background" value={c.bg} onChange={(v) => set('common.bg', v)} options={[{ value: 'none', label: 'None' }, { value: 'card', label: 'Card' }, { value: 'glass', label: 'Glass' }, { value: 'accent', label: 'Accent' }]} />
      {b.type !== 'text' && b.type !== 'spacer' && b.type !== 'html' && <>
        <SegField label="Width" value={c.width ?? 'auto'} onChange={(v) => set('common.width', v)} options={[{ value: 'auto', label: 'Auto' }, { value: 'narrow', label: 'Narrow' }, { value: 'wide', label: 'Wide' }, { value: 'full', label: 'Full' }]} />
        <SegField label="Placement" value={c.place ?? 'center'} onChange={(v) => set('common.place', v)} options={[{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' }]} />
      </>}
      <div class="row">
        <SegField label="Space above" value={c.above} onChange={(v) => set('common.above', v)} options={[{ value: 's', label: 'S' }, { value: 'm', label: 'M' }, { value: 'l', label: 'L' }]} />
        <SegField label="Space below" value={c.below} onChange={(v) => set('common.below', v)} options={[{ value: 's', label: 'S' }, { value: 'm', label: 'M' }, { value: 'l', label: 'L' }]} />
      </div>
      <SegField label="Entrance" value={c.entrance} onChange={(v) => set('common.entrance', v)} options={[{ value: 'wave', label: 'Wave text' }, { value: 'fade', label: 'Fade up' }, { value: 'none', label: 'None' }]} />
      {!phone && b.type !== 'html' && <SegField label="Show on" value={c.show} onChange={(v) => set('common.show', v)} options={[{ value: 'all', icon: 'monitor-smartphone', label: 'All' }, { value: 'desktop', icon: 'monitor', label: 'Desktop' }, { value: 'phone', icon: 'smartphone', label: 'Phone' }]} />}
      {!phone && <Toggle on={c.hidden} onChange={(v) => set('common.hidden', v)} label="Hide block" desc="Keeps it in the builder but not on the site" />}
    </Sec>
  );
}

/** writes a block's settings: for every device, or (phone) for phones only. Words and files are always
 *  for every device */
export function makeSetter(slug: string, id: string, phone = false): Setter {
  return (path, v, key, all) => updateBlock(slug, id, (b) => {
    if (phone && !all && !isShared(b.type, path)) setPhone(b, path, v);
    else setPath(b as unknown as Record<string, unknown>, path, v);
  }, key ? (phone ? `phone.${key}` : key) : '');
}
