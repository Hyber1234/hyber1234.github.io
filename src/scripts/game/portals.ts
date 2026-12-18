/**
 * Portal Challenges (survival mode, level 50+): three self-contained mini games that run on their
 * own canvas while the main game is frozen. survival.ts owns the portal in the main game, the
 * transitions and the rewards; this module only knows the challenges themselves.
 *
 * - seer: the Purple Seer Gauntlet — a brick arena, bouncing Seers that split up to six and fire a
 *   ring of shots every time they hit a wall. Survive 45 s.
 * - lava: the Rising Lava Ascent — gravity and moving platforms, fireballs from above, darts from the
 *   walls, lava rising underneath. Reach the exit portal at the top.
 * - maze: the Brick Maze — a compact maze, slow deliberate movement, a wall touch costs a try and
 *   sends you back to the start. Reach the exit within 3:00.
 *
 * The player is an avatar that follows the pointer (at a capped speed, so it starts in the middle
 * and can never be flung through anything). Pixel style throughout: squares, no smoothing.
 */
import { createHostile, VIOLET, PINK, ORANGE, WHITE } from './hostile';
import { createSeerPainter } from './eyes';

type RGB = [number, number, number];
const col = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const rand = (a: number, b: number) => a + Math.random() * (b - a);

export type ChKind = 'seer' | 'lava' | 'maze';
export const CH_KINDS: ChKind[] = ['seer', 'lava', 'maze'];
export const CH_INFO: Record<ChKind, { name: string; color: RGB; glow: RGB; intro: string; goal: string }> = {
  seer: { name: 'PURPLE SEER GAUNTLET', color: [170, 80, 255], glow: [226, 180, 255], goal: 'SURVIVE 60 SECONDS', intro: 'The Seers roll round the arena and split until there are six. Every wall hit fires a ring of shots that only the walls can stop. Three hits and you are out.' },
  lava: { name: 'RISING LAVA ASCENT', color: [255, 122, 30], glow: [255, 214, 120], goal: 'REACH THE EXIT AT THE TOP', intro: 'Gravity is on. Move with the mouse, jump with a click or Space. The lava keeps rising; fireballs fall, darts fly from the walls.' },
  maze: { name: 'BRICK MAZE', color: [40, 220, 150], glow: [170, 255, 210], goal: 'FIND THE EXIT IN 3:00', intro: 'Bring the cursor to your marker, then guide it through. Movement is slow and steady. A wall touch costs a try and sends you back to the start.' },
};

/* ------------------------------------------------------------------ bricks */
/** a repeating pixel-brick tile (4 px pixels, 32 × 16 px bricks, offset rows) */
export function brickTile(base: RGB, mortar: RGB, hi: RGB) {
  const P = 4, BW = 8, BH = 4; // brick size in pixels
  const cv = document.createElement('canvas');
  cv.width = BW * 2 * P; cv.height = BH * 2 * P;
  const g = cv.getContext('2d')!;
  g.fillStyle = col(mortar); g.fillRect(0, 0, cv.width, cv.height);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let row = 0; row < 2; row++) for (let b = -1; b < 3; b++) {
    const x0 = (b * BW + (row ? BW / 2 : 0)) * P, y0 = row * BH * P;
    const shade = 0.82 + rnd() * 0.3;
    const c: RGB = [base[0] * shade, base[1] * shade, base[2] * shade];
    g.fillStyle = col(c); g.fillRect(x0 + P, y0 + P, (BW - 1) * P, (BH - 1) * P);
    g.fillStyle = col(hi, 0.5); g.fillRect(x0 + P, y0 + P, (BW - 1) * P, P); // top light
    g.fillStyle = col([c[0] * 0.6, c[1] * 0.6, c[2] * 0.6]); g.fillRect(x0 + P, y0 + (BH - 1) * P, (BW - 1) * P, P); // bottom shade
    for (let k = 0; k < 3; k++) { // speckles
      g.fillStyle = col([c[0] * 0.7, c[1] * 0.7, c[2] * 0.7]);
      g.fillRect(x0 + P * (2 + Math.floor(rnd() * (BW - 3))), y0 + P * (1 + Math.floor(rnd() * (BH - 2))), P, P);
    }
  }
  return cv;
}

export type ChEvent = 'won' | 'lost' | 'exit' | 'hit' | 'reset' | null;
export interface Challenge {
  kind: ChKind;
  /** intro: frozen until the message has been read; play; won: frozen, exit portal open; done */
  state: 'intro' | 'play' | 'won' | 'lost';
  start(): void;
  step(dt: number, px: number, py: number): ChEvent;
  jump(): void;
  draw(g: CanvasRenderingContext2D, t: number): void;
  hud(): { main: string; sub: string; danger: boolean };
  resize(w: number, h: number): void;
}

/* ------------------------------------------------------------------ shared bits */
/**
 * A pixel-art portal: a jagged rim around three spiral bands that turn against each other (outer
 * one way, middle the other, inner the first way again, each a little twisted), so the swirl
 * reads as a tunnel going in. Colours come from the portal's own colour (dark → mid → glow → white).
 */
