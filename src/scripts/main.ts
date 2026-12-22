import { applyPreview, initEditChip } from './cms-bridge';
import { initBlocks } from './blocks';
import { initPlayground } from './playground';
import { runIntro } from './intro';
import { initLogoHover } from './logo-hover';
import { initPointerEffects } from './proximity';
import { initHero } from './hero';
import { initHeart } from './heart';
import { initRouter, homeHidden } from './router';
import { initWaves } from './text';
import { fxOff } from './fx';
import { initPerfOverlay } from './perf-overlay';
import { initCursor } from './cursor';
import { bootCheck, getKnobs, onKnobs, startGovernor } from './perf';

const cursorFx = !document.documentElement.classList.contains('no-cursor-fx');
applyPreview(); // ?preview: show the CMS draft before anything reads the DOM (cards, tilt, waves)
if (cursorFx) initPointerEffects();
import { isGameMuted, setGameMuted, onGameMuteChange } from './audio';

/* ---------- Mini-game mute button ---------- */
document.querySelectorAll<HTMLButtonElement>('.playground__mute').forEach((btn) => {
  const show = (m: boolean) => {
    btn.classList.toggle('is-muted', m);
    btn.setAttribute('aria-pressed', String(m));
    btn.setAttribute('aria-label', m ? 'Unmute game sounds' : 'Mute game sounds');
  };
  show(isGameMuted());
  onGameMuteChange(show);
  // don't let a press on the button start a charge / grab in the game underneath. The
  // physics mouse (matter-js) calls preventDefault on touchstart, which on phones cancels
  // the tap's click — so touch/mouse down events must not reach it either.
  for (const type of ['pointerdown', 'mousedown', 'touchstart'] as const) {
    btn.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
  }
  btn.addEventListener('click', () => setGameMuted(!isGameMuted()));
});
import { initCarousel } from './carousel';
import { initAboutLogos } from './about-logos';
import { initOverscroll } from './overscroll';
import { initFluid } from './fluid';
import { initHomeCovers } from './home-covers';
import { initCardVideo } from './card-video';

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- Copy email ---------- */
document.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach((btn) => {
  let timer: number | undefined;
  btn.addEventListener('click', async () => {
    const text = btn.dataset.copy ?? '';
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = Object.assign(document.createElement('textarea'), { value: text });
      document.body.append(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    btn.classList.add('is-copied');
    btn.setAttribute('aria-label', 'Email copied');
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      btn.classList.remove('is-copied');
      btn.setAttribute('aria-label', 'Copy email address');
    }, 1600);
  });
});

/* ---------- Logo playground (rigid-body physics) ---------- */
// the logo playground starts when the page is revealed, so the logos drop in on cue
document.querySelectorAll<HTMLButtonElement>('.heart').forEach(initHeart);
initPerfOverlay();
if (cursorFx) initCursor();
initBlocks();
initEditChip();
initWaves(); // global wave text entrance (text.ts) — before the views start
initRouter();
initHomeCovers();
initCardVideo();
// hero headline: fitted before the intro so its size never jumps
document.querySelectorAll<HTMLElement>('.hero').forEach(initHero);
const loaded = bootCheck(); // is this device up to the full page? (perf.ts)
runIntro(() => {
  loaded(); // the verdict, right before anything is shown
  startGovernor(); // measures this device's real frame pacing and adapts only what it must
  document.querySelectorAll<HTMLElement>('.playground').forEach(initPlayground);
  // header logo hover animation: build its frames once the page is up
  const logo = document.querySelector<HTMLElement>('.header__logo');
  if (logo) {
    const labLogo = document.querySelector<HTMLElement>('.lab__logo');
    const go = () => { initLogoHover(logo); if (labLogo) initLogoHover(labLogo, undefined, { navigate: true }); };
    if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 3000 });
    else setTimeout(go, 1500);
  }
});

/* ---------- Mockups carousel (drag, flick, wheel) ---------- */
document.querySelectorAll<HTMLElement>('.mockups').forEach(initCarousel);
initAboutLogos();

/* ---------- Black liquid background (fluid simulation) ---------- */
{
  const bg = document.querySelector<HTMLCanvasElement>('.liquid-bg');
  // real fluid simulation (WebGL2); falls back to the procedural liquid shader
  if (bg && !initFluid(bg)) {
    const fresh = bg.cloneNode() as HTMLCanvasElement; // a canvas can't switch context type
    bg.replaceWith(fresh);
    runShader(fresh, '/grain-gradient.glsl'); // WebGL1 fallback: the same grain gradient, without glass
  }
}

