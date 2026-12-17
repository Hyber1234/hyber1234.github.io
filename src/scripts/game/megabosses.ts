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
  const R = clamp(Math.min(W, H) * 0.032, 16, 26), GAP = R * 1.95, N0 = 10, STEPPX = 3;
  let n = N0, hp = 1, dead = false, deadAt = 0, t = 0;
  // the head's trail, 3 px apart: segment i sits GAP·i back along it
  const trail: Pt[] = [];
  // start just off the left or right edge, coming in
  const fromLeft = Math.random() < 0.5;
  const sx = fromLeft ? -R * 2 : W + R * 2, sy = H * (0.3 + Math.random() * 0.4);
  for (let k = 0; k < (N0 * GAP) / STEPPX + 40; k++) trail.push({ x: sx + (fromLeft ? -1 : 1) * k * STEPPX, y: sy });
  let path: Pt[] = [], pd = 0, state: 'tele' | 'move' | 'stop' | 'frenzy' = 'tele', st = 0;
  const opens = new Array(N0).fill(0);
  let nextRing = 1.2, nextLaser = 2.4, fired = false;
  const speedMul = () => 1 + (N0 - n) * 0.13;
  const head = () => trail[0];
  const seg = (i: number) => trail[Math.min(trail.length - 1, Math.round((i * GAP) / STEPPX))];
  const plan = (first = false) => {
    const p0 = head();
    let tx = 0, ty = 0;
    for (let tries = 0; tries < 12; tries++) {
      const me = h.anchor();
      const near = Math.random() < 0.5;
      tx = near ? clamp(me.x + (Math.random() - 0.5) * 360, 90, W - 90) : 90 + Math.random() * (W - 180);
      ty = near ? clamp(me.y + (Math.random() - 0.5) * 260, 100, H - 90) : 100 + Math.random() * (H - 190);
      if (first) { tx = fromLeft ? W * (0.35 + Math.random() * 0.3) : W * (0.35 + Math.random() * 0.3); }
      if (Math.hypot(tx - p0.x, ty - p0.y) > 260) break;
    }
    const L = Math.hypot(tx - p0.x, ty - p0.y), ux = (tx - p0.x) / L, uy = (ty - p0.y) / L;
    const A = Math.min(70, L * 0.14), lam = 230, ph = Math.random() < 0.5 ? 0 : Math.PI;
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
    const me = h.anchor(), sp = speedMul();
    let lasers = 0;
    for (let i = 0; i < n; i++) {
      const p = seg(i), delay = 0.08 * i;
      if (i % 3 === 1 && lasers < 3) {
        lasers++;
        const a = Math.atan2(me.y - p.y, me.x - p.x); // aimed at where you are NOW: it does not track
        h.hostile.laser({ x: p.x, y: p.y, a, warn: Math.max(0.55, 0.9 / Math.sqrt(sp)) + delay, dur: 0.4, w: 12, c: RED, track: false, owner: h.owner });
      } else if (i % 2 === 0) {
        const a = Math.atan2(me.y - p.y, me.x - p.x);
        h.hostile.fan(p.x, p.y, a, 3, 0.36, 150 + 26 * sp, { r: 5, c: PINK, sk: 'ring' });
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
      const sp = speedMul();
      if (state === 'frenzy') {
        if (advance(430 * dt)) plan();
        nextRing -= dt; nextLaser -= dt;
        const p = head();
        if (nextRing <= 0) { nextRing = 1.6; h.hostile.ring(p.x, p.y, 10, 140, t * 0.7, { r: 5, c: ORANGE, sk: 'orb' }); }
        if (nextLaser <= 0) { nextLaser = 3.4; const me = h.anchor(); h.hostile.laser({ x: p.x, y: p.y, a: Math.atan2(me.y - p.y, me.x - p.x), warn: 0.9, dur: 0.4, w: 12, c: RED, follow: () => head(), owner: h.owner }); }
        for (let i = 0; i < N0; i++) opens[i] = 1;
        return;
      }
      if (state === 'tele') {
        for (let i = 0; i < N0; i++) opens[i] = Math.max(0, opens[i] - dt * 5);
        if (st >= 0.9 / Math.sqrt(sp)) { state = 'move'; st = 0; }
      } else if (state === 'move') {
        if (advance(260 * sp * dt)) { state = 'stop'; st = 0; fired = false; }
        // contact damage while it slithers
        const me = h.anchor();
        for (let i = 0; i < n; i++) { const p = seg(i); if (Math.hypot(me.x - p.x, me.y - p.y) < R * (i ? 0.95 : 1.15) + 6) { h.hurt('SNAKE'); break; } }
      } else if (state === 'stop') {
        const open = st - 0.25;
        for (let i = 0; i < N0; i++) opens[i] = clamp((open - i * 0.05) / 0.25, 0, 1);
        if (!fired && open > 0.35) { fired = true; attack(); }
        if (st >= 2.4 / sp + 0.3) { state = 'tele'; st = 0; plan(); }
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
        const p = seg(i), r = i === 0 ? R * 1.2 : R;
        if (state === 'move' && n > 1) disc(g, p.x, p.y, r + 10, rgba(RED, 0.18));
        eye(g, p.x, p.y, r, i === 0 ? Math.max(0.45, opens[i]) : opens[i], me.x, me.y, i === 0 ? ORANGE : RED, state === 'frenzy' ? 1 : 0);
      }
      // the head's fangs
      const h0 = head(), h1 = seg(1), a = Math.atan2(h0.y - h1.y, h0.x - h1.x);
      for (const s of [-1, 1]) { const fx = h0.x + Math.cos(a + s * 0.5) * R * 1.25, fy = h0.y + Math.sin(a + s * 0.5) * R * 1.25; pline(g, fx, fy, fx + Math.cos(a) * 9, fy + Math.sin(a) * 9, 3, '#ffd8c8'); }
    },
    parts() { const out = []; for (let i = 0; i < n; i++) { const p = seg(i); out.push({ x: p.x, y: p.y, r: i ? R : R * 1.2 }); } return out; },
    core() { return head(); },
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
  const WALL = Math.max(60, Math.round(W * 0.2));
  const ER = clamp(Math.min(W, H) * 0.05, 28, 44);
  const HIP = ER * 0.6, REACH = W / 2 - WALL - HIP, L = REACH * 0.56;
  const STRIDE = clamp(H * 0.16, 90, 150), STEP_T = 0.26;
  const tile = brickTile([78, 62, 58], [22, 15, 14], [190, 150, 130]);
  let pat: CanvasPattern | null = null;
  let t = 0, hp = 1, dead = false, deadAt = 0, wallK = 0;
  // dir: +1 walks down (sits near the top), -1 walks up (sits near the bottom)
  let dir = 1, state: 'enter' | 'walk' | 'area' | 'leave' | 'gone' | 'return' = 'enter', st = 0;
  const homeY = () => (dir > 0 ? H * 0.22 : H * 0.78);
  const body = { x: W / 2, y: -ER * 4 };
  let scroll = 0, scrollV = 0; // the walls' texture offset and speed (px/s, + = the world moves up)
  // feet: one on each wall; planted ones ride the scrolling wall, a stepping one arcs to its new hold
  type Foot = { y: number; from: number; to: number; p: number; stepping: boolean };
  const feet: Foot[] = [{ y: body.y + STRIDE * 0.3, from: 0, to: 0, p: 0, stepping: false }, { y: body.y - STRIDE * 0.3, from: 0, to: 0, p: 0, stepping: false }];
  let nextAtk = 2.2, nextArea = 9, nextSwap = 20, look = { x: W / 2, y: H / 2 };
  let area: { a0: number; spin: number; fireAt: number; end: number } | null = null;
  type Bit = { x: number; y: number; vx: number; vy: number; a: number; va: number; side: number };
  let bits: Bit[] = [];
  const footX = (j: number) => (j ? W - WALL : WALL);
  const eyePos = () => ({ x: body.x + sway(), y: body.y + bob() });
  const stepping = () => feet.find((f) => f.stepping);
  const bob = () => { const s = stepping(); return s ? -Math.sin(Math.PI * s.p) * 5 + dir * Math.sin(Math.PI * s.p) * 4 : 0; };
  const sway = () => { const j = feet.findIndex((f) => f.stepping); return j < 0 ? 0 : (j ? -1 : 1) * Math.sin(Math.PI * feet[j].p) * 6; };
  const legs = (moveDir: number, dt: number) => {
    for (const f of feet) if (!f.stepping) f.y -= scrollV * dt;
    for (let j = 0; j < 2; j++) {
      const f = feet[j];
      if (f.stepping) {
        f.p += dt / STEP_T;
        f.y = f.from + (f.to - f.from) * ease(f.p) - scrollV * dt * 0; // a stepping foot is in the air
        if (f.p >= 1) { f.stepping = false; f.y = f.to; h.step(); }
        continue;
      }
      const other = feet[1 - j];
      const want = body.y + (moveDir || dir) * STRIDE * 0.45 + (j ? -1 : 1) * STRIDE * 0.12;
      // too far behind (or stretched too far) and the other foot holds: take a step
      const dy = f.y - body.y, reachY = Math.sqrt(Math.max(0, (2 * L) ** 2 - REACH ** 2)) * 0.92;
      if (!other.stepping && (Math.abs(f.y - want) > STRIDE * 0.7 || Math.abs(dy) > reachY)) { f.stepping = true; f.p = 0; f.from = f.y; f.to = want; }
    }
  };
  const fireAttack = () => {
    const e = eyePos(), me = h.anchor(), toMe = Math.atan2(me.y - e.y, me.x - e.x);
    const roll = Math.random(), sp = 1 + (1 - hp) * 0.6;
    if (roll < 0.38) {
      // bouncing orbs: a spread into the arena that rebounds off the walls
      const base = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
      for (let k = 0; k < 6; k++) h.hostile.shot(e.x, e.y, base + (k / 5 - 0.5) * 1.6, 160 * sp, { r: 5, c: ORANGE, sk: 'orb', life: 7, wall: [WALL + 6, W - WALL - 6] });
    } else if (roll < 0.72) {
      for (let v = 0; v < 3; v++) setTimeout(() => { if (!dead) { const p = eyePos(), m = h.anchor(); h.hostile.fan(p.x, p.y, Math.atan2(m.y - p.y, m.x - p.x), 3, 0.3, 230 * sp, { r: 5, c: PINK, sk: 'dart' }); } }, v * 160);
    } else {
      h.hostile.laser({ x: e.x, y: e.y, a: toMe, warn: 0.85, dur: 0.45, w: 13, c: RED, track: false, follow: () => eyePos(), owner: h.owner });
    }
  };
  const api: Mega = {
    kind: 'spider', name: 'SPIDER',
    step(dt, hpFrac) {
      t += dt;
      if (dead) {
        wallK = Math.max(0, wallK - dt / 0.8); scrollV = 0;
        for (const b of bits) { b.vy += 900 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.a += b.va * dt; }
        return;
      }
      hp = hpFrac; st += dt; wallK = Math.min(1, wallK + dt / 0.8);
      const me = h.anchor();
      // the eye never sits still: it trails you with a lag and wanders a little
      const tx = me.x + Math.sin(t * 1.7) * 30, ty = me.y + Math.cos(t * 1.3) * 20;
      look.x += (tx - look.x) * Math.min(1, dt * 4); look.y += (ty - look.y) * Math.min(1, dt * 4);
      let moveDir = 0;
      const walkV = (STRIDE * 0.9) / 1.0; // about a stride per second
      if (state === 'enter') {
        if (wallK < 1) return;
        body.y += dir * walkV * dt; moveDir = dir; scrollV = 0;
        if ((dir > 0 && body.y >= homeY()) || (dir < 0 && body.y <= homeY())) { body.y = homeY(); state = 'walk'; st = 0; }
      } else if (state === 'walk') {
        // walking on the spot while the world scrolls past: the walls carry the feet back
        scrollV = dir * walkV * 0.8; moveDir = dir;
        body.y += (homeY() - body.y) * Math.min(1, dt * 3);
        nextAtk -= dt; nextArea -= dt; nextSwap -= dt;
        if (nextAtk <= 0) { nextAtk = 1.1 + Math.random() * 0.6 - (1 - hp) * 0.4; fireAttack(); }
        if (nextArea <= 0) {
          nextArea = 9 + Math.random() * 3; state = 'area'; st = 0;
          const inward = dir > 0 ? Math.PI / 2 : -Math.PI / 2, span = 1.75, side = Math.random() < 0.5 ? -1 : 1;
          const a0 = inward + side * span / 2, spin = -side * span / 2.6;
          area = { a0, spin, fireAt: 1.4, end: 1.4 + 2.6 };
          const e = eyePos();
          h.hostile.laser({ x: e.x, y: e.y, a: a0, spin, warn: 1.4, dur: 2.6, w: 22, c: RED, track: false, follow: () => eyePos(), owner: h.owner });
        } else if (nextSwap <= 0) { nextSwap = 18 + Math.random() * 6; state = 'leave'; st = 0; }
      } else if (state === 'area') {
        scrollV = 0;
        if (area && st >= area.end + 0.3) { area = null; state = 'walk'; st = 0; }
      } else if (state === 'leave') {
        // walks out through the end of the screen it is near
        scrollV = 0; moveDir = -dir; body.y += -dir * walkV * 1.1 * dt;
        if (body.y < -ER * 5 || body.y > H + ER * 5) { state = 'gone'; st = 0; }
      } else if (state === 'gone') {
        scrollV = 0;
        if (st > 0.8) {
          // reappears at the far end and walks back in; it now walks the other way, so the scroll flips
          dir = -dir; state = 'return'; st = 0;
          body.y = dir > 0 ? -ER * 4 : H + ER * 4;
          feet[0].y = body.y + dir * STRIDE * 0.3; feet[1].y = body.y - dir * STRIDE * 0.3; feet.forEach((f) => { f.stepping = false; });
        }
      } else if (state === 'return') {
        scrollV = 0; moveDir = dir; body.y += dir * walkV * 1.1 * dt;
        if ((dir > 0 && body.y >= homeY()) || (dir < 0 && body.y <= homeY())) { body.y = homeY(); state = 'walk'; st = 0; }
      }
      scroll += scrollV * dt;
      legs(moveDir, dt);
    },
    drawUnder(g) {
      if (wallK <= 0) return;
      if (!pat) pat = g.createPattern(tile, 'repeat');
      const w = WALL * ease(wallK);
      g.save();
      g.fillStyle = pat!;
      for (const [x0, x1] of [[0, w], [W - w, W]] as [number, number][]) {
        g.save(); g.translate(0, -scroll); g.fillRect(x0, scroll, x1 - x0, H); g.restore();
      }
      // a dark inner edge, so the walls read as solid
      g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(Math.round(w) - 4, 0, 4, H); g.fillRect(Math.round(W - w), 0, 4, H);
      g.restore();
    },
    draw(g) {
      const e = eyePos();
      if (dead) {
        for (const b of bits) {
          g.save(); g.translate(b.x, b.y); g.rotate(b.a);
          const kx = b.side * L * 0.9, ky = -L * 0.5;
          pline(g, 0, 0, kx, ky, 9, '#3a3c42'); pline(g, kx, ky, b.side * L * 1.6, ky + L * 0.4, 7, '#3a3c42');
          pline(g, 0, 0, kx, ky, 4, '#7d7f86'); pline(g, kx, ky, b.side * L * 1.6, ky + L * 0.4, 3, '#7d7f86');
          g.restore();
        }
        return;
      }
      if (state === 'gone') return;
      // legs: two-bone IK from the hips to the feet on the walls, knees bent outward and up
      for (let j = 0; j < 2; j++) {
        const side = j ? 1 : -1, f = feet[j];
        const lift = f.stepping ? Math.sin(Math.PI * f.p) : 0;
        const hx = e.x + side * HIP, hy = e.y - 4, fx = footX(j) - side * lift * 18, fy = f.y;
        const dx = fx - hx, dy = fy - hy, d = Math.min(Math.hypot(dx, dy), L * 1.98), a = Math.atan2(dy, dx), k = Math.sqrt(Math.max(0, L * L - (d * d) / 4));
        const mx = hx + Math.cos(a) * d / 2, my = hy + Math.sin(a) * d / 2;
        // the knee bends to the outside-top of the hip→foot line
        const kx = mx - Math.sin(a) * k * -side, ky = my + Math.cos(a) * k * -side;
        const ex = hx + Math.cos(a) * d, ey = hy + Math.sin(a) * d;
        pline(g, hx, hy, kx, ky, 18, rgba(DARK)); pline(g, kx, ky, ex, ey, 13, rgba(DARK));
        pline(g, hx, hy, kx, ky, 9, rgba(RIM)); pline(g, kx, ky, ex, ey, 6, rgba(RIM));
        pline(g, hx, hy - 3, kx, ky - 3, 3, rgba(PINK, 0.55)); // a highlight along the top
        disc(g, kx, ky, 9, rgba(DARK)); disc(g, kx, ky, 6, rgba(RED));
        pline(g, ex - side * 10, ey, ex + side * 2, ey, 4, rgba(PINK)); // the claw gripping the wall
      }
      // the area laser: the eye turns with the beam
      let lx = look.x, ly = look.y, charge = 0;
      if (area) {
        const s = st;
        const a = s < area.fireAt ? area.a0 : area.a0 + area.spin * Math.min(area.end - area.fireAt, s - area.fireAt);
        lx = e.x + Math.cos(a) * 200; ly = e.y + Math.sin(a) * 200;
        if (s < area.fireAt) charge = s / area.fireAt;
      }
      if (charge) { g.strokeStyle = rgba(ORANGE, 0.4 + 0.5 * charge); g.lineWidth = 4; g.beginPath(); g.arc(e.x, e.y, ER + 10 + Math.sin(t * 30) * 2, 0, Math.PI * 2); g.stroke(); }
      eye(g, e.x, e.y, ER, (t * 0.37) % 1 > 0.97 ? 0.1 : 1, lx, ly, RED, area ? 1 : 0.4);
    },
    parts() { if (dead || state === 'gone') return []; const e = eyePos(); return [{ x: e.x, y: e.y, r: ER }]; },
    core() { return eyePos(); },
    die() {
      dead = true; deadAt = t;
      const e = eyePos();
      h.burst(e.x, e.y, ER * 4, [255, 255, 255], 40); h.burst(e.x, e.y, ER * 3, RED, 30); h.shake();
      // the legs pop off, go grey and fall (no hitbox)
      bits = [-1, 1].map((side) => ({ x: e.x + side * HIP, y: e.y, vx: side * (120 + Math.random() * 80), vy: -260 - Math.random() * 120, a: 0, va: side * (2 + Math.random() * 2), side }));
    },
    done() { return dead && t - deadAt > 2.2; },
    walls() { return dead ? WALL * ease(wallK) : WALL * ease(wallK); },
    push() { return dead || state === 'enter' ? 0 : -scrollV * 0.7; },
  };
  return api;
}
