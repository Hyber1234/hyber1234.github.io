/** UI primitives for the CMS (styled by cms.css, matching the pen.dev design). */
import { Still } from './stills';
import type { ComponentChildren, ButtonHTMLAttributes } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { ICONS } from './icons';
import { BRANDS } from './brands';
import { state, uploadFile, toast, errText, resolveMedia, usageOf, ACCEPT, useStore, content } from './store';
import { sized } from '../lib/render';

export function I({ n, s = 16, cls }: { n: string; s?: number; cls?: string }) {
  if (n.startsWith('brand-')) { const raw = BRANDS[n.slice(6)] ?? ''; return <span class={cls} style={{ display: 'inline-grid', width: s, height: s, flex: 'none' }} aria-hidden="true" dangerouslySetInnerHTML={{ __html: raw.replace(/\s(width|height)="[^"]*"/g, "").replace(/<svg/, `<svg width="${s}" height="${s}" fill="currentColor"`) }} />; }
  const body = ICONS[n] ?? ICONS['circle'] ?? '';
  return <svg class={cls} width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: body }} />;
}

type BtnProps = { kind?: 'primary' | 'danger' | 'danger-solid' | 'ghost' | 'secondary'; sm?: boolean; icon?: string; block?: boolean; busy?: boolean; children?: ComponentChildren } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'icon'>;
export function Btn({ kind = 'secondary', sm, icon, block, busy, children, class: cls, disabled, ...rest }: BtnProps) {
  return (
    <button type="button" class={['btn', kind !== 'secondary' && `btn--${kind}`, sm && 'btn--sm', block && 'btn--block', !children && 'btn--icon', cls].filter(Boolean).join(' ')} disabled={disabled || busy} {...rest}>
      {busy ? <span class="spin" /> : icon && <I n={icon} s={sm ? 13 : 15} />}
      {children}
    </button>
  );
}

export function Card({ title, sub, right, children, class: cls }: { title?: string; sub?: string; right?: ComponentChildren; children?: ComponentChildren; class?: string }) {
  return (
    <section class={`card ${cls ?? ''}`}>
      {(title || right) && <div class="card__head"><div>{title && <span class="card__title">{title}</span>}{sub && <span class="card__sub">{sub}</span>}</div>{right}</div>}
      {children}
    </section>
  );
}

/** a click on a button or in a rich text area must not activate the label (it focused the Bold button) */
export function Field({ label, hint, hintKind, error, children }: { label?: string; hint?: string; hintKind?: 'ok' | 'warn' | 'bad'; error?: string; children: ComponentChildren }) {
  return (
    <label class="field" onClick={(e) => { if ((e.target as HTMLElement).closest('button, [contenteditable]')) e.preventDefault(); }}>
      {(label || hint) && <span class="field__label"><span>{label}</span>{hint && <span class={`field__hint ${hintKind ? `is-${hintKind}` : ''}`}>{hint}</span>}</span>}
      {children}
      {error && <span class="field__err">{error}</span>}
    </label>
  );
}

export function Text({ value, onInput, placeholder, icon, prefix, mono, type = 'text', bad, maxLength, onBlur, autoFocus, trail }: { value: string; onInput: (v: string) => void; placeholder?: string; icon?: string; prefix?: string; mono?: boolean; type?: string; bad?: boolean; maxLength?: number; onBlur?: () => void; autoFocus?: boolean; trail?: ComponentChildren }) {
  return (
    <span class={`input ${mono ? 'input--mono' : ''} ${bad ? 'is-bad' : ''}`}>
      {icon && <I n={icon} s={14} />}
      {prefix && <span class="input__prefix">{prefix}</span>}
      <input type={type as 'text'} value={value} placeholder={placeholder} maxLength={maxLength} autoFocus={autoFocus} onInput={(e) => onInput((e.target as HTMLInputElement).value)} onBlur={onBlur} spellcheck={!mono} />
      {trail}
    </span>
  );
}
export function Area({ value, onInput, placeholder, rows = 3, maxLength }: { value: string; onInput: (v: string) => void; placeholder?: string; rows?: number; maxLength?: number }) {
  return <span class="input"><textarea rows={rows} style={{ fieldSizing: 'content', minHeight: `${rows * 1.55 + 1.2}em`, resize: 'vertical' } as Record<string, string>} value={value} placeholder={placeholder} maxLength={maxLength} onInput={(e) => onInput((e.target as HTMLTextAreaElement).value)} /></span>;
}
export function Select({ value, onChange, options, icon }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; icon?: string }) {
  return (
    <span class="input">
      {icon && <I n={icon} s={14} />}
      <select value={value} onChange={(e) => onChange((e.target as HTMLSelectElement).value)}>{options.map((o) => <option value={o.value}>{o.label}</option>)}</select>
      <I n="chevron-down" s={13} />
    </span>
  );
}
export function Seg<T extends string | number>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label?: string; icon?: string; title?: string }[] }) {
  return (
    <div class="seg" role="radiogroup">
      {options.map((o) => (
        <button type="button" role="radio" aria-checked={o.value === value} title={o.title ?? o.label} class={o.value === value ? 'is-on' : ''} onClick={() => onChange(o.value)}>
          {o.icon && <I n={o.icon} s={13} />}{o.label}
        </button>
      ))}
    </div>
  );
}
export function SegField<T extends string | number>(p: { label: string; value: T; onChange: (v: T) => void; options: { value: T; label?: string; icon?: string; title?: string }[] }) {
  return <div class="field"><span class="field__label"><span>{p.label}</span></span><Seg value={p.value} onChange={p.onChange} options={p.options} /></div>;
}
export function Toggle({ on, onChange, label, desc }: { on: boolean; onChange: (v: boolean) => void; label: string; desc?: string }) {
  return (
    <div class="toggle-row">
      <div><b>{label}</b>{desc && <span>{desc}</span>}</div>
      <button type="button" role="switch" aria-checked={on} aria-label={label} class={`toggle ${on ? 'is-on' : ''}`} onClick={() => onChange(!on)} />
    </div>
  );
}
export function Slider({ label, value, min, max, step, onInput, fmt }: { label: string; value: number; min: number; max: number; step: number; onInput: (v: number) => void; fmt?: (v: number) => string }) {
  return (
    <label class="slider">
      <span class="slider__head"><span>{label}</span><span>{fmt ? fmt(value) : value}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onInput={(e) => onInput(parseFloat((e.target as HTMLInputElement).value))} />
    </label>
  );
}
export function Note({ children, kind }: { children: ComponentChildren; kind?: 'warn' | 'bad' }) {
  return <div class={`note ${kind ? `note--${kind}` : ''}`}><I n={kind ? 'triangle-alert' : 'info'} s={14} /><span>{children}</span></div>;
}
export function Pill({ kind, children }: { kind: 'ok' | 'warn' | 'dim' | 'bad' | 'accent'; children: ComponentChildren }) {
  return <span class={`pill pill--${kind}`}><i />{children}</span>;
}
export function TagInput({ value, onChange, placeholder = 'Add a tag…' }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [t, setT] = useState('');
  const add = () => { const v = t.trim(); if (v && !value.includes(v)) onChange([...value, v]); setT(''); };
  return (
    <span class="input tag-input">
      {value.map((v) => <span class="chip">{v}<button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(value.filter((x) => x !== v))}><I n="x" s={11} /></button></span>)}
      <input value={t} placeholder={placeholder} onInput={(e) => setT((e.target as HTMLInputElement).value)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } if (e.key === 'Backspace' && !t && value.length) onChange(value.slice(0, -1)); }} onBlur={add} />
    </span>
  );
}

