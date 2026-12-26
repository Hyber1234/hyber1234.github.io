import { useState } from 'preact/hooks';
import { useStore, content, setSite, edit } from '../store';
import type { Site } from '../../lib/types';
import { I, Card, Field, Text, Toggle, Slider, MediaField, MediaStrip, FocusGrid, Note, thumb } from '../ui';
import { TopBar, Header } from '../app';

type Blk = 'hero' | 'about' | 'projects' | 'mockups' | 'game' | 'email' | 'socials' | 'header';
const ACCENTS = ['#50ECFF', '#D4FF5A', '#FF8A3D', '#C792FF', '#F2F2F0'];

export function HomePage() {
  const s = useStore(content);
  const site = s.draft!.site;
  const [sel, setSel] = useState<Blk>('hero');
  const homeCovers = s.draft!.projects.filter((p) => p.homeCover && p.status === 'published');
  const homeCover = homeCovers[0];
  const coverNames = homeCovers.map((p) => p.title).join(', ');
  const projCover = homeCover?.cover || site.home.projectsCover;
  const setHome = <K extends keyof Site['home']>(k: K, v: Site['home'][K]) => edit((d) => { d.site.home[k] = v; }, `home.${String(k)}`);
  const setHero = <K extends keyof Site['hero']>(k: K, v: Site['hero'][K]) => edit((d) => { d.site.hero[k] = v; }, `hero.${String(k)}`);
  const B = ({ id, label, icon, img, style }: { id: Blk; label: string; icon: string; img?: string; style?: Record<string, string> }) => (
    <button type="button" class={`mblk ${sel === id ? 'is-on' : ''}`} style={{ backgroundImage: img ? `url("${thumb(img, 500)}")` : undefined, ...style }} onClick={() => setSel(id)} aria-pressed={sel === id}>
      <span class="mblk__tag"><I n={icon} s={12} />{label}</span>
    </button>
  );
  return (
    <div class="cms-page">
      <TopBar crumbs={[['Content'], ['Home page']]} site="/" />
      <Header title="Home page" sub="Click a block to edit what it shows. The grid layout itself stays fixed." />
      <div class="row" style={{ alignItems: 'flex-start', gap: '24px' }}>
        <div class="col">
          <Card title="Home layout" sub="Desktop grid · click a block">
            <div class="mock-bento">
              <B id="header" label="Header · logo, nav, heart" icon="panel-top" style={{ height: '34px' }} />
              <div style={{ display: 'flex', gap: '8px', height: '320px' }}>
                <div class="col" style={{ gap: '8px', flex: 1 }}><B id="about" label={site.home.aboutTitle} icon="user" img={site.home.aboutImage} style={{ flex: '1', backgroundPosition: site.home.aboutFocus }} /><B id="game" label="Logo game" icon="gamepad-2" style={{ height: '110px', background: '#08080a' }} /></div>
                <div class="col" style={{ gap: '8px', flex: 1 }}>
                  <button type="button" class={`mblk ${sel === 'hero' ? 'is-on' : ''}`} style={{ flex: '0 0 140px', justifyContent: 'center', alignItems: 'center', gap: '4px' }} onClick={() => setSel('hero')}>
                    <span class="mono" style={{ fontSize: '9px', color: '#ffffff80' }}>{site.hero.eyebrow}</span>
                    <span style={{ font: '700 20px/1 var(--display)', color: site.appearance.accent, letterSpacing: '-0.04em' }}>{site.hero.line1}</span>
                    <span style={{ font: '700 20px/1 var(--display)', letterSpacing: '-0.04em' }}>{site.hero.line2}</span>
                  </button>
                  <B id="projects" label={site.home.projectsTitle} icon="layers" img={projCover} style={{ flex: '1' }} />
                </div>
                <div class="col" style={{ gap: '8px', flex: 1 }}>
                  <B id="mockups" label="Mockups carousel" icon="gallery-horizontal" img={site.home.mockups[1]} style={{ flex: '1' }} />
                  <B id="email" label="Email" icon="mail" style={{ height: '50px' }} />
                  <B id="socials" label="Socials" icon="at-sign" style={{ height: '46px' }} />
                </div>
              </div>
            </div>
          </Card>
          <Card title="Mockups carousel" sub={`${site.home.mockups.length} images · drag to reorder · shown in this order on the home page`}>
            <MediaStrip items={site.home.mockups} onChange={(v) => setHome('mockups', v)} />
            {site.home.mockups.length < 3 && <Note kind="warn">Add at least 3 images so the carousel can loop smoothly.</Note>}
            <Slider label="Drift speed" value={site.home.carouselSpeed} min={0.2} max={2.5} step={0.1} onInput={(v) => setHome('carouselSpeed', v)} fmt={(v) => `${v.toFixed(1)}×`} />
          </Card>
        </div>
        <div class="col" style={{ width: '400px', flex: 'none' }}>
          {sel === 'hero' && <Card title="Hero" sub="The big headline block in the middle of the home page">
            <Field label="Eyebrow"><Text value={site.hero.eyebrow} onInput={(v) => setHero('eyebrow', v)} /></Field>
            <Field label="Headline line 1" hint="accent colour"><Text value={site.hero.line1} onInput={(v) => setHero('line1', v)} /></Field>
            <Field label="Headline line 2"><Text value={site.hero.line2} onInput={(v) => setHero('line2', v)} /></Field>
            <div class="field"><span class="field__label"><span>Accent colour</span></span>
              <div class="swatches">
                {ACCENTS.map((c) => <button type="button" class={`swatch ${site.appearance.accent.toLowerCase() === c.toLowerCase() ? 'is-on' : ''}`} style={{ background: c }} aria-label={c} onClick={() => edit((d) => { d.site.appearance.accent = c; })} />)}
                <label class="swatch swatch-pick" title="Custom colour"><input type="color" value={site.appearance.accent} onInput={(e) => edit((d) => { d.site.appearance.accent = (e.target as HTMLInputElement).value; }, 'accent')} /></label>
                <span class="mono small faint">{site.appearance.accent}</span>
              </div>
            </div>
            <Toggle on={site.hero.scatter} onChange={(v) => setHero('scatter', v)} label="Letters react to the cursor" />
            <Toggle on={site.hero.fitOneLine} onChange={(v) => setHero('fitOneLine', v)} label="Fit headline to one line on wide screens" />
          </Card>}
          {sel === 'about' && <Card title="About me card" sub="Opens the About panel">
            <Field label="Card title"><Text value={site.home.aboutTitle} onInput={(v) => setHome('aboutTitle', v)} /></Field>
            <MediaField label="Card image" value={site.home.aboutImage} onChange={(v) => setHome('aboutImage', v)} allowClear={false} />
            <div class="toggle-row"><div><b>Crop focus</b><span>Which part stays in view</span></div><FocusGrid value={site.home.aboutFocus} onChange={(v) => setHome('aboutFocus', v)} /></div>
            <a class="link-btn" href="#/about"><I n="user" s={13} />Edit the About panel</a>
          </Card>}
          {sel === 'projects' && <Card title="Projects card" sub="Grows into the Projects panel banner">
            <Field label="Card title"><Text value={site.home.projectsTitle} onInput={(v) => setHome('projectsTitle', v)} /></Field>
            <MediaField label="Card image" value={site.home.projectsCover} onChange={(v) => setHome('projectsCover', v)} allowClear={false} />
            {homeCover ? <Note>{homeCovers.length > 1 ? <>Cycling through the covers of <b>{coverNames}</b></> : <>Currently showing the cover of <b>{homeCover.title}</b></>} (set in Projects → Home card). Turn those off to use the image above.</Note> : <span class="small faint">Tip: in Projects you can show project covers here instead — pick several and the card cycles through them.</span>}
            <a class="link-btn" href="#/projects"><I n="layers" s={13} />Manage projects</a>
          </Card>}
          {sel === 'mockups' && <Card title="Mockups carousel" sub="Drifting row of images on the right">
            <Note>Edit the images and speed in the card below the layout map.</Note>
            <MediaStrip items={site.home.mockups} onChange={(v) => setHome('mockups', v)} />
          </Card>}
          {sel === 'game' && <Card title="Logo game" sub="Drag, throw and blast the logos">
            <Toggle on={site.home.survival} onChange={(v) => setHome('survival', v)} label="Fullscreen survival mode" desc="Shows the fullscreen button on desktop" />
            {site.home.survival && <Field label="World record server" hint="optional" error={site.home.recordApi && !/^https:\/\/[^/\s]+/.test(site.home.recordApi) ? 'Use the full https:// address of the deployed worker.' : ''}>
              <Text value={site.home.recordApi ?? ''} onInput={(v) => setHome('recordApi', v.trim())} mono icon="globe" placeholder="https://logo-record.<you>.workers.dev" />
            </Field>}
            {site.home.survival && <span class="small faint">The address of the record server from the repo's worker/ folder (see its README). Leave empty to hide the world record.</span>}
            <Toggle on={site.appearance.gameSounds} onChange={(v) => edit((d) => { d.site.appearance.gameSounds = v; })} label="Sounds on by default" desc="Visitors can still mute; phones are always silent" />
          </Card>}
          {sel === 'email' && <Card title="Email" sub="Bottom-right block"><span class="mono small">{site.contact.email}</span><a class="btn" href="#/socials"><I n="at-sign" s={14} />Edit in Socials & contact</a></Card>}
          {sel === 'socials' && <Card title="Socials" sub={`${site.socials.filter((x) => x.visible).length} visible links`}><a class="btn" href="#/socials"><I n="at-sign" s={14} />Edit in Socials & contact</a></Card>}
          {sel === 'header' && <Card title="Header" sub="Logo, Projects / About links and the heart toggle"><Note>The header is part of the site's structure. Its links always point to your Projects and About panels.</Note></Card>}
          <Card title="Also on this page">
            {([['user', site.home.aboutTitle + ' card', `${site.home.aboutImage.split('/').pop()} · focus ${site.home.aboutFocus}`, 'about'], ['layers', 'Projects card', homeCovers.length > 1 ? `${homeCovers.length} covers, cycling` : homeCover ? `Cover of ${homeCover.title}` : 'Own image', 'projects'], ['mail', 'Email', site.contact.email, 'email'], ['gamepad-2', 'Logo game', `Survival ${site.home.survival ? 'on' : 'off'} · sounds ${site.appearance.gameSounds ? 'on' : 'off'}`, 'game']] as const).map(([ic, t, v, id]) => (
              <button type="button" class="toggle-row" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', textAlign: 'left' }} onClick={() => setSel(id as Blk)}>
                <span style={{ width: '28px', height: '28px', borderRadius: '8px', background: '#ffffff0a', display: 'grid', placeItems: 'center', flex: 'none' }}><I n={ic} s={14} /></span>
                <div><b style={{ fontWeight: 600 }}>{t}</b><span class="ellipsis">{v}</span></div>
                <I n="chevron-right" s={14} />
              </button>
            ))}
          </Card>
        </div>
      </div>
    </div>
  );
}
export { setSite };
