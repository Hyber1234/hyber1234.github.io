/**
 * The player's weapons in survival mode and the XP orbs: everything that moves on its own and
 * hurts logos. survival.ts owns the logos, scoring and effects; it hands this module a `Host`
 * (targets, the cursor position, how to apply a hit or a blast) and a `Stats` object
 * (game/upgrades.ts) that is recomputed whenever an upgrade is taken.
 *
 * Everything here is plain arrays + canvas squares (pixel style), stepped once per frame with
 * swept collision checks, so fast bullets never skip a target at any frame rate.
 */
import { drawLaser, drawBolt } from './bullets';
import type Matter from 'matter-js';
import { comboColor, COMBO_MAX } from './combo';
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
  /** poison: `total` damage spread over `dur` seconds */
  poison(t: Target, total: number, dur: number): void;
  /** slow one target */
  chill(t: Target, slow: number, dur: number): void;
  /** 0–1 health left */
  hpFrac(t: Target): number;
  slowed(t: Target): boolean;
  /** pull logos within r towards (x, y) (strength per second) */
  pull(x: number, y: number, r: number, k: number, dt: number): void;
  /** shove logos within r away from (x, y) and hurt them */
  shove(x: number, y: number, r: number, dmg: number): void;
  /** a fraction of the current level's XP, straight away */
  bonusXP(frac: number): void;
  /** Combo points */
  rage(): number;
  /** the level's toughness (1 at the start, much more late): ultimates scale with it */
  tough(): number;
  /** add velocity to a target */
  nudge(t: Target, vx: number, vy: number): void;
  /** cursor speed, px/s */
  speed(): number;
  lostLives(): number;
  logoCount(): number;
}