function drawPortal(g: CanvasRenderingContext2D, x: number, y: number, r: number, c: RGB, glow: RGB, t: number, open = 1) {
  if (open <= 0) return;
  const R = r * open, P = Math.max(3, Math.round(r / 11));
  const dark: RGB = [c[0] * 0.28, c[1] * 0.28, c[2] * 0.34], deep: RGB = [c[0] * 0.55, c[1] * 0.55, c[2] * 0.6];
  const band = (q: number) => (q > 0.66 ? 0 : q > 0.36 ? 1 : 2);
  const spin = [0.9, -1.25, 1.7], twist = [5.5, 7, 9], arms = [3, 3, 2];
  g.save();
  // a soft halo first
  g.fillStyle = col(c, 0.14 * open); g.beginPath(); g.arc(x, y, R * 1.28, 0, Math.PI * 2); g.fill();
  const x0 = Math.round(x / P) * P, y0 = Math.round(y / P) * P;
  for (let py = -R - P; py <= R + P; py += P) for (let px = -R - P; px <= R + P; px += P) {
    const d = Math.hypot(px, py), a = Math.atan2(py, px);
    // jagged rim: the edge wobbles a little around the circle and over time
    const edge = R * (0.93 + 0.07 * Math.sin(a * 7 + t * 1.3) * Math.sin(a * 3 - t));
    if (d > edge) continue;
    const q = d / R, b = band(q);
    let shade: RGB;
    if (d > edge - P * 1.2) shade = dark; // outline
    else if (q < 0.12) shade = q < 0.06 ? WHITE : glow; // bright eye in the middle
    else {
      const v = Math.sin(arms[b] * a + twist[b] * q * Math.PI + spin[b] * t * 2.2);
      shade = v > 0.55 ? (b === 2 ? glow : c) : v > -0.1 ? (b === 0 ? deep : c) : b === 2 ? deep : dark;
      // seams between the bands (they read as separate rings)
      if (Math.abs(q - 0.66) < 0.035 || Math.abs(q - 0.36) < 0.035) shade = dark;
    }
    g.fillStyle = col(shade, 1);
    g.fillRect(x0 + px - P / 2, y0 + py - P / 2, P, P);
  }
  g.restore();
}
export { drawPortal };

function drawPlayer(g: CanvasRenderingContext2D, x: number, y: number, r: number, flash: number, c: RGB) {
  const z = Math.round(r * 2);
  g.fillStyle = col(c, 0.35); g.fillRect(Math.round(x - r - 3), Math.round(y - r - 3), z + 6, z + 6);
  g.fillStyle = flash > 0 && Math.floor(flash * 20) % 2 ? col([255, 60, 70]) : '#fff';
  g.fillRect(Math.round(x - r), Math.round(y - r), z, z);
  g.fillStyle = col(c); const k = Math.max(2, Math.round(r * 0.6)); g.fillRect(Math.round(x - k / 2), Math.round(y - k / 2), k, k);
}

