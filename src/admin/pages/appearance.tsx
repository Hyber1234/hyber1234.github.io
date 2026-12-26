import { useStore, content, edit, state, setPref } from '../store';
import { FONTS, type Site } from '../../lib/types';
import { I, Btn, Card, Field, Toggle, Slider, Seg, Select, thumb } from '../ui';
import { TopBar, Header } from '../app';

const DEFAULTS: Site['appearance'] = { accent: '#50ecff', palette: ['#071414', '#0C3B42', '#2CB4D2', '#A6D6F3', '#C4E1F2'], speed: 1.41, grain: 0.045, opacity: 0.3, halftone: true, glassStrength: 0.36, frost: 22.8, refraction: 16, headingFont: 'Syne', bodyFont: 'Inter Tight', intro: true, wave: true, cursor: true, gameSounds: true, quality: 'auto' };
const ACCENTS = ['#50ECFF', '#D4FF5A', '#FF8A3D', '#C792FF', '#F2F2F0'];

function loadFont(f: string) {
  const id = `gf-${f.replace(/ /g, '-')}`;
  if (document.getElementById(id)) return;
  const l = document.createElement('link');
  l.id = id; l.rel = 'stylesheet';
  l.href = `https://fonts.googleapis.com/css2?family=${f.replace(/ /g, '+')}:wght@400;500;600;700&display=swap`;
  document.head.append(l);
}