/* ---------- dialogs ---------- */
export function Modal({ onClose, children, wide }: { onClose: () => void; children: ComponentChildren; wide?: boolean }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return <div class="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}><div class={`dialog ${wide ? 'dialog--wide' : ''}`} role="dialog" aria-modal="true">{children}</div></div>;
}

/* ---------- menu (click outside closes) ---------- */
export function useOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    setTimeout(() => document.addEventListener('mousedown', h));
    window.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', h); window.removeEventListener('keydown', k); };
  }, [open]);
  return ref;
}

/* ---------- media ---------- */
export const fileName = (u: string) => (u ? decodeURIComponent(u.split('?')[0].split('/').pop() || u) : '');
export const isHtml = (u: string) => /\.html?(\?|$)/i.test(u);
export const isVid = (u: string) => /\.(mp4|webm|mov)(\?|$)/i.test(u) || state.uploads[u]?.type.startsWith('video/');
export const thumb = (u: string, w = 300) => { const r = resolveMedia(u); return /images\.unsplash\.com/.test(r) ? r.replace(/([?&])w=\d+/, `$1w=${w}`) : r === u ? sized(u, w) : r; };
export function MediaThumb({ url, cls = 'mfield__thumb' }: { url: string; cls?: string }) {
  if (!url) return <span class={cls}><I n="image" s={16} /></span>;
  if (isVid(url)) return <span class={cls}><Still url={url} /></span>;
  if (/\.pdf(\?|$)/i.test(url)) return <span class={cls}><I n="file-text" s={16} /></span>;
  if (isHtml(url)) return <span class={cls}><I n="file-code" s={16} /></span>;
  return <span class={cls} style={{ backgroundImage: `url("${thumb(url)}")` }} />;
}