/* ---------- Rubber-band overscroll at the bottom ---------- */
{
  const page = document.querySelector<HTMLElement>('.page');
  const msg = document.querySelector<HTMLElement>('.overscroll-msg');
  if (page && msg) initOverscroll(page, msg);
  // the desktop Projects view: its grid fits the screen, so pulling down on it shows the
  // same "Nothing down here" under the panel (phones/tablets scroll the grid natively)
  const panel = document.querySelector<HTMLElement>('#projects');
  const grid = panel?.querySelector<HTMLElement>('.projects__grid');
  if (panel && grid && msg) {
    const wide = matchMedia('(min-width: 1100px)');
    const o = initOverscroll(panel, msg, {
      enabled: () => wide.matches && panel.classList.contains('is-open') && !panel.classList.contains('is-animating') && !panel.classList.contains('is-staging'),
      atBottom: () => grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 1,
      touch: false,
      labelZ: '39',
    });
    window.addEventListener('viewchange', () => o.reset());
  }
}

/* ---------- GLSL shader canvases (same .glsl files as the design) ---------- */
type Uniforms = Record<string, number | number[]>;

const hexToVec4 = (hex: string) => {
  const h = hex.replace('#', '');
  const n = (i: number) => parseInt(h.slice(i, i + 2), 16) / 255;
  return [n(0), n(2), n(4), h.length >= 8 ? n(6) : 1];
};

const shaderSettings: Record<string, Uniforms> = {
  '/grain-gradient.glsl': {
    u_speed: 1.41, u_grain: 0.045, u_grainSize: 1, u_grainSpeed: 1.54, u_opacity: 0.3, u_halftone: 1, u_dotSpacing: 6.64,
    u_c0: hexToVec4('#071414').slice(0, 3), u_c1: hexToVec4('#0C3B42').slice(0, 3), u_c2: hexToVec4('#2CB4D2').slice(0, 3),
    u_c3: hexToVec4('#A6D6F3').slice(0, 3), u_c4: hexToVec4('#C4E1F2').slice(0, 3),
  },
  '/diagonal-stripes.glsl': {
    // matches the "Tinted Glass" diagonal-lines bar on the canvas (spacing in CSS px)
    u_spacing: 27.52,
    u_thickness: 0.05,
    u_speed: 19,
    u_line: hexToVec4('#6E6E6E'),
    u_bg: [0, 0, 0, 0], // transparent so the liquid background shows through
  },
};

async function runShader(canvas: HTMLCanvasElement, url: string) {
  const gl = canvas.getContext('webgl', { premultipliedAlpha: false, antialias: true });
  if (!gl) return;
  const fragSrc = await (await fetch(url)).text();
  const vertSrc = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';

  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, vertSrc));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fragSrc));
  gl.linkProgram(prog);
  gl.useProgram(prog);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const uRes = gl.getUniformLocation(prog, 'u_resolution');
  const uSpacing = gl.getUniformLocation(prog, 'u_spacing');
  const baseSpacing = Number(shaderSettings[url]?.u_spacing ?? 0);
  const uTime = gl.getUniformLocation(prog, 'u_time');
  for (const [name, value] of Object.entries(shaderSettings[url] ?? {})) {
    const l = gl.getUniformLocation(prog, name);
    if (!l) continue;
    if (typeof value === 'number') gl.uniform1f(l, value);
    else if (value.length === 4) gl.uniform4fv(l, value);
    else if (value.length === 3) gl.uniform3fv(l, value);
    else gl.uniform2fv(l, value);
  }

  const start = performance.now();
  let lastDraw = -1e9;
  let cw = canvas.clientWidth, ch = canvas.clientHeight; // asking for these every frame forced a layout
  new ResizeObserver(() => { cw = canvas.clientWidth; ch = canvas.clientHeight; }).observe(canvas);
  const frame = (now: number) => {
    // the governor may cap this to 30 fps at 1× pixels, or a still frame, on a struggling GPU
    const k = getKnobs();
    const high = !k.smallFps;
    const still = reduceMotion || k.frozen;
    if (homeHidden()) { stopped = true; return; }
    if (fxOff('stripes')) { requestAnimationFrame(frame); return; }
    if (!high && !still && now - lastDraw < 1000 / k.smallFps - 2) { requestAnimationFrame(frame); return; }
    lastDraw = now;
    const dpr = high ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    const w = Math.round(cw * dpr);
    const h = Math.round(ch * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.uniform2f(uRes, w, h);
    if (uSpacing) gl.uniform1f(uSpacing, baseSpacing * dpr); // spacing is set in CSS px
    gl.uniform1f(uTime, reduceMotion ? 0 : ((now - start) / 1000) * dpr);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (!still && !homeHidden()) requestAnimationFrame(frame); else stopped = true;
  };
  let stopped = false;
  // paused while a view covers the home page
  const resume = () => { if (stopped && !homeHidden()) { stopped = false; requestAnimationFrame(frame); } };
  window.addEventListener('viewchange', resume);
  onKnobs(resume);
  window.addEventListener('resize', () => { if (getKnobs().frozen || reduceMotion) requestAnimationFrame(frame); });
  requestAnimationFrame(frame);
}

document.querySelectorAll<HTMLCanvasElement>('canvas[data-shader]').forEach((c) => runShader(c, c.dataset.shader!));
