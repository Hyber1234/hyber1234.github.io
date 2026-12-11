/**
 * The player's weapons in survival mode and the XP orbs: everything that moves on its own and
 * hurts logos. survival.ts owns the logos, scoring and effects; it hands this module a `Host`
 * (targets, the cursor position, how to apply a hit or a blast) and a `Stats` object
 * (game/upgrades.ts) that is recomputed whenever an upgrade is taken.
 *
 * Everything here is plain arrays + canvas squares (pixel style), stepped once per frame with
 * swept collision checks, so fast bullets never skip a target at any frame rate.
 */
import type Matter from 'matter-js';
import type { Stats } from './upgrades';

type RGB = [number, number, number];
export interface Target { body: Matter.Body; w: number; boss: boolean }
export interface HitOpts { crit: boolean; x: number; y: number; dirx: number; diry: number; push: number }
export interface Host {
  targets(): Target[];
  alive(t: Target): boolean;
  anchor(): { x: number; y: number };
  size(): { w: number; h: number };
  hit(t: Target, dmg: number, o: HitOpts): void;
  /** area damage + its explosion look */
  blast(x: number, y: number, r: number, dmg: number, color: RGB, push: number): void;
  frost(x: number, y: number, r: number, slow: number, dur: number): void;
  collectXP(n: number): void;
  frenzy(): boolean;
  /** a target every weapon goes for first when it's in range (the Warden) */
  priority(): Target | null;
  /** standing in a power-up: no attacks at all (shots already flying carry on) */
  disarmed(): boolean;
  spark(x: number, y: number, color: RGB, n: number): void;
  sound: { shoot(): void; zap(): void; pickup(): void };
}

type Bullet = {
  x: number; y: number; vx: number; vy: number; dmg: number; r: number; left: number;
  pierce: number; bounces: number; hits: number[]; explosive: boolean; giant: boolean; split: boolean;
  color: RGB; noCrit?: boolean;
};
type Missile = { x: number; y: number; vx: number; vy: number; t: Target | null; life: number; dmg: number; r: number };
type Bolt = { pts: number[]; age: number };
type Beam = { x: number; y: number; dx: number; dy: number; age: number; dmg: number; hits: Set<number> };
type Mine = { x: number; y: number; arm: number; until: number; dmg: number; r: number };
type Orb = { x: number; y: number; vx: number; vy: number; n: number; age: number };
type Nova = { x: number; y: number; r: number; age: number };