/* ================================================================== 1 · Purple Seer Gauntlet */
function createSeerGauntlet(W: number, H: number): Challenge {
  const INFO = CH_INFO.seer;
  const DUR = 60;
  const T = 40; // wall thickness
  const hostile = createHostile();
  const tile = brickTile([92, 46, 150], [26, 12, 40], [200, 150, 255]);
  let pat: CanvasPattern | null = null;
  /** a rolling ball: `n` is the normal of its red stripe (a great circle), turned as it rolls; `sp` its speed, kept through every bounce */
  type S = { x: number; y: number; vx: number; vy: number; r: number; cd: number; born: number; n: [number, number, number]; sp: number };
  let seers: S[] = [];
  let time = 0, hearts = 3, graceUntil = 0, flash = 0, splitAt = 5, wonAt = 0;
  const p = { x: W / 2, y: H / 2, vx: 0, vy: 0, r: 7 };
  const box = () => ({ x0: T, y0: T, x1: W - T, y1: H - T });
  const mkSeer = (x: number, y: number, a: number): S => {
    const sp = 240 + seers.length * 16;
    const n: [number, number, number] = [rand(-1, 1), rand(-1, 1), rand(-1, 1)]; const l = Math.hypot(...n) || 1;
    return { x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: Math.round(clamp(Math.min(W, H) * 0.075, 44, 90)), cd: 0, born: time, n: [n[0] / l, n[1] / l, n[2] / l], sp };
  };
  const api: Challenge = {
    kind: 'seer', state: 'intro',
    start() { api.state = 'play'; },
    resize(w, h) { W = w; H = h; hostile.setSize(w, h); hostile.setBounds({ x0: T, y0: T, x1: w - T, y1: h - T }); },
    jump() {},
    step(dt, px, py) {
      let ev: ChEvent = null;
      // the player: follows the pointer fast, but walls are walls
      const b = box();
      const tx = clamp(px, b.x0 + p.r, b.x1 - p.r), ty = clamp(py, b.y0 + p.r, b.y1 - p.r);
      const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy), max = 1400 * dt;
      if (d > max) { p.x += (dx / d) * max; p.y += (dy / d) * max; } else { p.x = tx; p.y = ty; }
      flash = Math.max(0, flash - dt);
      if (api.state === 'won') {
        // frozen; the return portal opens in the middle — touching it leaves
        const k = clamp((time - wonAt) / 0.8, 0, 1);
        if (k >= 1 && Math.hypot(p.x - W / 2, p.y - H / 2) < 46) ev = 'exit';
        time += dt;
        return ev;
      }
      if (api.state !== 'play') return null;
      time += dt;
      if (!seers.length) seers.push(mkSeer(W / 2, b.y0 + 120, rand(0.3, 1.2)));
      // splitting: up to six
      if (time >= splitAt && seers.length < 6) {
        const src = seers[Math.floor(Math.random() * seers.length)];
        const a = Math.atan2(src.vy, src.vx);
        const n = mkSeer(src.x, src.y, a + Math.PI / 2 + rand(-0.4, 0.4));
        src.vx = Math.cos(a - 0.5) * Math.hypot(src.vx, src.vy); src.vy = Math.sin(a - 0.5) * Math.hypot(src.vx, src.vy);
        seers.push(n);
        hostile.ring(src.x, src.y, 8, 210, Math.random(), { r: 4, c: PINK, sk: 'star' });
        splitAt = time + 6;
      }
      for (const s of seers) {
        s.x += s.vx * dt; s.y += s.vy * dt; s.cd -= dt;
        // rolling without slipping: it turns about (ẑ × v) by one radian per radius travelled
        { const v = Math.hypot(s.vx, s.vy) || 1, ax = -s.vy / v, ay = s.vx / v, th = (v * dt) / s.r, c = Math.cos(th), sn = Math.sin(th);
          const [nx, ny, nz] = s.n, d = ax * nx + ay * ny; // Rodrigues, axis (ax, ay, 0)
          const cx = ay * nz, cy = -ax * nz, cz = ax * ny - ay * nx;
          s.n = [nx * c + cx * sn + ax * d * (1 - c), ny * c + cy * sn + ay * d * (1 - c), nz * c + cz * sn]; }
        let hitWall = false;
        if (s.x - s.r < b.x0) { s.x = b.x0 + s.r; s.vx = Math.abs(s.vx); hitWall = true; }
        if (s.x + s.r > b.x1) { s.x = b.x1 - s.r; s.vx = -Math.abs(s.vx); hitWall = true; }
        if (s.y - s.r < b.y0) { s.y = b.y0 + s.r; s.vy = Math.abs(s.vy); hitWall = true; }
        if (s.y + s.r > b.y1) { s.y = b.y1 - s.r; s.vy = -Math.abs(s.vy); hitWall = true; }
        if (hitWall && s.cd <= 0) {
          s.cd = 0.25;
          const n = 10 + Math.min(4, Math.floor(time / 12));
          // no time limit: the shots live until they reach a wall
          hostile.ring(s.x, s.y, n, 250 + time * 2, Math.random() * Math.PI, { r: 5, c: VIOLET, life: 1e9, sk: 'ring' });
        }
      }
      // Seers bounce off each other (equal mass, elastic)
      for (let i = 0; i < seers.length; i++) for (let j = i + 1; j < seers.length; j++) {
        const A = seers[i], B = seers[j];
        const dx2 = B.x - A.x, dy2 = B.y - A.y, dd = Math.hypot(dx2, dy2) || 1, min = A.r + B.r;
        if (dd >= min) continue;
        const nx = dx2 / dd, ny = dy2 / dd, push = (min - dd) / 2;
        A.x -= nx * push; A.y -= ny * push; B.x += nx * push; B.y += ny * push;
        const va = A.vx * nx + A.vy * ny, vb = B.vx * nx + B.vy * ny;
        if (va - vb > 0) { A.vx += (vb - va) * nx; A.vy += (vb - va) * ny; B.vx += (va - vb) * nx; B.vy += (va - vb) * ny; }
        // bounces change direction, never speed: each ball keeps its own pace
        for (const S of [A, B]) { const v = Math.hypot(S.vx, S.vy) || 1; S.vx = (S.vx / v) * S.sp; S.vy = (S.vy / v) * S.sp; }
      }
      let hit = hostile.step(dt, p.x, p.y, p.r - 2);
      for (const s of seers) if (Math.hypot(s.x - p.x, s.y - p.y) < s.r * 0.85 + p.r) hit = true;
      if (hit && time >= graceUntil) {
        hearts--; graceUntil = time + 1.1; flash = 1.1; ev = 'hit';
        hostile.clearNear(p.x, p.y, 90);
        if (hearts <= 0) { api.state = 'lost'; return 'lost'; }
      }
      if (time >= DUR) { api.state = 'won'; wonAt = time; return 'won'; }
      return ev;
    },
    draw(g, t) {
      if (!pat) pat = g.createPattern(tile, 'repeat');
      g.fillStyle = '#0c0614'; g.fillRect(0, 0, W, H);
      // floor: a faint pixel grid
      g.fillStyle = 'rgba(170,80,255,0.05)';
      for (let x = T; x < W - T; x += 32) g.fillRect(x, T, 2, H - 2 * T);
      for (let y = T; y < H - T; y += 32) g.fillRect(T, y, W - 2 * T, 2);
      hostile.draw(g, t);
      for (const s of seers) {
        // a smooth black ball with a red rim, and a red stripe round it: a great circle turned by the
        // rolling, so the stripe always shows which way it rolls (drawn with native curves: not pixelated)
        const k = clamp((time - s.born) / 0.35, 0, 1), R = s.r * (0.4 + 0.6 * k);
        g.save();
        g.fillStyle = col(INFO.color, 0.16); g.beginPath(); g.ellipse(s.x, s.y, R * 1.28, R * 1.28, 0, 0, Math.PI * 2); g.fill();
        const sh = g.createRadialGradient(s.x - R * 0.35, s.y - R * 0.4, R * 0.05, s.x, s.y, R);
        sh.addColorStop(0, '#3a3440'); sh.addColorStop(0.35, '#121016'); sh.addColorStop(1, '#020203');
        g.fillStyle = sh; g.beginPath(); g.ellipse(s.x, s.y, R, R, 0, 0, Math.PI * 2); g.fill();
        // the stripe: points of the great circle facing the viewer (z > 0)
        const [nx, ny, nz] = s.n;
        let ux = -ny, uy = nx, uz = 0; const ul = Math.hypot(ux, uy);
        if (ul < 1e-3) { ux = 1; uy = 0; } else { ux /= ul; uy /= ul; }
        const wx = ny * uz - nz * uy, wy = nz * ux - nx * uz, wz = nx * uy - ny * ux;
        g.strokeStyle = '#ff2d55'; g.lineWidth = Math.max(2, R * 0.11); g.lineCap = 'round';
        g.beginPath(); let on = false;
        for (let i = 0; i <= 72; i++) {
          const a = (i / 72) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
          const px = ux * c + wx * sn, py = uy * c + wy * sn, pz = uz * c + wz * sn;
          if (pz < 0) { on = false; continue; }
          const X = s.x + px * R * 0.97, Y = s.y + py * R * 0.97;
          if (on) g.lineTo(X, Y); else { g.moveTo(X, Y); on = true; }
        }
        g.stroke();
        g.strokeStyle = '#ff2d55'; g.lineWidth = Math.max(2, R * 0.06);
        g.beginPath(); g.ellipse(s.x, s.y, R, R, 0, 0, Math.PI * 2); g.stroke();
        // a soft specular glint
        g.fillStyle = 'rgba(255,255,255,0.18)'; g.beginPath(); g.ellipse(s.x - R * 0.38, s.y - R * 0.42, R * 0.22, R * 0.14, -0.6, 0, Math.PI * 2); g.fill();
        g.restore();
      }
      // walls
      g.fillStyle = pat!;
      g.fillRect(0, 0, W, T); g.fillRect(0, H - T, W, T); g.fillRect(0, T, T, H - 2 * T); g.fillRect(W - T, T, T, H - 2 * T);
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(T, T, W - 2 * T, 4); g.fillRect(T, T, 4, H - 2 * T);
      if (api.state === 'won') {
        const k = clamp((time - wonAt) / 0.6, 0, 1);
        g.fillStyle = `rgba(40,8,70,${0.55 * k})`; g.fillRect(0, 0, W, H);
        drawPortal(g, W / 2, H / 2, 46, INFO.color, INFO.glow, t, clamp((time - wonAt) / 0.8, 0, 1));
      }
      drawPlayer(g, p.x, p.y, p.r, flash, INFO.color);
    },
    hud() {
      const left = Math.max(0, DUR - time);
      return { main: api.state === 'won' ? 'ENTER THE PORTAL' : `${left.toFixed(1)}s`, sub: `${'♥'.repeat(Math.max(0, hearts))}${'·'.repeat(3 - Math.max(0, hearts))} · SEERS ${seers.length}/6`, danger: left < 8 && api.state === 'play' };
    },
  };
  hostile.setSize(W, H);
  hostile.setBounds({ x0: T, y0: T, x1: W - T, y1: H - T });
  return api;
}

