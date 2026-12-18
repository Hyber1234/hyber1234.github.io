/**
 * Eye turrets (and the little eyes they release), painted as pixel art into small canvases and
 * scaled up without smoothing. A turret's look depends on how many eyes it has absorbed:
 *
 *   tier 1 (1–2 eyes)   a small eye in a dark socket
 *   tier 3 (3–4)        bigger, a spiked rim, a ringed iris
 *   tier 5 (5–9)        a diamond frame with glowing veins and a slit pupil (it fires lasers)
 *   tier 10 (10+)       the final form: the eye opens into a mouth with teeth round a dark cavity
 *
 * Damage never changes the size: the eyelids close as health drops (`lid` 0 → 1).
 */
export type Tier = 1 | 3 | 5 | 10;
export const tierOf = (count: number): Tier => (count >= 10 ? 10 : count >= 5 ? 5 : count >= 3 ? 3 : 1);
/** canvas resolution and size in grid cells per tier */
export const TIER = {
  1: { n: 16, cells: 1 },
  3: { n: 24, cells: 1.6 },
  5: { n: 30, cells: 2.2 },
  10: { n: 42, cells: 3.2 },
} as const;
export const ORBITER_N = 14;

const rgba = (r: number, g: number, b: number, a = 255) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
const K = {
  line: rgba(18, 4, 10), socket: rgba(40, 10, 22), socket2: rgba(70, 18, 36), flesh: rgba(120, 30, 52), flesh2: rgba(170, 52, 74),
  white: rgba(250, 240, 240), white2: rgba(210, 190, 196), red: rgba(232, 28, 44), red2: rgba(140, 6, 20), red3: rgba(255, 120, 110),
  gold: rgba(255, 200, 70), gold2: rgba(190, 120, 30), vein: rgba(255, 70, 110), pupil: rgba(8, 0, 4), void: rgba(12, 2, 20), void2: rgba(70, 20, 120),
  tooth: rgba(255, 246, 236), toothS: rgba(200, 186, 178), lid: rgba(96, 22, 44), lid2: rgba(62, 14, 30), glow: rgba(255, 90, 110), flash: rgba(255, 255, 255),
  wing: rgba(90, 26, 48), maw: rgba(44, 6, 16),
};

/* ---------- zone colours: the eye turrets take on the biome they live in ---------- */
export type TurretZone = 'base' | 'jungle' | 'ice' | 'hell';
const ZONE_K: Record<Exclude<TurretZone, 'base'>, Partial<Record<keyof typeof K, number>>> = {
  // leafy green flesh, a yellow-green iris
  jungle: { line: rgba(6, 16, 6), socket: rgba(16, 40, 14), socket2: rgba(26, 70, 22), flesh: rgba(46, 110, 36), flesh2: rgba(84, 160, 52),
    red: rgba(196, 220, 40), red2: rgba(90, 120, 10), red3: rgba(240, 250, 120), vein: rgba(150, 230, 70), glow: rgba(190, 255, 110),
    lid: rgba(40, 92, 30), lid2: rgba(26, 62, 20), wing: rgba(40, 96, 34), maw: rgba(10, 30, 8), white: rgba(244, 248, 226), white2: rgba(200, 214, 176) },
  // pale ice blue, a white-cyan iris
  ice: { line: rgba(8, 18, 34), socket: rgba(22, 48, 80), socket2: rgba(40, 80, 120), flesh: rgba(80, 140, 190), flesh2: rgba(140, 200, 236),
    red: rgba(120, 230, 255), red2: rgba(30, 110, 170), red3: rgba(226, 250, 255), vein: rgba(170, 236, 255), glow: rgba(200, 248, 255),
    lid: rgba(70, 120, 170), lid2: rgba(44, 86, 130), wing: rgba(70, 126, 176), maw: rgba(10, 24, 44), void2: rgba(40, 120, 200) },
  // molten orange and red, a black slit in a gold iris
  hell: { line: rgba(20, 4, 0), socket: rgba(50, 14, 4), socket2: rgba(90, 28, 6), flesh: rgba(170, 52, 10), flesh2: rgba(236, 110, 20),
    red: rgba(255, 170, 30), red2: rgba(170, 50, 0), red3: rgba(255, 236, 120), vein: rgba(255, 120, 20), glow: rgba(255, 200, 60),
    lid: rgba(120, 34, 6), lid2: rgba(80, 22, 4), wing: rgba(130, 40, 8), maw: rgba(30, 6, 0), white: rgba(255, 236, 200), white2: rgba(230, 190, 150) },
};
let zoneMap: Map<number, number> | null = null;
/** set by the game when the biome changes; every turret painted afterwards uses its colours */
export function setTurretZone(z: TurretZone) {
  if (z === 'base') { zoneMap = null; return; }
  const m = new Map<number, number>();
  for (const [k, v] of Object.entries(ZONE_K[z])) m.set(K[k as keyof typeof K], v!);
  zoneMap = m;
}
const recolor = (buf: Uint32Array) => { if (!zoneMap) return; for (let i = 0; i < buf.length; i++) { const v = buf[i]; if (v) { const r = zoneMap.get(v); if (r !== undefined) buf[i] = r; } } };