export function AppearancePage() {
  const s = useStore(content);
  const ap = s.draft!.site.appearance;
  const set = <K extends keyof Site['appearance']>(k: K, v: Site['appearance'][K]) => edit((d) => { d.site.appearance[k] = v; }, `ap.${String(k)}`);
  [...FONTS.heading, ...FONTS.body, ...FONTS.cms].forEach(loadFont);
  const changed = JSON.stringify(ap) !== JSON.stringify(state.remote?.site.appearance);
  return (
    <div class="cms-page">
      <TopBar crumbs={[['Site'], ['Appearance']]} site="/">
        <Btn icon="rotate-ccw" onClick={() => { if (confirm('Reset background, glass, colour, fonts and motion to the original defaults?')) edit((d) => { d.site.appearance = { ...DEFAULTS }; }); }}>Reset to defaults</Btn>
      </TopBar>
      <Header title="Appearance" sub="Background, glass, colour and motion for the whole site." />
      <div class="row" style={{ alignItems: 'flex-start', gap: '24px' }}>
        <div class="col">
          <Card title="Background" sub="Animated grain gradient behind every page">
            <div style={{ display: 'flex', height: '40px', borderRadius: '9px', overflow: 'hidden' }}>
              {ap.palette.map((c, i) => (
                <label style={{ flex: 1, background: c, position: 'relative', cursor: 'pointer' }} title={`Colour ${i + 1} — click to change`}>
                  <input type="color" value={c} onInput={(e) => set('palette', ap.palette.map((x, k) => (k === i ? (e.target as HTMLInputElement).value : x)))} style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }} />
                </label>
              ))}
            </div>
            <div style={{ display: 'flex' }}>{ap.palette.map((c) => <span class="mono small faint" style={{ flex: 1 }}>{c.toUpperCase()}</span>)}</div>
            <Slider label="Drift speed" value={ap.speed} min={0} max={4} step={0.01} onInput={(v) => set('speed', v)} fmt={(v) => v.toFixed(2)} />
            <Slider label="Grain" value={ap.grain} min={0} max={0.15} step={0.005} onInput={(v) => set('grain', v)} fmt={(v) => v.toFixed(3)} />
            <Slider label="Opacity" value={ap.opacity} min={0.05} max={1} step={0.01} onInput={(v) => set('opacity', v)} fmt={(v) => v.toFixed(2)} />
            <Toggle on={ap.halftone} onChange={(v) => set('halftone', v)} label="Halftone dots" />
          </Card>
          <Card title="Glass panels" sub="Tinted, frosted glass on the header, hero and socials">
            <Slider label="Tint strength" value={ap.glassStrength} min={0} max={0.9} step={0.01} onInput={(v) => set('glassStrength', v)} fmt={(v) => v.toFixed(2)} />
            <Slider label="Frost" value={ap.frost} min={0} max={40} step={0.2} onInput={(v) => set('frost', v)} fmt={(v) => v.toFixed(1)} />
            <Slider label="Refraction" value={ap.refraction} min={0} max={40} step={0.5} onInput={(v) => set('refraction', v)} fmt={(v) => v.toFixed(1)} />
          </Card>
        </div>
        <div class="col">
          <Card title="Colour & type">
            <div class="toggle-row"><div><b>Accent</b><span>Headline, links, highlights</span></div>
              <div class="swatches">
                {ACCENTS.map((c) => <button type="button" class={`swatch ${ap.accent.toLowerCase() === c.toLowerCase() ? 'is-on' : ''}`} style={{ background: c }} aria-label={c} onClick={() => set('accent', c)} />)}
                <label class="swatch swatch-pick" title="Custom colour"><input type="color" value={ap.accent} onInput={(e) => set('accent', (e.target as HTMLInputElement).value)} /></label>
              </div>
            </div>
            <div class="row">
              {(['heading', 'body'] as const).map((role) => {
                const v = role === 'heading' ? ap.headingFont : ap.bodyFont;
                return (
                  <div class="card" style={{ padding: '12px', gap: '6px', background: '#0b0b0e' }}>
                    <span class="mono" style={{ fontSize: '9px', letterSpacing: '1px', color: '#ffffff4d' }}>{role.toUpperCase()}</span>
                    <span style={{ fontFamily: `'${v}'`, fontWeight: role === 'heading' ? 700 : 500, fontSize: '22px' }}>Aa Gordan</span>
                    <Select value={v} onChange={(f) => set(role === 'heading' ? 'headingFont' : 'bodyFont', f)} options={FONTS[role].map((f) => ({ value: f, label: f }))} />
                  </div>
                );
              })}
            </div>
          </Card>
          <Card title="CMS interface font" sub="Only changes this editor — your published site keeps the fonts above">
            <div class="row" style={{ alignItems: 'center' }}>
              <span style={{ fontFamily: `'${s.prefs.uiFont}'`, fontSize: '20px', fontWeight: 600, flex: 'none' }}>Aa Editor</span>
              <Select value={s.prefs.uiFont} onChange={(f) => { loadFont(f); setPref('uiFont', f); }} options={FONTS.cms.map((f) => ({ value: f, label: f }))} icon="type" />
            </div>
            <span class="small faint">Saved in this browser and remembered next time you sign in. Labels and badges use Poppins.</span>
          </Card>
          <Card title="Motion">
            <Toggle on={ap.intro} onChange={(v) => set('intro', v)} label="Intro animation" desc="Logo video and outline draw on first visit" />
            <Toggle on={ap.wave} onChange={(v) => set('wave', v)} label="Wave text entrance" desc="Letters rise in one by one in panels and project pages" />
            <Toggle on={ap.cursor} onChange={(v) => set('cursor', v)} label="Cursor effects" desc="Custom cursor, border shine and card tilt" />
            <Toggle on={ap.gameSounds} onChange={(v) => set('gameSounds', v)} label="Logo game sounds" desc="Default for new visitors; off on phones regardless" />
            <Field label="Quality"><Seg value={ap.quality} onChange={(v) => set('quality', v)} options={[{ value: 'auto', label: 'Auto' }, { value: 'high', label: 'High' }, { value: 'low', label: 'Low' }]} /></Field>
          </Card>
        </div>
        <div class="col" style={{ width: '340px', flex: 'none' }}>
          <Card title="Live preview" right={<a class="btn btn--icon btn--ghost" href="/?preview" target="_blank" rel="noopener" title="Open full preview" onClick={() => import('../store').then((m) => m.previewPayload())}><I n="maximize-2" s={14} /></a>}>
            <div style={{ height: '230px', borderRadius: '10px', padding: '10px', display: 'flex', flexDirection: 'column', gap: '6px', background: `radial-gradient(ellipse at 60% 80%, ${ap.palette[3]} 0%, ${ap.palette[2]} 18%, ${ap.palette[1]} 45%, ${ap.palette[0]} 75%)`, position: 'relative', overflow: 'hidden' }}>
              {ap.halftone && <span style={{ position: 'absolute', inset: 0, backgroundImage: 'radial-gradient(circle, rgba(0,0,0,.35) 1px, transparent 1.5px)', backgroundSize: '6px 6px', opacity: Math.min(1, ap.opacity * 2) }} />}
              <span style={{ position: 'relative', height: '22px', borderRadius: '8px', background: `rgba(1,15,18,${0.3 + ap.glassStrength})`, border: '1px solid #ffffff1f', backdropFilter: `blur(${ap.frost / 2}px)` }} />
              <div style={{ position: 'relative', display: 'flex', gap: '6px', flex: 1 }}>
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}><span style={{ flex: 1, borderRadius: '8px', background: `url("${thumb(s.draft!.site.home.aboutImage, 300)}") center / cover` }} /><span style={{ height: '70px', borderRadius: '8px', background: '#08080a' }} /></div>
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <span style={{ flex: 1, borderRadius: '8px', padding: '8px', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', background: `rgba(1,15,18,${0.3 + ap.glassStrength})`, border: '1px solid #ffffff1f', backdropFilter: `blur(${ap.frost / 2}px)` }}>
                    <span style={{ fontFamily: `'${ap.headingFont}'`, fontWeight: 700, fontSize: '13px', color: ap.accent }}>{s.draft!.site.hero.line1}</span>
                    <span style={{ fontFamily: `'${ap.headingFont}'`, fontWeight: 700, fontSize: '13px' }}>{s.draft!.site.hero.line2}</span>
                  </span>
                  <span style={{ height: '24px', borderRadius: '8px', background: `rgba(1,15,18,${0.3 + ap.glassStrength})`, border: '1px solid #ffffff1f' }} />
                </div>
              </div>
            </div>
            <span class="small faint">{changed ? 'Changes preview here and with Preview; nothing goes live until you publish.' : 'Matches the live site.'}</span>
          </Card>
        </div>
      </div>
    </div>
  );
}
