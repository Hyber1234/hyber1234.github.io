/**
 * The two new megabosses (every 5th boss is a megaboss: the classic shielded logo, the Snake or the
 * Spider). Each is a controller that survival.ts steps and draws; the game keeps its usual boss
 * object (health bar, clock, rewards) and routes hits on the parts listed by `parts()` to it.
 *
 * SNAKE — a chain of seer eyes. It telegraphs a wavy path, slithers along it (touching it hurts),
 * stops and opens its eyes to fire bullets and fixed-spot lasers. Every tenth of its health pops a
 * tail segment and speeds it up. The last segment never stops, can't hurt by contact, and fires
 * rings outward plus a warned laser now and then.
 *
 * SPIDER — a looker eye on two legs between two brick walls (20 % of the width each, they block the
 * cursor). Legs grip the walls and step one at a time; the body bobs and sways with each step. It
 * walks, so the arena scrolls and pushes the cursor. Bouncing orbs, eye shots, aimed lasers and a
 * charged area laser that sweeps a wedge (the eye turns with it). Every so often it walks out of
 * the screen and walks back in from the other end, flipping the scroll. Only the eye can be hit.
 */
import type { Hostile } from './hostile';
import { brickTile } from './portals';

type RGB = [number, number, number];
type Pt = { x: number; y: number };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const ease = (k: number) => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };
const rgba = (c: RGB, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;
const RED: RGB = [255, 56, 72], PINK: RGB = [255, 110, 170], ORANGE: RGB = [255, 150, 40], DARK: RGB = [42, 10, 24], RIM: RGB = [120, 26, 48];

export interface MegaHost {
  size(): { w: number; h: number };
  anchor(): Pt;
  hostile: Hostile;
  /** the boss object: lasers and bombs it fires are cancelled with it */
  owner: object;
  hurt(reason: string): void;
  burst(x: number, y: number, r: number, c: RGB, n: number): void;
  shake(): void;
  pop(size: number): void;
  step(): void;
}
export interface Mega {
  kind: 'snake' | 'spider';
  name: string;
  step(dt: number, hpFrac: number): void;
  draw(g: CanvasRenderingContext2D, t: number): void;
  /** drawn under everything else (the spider's walls) */
  drawUnder(g: CanvasRenderingContext2D, t: number): void;
  /** the hittable parts this frame */
  parts(): { x: number; y: number; r: number }[];
  /** where the boss's own (invisible) body sits: the snake's head, the spider's eye */
  core(): Pt;
  /** can't be hurt yet (still entering the screen) */
  immune(): boolean;
  /** play the death; done() turns true when it has finished */
  die(): void;
  done(): boolean;
  /** the spider's walls (cursor bounds) and scroll push, px per second (negative = up) */
  walls(): number;
  push(): number;
}

/* ------------------------------------------------------------------ pixel helpers */
const disc = (g: CanvasRenderingContext2D, x: number, y: number, r: number, c: string) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
/** a thick pixel line: squares stepped along it */
const pline = (g: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, w: number, c: string) => {
  const n = Math.max(1, Math.hypot(x2 - x1, y2 - y1) / 2), S = 3;
  g.fillStyle = c;
  for (let i = 0; i <= n; i++) { const k = i / n; g.fillRect(Math.round((x1 + (x2 - x1) * k - w / 2) / S) * S, Math.round((y1 + (y2 - y1) * k - w / 2) / S) * S, w, w); }
};
/** a seer-style eye: dark ball, rim, a lid that opens to a white with an iris looking at (lx, ly) */
function eye(g: CanvasRenderingContext2D, x: number, y: number, r: number, open: number, lx: number, ly: number, iris: RGB = RED, glow = 0) {
  if (glow > 0) disc(g, x, y, r * 1.5, rgba(iris, 0.12 * glow));
  disc(g, x, y, r + 4, rgba(RIM));
  disc(g, x, y, r, rgba(DARK));
  if (open < 0.06) { pline(g, x - r * 0.7, y, x + r * 0.7, y, 3, rgba(iris)); return; }
  g.save(); g.translate(x, y); g.scale(1, Math.max(0.12, open));
  disc(g, 0, 0, r * 0.84, '#f4ece6');
  g.restore();
  const a = Math.atan2(ly - y, lx - x), d = Math.min(1, Math.hypot(lx - x, ly - y) / (r * 4));
  const ix = x + Math.cos(a) * r * 0.36 * d, iy = y + Math.sin(a) * r * 0.36 * d * open, ir = r * 0.42;
  disc(g, ix, iy, ir, rgba(iris));
  disc(g, ix, iy, ir * 0.45, '#16040a');
  g.fillStyle = '#fff'; g.fillRect(Math.round(ix - ir * 0.45), Math.round(iy - ir * 0.55), 3, 3);
}

/* ================================================================== SNAKE */
export function createSnake(h: MegaHost): Mega {
  const { w: W, h: H } = h.size();
  // everything scales with the screen, so it looks and plays the same on a laptop and a 2K monitor
  const SC = Math.min(W, H) / 800;
  const R = Math.max(18, Math.min(W, H) * 0.045), GAP = R * 1.05, N0 = 20, STEPPX = 3;
  let n = N0, hp = 1, dead = false, deadAt = 0, t = 0, entered = false;
  // the head's trail, 3 px apart: segment i sits GAP·i back along it
  const trail: Pt[] = [];
  // start just off the left or right edge, coming in
  const fromLeft = Math.random() < 0.5;
  const sx = fromLeft ? -R * 2 : W + R * 2, sy = H * (0.3 + Math.random() * 0.4);
  for (let k = 0; k < (N0 * GAP) / STEPPX + 40; k++) trail.push({ x: sx + (fromLeft ? -1 : 1) * k * STEPPX, y: sy });
  let path: Pt[] = [], pd = 0, state: 'tele' | 'move' | 'stop' | 'frenzy' = 'tele', st = 0;
  const opens = new Array(N0).fill(0);
  let nextRing = 1.2, nextLaser = 2.4, fired = false;
  const speedMul = () => 1 + (N0 - n) * 0.06;
  const head = () => trail[0];
  const seg = (i: number) => trail[Math.min(trail.length - 1, Math.round((i * GAP) / STEPPX))];
  const plan = (first = false) => {
    const p0 = head();
    let tx = 0, ty = 0;
    for (let tries = 0; tries < 12; tries++) {
      const me = h.anchor();
      const near = Math.random() < 0.5;
      tx = near ? clamp(me.x + (Math.random() - 0.5) * 360 * SC, 90, W - 90) : 90 + Math.random() * (W - 180);
      ty = near ? clamp(me.y + (Math.random() - 0.5) * 260 * SC, 100, H - 90) : 100 + Math.random() * (H - 190);
      if (first) { tx = fromLeft ? W * (0.35 + Math.random() * 0.3) : W * (0.35 + Math.random() * 0.3); }
      if (Math.hypot(tx - p0.x, ty - p0.y) > 320 * SC) break;
    }
    const L = Math.hypot(tx - p0.x, ty - p0.y), ux = (tx - p0.x) / L, uy = (ty - p0.y) / L;
    const A = Math.min(110 * SC, L * 0.16), lam = 300 * SC, ph = Math.random() < 0.5 ? 0 : Math.PI;
    path = [];
    for (let s = 0; s <= L; s += STEPPX) {
      const env = Math.sin(Math.PI * (s / L)) ** 0.5, off = A * Math.sin((2 * Math.PI * s) / lam + ph) * env;
      path.push({ x: p0.x + ux * s - uy * off, y: p0.y + uy * s + ux * off });
    }
    pd = 0;
  };
  plan(true);
  const advance = (dist: number) => {
    const from = Math.floor(pd / STEPPX);
    pd = Math.min(pd + dist, (path.length - 1) * STEPPX);
    const to = Math.floor(pd / STEPPX);
    for (let i = from + 1; i <= to; i++) { trail.unshift(path[i]); }
    const keep = Math.ceil((N0 * GAP) / STEPPX) + 40;
    if (trail.length > keep) trail.length = keep;
    return pd >= (path.length - 1) * STEPPX;
  };
  const attack = () => {
    const me = h.anchor(), sp = speedMul(), bs = Math.sqrt(SC);
    let lasers = 0;
    // the head roars a ring as it stops
    const hp0 = head(); h.hostile.ring(hp0.x, hp0.y, 14, 150 * bs, Math.random(), { r: 6, c: ORANGE, sk: 'orb' });
    for (let i = 0; i < n; i++) {
      const p = seg(i), delay = 0.05 * i;
      if (i % 4 === 1 && lasers < 5) {
        lasers++;
        const a = Math.atan2(me.y - p.y, me.x - p.x); // aimed at where you are NOW: it does not track
        h.hostile.laser({ x: p.x, y: p.y, a, warn: Math.max(0.55, 0.9 / Math.sqrt(sp)) + delay, dur: 0.4, w: 12, c: RED, track: false, owner: h.owner });
      } else if (i % 2 === 0) {
        const a = Math.atan2(me.y - p.y, me.x - p.x);
        h.hostile.fan(p.x, p.y, a, 5, 0.6, (180 + 30 * sp) * bs, { r: 5, c: PINK, sk: 'ring' });
      }
    }
  };
  const api: Mega = {
    kind: 'snake', name: 'SNAKE',
    step(dt, hpFrac) {
      if (dead) return;
      t += dt; st += dt; hp = hpFrac;
      // health → segments: each tenth lost pops a tail segment
      const want = Math.max(1, Math.ceil(hp * N0 - 1e-6));
      while (n > want) { const p = seg(n - 1); h.burst(p.x, p.y, R * 2.4, RED, 18); h.pop(1); n--; if (n === 1) { state = 'frenzy'; plan(); } }
      if (!entered) { let all = true; for (let i = 0; i < n; i++) { const p = seg(i); if (p.x < R || p.x > W - R || p.y < R || p.y > H - R) { all = false; break; } } entered = all; }
      const sp = speedMul();
      if (state === 'frenzy') {
        if (advance(620 * SC * dt)) plan();
        nextRing -= dt; nextLaser -= dt;
        const p = head();
        if (nextRing <= 0) { nextRing = 1.1; h.hostile.ring(p.x, p.y, 16, 160 * Math.sqrt(SC), t * 0.7, { r: 5, c: ORANGE, sk: 'orb' }); }
        if (nextLaser <= 0) { nextLaser = 2.6; const me = h.anchor(); h.hostile.laser({ x: p.x, y: p.y, a: Math.atan2(me.y - p.y, me.x - p.x), warn: 0.9, dur: 0.4, w: 12, c: RED, follow: () => head(), owner: h.owner }); }
        for (let i = 0; i < N0; i++) opens[i] = 1;
        return;
      }
      if (state === 'tele') {
        for (let i = 0; i < N0; i++) opens[i] = Math.max(0, opens[i] - dt * 5);
        if (st >= 0.75 / Math.sqrt(sp)) { state = 'move'; st = 0; }
      } else if (state === 'move') {
        if (advance(430 * SC * sp * dt)) { state = 'stop'; st = 0; fired = false; }
        // contact damage while it slithers
        const me = h.anchor();
        for (let i = 0; i < n; i++) { const p = seg(i); if (Math.hypot(me.x - p.x, me.y - p.y) < R * (i ? 0.9 : 1.25) + 6) { h.hurt('SNAKE'); break; } }
      } else if (state === 'stop') {
        const open = st - 0.25;
        for (let i = 0; i < N0; i++) opens[i] = clamp((open - i * 0.025) / 0.25, 0, 1);
        if (!fired && open > 0.35) { fired = true; attack(); }
        if (st >= 2 / sp + 0.3) { state = 'tele'; st = 0; plan(); }
      }
    },
    drawUnder() {},
    draw(g) {
      const me = h.anchor();
      if (dead) {
        const k = (t - deadAt) / 0.9;
        if (k < 1) { const p = head(); disc(g, p.x, p.y, R * (1 + k * 2), rgba([255, 255, 255], 0.5 * (1 - k))); }
        return;
      }
      // the telegraph: the path ahead as red pixel dots (bright and blinking just before it moves)
      if (state === 'tele' || state === 'move') {
        const a = state === 'tele' ? Math.min(1, st / 0.35) * (Math.floor(t * 10) % 2 ? 1 : 0.6) : 0.35;
        g.fillStyle = rgba(RED, 0.8 * a);
        for (let i = Math.floor(pd / STEPPX); i < path.length; i += 3) { if (Math.floor(i / 3) % 2) continue; const p = path[i]; g.fillRect(Math.round(p.x / 3) * 3 - 1, Math.round(p.y / 3) * 3 - 1, 4, 4); }
      }
      // body, tail first; a red contact glow while it moves
      for (let i = n - 1; i >= 0; i--) {
        const p = seg(i), r = i === 0 ? R * 1.35 : R * (1 - (i / N0) * 0.25);
        if (state === 'move' && n > 1) disc(g, p.x, p.y, r + 12, rgba(RED, 0.2));
        eye(g, p.x, p.y, r, i === 0 ? Math.max(0.45, opens[i]) : opens[i], me.x, me.y, i === 0 ? ORANGE : RED, state === 'frenzy' ? 1 : 0);
      }
      // the head's fangs
      const h0 = head(), h1 = seg(1), a = Math.atan2(h0.y - h1.y, h0.x - h1.x);
      for (const s of [-1, 1]) { const fx = h0.x + Math.cos(a + s * 0.5) * R * 1.35, fy = h0.y + Math.sin(a + s * 0.5) * R * 1.35; pline(g, fx, fy, fx + Math.cos(a + s * 0.25) * R * 0.7, fy + Math.sin(a + s * 0.25) * R * 0.7, 6, '#ffd8c8'); }
    },
    parts() { const out = []; for (let i = 0; i < n; i++) { const p = seg(i); out.push({ x: p.x, y: p.y, r: i ? R * (1 - (i / N0) * 0.25) : R * 1.35 }); } return out; },
    core() { return head(); },
    immune() { return !entered; },
    die() { dead = true; deadAt = t; for (let i = 0; i < n; i++) { const p = seg(i); h.burst(p.x, p.y, R * 3, i ? RED : ORANGE, 24); } h.shake(); },
    done() { return dead && t - deadAt > 0.9; },
    walls() { return 0; },
    push() { return 0; },
  };
  // the death animation keeps its own clock running after the boss is gone
  const step0 = api.step;
  api.step = (dt, f) => { if (dead) { t += dt; return; } step0(dt, f); };
  return api;
}

/* ================================================================== SPIDER */
export function createSpider(h: MegaHost): Mega {
  const { w: W, h: H } = h.size();
  // sized from the screen, so it is just as big (and as hard) on any display
  const SC = Math.min(W, H) / 800;
  const WALL = Math.max(60, Math.round(W * 0.2));
  const ER = Math.max(30, Math.min(W, H) * 0.085);
  const HIP = ER * 0.55, REACH = W / 2 - WALL - HIP, L = REACH * 0.58;
  const STRIDE = H * 0.17, STEP_T = 0.24;
  const tile = brickTile([78, 62, 58], [22, 15, 14], [190, 150, 130]);
  let pat: CanvasPattern | null = null;
  let t = 0, hp = 1, dead = false, deadAt = 0, wallK = 0;
  // dir: +1 walks down (sits near the top), -1 walks up (sits near the bottom)
  let dir = 1, state: 'enter' | 'walk' | 'area' | 'leave' | 'gone' | 'return' = 'enter', st = 0;
  const homeY = () => (dir > 0 ? H * 0.24 : H * 0.76);
  const body = { x: W / 2, y: -ER * 5 };
  let scroll = 0, scrollV = 0;
  // four legs: front and back on each side. A foot planted on a wall rides the scrolling wall;
  // a stepping foot arcs to its next hold. Never two steps on one side at once.
  type Foot = { side: number; lane: number; y: number; from: number; to: number; p: number; stepping: boolean };
  const feet: Foot[] = [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([side, lane]) => ({ side, lane, y: body.y + lane * STRIDE * 0.35, from: 0, to: 0, p: 0, stepping: false }));
  let nextAtk = 2, nextArea = 8, nextSwap = 20;
  const look = { x: W / 2, y: H / 2 };
  let areas: { a0: number; spin: number }[] = [], areaFire = 1.4, areaEnd = 4;
  // eye turrets that open in the brick walls, ride the scroll, fire, and close again
  type WallEye = { side: number; y: number; age: number; life: number; next: number };
  let wallEyes: WallEye[] = [], nextWallEye = 3;
  const WER = Math.max(16, ER * 0.42);
  type Bit = { x: number; y: number; vx: number; vy: number; a: number; va: number; side: number; lane: number };
  let bits: Bit[] = [];
  const footX = (side: number) => (side < 0 ? WALL : W - WALL);
  const stepP = () => feet.reduce((m, f) => Math.max(m, f.stepping ? Math.sin(Math.PI * f.p) : 0), 0);
  const eyePos = () => {
    const sp = feet.find((f) => f.stepping);
    const sway = sp ? -sp.side * Math.sin(Math.PI * sp.p) * 7 : 0;
    return { x: body.x + sway, y: body.y - stepP() * 6 };
  };
  const hipOf = (f: Foot, e: Pt) => ({ x: e.x + f.side * HIP, y: e.y + f.lane * ER * 0.32 });
  /** a leg's hip, knee and foot (two-bone IK), the same as it is drawn */
  const legGeom = (f: Foot, e: Pt) => {
    const hp0 = hipOf(f, e), lift = f.stepping ? Math.sin(Math.PI * f.p) : 0;
    const fx = footX(f.side) - f.side * lift * 22 * SC, fy = f.y;
    const dx = fx - hp0.x, dy = fy - hp0.y, d = Math.min(Math.hypot(dx, dy), L * 1.98), a = Math.atan2(dy, dx), k = Math.sqrt(Math.max(0, L * L - (d * d) / 4));
    const mx = hp0.x + Math.cos(a) * d / 2, my = hp0.y + Math.sin(a) * d / 2;
    return { hp0, kx: mx - Math.sin(a) * k * -f.side, ky: my + Math.cos(a) * k * -f.side, ex: hp0.x + Math.cos(a) * d, ey: hp0.y + Math.sin(a) * d };
  };
  const segDist = (px: number, py: number, x0: number, y0: number, x1: number, y1: number) => {
    const vx = x1 - x0, vy = y1 - y0, l2 = vx * vx + vy * vy || 1, q = Math.max(0, Math.min(1, ((px - x0) * vx + (py - y0) * vy) / l2));
    return Math.hypot(px - x0 - vx * q, py - y0 - vy * q);
  };
  /** touching the body or a leg hurts */
  const touches = (me: Pt) => {
    const e = eyePos();
    if (Math.hypot(me.x - e.x, me.y - e.y) < ER * 1.05) return true;
    for (const f of feet) {
      const g0 = legGeom(f, e);
      if (segDist(me.x, me.y, g0.hp0.x, g0.hp0.y, g0.kx, g0.ky) < ER * 0.21 + 5) return true;
      if (segDist(me.x, me.y, g0.kx, g0.ky, g0.ex, g0.ey) < ER * 0.15 + 5) return true;
    }
    return false;
  };
  const legs = (md: number, dt: number) => {
    for (const f of feet) if (!f.stepping) f.y -= scrollV * dt;
    const reachY = Math.sqrt(Math.max(0, (2 * L) ** 2 - REACH ** 2)) * 0.9;
    for (const f of feet) {
      if (f.stepping) {
        f.p += dt / STEP_T;
        f.y = f.from + (f.to - f.from) * ease(f.p);
        if (f.p >= 1) { f.stepping = false; f.y = f.to; h.step(); }
        continue;
      }
      const m = md || dir;
      const want = body.y + m * STRIDE * (0.3 + 0.32 * f.lane * m);
      const busy = feet.some((o) => o !== f && o.stepping && o.side === f.side) || feet.filter((o) => o.stepping).length >= 2;
      if (!busy && (Math.abs(f.y - want) > STRIDE * 0.55 || Math.abs(f.y - body.y) > reachY)) { f.stepping = true; f.p = 0; f.from = f.y; f.to = want; }
    }
  };
  const fireAttack = () => {
    const e = eyePos(), me = h.anchor(), toMe = Math.atan2(me.y - e.y, me.x - e.x);
    const bs = Math.sqrt(SC) * (1 + (1 - hp) * 0.5), roll = Math.random();
    if (roll < 0.34) {
      const base = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
      for (let k = 0; k < 11; k++) h.hostile.shot(e.x, e.y, base + (k / 10 - 0.5) * 2, 200 * bs, { r: 6, c: ORANGE, sk: 'orb', life: 8, wall: [WALL + 8, W - WALL - 8] });
    } else if (roll < 0.67) {
      for (let v = 0; v < 4; v++) setTimeout(() => { if (!dead) { const p = eyePos(), m = h.anchor(); h.hostile.fan(p.x, p.y, Math.atan2(m.y - p.y, m.x - p.x), 5, 0.55, 260 * bs, { r: 5, c: PINK, sk: 'dart' }); } }, v * 140);
    } else {
      // three lasers: one at you, two either side
      for (const off of [-0.32, 0, 0.32]) h.hostile.laser({ x: e.x, y: e.y, a: toMe + off, warn: off ? 0.95 : 0.8, dur: 0.5, w: 15, c: RED, track: false, follow: () => eyePos(), owner: h.owner });
    }
  };
  /** the spider's eye: bloodshot, a slit pupil, a heavy brow and horns */
  const drawEye = (g: CanvasRenderingContext2D, x: number, y: number, lx: number, ly: number, glow: number, blink: number) => {
    // horns, curling up and out from the brow
    for (const s of [-1, 1]) {
      const bx = x + s * ER * 0.5, by = y - ER * 0.7;
      const mx = x + s * ER * 1.0, my = y - ER * 1.45, tx = x + s * ER * 0.75, ty = y - ER * 2.0;
      pline(g, bx, by, mx, my, Math.round(ER * 0.32), rgba(DARK)); pline(g, mx, my, tx, ty, Math.round(ER * 0.2), rgba(DARK));
      pline(g, bx, by, mx, my, Math.round(ER * 0.18), rgba(RIM)); pline(g, mx, my, tx, ty, Math.round(ER * 0.1), '#c23048');
      pline(g, tx, ty, tx - s * 3, ty - 6, 4, '#ffd8c8');
    }
    if (glow > 0) disc(g, x, y, ER * 1.6, rgba(RED, 0.14 * glow));
    disc(g, x, y, ER + 6, rgba(RIM));
    disc(g, x, y, ER, rgba(DARK));
    if (blink < 0.15) { pline(g, x - ER * 0.8, y, x + ER * 0.8, y, 4, rgba(RED)); }
    else {
      g.save(); g.translate(x, y); g.scale(1, blink);
      disc(g, 0, 0, ER * 0.86, '#f2c9b8'); // a sick, bloodshot white
      g.restore();
      // veins
      g.fillStyle = 'rgba(200,30,50,0.85)';
      for (let k = 0; k < 7; k++) { const a = k * 0.9 + 0.3; for (let d = 0.55; d < 0.84; d += 0.07) { const w = Math.sin(d * 18 + k) * 0.1; g.fillRect(Math.round(x + Math.cos(a + w) * ER * d), Math.round(y + Math.sin(a + w) * ER * d * blink), 3, 3); } }
      const a = Math.atan2(ly - y, lx - x), dd = Math.min(1, Math.hypot(lx - x, ly - y) / (ER * 4));
      const ix = x + Math.cos(a) * ER * 0.32 * dd, iy = y + Math.sin(a) * ER * 0.32 * dd * blink, ir = ER * 0.5;
      disc(g, ix, iy, ir, '#ff2a1a'); disc(g, ix, iy, ir * 0.78, '#d0101e');
      // the slit pupil
      g.fillStyle = '#0a0004'; const sw = Math.max(4, Math.round(ER * 0.12)), sh2 = Math.round(ir * 1.5);
      g.fillRect(Math.round(ix - sw / 2), Math.round(iy - sh2 / 2), sw, sh2);
      g.fillStyle = '#fff'; g.fillRect(Math.round(ix - ir * 0.5), Math.round(iy - ir * 0.55), 4, 4);
    }
    // the brow: two heavy slabs angled down to the middle
    for (const s of [-1, 1]) pline(g, x + s * ER * 1.0, y - ER * 0.95, x + s * ER * 0.1, y - ER * 0.45, Math.round(ER * 0.26), rgba(DARK));
  };
  const api: Mega = {
    kind: 'spider', name: 'SPIDER',
    step(dt, hpFrac) {
      t += dt;
      if (dead) {
        wallK = Math.max(0, wallK - dt / 0.8); scrollV = 0;
        for (const b of bits) { b.vy += 1200 * SC * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.a += b.va * dt; }
        return;
      }
      hp = hpFrac; st += dt; wallK = Math.min(1, wallK + dt / 0.8);
      const me = h.anchor();
      if (state !== 'gone' && state !== 'enter' && touches(me)) h.hurt('SPIDER');
      look.x += (me.x + Math.sin(t * 1.7) * 30 - look.x) * Math.min(1, dt * 5); look.y += (me.y + Math.cos(t * 1.3) * 20 - look.y) * Math.min(1, dt * 5);
      let md = 0;
      const walkV = STRIDE * 1.05;
      if (state === 'enter') {
        if (wallK < 1) return;
        body.y += dir * walkV * dt; md = dir; scrollV = 0;
        if ((dir > 0 && body.y >= homeY()) || (dir < 0 && body.y <= homeY())) { body.y = homeY(); state = 'walk'; st = 0; }
      } else if (state === 'walk') {
        scrollV = dir * walkV * 1.2; md = dir; // the arena scrolls (and pushes you) a little slower than before (was 1.5)
        body.y += (homeY() - body.y) * Math.min(1, dt * 3);
        nextAtk -= dt; nextArea -= dt; nextSwap -= dt;
        if (nextAtk <= 0) { nextAtk = 0.8 + Math.random() * 0.35 - (1 - hp) * 0.3; fireAttack(); if (hp < 0.5 && Math.random() < 0.4) setTimeout(() => { if (!dead) fireAttack(); }, 350); }
        if (nextArea <= 0) {
          nextArea = 8 + Math.random() * 2.5; state = 'area'; st = 0;
          const inward = dir > 0 ? Math.PI / 2 : -Math.PI / 2, span = 1.8, side = Math.random() < 0.5 ? -1 : 1;
          areaFire = 1.3; areaEnd = areaFire + 2.4;
          // below half health it fires two beams that sweep towards each other
          areas = hp < 0.5 ? [{ a0: inward + span / 2, spin: -span / 2.4 }, { a0: inward - span / 2, spin: span / 2.4 }] : [{ a0: inward + side * span / 2, spin: -side * span / 2.4 }];
          const e = eyePos();
          for (const A of areas) h.hostile.laser({ x: e.x, y: e.y, a: A.a0, spin: A.spin, warn: areaFire, dur: areaEnd - areaFire, w: Math.round(26 * SC), c: RED, track: false, follow: () => eyePos(), owner: h.owner });
        } else if (nextSwap <= 0) { nextSwap = 17 + Math.random() * 6; state = 'leave'; st = 0; }
      } else if (state === 'area') {
        scrollV = 0;
        if (st >= areaEnd + 0.3) { areas = []; state = 'walk'; st = 0; }
      } else if (state === 'leave') {
        scrollV = 0; md = -dir; body.y += -dir * walkV * 1.15 * dt;
        if (body.y < -ER * 6 || body.y > H + ER * 6) { state = 'gone'; st = 0; }
      } else if (state === 'gone') {
        scrollV = 0;
        if (st > 0.7) {
          dir = -dir; state = 'return'; st = 0;
          body.y = dir > 0 ? -ER * 5 : H + ER * 5;
          feet.forEach((f) => { f.stepping = false; f.y = body.y + f.lane * dir * STRIDE * 0.35; });
        }
      } else if (state === 'return') {
        scrollV = 0; md = dir; body.y += dir * walkV * 1.15 * dt;
        if ((dir > 0 && body.y >= homeY()) || (dir < 0 && body.y <= homeY())) { body.y = homeY(); state = 'walk'; st = 0; }
      }
      scroll += scrollV * dt;
      legs(md, dt);
      // wall eyes
      if (state !== 'enter') {
        nextWallEye -= dt;
        if (nextWallEye <= 0 && wallEyes.length < 3 + Math.round((1 - hp) * 3)) {
          nextWallEye = 2.2 - (1 - hp) * 1.1 + Math.random();
          wallEyes.push({ side: Math.random() < 0.5 ? -1 : 1, y: H * (0.15 + Math.random() * 0.7), age: 0, life: 4.5 + Math.random() * 2, next: 0.9 });
        }
      }
      for (const w of wallEyes) {
        w.age += dt; w.y -= scrollV * dt;
        if (w.age > 0.5 && w.age < w.life - 0.5) {
          w.next -= dt;
          if (w.next <= 0) { w.next = 1.3; const ex = w.side < 0 ? WALL - WER * 0.3 : W - WALL + WER * 0.3, m = h.anchor(); h.hostile.fan(ex, w.y, Math.atan2(m.y - w.y, m.x - ex), 3, 0.3, 230 * Math.sqrt(SC), { r: 5, c: PINK, sk: 'gem' }); }
        }
      }
      wallEyes = wallEyes.filter((w) => w.age < w.life && w.y > -WER * 2 && w.y < H + WER * 2);
    },
    drawUnder(g) {
      if (wallK <= 0) return;
      if (!pat) pat = g.createPattern(tile, 'repeat');
      const w = WALL * ease(wallK);
      g.save();
      g.fillStyle = pat!;
      for (const [x0, x1] of [[0, w], [W - w, W]] as [number, number][]) { g.save(); g.translate(0, -scroll); g.fillRect(x0, scroll, x1 - x0, H); g.restore(); }
      g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(Math.round(w) - 4, 0, 4, H); g.fillRect(Math.round(W - w), 0, 4, H);
      g.restore();
      // the wall eyes: a hole in the bricks, then the eye opening in it (and closing before it goes)
      const me = h.anchor();
      for (const e of wallEyes) {
        const x = e.side < 0 ? w - WER * 0.3 : W - w + WER * 0.3;
        const open = Math.min(1, e.age / 0.5, (e.life - e.age) / 0.5);
        disc(g, x, e.y, WER + 6, 'rgba(0,0,0,0.7)');
        eye(g, x, e.y, WER, Math.max(0, open), me.x, me.y, PINK, open);
      }
    },
    draw(g) {
      if (dead) {
        for (const b of bits) {
          g.save(); g.translate(b.x, b.y); g.rotate(b.a);
          const kx = b.side * L * 0.9, ky = -L * 0.5;
          pline(g, 0, 0, kx, ky, Math.round(ER * 0.36), '#2e3036'); pline(g, kx, ky, b.side * L * 1.6, ky + L * 0.4, Math.round(ER * 0.26), '#2e3036');
          pline(g, 0, 0, kx, ky, Math.round(ER * 0.16), '#7d7f86'); pline(g, kx, ky, b.side * L * 1.6, ky + L * 0.4, Math.round(ER * 0.1), '#7d7f86');
          g.restore();
        }
        return;
      }
      if (state === 'gone') return;
      const e = eyePos();
      // legs: back pair first (behind), then the front pair
      for (const f of [...feet].sort((a, b) => a.lane - b.lane)) {
        const { hp0, kx, ky, ex, ey } = legGeom(f, e);
        const back = f.lane < 0, w1 = Math.round(ER * 0.42), w2 = Math.round(ER * 0.3);
        pline(g, hp0.x, hp0.y, kx, ky, w1, rgba(DARK)); pline(g, kx, ky, ex, ey, w2, rgba(DARK));
        pline(g, hp0.x, hp0.y, kx, ky, Math.round(w1 * 0.5), back ? '#4a1424' : rgba(RIM)); pline(g, kx, ky, ex, ey, Math.round(w2 * 0.45), back ? '#4a1424' : rgba(RIM));
        if (!back) pline(g, hp0.x, hp0.y - 4, kx, ky - 4, 3, rgba(PINK, 0.5));
        disc(g, kx, ky, w1 * 0.55, rgba(DARK)); disc(g, kx, ky, w1 * 0.32, back ? '#7a1a2c' : rgba(RED));
      }
      // the area laser: the eye turns with the beam
      let lx = look.x, ly = look.y, charge = 0;
      if (areas.length) {
        const A = areas[0], a = st < areaFire ? A.a0 : A.a0 + A.spin * Math.min(areaEnd - areaFire, st - areaFire);
        lx = e.x + Math.cos(a) * 300; ly = e.y + Math.sin(a) * 300;
        if (st < areaFire) charge = st / areaFire;
      }
      if (charge) { g.strokeStyle = rgba(ORANGE, 0.4 + 0.5 * charge); g.lineWidth = 6; g.beginPath(); g.arc(e.x, e.y, ER * 1.25 + Math.sin(t * 30) * 3, 0, Math.PI * 2); g.stroke(); }
      const blink = (t * 0.31) % 1 > 0.975 && !areas.length ? 0.1 : 1;
      drawEye(g, e.x, e.y, lx, ly, areas.length ? 1 : 0.5, blink);
    },
    parts() { if (dead || state === 'gone') return []; const e = eyePos(); return [{ x: e.x, y: e.y, r: ER }]; },
    core() { return eyePos(); },
    die() {
      dead = true; deadAt = t; wallEyes = [];
      const e = eyePos();
      h.burst(e.x, e.y, ER * 4, [255, 255, 255], 40); h.burst(e.x, e.y, ER * 3, RED, 30); h.shake();
      bits = feet.map((f) => ({ x: e.x + f.side * HIP, y: e.y + f.lane * ER * 0.3, vx: f.side * (140 + Math.random() * 120) * SC, vy: (-300 - Math.random() * 160) * SC, a: 0, va: f.side * (2 + Math.random() * 2.5), side: f.side, lane: f.lane }));
    },
    done() { return dead && t - deadAt > 2.4; },
    walls() { return WALL * ease(wallK); },
    push() { return dead || state === 'enter' ? 0 : -scrollV * 1.0; },
    immune() { return state === 'enter' || state === 'gone' || wallK < 1; },
  };
  return api;
}