/* ================================================================== 2 · Rising Lava Ascent */
function createLava(W: number, H: number): Challenge {
  const INFO = CH_INFO.lava;
  const T = 36;
  const LH = Math.round(Math.max(H * 3.2, 2400));
  const tile = brickTile([120, 50, 30], [30, 12, 8], [255, 170, 90]);
  let pat: CanvasPattern | null = null;
  type Plat = { x: number; y: number; w: number; bx: number; by: number; mode: number; amp: number; sp: number; ph: number; dx: number; dy: number };
  const plats: Plat[] = [];
  const s = clamp(Math.min(W, H) / 800, 0.8, 1.2);
  const G = 2300, JV = 930, VX = 500;
  // ground and the climb
  plats.push({ x: W / 2, y: LH - 40, w: W - 2 * T, bx: W / 2, by: LH - 40, mode: 0, amp: 0, sp: 0, ph: 0, dx: 0, dy: 0 });
  let y = LH - 40 - 150, lastX = W / 2, i = 0;
  while (y > 260) {
    const w = Math.round(rand(120, 175) * s);
    const span = Math.min(260, (W - 2 * T - w) / 2);
    const x = clamp(lastX + rand(-span, span), T + w / 2 + 10, W - T - w / 2 - 10);
    const mode = i < 2 ? 0 : [0, 1, 1, 2, 3][Math.floor(Math.random() * 5)];
    const amp = mode === 1 ? rand(60, 130) : mode === 2 ? rand(22, 36) : mode === 3 ? rand(40, 60) : 0;
    const bx = mode === 1 || mode === 3 ? clamp(x, T + w / 2 + amp + 6, W - T - w / 2 - amp - 6) : x;
    plats.push({ x: bx, y, w, bx, by: y, mode, amp, sp: rand(0.7, 1.25), ph: rand(0, 6.28), dx: 0, dy: 0 });
    lastX = bx; y -= rand(118, 145); i++;
  }
  const topY = 170;
  plats.push({ x: W / 2, y: topY, w: Math.min(360, W - 2 * T), bx: W / 2, by: topY, mode: 0, amp: 0, sp: 0, ph: 0, dx: 0, dy: 0 });
  const exit = { x: W / 2, y: topY - 60 };
  // dart traps, alternating sides, every ~280 px of height
  type Trap = { y: number; side: -1 | 1; t: number; warn: boolean };
  const traps: Trap[] = [];
  for (let ty = LH - 330; ty > topY + 120; ty -= rand(250, 320)) traps.push({ y: ty, side: traps.length % 2 ? 1 : -1, t: rand(0, 1.5), warn: false });
  type Dart = { x: number; y: number; vx: number };
  let darts: Dart[] = [];
  type Fire = { x: number; y: number; vy: number; warn: number };
  let fires: Fire[] = [];
  let nextFire = 2.5;
  const p = { x: W / 2, y: LH - 40 - 6 - 9, vx: 0, vy: 0, r: 9, ground: plats[0] as Plat | null, coyote: 0, buffer: 0 };
  let cam = LH - H, lava = LH + 140, time = 0, best = 0, wonAt = 0, deadAt = 0;
  const api: Challenge = {
    kind: 'lava', state: 'intro',
    start() { api.state = 'play'; },
    resize(w, h) { W = w; H = h; },
    jump() { p.buffer = 0.13; },
    step(dt, px) {
      if (api.state === 'won' || api.state === 'lost') { time += dt; return null; }
      // platforms move even during the intro (the world is alive); hazards wait
      for (const q of plats) {
        const ox = q.x, oy = q.y, a = (time + (api.state === 'intro' ? 0 : 0)) * q.sp + q.ph;
        if (q.mode === 1) q.x = q.bx + Math.sin(a) * q.amp;
        else if (q.mode === 2) q.y = q.by + Math.sin(a) * q.amp;
        else if (q.mode === 3) { q.x = q.bx + Math.cos(a) * q.amp; q.y = q.by + Math.sin(a) * q.amp * 0.6; }
        q.dx = q.x - ox; q.dy = q.y - oy;
      }
      time += dt;
      // horizontal: towards the pointer, capped
      const want = clamp((px - p.x) * 7, -VX, VX);
      p.vx += clamp(want - p.vx, -4200 * dt, 4200 * dt);
      // carried by the platform you stand on
      if (p.ground) { p.x += p.ground.dx; p.y += p.ground.dy; }
      p.coyote = p.ground ? 0.1 : Math.max(0, p.coyote - dt);
      p.buffer = Math.max(0, p.buffer - dt);
      if (p.buffer > 0 && (p.ground || p.coyote > 0) && api.state === 'play') { p.vy = -JV; p.ground = null; p.coyote = 0; p.buffer = 0; }
      p.vy = Math.min(1400, p.vy + G * dt);
      const prevBottom = p.y + p.r;
      p.x = clamp(p.x + p.vx * dt, T + p.r, W - T - p.r);
      p.y += p.vy * dt;
      // one-way platforms: land when the feet cross the top while falling
      p.ground = null;
      if (p.vy >= 0) for (const q of plats) {
        const top = q.y - 6;
        if (p.x < q.x - q.w / 2 - p.r * 0.5 || p.x > q.x + q.w / 2 + p.r * 0.5) continue;
        if (prevBottom <= top - Math.min(0, q.dy) + 1 && p.y + p.r >= top) { p.y = top - p.r; p.vy = 0; p.ground = q; break; }
      }
      // camera keeps the player a bit below the middle
      const tc = clamp(p.y - H * 0.58, 0, LH - H);
      cam += (tc - cam) * (1 - Math.pow(0.004, dt));
      best = Math.max(best, 1 - (p.y - topY) / (LH - 40 - topY));
      if (api.state !== 'play') return null;
      // lava: steady, a little faster over time, never too far behind
      const v = Math.min(78, 30 + time * 1.4);
      lava -= v * dt;
      if (lava > cam + H * 1.35) lava = cam + H * 1.35;
      if (p.y + p.r * 0.6 > lava) { api.state = 'lost'; deadAt = time; return 'lost'; }
      // fireballs: a flashing marker at the top of the view, then it drops
      nextFire -= dt;
      if (nextFire <= 0) {
        nextFire = rand(1.6, 2.6) - Math.min(0.6, best * 0.8);
        const fx = clamp(Math.random() < 0.45 ? p.x + rand(-80, 80) : rand(T + 30, W - T - 30), T + 20, W - T - 20);
        fires.push({ x: fx, y: cam - 30, vy: 0, warn: 0.95 });
      }
      for (let k = fires.length - 1; k >= 0; k--) {
        const f = fires[k];
        if (f.warn > 0) { f.warn -= dt; f.y = cam - 30; continue; }
        f.vy = Math.min(820, f.vy + 1200 * dt); f.y += f.vy * dt;
        if (f.y > cam + H + 60 || f.y > lava) { fires.splice(k, 1); continue; }
        if (Math.hypot(f.x - p.x, f.y - p.y) < 13 + p.r) { api.state = 'lost'; deadAt = time; return 'lost'; }
      }
      // dart traps near the player cycle: idle → glow (warning) → fire across
      for (const tr of traps) {
        if (Math.abs(tr.y - p.y) > H * 0.75) { tr.warn = false; continue; }
        tr.t += dt;
        const cyc = 2.4;
        const ph = tr.t % cyc;
        tr.warn = ph > cyc - 0.75;
        if (ph < dt) darts.push({ x: tr.side < 0 ? T : W - T, y: tr.y, vx: -tr.side * 640 });
      }
      for (let k = darts.length - 1; k >= 0; k--) {
        const d = darts[k];
        d.x += d.vx * dt;
        if (d.x < T - 10 || d.x > W - T + 10) { darts.splice(k, 1); continue; }
        if (Math.abs(d.x - p.x) < 16 + p.r && Math.abs(d.y - p.y) < 4 + p.r) { api.state = 'lost'; deadAt = time; return 'lost'; }
      }
      if (Math.hypot(p.x - exit.x, p.y - exit.y) < 40) { api.state = 'won'; wonAt = time; return 'won'; }
      return null;
    },
    draw(g, t) {
      if (!pat) pat = g.createPattern(tile, 'repeat');
      // background: deep red to black with drifting embers
      const bgk = clamp(1 - cam / LH, 0, 1);
      g.fillStyle = `rgb(${18 + 20 * (1 - bgk)},${6 + 4 * (1 - bgk)},6)`; g.fillRect(0, 0, W, H);
      g.save(); g.translate(0, -Math.round(cam));
      g.fillStyle = 'rgba(255,140,60,0.5)';
      for (let k = 0; k < 40; k++) { const ex = T + ((k * 173.3) % (W - 2 * T)), ey = (LH - ((k * 97 + t * (30 + k % 5 * 12)) % LH)); if (ey > cam - 10 && ey < cam + H + 10) g.fillRect(Math.round(ex), Math.round(ey), 3, 3); }
      // platforms: pixel stone slabs
      for (const q of plats) {
        if (q.y < cam - 40 || q.y > cam + H + 40) continue;
        const x0 = Math.round(q.x - q.w / 2), y0 = Math.round(q.y - 6);
        g.fillStyle = '#5a2a1c'; g.fillRect(x0, y0, Math.round(q.w), 14);
        g.fillStyle = '#c0703c'; g.fillRect(x0, y0, Math.round(q.w), 4);
        g.fillStyle = '#2a120c'; g.fillRect(x0, y0 + 12, Math.round(q.w), 2);
        if (q.mode) { g.fillStyle = 'rgba(255,214,120,0.5)'; for (let k = 4; k < q.w - 4; k += 16) g.fillRect(x0 + k, y0 + 7, 4, 3); }
      }
      // exit portal on the top platform
      drawPortal(g, exit.x, exit.y, 40, INFO.color, INFO.glow, t);
      // darts and traps
      for (const tr of traps) {
        if (tr.y < cam - 30 || tr.y > cam + H + 30) continue;
        const x = tr.side < 0 ? T - 10 : W - T;
        g.fillStyle = tr.warn ? (Math.floor(t * 16) % 2 ? '#ffe070' : '#ff5030') : '#2a120c';
        g.fillRect(x, Math.round(tr.y - 7), 10, 14);
      }
      g.fillStyle = '#e8e0d0';
      for (const d of darts) { g.fillRect(Math.round(d.x - 14), Math.round(d.y - 2), 28, 4); g.fillStyle = '#ff5030'; g.fillRect(Math.round(d.vx > 0 ? d.x + 10 : d.x - 14), Math.round(d.y - 3), 4, 6); g.fillStyle = '#e8e0d0'; }
      // fireballs (falling) — their warnings are drawn in screen space below
      for (const f of fires) {
        if (f.warn > 0) continue;
        g.fillStyle = 'rgba(255,120,30,0.35)'; g.fillRect(Math.round(f.x - 10), Math.round(f.y - 34), 20, 30);
        g.fillStyle = '#ff7a1e'; g.fillRect(Math.round(f.x - 10), Math.round(f.y - 10), 20, 20);
        g.fillStyle = '#ffe070'; g.fillRect(Math.round(f.x - 5), Math.round(f.y - 5), 10, 10);
      }
      // lava
      if (lava < cam + H + 20) {
        const ly = Math.round(lava);
        g.fillStyle = '#ff5a14'; g.fillRect(0, ly, W, cam + H - ly + 40);
        g.fillStyle = '#ffb020';
        for (let x = 0; x < W; x += 8) { const h = 6 + Math.round(4 * Math.sin(x * 0.05 + t * 4)); g.fillRect(x, ly - h, 8, h); }
        g.fillStyle = '#ffe070'; for (let x = 0; x < W; x += 40) g.fillRect(x + Math.round(10 * Math.sin(t * 2 + x)), ly + 10, 8, 4);
      }
      drawPlayer(g, p.x, p.y, p.r, 0, INFO.color);
      g.restore();
      // side walls (screen space so they tile cleanly; pattern scrolls with the camera)
      g.save(); g.translate(0, -Math.round(cam) % 32); g.fillStyle = pat!;
      g.fillRect(0, 0, T, H + 32); g.fillRect(W - T, 0, T, H + 32); g.restore();
      for (const f of fires) {
        if (f.warn <= 0) continue;
        const on = Math.floor(f.warn * 10) % 2 === 0;
        g.fillStyle = on ? '#ffe070' : '#ff5030';
        g.fillRect(Math.round(f.x - 9), 6, 18, 6); g.fillRect(Math.round(f.x - 3), 14, 6, 14); g.fillRect(Math.round(f.x - 3), 32, 6, 6);
      }
      if (api.state === 'lost') { g.fillStyle = `rgba(80,10,0,${clamp((time - deadAt) / 0.4, 0, 0.6)})`; g.fillRect(0, 0, W, H); }
      if (api.state === 'won') { g.fillStyle = `rgba(60,24,0,${clamp((time - wonAt) / 0.4, 0, 0.5)})`; g.fillRect(0, 0, W, H); }
    },
    hud() {
      return { main: api.state === 'won' ? 'ESCAPED!' : `${Math.floor(best * 100)}%`, sub: `LAVA ${Math.max(0, Math.round((lava - p.y) / 10))} m BELOW`, danger: lava - p.y < H * 0.35 };
    },
  };
  return api;
}