const WHITE: RGB = [255, 255, 255];
const ORANGE: RGB = [255, 150, 40];
const YELLOW: RGB = [255, 216, 74];
const CYAN: RGB = [80, 236, 255];
const LIGHT: RGB = [170, 240, 255];
const MAGENTA: RGB = [255, 95, 210];
const MAX_BULLETS = 450;
const MAX_ORBS = 260;
const col = (c: RGB, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

export function createArsenal(host: Host) {
  let s: Stats;
  let now = 0; // seconds of game time
  let bullets: Bullet[] = [];
  let missiles: Missile[] = [];
  let bolts: Bolt[] = [];
  let beams: Beam[] = [];
  let mines: Mine[] = [];
  let orbs: Orb[] = [];
  let novas: Nova[] = [];
  const t = { fire: 0, homing: 0, chain: 0, drone: 0, spiral: 0, laser: 0, mines: 0, frost: 0, thunder: 0 };
  let shots = 0, droneShots = 0, dbgHits = 0;
  let orbitA = 0, sawA = 0, droneA = 0;
  const orbitHit = new Map<number, number>();
  const sawHit = new Map<number, number>();

  const dist2 = (ax: number, ay: number, bx: number, by: number) => (ax - bx) ** 2 + (ay - by) ** 2;
  const nearest = (x: number, y: number, range: number, skip?: (t: Target) => boolean) => {
    let best: Target | null = null, bd = range * range;
    for (const tg of host.targets()) {
      if (skip?.(tg)) continue;
      const d = dist2(x, y, tg.body.position.x, tg.body.position.y);
      if (d < bd) { bd = d; best = tg; }
    }
    return best;
  };
  /** the angle to fire at so a bullet of `speed` px/s meets a moving target (logos drift, so
   *  aiming at where they are now would miss most of the time) */
  /** the priority target if it's within range, else the nearest one */
  const pick = (x: number, y: number, range: number) => {
    const p = host.priority();
    if (p && host.alive(p) && dist2(x, y, p.body.position.x, p.body.position.y) <= range * range) return p;
    return nearest(x, y, range);
  };
  const leadAngle = (x: number, y: number, tg: Target, speed: number) => {
    const v = tg.body.velocity; // px per 60 Hz step
    let px = tg.body.position.x, py = tg.body.position.y;
    for (let k = 0; k < 2; k++) {
      const tt = Math.hypot(px - x, py - y) / speed; // s
      px = tg.body.position.x + v.x * 60 * tt;
      py = tg.body.position.y + v.y * 60 * tt;
    }
    return Math.atan2(py - y, px - x);
  };
  const rollHit = (tg: Target, dmg: number, x: number, y: number, dirx: number, diry: number, push: number, canCrit = true) => {
    dbgHits++;
    const crit = canCrit && Math.random() < s.crit;
    host.hit(tg, crit ? dmg * s.critMult : dmg, { crit, x, y, dirx, diry, push });
    if (crit && s.thunder && now >= t.thunder) { t.thunder = now + 0.25; chain(x, y, tg); }
    return crit;
  };

  /* ---------------------------------------------------------------- bullets */
  const shoot = (x: number, y: number, a: number, o: Partial<Bullet> = {}) => {
    if (bullets.length >= MAX_BULLETS) return;
    const sp = s.bulletSpeed;
    bullets.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, dmg: s.bulletDmg, r: s.bulletSize / 2, left: s.range,
      pierce: s.pierce, bounces: s.bounces, hits: [], explosive: host.frenzy() || Math.random() < s.explosiveChance,
      giant: false, split: s.split, color: WHITE, ...o,
    });
  };
  const fireBlaster = () => {
    const a0 = host.anchor();
    const tg = pick(a0.x, a0.y, s.range);
    if (!tg) return false;
    const a = leadAngle(a0.x, a0.y, tg, s.bulletSpeed);
    const n = s.bullets;
    for (let i = 0; i < n; i++) shoot(a0.x, a0.y, a + (i - (n - 1) / 2) * s.spread);
    for (let i = 0; i < s.back; i++) shoot(a0.x, a0.y, a + Math.PI + (s.back > 1 ? (i - 0.5) * 0.28 : 0));
    shots++;
    if (s.overcharge && shots % 10 === 0) {
      shoot(a0.x, a0.y, a, { giant: true, r: s.bulletSize * 2.5, dmg: s.bulletDmg * 4, pierce: 99, bounces: 0, explosive: true, split: false, color: YELLOW });
    }
    host.sound.shoot();
    return true;
  };
  const explodeBullet = (b: Bullet, x: number, y: number) => {
    const r = b.giant ? 110 : s.explosiveR || 60;
    const dmg = b.dmg * (b.giant ? 0.8 : 0.35);
    host.blast(x, y, r, dmg, b.giant ? YELLOW : ORANGE, b.giant ? 3 : 1.2);
    if (s.cluster) {
      for (let k = 0; k < 3; k++) {
        const a = Math.random() * Math.PI * 2, d = r * (0.6 + Math.random() * 0.5);
        host.blast(x + Math.cos(a) * d, y + Math.sin(a) * d, r * 0.6, dmg * 0.5, YELLOW, 0.8);
      }
    }
  };
  const stepBullets = (dt: number) => {
    const all = host.targets();
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      let remain = Math.hypot(b.vx, b.vy) * dt;
      let dead = false;
      // up to a few hits per frame (piercing / bouncing through a crowd)
      for (let guard = 0; guard < 5 && remain > 0 && !dead; guard++) {
        const sp = Math.hypot(b.vx, b.vy) || 1;
        const ux = b.vx / sp, uy = b.vy / sp;
        let hitT: Target | null = null, hitD = remain;
        for (const tg of all) {
          if (b.hits.includes(tg.body.id)) continue;
          const cx = tg.body.position.x - b.x, cy = tg.body.position.y - b.y;
          const R = tg.w * 0.5 + b.r;
          const along = cx * ux + cy * uy;
          if (along < -R || along - R > hitD) continue;
          const perp2 = cx * cx + cy * cy - along * along;
          if (perp2 > R * R) continue;
          const d = Math.max(0, along - Math.sqrt(R * R - perp2));
          if (d < hitD) { hitD = d; hitT = tg; }
        }
        b.x += ux * hitD; b.y += uy * hitD; remain -= hitD; b.left -= hitD;
        if (!hitT) break;
        b.hits.push(hitT.body.id);
        rollHit(hitT, b.dmg, b.x, b.y, ux, uy, b.giant ? 2.5 : 0.6, !b.noCrit);
        if (b.explosive) explodeBullet(b, b.x, b.y);
        if (b.split) {
          b.split = false;
          const a = Math.atan2(b.vy, b.vx);
          for (const da of [-0.45, 0.45]) {
            if (bullets.length >= MAX_BULLETS) break;
            bullets.push({ ...b, hits: [...b.hits], vx: Math.cos(a + da) * sp, vy: Math.sin(a + da) * sp, dmg: b.dmg * 0.4, r: Math.max(1.5, b.r * 0.7), pierce: 0, bounces: 0, split: false, explosive: false, giant: false, left: Math.min(b.left, 350) });
          }
        }
        if (b.pierce > 0) { b.pierce--; b.dmg *= s.pierceFalloff; continue; }
        if (b.bounces > 0) {
          const nx = nearest(b.x, b.y, 250, (tg) => b.hits.includes(tg.body.id));
          if (nx) {
            b.bounces--;
            const a = Math.atan2(nx.body.position.y - b.y, nx.body.position.x - b.x);
            b.vx = Math.cos(a) * sp; b.vy = Math.sin(a) * sp;
            b.left = Math.max(b.left, 300);
            continue;
          }
        }
        dead = true;
      }
      if (!dead && remain > 0) { b.x += (b.vx / (Math.hypot(b.vx, b.vy) || 1)) * remain; b.y += (b.vy / (Math.hypot(b.vx, b.vy) || 1)) * remain; b.left -= remain; }
      const { w, h } = host.size();
      if (dead || b.left <= 0 || b.x < -60 || b.y < -60 || b.x > w + 60 || b.y > h + 60) bullets.splice(i, 1);
    }
  };

  /* ---------------------------------------------------------------- missiles */
  const launch = (x: number, y: number, dmg: number, r: number) => {
    const a = Math.random() * Math.PI * 2;
    missiles.push({ x, y, vx: Math.cos(a) * 160, vy: Math.sin(a) * 160, t: null, life: 3.5, dmg, r });
  };
  const stepMissiles = (dt: number) => {
    for (let i = missiles.length - 1; i >= 0; i--) {
      const m = missiles[i];
      m.life -= dt;
      if (!m.t || !host.alive(m.t)) m.t = pick(m.x, m.y, 900);
      let sp = Math.hypot(m.vx, m.vy);
      sp = Math.min(720, sp + 900 * dt);
      let a = Math.atan2(m.vy, m.vx);
      if (m.t) {
        const want = Math.atan2(m.t.body.position.y - m.y, m.t.body.position.x - m.x);
        let d = want - a;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        a += Math.max(-7 * dt, Math.min(7 * dt, d));
      }
      m.vx = Math.cos(a) * sp; m.vy = Math.sin(a) * sp;
      m.x += m.vx * dt; m.y += m.vy * dt;
      if (Math.random() < 0.7) host.spark(m.x - m.vx * 0.012, m.y - m.vy * 0.012, ORANGE, 1);
      let boom = m.life <= 0;
      if (!boom && m.t && host.alive(m.t)) {
        const R = m.t.w * 0.5 + 5;
        boom = dist2(m.x, m.y, m.t.body.position.x, m.t.body.position.y) < R * R;
      }
      if (boom) { host.blast(m.x, m.y, m.r, m.dmg, ORANGE, 1.5); missiles.splice(i, 1); }
    }
  };

  /* ---------------------------------------------------------------- lightning */
  function chain(x: number, y: number, first?: Target) {
    if (!s.chain && !s.thunder) return;
    const jumps = s.chain?.jumps ?? 3;
    const dmg = s.chain?.dmg ?? 40 * s.dmgMul;
    const seen = new Set<number>();
    const pts = [x, y];
    let cur: Target | null = first ?? pick(x, y, 420);
    let px = x, py = y;
    for (let k = 0; k < jumps && cur; k++) {
      seen.add(cur.body.id);
      const cx = cur.body.position.x, cy = cur.body.position.y;
      // a jagged path between the two points
      const segs = 4;
      for (let j = 1; j <= segs; j++) {
        const f = j / segs;
        const jit = j === segs ? 0 : 14;
        pts.push(px + (cx - px) * f + (Math.random() - 0.5) * jit, py + (cy - py) * f + (Math.random() - 0.5) * jit);
      }
      const d = Math.hypot(cx - px, cy - py) || 1;
      rollHit(cur, dmg * Math.pow(0.9, k), cx, cy, (cx - px) / d, (cy - py) / d, 0.4, false);
      px = cx; py = cy;
      cur = nearest(cx, cy, 220, (tg) => seen.has(tg.body.id));
    }
    if (pts.length > 2) { bolts.push({ pts, age: 0 }); host.sound.zap(); }
  }

  /* ---------------------------------------------------------------- the rest */
  const stepOrbit = (dt: number) => {
    const o = s.orbit;
    if (!o) return;
    orbitA += o.speed * dt;
    const a0 = host.anchor();
    if (host.disarmed()) return;
    for (let k = 0; k < o.n; k++) {
      const a = orbitA + (k / o.n) * Math.PI * 2;
      const x = a0.x + Math.cos(a) * o.r, y = a0.y + Math.sin(a) * o.r;
      for (const tg of host.targets()) {
        const R = tg.w * 0.5 + 7;
        if (dist2(x, y, tg.body.position.x, tg.body.position.y) > R * R) continue;
        const last = orbitHit.get(tg.body.id) ?? -9;
        if (now - last < o.every) continue;
        orbitHit.set(tg.body.id, now);
        rollHit(tg, o.dmg, x, y, -Math.sin(a), Math.cos(a), 0.8);
      }
    }
    if (orbitHit.size > 200) for (const [id, v] of orbitHit) if (now - v > 1) orbitHit.delete(id);
  };
  const stepSaw = (dt: number) => {
    const w = s.saw;
    if (!w) return;
    sawA += 2.2 * dt;
    if (host.disarmed()) return;
    const a0 = host.anchor();
    for (let k = 0; k < w.n; k++) {
      const a = sawA + (k / w.n) * Math.PI * 2;
      const x = a0.x + Math.cos(a) * 150, y = a0.y + Math.sin(a) * 150;
      for (const tg of host.targets()) {
        const R = tg.w * 0.5 + 14;
        if (dist2(x, y, tg.body.position.x, tg.body.position.y) > R * R) continue;
        const last = sawHit.get(tg.body.id) ?? -9;
        if (now - last < 0.4) continue;
        sawHit.set(tg.body.id, now);
        const dx = tg.body.position.x - a0.x, dy = tg.body.position.y - a0.y, d = Math.hypot(dx, dy) || 1;
        rollHit(tg, w.dmg, x, y, dx / d, dy / d, 3);
        host.spark(x, y, WHITE, 3);
      }
    }
    if (sawHit.size > 200) for (const [id, v] of sawHit) if (now - v > 1) sawHit.delete(id);
  };
  const dronePos = (k: number, n: number) => {
    const a0 = host.anchor();
    const a = droneA + (k / n) * Math.PI * 2;
    return { x: a0.x + Math.cos(a) * 62, y: a0.y + Math.sin(a) * 62 * 0.8 };
  };
  const stepDrones = (dt: number) => {
    const d = s.drone;
    if (!d) return;
    droneA += 1.1 * dt;
    if (now < t.drone || host.disarmed()) return;
    t.drone = now + d.every;
    for (let k = 0; k < d.n; k++) {
      const p = dronePos(k, d.n);
      const tg = pick(p.x, p.y, 520);
      if (!tg) continue;
      droneShots++;
      if (d.missiles && droneShots % 3 === 0) { launch(p.x, p.y, (s.homing?.dmg ?? 45 * s.dmgMul) * 0.7, 45); continue; }
      const a = leadAngle(p.x, p.y, tg, s.bulletSpeed);
      shoot(p.x, p.y, a, { dmg: d.dmg, r: 1.6, pierce: 0, bounces: 0, explosive: false, split: false, color: CYAN, left: 520 });
    }
  };
  const stepTimers = () => {
    if (host.disarmed()) return; // timers wait; everything fires as soon as you step out
    const a0 = host.anchor();
    if (s.homing && now >= t.homing) {
      t.homing = now + s.homing.every;
      if (nearest(a0.x, a0.y, 900)) for (let k = 0; k < s.homing.n; k++) launch(a0.x, a0.y, s.homing.dmg, s.homing.r);
    }
    if (s.chain && now >= t.chain) {
      if (nearest(a0.x, a0.y, 420)) { t.chain = now + s.chain.every; chain(a0.x, a0.y); }
    }
    if (s.spiral && now >= t.spiral) {
      t.spiral = now + s.spiral.every;
      const off = Math.random() * Math.PI;
      for (let k = 0; k < s.spiral.n; k++) shoot(a0.x, a0.y, off + (k / s.spiral.n) * Math.PI * 2, { dmg: s.bulletDmg * 0.6, color: LIGHT, left: 520, pierce: 0, bounces: 0, split: false });
    }
    if (s.laser && now >= t.laser) {
      const tg = pick(a0.x, a0.y, 900);
      if (tg) {
        t.laser = now + s.laser.every;
        const a = Math.atan2(tg.body.position.y - a0.y, tg.body.position.x - a0.x);
        beams.push({ x: a0.x, y: a0.y, dx: Math.cos(a), dy: Math.sin(a), age: 0, dmg: s.laser.dmg, hits: new Set() });
        host.sound.zap();
      }
    }
    if (s.mines && now >= t.mines) {
      t.mines = now + s.mines.every;
      if (mines.length >= 6) mines.shift();
      mines.push({ x: a0.x, y: a0.y, arm: now + 0.4, until: now + 8, dmg: s.mines.dmg, r: s.mines.r });
    }
    if (s.frost && now >= t.frost) {
      t.frost = now + s.frost.every;
      host.frost(a0.x, a0.y, s.frost.r, s.frost.slow, s.frost.dur);
      novas.push({ x: a0.x, y: a0.y, r: s.frost.r, age: 0 });
    }
  };
  const stepBeams = (dt: number) => {
    for (let i = beams.length - 1; i >= 0; i--) {
      const b = beams[i];
      b.age += dt;
      if (b.age > 0.5) { beams.splice(i, 1); continue; }
      // the beam follows the cursor while it fires (and stops when you step into a power-up)
      if (host.disarmed()) { beams.splice(i, 1); continue; }
      const a0 = host.anchor();
      b.x = a0.x; b.y = a0.y;
      for (const tg of host.targets()) {
        if (b.hits.has(tg.body.id)) continue;
        const cx = tg.body.position.x - b.x, cy = tg.body.position.y - b.y;
        const along = cx * b.dx + cy * b.dy;
        if (along < 0 || along > 1400) continue;
        if (Math.abs(cx * b.dy - cy * b.dx) > tg.w * 0.5 + 6) continue;
        b.hits.add(tg.body.id);
        rollHit(tg, b.dmg, tg.body.position.x, tg.body.position.y, b.dx, b.dy, 0.8);
      }
    }
  };
  const stepMines = () => {
    for (let i = mines.length - 1; i >= 0; i--) {
      const m = mines[i];
      let go = now >= m.until;
      if (!go && now >= m.arm) {
        for (const tg of host.targets()) {
          const R = tg.w * 0.5 + 26;
          if (dist2(m.x, m.y, tg.body.position.x, tg.body.position.y) < R * R) { go = true; break; }
        }
      }
      if (go) { host.blast(m.x, m.y, m.r, m.dmg, ORANGE, 2); mines.splice(i, 1); }
    }
  };
  const stepOrbs = (dt: number) => {
    const a0 = host.anchor();
    const mr = s.magnet;
    for (let i = orbs.length - 1; i >= 0; i--) {
      const o = orbs[i];
      o.age += dt;
      const dx = a0.x - o.x, dy = a0.y - o.y, d = Math.hypot(dx, dy) || 1;
      if (d < 16) { host.collectXP(o.n + s.xpBonus); host.sound.pickup(); orbs.splice(i, 1); continue; }
      if (s.gravity || d < mr) {
        const pull = (s.gravity ? 1400 : 1900) * dt;
        o.vx += (dx / d) * pull; o.vy += (dy / d) * pull;
        const sp = Math.hypot(o.vx, o.vy), max = s.gravity ? 1300 : 900;
        if (sp > max) { o.vx = (o.vx / sp) * max; o.vy = (o.vy / sp) * max; }
      } else { o.vx *= Math.pow(0.02, dt); o.vy *= Math.pow(0.02, dt); }
      o.x += o.vx * dt; o.y += o.vy * dt;
    }
  };

  /* ---------------------------------------------------------------- drawing */
  const sq = (g: CanvasRenderingContext2D, x: number, y: number, size: number) => {
    const h = size / 2;
    g.fillRect(Math.round(x - h), Math.round(y - h), Math.max(1, Math.round(size)), Math.max(1, Math.round(size)));
  };
  const draw = (g: CanvasRenderingContext2D) => {
    const a0 = host.anchor();
    g.save();
    const off = host.disarmed();
    // XP orbs: little pixel diamonds (green → cyan → purple as they get bigger)
    for (const o of orbs) {
      const c: RGB = o.n >= 10 ? [190, 110, 255] : o.n >= 3 ? CYAN : [70, 240, 140];
      const p = o.n >= 10 ? 3 : o.n >= 3 ? 2.5 : 2;
      const pulse = 0.75 + 0.25 * Math.sin(o.age * 8 + o.x);
      g.fillStyle = col(c, pulse);
      const x = Math.round(o.x), y = Math.round(o.y);
      g.fillRect(x - p, y - 1, p * 2, 2);
      g.fillRect(x - 1, y - p, 2, p * 2);
      g.fillStyle = col(WHITE, 0.8 * pulse);
      g.fillRect(x - 1, y - 1, 1, 1);
    }
    // mines
    for (const m of mines) {
      g.fillStyle = col([60, 66, 76]);
      sq(g, m.x, m.y, 10);
      const blink = now >= m.arm && Math.floor(now * 6) % 2 === 0;
      g.fillStyle = blink ? col([255, 64, 72]) : col([120, 40, 44]);
      sq(g, m.x, m.y, 4);
    }
    // frost novas
    for (const n of novas) {
      const k = Math.min(1, n.age / 0.4);
      g.strokeStyle = col([170, 232, 255], 0.7 * (1 - k));
      g.lineWidth = 3;
      g.beginPath(); g.arc(n.x, n.y, n.r * (0.3 + 0.7 * k), 0, Math.PI * 2); g.stroke();
    }
    // laser beams
    for (const b of beams) {
      const k = b.age / 0.5;
      g.lineCap = 'butt';
      g.strokeStyle = col(MAGENTA, 0.55 * (1 - k));
      g.lineWidth = 12 * (1 - k * 0.5);
      g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(b.x + b.dx * 1400, b.y + b.dy * 1400); g.stroke();
      g.strokeStyle = col(WHITE, 0.9 * (1 - k));
      g.lineWidth = 3;
      g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(b.x + b.dx * 1400, b.y + b.dy * 1400); g.stroke();
    }
    // lightning
    for (const bo of bolts) {
      const k = bo.age / 0.22;
      for (const [w, c, a] of [[5, CYAN, 0.45], [2, WHITE, 0.95]] as [number, RGB, number][]) {
        g.strokeStyle = col(c, a * (1 - k));
        g.lineWidth = w;
        g.lineJoin = 'miter';
        g.beginPath();
        g.moveTo(bo.pts[0], bo.pts[1]);
        for (let i = 2; i < bo.pts.length; i += 2) g.lineTo(bo.pts[i], bo.pts[i + 1]);
        g.stroke();
      }
    }
    if (off) g.globalAlpha = 0.3; // weapons visibly offline
    // saw blades
    if (s.saw) {
      for (let k = 0; k < s.saw.n; k++) {
        const a = sawA + (k / s.saw.n) * Math.PI * 2;
        const x = a0.x + Math.cos(a) * 150, y = a0.y + Math.sin(a) * 150;
        g.save();
        g.translate(Math.round(x), Math.round(y));
        g.rotate(Math.round(now * 18 / (Math.PI / 4)) * (Math.PI / 4)); // spins in 45° pixel steps
        g.fillStyle = col([200, 208, 216]);
        g.fillRect(-12, -4, 24, 8); g.fillRect(-4, -12, 8, 24);
        g.fillRect(-9, -9, 18, 18);
        g.fillStyle = col([90, 100, 112]);
        g.fillRect(-3, -3, 6, 6);
        g.restore();
      }
    }
    // orbit shards
    if (s.orbit) {
      for (let k = 0; k < s.orbit.n; k++) {
        const a = orbitA + (k / s.orbit.n) * Math.PI * 2;
        const x = a0.x + Math.cos(a) * s.orbit.r, y = a0.y + Math.sin(a) * s.orbit.r;
        g.fillStyle = col(CYAN);
        g.fillRect(Math.round(x) - 5, Math.round(y) - 2, 10, 4);
        g.fillRect(Math.round(x) - 2, Math.round(y) - 5, 4, 10);
        g.fillStyle = col(WHITE);
        g.fillRect(Math.round(x) - 1, Math.round(y) - 1, 2, 2);
      }
    }
    // drones
    if (s.drone) {
      for (let k = 0; k < s.drone.n; k++) {
        const p = dronePos(k, s.drone.n);
        const x = Math.round(p.x), y = Math.round(p.y);
        g.fillStyle = col([140, 150, 162]);
        g.fillRect(x - 7, y - 3, 14, 6);
        g.fillRect(x - 9, y - 6, 5, 2); g.fillRect(x + 4, y - 6, 5, 2);
        g.fillStyle = col(CYAN);
        g.fillRect(x - 3, y - 1, 6, 2);
      }
    }
    g.globalAlpha = 1;
    // missiles
    for (const m of missiles) {
      g.fillStyle = col(WHITE);
      sq(g, m.x, m.y, 5);
      g.fillStyle = col(ORANGE);
      sq(g, m.x - m.vx * 0.012, m.y - m.vy * 0.012, 3);
    }
    // bullets: crisp squares with a one-step trail
    for (const b of bullets) {
      const size = Math.max(2, b.r * 2);
      g.fillStyle = col(b.explosive && !b.giant ? ORANGE : b.color, 0.35);
      sq(g, b.x - b.vx * 0.014, b.y - b.vy * 0.014, size * 0.8);
      g.fillStyle = col(b.explosive && !b.giant ? ORANGE : b.color);
      sq(g, b.x, b.y, size);
      if (b.giant) { g.fillStyle = col(WHITE); sq(g, b.x, b.y, size * 0.5); }
    }
    g.restore();
  };

  return {
    setStats(next: Stats) { s = next; },
    reset() {
      bullets = []; missiles = []; bolts = []; beams = []; mines = []; orbs = []; novas = [];
      now = 0; shots = 0; droneShots = 0;
      for (const k in t) t[k as keyof typeof t] = 0;
      t.fire = 0.4; // a breath before the first shot
      orbitHit.clear(); sawHit.clear();
    },
    step(dt: number) {
      now += dt;
      const interval = s.fireInterval * (host.frenzy() ? 0.5 : 1);
      if (now >= t.fire && !host.disarmed()) { if (fireBlaster()) t.fire = now + interval; else t.fire = now + 0.1; }
      stepTimers();
      stepBullets(dt);
      stepMissiles(dt);
      stepOrbit(dt);
      stepSaw(dt);
      stepDrones(dt);
      stepBeams(dt);
      stepMines();
      stepOrbs(dt);
      for (let i = bolts.length - 1; i >= 0; i--) { bolts[i].age += dt; if (bolts[i].age > 0.22) bolts.splice(i, 1); }
      for (let i = novas.length - 1; i >= 0; i--) { novas[i].age += dt; if (novas[i].age > 0.45) novas.splice(i, 1); }
    },
    draw,
    /** XP drops where an enemy died; when there are too many orbs, they merge */
    dropXP(x: number, y: number, n: number) {
      if (n <= 0) return;
      if (orbs.length >= MAX_ORBS) {
        let best = orbs[0], bd = Infinity;
        for (const o of orbs) { const d = dist2(o.x, o.y, x, y); if (d < bd) { bd = d; best = o; } }
        best.n += n;
        return;
      }
      // big drops scatter into a few orbs
      const parts = n >= 20 ? 5 : n >= 5 ? 3 : 1;
      for (let k = 0; k < parts; k++) {
        const a = Math.random() * Math.PI * 2, v = parts > 1 ? 60 + Math.random() * 90 : 20;
        orbs.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, n: Math.round(n / parts) || 1, age: Math.random() });
      }
    },
    counts: () => ({ bullets: bullets.length, missiles: missiles.length, orbs: orbs.length, mines: mines.length, shots, hits: dbgHits }),
    orbTotal: () => orbs.reduce((a, o) => a + o.n, 0),
    /** dev: where the nearest orb is (for the test bot) */
    nearestOrb: (x: number, y: number) => { let b: Orb | null = null, d = Infinity; for (const o of orbs) { const k = dist2(o.x, o.y, x, y); if (k < d) { d = k; b = o; } } return b ? { x: b.x, y: b.y } : null; },
  };
}
export type Arsenal = ReturnType<typeof createArsenal>;
