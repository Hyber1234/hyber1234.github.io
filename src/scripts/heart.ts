/**
 * Header heart: click to set it on fire, click again to put it out. State is remembered.
 *
 * The heart and its flames are rendered by a fragment shader, so the fire is truly
 * animated rather than a moving picture: rising fractal noise drags the heart's outline
 * upward into tongues of flame that split, merge and flicker every frame.
 *   - back fire: wraps the whole heart, deep blue at the roots → cyan at the tips
 *   - heart: white outline when off; on ignite it fills with white from the bottom up
 *   - front fire: brighter tongues licking up over the heart's lower edge
 * Lighting: fill rises first, then the fire swells up. Putting out: the fire sinks
 * first, then the fill drains. A spark burst / smoke puff (DOM) marks each click.
 */
import { isAtLeast } from './perf';

const KEY = 'heart-lit';
const SPARKS = 12;
const RATE = { FILL: 5, FIRE: 3.2 }; // easing speeds (per second)

const VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uTime, uFire, uFill;

float dot2(vec2 v) { return dot(v, v); }
// heart signed distance (Inigo Quilez): tip at (0,0), lobes up to y≈1.1, width≈1.2
float sdHeart(vec2 p) {
  p.x = abs(p.x);
  if (p.y + p.x > 1.0) return sqrt(dot2(p - vec2(0.25, 0.75))) - sqrt(2.0) / 4.0;
  return sqrt(min(dot2(p - vec2(0.0, 1.0)), dot2(p - 0.5 * max(p.x + p.y, 0.0)))) * sign(p.x - p.y);
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return v;
}

// one layer of fire around the heart; returns (heat, alpha)
vec2 fire(vec2 p, float t, float seed, float spread, float lift) {
  float h = max(p.y, 0.0);
  float n1 = fbm(vec2(p.x * 2.6 + seed, p.y * 2.0 - t * 2.3));
  float n2 = fbm(vec2(p.x * 5.2 + seed * 2.0, p.y * 3.6 - t * 3.7));
  // sideways wobble grows with height, so tongues sway and split
  vec2 s = p + vec2((n1 - 0.5) * (0.18 + h * 0.55), 0.0);
  // sample further below the higher we are: the outline is dragged up into tongues
  s.y -= (n2 * lift + 0.04) * smoothstep(-0.3, 1.3, p.y) * uFire;
  float d = sdHeart(s);
  float reach = (spread + 0.26 * n1) * uFire;
  float a = 1.0 - smoothstep(reach * 0.55, reach + 0.015, d); // solid body, crisp-ish edge
  a *= 1.0 - smoothstep(1.35, 2.2, p.y + n1 * 0.5); // tips burn out
  float heat = clamp(1.0 - d / (reach + 0.015), 0.0, 1.0) * (1.0 - 0.35 * smoothstep(0.6, 1.8, p.y));
  return vec2(heat, a * step(0.001, uFire));
}

void main() {
  float scale = uRes.y * 0.36;
  vec2 p = (gl_FragCoord.xy - uRes * vec2(0.5, 0.26)) / scale;
  float px = 1.0 / scale; // one pixel, for antialiasing
  float t = uTime;

  vec3 deep = vec3(0.11, 0.30, 1.0), mid = vec3(0.18, 0.61, 1.0), cyan = vec3(0.31, 0.93, 1.0), hot = vec3(0.85, 0.98, 1.0);
  vec4 col = vec4(0.0);

  // back fire
  vec2 b = fire(p, t, 0.0, 0.15, 1.3);
  vec3 bc = mix(deep, mid, smoothstep(0.0, 0.35, b.x));
  bc = mix(bc, cyan, smoothstep(0.3, 0.75, b.x));
  bc = mix(bc, hot, smoothstep(0.85, 1.0, b.x) * 0.5);
  col = vec4(bc * b.y, b.y);

  // heart: outline when empty, white fill rising from the tip
  float hd = sdHeart(p);
  float inside = 1.0 - smoothstep(-px, px, hd);
  float rim = 1.0 - smoothstep(0.04 - px, 0.04 + px, abs(hd + 0.02));
  float level = uFill * 1.16; // fill height in heart units
  float filled = inside * (1.0 - smoothstep(level - px, level + px, p.y));
  float heart = max(rim, filled);
  col = mix(col, vec4(1.0), heart);

  // front fire: brighter tongues over the lower part of the heart
  vec2 f = fire(p * vec2(1.0, 1.0) + vec2(0.0, 0.05), t * 1.15, 7.3, 0.0, 0.75);
  float tongues = smoothstep(0.5, 0.62, fbm(vec2(p.x * 6.0 + 11.0, p.y * 1.8 - t * 3.2)) + 0.3 - p.y * 0.5);
  // only around the lower half of the heart, on or just outside it
  // a band hugging the heart's edge (a little inside, a little outside), so the tongues
  // lick over the outline instead of tinting the whole bottom
  float band = smoothstep(-0.07, -0.02, hd) * (1.0 - smoothstep(0.03, 0.16, hd));
  float fa = tongues * (1.0 - smoothstep(0.1, 0.6, p.y)) * band * uFire;
  fa = clamp(fa, 0.0, 1.0) * 0.95;
  vec3 fc = mix(mid, mix(cyan, hot, 0.35), smoothstep(0.2, 0.9, f.x + tongues * 0.3));
  col = mix(col, vec4(fc, 1.0), fa);

  gl_FragColor = vec4(col.rgb * (col.a > 0.0 ? 1.0 : 0.0), col.a);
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
  const uRes = u('uRes'), uTime = u('uTime'), uFire = u('uFire'), uFill = u('uFill');

  let fire = startLit ? 1 : 0, fill = startLit ? 1 : 0;
  let raf = 0, last = 0;
  const t0 = performance.now();
  const draw = (now: number) => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.uniform2f(uRes, w, h);
    gl.uniform1f(uTime, reduce ? 0 : (now - t0) / 1000);
    gl.uniform1f(uFire, fire);
    gl.uniform1f(uFill, fill);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
  const ease = (v: number, target: number, rate: number, dt: number) => {
    const n = v + (target - v) * (1 - Math.exp(-rate * dt));
    return Math.abs(target - n) < 0.002 ? target : n;
  };
  const frame = (now: number) => {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const on = isLit();
    // on: fill first, then the fire swells; off: fire sinks first, then the fill drains
    fill = ease(fill, on ? 1 : fire < 0.35 ? 0 : fill, RATE.FILL, dt);
    fire = ease(fire, on ? (fill > 0.55 ? 1 : 0) : 0, RATE.FIRE, dt);
    draw(now);
    const settled = !on && fire === 0 && fill === 0;
    // keep burning while lit (frozen on the weakest performance tier)
    raf = settled || (on && fire === 1 && fill === 1 && (!isAtLeast('low') || reduce)) ? 0 : requestAnimationFrame(frame);
  };
  const kick = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  new ResizeObserver(() => { if (!raf) draw(performance.now()); }).observe(canvas);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && isLit()) kick(); });
  draw(performance.now());
  if (startLit) kick();
  return { kick };
}
