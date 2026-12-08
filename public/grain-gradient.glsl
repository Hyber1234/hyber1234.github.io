#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

/** @resolution */
uniform vec2 u_resolution;
/** @time */
uniform float u_time;
/**
 * @label Drift Speed
 * @default 1
 * @range 0, 3
 */
uniform float u_speed;
/**
 * @label Grain Amount
 * @default 0.09
 * @range 0, 0.25
 */
uniform float u_grain;
/**
 * @label Grain Evolution
 * @default 0.6
 * @range 0, 2
 */
uniform float u_grainSpeed;
/**
 * @label Background · Deep Teal Black
 * @color
 * @default #031516
 */
uniform vec3 u_c0;
/**
 * @label Outer Body · Dark Teal
 * @color
 * @default #0C3B42
 */
uniform vec3 u_c1;
/**
 * @label Mid Body · Luminous Cyan
 * @color
 * @default #2CB4D2
 */
uniform vec3 u_c2;
/**
 * @label Inner Body · Icy Blue
 * @color
 * @default #A6D6F3
 */
uniform vec3 u_c3;
/**
 * @label Core · Near-White Pink
 * @color
 * @default #F6E8EC
 */
uniform vec3 u_c4;
/**
 * @label Halftone Strength
 * @default 0.85
 * @range 0, 1
 */
uniform float u_halftone;
/**
 * @label Dot Spacing
 * @default 4
 * @range 2, 10
 */
uniform float u_dotSpacing;
/**
 * @label Color Opacity (background stays solid)
 * @default 0.6
 * @range 0, 1
 */
uniform float u_opacity;
/**
 * @label Grain Size
 * @default 1
 * @range 1, 4
 */
uniform float u_grainSize;

float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float hq(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
}

// Heatmap through the body: background -> dark teal rim -> cyan -> icy blue -> pale core.
vec3 heat(float v){
  v = max(v, 0.0);
  vec3 c = mix(u_c0, u_c1, smoothstep(0.04, 0.30, v));
  c = mix(c, u_c2, smoothstep(0.24, 0.75, v));
  c = mix(c, u_c3, smoothstep(0.7, 1.35, v));
  c = mix(c, u_c4, smoothstep(1.25, 2.1, v));
  return c;
}

// One soft lobe: a gaussian whose radius wobbles with direction, so the membrane is rounded but irregular.
float lobe(vec2 p, vec2 c, float r, float seed, float t){
  vec2 d = p - c;
  float len = length(d) + 1e-4;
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
  float asp = u_resolution.x / u_resolution.y;
  vec2 uv = gl_FragCoord.xy / u_resolution;
  uv.y = 1.0 - uv.y;
  vec2 p = vec2(uv.x * asp, uv.y);
  float t = u_time * 0.035 * u_speed;

  // Shared liquid: all bodies live in the same slowly swirling medium.
  vec2 q = p * 1.2;
  vec2 w1 = vec2(vnoise(q + vec2(0.0, t * 0.7)), vnoise(q + vec2(4.1 - t * 0.6, 3.3)));
  vec2 w2 = vec2(vnoise(q * 2.0 + w1 * 1.6 + t * 0.4), vnoise(q * 2.0 + w1 * 1.6 + 7.7 - t * 0.35));
  vec2 wp = p + (w1 - 0.5) * 0.42 + (w2 - 0.5) * 0.12;

  // Six organisms, each two lobes that reach apart (elongate, narrow, pinch off) and pull back together.
  float D = 0.0;
  for (int i = 0; i < 6; i++){
    float fi = float(i);
    float h = hash(vec2(fi, 3.7));
    vec2 c = vec2(asp * (0.5 + 0.46 * sin(t * (0.55 + 0.2 * h) + fi * 2.4)),
                  0.5 + 0.44 * cos(t * (0.45 + 0.15 * hash(vec2(fi, 9.2))) + fi * 1.7));
    float a = fi * 1.9 + t * (0.6 + 0.3 * h);
    float reach = (0.05 + 0.13 * (0.5 + 0.5 * sin(t * (0.8 + 0.3 * h) + fi * 2.2)));
    vec2 o = vec2(cos(a), sin(a)) * reach;
    float r = (0.17 + 0.08 * h) * (1.0 + 0.15 * sin(t * 1.1 + fi * 1.3));
    D += lobe(wp, c + o, r, fi, t);
    D += lobe(wp, c - o, r * (0.75 + 0.2 * h), fi + 11.0, t);
  }

  D += (vnoise(wp * 3.0 + vec2(t, -t)) - 0.5) * 0.12 * smoothstep(0.05, 0.5, D);
  vec3 colr = heat(D);

  // Halftone screen: fixed 45deg dot grid, dot size driven by the fluid's brightness.
  float cell = max(u_dotSpacing, 2.0);
  vec2 hp = mat2(0.7071, -0.7071, 0.7071, 0.7071) * gl_FragCoord.xy / cell;
  float dist = length(fract(hp) - 0.5);
  float lum = dot(colr, vec3(0.299, 0.587, 0.114));
  float rad = sqrt(clamp(lum, 0.0, 1.0)) * 0.72;
  float aa = 0.75 / cell;
  float dotm = 1.0 - smoothstep(rad - aa, rad + aa, dist);
  vec3 base = mix(u_c0, colr, 0.3);
  vec3 ht = mix(base, min(colr * 1.12, vec3(1.0)), dotm);
  colr = mix(colr, ht, u_halftone);

  // Temporally coherent grain: fixed cells whose values crossfade slowly, phase drifting in soft waves.
  vec2 g = floor(gl_FragCoord.xy / max(u_grainSize, 1.0));
  float ph = hq(g + 9.1) + vnoise(gl_FragCoord.xy * 0.004 + u_time * 0.03) * 1.5;
  float tt = u_time * u_grainSpeed + ph;
  float i0 = floor(tt);
  float f = smoothstep(0.0, 1.0, fract(tt));
  float n = mix(grainVal(g, i0), grainVal(g, i0 + 1.0), f) / sqrt((1.0 - f) * (1.0 - f) + f * f);

  colr = clamp(colr + n * u_grain, 0.0, 1.0);
  vec3 bg = clamp(u_c0 + n * u_grain, 0.0, 1.0);
  gl_FragColor = vec4(mix(bg, colr, u_opacity), 1.0);
}
