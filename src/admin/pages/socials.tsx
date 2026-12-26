import { useState } from 'preact/hooks';
import { useStore, content, edit, isEmail, isUrl } from '../store';
import { SOCIAL_PLATFORMS, type SocialLink } from '../../lib/types';
import { I, Btn, Card, Field, Text, Toggle, Note } from '../ui';
import { TopBar, Header } from '../app';

const ICON: Record<string, string> = Object.fromEntries(['linkedin', 'behance', 'instagram', 'dribbble', 'github', 'x', 'youtube', 'tiktok', 'figma', 'medium'].map((k) => [k, `brand-${k}`]));
const homepageOnly = (u: string) => { try { const x = new URL(u); return x.pathname === '/' || x.pathname === ''; } catch { return false; } };
const wrongHost = (l: SocialLink) => { try { const h = new URL(l.href).hostname.replace(/^www\./, ''); const want = SOCIAL_PLATFORMS[l.platform]?.host; return !!want && !h.endsWith(want) && !(l.platform === 'x' && h.endsWith('twitter.com')); } catch { return false; } };

export function SocialsPage() {
  const s = useStore(content);
  const site = s.draft!.site;
  const c = site.contact;
  const links = site.socials;
  const [drag, setDrag] = useState(-1);
  const setLinks = (v: SocialLink[], key = '') => edit((d) => { d.site.socials = v; }, key);
  const upd = (i: number, patch: Partial<SocialLink>, key = '') => setLinks(links.map((l, k) => (k === i ? { ...l, ...patch } : l)), key);
  const warn = links.filter((l) => l.href && isUrl(l.href) && homepageOnly(l.href));
  const emailBad = !isEmail(c.email);
  return (
    <div class="cms-page">
      <TopBar crumbs={[['Content'], ['Socials & contact']]} site="/" />
      <Header title="Socials & contact" sub="Your email and social links on the home page and in the About panel." />
      <div class="row" style={{ alignItems: 'flex-start', gap: '24px' }}>
        <div class="col">
          <Card title="Email">
            <Field label="Address" hint={emailBad ? 'invalid' : 'valid'} hintKind={emailBad ? 'bad' : 'ok'} error={emailBad ? 'Enter a valid email address.' : ''}>
              <Text value={c.email} onInput={(v) => edit((d) => { d.site.contact.email = v.trim(); }, 'email')} icon="mail" mono bad={emailBad} />
            </Field>
            <Toggle on={c.showCopy} onChange={(v) => edit((d) => { d.site.contact.showCopy = v; })} label="Show copy button" />
            <Toggle on={c.mailto} onChange={(v) => edit((d) => { d.site.contact.mailto = v; })} label="Open mail app on click" />
          </Card>
          <Card title="Social links" sub="Shown as icon tiles next to the diagonal lines bar · drag to reorder" right={<button type="button" class="link-btn" onClick={() => setLinks([...links, { platform: Object.keys(SOCIAL_PLATFORMS).find((p) => !links.some((l) => l.platform === p)) ?? 'github', href: 'https://', visible: true }])}><I n="plus" s={14} />Add link</button>}>
            {links.map((l, i) => {
              const bad = !!l.href && l.href !== 'https://' && !isUrl(l.href);
              const home = !bad && isUrl(l.href) && homepageOnly(l.href);
              const host = !bad && wrongHost(l);
              return (
                <div class="row" style={{ alignItems: 'center', gap: '10px', opacity: l.visible ? 1 : 0.55 }} draggable onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (drag < 0 || drag === i) return; const n = [...links]; const [m] = n.splice(drag, 1); n.splice(i, 0, m); setLinks(n); setDrag(-1); }}>
                  <span style={{ flex: 'none', color: '#ffffff33', cursor: 'grab', display: 'grid' }} title="Drag to reorder"><I n="grip-vertical" s={14} /></span>
                  <span class="input" style={{ flex: '0 0 170px' }}>
                    <I n={ICON[l.platform] ?? 'link'} s={14} />
                    <select value={l.platform} onChange={(e) => upd(i, { platform: (e.target as HTMLSelectElement).value })}>{Object.entries(SOCIAL_PLATFORMS).map(([k, v]) => <option value={k}>{v.label}</option>)}</select>
                    <I n="chevron-down" s={12} />
                  </span>
                  <Text value={l.href} onInput={(v) => upd(i, { href: v.trim() }, `soc${i}`)} mono bad={bad} trail={home || host ? <span title={home ? 'Points to a homepage, not your profile' : `Not a ${SOCIAL_PLATFORMS[l.platform]?.label} link`} style={{ color: '#FFB547', display: 'grid' }}><I n="triangle-alert" s={13} /></span> : undefined} />
                  <button type="button" role="switch" aria-checked={l.visible} aria-label={`Show ${l.platform}`} class={`toggle ${l.visible ? 'is-on' : ''}`} onClick={() => upd(i, { visible: !l.visible })} />
                  <Btn kind="ghost" sm icon="trash-2" aria-label="Remove link" style={{ flex: 'none' }} onClick={() => setLinks(links.filter((_, k) => k !== i))} />
                </div>
              );
            })}
            {!links.length && <span class="small faint">No social links yet.</span>}
            {warn.length > 0 && <Note kind="warn">{warn.length} link{warn.length > 1 ? 's point' : ' points'} to a homepage, not your profile. Add your username so visitors land on your page.</Note>}
          </Card>
        </div>
        <div class="col" style={{ width: '400px', flex: 'none' }}>
          <Card title="Preview" sub="Home page, bottom-right blocks">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '14px', borderRadius: '10px', background: '#071414' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '14px', borderRadius: '12px', background: '#f2f2f0', color: '#0a0a0a' }}>
                <I n="mail" s={15} /><span class="grow ellipsis" style={{ fontSize: '13px' }}>{c.email}</span>
                {c.showCopy && <span style={{ width: '28px', height: '28px', borderRadius: '8px', background: '#0a0a0a', color: '#fff', display: 'grid', placeItems: 'center' }}><I n="copy" s={13} /></span>}
              </div>
              <div style={{ display: 'flex', gap: '8px', height: '46px' }}>
                {links.filter((l) => l.visible && l.href).map((l) => <span style={{ width: '46px', borderRadius: '12px', background: '#0c1a1c', border: '1px solid #ffffff14', display: 'grid', placeItems: 'center' }}><I n={ICON[l.platform] ?? 'link'} s={17} /></span>)}
                {site.linesBar && <span style={{ flex: 1, borderRadius: '99px', border: '1px solid #ffffff14', background: 'repeating-linear-gradient(-45deg, #6e6e6e55 0 2px, transparent 2px 10px)' }} />}
              </div>
            </div>
          </Card>
          <Card title="Diagonal lines bar"><Toggle on={site.linesBar} onChange={(v) => edit((d) => { d.site.linesBar = v; })} label="Show the animated lines bar" desc="When off, the social tiles share the row" /></Card>
        </div>
      </div>
    </div>
  );
}
