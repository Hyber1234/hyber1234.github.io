/**
 * The two red-eye spheres (from level 50): pixel art painted into a small canvas and scaled up.
 * They never shrink or deform — damage only shows as a white hit flash and their health bars.
 *
 * - Watcher (many eyes): a black sphere covered in eyes. It alternates between a slow organic
 *   rotation (the eyes travel round the sphere) and a still phase where every eye blinks on its own.
 * - Seer (one eye): a glossy black sphere with one big red eye that blinks now and then and
 *   follows the player.
 */
const rgba = (r: number, g: number, b: number, a = 255) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
const K = { body: rgba(10, 8, 12), body2: rgba(26, 20, 30), rim: rgba(255, 255, 255), rim2: rgba(150, 140, 160), white: rgba(250, 246, 246), white2: rgba(196, 186, 190), red: rgba(232, 28, 44), red2: rgba(140, 6, 20), red3: rgba(255, 110, 100), pupil: rgba(6, 0, 2), flash: rgba(255, 255, 255), lid: rgba(36, 28, 40), hit: rgba(120, 104, 124) };

export const WATCHER_N = 52, SEER_N = 40;
export const WATCH_ROT = 4.2, WATCH_STILL = 3.2; // s per phase

// eye positions on the unit sphere (fibonacci spiral), with their own blink clocks
const EYES = Array.from({ length: 38 }, (_, i) => {
  const y = 1 - (i + 0.5) / 38 * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996;
  return { x: Math.cos(a) * r, y, z: Math.sin(a) * r, size: 0.75 + ((i * 37) % 10) / 24, blink: ((i * 53) % 100) / 100 * 2.4 + 0.4 };
});

function painter(n: number) {
  const cv = document.createElement('canvas');
  cv.width = n; cv.height = n;
  const g = cv.getContext('2d')!;
  const img = g.createImageData(n, n);
  const buf = new Uint32Array(img.data.buffer);
  const set = (x: number, y: number, c: number) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < n && y < n) buf[y * n + x] = c; };
  return { cv, g, img, buf, set, n };
}

/** the sphere body: black disc, a white rim on the light side, a soft inner shade */
function body(p: ReturnType<typeof painter>, gloss: boolean) {
  const { n, set } = p;
  const c = (n - 1) / 2, R = n / 2 - 1.5;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = Math.hypot(x - c, y - c);
    if (d > R + 0.5) continue;
    const edge = d > R - 1.1;
    const lit = (x - c) * -0.7 + (y - c) * -0.7 > 0;
    set(x, y, edge ? (lit ? K.rim : K.rim2) : d > R * 0.85 && !lit ? K.body2 : K.body);
  }
  if (gloss) {
    // two glossy arcs on the upper left, like the reference
    for (let a = 3.5; a < 4.6; a += 0.05) set(c + Math.cos(a) * R * 0.82, c + Math.sin(a) * R * 0.82, K.rim);
    for (let a = 1.9; a < 2.6; a += 0.06) set(c + Math.cos(a) * R * 0.84, c + Math.sin(a) * R * 0.84, K.rim2);
  }
}

/** an almond eye at (x, y): w × h, lid 0 = open … 1 = shut, iris looking (lx, ly) */
function eye(p: ReturnType<typeof painter>, x: number, y: number, w: number, h: number, lid: number, lx: number, ly: number, big: boolean) {
  const { set } = p;
  const hh = h * (1 - lid);
  for (let dy = -Math.ceil(h); dy <= Math.ceil(h); dy++) for (let dx = -Math.ceil(w); dx <= Math.ceil(w); dx++) {
    // almond: |y| < h·(1 − (x/w)²)
    const lim = hh * (1 - (dx / w) ** 2);
    const outer = h * (1 - (dx / w) ** 2);
    if (Math.abs(dx) > w || Math.abs(dy) > outer + 0.6) continue;
    if (Math.abs(dy) > lim) { if (lid > 0.05 && Math.abs(dy) <= outer) set(x + dx, y + dy, K.lid); continue; }
    if (Math.abs(dy) > lim - 0.9) { set(x + dx, y + dy, K.white2); continue; }
    const ix = dx - lx, iy = dy - ly, di = Math.hypot(ix, iy), ir = Math.min(h, w) * (big ? 0.78 : 0.7);
    let c = K.white;
    if (di < ir) {
      c = di < ir * 0.38 ? K.pupil : di > ir - 0.9 ? K.red2 : big && Math.sin(Math.atan2(iy, ix) * 11) > 0.5 && di > ir * 0.5 ? K.red3 : K.red;
    }
    set(x + dx, y + dy, c);
  }
  if (hh > 1.5) set(x - lx * 0.2 - w * 0.25, y - h * 0.35, K.flash);
}