type Bullet = {
  x: number; y: number; vx: number; vy: number; dmg: number; r: number; left: number;
  pierce: number; bounces: number; hits: number[]; explosive: boolean; giant: boolean; split: boolean;
  color: RGB; noCrit?: boolean; seek?: boolean; sharp?: boolean;
};
type Rang = { x: number; y: number; ox: number; oy: number; a: number; age: number; out: number; back: boolean; hitsOut: Set<number>; hitsBack: Set<number>; dmg: number; size: number };
type Meteor = { x: number; y: number; land: number; r: number; dmg: number; born: number };
type Trail = { x: number; y: number; born: number };
type Missile = { x: number; y: number; vx: number; vy: number; t: Target | null; life: number; dmg: number; r: number };
type Bolt = { pts: number[]; age: number };
type Beam = { x: number; y: number; dx: number; dy: number; age: number; dmg: number; hits: Set<number>; arcs: number; tg?: Target | null };
type Mine = { x: number; y: number; arm: number; until: number; dmg: number; r: number };
type Orb = { x: number; y: number; vx: number; vy: number; n: number; age: number; pull?: boolean };
type Nova = { x: number; y: number; r: number; age: number };

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** an arc drawn as pixel squares (keeps the game's pixel look) */
function pixRing(g: CanvasRenderingContext2D, x: number, y: number, r: number, a0: number, span: number, c: [number, number, number], a: number, P = 4) {
  if (span <= 0 || a <= 0) return;
  g.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${Math.min(1, a).toFixed(3)})`;
  const n = Math.max(6, Math.round((r * Math.abs(span)) / (P * 1.1)));
  for (let k = 0; k <= n; k++) { const t = a0 + (span * k) / n; g.fillRect(Math.round((x + Math.cos(t) * r) / P) * P - P / 2, Math.round((y + Math.sin(t) * r) / P) * P - P / 2, P, P); }
}
const WHITE: RGB = [255, 255, 255];
const ORANGE: RGB = [255, 150, 40];
const YELLOW: RGB = [255, 216, 74];
const CYAN: RGB = [80, 236, 255];
const LIGHT: RGB = [170, 240, 255];
const MAGENTA: RGB = [255, 95, 210];
const SENT_C: RGB[] = [MAGENTA, MAGENTA, [255, 160, 220], [255, 150, 60], [120, 245, 255]];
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
  /** embers shed by a player beam that moves or swings (drawn under the beams) */
  let embers: { x: number; y: number; vx: number; vy: number; age: number; life: number; c: RGB; s: number }[] = [];
  const shed = (ox: number, oy: number, oa: number, x: number, y: number, a: number, len: number, w: number, c: RGB, dt: number) => {
    let turn = a - oa; if (turn > Math.PI) turn -= Math.PI * 2; if (turn < -Math.PI) turn += Math.PI * 2;
    const mvx = x - ox, mvy = y - oy, moved = Math.abs(turn) * 400 + Math.hypot(mvx, mvy);
    if (moved < 0.5 || embers.length > 500) return;
    const dx = Math.cos(a), dy = Math.sin(a), n = Math.min(12, Math.round(dt * 60 * Math.min(3, moved / 2) + Math.random()));
    const back = turn !== 0 ? (turn > 0 ? -1 : 1) : ((-dy * mvx + dx * mvy) > 0 ? -1 : 1);
    const { w: W, h: H } = host.size(), reach = Math.min(len, Math.hypot(W, H));
    for (let k = 0; k < n; k++) {
      const d = 20 + Math.random() * reach, nx = -dy * back, ny = dx * back, sp = 20 + Math.random() * 60;
      embers.push({ x: x + dx * d + nx * (w / 2), y: y + dy * d + ny * (w / 2), vx: nx * sp + dx * (Math.random() - 0.5) * 30, vy: ny * sp + dy * (Math.random() - 0.5) * 30, age: 0, life: 0.3 + Math.random() * 0.45, c: Math.random() < 0.3 ? WHITE : c, s: Math.random() < 0.25 ? 3 : 2 });
    }
  };
  let sentPrev: { x: number; y: number; a: number } | null = null;
  let mines: Mine[] = [];
  let orbs: Orb[] = [];
  let novas: Nova[] = [];
  let rangs: Rang[] = [];
  let meteors: Meteor[] = [];
  let trail: Trail[] = [];
  const t = { fire: 0, homing: 0, chain: 0, drone: 0, spiral: 0, laser: 0, mines: 0, frost: 0, thunder: 0, boomerang: 0, scatter: 0, aura: 0, meteor: 0, repulse: 0, vacuum: 0, rod: 0, clock: 0, burn: 0, thorns: 0, horizon: 0, beam: 0 };
  let horizonX = -1, horizonY = -1, horizonA = 0;
  let stillFor = 0, sentCharge = 0, lastAx = 0, lastAy = 0, sentTarget: Target | null = null, auraFlash = 0;
  /** Sentinel: 0 = charging, 1 thin laser → 2 thick → 3 kills explode → 4 pierces to the edge */
  let sentStage = 0, sentPulse = -1, sentStageAt = 0, sentLine: { x2: number; y2: number } | null = null;
  /** Event Horizon: gravity wells dropped by clicking */
  type Well = { x: number; y: number; age: number; dur: number; r: number };
  let wells: Well[] = [];
  /** ultimates keep up with the late game: their damage grows with the level's toughness */
  const ultScale = () => 1 + 0.7 * Math.max(0, host.tough() - 1);
  let trailLastX = -1, trailLastY = -1;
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
  const syn = (id: keyof Stats['syn']) => s.syn[id] ?? 0;
  /** Combo: the damage multiplier (every point of combo adds `per`) */
  const rageMul = () => (s.rage ? 1 + s.rage.per * Math.min(host.rage(), s.rage.max) : 1);
  /** cooldown speed right now: Slipstream while moving fast */
  // fire rate: Slipstream while moving fast, and the Combo ultimate (up to +60 % at a full combo)
  const pace = () => (s.slipstream && host.speed() > 450 ? 1 + s.slipstream : 1) * (s.rage ? 1 + 0.6 * Math.min(host.rage(), s.rage.max) / s.rage.max : 1);
  const rollHit = (tg: Target, dmg: number, x: number, y: number, dirx: number, diry: number, push: number, canCrit = true) => {
    dbgHits++;
    const frac = host.hpFrac(tg);
    let d = dmg * rageMul() * s.extraDmg;
    if (s.executioner && frac < 0.5) d *= 1 + s.executioner;
    if (s.berserk) d *= 1 + s.berserk * host.lostLives();
    const rite = !!syn('rite') && frac < 0.35 + 0.05 * syn('rite');
    const crit = canCrit && (rite || Math.random() < s.crit);
    let mult = s.critMult;
    const cryo = crit && !!syn('cryo') && host.slowed(tg);
    if (cryo) mult *= 1.3 + 0.1 * syn('cryo');
    const total = crit ? d * mult : d;
    host.hit(tg, total, { crit, x, y, dirx, diry, push });
    if (s.venom) host.poison(tg, total * s.venom * s.poisonMul, 3);
    if (crit && s.shrapnel) host.blast(x, y, s.shrapnel.r, total * 0.3, YELLOW, 0.4);
    if (cryo) host.blast(x, y, 45, total * 0.35, LIGHT, 0.6);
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
      giant: false, split: s.split, color: WHITE, seek: s.seeker > 0, ...o,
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
    // Bullet Hell: every 6th volley adds a full ring
    if (syn('bullethell') && shots % 6 === 0) {
      const n = 6 + 2 * syn('bullethell'), off = Math.random() * Math.PI;
      for (let k = 0; k < n; k++) shoot(a0.x, a0.y, off + (k / n) * Math.PI * 2, { dmg: s.bulletDmg * 0.6, color: YELLOW, left: 480, split: false, seek: false });
    }
    if (s.overcharge && shots % 10 === 0) {
      shoot(a0.x, a0.y, a, { giant: true, r: s.bulletSize * 2.5, dmg: s.bulletDmg * 4, pierce: 99, bounces: 0, explosive: true, split: false, color: YELLOW });
    }
    host.sound.shoot();
    return true;
  };
  const explodeBullet = (b: Bullet, x: number, y: number) => {
    const r = (b.giant ? 110 : s.explosiveR || 60) * s.blastMul;
    const dmg = b.dmg * (b.giant ? 0.8 : 0.35) * s.blastDmgMul;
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
      if (b.seek && s.seeker) {
        const tg = nearest(b.x, b.y, 320, (q) => b.hits.includes(q.body.id));
        if (tg) {
          const a = Math.atan2(b.vy, b.vx), want = Math.atan2(tg.body.position.y - b.y, tg.body.position.x - b.x);
          let da = want - a; da = Math.atan2(Math.sin(da), Math.cos(da));
          const na = a + Math.max(-s.seeker * dt, Math.min(s.seeker * dt, da)), sp0 = Math.hypot(b.vx, b.vy);
          b.vx = Math.cos(na) * sp0; b.vy = Math.sin(na) * sp0;
        }
      }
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
        const wasCrit = rollHit(hitT, b.dmg, b.x, b.y, ux, uy, b.giant ? 2.5 : 0.6, !b.noCrit);
        if (wasCrit && syn('sharpshooter') && !b.sharp) { b.sharp = true; b.pierce++; }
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
  function chain(x: number, y: number, first?: Target, force = false) {
    if (!s.chain && !s.thunder && !force) return;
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
        if (o.chill) host.chill(tg, 0.3, 1.2);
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
    t.drone = now + d.every / pace();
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
    const P = pace();
    // Clockwork: every few seconds every weapon is ready again at once
    if (syn('clockwork') && now >= t.clock) {
      t.clock = now + Math.max(6, 12 - syn('clockwork'));
      for (const k of ['homing', 'chain', 'spiral', 'laser', 'mines', 'frost', 'boomerang', 'scatter', 'meteor', 'repulse'] as const) t[k] = Math.min(t[k], now);
      novas.push({ x: a0.x, y: a0.y, r: 60, age: 0 });
    }
    if (s.homing && now >= t.homing) {
      t.homing = now + s.homing.every / P;
      if (nearest(a0.x, a0.y, 900)) for (let k = 0; k < s.homing.n; k++) launch(a0.x, a0.y, s.homing.dmg, s.homing.r * s.blastMul);
    }
    if (s.chain && now >= t.chain) {
      if (nearest(a0.x, a0.y, 420)) { t.chain = now + s.chain.every / P; chain(a0.x, a0.y); }
    }
    if (s.rod && now >= t.rod) {
      if (nearest(a0.x, a0.y, 420)) { t.rod = now + s.rod.every / P; chain(a0.x, a0.y, undefined, true); }
    }
    if (s.spiral && now >= t.spiral) {
      t.spiral = now + s.spiral.every / P;
      const off = Math.random() * Math.PI;
      for (let k = 0; k < s.spiral.n; k++) shoot(a0.x, a0.y, off + (k / s.spiral.n) * Math.PI * 2, { dmg: s.bulletDmg * 0.6, color: LIGHT, left: 520, pierce: 0, bounces: 0, split: false, seek: false });
    }
    if (s.laser && now >= t.laser) {
      const tg = pick(a0.x, a0.y, 900);
      if (tg) {
        t.laser = now + s.laser.every / P;
        const a = Math.atan2(tg.body.position.y - a0.y, tg.body.position.x - a0.x);
        beams.push({ x: a0.x, y: a0.y, dx: Math.cos(a), dy: Math.sin(a), age: 0, dmg: s.laser.dmg, hits: new Set(), arcs: 0, tg });
        host.sound.zap();
      }
    }
    if (s.mines && now >= t.mines) {
      t.mines = now + s.mines.every / P;
      if (mines.length >= 6) mines.shift();
      mines.push({ x: a0.x, y: a0.y, arm: now + 0.4, until: now + 8, dmg: s.mines.dmg, r: s.mines.r * s.blastMul });
    }
    if (s.frost && now >= t.frost) {
      t.frost = now + s.frost.every / P;
      host.frost(a0.x, a0.y, s.frost.r, s.frost.slow, s.frost.dur);
      novas.push({ x: a0.x, y: a0.y, r: s.frost.r, age: 0 });
    }
    if (s.boomerang && now >= t.boomerang) {
      const tg = pick(a0.x, a0.y, s.boomerang.range + 120);
      if (tg) {
        t.boomerang = now + s.boomerang.every / P;
        const base = Math.atan2(tg.body.position.y - a0.y, tg.body.position.x - a0.x);
        for (let k = 0; k < s.boomerang.n; k++) {
          const a = base + (k - (s.boomerang.n - 1) / 2) * 0.5;
          rangs.push({ x: a0.x, y: a0.y, ox: a0.x, oy: a0.y, a, age: 0, out: s.boomerang.range, back: false, hitsOut: new Set(), hitsBack: new Set(), dmg: s.boomerang.dmg, size: s.boomerang.size });
        }
      }
    }
    if (s.scatter && now >= t.scatter) {
      const tg = pick(a0.x, a0.y, 380);
      if (tg) {
        t.scatter = now + s.scatter.every / P;
        const a = leadAngle(a0.x, a0.y, tg, 1000);
        for (let k = 0; k < s.scatter.n; k++) {
          const da = (k / (s.scatter.n - 1) - 0.5) * 0.75 + (Math.random() - 0.5) * 0.06;
          shoot(a0.x, a0.y, a + da, { dmg: s.scatter.dmg, r: 2.2, left: 380, vx: Math.cos(a + da) * 1000, vy: Math.sin(a + da) * 1000, pierce: 0, bounces: 0, split: false, explosive: false, color: ORANGE, seek: false });
        }
        host.sound.shoot();
      }
    }
    if (s.aura && now >= t.aura) {
      t.aura = now + s.aura.every;
      let any = false;
      for (const tg of host.targets()) {
        const R = s.aura.r + tg.w * 0.45;
        if (dist2(a0.x, a0.y, tg.body.position.x, tg.body.position.y) > R * R) continue;
        any = true;
        rollHit(tg, s.aura.dmg, tg.body.position.x, tg.body.position.y, 0, 0, 0);
        if (s.aura.poison) host.poison(tg, s.aura.dmg * 0.8, 3);
        if (s.aura.slow) host.chill(tg, s.aura.slow, 0.7);
      }
      if (any) auraFlash = 1;
    }
    if (s.meteor && now >= t.meteor) {
      const ts = host.targets();
      if (ts.length) {
        t.meteor = now + s.meteor.every / P;
        for (let k = 0; k < s.meteor.n; k++) {
          const tg = ts[Math.floor(Math.random() * ts.length)];
          const v = tg.body.velocity;
          meteors.push({ x: tg.body.position.x + v.x * 36, y: tg.body.position.y + v.y * 36, land: now + 0.6 + k * 0.12, r: s.meteor.r * s.blastMul, dmg: s.meteor.dmg, born: now });
        }
      }
    }
    if (s.repulse && now >= t.repulse) {
      t.repulse = now + s.repulse.every / P;
      host.shove(a0.x, a0.y, s.repulse.r, s.repulse.dmg);
      novas.push({ x: a0.x, y: a0.y, r: s.repulse.r, age: 0 });
    }
    if (s.vacuum && now >= t.vacuum) {
      t.vacuum = now + s.vacuum.every;
      for (const o of orbs) o.pull = true;
      if (syn('hoard')) host.bonusXP(0.06 + 0.02 * syn('hoard'));
      novas.push({ x: a0.x, y: a0.y, r: 240, age: 0 });
    }
  };
  /* boomerangs: out along a straight line (slowing), then back to wherever the cursor is now */
  const stepRangs = (dt: number) => {
    const a0 = host.anchor();
    for (let i = rangs.length - 1; i >= 0; i--) {
      const r = rangs[i];
      r.age += dt;
      if (!r.back) {
        const f = Math.min(1, r.age / 0.45);
        const d = r.out * (1 - (1 - f) * (1 - f));
        r.x = r.ox + Math.cos(r.a) * d; r.y = r.oy + Math.sin(r.a) * d;
        if (f >= 1) r.back = true;
      } else {
        const dx = a0.x - r.x, dy = a0.y - r.y, d = Math.hypot(dx, dy) || 1;
        const sp = 760 * dt;
        if (d < sp + 14) { rangs.splice(i, 1); continue; }
        r.x += (dx / d) * sp; r.y += (dy / d) * sp;
      }
      const hits = r.back ? r.hitsBack : r.hitsOut;
      for (const tg of host.targets()) {
        if (hits.has(tg.body.id)) continue;
        const R = tg.w * 0.5 + 12 * r.size;
        if (dist2(r.x, r.y, tg.body.position.x, tg.body.position.y) > R * R) continue;
        hits.add(tg.body.id);
        const dx = tg.body.position.x - r.x, dy = tg.body.position.y - r.y, d = Math.hypot(dx, dy) || 1;
        rollHit(tg, r.dmg, r.x, r.y, dx / d, dy / d, 1);
      }
    }
  };
  const stepMeteors = () => {
    for (let i = meteors.length - 1; i >= 0; i--) {
      const m = meteors[i];
      if (now < m.land) continue;
      host.blast(m.x, m.y, m.r, m.dmg, ORANGE, 2);
      meteors.splice(i, 1);
    }
  };
  /* Afterburner: the cursor's path burns for a while */
  const stepTrail = (dt: number) => {
    const a0 = host.anchor();
    if (s.afterburner && !host.disarmed()) {
      if (trailLastX < 0 || Math.hypot(a0.x - trailLastX, a0.y - trailLastY) > 14) {
        trail.push({ x: a0.x, y: a0.y, born: now });
        trailLastX = a0.x; trailLastY = a0.y;
        if (trail.length > 90) trail.shift();
      }
    }
    while (trail.length && now - trail[0].born > (s.afterburner?.life ?? 0)) trail.shift();
    if (!s.afterburner || !trail.length || now < t.burn || host.disarmed()) return;
    t.burn = now + 0.2;
    const dmg = s.afterburner.dps * 0.2;
    for (const tg of host.targets()) {
      const R = tg.w * 0.5 + 16;
      for (let k = 0; k < trail.length; k += 1) {
        if (dist2(trail[k].x, trail[k].y, tg.body.position.x, tg.body.position.y) < R * R) { rollHit(tg, dmg, tg.body.position.x, tg.body.position.y, 0, 0, 0, false); break; }
      }
    }
    void dt;
  };
  /* Thorns: whatever touches the cursor gets hurt */
  const stepThorns = () => {
    if (!s.thorns || now < t.thorns || host.disarmed()) return;
    t.thorns = now + 0.25;
    const a0 = host.anchor();
    for (const tg of host.targets()) {
      const R = tg.w * 0.5 + s.thorns.r;
      if (dist2(a0.x, a0.y, tg.body.position.x, tg.body.position.y) < R * R) { rollHit(tg, s.thorns.dps * 0.25, a0.x, a0.y, 0, 0, 1.2, false); host.spark(tg.body.position.x, tg.body.position.y, WHITE, 2); }
    }
  };
  /* ---------------------------------------------------------------- ultimates */
  const stepHorizon = (dt: number) => {
    const h = s.horizon;
    if (!h) return;
    const a0 = host.anchor();
    if (horizonX < 0) { horizonX = a0.x; horizonY = a0.y; }
    const k = 1 - Math.exp(-dt * 5);
    horizonX = a0.x; horizonY = a0.y; // pinned to the cursor (no lag)
    horizonA += dt * 2.4;
    if (host.disarmed()) return;
    host.pull(horizonX, horizonY, h.r * 2.6, h.pull, dt);
    // gravity wells: everything inside is dragged towards the black hole (and hurt on the way)
    for (let i = wells.length - 1; i >= 0; i--) {
      const w = wells[i];
      w.age += dt;
      if (w.age >= w.dur) { wells.splice(i, 1); host.spark(w.x, w.y, [176, 102, 255], 10); continue; }
      for (const tg of host.targets()) {
        const p = tg.body.position;
        if (dist2(w.x, w.y, p.x, p.y) > (w.r + tg.w * 0.4) ** 2) continue;
        const dx = horizonX - p.x, dy = horizonY - p.y, d = Math.hypot(dx, dy) || 1;
        const f = (tg.boss ? 0.25 : 1) * 26 * h.pull * dt;
        host.nudge(tg, (dx / d) * f, (dy / d) * f);
      }
    }
    if (now < t.horizon) return;
    t.horizon = now + 0.2;
    const dps = h.dps * ultScale();
    for (const tg of host.targets()) {
      const R = h.r + tg.w * 0.4;
      if (dist2(horizonX, horizonY, tg.body.position.x, tg.body.position.y) < R * R) rollHit(tg, dps * 0.2, horizonX, horizonY, 0, 0, 0);
      else for (const w of wells) if (dist2(w.x, w.y, tg.body.position.x, tg.body.position.y) < (w.r + tg.w * 0.4) ** 2) { rollHit(tg, dps * 0.2 * 0.35, w.x, w.y, 0, 0, 0, false); break; }
    }
  };
  const strongest = (x: number, y: number) => {
    const p = host.priority();
    if (p && host.alive(p)) return p;
    let best: Target | null = null, bw = 0;
    for (const tg of host.targets()) {
      if (dist2(x, y, tg.body.position.x, tg.body.position.y) > 1000 * 1000) continue;
      const w = tg.boss ? 1e6 : tg.w * host.hpFrac(tg) + tg.w;
      if (w > bw) { bw = w; best = tg; }
    }
    return best;
  };
  const stepSentinel = (dt: number) => {
    const st = s.sentinel;
    const a0 = host.anchor();
    const moved = Math.hypot(a0.x - lastAx, a0.y - lastAy);
    lastAx = a0.x; lastAy = a0.y;
    if (!st) return;
    // "still" = less than ~90 px/s of drift (hands are never perfectly still)
    // any real movement drops the laser back to the start (stand still to be rewarded)
    if (moved < Math.max(1.5, 90 * dt)) stillFor += dt; else { stillFor = 0; sentCharge = 0; if (sentStage) sentReset(); }
    if (host.disarmed()) { sentCharge = 0; sentTarget = null; sentLine = null; return; }
    if (stillFor > 0.12) sentCharge = Math.min(1, sentCharge + dt / st.charge);
    if (sentCharge < 1) { sentTarget = null; sentLine = null; return; }
    // stages: 1 the moment it's charged, then 2 / 3 / 4 the longer you hold still
    const T = st.stageTimes, held = stillFor - st.charge;
    const want = held >= T[2] ? 4 : held >= T[1] ? 3 : held >= T[0] ? 2 : 1;
    if (want > sentStage) { sentStage = want; sentPulse = now; sentStageAt = now; if (want > 1) host.sound.zap(); }
    if (!sentTarget || !host.alive(sentTarget)) sentTarget = strongest(a0.x, a0.y);
    if (!sentTarget) { sentLine = null; return; }
    const p = sentTarget.body.position, d = Math.hypot(p.x - a0.x, p.y - a0.y) || 1;
    const dx = (p.x - a0.x) / d, dy = (p.y - a0.y) / d;
    const { w: W } = host.size(), len = sentStage >= 4 ? Math.hypot(W, host.size().h) * 1.3 : d;
    sentLine = { x2: a0.x + dx * len, y2: a0.y + dy * len };
    { const sa = Math.atan2(dy, dx); if (sentPrev) shed(sentPrev.x, sentPrev.y, sentPrev.a, a0.x, a0.y, sa, len, sentWidth(), SENT_C[sentStage], 1 / 60); sentPrev = { x: a0.x, y: a0.y, a: sa }; }
    if (now < t.beam) return;
    t.beam = now + 0.1;
    const mul = [0, 1, 2.2, 3.6, 5.2][sentStage] * ultScale(), width = sentWidth();
    const hitOne = (tg: Target, dmg: number) => {
      rollHit(tg, dmg, tg.body.position.x, tg.body.position.y, dx, dy, 0.3);
      // stage 3+: kills burst into an explosion
      if (sentStage >= 3 && !host.alive(tg)) host.blast(tg.body.position.x, tg.body.position.y, 70 + tg.w * 0.6, st.dps * 0.5 * ultScale(), [255, 150, 60], 3);
    };
    hitOne(sentTarget, st.dps * 0.1 * mul);
    // the beam scorches whatever else is on the line; stage 4 pierces at full strength to the edge
    for (const tg of host.targets()) {
      if (tg === sentTarget) continue;
      const cx = tg.body.position.x - a0.x, cy = tg.body.position.y - a0.y, along = cx * dx + cy * dy;
      if (along < 0 || along > len) continue;
      if (Math.abs(cx * dy - cy * dx) > tg.w * 0.5 + width / 2) continue;
      hitOne(tg, st.dps * 0.1 * mul * (sentStage >= 4 ? 1 : 0.4));
    }
  };
  const sentWidth = () => [0, 5, 11, 17, 24][sentStage] * (s.sentinel?.width ?? 10) / 10;
  const sentReset = () => { sentStage = 0; sentPulse = -1; sentTarget = null; sentLine = null; };

  const stepBeams = (dt: number) => {
    for (let i = beams.length - 1; i >= 0; i--) {
      const b = beams[i];
      b.age += dt;
      if (b.age > 0.5) { beams.splice(i, 1); continue; }
      // the beam follows the cursor while it fires (and stops when you step into a power-up)
      if (host.disarmed()) { beams.splice(i, 1); continue; }
      const a0 = host.anchor();
      const ox = b.x, oy = b.y, oa = Math.atan2(b.dy, b.dx);
      b.x = a0.x; b.y = a0.y;
      // it stays locked on its target: as you move, the beam swings to keep it in line
      if (b.tg && host.alive(b.tg)) { const a = Math.atan2(b.tg.body.position.y - b.y, b.tg.body.position.x - b.x); b.dx = Math.cos(a); b.dy = Math.sin(a); }
      shed(ox, oy, oa, b.x, b.y, Math.atan2(b.dy, b.dx), 1400, 12, MAGENTA, dt);
      for (const tg of host.targets()) {
        if (b.hits.has(tg.body.id)) continue;
        const cx = tg.body.position.x - b.x, cy = tg.body.position.y - b.y;
        const along = cx * b.dx + cy * b.dy;
        if (along < 0 || along > 1400) continue;
        if (Math.abs(cx * b.dy - cy * b.dx) > tg.w * 0.5 + 6) continue;
        b.hits.add(tg.body.id);
        rollHit(tg, b.dmg, tg.body.position.x, tg.body.position.y, b.dx, b.dy, 0.8);
        // Storm Front: the beam throws lightning off what it burns
        if (syn('storm') && b.arcs < 1 + syn('storm')) { b.arcs++; chain(tg.body.position.x, tg.body.position.y, tg); }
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
      if (go) {
        host.blast(m.x, m.y, m.r, m.dmg, ORANGE, 2);
        for (let k = 0; k < (s.mines?.minis ?? 0); k++) {
          const a = Math.random() * Math.PI * 2, d = m.r * (0.7 + Math.random() * 0.6);
          meteors.push({ x: m.x + Math.cos(a) * d, y: m.y + Math.sin(a) * d, land: now + 0.15 + k * 0.08, r: m.r * 0.55, dmg: m.dmg * 0.45, born: now });
        }
        mines.splice(i, 1);
      }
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
      // Event Horizon swallows XP too: orbs near the black hole are pulled in to you
      // with the Event Horizon the pull reaches much further (grows with its level) and is far stronger
      const hz = !!s.horizon && horizonX >= 0;
      if (hz && !o.pull && dist2(o.x, o.y, horizonX, horizonY) < (s.horizon!.r * (6 + 1.2 * s.horizon!.lv)) ** 2) o.pull = true;
      // Event Horizon: anything passing close is swallowed at once (no orbiting round you)
      if (hz && o.pull && d < 70) { host.collectXP(o.n + s.xpBonus); host.sound.pickup(); orbs.splice(i, 1); continue; }
      if (hz && o.pull) {
        // the closer it is, the harder it's pulled, and it flies straight in: sideways drift is damped away
        const pull = 3600 * (1 + 400 / Math.max(60, d)) * dt;
        const ux = dx / d, uy = dy / d, along = o.vx * ux + o.vy * uy;
        const side = 1 - Math.min(1, 12 * dt);
        o.vx = ux * along + (o.vx - ux * along) * side; o.vy = uy * along + (o.vy - uy * along) * side;
        o.vx += ux * pull; o.vy += uy * pull;
        const sp = Math.hypot(o.vx, o.vy), max = 1800 + 2400 * Math.max(0, 1 - d / 400);
        if (sp > max) { o.vx = (o.vx / sp) * max; o.vy = (o.vy / sp) * max; }
      } else if (s.gravity || o.pull || d < mr) {
        const pull = (s.gravity || o.pull ? 1400 : 1900) * dt;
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
    // Afterburner trail: hot pixels that cool from white to red
    if (trail.length && s.afterburner) {
      for (const p of trail) {
        const k = Math.min(1, (now - p.born) / s.afterburner.life);
        const c: RGB = k < 0.3 ? [255, 230, 160] : k < 0.65 ? ORANGE : [255, 64, 48];
        g.fillStyle = col(c, 0.75 * (1 - k));
        const z = Math.round(10 - 5 * k);
        g.fillRect(Math.round(p.x - z / 2 + Math.sin(p.born * 40) * 2), Math.round(p.y - z / 2), z, z);
      }
    }
    // meteors on their way: a shrinking target ring, then the rock coming down
    for (const m of meteors) {
      const k = Math.min(1, (now - m.born) / Math.max(0.05, m.land - m.born));
      g.strokeStyle = col(ORANGE, 0.35 + 0.4 * k);
      g.lineWidth = 2;
      g.setLineDash([6, 6]);
      g.beginPath(); g.arc(m.x, m.y, m.r * (1.15 - 0.15 * k), 0, Math.PI * 2); g.stroke();
      g.setLineDash([]);
      const fx = m.x - 140 * (1 - k), fy = m.y - 260 * (1 - k);
      g.fillStyle = col([255, 230, 160]); sq(g, fx, fy, 10);
      g.fillStyle = col(ORANGE, 0.6); sq(g, fx - 8 * (1 - k) - 4, fy - 14 * (1 - k) - 6, 7);
    }
    // Static Aura: a faint crackling ring round the cursor
    if (s.aura) {
      g.strokeStyle = col([140, 200, 255], (off ? 0.1 : 0.16) + auraFlash * 0.35);
      g.lineWidth = 2;
      g.setLineDash([3, 7]);
      g.lineDashOffset = -now * 40;
      g.beginPath(); g.arc(a0.x, a0.y, s.aura.r, 0, Math.PI * 2); g.stroke();
      g.setLineDash([]);
    }
    // Event Horizon, in pixels: a black core, a turning accretion ring of squares, debris spiralling in
    if (s.horizon && horizonX >= 0) {
      const R = s.horizon.r, P = 4, hx = Math.round(horizonX / P) * P, hy = Math.round(horizonY / P) * P;
      const core = R * 0.62;
      for (let y = -core; y <= core; y += P) for (let x = -core; x <= core; x += P) {
        const d = Math.hypot(x, y);
        if (d > core) continue;
        g.fillStyle = d > core - P * 1.5 ? col([176, 102, 255], off ? 0.25 : 0.9) : `rgba(6,2,14,${off ? 0.35 : 0.85})`;
        g.fillRect(hx + x - P / 2, hy + y - P / 2, P, P);
      }
      pixRing(g, hx, hy, core + 6, horizonA, Math.PI * 1.4, [255, 95, 210], off ? 0.2 : 0.8, P);
      pixRing(g, hx, hy, R, -horizonA * 0.7, Math.PI * 0.9, [176, 102, 255], off ? 0.15 : 0.55, P);
      for (let k = 0; k < 14; k++) {
        const a = horizonA * 1.6 + k * 0.45, rr = R * (0.7 + ((k * 37 + now * 60) % 100) / 100 * 1.8);
        g.fillStyle = col(k % 2 ? [176, 102, 255] : WHITE, off ? 0.2 : 0.75);
        g.fillRect(Math.round((horizonX + Math.cos(a) * rr) / P) * P, Math.round((horizonY + Math.sin(a) * rr) / P) * P, P - 1, P - 1);
      }
    }
    // gravity wells: a pixel vortex with its time running out as a shrinking ring
    for (const w of wells) {
      const k = 1 - w.age / w.dur, P = 4;
      pixRing(g, w.x, w.y, w.r, now * 3, Math.PI * 2 * k, [176, 102, 255], 0.85, P);
      pixRing(g, w.x, w.y, w.r * 0.62, -now * 4, Math.PI * 1.2, [255, 95, 210], 0.6, P);
      pixRing(g, w.x, w.y, w.r * 0.3, now * 6, Math.PI * 1.5, WHITE, 0.7, P);
      g.fillStyle = 'rgba(6,2,14,0.8)'; g.fillRect(Math.round(w.x) - 6, Math.round(w.y) - 6, 12, 12);
      // a faint tether to the black hole it feeds
      if (horizonX >= 0) { g.strokeStyle = col([176, 102, 255], 0.18); g.lineWidth = 2; g.setLineDash([4, 6]); g.beginPath(); g.moveTo(w.x, w.y); g.lineTo(horizonX, horizonY); g.stroke(); g.setLineDash([]); }
    }
    // Sentinel: a pixel progress ring round the cursor (to the next stage), a pulse on every upgrade,
    // a little pixel shine in the stage's colour, then the beam
    if (s.sentinel) {
      const SC = SENT_C;
      const c = SC[sentStage];
      const T = s.sentinel.stageTimes, held = stillFor - s.sentinel.charge;
      const prog = sentStage === 0 ? sentCharge : sentStage >= 4 ? 1 : clamp01((held - (sentStage === 1 ? 0 : T[sentStage - 2])) / (T[sentStage - 1] - (sentStage === 1 ? 0 : T[sentStage - 2])));
      if (sentCharge > 0 && !off) {
        pixRing(g, a0.x, a0.y, 30, -Math.PI / 2, Math.PI * 2, [60, 60, 70], 0.6, 3);
        pixRing(g, a0.x, a0.y, 30, -Math.PI / 2, Math.PI * 2 * prog, sentStage >= 4 ? c : SC[Math.min(4, sentStage + 1)], 0.95, 3);
      }
      if (sentStage > 0 && !off) {
        for (let k = 0; k < sentStage * 2; k++) { // shine: pixels orbiting the cursor
          const a = now * (2 + sentStage) + (k / (sentStage * 2)) * Math.PI * 2, rr = 16 + 2 * Math.sin(now * 9 + k);
          g.fillStyle = col(k % 2 ? WHITE : c, 0.9); g.fillRect(Math.round(a0.x + Math.cos(a) * rr) - 1, Math.round(a0.y + Math.sin(a) * rr) - 1, 3, 3);
        }
        if (sentPulse >= 0 && now - sentPulse < 0.5) { const q = (now - sentPulse) / 0.5; pixRing(g, a0.x, a0.y, 30 + 40 * q, 0, Math.PI * 2, c, 1 - q, 4); }
      }
      if (sentStage > 0 && sentLine && !off) {
        const w = sentWidth() * (0.85 + 0.15 * Math.sin(now * 40));
        drawLaser(g, a0.x, a0.y, Math.atan2(sentLine.y2 - a0.y, sentLine.x2 - a0.x), Math.hypot(sentLine.x2 - a0.x, sentLine.y2 - a0.y), w, c, now);
        g.fillStyle = col(c); sq(g, a0.x, a0.y, 10 + sentStage * 2);
        g.fillStyle = col(WHITE); sq(g, a0.x, a0.y, 6);
      }
    }
    // Combo: a ring round the cursor in the combo's colour, filling towards 50
    if (s.rage) {
      const st = Math.min(host.rage(), s.rage.max), k = st / s.rage.max;
      if (st > 0) {
        const c = comboColor(st, now);
        g.strokeStyle = col(c, 0.25); g.lineWidth = 3;
        g.beginPath(); g.arc(a0.x, a0.y, 36, 0, Math.PI * 2); g.stroke();
        g.strokeStyle = col(c, 0.95); g.lineWidth = st >= COMBO_MAX ? 5 : 3;
        g.beginPath(); g.arc(a0.x, a0.y, 36, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); g.stroke();
      }
    }
    // XP orbs: little pixel diamonds (green → cyan → purple as they get bigger)
    for (const o of orbs) {
      const c: RGB = o.n >= 9 ? [190, 110, 255] : o.n >= 2.5 ? CYAN : [70, 240, 140];
      // about twice the old size, with a dark rim so they read on any background
      const p = o.n >= 9 ? 7 : o.n >= 2.5 ? 6 : 5;
      const pulse = 0.8 + 0.2 * Math.sin(o.age * 8 + o.x);
      const x = Math.round(o.x), y = Math.round(o.y);
      g.fillStyle = 'rgba(0,0,0,0.55)';
      g.fillRect(x - p - 1, y - 3, p * 2 + 2, 6); g.fillRect(x - 3, y - p - 1, 6, p * 2 + 2);
      g.fillStyle = col(c, pulse);
      g.fillRect(x - p, y - 2, p * 2, 4); g.fillRect(x - 2, y - p, 4, p * 2);
      g.fillRect(x - 3, y - 3, 6, 6);
      g.fillStyle = col(WHITE, 0.85 * pulse);
      g.fillRect(x - 2, y - 2, 2, 2);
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
    for (let i = embers.length - 1; i >= 0; i--) { const e = embers[i]; e.age += 1 / 60; if (e.age > e.life) { embers.splice(i, 1); continue; } e.x += e.vx / 60; e.y += e.vy / 60; e.vx *= 0.96; e.vy *= 0.96; g.fillStyle = col(e.c, 1 - e.age / e.life); g.fillRect(Math.round(e.x), Math.round(e.y), e.s, e.s); }
    // laser beams
    for (const b of beams) {
      const k = b.age / 0.5;
      drawLaser(g, b.x, b.y, Math.atan2(b.dy, b.dx), 1400, 12, MAGENTA, now, 1 - k * 0.5, 1 - k);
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
    // boomerangs: spinning pixel chevrons
    for (const r of rangs) {
      g.save();
      g.translate(Math.round(r.x), Math.round(r.y));
      g.rotate(Math.round(now * 22 / (Math.PI / 4)) * (Math.PI / 4));
      const z = Math.round(4 * r.size);
      g.fillStyle = col([255, 216, 74]);
      g.fillRect(-3 * z, -z, 3 * z, z * 2); g.fillRect(-z, -3 * z, z * 2, 3 * z);
      g.fillStyle = col(WHITE); g.fillRect(-z, -z, z, z);
      g.restore();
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
    // bullets: the sheet's streaking bolt, tinted with the bullet's colour, facing its flight
    g.imageSmoothingEnabled = false;
    for (const b of bullets) drawBolt(g, b.x, b.y, b.vx, b.vy, b.giant ? 8 : b.r, b.explosive && !b.giant ? ORANGE : b.color === WHITE ? CYAN : b.color, now, (b.x * 0.013 + b.y * 0.007) % 1);
    g.restore();
  };

  return {
    setStats(next: Stats) { s = next; },
    /** wipe everything in flight (projectiles, XP orbs, mines, wells, embers) without touching timers or stats */
    clearField() { bullets = []; missiles = []; bolts = []; beams = []; mines = []; orbs = []; novas = []; rangs = []; meteors = []; trail = []; wells = []; embers = []; },
    reset() {
      bullets = []; missiles = []; bolts = []; beams = []; mines = []; orbs = []; novas = []; rangs = []; meteors = []; trail = [];
      horizonX = horizonY = -1; stillFor = 0; sentCharge = 0; sentTarget = null; sentStage = 0; sentLine = null; wells = []; trailLastX = trailLastY = -1;
      now = 0; shots = 0; droneShots = 0;
      for (const k in t) t[k as keyof typeof t] = 0;
      t.fire = 0.4; // a breath before the first shot
      orbitHit.clear(); sawHit.clear();
    },
    /** Event Horizon: a click drops a gravity well (true = handled, no ordinary explosion) */
    well(x: number, y: number) {
      if (!s.horizon) return false;
      const u = s.horizon.lv;
      wells.push({ x, y, age: 0, dur: 2.2 + 0.4 * (u - 1), r: 130 * (1 + 0.15 * (u - 1)) });
      if (wells.length > 3) wells.shift();
      return true;
    },
    /** the player got hurt: Sentinel drops back to its first stage */
    hurt() { if (sentStage || sentCharge) { sentReset(); sentCharge = 0; stillFor = 0; } },
    step(dt: number) {
      now += dt;
      const adren = s.adrenaline ? 1 + Math.min(s.adrenaline * 5, s.adrenaline * (host.logoCount() / 10)) : 1;
      const interval = (s.fireInterval * (host.frenzy() ? 0.5 : 1)) / (pace() * adren);
      if (now >= t.fire && !host.disarmed()) { if (fireBlaster()) t.fire = now + interval; else t.fire = now + 0.1; }
      stepTimers();
      stepBullets(dt);
      stepMissiles(dt);
      stepOrbit(dt);
      stepSaw(dt);
      stepDrones(dt);
      stepBeams(dt);
      stepMines();
      stepRangs(dt);
      stepMeteors();
      stepTrail(dt);
      stepThorns();
      stepHorizon(dt);
      stepSentinel(dt);
      auraFlash = Math.max(0, auraFlash - dt * 4);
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
        const m = n / parts;
        orbs.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, n: s.study && Math.random() < s.study ? m * 2 : m, age: Math.random() });
      }
    },
    counts: () => ({ bullets: bullets.length, missiles: missiles.length, orbs: orbs.length, mines: mines.length, shots, hits: dbgHits, sentStage, wells: wells.length }),
    orbTotal: () => orbs.reduce((a, o) => a + o.n, 0),
    /** dev: where the nearest orb is (for the test bot) */
    nearestOrb: (x: number, y: number) => { let b: Orb | null = null, d = Infinity; for (const o of orbs) { const k = dist2(o.x, o.y, x, y); if (k < d) { d = k; b = o; } } return b ? { x: b.x, y: b.y } : null; },
  };
}
export type Arsenal = ReturnType<typeof createArsenal>;
