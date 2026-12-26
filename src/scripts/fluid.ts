/**
 * Real-time fluid simulation background (Navier–Stokes, "stable fluids" on the GPU).
 * Velocity is advected, made divergence-free with a pressure solve, and given
 * swirl with vorticity confinement. Ink (dye) is carried by the flow and shaded
 * as a glossy black liquid. Mouse movement pushes the fluid; clicks inject bursts.
 *
 * Based on the approach popularised by Pavel Dobryakov's WebGL-Fluid-Simulation (MIT).
 */

import { onKnobs, getKnobs, reportGpu, reportCpu, needsCalibration, seedGpu, stats, wantsGpuCheck, bootGpu, knobsFor } from './perf';
import { site } from '../lib/content';
import { fxOff } from './fx';

// A quiet, ambient background: the look (ink, shading, glass) is unchanged; the motion is
// calm — slow swirl, motion that settles quickly, and only soft, delayed reactions to input.
// Grain gradient settings, as tuned on the canvas (bento-portfolio.pen → "Grain Gradient Background")
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
// background values come from the CMS (Appearance → Background)
const AP = site.appearance;
const BASE = AP.palette.map(hex);
const BG: Record<string, number | number[]> = {
  u_speed: AP.speed, u_grain: AP.grain, u_grainSize: 1, u_grainSpeed: 1.54, u_opacity: AP.opacity,
  u_halftone: AP.halftone ? 1 : 0, u_dotSpacing: 6.64,
  u_c0: hex(AP.palette[0]), u_c1: hex(AP.palette[1]), u_c2: hex(AP.palette[2]), u_c3: hex(AP.palette[3]), u_c4: hex(AP.palette[4]),
};

const CONFIG = {
  PRESSURE: 0.8, // how much pressure carries over between frames
  CURL: 12, // vorticity confinement — swirliness (was 22: restless)
  VELOCITY_DISSIPATION: 0.6, // motion settles faster (was 0.25)
  DENSITY_DISSIPATION: 0.35, // ink fades so the surface keeps renewing
  SPLAT_RADIUS: 0.24, // % of screen — a smaller area reacts to the cursor (was 0.3)
  SPLAT_FORCE: 520, // cursor push (was 1800)
  MAX_MOVE: 0.012, // cap on per-frame cursor travel (screen fraction) — no sudden shoves (was 0.04)
  POINTER_EASE: 2.6, // the background follows a smoothed cursor that trails the real one (1/s)
  MOVE_INK: 0.05, // ink added by cursor movement (was 0.1)
  CLICK_INK: 0.16, // ink added by a click (was 0.35)
  CLICK_FORCE: 110, // outward push of a click burst (was 320)
  TOUCH: 0.3, // touch input counts this much (fingers move fast and big; was full strength)
  AMBIENT_EVERY: 2.6, // seconds between gentle automatic stirs (was 1.6)
  AMBIENT_FORCE: 0.32, // how hard an ambient stir pushes (its ink stays the same → same look)
};

// Elements rendered as glass panels over the liquid.
// page-builder blocks with the Glass background get the same shader glass as the panels
const GLASS_SELECTOR = '.header, .hero, .playground, .socials__link, .socials__stripes, .pp-overview:not(.ov-plain), .pp .blk-bg-glass, .pp .blk-stats.st-glass .blk-stat';

const VERT = `#version 300 es
precision highp float;
in vec2 aPosition;
out vec2 vUv, vL, vR, vT, vB;
uniform vec2 texelSize;
void main () {
  vUv = aPosition * 0.5 + 0.5;
  vL = vUv - vec2(texelSize.x, 0.0);
  vR = vUv + vec2(texelSize.x, 0.0);
  vT = vUv + vec2(0.0, texelSize.y);
  vB = vUv - vec2(0.0, texelSize.y);
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

const HEAD = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv, vL, vR, vT, vB;
out vec4 fragColor;
`;

