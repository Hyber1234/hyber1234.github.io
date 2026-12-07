#extension GL_OES_standard_derivatives : enable
precision highp float;

/* Abstract black liquid: domain-warped noise shaded as a glossy surface.
   The mouse drags and swirls it, clicks send out ripples. */

uniform vec2 u_resolution;
uniform float u_time;
uniform vec2 u_mouse;      // px, origin bottom-left
uniform vec2 u_mouseVel;   // smoothed mouse velocity, in height-normalised units
uniform vec4 u_clicks[4];  // xy = px, z = start time, w = strength

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

// few octaves on purpose: liquid is smooth, high frequencies read as grain
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 3; i++) {
    v += a * noise(p);
    p = r * p * 2.02;
    a *= 0.5;
  }
  return v;
}

void main() {
  float H = u_resolution.y;
  vec2 uv = gl_FragCoord.xy / H;
  vec2 m = u_mouse / H;
  float t = u_time;

  // mouse: drag the liquid along with the cursor, plus a soft swirl around it
  vec2 d = uv - m;
  float fall = exp(-dot(d, d) * 14.0);
  uv -= u_mouseVel * 2.2 * fall;
  float ang = length(u_mouseVel) * 9.0 * fall;
  float s = sin(ang), c = cos(ang);
  uv = m + mat2(c, -s, s, c) * (uv - m);

  // clicks: expanding ripples that fade out
  for (int i = 0; i < 4; i++) {
    vec4 k = u_clicks[i];
    float age = t - k.z;
    if (k.w > 0.0 && age > 0.0 && age < 3.0) {
      vec2 cp = k.xy / H;
      vec2 dv = uv - cp;
      float r = length(dv);
      float front = age * 0.42;
      float wave = sin((r - front) * 38.0) * exp(-age * 1.5) * exp(-abs(r - front) * 9.0);
      uv += (dv / (r + 1e-4)) * wave * 0.03 * k.w;
    }
  }

  // domain-warped flow
  vec2 p = uv * 0.9;
  vec2 q = vec2(fbm(p + vec2(0.0, t * 0.04)), fbm(p + vec2(5.2, 1.3) - t * 0.03));
  vec2 w = vec2(fbm(p + 3.2 * q + vec2(1.7, 9.2) + t * 0.05),
                fbm(p + 3.2 * q + vec2(8.3, 2.8) - t * 0.045));
  float h = fbm(p + 3.0 * w);
  h = smoothstep(0.15, 0.85, h); // fuller, rounder blobs

  // treat h as a height field → normal → glossy black shading
  // slope per pixel → per screen height, so the look doesn't depend on resolution
  vec2 g = vec2(dFdx(h), dFdy(h)) * u_resolution.y;
  vec3 n = normalize(vec3(-g * 0.11, 1.0));
  vec3 L = normalize(vec3(-0.35, 0.6, 0.75));
  vec3 V = vec3(0.0, 0.0, 1.0);
  float diff = max(dot(n, L), 0.0);
  float spec = pow(max(dot(reflect(-L, n), V), 0.0), 14.0);
  float rim = pow(1.0 - max(n.z, 0.0), 2.0);

  vec3 col = vec3(0.018, 0.018, 0.022);
  col += diff * 0.012;
  col += spec * 0.24 * vec3(0.92, 0.95, 1.0);
  col += rim * 0.06;
  col += smoothstep(0.55, 0.9, h) * 0.015;

  // a little more light near the cursor so the interaction reads
  col += spec * fall * 0.18;

  // vignette into the page background
  vec2 sc = gl_FragCoord.xy / u_resolution - 0.5;
  col *= 1.0 - dot(sc, sc) * 0.9;

  gl_FragColor = vec4(col, 1.0);
}