/** Watcher: rotation angle and a phase clock come from its own timers */
export function createWatcherPainter() {
  const p = painter(WATCHER_N);
  return {
    canvas: p.cv,
    paint(rot: number, still: boolean, t: number, flash: number, lookX: number, lookY: number) {
      p.buf.fill(0);
      body(p, false);
      const c = (WATCHER_N - 1) / 2, R = WATCHER_N / 2 - 3;
      const cs = Math.cos(rot), sn = Math.sin(rot);
      const vis = EYES.map((e) => ({ e, x: e.x * cs + e.z * sn, z: -e.x * sn + e.z * cs, y: e.y })).filter((v) => v.z > 0.05).sort((a, b) => a.z - b.z);
      for (const v of vis) {
        // foreshortening: eyes near the rim are narrow
        const w = 4.6 * v.e.size * (0.3 + 0.7 * v.z), h = 2.5 * v.e.size * (0.5 + 0.5 * v.z);
        // still phase: each eye blinks on its own clock
        let lid = 0;
        if (still) { const k = (t + v.e.blink) % 2.6; lid = k < 0.18 ? Math.sin((k / 0.18) * Math.PI) : 0; }
        eye(p, c + v.x * R, c + v.y * R * 0.96, w, h, lid, lookX * 0.8, lookY * 0.5, false);
      }
      if (flash > 0) for (let i = 0; i < p.buf.length; i++) if ((p.buf[i] === K.body || p.buf[i] === K.body2) && (i % 4 === 0)) p.buf[i] = K.hit;
      p.g.putImageData(p.img, 0, 0);
    },
  };
}

export function createSeerPainter() {
  const p = painter(SEER_N);
  return {
    canvas: p.cv,
    paint(lid: number, lookX: number, lookY: number, flash: number, charging: number) {
      p.buf.fill(0);
      body(p, true);
      const c = (SEER_N - 1) / 2;
      eye(p, c, c, 14, 7.6, lid, lookX * 3, lookY * 1.6, true);
      // charging: the iris burns brighter
      if (charging > 0) for (let i = 0; i < p.buf.length; i++) if (p.buf[i] === K.red2 && (i % 2 === 0)) p.buf[i] = K.red3;
      if (flash > 0) for (let i = 0; i < p.buf.length; i++) if ((p.buf[i] === K.body || p.buf[i] === K.body2) && (i % 4 === 0)) p.buf[i] = K.hit;
      p.g.putImageData(p.img, 0, 0);
    },
  };
}

/**
 * The swap between a Watcher and a Seer: a flame front climbs the sphere from the bottom, burning
 * the old skin away pixel by pixel (jagged edge, flickering fire, rising embers) to show the new
 * one underneath. Both pictures are resampled to one N×N grid and mixed here.
 */
export function createBurner(N = WATCHER_N) {
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = N; return { c, g: c.getContext('2d', { willReadFrequently: true })! }; };
  const A = mk(), B = mk(), out = mk();
  const img = out.g.createImageData(N, N);
  const buf = new Uint32Array(img.data.buffer);
  // a fixed jagged pattern so the burn edge has teeth
  const noise = Float32Array.from({ length: N * N }, (_, i) => { const x = i % N, y = (i / N) | 0; const h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return h - Math.floor(h); });
  const FIRE = [rgba(255, 244, 170), rgba(255, 196, 60), rgba(255, 120, 30), rgba(220, 40, 30)];
  return {
    canvas: out.c,
    /** p 0 → 1: how far the fire has climbed; t: time (s) for the flicker */
    paint(from: HTMLCanvasElement, to: HTMLCanvasElement, p: number, t: number) {
      for (const [k, src] of [[A, from], [B, to]] as const) {
        k.g.clearRect(0, 0, N, N); k.g.imageSmoothingEnabled = false;
        // centred, keeping each sphere's own size relative to the bigger grid
        const s = (src.width / N) * N, o = (N - s) / 2;
        k.g.drawImage(src, Math.round(o), Math.round(o), Math.round(s), Math.round(s));
      }
      const a = new Uint32Array(A.g.getImageData(0, 0, N, N).data.buffer), b = new Uint32Array(B.g.getImageData(0, 0, N, N).data.buffer);
      const front = p * 1.2, band = 0.09, tick = Math.floor(t * 14);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const i = y * N + x;
        const v = ((N - 1 - y) / N) * 0.75 + noise[i] * 0.25; // bottom burns first, jagged
        if (v < front - band) buf[i] = b[i]; // burnt through: the new one shows
        else if (v < front) {
          // the burning edge: flickering fire on whatever is there
          const on = a[i] || b[i];
          const f = Math.floor(((front - v) / band) * 3 + noise[(i + tick * 7) % (N * N)] * 1.5);
          buf[i] = on ? FIRE[Math.min(3, f)] : 0;
        } else buf[i] = a[i]; // not reached yet: the old skin
      }
      // embers drifting up just above the edge
      for (let k = 0; k < 14; k++) {
        const x = Math.floor(noise[(k * 131 + tick * 3) % (N * N)] * N);
        const yEdge = Math.round((N - 1) - ((front - 0.12) / 0.75) * N);
        const y = yEdge - 2 - ((tick + k * 5) % 7);
        if (y >= 0 && y < N && (a[y * N + x] || b[y * N + x])) buf[y * N + x] = FIRE[(k + tick) % 2];
      }
      out.g.putImageData(img, 0, 0);
    },
  };
}