async function pick(kind: 'image' | 'video' | 'gif' | 'any' | 'pdf' | 'html', multiple = false): Promise<File[]> {
  return new Promise((res) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = kind === 'pdf' ? 'application/pdf' : ACCEPT[kind === 'video' ? 'video' : kind === 'gif' ? 'gif' : kind === 'any' ? 'any' : kind === 'html' ? 'html' : 'image'];
    inp.multiple = multiple;
    inp.onchange = () => res(Array.from(inp.files ?? []));
    inp.click();
  });
}
export async function uploadMany(files: File[], kind: 'image' | 'video' | 'gif' | 'any' | 'pdf' | 'html' = 'image') {
  const out: string[] = [];
  for (const f of files) {
    try { out.push(await uploadFile(f, { kind })); } catch (e) { toast(errText(e), 'err'); }
  }
  if (out.length) toast(`${out.length} file${out.length > 1 ? 's' : ''} added — publish to put ${out.length > 1 ? 'them' : 'it'} live.`, 'info');
  return out;
}
const dropFiles = (e: DragEvent) => Array.from(e.dataTransfer?.files ?? []);

export function useDrop(onFiles: (f: File[]) => void) {
  const [over, setOver] = useState(false);
  return {
    over,
    props: {
      onDragOver: (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); setOver(true); } },
      onDragLeave: () => setOver(false),
      onDrop: (e: DragEvent) => { const f = dropFiles(e); if (f.length) { e.preventDefault(); setOver(false); onFiles(f); } },
    },
  };
}

/** single media slot: thumbnail, name, upload/replace, pick from library, remove; accepts drops */
export function MediaField({ value, onChange, kind = 'image', label, allowClear = true, meta }: { value: string; onChange: (v: string) => void; kind?: 'image' | 'video' | 'gif' | 'any' | 'pdf' | 'html'; label?: string; allowClear?: boolean; meta?: string }) {
  const [lib, setLib] = useState(false);
  const [busy, setBusy] = useState(false);
  const up = async (files: File[]) => { setBusy(true); const [u] = await uploadMany(files.slice(0, 1), kind); setBusy(false); if (u) onChange(u); };
  const d = useDrop(up);
  const info = state.uploads[value];
  const body = (
    <div class={`mfield ${d.over ? 'is-drop' : ''}`} {...d.props}>
      <MediaThumb url={value} />
      <span class="mfield__text">
        <span class="mfield__name">{value ? fileName(value) : 'No file'}</span>
        <span class="mfield__meta">{meta ?? (info ? `New · ${(info.size / 1024).toFixed(0)} KB${info.width ? ` · ${info.width}×${info.height}` : ''}` : value ? (value.startsWith('http') ? 'External image' : 'In media library') : 'Drop a file or browse')}</span>
      </span>
      <span class="mfield__actions">
        <Btn sm kind="ghost" icon="upload" title={value ? 'Replace with a new file' : 'Upload'} busy={busy} onClick={async () => up(await pick(kind))} />
        {kind !== 'pdf' && <Btn sm kind="ghost" icon="images" title="Choose from library" onClick={() => setLib(true)} />}
        {allowClear && value && <Btn sm kind="ghost" icon="x" title="Remove" onClick={() => onChange('')} />}
      </span>
      {lib && <LibraryPicker kind={kind} onClose={() => setLib(false)} onPick={(u) => { onChange(u); setLib(false); }} />}
    </div>
  );
  return label ? <div class="field"><span class="field__label"><span>{label}</span></span>{body}</div> : body;
}

