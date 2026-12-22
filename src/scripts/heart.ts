/**
 * Header heart: click to set it on fire, click again to put it out. State is remembered.
 *
 * The heart and its flames are rendered by a fragment shader, so the fire is truly
 * animated rather than a moving picture: rising fractal noise drags the heart's outline
 * upward into tongues of flame that split, merge and flicker every frame.
 *   - back fire: wraps the whole heart, deep blue at the roots → cyan at the tips
 *   - heart: white outline when off; on ignite it fills with white from the bottom up
 * Cartoon style: smooth two-octave noise and flat colour bands with crisp edges.
 * Lighting: fill rises first, then the fire swells up. Putting out: the fire sinks
 * first, then the fill drains. A spark burst / smoke puff (DOM) marks each click.
 */
import { getKnobs, onKnobs } from './perf';
import { fxOff } from './fx';

const KEY = 'heart-lit';
const SPARKS = 12;
const RATE = { FILL: 5, FIRE: 4.5 }; // easing speeds (per second)

const VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uTime, uFire, uFill;
// the flame's three colours (outer → inner): blue by default, a project's own colours on its page
uniform vec3 uC1, uC2, uC3;

float dot2(vec2 v) { return dot(v, v); }
// heart signed distance, looked up from a distance field of the Phosphor heart (built in
// JS): tip at (0,0), lobes up to y≈1.03, width 1.2. Outside the field: rough distance.
uniform sampler2D uHeart;
float sdHeart(vec2 p) {
  vec2 uv = (p - vec2(-0.85, -0.3)) / 1.7;
  float d = (texture2D(uHeart, clamp(uv, 0.0, 1.0)).r - 0.5) * 1.0;
  vec2 o = max(abs(uv - 0.5) - 0.5, 0.0) * 1.7;
  return d + length(o);
}
// teardrop: round base of radius r1 tapering to a point (r2) at height h (Inigo Quilez)
float sdTear(vec2 p, float r1, float r2, float h) {
  p.x = abs(p.x);
  float b = (r1 - r2) / h, a = sqrt(1.0 - b * b), k = dot(p, vec2(-b, a));
  if (k < 0.0) return length(p) - r1;
  if (k > a * h) return length(p - vec2(0.0, h)) - r2;
  return dot(p, vec2(a, b)) - r1;
}
float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
// one cartoon tongue: rooted at 'base', leaning 'tilt' radians, height pulsing and its
// body wiggling more toward the tip, so it sways and stretches like a drawn flame
float tongue(vec2 p, vec2 base, float r, float h, float tilt, float ph, float t) {
  vec2 q = p - base;
  float c = cos(tilt), s = sin(tilt);
  q = vec2(c * q.x + s * q.y, -s * q.x + c * q.y);
  float pulse = 1.0 + 0.16 * sin(t * 5.3 + ph) + 0.08 * sin(t * 8.7 + ph * 1.7);
  float hh = h * pulse * uFire;
  float rr = r * 1.2 * (0.35 + 0.65 * uFire);
  q.x -= sin(q.y * 7.0 - t * 7.0 + ph) * 0.06 * clamp(q.y / max(hh, 0.01), 0.0, 1.0);
  return sdTear(q, rr, 0.006, max(hh, 0.02));
}

