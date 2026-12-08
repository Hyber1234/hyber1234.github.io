/**
 * Real-time fluid simulation background (Navier–Stokes, "stable fluids" on the GPU).
 * Velocity is advected, made divergence-free with a pressure solve, and given
 * swirl with vorticity confinement. Ink (dye) is carried by the flow and shaded
 * as a glossy black liquid. Mouse movement pushes the fluid; clicks inject bursts.
 *
 * Based on the approach popularised by Pavel Dobryakov's WebGL-Fluid-Simulation (MIT).
 */

import { onKnobs, getKnobs, reportGpu, reportCpu, needsCalibration, seedGpu, stats } from './perf';
import { fxOff } from './fx';

// A quiet, ambient background: the look (ink, shading, glass) is unchanged; the motion is
// calm — slow swirl, motion that settles quickly, and only soft, delayed reactions to input.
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
const GLASS_SELECTOR = '.header, .hero, .socials__link, .socials__stripes, .pp-overview';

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
  clear: `${HEAD}
uniform sampler2D uTexture; uniform float value;
void main () { fragColor = value * texture(uTexture, vUv); }`,

  splat: `${HEAD}
uniform sampler2D uTarget; uniform float aspectRatio; uniform vec3 color; uniform vec2 point; uniform float radius;
void main () {
  vec2 p = vUv - point.xy;
  p.x *= aspectRatio;
  vec3 splat = exp(-dot(p, p) / radius) * color;
  fragColor = vec4(texture(uTarget, vUv).xyz + splat, 1.0);
}`,

  advection: `${HEAD}
uniform sampler2D uVelocity, uSource; uniform vec2 texelSize; uniform float dt, dissipation;
void main () {
  vec2 coord = vUv - dt * texture(uVelocity, vUv).xy * texelSize;
  vec4 result = texture(uSource, coord);
  fragColor = result / (1.0 + dissipation * dt);
}`,

  divergence: `${HEAD}
uniform sampler2D uVelocity;
void main () {
  float L = texture(uVelocity, vL).x;
  float R = texture(uVelocity, vR).x;
  float T = texture(uVelocity, vT).y;
  float B = texture(uVelocity, vB).y;
  vec2 C = texture(uVelocity, vUv).xy;
  if (vL.x < 0.0) L = -C.x;
  if (vR.x > 1.0) R = -C.x;
  if (vT.y > 1.0) T = -C.y;
  if (vB.y < 0.0) B = -C.y;
  fragColor = vec4(0.5 * (R - L + T - B), 0.0, 0.0, 1.0);
}`,

  curl: `${HEAD}
uniform sampler2D uVelocity;
void main () {
  float L = texture(uVelocity, vL).y;
  float R = texture(uVelocity, vR).y;
  float T = texture(uVelocity, vT).x;
  float B = texture(uVelocity, vB).x;
  fragColor = vec4(0.5 * (R - L - T + B), 0.0, 0.0, 1.0);
}`,

  vorticity: `${HEAD}
uniform sampler2D uVelocity, uCurl; uniform float curl, dt;
void main () {
  float L = texture(uCurl, vL).x;
  float R = texture(uCurl, vR).x;
  float T = texture(uCurl, vT).x;
  float B = texture(uCurl, vB).x;
  float C = texture(uCurl, vUv).x;
  vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
  force /= length(force) + 0.0001;
  force *= curl * C;
  force.y *= -1.0;
  vec2 v = texture(uVelocity, vUv).xy + force * dt;
  fragColor = vec4(clamp(v, -1000.0, 1000.0), 0.0, 1.0);
}`,

  pressure: `${HEAD}
uniform sampler2D uPressure, uDivergence;
void main () {
  float L = texture(uPressure, vL).x;
  float R = texture(uPressure, vR).x;
  float T = texture(uPressure, vT).x;
  float B = texture(uPressure, vB).x;
  float div = texture(uDivergence, vUv).x;
  fragColor = vec4((L + R + B + T - div) * 0.25, 0.0, 0.0, 1.0);
}`,

  gradientSubtract: `${HEAD}
uniform sampler2D uPressure, uVelocity;
void main () {
  float L = texture(uPressure, vL).x;
  float R = texture(uPressure, vR).x;
  float T = texture(uPressure, vT).x;
  float B = texture(uPressure, vB).x;
  vec2 v = texture(uVelocity, vUv).xy - vec2(R - L, T - B);
  fragColor = vec4(v, 0.0, 1.0);
}`,

  // Ink is treated as the height of a black, glossy liquid surface.
  // Ink is treated as the height of a black, glossy liquid surface.
  // Glass panels (header, hero) refract, blur and catch light from the liquid behind them.
  // the liquid surface, shaded once per frame into a texture; the display pass and every
  // glass blur tap read this texture (1 fetch per tap instead of re-shading: 5 fetches)
  surface: `${HEAD}
uniform sampler2D uTexture; uniform vec2 dyeTexel;
vec3 shade (vec2 uv) {
  // wide, soft gradient so the surface reads as smooth rolling liquid, not fine streaks
  vec2 o = dyeTexel * 3.0;
  float c = texture(uTexture, uv).r;
  float l = texture(uTexture, uv - vec2(o.x, 0.0)).r;
  float r = texture(uTexture, uv + vec2(o.x, 0.0)).r;
  float t = texture(uTexture, uv + vec2(0.0, o.y)).r;
  float b = texture(uTexture, uv - vec2(0.0, o.y)).r;
  vec3 n = normalize(vec3((l - r) * 2.2, (b - t) * 2.2, 1.0));
  vec3 L = normalize(vec3(-0.4, 0.55, 0.75));
  float spec = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 10.0);
  float rim = pow(1.0 - n.z, 1.2);
  vec3 col = vec3(0.016, 0.016, 0.02);
  col += smoothstep(0.0, 1.2, c) * 0.06;   // ink body: lifted just off black
  col += spec * 0.42 * vec3(0.93, 0.96, 1.0);
  col += rim * 0.16;
  return col;
}

void main () { fragColor = vec4(shade(vUv), 1.0); }`,

  display: `${HEAD}
uniform float aspectRatio;
uniform vec2 uView;            // viewport in CSS px
uniform vec4 uGlass[8];        // panel centre (x, y) + half size (w, h), CSS px, y up
uniform float uGlassR[8];      // corner radius, px
uniform float uGlassA[8];      // panel opacity (home panels fade out while a view is open)
uniform vec2 uGlassClip[8];    // visible y-range (y up) — panels inside a scrolling view are cut at its edges
uniform int uGlassCount;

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
    float rad = uGlassR[i];
    float alpha = uGlassA[i];
    if (alpha < 0.01) continue;
    if (px.y < uGlassClip[i].x || px.y > uGlassClip[i].y) continue;
    float d = sdRoundBox(px - c, hs, rad);
    if (d > 1.0) continue;
    // surface normal of the panel edge (from the distance field)
    vec2 e = vec2(1.0, 0.0);
    vec2 g = normalize(vec2(
      sdRoundBox(px - c + e.xy, hs, rad) - sdRoundBox(px - c - e.xy, hs, rad),
      sdRoundBox(px - c + e.yx, hs, rad) - sdRoundBox(px - c - e.yx, hs, rad)) + 1e-5);
    // bevel width scales with the panel so small buttons get a proportionate rim
    float bevelW = min(28.0, min(hs.x, hs.y) * 0.55);
    float inside = clamp(-d / bevelW, 0.0, 1.0);  // 0 at the rim → 1 deeper in
    float bevel = pow(1.0 - inside, 2.0);
    // refraction: thick rounded edge bends the view inward, centre slightly magnifies
    vec2 refr = -g * bevel * bevelW * 0.8 + (px - c) * -0.04;
    vec2 uv2 = (px + refr) / uView;
    // frosted: heavy blur of the refracted liquid — three rings of 8 taps, jittered per
    // pixel so the frost looks grainy-soft instead of showing the tap pattern
    float jit = fract(sin(dot(px, vec2(12.9898, 78.233))) * 43758.5453);
    vec3 glass = S(uv2) * 0.07;
    for (int k = 0; k < 8; k++) {
      float a = float(k) * 0.785398 + jit * 0.785398;
      vec2 dir = vec2(cos(a), sin(a));
      glass += S(uv2 + dir * 12.0 / uView) * 0.045;
      if (uFrost >= 16) glass += S(uv2 + dir.yx * vec2(1.0, -1.0) * 26.0 / uView) * 0.04;
      if (uFrost >= 24) glass += S(uv2 - dir * 42.0 / uView) * 0.03;
    }
    glass *= uFrostNorm;
    glass = mix(glass, vec3(dot(glass, vec3(0.33))), 0.35); // frost mutes the colour a little
    glass *= 1.25;                                 // glass gathers a little light
    glass += vec3(0.04, 0.042, 0.05);              // milky frost tint
    glass += (jit - 0.5) * 0.012;                  // fine frosted grain
    // light catching the rim, brighter on the top-left facing edges
    float facing = clamp(dot(g, normalize(vec2(-0.6, 0.8))) * 0.5 + 0.5, 0.0, 1.0);
    glass += pow(bevel, 3.0) * (0.05 + 0.16 * facing);
    // soft diagonal sheen across the panel
    float sheen = smoothstep(0.0, 1.0, 1.0 - abs(((px.x - c.x) / hs.x + (px.y - c.y) / hs.y) * 0.5 - 0.35) * 2.2);
    glass += sheen * 0.012;
    float aa = clamp(0.5 - d, 0.0, 1.0);           // anti-aliased panel edge
    col = mix(col, glass, aa * alpha);
  }

  vec2 sc = vUv - 0.5;
  col *= 1.0 - dot(sc, sc) * 0.9;        // vignette
  fragColor = vec4(col, 1.0);
}`,
};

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
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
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

  let velocity: DoubleFBO, dye: DoubleFBO, pressure: DoubleFBO, divergence: FBO, curl: FBO, surface: FBO;
  const initFramebuffers = () => {
    surface = createFBO(gl.drawingBufferWidth, gl.drawingBufferHeight);
    // the dye (ink) grid never needs more texels than the canvas has pixels: on phones
    // (canvas ≈ 390 px wide) a 512 dye grid was 1.7× the screen's pixels in every dye pass
    const short = Math.min(gl.drawingBufferWidth, gl.drawingBufferHeight);
    const s = res(Math.min(k.sim, short)), d = res(Math.min(k.dye, short));
    velocity = createDouble(s.w, s.h);
    dye = createDouble(d.w, d.h);
    pressure = createDouble(s.w, s.h);
    divergence = createFBO(s.w, s.h);
    curl = createFBO(s.w, s.h);
  };

  /* ---------- Size ---------- */
  let k = getKnobs();
  let dirty = false;
  const resize = () => {
    const s = Math.min(window.devicePixelRatio || 1, 2) * k.scale;
    // measure the canvas itself: on phones innerHeight and the CSS viewport can differ
    // (collapsing address bar), which would misalign the glass panels
    const w = Math.max(1, Math.round(canvas.clientWidth * s));
    const h = Math.max(1, Math.round(canvas.clientHeight * s));
    if (canvas.width === w && canvas.height === h && velocity && !dirty) return;
    dirty = false;
    canvas.width = w;
    canvas.height = h;
    initFramebuffers();
  };
  resize();
  window.addEventListener('resize', () => resize());

  /* ---------- Splats ---------- */
  const aspect = () => canvas.width / canvas.height;
  const splat = (x: number, y: number, dx: number, dy: number, ink: number, radiusScale = 1) => {
    P.splat.use();
    gl.uniform1i(P.splat.u.uTarget, velocity.read.attach(0));
    gl.uniform1f(P.splat.u.aspectRatio, aspect());
    gl.uniform2f(P.splat.u.point, x, y);
    gl.uniform3f(P.splat.u.color, dx, dy, 0);
    let r = (CONFIG.SPLAT_RADIUS / 100) * radiusScale;
    if (aspect() > 1) r *= aspect();
    gl.uniform1f(P.splat.u.radius, r);
    blit(velocity.write);
    velocity.swap();

    gl.uniform1i(P.splat.u.uTarget, dye.read.attach(0));
    gl.uniform3f(P.splat.u.color, ink, ink, ink);
    blit(dye.write);
    dye.swap();
  };
  const randomSplat = (strength = 1, force = strength) => {
    const a = Math.random() * Math.PI * 2;
    const f = (300 + Math.random() * 500) * force;
    splat(Math.random(), Math.random(), Math.cos(a) * f, Math.sin(a) * f, 0.9 * strength, 2.2);
  };

  /* ---------- Input ---------- */
  const pointer = { x: 0, y: 0, px: 0, py: 0, moved: false, has: false };
  // raw coordinates only; converted once per frame (no layout reads inside input events)
  let rawX = 0, rawY = 0, rawMoved = false, rawTouch = false;
  window.addEventListener('pointermove', (e) => { rawX = e.clientX; rawY = e.clientY; rawMoved = true; rawTouch = e.pointerType === 'touch'; }, { passive: true });
  const rawClicks: { x: number; y: number; s: number }[] = [];
  const clicks: { x: number; y: number; s: number }[] = [];
  window.addEventListener('pointerdown', (e) => { rawClicks.push({ x: e.clientX, y: e.clientY, s: e.pointerType === 'touch' ? CONFIG.TOUCH : 1 }); }, { passive: true });
  // the smoothed cursor the liquid actually reacts to
  const soft = { x: 0, y: 0, ready: false, touch: 1 };

  const correctDx = (d: number) => (aspect() < 1 ? d * aspect() : d);
  const correctDy = (d: number) => (aspect() > 1 ? d / aspect() : d);

  /* ---------- Simulation step ---------- */
  const step = (dt: number) => {
    gl.disable(gl.BLEND);

    P.curl.use();
    gl.uniform2f(P.curl.u.texelSize, ...velocity.texel);
    gl.uniform1i(P.curl.u.uVelocity, velocity.read.attach(0));
    blit(curl);

    P.vorticity.use();
    gl.uniform2f(P.vorticity.u.texelSize, ...velocity.texel);
    gl.uniform1i(P.vorticity.u.uVelocity, velocity.read.attach(0));
    gl.uniform1i(P.vorticity.u.uCurl, curl.attach(1));
    gl.uniform1f(P.vorticity.u.curl, CONFIG.CURL);
    gl.uniform1f(P.vorticity.u.dt, dt);
    blit(velocity.write);
    velocity.swap();

    P.divergence.use();
    gl.uniform2f(P.divergence.u.texelSize, ...velocity.texel);
    gl.uniform1i(P.divergence.u.uVelocity, velocity.read.attach(0));
    blit(divergence);

    P.clear.use();
    gl.uniform1i(P.clear.u.uTexture, pressure.read.attach(0));
    gl.uniform1f(P.clear.u.value, CONFIG.PRESSURE);
    blit(pressure.write);
    pressure.swap();

    P.pressure.use();
    gl.uniform2f(P.pressure.u.texelSize, ...velocity.texel);
    gl.uniform1i(P.pressure.u.uDivergence, divergence.attach(0));
    for (let i = 0; i < k.iter; i++) {
      gl.uniform1i(P.pressure.u.uPressure, pressure.read.attach(1));
      blit(pressure.write);
      pressure.swap();
    }

    P.gradientSubtract.use();
    gl.uniform2f(P.gradientSubtract.u.texelSize, ...velocity.texel);
    gl.uniform1i(P.gradientSubtract.u.uPressure, pressure.read.attach(0));
    gl.uniform1i(P.gradientSubtract.u.uVelocity, velocity.read.attach(1));
    blit(velocity.write);
    velocity.swap();

    P.advection.use();
    gl.uniform2f(P.advection.u.texelSize, ...velocity.texel);
    gl.uniform1i(P.advection.u.uVelocity, velocity.read.attach(0));
    gl.uniform1i(P.advection.u.uSource, velocity.read.attach(0));
    gl.uniform1f(P.advection.u.dt, dt);
    gl.uniform1f(P.advection.u.dissipation, CONFIG.VELOCITY_DISSIPATION);
    blit(velocity.write);
    velocity.swap();

    gl.uniform1i(P.advection.u.uVelocity, velocity.read.attach(0));
    gl.uniform1i(P.advection.u.uSource, dye.read.attach(1));
    gl.uniform1f(P.advection.u.dissipation, CONFIG.DENSITY_DISSIPATION);
    blit(dye.write);
    dye.swap();
  };

  /* ---------- Glass panels ----------
     Boxes are read every frame (panels move with scroll, overscroll and transitions) —
     reads only, at the start of the frame before anything writes, so no forced reflow.
     Computed styles (opacity of fading panels, corner radii) are only read while
     something can actually be changing them: during view changes and scrolling. */
  const glassAll = Array.from(document.querySelectorAll<HTMLElement>(GLASS_SELECTOR));
  const glassClip = new Float32Array(16);
  const glassData = new Float32Array(32);
  const glassR = new Float32Array(8);
  const glassA = new Float32Array(8);
  const homeGrid = document.querySelector<HTMLElement>('.grid');
  const radius = new Map<HTMLElement, number>();
  const alphaCache = new Map<HTMLElement, number>();
  let stylesLiveUntil = performance.now() + 3000;
  const stylesLive = (ms: number) => { stylesLiveUntil = Math.max(stylesLiveUntil, performance.now() + ms); };
  window.addEventListener('viewchange', () => stylesLive(2600));
  window.addEventListener('scroll', () => stylesLive(1300), { capture: true, passive: true });
  window.addEventListener('resize', () => { radius.clear(); stylesLive(500); });
  const frostNorm = (t: number) => 0.99 / (0.07 + 8 * (0.045 + (t >= 16 ? 0.04 : 0) + (t >= 24 ? 0.03 : 0)));

  let lastGlass = '';
  const render = (still = false) => {
    const cr = canvas.getBoundingClientRect();
    const vw = cr.width, vh = cr.height;
    const live = performance.now() < stylesLiveUntil;
    let gridA = 1;
    if (homeGrid) {
      if (live) {
        const gs = getComputedStyle(homeGrid);
        gridA = gs.visibility === 'hidden' ? 0 : parseFloat(gs.opacity);
        alphaCache.set(homeGrid, gridA);
      } else gridA = alphaCache.get(homeGrid) ?? 1;
    }
    const glassEls = glassAll.filter((el) => !el.closest('[hidden]') && !el.closest('.pview:not(.is-active)')).slice(0, 8);
    glassEls.forEach((el, i) => {
      glassClip[i * 2] = -1e5; glassClip[i * 2 + 1] = 1e5;
      if (homeGrid?.contains(el)) glassA[i] = gridA;
      else {
        const view = el.closest<HTMLElement>('.pview');
        if (view) {
          // frosted card in a project view: fades with the view / its article / its own entrance
          if (live || !alphaCache.has(el)) {
            const cs = getComputedStyle(el);
            const art = el.closest<HTMLElement>('.pp')!;
            alphaCache.set(el, cs.visibility === 'hidden' ? 0
              : parseFloat(cs.opacity) * parseFloat(getComputedStyle(art).opacity) * parseFloat(getComputedStyle(view).opacity));
          }
          glassA[i] = alphaCache.get(el)!;
          const sc = view.firstElementChild!.getBoundingClientRect();
          glassClip[i * 2] = cr.bottom - sc.bottom; glassClip[i * 2 + 1] = cr.bottom - sc.top;
        } else glassA[i] = 1;
      }
      const b = el.getBoundingClientRect();
      // panel centre in the canvas's own space (y up)
      glassData.set([b.left - cr.left + b.width / 2, cr.bottom - (b.top + b.height / 2), b.width / 2, b.height / 2], i * 4);
      let rr = radius.get(el);
      if (rr === undefined) { rr = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0; radius.set(el, rr); }
      glassR[i] = rr;
    });

    // frozen redraws: the liquid hasn't moved, so if no glass panel moved either, skip it
    if (still) {
      const key = glassData.join(',') + glassA.join(',') + glassClip.join(',');
      if (key === lastGlass) return;
      lastGlass = key;
    }
    // 1) shade the liquid once into the surface texture (unchanged while frozen)
    const q1 = still ? null : pBegin('surface');
    if (!still) {
    P.surface.use();
    gl.uniform2f(P.surface.u.dyeTexel, ...dye.texel);
    gl.uniform1i(P.surface.u.uTexture, dye.read.attach(0));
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
    gl.uniform1i(P.display.u.uGlassCount, fxOff('glass') ? 0 : glassEls.length);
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

  /* ---------- Loop ---------- */
  let frozen = k.frozen;
  let first = true;
  let raf = 0;
  let last = performance.now();
  let simAcc = 0;
  let ambient = 0;
  for (let i = 0; i < 6; i++) randomSplat(1.2, 0.5);

  const frame = (now: number) => {
    if (fxOff('fluid')) { last = now; raf = requestAnimationFrame(frame); return; }
    const t0 = performance.now();
    const dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    resize();
    const timing = !!timer && !profOn() && pending.length < 3 && (timedFrames++ & 3) === 0;
    let q: WebGLQuery | null = null;
    if (timing) { q = gl.createQuery(); gl.beginQuery(timer!.TIME_ELAPSED_EXT, q!); }

    // input, converted here once per frame
    if (rawMoved || rawClicks.length) {
      const c = canvas.getBoundingClientRect();
      const uv = (x: number, y: number) => ({ x: (x - c.left) / c.width, y: 1 - (y - c.top) / c.height });
      if (rawMoved) {
        rawMoved = false;
        const p = uv(rawX, rawY);
        if (!pointer.has) { pointer.px = p.x; pointer.py = p.y; pointer.has = true; }
        pointer.x = p.x; pointer.y = p.y; pointer.moved = true;
        soft.touch = rawTouch ? CONFIG.TOUCH : 1;
        if (!soft.ready) { soft.x = p.x; soft.y = p.y; soft.ready = true; }
      }
      while (rawClicks.length) { const r = rawClicks.shift()!; clicks.push({ ...uv(r.x, r.y), s: r.s }); }
    }
    // the liquid follows a smoothed cursor: it trails the real one and eases in, so motion
    // reaches the background gradually instead of as an immediate, sharp wake
    if (soft.ready) {
      const ease = 1 - Math.exp(-CONFIG.POINTER_EASE * dt);
      const cap = (v: number) => Math.max(-CONFIG.MAX_MOVE, Math.min(CONFIG.MAX_MOVE, v));
      const dx = correctDx(cap((pointer.x - soft.x) * ease));
      const dy = correctDy(cap((pointer.y - soft.y) * ease));
      soft.x += (pointer.x - soft.x) * ease;
      soft.y += (pointer.y - soft.y) * ease;
      if (Math.abs(dx) + Math.abs(dy) > 0.00015) {
        const f = CONFIG.SPLAT_FORCE * soft.touch;
        splat(soft.x, soft.y, dx * f, dy * f, CONFIG.MOVE_INK * soft.touch);
      }
      pointer.moved = false;
    }
    while (clicks.length) {
      const c = clicks.shift()!;
      // a click: an outward burst in several directions + a blob of ink
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.random() * 0.5;
        const f = CONFIG.CLICK_FORCE * c.s;
        splat(c.x + Math.cos(a) * 0.01, c.y + Math.sin(a) * 0.01, Math.cos(a) * f, Math.sin(a) * f, (CONFIG.CLICK_INK / 6) * c.s, 0.8);
      }
    }
    if (!reduceMotion) {
      ambient += dt;
      if (ambient > CONFIG.AMBIENT_EVERY) { ambient = 0; randomSplat(0.95, 0.6 * CONFIG.AMBIENT_FORCE); } // less often, same ink per second
      // on struggling GPUs the simulation may run below the display rate; rendering stays per frame
      simAcc += dt;
      if ((!k.simHz || simAcc >= 1 / k.simHz - 0.002) && !fxOff('sim')) { const qs = pBegin('sim'); step(Math.min(simAcc, 1 / 20)); pEnd(qs); simAcc = 0; }
    }
    render();
    if (q) { gl.endQuery(timer!.TIME_ELAPSED_EXT); pending.push(q); }
    pollTimer();
    if (profOn()) pPoll();
    reportCpu('fluid', performance.now() - t0);
    // frozen: keep the last frame and stop the loop (scroll / view changes / resize redraw it)
    raf = frozen ? 0 : requestAnimationFrame(frame);
  };
  onKnobs((next) => {
    const rebuild = next.sim !== k.sim || next.dye !== k.dye || next.scale !== k.scale;
    k = next;
    if (rebuild && !first) { dirty = true; resize(); for (let i = 0; i < 6; i++) randomSplat(1.2, 0.5); }
    const wasFrozen = frozen;
    frozen = k.frozen;
    if (wasFrozen && !frozen && !raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); }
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
  // frozen: still redraw while a view change fades / moves the glass panels
  window.addEventListener('viewchange', () => {
    if (!frozen) return;
    const until = performance.now() + 2600;
    const tick = () => { render(true); if (frozen && performance.now() < until) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(raf);
    raf = 0;
    if (!document.hidden && !frozen) { last = performance.now(); raf = requestAnimationFrame(frame); }
  });
  /* ---------- First visit: measure this GPU before choosing the starting level ----------
     A few real frames are rendered and timed (synchronised with a 1-pixel read), at full
     quality first. Only if they cost more than half a 60 fps frame does the starting level
     drop — proportionally, then re-checked once. Devices that handle it keep everything. */
  if (needsCalibration() && !reduceMotion) {
    const px = new Uint8Array(4);
    const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const time = (n: number) => { sync(); const t = performance.now(); for (let i = 0; i < n; i++) { step(1 / 60); render(); } sync(); return (performance.now() - t) / n; };
    const BUDGET = 8; // ms of GPU work per frame we allow the background at 60 fps
    time(1); // warm-up (shader compile, first texture uploads)
    const ms0 = time(3);
    let g = 0, msG = ms0;
    if (ms0 > BUDGET) {
      const ratio = ms0 / BUDGET;
      g = ratio < 1.4 ? 1 : ratio < 2 ? 2 : ratio < 2.8 ? 3 : ratio < 4.5 ? 4 : 5;
      seedGpu(g);
      if (g < 5) { msG = time(3); if (msG > BUDGET * 1.3) { g = Math.min(5, g + 1); seedGpu(g); } }
    } else seedGpu(0);
    stats.calibration = `full ${ms0.toFixed(1)} ms → rung ${g}${g ? ` (${msG.toFixed(1)} ms)` : ''}`;
  }
  // the canvas is invisible until the intro reveals the page: don't simulate/draw before that
  const html = document.documentElement;
  const start = () => { if (!raf && !frozen) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  if (html.classList.contains('revealed') || html.classList.contains('drawing') || html.classList.contains('revealing')) start();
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