/** list of images: drag to reorder, remove, add (upload / library / drop) */
export function MediaStrip({ items, onChange, kind = 'image', selected, onSelect }: { items: string[]; onChange: (v: string[]) => void; kind?: 'image' | 'any'; selected?: number; onSelect?: (i: number) => void }) {
  const [lib, setLib] = useState(false);
  const [drag, setDrag] = useState(-1);
  const [over, setOver] = useState(-1);
  const add = async (files: File[]) => { const urls = await uploadMany(files, kind); if (urls.length) onChange([...items, ...urls]); };
  const d = useDrop(add);
  return (
    <div class="mstrip" {...d.props}>
      {items.map((u, i) => (
        <div class={`mstrip__item ${selected === i ? 'is-sel' : ''} ${over === i ? 'is-over' : ''}`} style={{ backgroundImage: isVid(u) ? undefined : `url("${thumb(u, 160)}")` }} draggable
          title={fileName(u)}
          onClick={() => onSelect?.(i)}
          onDragStart={(e) => { setDrag(i); e.dataTransfer!.effectAllowed = 'move'; e.dataTransfer!.setData('text/plain', String(i)); }}
          onDragOver={(e) => { if (drag >= 0) { e.preventDefault(); setOver(i); } }}
          onDragLeave={() => setOver(-1)}
          onDrop={(e) => { if (drag < 0) return; e.preventDefault(); e.stopPropagation(); const next = [...items]; const [m] = next.splice(drag, 1); next.splice(i, 0, m); onChange(next); setDrag(-1); setOver(-1); }}
          onDragEnd={() => { setDrag(-1); setOver(-1); }}>
          <button type="button" aria-label="Remove" onClick={(e) => { e.stopPropagation(); onChange(items.filter((_, k) => k !== i)); }}><I n="x" s={10} /></button>
        </div>
      ))}
      <button type="button" class={`mstrip__add ${d.over ? 'is-drop' : ''}`} title="Upload images" onClick={async () => add(await pick(kind, true))}><I n="plus" s={16} /></button>
      <button type="button" class="mstrip__add" title="Choose from library" onClick={() => setLib(true)}><I n="images" s={15} /></button>
      {lib && <LibraryPicker kind={kind} multiple onClose={() => setLib(false)} onPick={(u) => { onChange([...items, u]); }} onPickMany={(us) => { onChange([...items, ...us]); setLib(false); }} />}
    </div>
  );
}