function canvas(n: number) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const g = cv.getContext('2d')!;
  const img = g.createImageData(n, n);
  const buf = new Uint32Array(img.data.buffer);
  const set = (x: number, y: number, c: number) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < n && y < n) buf[y * n + x] = c; };
  return { cv, g, img, buf, set, n };
}

/** almond eye at (cx, cy): half-width w, half-height h, lid 0 open … 1 shut, iris looking (lx, ly) */
function eye(p: ReturnType<typeof canvas>, cx: number, cy: number, w: number, h: number, lid: number, lx: number, ly: number, o: { ring?: boolean; slit?: boolean; voidR?: number; t?: number; maw?: boolean } = {}) {
  const open = h * (1 - lid);
  for (let dy = -Math.ceil(h) - 1; dy <= Math.ceil(h) + 1; dy++) for (let dx = -Math.ceil(w) - 1; dx <= Math.ceil(w) + 1; dx++) {
    const k = 1 - (dx / (w + 0.5)) ** 2;
    if (k <= 0) continue;
    const outer = h * k, lim = open * k;
    if (Math.abs(dy) > outer + 0.8) continue;
    const x = cx + dx, y = cy + dy;
    if (Math.abs(dy) > outer) { p.set(x, y, K.line); continue; }
    // closed part: the lids, with a dark crease line along the opening
    if (Math.abs(dy) > lim) { p.set(x, y, Math.abs(dy) <= lim + 1 ? K.line : dy < 0 ? K.lid : K.lid2); continue; }
    const ix = dx - lx, iy = dy - ly, d = Math.hypot(ix, iy), ir = Math.min(w, h) * (o.maw ? 0.62 : 0.78);
    // the final form's eye is torn open into a dark maw (teeth are drawn on it afterwards)
    let c = o.maw ? (Math.abs(dy) > lim - 1.2 ? K.flesh : (dx + dy) % 4 === 0 ? K.socket2 : K.maw) : Math.abs(dy) > lim - 0.9 ? K.white2 : K.white;
    if (d < ir) {
      const a = Math.atan2(iy, ix);
      c = d > ir - 1 ? K.red2 : o.ring && d > ir * 0.62 && d < ir * 0.78 ? K.red3 : Math.sin(a * 9 + (o.t ?? 0)) > 0.55 && d > ir * 0.45 ? K.red3 : K.red;
      if (o.voidR && d < o.voidR) c = d < o.voidR - 1 ? (Math.sin(a * 3 - (o.t ?? 0) * 3 + d) > 0.3 ? K.void2 : K.void) : K.pupil;
      else if (o.slit ? Math.abs(ix) < ir * 0.18 && d < ir * 0.8 : d < ir * 0.36) c = K.pupil;
    }
    p.set(x, y, c);
  }
  if (open > 1.4) p.set(cx - w * 0.3 + lx * 0.2, cy - open * 0.45, K.flash);
}

/** a disc of pixels (socket / body) */
function disc(p: ReturnType<typeof canvas>, cx: number, cy: number, r: number, fill: number, rim: number) {
  for (let y = -r - 1; y <= r + 1; y++) for (let x = -r - 1; x <= r + 1; x++) {
    const d = Math.hypot(x, y);
    if (d <= r - 0.6) p.set(cx + x, cy + y, fill);
    else if (d <= r + 0.5) p.set(cx + x, cy + y, rim);
  }
}