void main() {
  float scale = uRes.y * 0.26; // heart a bit smaller than the logo
  vec2 p = (gl_FragCoord.xy - uRes * vec2(0.5, 0.314)) / scale; // keeps the heart's centre in place
  float px = 1.2 / scale; // ~1px edges: crisp flat cartoon fills
  float t = uTime;

  vec3 c1 = uC1, c2 = uC2, c3 = uC3;
  float hd = sdHeart(p);

  // back fire: a ring of tongues around the heart, merged into one body
  float k = 0.13;
  // blue glow-rim all the way round the heart
  float d = hd - 0.07 * uFire;
  d = smin(d, tongue(p, vec2( 0.00, 0.72), 0.30, 1.10,  0.00, 0.0, t), k);
  d = smin(d, tongue(p, vec2(-0.36, 0.80), 0.23, 0.78, -0.28, 1.3, t), k);
  d = smin(d, tongue(p, vec2( 0.38, 0.78), 0.22, 0.88,  0.30, 2.6, t), k);
  // fire only outside the heart (+ a sliver under its edge): nothing shows through
  // while the heart is empty or draining
  float outside = smoothstep(-0.04, -0.01, hd);
  float on = smoothstep(0.0, 0.12, uFire);
  float l1 = 1.0 - smoothstep(-px, px, d);
  float l2 = 1.0 - smoothstep(-px, px, d + 0.055);
  float l3 = 1.0 - smoothstep(-px, px, d + 0.11);
  vec3 bc = mix(mix(c1, c2, l2), c3, l3);
  vec4 col = vec4(bc, 1.0) * l1 * outside * on;

  // heart: outline when empty, white fill rising from the tip
  float inside = 1.0 - smoothstep(-px, px, hd);
  float rim = 1.0 - smoothstep(0.04 - px, 0.04 + px, abs(hd + 0.02));
  float level = uFill * 1.06;
  float filled = inside * (1.0 - smoothstep(level - px, level + px, p.y));
  col = mix(col, vec4(1.0), max(rim, filled));

  gl_FragColor = col;
}`;

export function initHeart(btn: HTMLButtonElement) {
  const fx = btn.querySelector<HTMLElement>('.heart__fx');
  const canvas = btn.querySelector<HTMLCanvasElement>('.heart__gl');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let lit = false;
  try { lit = localStorage.getItem(KEY) === '1'; } catch { /* private mode */ }
  const set = (on: boolean) => {
    btn.classList.toggle('is-lit', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.setAttribute('aria-label', on ? 'Put the fire out' : 'Set the heart on fire');
  };
  set(lit);

  const gl = canvas ? startShader(canvas, lit, () => lit, reduce) : null;
  if (gl) btn.classList.add('heart--gl');

  const spawn = (cls: string, style: Record<string, string>, life: number) => {
    if (!fx) return;
    const el = document.createElement('span');
    el.className = cls;
    for (const [k, v] of Object.entries(style)) el.style.setProperty(k, v);
    fx.append(el);
    setTimeout(() => el.remove(), life);
  };
  const ignite = () => {
    spawn('heart__ring', {}, 600);
    for (let i = 0; i < SPARKS; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.6; // mostly upwards, like embers
      const d = 18 + Math.random() * 20;
      const dur = 0.45 + Math.random() * 0.35;
      spawn('heart__spark', {
        '--dx': `${(Math.cos(a) * d).toFixed(1)}px`,
        '--dy': `${(Math.sin(a) * d - 6).toFixed(1)}px`,
        '--dur': `${dur.toFixed(2)}s`,
      }, dur * 1000 + 50);
    }
  };
  const extinguish = () => {
    for (let i = 0; i < 4; i++) {
      setTimeout(() => spawn('heart__smoke', { '--dx': `${((Math.random() - 0.5) * 16).toFixed(1)}px` }, 950), 150 + i * 90);
    }
  };

  btn.addEventListener('click', () => {
    lit = !lit;
    set(lit);
    try { localStorage.setItem(KEY, lit ? '1' : '0'); } catch { /* private mode */ }
    gl?.kick();
    if (reduce) return;
    btn.classList.remove('is-pop');
    void btn.offsetWidth; // restart the pop
    btn.classList.add('is-pop');
    if (lit) ignite(); else extinguish();
  });
  btn.addEventListener('animationend', (e) => {
    if (e.animationName === 'heart-pop') btn.classList.remove('is-pop');
  });
}

function startShader(canvas: HTMLCanvasElement, startLit: boolean, isLit: () => boolean, reduce: boolean) {
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false });
  if (!gl) return null;
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s)); return null; }
    return s;
  };
  const vs = compile(gl.VERTEX_SHADER, VERT), fs = compile(gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) return null;
  const prog = gl.createProgram()!;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const u = (n: string) => gl.getUniformLocation(prog, n);
  // heart distance field → texture unit 0
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, SDF.N, SDF.N, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, heartField());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.uniform1i(u('uHeart'), 0);
  const uRes = u('uRes'), uTime = u('uTime'), uFire = u('uFire'), uFill = u('uFill');
  const uC = [u('uC1'), u('uC2'), u('uC3')];
  // flame colours: the open project's main, light and pale colours (its background palette), else blue
  const BLUE = [[0.10, 0.30, 1.0], [0.18, 0.60, 1.0], [0.36, 0.92, 1.0]];
  const rgb = (hex: string) => { const n = parseInt(hex.replace('#', '').slice(0, 6), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
  const paletteOf = (pal: string[] | null | undefined) => (pal && pal.length >= 5 ? [rgb(pal[2]), rgb(pal[3]), rgb(pal[4])] : BLUE.map((c) => c.slice()));
  let cols = paletteOf((window as unknown as { __bgPalette?: string[] | null }).__bgPalette), target = cols.map((c) => c.slice());
  window.addEventListener('bgpalette', (e) => { target = paletteOf((e as CustomEvent<string[] | null>).detail); if (isLit()) kick(); else { cols = target.map((c) => c.slice()); draw(performance.now()); } });

  let fire = startLit ? 1 : 0, fill = startLit ? 1 : 0;
  let raf = 0, last = 0;
  const t0 = performance.now();
  let cw = canvas.clientWidth, ch = canvas.clientHeight; // kept by the observer below
  const draw = (now: number) => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(cw * dpr), h = Math.round(ch * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.uniform2f(uRes, w, h);
    gl.uniform1f(uTime, reduce ? 0 : (now - t0) / 1000);
    gl.uniform1f(uFire, fire);
    gl.uniform1f(uFill, fill);
    for (let i = 0; i < 3; i++) gl.uniform3f(uC[i], cols[i][0], cols[i][1], cols[i][2]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
  const ease = (v: number, target: number, rate: number, dt: number) => {
    const n = v + (target - v) * (1 - Math.exp(-rate * dt));
    return Math.abs(target - n) < 0.002 ? target : n;
  };
  let lastDraw = 0;
  const frame = (now: number) => {
    const dt = Math.min((now - last) / 1000, 0.05);
    // a struggling GPU gets the flame at 30 fps (the governor decides, per device)
    if (fxOff('heart') || document.documentElement.classList.contains('survival-open')) { last = now; raf = requestAnimationFrame(frame); return; }
    const cap = getKnobs().smallFps;
    if (cap && now - lastDraw < 1000 / cap - 2 && fire === 1 && fill === 1) { raf = requestAnimationFrame(frame); return; }
    lastDraw = now;
    last = now;
    const on = isLit();
    // on: fill first, then the fire swells; off: fire sinks first, then the fill drains
    fill = ease(fill, on ? 1 : fire < 0.05 ? 0 : fill, RATE.FILL, dt);
    fire = ease(fire, on ? (fill > 0.55 ? 1 : 0) : 0, RATE.FIRE, dt);
    // the flame blends to the new colours over about half a second
    let moving = false;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { cols[i][j] = ease(cols[i][j], target[i][j], 6, dt); if (cols[i][j] !== target[i][j]) moving = true; }
    draw(now);
    const settled = !on && fire === 0 && fill === 0;
    // keep burning while lit (frozen on the weakest performance tier)
    raf = !moving && (settled || (on && fire === 1 && fill === 1 && (getKnobs().frozen || reduce))) ? 0 : requestAnimationFrame(frame);
  };
  const kick = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  onKnobs(() => { if (isLit()) kick(); });
  new ResizeObserver(() => { cw = canvas.clientWidth; ch = canvas.clientHeight; if (!raf) draw(performance.now()); }).observe(canvas);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && isLit()) kick(); });
  draw(performance.now());
  if (startLit) kick();
  return { kick };
}

/* ---------- Heart distance field (Phosphor "heart-fill" shape) ---------- */
const SDF = { N: 128, X0: -0.85, Y0: -0.3, SIZE: 1.7 }; // texture covers this square of heart space
const HEART_PATH = 'M240,102c0,70-103.79,126.66-108.21,129a8,8,0,0,1-7.58,0C119.79,228.66,16,172,16,102A62.07,62.07,0,0,1,78,40c20.65,0,38.73,8.88,50,23.89C139.27,48.88,157.35,40,178,40A62.07,62.07,0,0,1,240,102Z';

/** Signed distance (heart units, ±0.5 → 0..255) to the Phosphor heart, row 0 = bottom. */
function heartField() {
  const N = SDF.N;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  // svg units → heart units: width 224 → 1.2, tip (128, 232) → (0, 0), y up
  const k = 1.2 / 224;
  const px = N / SDF.SIZE; // texture pixels per heart unit
  // canvas row 0 = top of heart space (rows are flipped to bottom-up below)
  g.setTransform(k * px, 0, 0, k * px, -SDF.X0 * px - 128 * k * px, N - 232 * k * px + SDF.Y0 * px);
  g.fill(new Path2D(HEART_PATH));
  const a = g.getImageData(0, 0, N, N).data;
  // canvas row 0 is the top; flip so data row 0 = bottom of heart space
  const inside = new Uint8Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) inside[(N - 1 - y) * N + x] = a[(y * N + x) * 4 + 3] > 127 ? 1 : 0;
  // edge pixels, then brute-force nearest edge for every pixel (128² × edges: a few ms, once)
  const edges: number[] = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, v = inside[i];
    if ((x > 0 && inside[i - 1] !== v) || (x < N - 1 && inside[i + 1] !== v) || (y > 0 && inside[i - N] !== v) || (y < N - 1 && inside[i + N] !== v)) edges.push(x, y);
  }
  const out = new Uint8Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let best = 1e9;
    for (let e = 0; e < edges.length; e += 2) {
      const dx = edges[e] - x, dy = edges[e + 1] - y, d = dx * dx + dy * dy;
      if (d < best) best = d;
    }
    const dist = (Math.sqrt(best) - 0.5) / px * (inside[y * N + x] ? -1 : 1);
    out[y * N + x] = Math.max(0, Math.min(255, Math.round((dist + 0.5) * 255)));
  }
  return out;
}