/* ================================================================== 3 · Brick Maze */
function createMaze(W: number, H: number): Challenge {
  const INFO = CH_INFO.maze;
  const DUR = 180, TRIES = 5;
  const cols = W < 900 ? 11 : 15, rows = W < 900 ? 9 : 9;
  const c = Math.floor(Math.min((W - 80) / cols, (H - 190) / rows));
  const t = Math.max(10, Math.round(c * 0.24));
  const cell = c - t;
  const mw = cols * c + t, mh = rows * c + t;
  const ox = Math.round((W - mw) / 2), oy = Math.round((H - mh) / 2 + 48);
  // perfect maze (depth-first) with a few extra openings so there's more than one way to plan
  const open = new Set<string>();
  const key = (a: number, b: number, d: string) => `${a},${b},${d}`;
  const seen = new Uint8Array(cols * rows);
  const stack: [number, number][] = [[0, rows - 1]];
  seen[(rows - 1) * cols] = 1;
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const nb = ([[1, 0, 'E'], [-1, 0, 'W'], [0, 1, 'S'], [0, -1, 'N']] as const).filter(([dx, dy]) => { const nx = x + dx, ny = y + dy; return nx >= 0 && ny >= 0 && nx < cols && ny < rows && !seen[ny * cols + nx]; });
    if (!nb.length) { stack.pop(); continue; }
    const [dx, dy, d] = nb[Math.floor(Math.random() * nb.length)];
    const nx = x + dx, ny = y + dy;
    open.add(key(x, y, d)); open.add(key(nx, ny, ({ E: 'W', W: 'E', S: 'N', N: 'S' } as const)[d]));
    seen[ny * cols + nx] = 1; stack.push([nx, ny]);
  }
  for (let k = 0; k < Math.round(cols * rows * 0.06); k++) {
    const x = Math.floor(Math.random() * (cols - 1)), y = Math.floor(Math.random() * rows);
    open.add(key(x, y, 'E')); open.add(key(x + 1, y, 'W'));
  }
  // wall rectangles (screen space)
  const walls: [number, number, number, number][] = [];
  for (let y = 0; y <= rows; y++) for (let x = 0; x <= cols; x++) walls.push([ox + x * c, oy + y * c, t, t]); // posts
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    if (!open.has(key(x, y, 'N'))) walls.push([ox + x * c + t, oy + y * c, cell, t]);
    if (!open.has(key(x, y, 'W'))) walls.push([ox + x * c, oy + y * c + t, t, cell]);
    if (x === cols - 1) walls.push([ox + (x + 1) * c, oy + y * c + t, t, cell]);
    if (y === rows - 1) walls.push([ox + x * c + t, oy + (y + 1) * c, cell, t]);
  }
  const cx = (x: number) => ox + x * c + t + cell / 2, cy = (y: number) => oy + y * c + t + cell / 2;
  const start = { x: cx(0), y: cy(rows - 1) }, exit = { x: cx(cols - 1), y: cy(0) };
  const tile = brickTile([62, 92, 80], [14, 22, 20], [150, 255, 210]);
  let pat: CanvasPattern | null = null;
  const r = Math.max(5, Math.round(cell * 0.17));
  const p = { x: start.x, y: start.y, vx: 0, vy: 0, grabbed: false };
  let time = 0, tries = TRIES, flash = 0, wonAt = 0;
  const hitsWall = (x: number, y: number) => {
    for (const [wx, wy, ww, wh] of walls) {
      const nx = clamp(x, wx, wx + ww), ny = clamp(y, wy, wy + wh);
      if ((x - nx) ** 2 + (y - ny) ** 2 < r * r) return true;
    }
    return false;
  };
  const reset = () => { p.x = start.x; p.y = start.y; p.vx = p.vy = 0; p.grabbed = false; };
  const MAXV = 230, ACC = 1100;
  const api: Challenge = {
    kind: 'maze', state: 'intro',
    start() { api.state = 'play'; },
    resize() {},
    jump() {},
    step(dt, px, py) {
      flash = Math.max(0, flash - dt);
      if (api.state !== 'play') { if (api.state !== 'intro') time += dt; return null; }
      time += dt;
      if (time >= DUR) { api.state = 'lost'; return 'lost'; }
      // pick the marker up first: the pointer has to come to it, nothing jumps across walls
      if (!p.grabbed) { if (Math.hypot(px - p.x, py - p.y) < Math.max(26, cell * 0.5)) p.grabbed = true; return null; }
      // controlled movement: capped speed and acceleration towards the pointer
      const dx = px - p.x, dy = py - p.y, d = Math.hypot(dx, dy);
      const want = Math.min(MAXV, d * 6);
      const tvx = d > 0.5 ? (dx / d) * want : 0, tvy = d > 0.5 ? (dy / d) * want : 0;
      const ax = clamp(tvx - p.vx, -ACC * dt, ACC * dt), ay = clamp(tvy - p.vy, -ACC * dt, ACC * dt);
      p.vx += ax; p.vy += ay;
      // sub-steps of ≤ 1.5 px: can never tunnel through a wall
      const dist = Math.hypot(p.vx, p.vy) * dt, n = Math.max(1, Math.ceil(dist / 1.5));
      for (let k = 0; k < n; k++) {
        p.x += (p.vx * dt) / n; p.y += (p.vy * dt) / n;
        if (hitsWall(p.x, p.y)) {
          tries--; flash = 0.6;
          if (tries <= 0) { api.state = 'lost'; return 'lost'; }
          reset();
          return 'reset';
        }
      }
      if (Math.hypot(p.x - exit.x, p.y - exit.y) < cell * 0.4) { api.state = 'won'; wonAt = time; return 'won'; }
      return null;
    },
    draw(g, tt) {
      if (!pat) pat = g.createPattern(tile, 'repeat');
      g.fillStyle = '#07110e'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#0d1a16'; g.fillRect(ox, oy, mw, mh);
      g.fillStyle = 'rgba(40,220,150,0.05)';
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if ((x + y) % 2) g.fillRect(ox + x * c + t, oy + y * c + t, cell, cell);
      g.fillStyle = pat!;
      for (const [wx, wy, ww, wh] of walls) g.fillRect(wx, wy, ww, wh);
      // start pad and exit portal
      g.fillStyle = 'rgba(40,220,150,0.25)'; g.fillRect(Math.round(start.x - cell * 0.4), Math.round(start.y - cell * 0.4), Math.round(cell * 0.8), Math.round(cell * 0.8));
      drawPortal(g, exit.x, exit.y, Math.max(16, cell * 0.38), INFO.color, INFO.glow, tt);
      if (!p.grabbed && api.state === 'play') {
        const k = 0.5 + 0.5 * Math.sin(tt * 6);
        g.strokeStyle = col(INFO.glow, 0.5 + 0.5 * k); g.lineWidth = 2; g.setLineDash([4, 4]);
        g.beginPath(); g.arc(p.x, p.y, Math.max(22, cell * 0.45), 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
      }
      drawPlayer(g, p.x, p.y, r, flash, INFO.color);
      if (flash > 0) { g.fillStyle = `rgba(255,40,60,${0.25 * flash})`; g.fillRect(0, 0, W, H); }
      if (api.state === 'won') { g.fillStyle = `rgba(0,40,24,${clamp((time - wonAt) / 0.4, 0, 0.5)})`; g.fillRect(0, 0, W, H); }
    },
    hud() {
      const left = Math.max(0, DUR - time);
      return { main: api.state === 'won' ? 'FOUND IT!' : `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`, sub: `TRIES ${'■'.repeat(tries)}${'□'.repeat(TRIES - tries)}${p.grabbed || api.state !== 'play' ? '' : ' · GRAB YOUR MARKER'}`, danger: left < 30 || tries <= 1 };
    },
  };
  return api;
}

export function createChallenge(kind: ChKind, W: number, H: number): Challenge {
  return kind === 'seer' ? createSeerGauntlet(W, H) : kind === 'lava' ? createLava(W, H) : createMaze(W, H);
}
void ORANGE; void WHITE;