const FRAG = {
  // the background itself, drawn once per frame into the surface texture (the display pass
  // composites it and every frosted-glass tap samples it)
  surface: `${HEAD}
// Grain gradient (designed in bento-portfolio.pen → shaders/grain-gradient.glsl): slow
// soft lobes in a swirling medium, coloured through a teal heatmap, a 45° halftone screen
// and temporally coherent film grain. Sizes (dots, grain) are in CSS px via uPx.
uniform vec2 u_resolution; uniform float u_time; uniform float uPx;
uniform float u_speed, u_grain, u_grainSpeed, u_halftone, u_dotSpacing, u_opacity, u_grainSize;
uniform vec3 u_c0, u_c1, u_c2, u_c3, u_c4;
uniform vec4 uLobe[12];        // centre (x, y), radius, seed

float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float hq(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
}
vec3 heat(float v){
  v = max(v, 0.0);
  vec3 c = mix(u_c0, u_c1, smoothstep(0.04, 0.30, v));
  c = mix(c, u_c2, smoothstep(0.24, 0.75, v));
  c = mix(c, u_c3, smoothstep(0.7, 1.35, v));
  c = mix(c, u_c4, smoothstep(1.25, 2.1, v));
  return c;
}
float lobe(vec2 p, vec2 c, float r, float seed, float t){
  vec2 d = p - c;
  float len = length(d) + 1e-4;
  if (len > 3.9 * r) return 0.0; // under 0.0001 out here: skip its noise
  vec2 dir = d / len;
  float wob = vnoise(dir * 1.4 + vec2(seed * 7.3 + t * 0.9, seed * 3.1 - t * 0.7)) - 0.5;
  wob += 0.3 * (vnoise(dir * 2.2 + vec2(seed * 2.9 - t * 1.3, t * 1.1)) - 0.5);
  float re = r * (1.0 + 0.42 * wob);
  return exp(-(len * len) / (re * re));
}
float grainVal(vec2 g, float i){
  i = mod(i, 997.0);
  return hq(g + i * vec2(17.13, 31.71)) + hq(g + vec2(57.31, 113.97) + i * vec2(23.91, 11.37)) - 1.0;
}
void main(){
  vec2 css = gl_FragCoord.xy / uPx; // this pixel in CSS px
  float asp = u_resolution.x / u_resolution.y;
  vec2 uv = gl_FragCoord.xy / u_resolution;
  uv.y = 1.0 - uv.y;
  vec2 p = vec2(uv.x * asp, uv.y);
  float t = u_time * 0.035 * u_speed;

  vec2 q = p * 1.2;
  vec2 w1 = vec2(vnoise(q + vec2(0.0, t * 0.7)), vnoise(q + vec2(4.1 - t * 0.6, 3.3)));
  vec2 w2 = vec2(vnoise(q * 2.0 + w1 * 1.6 + t * 0.4), vnoise(q * 2.0 + w1 * 1.6 + 7.7 - t * 0.35));
  vec2 wp = p + (w1 - 0.5) * 0.42 + (w2 - 0.5) * 0.12;

  // the twelve lobes' centres and radii only depend on time, so they arrive as uniforms
  // (lobesAt below) instead of being worked out again for every pixel
  float D = 0.0;
  for (int i = 0; i < 12; i++) D += lobe(wp, uLobe[i].xy, uLobe[i].z, uLobe[i].w, t);
  D += (vnoise(wp * 3.0 + vec2(t, -t)) - 0.5) * 0.12 * smoothstep(0.05, 0.5, D);
  vec3 colr = heat(D);

  float cell = max(u_dotSpacing, 2.0);
  vec2 hp = mat2(0.7071, -0.7071, 0.7071, 0.7071) * css / cell;
  float dist = length(fract(hp) - 0.5);
  float lum = dot(colr, vec3(0.299, 0.587, 0.114));
  float rad = sqrt(clamp(lum, 0.0, 1.0)) * 0.72;
  float aa = 0.75 / (cell * uPx);
  float dotm = 1.0 - smoothstep(rad - aa, rad + aa, dist);
  vec3 base = mix(u_c0, colr, 0.3);
  vec3 ht = mix(base, min(colr * 1.12, vec3(1.0)), dotm);
  colr = mix(colr, ht, u_halftone);

  vec2 g = floor(css / max(u_grainSize, 1.0));
  float ph = hq(g + 9.1) + vnoise(css * 0.004 + u_time * 0.03) * 1.5;
  float tt = u_time * u_grainSpeed + ph;
  float i0 = floor(tt);
  float f = smoothstep(0.0, 1.0, fract(tt));
  float n = mix(grainVal(g, i0), grainVal(g, i0 + 1.0), f) / sqrt((1.0 - f) * (1.0 - f) + f * f);

  colr = clamp(colr + n * u_grain, 0.0, 1.0);
  vec3 bg = clamp(u_c0 + n * u_grain, 0.0, 1.0);
  fragColor = vec4(mix(bg, colr, u_opacity), 1.0);
}
`,

  display: `${HEAD}
uniform float aspectRatio;
uniform vec2 uView;            // viewport in CSS px
uniform vec4 uGlass[8];        // panel centre (x, y) + half size (w, h), CSS px, y up
uniform float uGlassR[8];      // corner radius, px
uniform float uGlassA[8];      // panel opacity (home panels fade out while a view is open)
uniform vec2 uGlassClip[8];    // visible y-range (y up) — panels inside a scrolling view are cut at its edges
uniform int uGlassCount;
uniform float uGlassP[8];      // which tinted-glass preset each panel uses
// Tinted glass presets (from bento-portfolio.pen → shaders/tinted-glass.glsl, "Tinted Glass" nodes)
uniform vec3 uTint[2];
uniform vec4 uPA[2];           // tint strength, frost blur px, edge refraction px, bevel width px
uniform vec4 uPB[2];           // rim light, darken, sheen, grain

uniform sampler2D uSurface;
uniform int uFrost;            // glass blur taps: 24 (full) / 16 / 8 — set by the performance governor
uniform float uFrostNorm;      // keeps the frost's brightness the same with fewer taps
vec3 S (vec2 uv) { return texture(uSurface, uv).rgb; }

float sdRoundBox (vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main () {
  vec2 px = vUv * uView;
  vec3 col = S(vUv);

  for (int i = 0; i < 8; i++) {
    if (i >= uGlassCount) break;
    vec2 c = uGlass[i].xy, hs = uGlass[i].zw;
    float rad = min(uGlassR[i], min(hs.x, hs.y)); // pill shapes (999px radius) stay pills
    float alpha = uGlassA[i];
    if (alpha < 0.01) continue;
    if (px.y < uGlassClip[i].x || px.y > uGlassClip[i].y) continue;
    float d = sdRoundBox(px - c, hs, rad);
    if (d > 1.0) continue;
    // Tinted glass (same as the canvas shader): thick bevelled edge that refracts, a frosted
    // blur, coloured absorption, then rim light, sheen and fine grain
    int pi = int(uGlassP[i] + 0.5);
    vec3 tint = uTint[pi];
    vec4 A = uPA[pi], B = uPB[pi];
    vec2 e = vec2(1.0, 0.0);
    vec2 g = normalize(vec2(
      sdRoundBox(px - c + e.xy, hs, rad) - sdRoundBox(px - c - e.xy, hs, rad),
      sdRoundBox(px - c + e.yx, hs, rad) - sdRoundBox(px - c - e.yx, hs, rad)) + 1e-5); // points outward
    vec2 n = -g;                                     // inward
    float bevel = 1.0 - clamp(-d / A.w, 0.0, 1.0);
    vec2 suv = (px + n * bevel * bevel * A.z) / uView;
    float h3 = fract(sin(dot(px, vec2(12.9898, 78.233))) * 43758.5453);
    float jit = h3 * 6.2831;
    vec3 glass = S(suv) * 0.1;
    for (int k = 0; k < 8; k++) {
      float a = float(k) * 0.7854 + jit;
      vec2 dir = vec2(cos(a), sin(a));
      glass += S(suv + dir * A.y * 0.35 / uView) * 0.045;
      if (uFrost >= 16) glass += S(suv + vec2(-dir.y, dir.x) * A.y * 0.7 / uView) * 0.04;
      if (uFrost >= 24) glass += S(suv - dir * A.y / uView) * 0.0275;
    }
    glass *= uFrostNorm;
    vec3 tinted = glass * mix(vec3(1.0), tint * 1.35, 0.85) + tint * 0.06;
    glass = mix(glass, tinted, A.x);
    glass *= 1.0 - B.y;
    vec2 lc = (px - c) / (2.0 * hs);                 // -0.5..0.5 across the panel
    float sheen = smoothstep(0.55, 0.0, abs(lc.x + lc.y * 0.8 + 0.18));
    glass += B.z * sheen;
    float facing = clamp(dot(g, normalize(vec2(-0.6, 0.8))) * 0.5 + 0.5, 0.0, 1.0);
    glass += pow(bevel, 3.0) * B.x * (0.25 + 0.75 * facing);
    glass += (fract(sin(dot(px * 1.7, vec2(39.3468, 11.135))) * 24634.6345) - 0.5) * B.w;
    glass = clamp(glass, 0.0, 1.0);
    float aa = clamp(0.5 - d, 0.0, 1.0);           // anti-aliased panel edge
    col = mix(col, glass, aa * alpha);
  }

  fragColor = vec4(col, 1.0);
}`,
};

