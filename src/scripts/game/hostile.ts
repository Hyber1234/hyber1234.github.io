/**
 * Enemy attacks in survival mode: projectiles, lasers (aimed or sweeping) and bombs that can hit
 * the player's cursor. Everything dangerous is telegraphed first (a thin warning line, a shrinking
 * target ring) so it can always be dodged. Bosses, the eye spheres and the level-100 abomination
 * all fire through this module; survival.ts asks `step()` whether the cursor got hit this frame.
 *
 * Pixel style: squares only, no smoothing, two-tone colours.
 */
type RGB = [number, number, number];
const col = (c: RGB, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;

export const RED: RGB = [255, 56, 64];
export const PINK: RGB = [255, 110, 170];
export const ORANGE: RGB = [255, 150, 40];
export const VIOLET: RGB = [176, 102, 255];
export const WHITE: RGB = [255, 255, 255];

type Shot = { x: number; y: number; vx: number; vy: number; r: number; c: RGB; life: number; ax: number; ay: number; curl: number };
/** a laser: `warn` seconds of thin telegraph, then `dur` seconds live. Sweeping lasers turn `spin` rad/s. */
type Laser = {
  x: number; y: number; a: number; len: number; w: number; warn: number; dur: number; age: number; spin: number; c: RGB;
  /** aimed lasers keep tracking the target until `lock` seconds before firing */
  track: boolean; lock: number; follow?: () => { x: number; y: number } | null;
  /** who fired it: `cancel(owner)` removes its telegraphs and beams (a dead boss never fires) */
  owner?: object;
};
type Bomb = { x: number; y: number; r: number; warn: number; age: number; c: RGB; owner?: object };
type Flash = { x: number; y: number; r: number; age: number; c: RGB };

const MAX_SHOTS = 1600;

export function createHostile() {
  let shots: Shot[] = [];
  let lasers: Laser[] = [];
  let bombs: Bomb[] = [];
  let flashes: Flash[] = [];
  let px = -1, py = -1;
  let W = 1, H = 1;
  let bounds: { x0: number; y0: number; x1: number; y1: number } | null = null;

  const api = {
    setSize(w: number, h: number) { W = w; H = h; },
    /** shots leaving this box vanish (an arena's walls); null = the screen with a margin */
    setBounds(b: { x0: number; y0: number; x1: number; y1: number } | null) { bounds = b; },
    clear() { shots = []; lasers = []; bombs = []; flashes = []; },
    /** remove the threats around a point (after a hit: a moment to breathe) */
    clearNear(x: number, y: number, r: number) {
      shots = shots.filter((s) => (s.x - x) ** 2 + (s.y - y) ** 2 > r * r);
    },
    count: () => ({ shots: shots.length, lasers: lasers.length, bombs: bombs.length }),
    /** remove up to `max` shots inside a circle; returns where they were (portal power: Prism) */
    absorb(x: number, y: number, r: number, max: number) {
      const out: { x: number; y: number }[] = [];
      for (let i = shots.length - 1; i >= 0 && out.length < max; i--) {
        const s = shots[i];
        if ((s.x - x) ** 2 + (s.y - y) ** 2 <= r * r) { out.push({ x: s.x, y: s.y }); shots.splice(i, 1); }
      }
      return out;
    },
    /** take every shot off the field (portal power: Mirror) */
    takeShots() { const out = shots.map((s) => ({ x: s.x, y: s.y, vx: s.vx, vy: s.vy })); shots = []; return out; },
    /** drop every laser (warning or live) and pending bomb fired by `owner` */
    cancel(owner: object) { lasers = lasers.filter((l) => l.owner !== owner); bombs = bombs.filter((b) => b.owner !== owner); },
    /** rotating lasers by `owner` still warning or firing */
    sweeping: (owner: object) => lasers.reduce((n, l) => n + (l.owner === owner && l.spin ? 1 : 0), 0),
    /* ---------------------------------------------------------------- spawners */
    shot(x: number, y: number, a: number, speed: number, o: Partial<Shot> = {}) {
      if (shots.length >= MAX_SHOTS) return;
      shots.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, r: 5, c: RED, life: 12, ax: 0, ay: 0, curl: 0, ...o });
    },
    /** n projectiles in a circle (offset turns the pattern; gap leaves a hole of `gap` shots) */
    ring(x: number, y: number, n: number, speed: number, off = 0, o: Partial<Shot> = {}, gapAt = -1, gap = 0) {
      for (let k = 0; k < n; k++) {
        if (gap && ((k - gapAt + n) % n) < gap) continue;
        api.shot(x, y, off + (k / n) * Math.PI * 2, speed, o);
      }
    },
    /** a fan of n shots towards an angle */
    fan(x: number, y: number, a: number, n: number, spread: number, speed: number, o: Partial<Shot> = {}) {
      for (let k = 0; k < n; k++) api.shot(x, y, a + (n > 1 ? (k / (n - 1) - 0.5) * spread : 0), speed, o);
    },
    laser(l: Partial<Laser> & { x: number; y: number; a: number }) {
      lasers.push({ len: 3000, w: 14, warn: 0.9, dur: 0.45, age: 0, spin: 0, c: RED, track: false, lock: 0.3, ...l });
    },
    bomb(x: number, y: number, r: number, warn = 1.1, c: RGB = ORANGE, owner?: object) {
      bombs.push({ x, y, r, warn, age: 0, c, owner });
    },
    /* ---------------------------------------------------------------- step: returns true when the cursor was hit */
    step(dt: number, x: number, y: number, hitR = 5): boolean {
      px = x; py = y;
      let hit = false;
      for (let i = shots.length - 1; i >= 0; i--) {
        const s = shots[i];
        s.life -= dt;
        if (s.curl) { const a = Math.atan2(s.vy, s.vx) + s.curl * dt, sp = Math.hypot(s.vx, s.vy); s.vx = Math.cos(a) * sp; s.vy = Math.sin(a) * sp; }
        s.vx += s.ax * dt; s.vy += s.ay * dt;
        s.x += s.vx * dt; s.y += s.vy * dt;
        if (s.life <= 0 || (bounds ? s.x < bounds.x0 || s.y < bounds.y0 || s.x > bounds.x1 || s.y > bounds.y1 : s.x < -80 || s.y < -80 || s.x > W + 80 || s.y > H + 80)) { shots.splice(i, 1); continue; }
        const R = s.r + hitR;
        if ((s.x - x) ** 2 + (s.y - y) ** 2 < R * R) { hit = true; shots.splice(i, 1); }
      }
      for (let i = lasers.length - 1; i >= 0; i--) {
        const l = lasers[i];
        l.age += dt;
        if (l.follow) { const p = l.follow(); if (p) { l.x = p.x; l.y = p.y; } }
        // aimed: keep tracking the cursor through the warning, lock just before it fires
        if (l.track && l.age < l.warn - l.lock) l.a = Math.atan2(y - l.y, x - l.x);
        if (l.age >= l.warn) l.a += l.spin * dt;
        else if (l.spin && !l.track) { /* sweeping lasers show where they start, then turn while live */ }
        if (l.age >= l.warn + l.dur) { lasers.splice(i, 1); continue; }
        if (l.age < l.warn) continue;
        const dx = Math.cos(l.a), dy = Math.sin(l.a);
        const cx = x - l.x, cy = y - l.y, along = cx * dx + cy * dy;
        if (along < 0 || along > l.len) continue;
        if (Math.abs(cx * dy - cy * dx) < l.w / 2 + hitR) hit = true;
      }
      for (let i = bombs.length - 1; i >= 0; i--) {
        const b = bombs[i];
        b.age += dt;
        if (b.age < b.warn) continue;
        if ((b.x - x) ** 2 + (b.y - y) ** 2 < (b.r + hitR) ** 2) hit = true;
        flashes.push({ x: b.x, y: b.y, r: b.r, age: 0, c: b.c });
        bombs.splice(i, 1);
      }
      for (let i = flashes.length - 1; i >= 0; i--) { flashes[i].age += dt; if (flashes[i].age > 0.35) flashes.splice(i, 1); }
      return hit;
    },
    /* ---------------------------------------------------------------- draw (pixel style) */
    draw(g: CanvasRenderingContext2D, t: number) {
      g.save();
      // bombs: a shrinking dashed ring + a pixel cross where it lands
      for (const b of bombs) {
        const k = Math.min(1, b.age / b.warn);
        g.fillStyle = col(b.c, 0.07 + 0.18 * k);
        g.beginPath(); g.arc(b.x, b.y, b.r, 0, Math.PI * 2); g.fill();
        g.strokeStyle = col(b.c, 0.5 + 0.5 * k); g.lineWidth = 2;
        g.setLineDash([6, 6]); g.lineDashOffset = -t * 60;
        g.beginPath(); g.arc(b.x, b.y, b.r, 0, Math.PI * 2); g.stroke();
        g.setLineDash([]);
        g.strokeStyle = col(WHITE, 0.85); g.lineWidth = 2;
        g.beginPath(); g.arc(b.x, b.y, Math.max(2, b.r * (1 - k)), 0, Math.PI * 2); g.stroke();
        g.fillStyle = col(b.c);
        const bx = Math.round(b.x), by = Math.round(b.y);
        g.fillRect(bx - 6, by - 1, 12, 3); g.fillRect(bx - 1, by - 6, 3, 12);
      }
      for (const f of flashes) {
        const k = f.age / 0.35;
        g.fillStyle = col(WHITE, 0.55 * (1 - k));
        g.beginPath(); g.arc(f.x, f.y, f.r * (0.8 + 0.3 * k), 0, Math.PI * 2); g.fill();
        g.strokeStyle = col(f.c, 1 - k); g.lineWidth = 4;
        g.beginPath(); g.arc(f.x, f.y, f.r * (0.8 + 0.4 * k), 0, Math.PI * 2); g.stroke();
      }
      // lasers: a thin blinking line while warning, then the beam
      for (const l of lasers) {
        const dx = Math.cos(l.a), dy = Math.sin(l.a);
        const x2 = l.x + dx * l.len, y2 = l.y + dy * l.len;
        if (l.age < l.warn) {
          const k = l.age / l.warn;
          const on = Math.floor(l.age * (k > 0.7 ? 18 : 8)) % 2 === 0;
          g.strokeStyle = col(l.c, on ? 0.75 : 0.3); g.lineWidth = 2;
          g.setLineDash([10, 8]);
          g.beginPath(); g.moveTo(l.x, l.y); g.lineTo(x2, y2); g.stroke();
          g.setLineDash([]);
          // sweeping lasers: the whole wedge it will sweep is shaded, so you know where not to be
          if (l.spin) {
            const a2 = l.a + l.spin * l.dur;
            g.fillStyle = col(l.c, 0.06 + 0.1 * k);
            g.beginPath(); g.moveTo(l.x, l.y); g.arc(l.x, l.y, l.len, Math.min(l.a, a2), Math.max(l.a, a2)); g.closePath(); g.fill();
            g.strokeStyle = col(l.c, 0.6); g.lineWidth = 3;
            g.beginPath(); g.arc(l.x, l.y, 60, l.a, a2, l.spin < 0); g.stroke();
          }
        } else {
          const k = (l.age - l.warn) / l.dur;
          const w = l.w * (k < 0.15 ? k / 0.15 : k > 0.85 ? (1 - k) / 0.15 : 1);
          g.lineCap = 'butt';
          g.strokeStyle = col(l.c, 0.45); g.lineWidth = w * 2;
          g.beginPath(); g.moveTo(l.x, l.y); g.lineTo(x2, y2); g.stroke();
          g.strokeStyle = col(WHITE, 0.95); g.lineWidth = Math.max(2, w * 0.5);
          g.beginPath(); g.moveTo(l.x, l.y); g.lineTo(x2, y2); g.stroke();
        }
      }
      // projectiles: a coloured square with a white core
      for (const s of shots) {
        const z = Math.round(s.r * 2), x = Math.round(s.x - s.r), y = Math.round(s.y - s.r);
        g.fillStyle = col(s.c); g.fillRect(x, y, z, z);
        const c = Math.max(2, Math.round(z / 3));
        g.fillStyle = col(WHITE, 0.95); g.fillRect(Math.round(s.x - c / 2), Math.round(s.y - c / 2), c, c);
      }
      g.restore();
      void px; void py;
    },
  };
  return api;
}
export type Hostile = ReturnType<typeof createHostile>;