let media: { of: unknown[]; list: string[] } | null = null;
/** every file there is; the same list until something changes */
export function allMedia(): string[] {
  const of = [state.draft, state.repoMedia, state.deletions, state.uploads];
  if (!media || media.of.some((v, i) => v !== of[i])) media = { of, list: findMedia() };
  return media.list;
}
function findMedia(): string[] {
  const d = state.draft;
  if (!d) return [];
  const set = new Set<string>();
  const add = (u: unknown) => { if (typeof u === 'string' && u && (/^\/media\//.test(u) || /^https?:\/\/.+\.(jpe?g|png|webp|gif|avif|svg|mp4|webm)|images\.unsplash\.com/i.test(u) || /^\/[\w.-]+\.(webp|jpe?g|png|svg|gif|pdf)$/.test(u))) set.add(u); };
  const walk = (o: unknown) => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') Object.entries(o).forEach(([k, v]) => { if (k !== 'media') walk(v); }); else add(o); };
  walk(d.site); walk(d.projects);
  for (const m of state.repoMedia) if (!state.deletions.includes(m.path)) set.add(m.url);
  for (const u of Object.keys(state.uploads)) if (!u.startsWith('ref:')) set.add(u); // not the notes board's pictures
  return [...set];
}

export function LibraryPicker({ onPick, onPickMany, onClose, kind = 'image', multiple }: { onPick: (u: string) => void; onPickMany?: (u: string[]) => void; onClose: () => void; kind?: string; multiple?: boolean }) {
  useStore(content);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<string[]>([]);
  const list = allMedia().filter((u) => (kind === 'html' ? isHtml(u) : isHtml(u) ? false : kind === 'video' ? isVid(u) : kind === 'pdf' ? /\.pdf/i.test(u) : !/\.pdf/i.test(u) && (kind === 'any' || kind === 'gif' || !isVid(u)))).filter((u) => fileName(u).toLowerCase().includes(q.toLowerCase()));
  const k2 = kind === 'video' ? 'video' : kind === 'gif' ? 'gif' : kind === 'html' ? 'html' : 'image';
  const up = async () => { const files = await pick(k2, !!multiple); const urls = await uploadMany(files, k2); if (urls.length) { if (multiple && onPickMany) onPickMany(urls); else onPick(urls[0]); } };
  return (
    <Modal wide onClose={onClose}>
      <div class="row" style={{ alignItems: 'center' }}>
        <h2 class="grow">Choose from library</h2>
        <div class="search"><I n="search" s={14} /><input placeholder="Search files" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} autoFocus /></div>
        <Btn kind="primary" icon="upload" onClick={up}>Upload</Btn>
      </div>
      <div class="asset-grid" style={{ maxHeight: '56vh', overflowY: 'auto', padding: '2px' }}>
        {list.map((u) => (
          <button key={u} type="button" class={`asset ${sel.includes(u) ? 'is-sel' : ''}`} onClick={() => { if (multiple) setSel((s) => (s.includes(u) ? s.filter((x) => x !== u) : [...s, u])); else onPick(u); }} onDblClick={() => onPick(u)}>
            <span class="asset__img" style={{ backgroundImage: isVid(u) ? undefined : `url("${thumb(u)}")` }}>{isVid(u) && <Still url={u} />}{state.uploads[u] && <span class="asset__badge asset__badge--new">New</span>}{!usageOf(u).length && !state.uploads[u] && <span class="asset__badge asset__badge--warn">Unused</span>}</span>
            <span class="asset__name">{fileName(u)}</span>
          </button>
        ))}
        {!list.length && <div class="empty" style={{ gridColumn: '1/-1' }}>No matching files. Upload one to get started.</div>}
      </div>
      {multiple && <div class="dialog__actions"><span class="grow muted">{sel.length} selected</span><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" disabled={!sel.length} onClick={() => onPickMany?.(sel)}>Add {sel.length || ''} image{sel.length === 1 ? '' : 's'}</Btn></div>}
    </Modal>
  );
}

/** 3×3 crop-focus picker (object-position) */
export function FocusGrid({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const opts = ['0% 0%', '50% 0%', '100% 0%', '0% 50%', '50% 50%', '100% 50%', '0% 100%', '50% 100%', '100% 100%'];
  const norm = (v: string) => v.replace('center', '50%').replace('top', '0%').replace('bottom', '100%').replace('left', '0%').replace('right', '100%');
  return <div class="focus-grid" role="radiogroup" aria-label="Crop focus">{opts.map((o) => <button type="button" aria-label={o} class={norm(value) === o ? 'is-on' : ''} onClick={() => onChange(o)} />)}</div>;
}

export const ago = (t: number | string) => {
  const ms = Date.now() - (typeof t === 'string' ? Date.parse(t) : t);
  const s = Math.round(ms / 1000);
  if (s < 10) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60); if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24); if (d === 1) return 'Yesterday';
  if (d < 7) return `${d} days ago`;
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: d > 300 ? 'numeric' : undefined });
};