export function createTurretPainter(tier: Tier) {
  const { n } = TIER[tier];
  const p = canvas(n);
  const c = (n - 1) / 2;
  return {
    canvas: p.cv,
    tier,
    /** lid 0–1, look −1…1, flash > 0 = just hit, charge 0–1 = about to fire, t = time (s) */
    paint(lid: number, lookX: number, lookY: number, flash: number, charge: number, t: number) {
      p.buf.fill(0);
      if (tier === 1) {
        disc(p, c, c, n / 2 - 1.5, K.socket, K.line);
        eye(p, c, c + 0.5, 6, 3.6, lid, lookX * 1.6, lookY * 1, { t });
      } else if (tier === 3) {
        // spiked rim: short spikes all round
        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * Math.PI * 2 + 0.2;
          for (let r = n / 2 - 4; r < n / 2 - 0.5; r++) p.set(c + Math.cos(a) * r, c + Math.sin(a) * r, r > n / 2 - 2 ? K.line : K.flesh2);
        }
        disc(p, c, c, n / 2 - 4, K.socket2, K.line);
        disc(p, c, c, n / 2 - 6, K.socket, K.flesh);
        eye(p, c, c + 0.5, 8.5, 5, lid, lookX * 2.2, lookY * 1.4, { ring: true, t });
      } else if (tier === 5) {
        // diamond frame with veins
        const R = n / 2 - 1;
        for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
          const d = Math.abs(x) + Math.abs(y);
          if (d > R) continue;
          p.set(c + x, c + y, d > R - 1.2 ? K.line : d > R - 3 ? K.flesh2 : ((x * 3 + y * 5) % 7 === 0 ? K.vein : K.socket));
        }
        for (let k = 0; k < 4; k++) { // glowing veins to the corners
          const a = k * Math.PI / 2;
          for (let r = 9; r < R - 2; r++) p.set(c + Math.cos(a) * r, c + Math.sin(a) * r, charge > 0 && (r + Math.floor(t * 20)) % 3 === 0 ? K.glow : K.vein);
        }
        eye(p, c, c, 10, 6, lid, lookX * 2.6, lookY * 1.6, { slit: true, ring: true, t });
      } else {
        // final form: a fleshy mass, the eye torn wide into a mouth with teeth and a void at its centre
        const R = n / 2 - 1;
        for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
          const wob = Math.sin(Math.atan2(y, x) * 7 + t * 2) * 1.2;
          const d = Math.hypot(x, y);
          if (d > R - 1 + wob) continue;
          p.set(c + x, c + y, d > R - 2.2 + wob ? K.line : (Math.sin(x * 0.9) * Math.cos(y * 0.7) > 0.6 ? K.flesh2 : K.flesh));
        }
        const W = 15, H = 10;
        eye(p, c, c, W, H, lid, lookX * 2, lookY * 1.2, { ring: true, voidR: 3.4, t, maw: true });
        // teeth along both lid edges, pointing into the maw (they close with the lids)
        const open = H * (1 - lid);
        for (let x = -W + 3; x <= W - 3; x += 3) {
          const k = 1 - (x / (W + 0.5)) ** 2, edge = open * k;
          if (edge < 2) continue;
          const len = Math.min(edge * 0.55, 2.5 + ((x + 30) % 2));
          for (const sgn of [-1, 1]) {
            const ox = sgn > 0 ? x + 1.5 : x;
            for (let i = 0; i < len; i++) {
              const yy = c + sgn * (edge - i);
              const half = i < len - 1 ? 1 : 0;
              for (let d = -half; d <= half; d++) p.set(c + ox + d, yy, d === half && half ? K.toothS : K.tooth);
              p.set(c + ox - half - 1, yy, K.line); p.set(c + ox + half + 1, yy, K.line);
            }
          }
        }
        // small eyes growing on the mass
        for (let k = 0; k < 5; k++) {
          const a = k * 1.26 + 0.5, r = R - 4.5;
          eye(p, c + Math.cos(a) * r, c + Math.sin(a) * r * 0.9, 2.6, 1.6, Math.max(lid, (Math.sin(t * 1.3 + k * 2) > 0.92 ? 1 : 0)), lookX * 0.6, lookY * 0.4, {});
        }
      }
      // about to fire: the outline pulses red
      if (charge > 0 && Math.floor(t * 12) % 2 === 0) for (let i = 0; i < p.buf.length; i++) if (p.buf[i] === K.line) p.buf[i] = K.glow;
      if (flash > 0) for (let i = 0; i < p.buf.length; i++) if (p.buf[i] && (p.buf[i] === K.socket || p.buf[i] === K.flesh || p.buf[i] === K.socket2) && i % 3 === 0) p.buf[i] = K.flash;
      recolor(p.buf);
      p.g.putImageData(p.img, 0, 0);
    },
  };
}

/** the small eyes a turret releases: an eyeball with two flapping fins */
export function createOrbiterPainter() {
  const p = canvas(ORBITER_N);
  const c = (ORBITER_N - 1) / 2;
  return {
    canvas: p.cv,
    paint(lid: number, lookX: number, lookY: number, flash: number, charge: number, t: number) {
      p.buf.fill(0);
      const f = Math.sin(t * 14) > 0 ? 1 : 0; // fins flap
      for (const s of [-1, 1]) for (let k = 0; k < 3; k++) p.set(c + s * (5 + k * 0.5), c - 1 - f - k * 0.5 + k, K.wing);
      disc(p, c, c, 4.6, K.white, charge > 0 ? K.glow : K.line);
      eye(p, c, c, 4, 3.2, lid, lookX * 1.3, lookY * 1.1, {});
      if (flash > 0) for (let i = 0; i < p.buf.length; i++) if (p.buf[i] && i % 2 === 0) p.buf[i] = K.flash;
      recolor(p.buf);
      p.g.putImageData(p.img, 0, 0);
    },
  };
}