/** the background's lobes at time t (same maths the shader used to do per pixel, in 32-bit floats) */
const fr = Math.fround, fract = (v: number) => v - Math.floor(v);
const hash2 = (x: number, y: number) => {
  let a = fract(fr(fr(x) * fr(123.34))), b = fract(fr(fr(y) * fr(456.21)));
  const d = fr(a * fr(a + 45.32) + b * fr(b + 45.32));
  a = fr(a + d); b = fr(b + d);
  return fract(fr(a * b));
};
const LOBE_H = Array.from({ length: 6 }, (_, i) => [hash2(i, 3.7), hash2(i, 9.2)]);
const lobes = new Float32Array(48);
function lobesAt(t: number, asp: number) {
  for (let i = 0; i < 6; i++) {
    const [h, h2] = LOBE_H[i];
    const cx = asp * (0.5 + 0.46 * Math.sin(t * (0.55 + 0.2 * h) + i * 2.4));
    const cy = 0.5 + 0.44 * Math.cos(t * (0.45 + 0.15 * h2) + i * 1.7);
    const a = i * 1.9 + t * (0.6 + 0.3 * h);
    const reach = 0.05 + 0.13 * (0.5 + 0.5 * Math.sin(t * (0.8 + 0.3 * h) + i * 2.2));
    const ox = Math.cos(a) * reach, oy = Math.sin(a) * reach;
    const r = (0.17 + 0.08 * h) * (1 + 0.15 * Math.sin(t * 1.1 + i * 1.3));
    lobes.set([cx + ox, cy + oy, r, i, cx - ox, cy - oy, r * (0.75 + 0.2 * h), i + 11], i * 8);
  }
  return lobes;
}

type FBO = { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number; texel: [number, number]; attach: (id: number) => number };
type DoubleFBO = { read: FBO; write: FBO; swap: () => void; w: number; h: number; texel: [number, number] };

export function initFluid(canvas: HTMLCanvasElement): boolean {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false });
  if (!gl) return false;
  if (!gl.getExtension('EXT_color_buffer_float')) return false;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Programs ---------- */
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    return s;
  };
  const vs = compile(gl.VERTEX_SHADER, VERT);
  const program = (src: string) => {
    const p = gl.createProgram()!;
    gl.attachShader(p, vs);
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, src));
    gl.bindAttribLocation(p, 0, 'aPosition');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
    const uniforms: Record<string, WebGLUniformLocation> = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const name = gl.getActiveUniform(p, i)!.name;
      uniforms[name] = gl.getUniformLocation(p, name)!;
    }
    return { p, u: uniforms, use: () => gl.useProgram(p) };
  };
  let P: Record<keyof typeof FRAG, ReturnType<typeof program>>;
  try {
    P = Object.fromEntries(Object.entries(FRAG).map(([k, src]) => [k, program(src)])) as typeof P;
  } catch (err) {
    console.error(err);
    return false;
  }

  /* ---------- Fullscreen quad ---------- */
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, -1, 1, 1, 1, 1, -1]), gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0, 1, 2, 0, 2, 3]), gl.STATIC_DRAW);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.enableVertexAttribArray(0);
  const blit = (target: FBO | null) => {
    if (target) {
      gl.viewport(0, 0, target.w, target.h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    } else {
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
  };

  /* ---------- Render targets ---------- */
  const createFBO = (w: number, h: number): FBO => {
    gl.activeTexture(gl.TEXTURE0);
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // 10 bits per channel: finer than the screen's 8, at half the memory traffic of a float texture
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB10_A2, w, h, 0, gl.RGBA, gl.UNSIGNED_INT_2_10_10_10_REV, null);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return {
      tex, fbo, w, h, texel: [1 / w, 1 / h],
      attach: (id) => { gl.activeTexture(gl.TEXTURE0 + id); gl.bindTexture(gl.TEXTURE_2D, tex); return id; },
    };
  };
  const createDouble = (w: number, h: number): DoubleFBO => {
    let a = createFBO(w, h), b = createFBO(w, h);
    return {
      get read() { return a; }, get write() { return b; },
      swap() { [a, b] = [b, a]; },
      w, h, texel: [1 / w, 1 / h],
    } as DoubleFBO;
  };

  const res = (r: number) => {
    const aspect = gl.drawingBufferWidth / gl.drawingBufferHeight;
    const min = Math.round(r), max = Math.round(r * (aspect < 1 ? 1 / aspect : aspect));
    return aspect > 1 ? { w: max, h: min } : { w: min, h: max };
  };

  let surface: FBO;
  const initFramebuffers = () => {
    // free the old one: every quality step used to leave a full-screen texture behind on the GPU
    if (surface) { gl.deleteFramebuffer(surface.fbo); gl.deleteTexture(surface.tex); }
    // only the background texture is needed now (the fluid simulation's grids are gone)
    surface = createFBO(gl.drawingBufferWidth, gl.drawingBufferHeight);
  };

  /* ---------- Size ---------- */
  let k = getKnobs();
  let dirty = false;
  // the canvas's CSS size, kept by an observer: asking the page for it every frame forced a layout
  let cssW = canvas.clientWidth, cssH = canvas.clientHeight;
  const resize = () => {
    const s = Math.min(window.devicePixelRatio || 1, 2) * k.scale;
    // measure the canvas itself: on phones innerHeight and the CSS viewport can differ
    // (collapsing address bar), which would misalign the glass panels
    const w = Math.max(1, Math.round(cssW * s));
    const h = Math.max(1, Math.round(cssH * s));
    if (canvas.width === w && canvas.height === h && surface && !dirty) return;
    dirty = false;
    canvas.width = w;
    canvas.height = h;
    initFramebuffers();
  };
  resize();
  // an unfrozen loop picks the new size up on its next frame, so the canvas is never left blank
  const sized = () => { cssW = canvas.clientWidth; cssH = canvas.clientHeight; };
  new ResizeObserver(sized).observe(canvas);
  window.addEventListener('resize', () => { sized(); resize(); });

  /* ---------- Glass panels ----------
     Boxes are read every frame (panels move with scroll, overscroll and transitions) —
     reads only, at the start of the frame before anything writes, so no forced reflow.
     Computed styles (opacity of fading panels, corner radii) are only read while
     something can actually be changing them: during view changes and scrolling. */
  let glassAll = Array.from(document.querySelectorAll<HTMLElement>(GLASS_SELECTOR));
  // content can be re-rendered (draft preview) — pick up new panels when the view changes
  window.addEventListener('viewchange', () => { glassAll = Array.from(document.querySelectorAll<HTMLElement>(GLASS_SELECTOR)); radius.clear(); });
  document.documentElement.classList.add('glass-live');
  const glassClip = new Float32Array(16);
  const glassData = new Float32Array(32);
  const glassR = new Float32Array(8);
  const glassA = new Float32Array(8);
  const glassP = new Float32Array(8);
  // 0 = panels (cjQ7L), 1 = the diagonal-lines bar (cczJW)
  const GLASS_PRESETS = [
    { tint: hex('#010F12'), a: [AP.glassStrength, AP.frost, AP.refraction, 19.6], b: [0.08, 0.2, 0.024, 0.0135] },
    { tint: hex('#010F12'), a: [0.4, 23.4, 28, 19.6], b: [0.03, 0.12, 0.024, 0.025] },
  ];
  const homeGrid = document.querySelector<HTMLElement>('.grid');
  const radius = new Map<HTMLElement, number>();
  const alphaCache = new Map<HTMLElement, number>();
  let stylesLiveUntil = performance.now() + 3000;
  const stylesLive = (ms: number) => { stylesLiveUntil = Math.max(stylesLiveUntil, performance.now() + ms); };
  window.addEventListener('viewchange', () => stylesLive(2600));
  // page-level class changes (intro → reveal phases, view classes) can change what's visible
  new MutationObserver(() => stylesLive(2600)).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('scroll', () => stylesLive(1300), { capture: true, passive: true });
  window.addEventListener('resize', () => { radius.clear(); stylesLive(500); });
  let presetsSet = false;
  const frostNorm = (t: number) => 1 / (0.1 + 8 * (0.045 + (t >= 16 ? 0.04 : 0) + (t >= 24 ? 0.0275 : 0)));

  // which panels are on screen: worked out while something can be changing them (and twice a second
  // regardless), not on every frame
  type Panel = { el: HTMLElement; home: boolean; view: HTMLElement | null; art: HTMLElement | null; blk: HTMLElement | null; preset: number };
  const info = new WeakMap<HTMLElement, Panel>();
  const panelOf = (el: HTMLElement) => {
    let p = info.get(el);
    if (!p) {
      const view = el.closest<HTMLElement>('.pview');
      p = { el, home: !!homeGrid?.contains(el), view, art: el.closest<HTMLElement>('.pp'), blk: view ? el.parentElement?.closest<HTMLElement>('.blk') ?? null : null, preset: el.classList.contains('socials__stripes') ? 1 : 0 };
      info.set(el, p);
    }
    return p;
  };
  let panels: Panel[] = [], listedAt = -1e9;
  let lastGlass = '';
  let measuring = false; // load-time check: the page is still hidden, but its glass has to count
  const render = (still = false) => {
    if (still && k.lite) return; // lite mode: one still picture, the panels are plain CSS
    const cr = canvas.getBoundingClientRect();
    const vw = cr.width, vh = cr.height;
    const live = performance.now() < stylesLiveUntil;
    let gridA = 1;
    if (homeGrid) {
      if (live) {
        const gs = getComputedStyle(homeGrid);
        gridA = measuring ? 1 : gs.visibility === 'hidden' ? 0 : parseFloat(gs.opacity);
        alphaCache.set(homeGrid, gridA);
      } else gridA = alphaCache.get(homeGrid) ?? 1;
    }
    // up to 8 panels: skip the faded-out home grid while a view is open, and project panels
    // that are scrolled out of sight, so the visible ones always get the glass
    const nowT = performance.now();
    if (live || nowT - listedAt > 500) {
      listedAt = nowT;
      const wh = innerHeight;
      panels = glassAll.filter((el) => {
        const p = panelOf(el);
        if (el.closest('[hidden]') || (p.view && !p.view.classList.contains('is-active'))) return false;
        if (gridA === 0 && p.home) return false;
        if (p.view) { const b = el.getBoundingClientRect(); if (b.bottom < 0 || b.top > wh) return false; }
        return true;
      }).slice(0, 8).map(panelOf);
    }
    let clipV: HTMLElement | null = null, clipR: DOMRect | null = null;
    panels.forEach(({ el, home, view, art, blk, preset }, i) => {
      glassClip[i * 2] = -1e5; glassClip[i * 2 + 1] = 1e5;
      if (home) glassA[i] = gridA;
      else if (view) {
        // frosted card in a project view: fades with the view / its article / its own entrance
        if (live || !alphaCache.has(el)) {
          const cs = getComputedStyle(el);
          // a glass card inside a block (stat cards) also fades with that block's entrance
          alphaCache.set(el, cs.visibility === 'hidden' ? 0
            : parseFloat(cs.opacity) * parseFloat(getComputedStyle(art!).opacity) * parseFloat(getComputedStyle(view).opacity)
              * (blk ? parseFloat(getComputedStyle(blk).opacity) : 1));
        }
        glassA[i] = alphaCache.get(el)!;
        if (clipV !== view) { clipV = view; clipR = view.firstElementChild!.getBoundingClientRect(); }
        glassClip[i * 2] = cr.bottom - clipR!.bottom; glassClip[i * 2 + 1] = cr.bottom - clipR!.top;
      } else glassA[i] = 1;
      glassP[i] = preset;
      const b = el.getBoundingClientRect();
      // panel centre in the canvas's own space (y up)
      const o = i * 4;
      glassData[o] = b.left - cr.left + b.width / 2; glassData[o + 1] = cr.bottom - (b.top + b.height / 2);
      glassData[o + 2] = b.width / 2; glassData[o + 3] = b.height / 2;
      let rr = radius.get(el);
      if (rr === undefined) { rr = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0; radius.set(el, rr); }
      glassR[i] = rr;
    });

    // redraws between background frames (and while frozen): the background hasn't moved, so if
    // no glass panel moved either, skip it
    if (still || live) {
      const key = `${panels.length},${glassData.join(',')}${glassA.join(',')}${glassClip.join(',')}`;
      if (still && key === lastGlass) return;
      lastGlass = key;
    }
    // 1) shade the liquid once into the surface texture (unchanged while frozen)
    const q1 = still ? null : pBegin('surface');
    if (!still) {
    P.surface.use();
    gl.uniform4fv(P.surface.u['uLobe[0]'], lobesAt(bgTime * 0.035 * (BG.u_speed as number), gl.drawingBufferWidth / gl.drawingBufferHeight));
    gl.uniform2f(P.surface.u.u_resolution, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform1f(P.surface.u.uPx, gl.drawingBufferWidth / Math.max(1, vw));
    gl.uniform1f(P.surface.u.u_time, bgTime);
    for (const [name, v] of Object.entries(BG)) {
      const loc = P.surface.u[name];
      if (loc) Array.isArray(v) ? gl.uniform3fv(loc, v) : gl.uniform1f(loc, v);
    }
    blit(surface);
    }
    pEnd(q1);
    const q2 = pBegin('display');
    // 2) composite: liquid + frosted glass panels, all sampled from that texture
    P.display.use();
    gl.uniform2f(P.display.u.uView, vw, vh);
    gl.uniform4fv(P.display.u['uGlass[0]'], glassData);
    gl.uniform1fv(P.display.u['uGlassR[0]'], glassR);
    gl.uniform1fv(P.display.u['uGlassA[0]'], glassA);
    gl.uniform2fv(P.display.u['uGlassClip[0]'], glassClip);
    gl.uniform1i(P.display.u.uGlassCount, fxOff('glass') || k.lite ? 0 : panels.length);
    gl.uniform1fv(P.display.u['uGlassP[0]'], glassP);
    if (!presetsSet) {
      presetsSet = true; // they never change: uploaded once
      gl.uniform3fv(P.display.u['uTint[0]'], GLASS_PRESETS.flatMap((g) => g.tint));
      gl.uniform4fv(P.display.u['uPA[0]'], GLASS_PRESETS.flatMap((g) => g.a));
      gl.uniform4fv(P.display.u['uPB[0]'], GLASS_PRESETS.flatMap((g) => g.b));
    }
    gl.uniform1i(P.display.u.uFrost, k.frost);
    gl.uniform1f(P.display.u.uFrostNorm, frostNorm(k.frost));
    gl.uniform1i(P.display.u.uSurface, surface.attach(0));
    blit(null);
    pEnd(q2);
  };

  /* ---------- per-pass GPU profile (diagnostics: window.__fx.profile = true) ---------- */
  const prof: Record<string, { q: WebGLQuery[]; ms: number; n: number }> = {};
  const profOn = () => !!(window as unknown as { __fx?: { profile?: boolean } }).__fx?.profile && !!timer;
  const pBegin = (name: string) => { if (!profOn()) return null; const q = gl.createQuery()!; gl.beginQuery(timer!.TIME_ELAPSED_EXT, q); (prof[name] ??= { q: [], ms: 0, n: 0 }).q.push(q); return q; };
  const pEnd = (q: WebGLQuery | null) => { if (q) gl.endQuery(timer!.TIME_ELAPSED_EXT); };
  const pPoll = () => {
    for (const p of Object.values(prof)) while (p.q.length && gl.getQueryParameter(p.q[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = p.q.shift()!; p.ms += (gl.getQueryParameter(q, gl.QUERY_RESULT) as number) / 1e6; p.n++; gl.deleteQuery(q);
    }
    (window as unknown as { __fxProfile: unknown }).__fxProfile = Object.fromEntries(Object.entries(prof).map(([k, v]) => [k, +(v.ms / Math.max(1, v.n)).toFixed(2)]));
  };

  /* ---------- GPU timing (where the browser exposes it) → performance governor ---------- */
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2') as null | { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number };
  const pending: WebGLQuery[] = [];
  let timedFrames = 0;
  const pollTimer = () => {
    while (timer && pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = pending.shift()!;
      const ns = gl.getQueryParameter(q, gl.QUERY_RESULT) as number;
      if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) reportGpu(ns / 1e6);
      gl.deleteQuery(q);
    }
  };

  /* ---------- Per-project colours: the five gradient colours blend over ~1.2 s ---------- */
  let palFrom = BASE.map((c) => [...c]), palTo = palFrom, palT0 = -1;
  const PAL_MS = 1200;
  const setPal = (cols: number[][]) => { cols.forEach((c, i) => { BG[`u_c${i}`] = c; }); };
  // opened straight on a project page: start in its colours
  const early = (window as unknown as { __bgPalette?: string[] | null }).__bgPalette;
  if (early) setPal(early.map(hex));
  const stepPalette = (now: number) => {
    if (palT0 < 0) return false;
    const t = Math.min(1, (now - palT0) / PAL_MS), e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
    setPal(palFrom.map((a, i) => a.map((v, j) => v + (palTo[i][j] - v) * e)));
    if (t >= 1) palT0 = -1;
    return true;
  };
  window.addEventListener('bgpalette', (ev) => {
    const cols = ((ev as CustomEvent<string[] | null>).detail?.map(hex)) ?? BASE;
    palFrom = [0, 1, 2, 3, 4].map((i) => [...(BG[`u_c${i}`] as number[])]);
    palTo = cols;
    if (reduceMotion || k.lite) { setPal(cols); palT0 = -1; lastGlass = ''; render(); return; }
    palT0 = performance.now();
    if (frozen) redrawFor(PAL_MS);
  });

  /* ---------- Loop ---------- */
  let frozen = k.frozen;
  let first = true;
  let raf = 0;
  let last = performance.now();
  // clock starts at a random point so each visit opens on a different arrangement
  let bgTime = 40 + Math.random() * 400;

  /* The background drifts a fraction of a pixel per frame, so it is redrawn about 30 times a second
     and looks the same as at 60 / 120 / 144 — for half to a fifth of the GPU work. In between, only
     the glass is redrawn, and only when a panel has really moved (scrolling, transitions). */
  const SURF_MS = 26; // → every 2nd frame at 60 Hz, every 4th at 120 / 144 Hz
  // the fullscreen playground board covers everything here
  const covered = () => { const c = document.documentElement.classList; return c.contains('survival-open') || (c.contains('view-lab') && performance.now() > stylesLiveUntil); };
  // someone is using an HTML embed: the drift waits, so the embedded page gets the GPU (glass still follows)
  const yielding = () => document.documentElement.classList.contains('hx-live');
  const frame = (now: number) => {
    if (fxOff('fluid') || covered()) { last = now; raf = requestAnimationFrame(frame); return; }
    // (a colour change between projects blends at the full rate)
    if (palT0 < 0 && ((now - last < SURF_MS && now >= last) || yielding())) {
      if (performance.now() < stylesLiveUntil) { const t0 = performance.now(); render(true); reportCpu('fluid', performance.now() - t0); }
      raf = frozen ? 0 : requestAnimationFrame(frame);
      return;
    }
    const t0 = performance.now();
    const dt = Math.min((now - last) / 1000, 1 / 20);
    last = now;
    resize();
    const timing = !!timer && !profOn() && pending.length < 3 && (timedFrames++ & 3) === 0;
    let q: WebGLQuery | null = null;
    if (timing) { q = gl.createQuery(); gl.beginQuery(timer!.TIME_ELAPSED_EXT, q!); }

    // the background drifts on its own clock (stopped while frozen / reduced motion)
    if (!reduceMotion && !fxOff('sim')) bgTime += Math.max(0, dt);
    stepPalette(now);
    render();
    if (q) { gl.endQuery(timer!.TIME_ELAPSED_EXT); pending.push(q); }
    pollTimer();
    if (profOn()) pPoll();
    reportCpu('fluid', performance.now() - t0);
    // frozen: keep the last frame and stop the loop (scroll / view changes / resize redraw it)
    raf = frozen ? 0 : requestAnimationFrame(frame);
  };
  onKnobs((next) => {
    const rebuild = next.scale !== k.scale, liteFlip = next.lite !== k.lite;
    k = next;
    if (rebuild && !first) { dirty = true; resize(); }
    const wasFrozen = frozen;
    frozen = k.frozen;
    if (wasFrozen && !frozen && !raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); }
    // resizing wipes the canvas: draw it again right away, or it shows black until the next frame
    if (!first && (rebuild || (frozen && liteFlip))) { lastGlass = ''; render(); }
    if (!first && frozen && palT0 >= 0) redrawFor(PAL_MS); // frozen in the middle of a colour blend: finish it
    first = false;
  });
  // frozen: keep glass panels aligned while a view scrolls
  let scrollQueued = false;
  window.addEventListener('scroll', () => {
    if (!frozen || scrollQueued) return;
    scrollQueued = true;
    requestAnimationFrame(() => { scrollQueued = false; render(true); });
  }, { capture: true, passive: true });
  window.addEventListener('resize', () => { if (frozen) requestAnimationFrame(() => { lastGlass = ''; render(); }); });
  /* Frozen: the picture is still redrawn while a view change moves the glass panels or blends the
     colours. There is only ever ONE such loop; another view change just extends it. (Each used to
     start loops of its own, and the colour ones kept each other alive: after a dozen quick
     reopenings the background was redrawn 30 times per screen frame.) */
  let redrawUntil = 0, redrawing = false;
  function redrawFor(ms: number) {
    redrawUntil = Math.max(redrawUntil, performance.now() + ms);
    if (redrawing) return;
    redrawing = true;
    const tick = (now: number) => {
      if (!frozen) { redrawing = false; return; } // thawed: the main loop has taken over
      if (palT0 >= 0) { stepPalette(now); lastGlass = ''; render(); } else render(true);
      if (palT0 >= 0 || performance.now() < redrawUntil) requestAnimationFrame(tick); else redrawing = false;
    };
    requestAnimationFrame(tick);
  }
  window.addEventListener('viewchange', () => { if (frozen) redrawFor(2600); });
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(raf);
    raf = 0;
    if (!document.hidden && !frozen) { last = performance.now(); raf = requestAnimationFrame(frame); }
  });
  /* ---------- First visit: measure this GPU before choosing the starting level ----------
     A few real frames are rendered and timed (synchronised with a 1-pixel read), at full
     quality first. Only if they cost more than half a 60 fps frame does the starting level
     drop — proportionally, then re-checked once. Devices that handle it keep everything. */
  if ((needsCalibration() || wantsGpuCheck()) && !reduceMotion) {
    const px = new Uint8Array(4);
    const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const time = (n: number) => { sync(); const t = performance.now(); for (let i = 0; i < n; i++) { bgTime += 1 / 60; render(); } sync(); return (performance.now() - t) / n; };
    const BUDGET = 8; // ms of GPU work per frame we allow the background at 60 fps
    // always at full quality, whatever level is remembered; the best of a few frames, because an idle
    // GPU needs a moment to clock up
    const keep = k;
    const use = (q: typeof k) => { const re = q.scale !== k.scale; k = q; if (re) { dirty = true; resize(); } };
    use(knobsFor(0, 0));
    measuring = true; stylesLive(1000); listedAt = -1e9;
    time(1); // warm-up (shader compile, first texture uploads)
    const until = performance.now() + 120;
    let ms0 = Infinity;
    for (let i = 0; i < 6 && (i < 3 || performance.now() < until); i++) ms0 = Math.min(ms0, time(1));
    use(keep);
    const first = needsCalibration();
    bootGpu(ms0); // may switch the whole page to lite mode, before any of it is shown
    let g = k.gpu, msG = ms0;
    if (!first && !k.lite && k.gpu > 0 && ms0 < BUDGET / 2) { g = 0; seedGpu(0); } // remembered as weak, measured as strong: believe the measurement
    else if (!first || k.lite) { /* a remembered level stays the starting point */ }
    else if (ms0 > BUDGET) {
      const ratio = ms0 / BUDGET;
      g = ratio < 1.4 ? 1 : ratio < 2 ? 2 : ratio < 2.8 ? 3 : ratio < 4.5 ? 4 : 5;
      seedGpu(g);
      if (g < 5) { msG = time(3); if (msG > BUDGET * 1.3) { g = Math.min(5, g + 1); seedGpu(g); } }
    } else { g = 0; seedGpu(0); }
    measuring = false; alphaCache.clear(); listedAt = -1e9; lastGlass = '';
    if (frozen) render();
    stats.calibration = `full ${ms0.toFixed(1)} ms → rung ${g}${g ? ` (${msG.toFixed(1)} ms)` : ''}`;
  }
  // the canvas is invisible until the intro reveals the page: don't simulate/draw before that
  const html = document.documentElement;
  const start = () => { if (!raf && !frozen) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  if (html.classList.contains('revealed') || html.classList.contains('drawing') || html.classList.contains('revealing')) { if (frozen) render(); start(); } // frozen: there is no loop to draw the first picture
  else {
    render(); // one frame ready for the fade-in
    const mo = new MutationObserver(() => {
      if (html.classList.contains('revealed') || html.classList.contains('revealing')) { mo.disconnect(); start(); }
    });
    mo.observe(html, { attributes: true, attributeFilter: ['class'] });
  }
  canvas.classList.add('is-ready');
  return true;
}
