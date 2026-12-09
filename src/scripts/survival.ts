/**
 * Fullscreen survival mode for the logo mini-game.
 *
 * A separate game instance in a fixed overlay (the small card game is paused meanwhile):
 * zero gravity, ever-growing waves of tougher logos, a boss every 500 points (30 s to beat
 * it), an overflow limit (more than 50 logos → 3 s to clear them), three lives and two
 * charge-up power-ups (blast / extra life).
 *
 * Every timer runs on one game clock (`gt`) that only advances while the run is live, so
 * pausing, losing focus or hiding the tab freezes everything exactly where it was.
 */
import Matter from 'matter-js';
import {
  playHit, playBoom, playChargeFull, startChargeHum, playDeath, playNuke,
  playBossSpawn, playBossDown, playBossHit, playLifeLost, playLifeGain,
  playPowerSpawn, playPowerFail, playAlarm, playGameOver,
  isGameMuted, setGameMuted, onGameMuteChange,
} from './audio';
import { getKnobs } from './perf';
import { setCursorResist } from './cursor';

const { Engine, Bodies, Body, Composite, Mouse, MouseConstraint, Events, Query } = Matter;

const html = document.documentElement;
export const isSurvivalOpen = () => html.classList.contains('survival-open');

const LOGO_RATIO = 49 / 50;
const DEATH_SIZE = 0.3; // logos die once shrunk to 30 % of their full size
const WALL = 400;
const MAX_SPEED = 90;
const GRACE = 900; // ms (game time) of invulnerability after spawning

const RULES = {
  LIVES: 3,
  BOSS_EVERY: 500,
  BOSS_TIME: 30000,
  OVERFLOW_LIMIT: 75,
  OVERFLOW_TIME: 3000,
  OVERFLOW_PURGE_TO: 60, // overflow extras cleared before the life loss wipes the rest
  HARD_CAP: 90, // never more bodies than this (performance guard)
  CHECK_EVERY: 30000, // power-up spawn checks (blast every check, life every 2nd)
  BLAST_CHANCE: 0.3,
  LIFE_CHANCE: 0.1,
  PU_TIME: 5000,
  BLAST_TIME: 3000,
  PU_MAX_FILL: 1.2, // inner circle may overshoot the threshold by 20 %
  RED_AFTER: 1500, // red hunters only spawn once the score reaches this
  CLICK_BLAST_MULT: 1.5, // standard blasts are 50 % larger in fullscreen
};

type RGB = [number, number, number];
const WHITE: RGB = [255, 255, 255];
const RED: RGB = [255, 56, 64];
const GOLD: RGB = [255, 210, 60];
const BLAST_C: RGB = [255, 150, 40];
const LIFE_C: RGB = [70, 240, 140];
const PURPLE: RGB = [170, 80, 255];
const HUNTER: RGB = [255, 60, 60];
const TIER_COLORS: RGB[] = [[255, 255, 255], [255, 214, 74], [255, 140, 56], [80, 236, 255]];
const rgba = (c: RGB, a: number) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

// pixel-art icons (1 unit = 1 pixel), drawn as crisp SVG rects
const pixelIcon = (rows: string[], size: number) => {
  let d = '';
  rows.forEach((row, y) => [...row].forEach((c, x) => { if (c === 'X') d += `M${x} ${y}h1v1h-1z`; }));
  return `<svg width="${size}" height="${Math.round((size * rows.length) / rows[0].length)}" viewBox="0 0 ${rows[0].length} ${rows.length}" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="${d}"/></svg>`;
};
const PIXEL_HEART = ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'];
const PIXEL_SKULL = ['..XXXX..', '.XXXXXX.', 'XXXXXXXX', 'X..XX..X', 'X..XX..X', 'XXXXXXXX', '.XXX.XX.', '.XXXXXX.', '.X.XX.X.'];

export function initSurvival(card: HTMLElement, svgMarkup: string) {
  const trigger = card.querySelector<HTMLButtonElement>('.playground__full');
  if (!trigger) return;
  const tpl = card.querySelector<HTMLTemplateElement>('.survival-icons');
  const icon = (name: string) => tpl?.content.querySelector(`[data-icon="${name}"]`)?.innerHTML ?? '';
  const muteIcons = card.querySelector('.playground__mute')?.innerHTML ?? '';
  // presses on the button must not reach the card game underneath
  for (const type of ['pointerdown', 'mousedown', 'touchstart'] as const) {
    trigger.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
  }

  let built = false;
  let root: HTMLElement, stage: HTMLElement, fxLow: HTMLCanvasElement, fxTop: HTMLCanvasElement;
  let ctxLow: CanvasRenderingContext2D, ctxTop: CanvasRenderingContext2D;
  let el: Record<string, HTMLElement> = {};

  /* =================================================================== state */
  type Logo = {
    el: HTMLElement; body: Matter.Body; base: number; hp: number; w: number; h: number;
    born: number; tough: number; golden: boolean; goldUntil: number; cruise: number; boss: boolean;
    green: boolean; rainbow: boolean; nextJink: number; red: boolean; purple: boolean; swarm: boolean; minion: boolean;
  };
  type Boss = { logo: Logo; hp: number; max: number; end: number; index: number; lastFlash: number; lastTick: number; super: boolean };
  type PU = {
    kind: 'blast' | 'life'; x: number; y: number; R: number; start: number; end: number; dur: number;
    fill: number; holds: Map<number, { x: number; y: number }>; resolved: boolean;
  };
  type Particle = { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: RGB; glow: boolean };
  type Ring = { x: number; y: number; age: number; radius: number; color: RGB; dur: number; flash: number; width: number; top: boolean; implode?: boolean };
  type Charge = { x: number; y: number; t0: number; id: number; hum: ReturnType<typeof startChargeHum>; full: boolean };

  let width = 0, height = 0;
  let open = false, running = false, paused = false, over = false;
  let gt = 0; // game clock (ms), advances only while running
  let raf = 0, last = 0;
  let score = 0, lives = RULES.LIVES, lostLife = false, kills = 0;
  let logos: Logo[] = [];
  const byBody = new Map<number, Logo>();
  let boss: Boss | null = null;
  let bossCount = 0, nextBossAt = RULES.BOSS_EVERY;
  let pu: PU | null = null;
  let boosts = 0; // green logos collected (+50 % damage each, uncapped)
  let swarmCenter: { x: number; y: number } | null = null; // red ring lock
  let holes: { x: number; y: number; end: number; radius: number }[] = [];
  let shieldHit = 0;
  let zoom = 1, zoomOX = 0, zoomOY = 0; // camera zoom onto a red ambush
  let shoveX = 0, shoveY = 0; // decaying push from red-logo hits on the cursor
  let ptrX = 0, ptrY = 0; // last pointer position in stage coords
  let resistRef: (x: number, y: number) => { dx: number; dy: number } = () => ({ dx: 0, dy: 0 });
  let frenzyUntil = 0; // rainbow reward: instant max-charge blasts until this game time
  const dmgMult = () => 1 + 0.5 * boosts;
  const frenzy = () => running && gt < frenzyUntil;
  let checkIndex = 1;
  let nextSpawn = 0;
  let overflowEnd: number | null = null, overflowSec = -1;
  let charge: Charge | null = null;
  let tap: { x: number; y: number; cx: number; cy: number; t: number; id: number } | null = null;
  const particles: Particle[] = [];
  const rings: Ring[] = [];
  const pending = new Map<Logo, number>();
  let deathQueue = 0;
  let enteredFs = false;
  let run = 0; // run id: async callbacks from an old run are ignored

  /* ============================================================ engine */
  const engine = Engine.create({ gravity: { x: 0, y: 0, scale: 0 } });
  engine.positionIterations = 8;
  engine.velocityIterations = 6;
  let walls: Matter.Body[] = [];
  const buildWalls = () => {
    if (walls.length) Composite.remove(engine.world, walls);
    const o = { isStatic: true, friction: 0, restitution: 1 };
    walls = [
      Bodies.rectangle(width / 2, height + WALL / 2, width + WALL * 2, WALL, o),
      Bodies.rectangle(width / 2, -WALL / 2, width + WALL * 2, WALL, o),
      Bodies.rectangle(-WALL / 2, height / 2, WALL, height + WALL * 2, o),
      Bodies.rectangle(width + WALL / 2, height / 2, WALL, height + WALL * 2, o),
    ];
    Composite.add(engine.world, walls);
  };
  let mouse: Matter.Mouse, grab: Matter.MouseConstraint;
  const release = () => {
    if (!grab?.body) return;
    (grab as unknown as { body: Matter.Body | null }).body = null;
    grab.constraint.bodyB = null as unknown as Matter.Body;
    mouse.button = -1;
    root.classList.remove('is-grabbing');
  };

  /* ======================================================== difficulty */
  const minutes = () => gt / 60000;
  // 0 → ~1 over the first several minutes / couple of thousand points, then keeps creeping up
  const level = () => minutes() / 4 + score / 2500;
  const sizeScale = () => clamp(Math.min(width, height) / 760, 0.62, 1.15);
  // toughness: a capped time/score ramp plus an uncapped score term, so health keeps climbing
  const toughNow = () => 1 + Math.min(3, level() * 1.4) + score / 2500;
  const cruiseNow = () => (1.1 + Math.min(2.2, level() * 1.2)) * (0.75 + Math.random() * 0.5);
  const spawnGap = () => Math.max(320, 1500 - minutes() * 260 - score * 0.22);
  const batchNow = () => Math.min(5, 1 + Math.floor(minutes() / 1.25) + Math.floor(score / 700));
  const floorPop = () => Math.min(22, 8 + Math.floor(minutes() * 2.5));

  /* ============================================================= logos */
  const tierClass = (t: number) => (t >= 3.4 ? 't3' : t >= 2.4 ? 't2' : t >= 1.6 ? 't1' : '');
  const makeLogo = (base: number, x: number, y: number, opts: { boss?: boolean; golden?: boolean; red?: boolean; purple?: boolean; swarm?: boolean; minion?: boolean } = {}) => {
    // special rolls: purple 1/200, rainbow 1/100, green 1/100, red 1/20 (score ≥ 1500), golden 1/30
    const roll = Math.random();
    const forced = opts.boss || opts.golden || opts.red || opts.purple || opts.minion;
    const purple = !!opts.purple || (!forced && roll < 1 / 200);
    const rainbow = !forced && !purple && roll < 1 / 200 + 1 / 100;
    const green = !forced && !purple && !rainbow && roll < 1 / 200 + 2 / 100;
    const red = !!opts.red || (!forced && !purple && !rainbow && !green && score >= RULES.RED_AFTER && roll < 1 / 200 + 2 / 100 + 1 / 20);
    const golden = !opts.boss && !opts.minion && !purple && !rainbow && !green && !red && (opts.golden || Math.random() < 1 / 30);
    // specials are bigger and tougher: green/rainbow +75 % size & health, purple 2× size/mass & 3× hp, red 2× hp
    if (green || rainbow) base = Math.round(base * 1.75);
    if (purple) base = Math.round(base * 2);
    const e = document.createElement('span');
    e.className = 'survival__logo';
    e.innerHTML = svgMarkup;
    const w = base, h = Math.round(base * LOGO_RATIO);
    e.style.width = `${w}px`;
    e.style.height = `${h}px`;
    stage.append(e);
    const body = Bodies.rectangle(x, y, w, h, {
      chamfer: { radius: w * 0.22 },
      restitution: opts.boss ? 0.6 : 0.92,
      friction: 0,
      frictionAir: opts.boss ? 0.02 : 0.006,
      density: (opts.boss ? 0.012 : 0.0018) * (purple ? 2 : 1),
      angle: (Math.random() - 0.5) * Math.PI,
    });
    const tough = opts.boss ? 1 : toughNow() * (purple ? 3 : red ? 3 : opts.minion ? 3 : green || rainbow ? 1.75 : 1);
    const l: Logo = {
      el: e, body, base, hp: 1, w, h, born: gt, tough, golden, goldUntil: gt + GRACE + 5000,
      cruise: opts.boss ? 0.8 : rainbow ? 4.5 : red ? 6.5 : purple ? 0.8 : cruiseNow(), boss: !!opts.boss,
      green, rainbow, nextJink: 0, red, purple, swarm: !!opts.swarm, minion: !!opts.minion,
    };
    if (opts.minion) { l.cruise = 1; e.classList.add('is-minion'); }
    if (golden) e.classList.add('is-golden');
    if (green) e.classList.add('is-green');
    if (rainbow) e.classList.add('is-rainbow');
    if (red) e.classList.add('is-red');
    if (purple) e.classList.add('is-purple');
    const tc = tierClass(tough);
    if (tc && !green && !rainbow && !red && !purple && !opts.minion) e.classList.add(tc);
    if (opts.boss) e.classList.add('is-boss');
    byBody.set(body.id, l);
    Composite.add(engine.world, body);
    const a = Math.random() * Math.PI * 2;
    Body.setVelocity(body, { x: Math.cos(a) * l.cruise, y: Math.sin(a) * l.cruise });
    Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.03);
    if (!opts.boss) logos.push(l);
    return l;
  };
  const randomBase = () => Math.round((34 + Math.floor(Math.random() * 5) * 7) * sizeScale() * 1.1);
  // new logos drift in from just inside a random edge, heading into the arena
  const spawnOne = () => {
    if (logos.length >= RULES.HARD_CAP) return;
    const base = randomBase();
    const m = base;
    const side = Math.floor(Math.random() * 4);
    const x = side === 0 ? m : side === 1 ? width - m : m + Math.random() * (width - 2 * m);
    const y = side === 2 ? m + 60 : side === 3 ? height - m : m + Math.random() * (height - 2 * m);
    const l = makeLogo(base, x, y);
    const a = Math.atan2(height / 2 - y, width / 2 - x) + (Math.random() - 0.5) * 1.2;
    Body.setVelocity(l.body, { x: Math.cos(a) * l.cruise, y: Math.sin(a) * l.cruise });
    l.el.classList.add('is-spawning');
    // 1 in 10 red spawns is an ambush: 10 hunters ring the player and pin the cursor
    if (l.red && !swarmCenter && Math.random() < 0.1) startSwarm(l);
  };
  const startSwarm = (first: Logo) => {
    const cx = clamp(ptrX || width / 2, 130, width - 130);
    const cy = clamp(ptrY || height / 2, 130, height - 130);
    swarmCenter = { x: cx, y: cy };
    zoomOX = cx; zoomOY = cy;
    root.classList.add('is-trapped');
    first.swarm = true;
    const ring = [first];
    for (let i = 1; i < 10; i++) {
      if (logos.length >= RULES.HARD_CAP) break;
      ring.push(makeLogo(randomBase(), cx, cy, { red: true, swarm: true }));
    }
    ring.forEach((l, i) => {
      const a = (i / ring.length) * Math.PI * 2;
      Body.setPosition(l.body, { x: cx + Math.cos(a) * 85, y: cy + Math.sin(a) * 85 });
      Body.setVelocity(l.body, { x: 0, y: 0 });
      l.el.classList.add('is-spawning');
    });
    playBossSpawn();
    toast('SURROUNDED! KILL THEM ALL', 'is-bad');
  };

  const removeLogo = (l: Logo) => {
    byBody.delete(l.body.id);
    if (grab.body === l.body) release();
    Composite.remove(engine.world, l.body);
    l.el.remove();
    pending.delete(l);
  };

  /* ============================================================ health */
  const damage = (l: Logo, amount: number, bossAmount = amount) => {
    if (!running || amount <= 0) return;
    if (l.boss) { bossDamage(bossAmount * 10); return; }
    if (gt - l.born < GRACE) return;
    let a = amount / l.tough;
    if (l.golden) a /= 3;
    pending.set(l, (pending.get(l) ?? 0) + a);
  };
  const applyDamage = () => {
    for (const [l, amount] of pending) {
      if (!byBody.has(l.body.id)) continue;
      const hp = l.hp - amount;
      if (hp <= DEATH_SIZE) { kill(l); continue; }
      const f = hp / l.hp;
      Body.scale(l.body, f, f);
      l.hp = hp;
      l.w = l.base * hp;
      l.h = l.w * LOGO_RATIO;
      l.el.style.width = `${l.w}px`;
      l.el.style.height = `${l.h}px`;
    }
    pending.clear();
  };
  const kill = (l: Logo, scored = true) => {
    const i = logos.indexOf(l);
    if (i < 0) return;
    logos.splice(i, 1);
    removeLogo(l);
    shatter(l.body.position.x, l.body.position.y, l.base, l.body.velocity);
    if (!scored) return;
    kills++;
    const now = performance.now();
    deathQueue = Math.max(now, deathQueue) + 40;
    if (deathQueue - now < 500) playDeath((l.base - 24) / 40, (deathQueue - now) / 1000);
    const goldKill = l.golden && gt < l.goldUntil;
    const pts = goldKill ? 50 : 5 * Math.floor(l.tough);
    addScore(pts, l.body.position.x, l.body.position.y, goldKill);
    if (goldKill) goldNuke(l.body.position.x, l.body.position.y);
    if (l.green) {
      boosts++;
      playLifeGain();
      burst(l.body.position.x, l.body.position.y, 90, LIFE_C, 30);
      toast(`+50% DAMAGE (x${boosts})`, 'is-good');
      updateBuffs();
    }
    if (l.purple) blackHole(l.body.position.x, l.body.position.y);

    if (l.minion && boss?.super && minionsLeft() === 0) {
      playBossHit();
      toast('SHIELD DOWN', 'is-good');
      if (boss) burst(boss.logo.body.position.x, boss.logo.body.position.y, boss.logo.w, TIER_COLORS[3], 40);
    }
    if (l.rainbow) {
      frenzyUntil = gt + 5000;
      playChargeFull();
      burst(l.body.position.x, l.body.position.y, 120, TIER_COLORS[3], 40);
      toast('MAX POWER · 5s', 'is-frenzy');
      endCharge();
    }
  };
  const isSpecial = (l: Logo) => l.boss || l.minion || l.green || l.rainbow || l.red || l.purple || (l.golden && gt < l.goldUntil);
  // purple payoff: a black hole swallows everything within half the screen's long side
  const blackHole = (x: number, y: number) => {
    const radius = Math.max(width, height) * 0.6;
    playNuke();
    shake();
    rings.push({ x, y, age: 0, radius, color: PURPLE, dur: 0.7, flash: 0, width: 5, top: true, implode: true });
    rings.push({ x, y, age: -0.1, radius: radius * 0.7, color: WHITE, dur: 0.6, flash: 0, width: 2, top: true, implode: true });
    rings.push({ x, y, age: 0.25, radius: radius * 0.3, color: PURPLE, dur: 0.5, flash: radius * 0.35, width: 3, top: true });
    // matter spiralling in
    const n = Math.min(90, Math.max(0, 700 - particles.length));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, d = radius * (0.3 + Math.random() * 0.7);
      const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
      const v = 6 + Math.random() * 8, max = d / (v * 60);
      particles.push({ x: px, y: py, vx: -Math.cos(a) * v, vy: -Math.sin(a) * v, life: max, max, size: 1 + Math.random() * 2, color: Math.random() < 0.4 ? WHITE : PURPLE, glow: true });
    }
    // the hole stays open for 4 s, dragging everything in; whatever reaches the core is absorbed
    holes.push({ x, y, end: gt + 4000, radius });
    toast('BLACK HOLE', 'is-purple');
  };
  const stepHoles = (dt: number) => {
    if (!holes.length) return;
    const k = dt / 16.67;
    holes = holes.filter((h) => gt < h.end);
    for (const h of holes) {
      for (const l of logos.slice()) {
        const dx = h.x - l.body.position.x, dy = h.y - l.body.position.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d > h.radius) continue;
        if (d < 26 + l.w * 0.25) { kill(l); continue; } // swallowed
        const pull = (0.35 + 1.6 * (1 - d / h.radius)) * k;
        Body.setVelocity(l.body, { x: l.body.velocity.x + (dx / d) * pull, y: l.body.velocity.y + (dy / d) * pull });
      }
      if (boss) {
        const b = boss.logo.body;
        const dx = h.x - b.position.x, dy = h.y - b.position.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d <= h.radius) {
          if (d < 50 && !shielded()) endBoss(true);
          else Body.setVelocity(b, { x: b.velocity.x + (dx / d) * 0.12 * k, y: b.velocity.y + (dy / d) * 0.12 * k });
        }
      }
      // a steady trickle of matter spiralling in
      if (Math.random() < 0.5 * k && particles.length < 650) {
        const a = Math.random() * Math.PI * 2, d = h.radius * (0.5 + Math.random() * 0.5);
        const v = 7 + Math.random() * 6, max = d / (v * 60);
        particles.push({ x: h.x + Math.cos(a) * d, y: h.y + Math.sin(a) * d, vx: -Math.cos(a) * v, vy: -Math.sin(a) * v, life: max, max, size: 0.8 + Math.random() * 1.6, color: Math.random() < 0.4 ? WHITE : PURPLE, glow: true });
      }
    }
  };
  // disc colours from the hot inner edge to the cool outer rim
  const DISC: RGB[] = [[255, 250, 235], [255, 214, 120], [255, 140, 50], [220, 70, 120], [140, 60, 230]];
  const discColor = (f: number): RGB => {
    const i = Math.min(DISC.length - 2, Math.floor(f * (DISC.length - 1)));
    const t = f * (DISC.length - 1) - i, a = DISC[i], b = DISC[i + 1];
    return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  };
  const drawHoles = (g: CanvasRenderingContext2D) => {
    const t = performance.now() / 1000;
    for (const h of holes) {
      const life = clamp((h.end - gt) / 4000, 0, 1);
      const s = Math.min(1, (1 - life) / 0.08) * Math.min(1, life / 0.1); // open fast, collapse at the end
      if (s <= 0.01) continue;
      const H = 30 * s * sizeScale(); // event horizon radius
      g.save();
      g.translate(h.x, h.y);
      // faint reach boundary + gravitational halo
      g.beginPath(); g.arc(0, 0, h.radius, 0, Math.PI * 2);
      g.strokeStyle = rgba(PURPLE, 0.1 * s); g.lineWidth = 1.5; g.stroke();
      const halo = g.createRadialGradient(0, 0, H, 0, 0, H * 7);
      halo.addColorStop(0, rgba(PURPLE, 0.4 * s));
      halo.addColorStop(0.35, rgba([90, 30, 170], 0.16 * s));
      halo.addColorStop(1, rgba(PURPLE, 0));
      g.fillStyle = halo;
      g.fillRect(-H * 7, -H * 7, H * 14, H * 14);
      g.rotate(-0.32 + Math.sin(t * 0.7) * 0.03); // disc plane, slightly wobbling
      const BANDS = 12;
      const disc = (front: boolean) => {
        const a0 = front ? 0 : Math.PI, a1 = front ? Math.PI : Math.PI * 2;
        for (let i = 0; i < BANDS; i++) {
          const f = i / (BANDS - 1);
          const rx = H * (1.55 + f * 2.7), ry = rx * 0.26;
          const c = discColor(f);
          const a = (0.85 - f * 0.55) * s;
          // doppler beaming: the side spinning toward us is brighter
          const lg = g.createLinearGradient(-rx, 0, rx, 0);
          lg.addColorStop(0, rgba(c, a));
          lg.addColorStop(0.5, rgba(c, a * 0.65));
          lg.addColorStop(1, rgba(c, a * 0.22));
          g.strokeStyle = lg;
          g.lineWidth = H * 0.24 * (1 - f * 0.45);
          g.beginPath(); g.ellipse(0, 0, rx, ry, 0, a0, a1); g.stroke();
        }
        // bright clumps orbiting in the disc (inner ones faster)
        g.lineCap = 'round';
        for (let k = 0; k < 7; k++) {
          const rx = H * (1.7 + k * 0.38), ry = rx * 0.26;
          const ang = ((t * (3.2 - k * 0.32) + k * 1.7) % (Math.PI * 2));
          const inFront = ang < Math.PI;
          if (inFront !== front) continue;
          g.strokeStyle = rgba(WHITE, (0.75 - k * 0.07) * s);
          g.lineWidth = H * 0.09;
          g.beginPath(); g.ellipse(0, 0, rx, ry, 0, ang, ang + 0.45); g.stroke();
        }
      };
      disc(false); // far half, behind the hole
      // lensed image of the far disc bent over the top and under the bottom
      g.strokeStyle = rgba([255, 200, 130], 0.6 * s);
      g.lineWidth = H * 0.16;
      g.beginPath(); g.ellipse(0, 0, H * 1.32, H * 1.38, 0, Math.PI * 1.04, Math.PI * 1.96); g.stroke();
      g.strokeStyle = rgba([255, 170, 110], 0.25 * s);
      g.lineWidth = H * 0.08;
      g.beginPath(); g.ellipse(0, 0, H * 1.25, H * 1.3, 0, Math.PI * 0.08, Math.PI * 0.92); g.stroke();
      // photon ring + event horizon
      g.beginPath(); g.arc(0, 0, H * 1.1, 0, Math.PI * 2);
      g.strokeStyle = rgba([255, 235, 200], 0.9 * s); g.lineWidth = Math.max(1, H * 0.06); g.stroke();
      g.beginPath(); g.arc(0, 0, H, 0, Math.PI * 2);
      g.fillStyle = '#000'; g.fill();
      disc(true); // near half, in front of the hole
      g.restore();
    }
  };
  // super-boss force field and the minions' beams feeding it
  const drawShield = (g: CanvasRenderingContext2D) => {
    if (!boss) return;
    const t = performance.now();
    const b = boss.logo.body.position;
    const R = boss.logo.w * 0.78;
    const hit = Math.max(0, 1 - (t - shieldHit) / 250);
    const C = TIER_COLORS[3];
    g.save();
    const gr = g.createRadialGradient(b.x, b.y, R * 0.7, b.x, b.y, R);
    gr.addColorStop(0, rgba(C, 0));
    gr.addColorStop(1, rgba(C, 0.18 + hit * 0.3));
    g.fillStyle = gr;
    g.beginPath(); g.arc(b.x, b.y, R, 0, Math.PI * 2); g.fill();
    g.strokeStyle = rgba(C, 0.7 + hit * 0.3 + Math.sin(t / 90) * 0.1);
    g.lineWidth = 2 + hit * 2;
    g.beginPath(); g.arc(b.x, b.y, R, 0, Math.PI * 2); g.stroke();
    g.setLineDash([10, 8]);
    g.lineDashOffset = -t / 30;
    g.strokeStyle = rgba(WHITE, 0.35);
    g.lineWidth = 1;
    g.beginPath(); g.arc(b.x, b.y, R + 6, 0, Math.PI * 2); g.stroke();
    g.setLineDash([]);
    g.lineCap = 'round';
    for (const m of logos) {
      if (!m.minion) continue;
      const mx = m.body.position.x, my = m.body.position.y;
      const dx = b.x - mx, dy = b.y - my, d = Math.hypot(dx, dy) || 1;
      const ex = b.x - (dx / d) * R, ey = b.y - (dy / d) * R; // beam lands on the field
      const flick = 0.75 + Math.random() * 0.25;
      g.strokeStyle = rgba(C, 0.25 * flick);
      g.lineWidth = 9;
      g.beginPath(); g.moveTo(mx, my); g.lineTo(ex, ey); g.stroke();
      g.strokeStyle = rgba(C, 0.9 * flick);
      g.lineWidth = 2.5;
      g.beginPath(); g.moveTo(mx, my); g.lineTo(ex, ey); g.stroke();
      g.strokeStyle = rgba(WHITE, 0.9 * flick);
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(mx, my); g.lineTo(ex, ey); g.stroke();
      g.fillStyle = rgba(WHITE, 0.8 * flick);
      g.beginPath(); g.arc(ex, ey, 3 + Math.random() * 2, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  };
  const goldNuke = (x: number, y: number) => {
    const radius = Math.min(width, height) * 0.3;
    playNuke();
    burst(x, y, radius, GOLD, 70);
    const id = run;
    const doomed = logos.filter((o) => Math.hypot(o.body.position.x - x, o.body.position.y - y) <= radius);
    window.setTimeout(() => { if (id === run && running) doomed.forEach((o) => kill(o)); }, 0);
  };

  /* ============================================================= score */
  const addScore = (pts: number, x: number, y: number, gold = false) => {
    score += pts;
    const t = document.createElement('span');
    t.className = 'survival__plus' + (gold ? ' is-gold' : '');
    t.textContent = `+${pts}`;
    t.style.left = `${x}px`;
    t.style.top = `${y}px`;
    stage.append(t);
    t.addEventListener('animationend', () => t.remove());
    bump(el.score);
  };
  const bump = (e: HTMLElement) => { e.classList.remove('is-bump'); void e.offsetWidth; e.classList.add('is-bump'); };

  /* ============================================================= lives */
  const showLives = () => {
    el.lives.querySelectorAll('.survival__heart').forEach((h, i) => h.classList.toggle('is-lost', i >= lives));
    el.lives.setAttribute('aria-label', `${lives} of ${RULES.LIVES} lives`);
  };
  const loseLife = (reason: string) => {
    if (!running || over) return;
    lives = Math.max(0, lives - 1);
    lostLife = true;
    showLives();
    playLifeLost();
    flash('is-hurt');
    toast(`−1 LIFE · ${reason}`, 'is-bad');
    // losing a life wipes the arena too, but nothing is scored
    purge(false);
    if (lives <= 0) gameOver();
  };
  // remove every enemy on screen (and the boss if one is out); only kill() with score pays points
  const purge = (scored: boolean) => {
    const all = logos.slice();
    for (const l of all) kill(l, scored);
    if (boss) endBoss(scored, true);
    rings.push({ x: width / 2, y: height / 2, age: 0, radius: Math.max(width, height) * 0.75, color: scored ? WHITE : RED, dur: 0.8, flash: 0, width: 4, top: false });
  };
  const gainLife = () => {
    if (!running || over) return;
    if (lives < RULES.LIVES) lives++;
    showLives();
    playLifeGain();
    flash('is-heal');
    toast('+1 LIFE', 'is-good');
  };
  const flash = (cls: string) => {
    root.classList.remove('is-hurt', 'is-heal');
    void root.offsetWidth;
    root.classList.add(cls);
  };
  const toast = (text: string, cls = '') => {
    const t = document.createElement('div');
    t.className = `survival__toast ${cls}`;
    t.textContent = text;
    el.toasts.append(t);
    t.addEventListener('animationend', () => t.remove());
  };

  /* ============================================================== boss */
  // gaps grow as the run pays out more: boss n arrives at 250·n·(n+1) → 500, 1500, 3000, 5000 …
  const bossThreshold = (n: number) => (RULES.BOSS_EVERY / 2) * n * (n + 1);
  const spawnBoss = () => {
    bossCount++;
    // every 5th boss is a super boss: dark red, shielded by 5 cyan minions, 60 s on the clock
    const sup = bossCount % 5 === 0;
    const base = Math.round(Math.min(clamp(Math.min(width, height) * 0.26, 110, 240) * (sup ? 2 : 1), Math.min(width, height) * 0.6));
    const x = width / 2 + (Math.random() - 0.5) * width * 0.3;
    const y = height / 2 + (Math.random() - 0.5) * height * 0.2;
    const l = makeLogo(base, x, y, { boss: true });
    if (sup) l.el.classList.add('is-super');
    const max = Math.round((28 + (bossCount - 1) * 14 + score / 45) * 1.5 * (sup ? 2.5 : 1));
    boss = { logo: l, hp: max, max, end: gt + (sup ? 60000 : RULES.BOSS_TIME), index: bossCount, lastFlash: 0, lastTick: -1, super: sup };
    nextBossAt = bossThreshold(bossCount + 1);
    playBossSpawn();
    toast(sup ? 'SUPER BOSS · KILL THE MINIONS' : `BOSS ${bossCount} INCOMING`, 'is-boss');
    burst(x, y, base * 1.4, RED, 40);
    if (sup) {
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const d = base * 0.95;
        const m = makeLogo(Math.round(randomBase() * 1.7), clamp(x + Math.cos(a) * d, 80, width - 80), clamp(y + Math.sin(a) * d, 120, height - 80), { minion: true });
        m.el.classList.add('is-spawning');
      }
    }
    el.boss.hidden = false;
    el.boss.classList.toggle('is-super', sup);
    el.bossLabel.textContent = sup ? `SUPER BOSS ${bossCount}` : `BOSS ${bossCount}`;
  };
  const minionsLeft = () => logos.reduce((n, l) => n + (l.minion ? 1 : 0), 0);
  const shielded = () => !!boss && boss.super && minionsLeft() > 0;
  const endBoss = (defeated: boolean, quiet = false) => {
    const b = boss;
    if (!b) return;
    boss = null; // free first: no second resolution from the same event
    el.boss.hidden = true;
    const { x, y } = b.logo.body.position;
    removeLogo(b.logo);
    nextBossAt = Math.max(nextBossAt, bossThreshold(bossCount + 1));
    if (defeated) {
      burst(x, y, b.logo.base * 2.2, WHITE, 120);
      burst(x, y, b.logo.base * 1.6, RED, 0);
      shake();
      playBossDown();
      addScore(100 + b.index * 50, x, y, true);
      toast('BOSS DEFEATED', 'is-good');
      // defeating a boss eradicates every enemy, and each one pays its points
      if (!quiet) purge(true);
    } else if (!quiet) {
      burst(x, y, b.logo.base, RED, 30);
      loseLife('BOSS ESCAPED');
    }
  };
  function bossDamage(amount: number) {
    if (!boss || !running) return;
    if (shielded()) { shieldHit = performance.now(); return; } // force field absorbs everything
    boss.hp -= amount;
    const now = performance.now();
    if (now - boss.lastFlash > 90) {
      boss.lastFlash = now;
      boss.logo.el.classList.remove('is-hit');
      void boss.logo.el.offsetWidth;
      boss.logo.el.classList.add('is-hit');
      playBossHit();
    }
    if (boss.hp <= 0) endBoss(true);
  }

  /* ========================================================= power-ups */
  const puRadius = () => Math.round(clamp(Math.min(width, height) * 0.07, 38, 64));
  const spawnPU = (kind: PU['kind']) => {
    if (pu || over) return; // one slot only, never replaced
    const R = puRadius();
    const m = R * 2.4;
    const x = m + Math.random() * Math.max(1, width - 2 * m);
    const y = m + 70 + Math.random() * Math.max(1, height - 2 * m - 70);
    const dur = kind === 'blast' ? RULES.BLAST_TIME : RULES.PU_TIME;
    pu = { kind, x, y, R, start: gt, end: gt + dur, dur, fill: 0, holds: new Map(), resolved: false };
    playPowerSpawn();
    toast(kind === 'blast' ? 'BLAST POWER-UP' : 'EXTRA LIFE', kind === 'blast' ? 'is-blast' : 'is-good');
  };
  // the hit area: the outer timer ring (never smaller than a comfortable touch target)
  const puOuter = (p: PU) => p.R * (1 + 0.8 * clamp((p.end - gt) / p.dur, 0, 1));
  const inPU = (x: number, y: number) => !!pu && Math.hypot(x - pu.x, y - pu.y) <= Math.max(puOuter(pu), pu.R * 1.3);
  const resolvePU = () => {
    const p = pu;
    if (!p || p.resolved) return;
    p.resolved = true;
    pu = null; // slot is free immediately
    if (p.fill >= 1) {
      if (p.kind === 'blast') powerBlast(p.x, p.y, Math.hypot(width, height)); // whole map
      else { burst(p.x, p.y, p.R * 3, LIFE_C, 60); gainLife(); }
    } else {
      playPowerFail();
      rings.push({ x: p.x, y: p.y, age: 0, radius: p.R, color: WHITE, dur: 0.35, flash: 0, width: 2, top: true });
    }
  };
  // runs once per scheduled check; anchored to game time so skips never shift later checks
  const runCheck = (k: number) => {
    if (over || pu) return; // slot busy → skip entirely
    const lifeDue = k % 2 === 0;
    const lifeOk = lifeDue && lostLife && lives < RULES.LIVES && Math.random() < RULES.LIFE_CHANCE;
    const blastOk = Math.random() < RULES.BLAST_CHANCE;
    if (lifeOk) spawnPU('life');
    else if (blastOk) spawnPU('blast');
  };
  const stepPU = (dt: number) => {
    const p = pu;
    if (!p) return;
    const s = dt / 1000;
    let holding = false;
    for (const h of p.holds.values()) if (Math.hypot(h.x - p.x, h.y - p.y) <= p.R * 1.15) { holding = true; break; }
    const room = clamp(1 - p.fill / RULES.PU_MAX_FILL, 0, 1);
    if (holding) p.fill += (2.4 * Math.pow(room, 0.7) - 0.02) * s; // still slows near the top, but gently
    else p.fill -= 0.18 * s;
    p.fill = clamp(p.fill, 0, RULES.PU_MAX_FILL);
    if (gt >= p.end) resolvePU();
  };
  const puClick = () => {
    if (!pu) return;
    const room = clamp(1 - pu.fill / RULES.PU_MAX_FILL, 0, 1);
    pu.fill = clamp(pu.fill + 0.16 * Math.pow(room, 0.6), 0, RULES.PU_MAX_FILL);
  };
  const powerBlast = (x: number, y: number, radius: number) => {
    playNuke();
    shake();
    rings.push({ x, y, age: 0, radius, color: BLAST_C, dur: 0.75, flash: radius, width: 6, top: true });
    rings.push({ x, y, age: -0.05, radius: radius * 0.85, color: WHITE, dur: 0.6, flash: 0, width: 3, top: true });
    rings.push({ x, y, age: -0.15, radius: radius * 1.05, color: BLAST_C, dur: 0.9, flash: 0, width: 2, top: true });
    debris(x, y, Math.round(140 * getKnobs().particles + 20), BLAST_C, 5, 16);
    const doomed = logos.filter((o) => Math.hypot(o.body.position.x - x, o.body.position.y - y) <= radius);
    for (const o of doomed) kill(o);
    if (boss) {
      const b = boss.logo;
      if (!shielded() && Math.hypot(b.body.position.x - x, b.body.position.y - y) <= radius + b.w * 0.35) endBoss(true);
    }
    // shove whatever survived outside the blast
    for (const o of logos) {
      const dx = o.body.position.x - x, dy = o.body.position.y - y, d = Math.hypot(dx, dy) || 1;
      if (d > radius * 1.8) continue;
      const k = 14 * (1 - (d - radius) / (radius * 0.8)) * (isSpecial(o) ? 0.5 : 1);
      Body.setVelocity(o.body, { x: o.body.velocity.x + (dx / d) * k, y: o.body.velocity.y + (dy / d) * k });
    }
  };

  /* =========================================================== blasts */
  const EXPLOSION = { RADIUS: 240 * RULES.CLICK_BLAST_MULT, FORCE: 20, PARTICLES: 34 };
  const BASE_DMG = 0.4; // size lost at the epicentre of a plain click (double the card game's)
  // damage multiplier per charge tier: <1 s +25 %, 1 s +75 %, 2 s +150 %, full charge +400 %
  const TIER_DMG = [1.25, 1.75, 2.5, 5];
  const explode = (x: number, y: number, power = 0, color: RGB = WHITE, mult = 1) => {
    const radius = EXPLOSION.RADIUS * (1 + power * 1.3);
    const force = EXPLOSION.FORCE * (1 + power * 0.6);
    for (const L of logos) {
      const body = L.body;
      let dx = body.position.x - x, dy = body.position.y - y;
      if (Math.hypot(dx, dy) < 4) { const a = Math.random() * Math.PI * 2; dx = Math.cos(a) * 4; dy = Math.sin(a) * 4; }
      const d = Math.hypot(dx, dy);
      if (d > radius) continue;
      const fall = Math.pow(1 - d / radius, 1.2);
      const k = fall * force * (isSpecial(L) ? 0.5 : 1);
      damage(L, fall * BASE_DMG * mult * dmgMult());
      Body.setVelocity(body, { x: body.velocity.x + (dx / d) * k, y: body.velocity.y + (dy / d) * k });
      Body.setAngularVelocity(body, body.angularVelocity + (Math.random() - 0.5) * 0.2 * fall * (1 + power));
    }
    if (boss) {
      const b = boss.logo.body;
      const d = Math.max(0, Math.hypot(b.position.x - x, b.position.y - y) - boss.logo.w * 0.4);
      if (d < radius) {
        const fall = Math.pow(1 - d / radius, 1.1);
        bossDamage(fall * BASE_DMG * mult * dmgMult() * 10);
        const dx = b.position.x - x, dy = b.position.y - y, dd = Math.hypot(dx, dy) || 1;
        Body.setVelocity(b, { x: b.velocity.x + (dx / dd) * fall * 2, y: b.velocity.y + (dy / dd) * fall * 2 });
      }
    }
    debris(x, y, Math.round(EXPLOSION.PARTICLES * (1 + power * 2.2) * getKnobs().particles), color, 2 * (1 + power * 0.9), 7 * (1 + power * 0.9), power > 0.3);
    rings.push({ x, y, age: 0, radius: radius * 0.75, color, dur: 0.55 + power * 0.35, flash: 70 * (1 + power * 1.5), width: 2, top: false });
    if (power > 0.5) rings.push({ x, y, age: -0.08, radius: radius * 0.5, color, dur: 0.5 + power * 0.3, flash: 0, width: 2, top: false });
  };
  const debris = (x: number, y: number, n: number, color: RGB, vmin: number, vmax: number, glow = true) => {
    n = Math.min(n, Math.max(0, 700 - particles.length));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = vmin + Math.random() * (vmax - vmin);
      const max = 0.7 + Math.random() * 1.1;
      particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: max, max, size: 1 + Math.random() * 2, color: Math.random() < 0.25 ? WHITE : color, glow });
    }
  };
  const burst = (x: number, y: number, radius: number, color: RGB, n: number) => {
    rings.push({ x, y, age: 0, radius, color, dur: 0.7, flash: radius * 0.8, width: 3, top: false });
    rings.push({ x, y, age: -0.1, radius: radius * 0.75, color: WHITE, dur: 0.55, flash: 0, width: 2, top: false });
    if (n) debris(x, y, Math.round(n * getKnobs().particles), color, 3, 11);
  };
  const shatter = (x: number, y: number, base: number, v: Matter.Vector) => {
    const n = Math.min(22, Math.max(0, 700 - particles.length));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 1 + Math.random() * 5, max = 0.5 + Math.random() * 0.8;
      particles.push({ x, y, vx: v.x * 0.4 + Math.cos(a) * s, vy: v.y * 0.4 + Math.sin(a) * s, life: max, max, size: 0.6 + Math.random() * 1.2, color: WHITE, glow: false });
    }
    rings.push({ x, y, age: 0, radius: 30 + base * 0.4, color: RED, dur: 0.45, flash: 26 + base * 0.4, width: 2, top: false });
  };
  const shake = () => { const c = stage.parentElement!; c.classList.remove('is-shaking'); void c.offsetWidth; c.classList.add('is-shaking'); };

  /* ========================================================= charging */
  const CHARGE = { MAX: 3, RING: 22, TAP: 0.15 };
  const tierOf = (s: number) => (s >= CHARGE.MAX ? 3 : s >= 2 ? 2 : s >= 1 ? 1 : 0);
  const chargeColor = (s: number): RGB => {
    if (s >= CHARGE.MAX) return TIER_COLORS[3];
    if (s >= 2) return TIER_COLORS[2];
    const i = Math.floor(s), t = s - i, a = TIER_COLORS[i], b = TIER_COLORS[i + 1];
    return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  };
  const heldFor = () => (charge ? (performance.now() - charge.t0) / 1000 : 0);
  const endCharge = () => {
    if (!charge) return null;
    const c = charge;
    c.hum.stop();
    charge = null;
    root.classList.remove('is-charging');
    grab.collisionFilter.mask = 0xffffffff;
    return c;
  };
  const fireCharge = () => {
    const s = Math.min(heldFor(), CHARGE.MAX);
    const c = endCharge();
    if (!c || !running) return;
    if (s < CHARGE.TAP) { explode(c.x, c.y, 0, WHITE); playBoom(0); return; }
    const tier = tierOf(s);
    explode(c.x, c.y, s / CHARGE.MAX, TIER_COLORS[tier], TIER_DMG[tier]);
    playBoom(tier);
  };

  /* ========================================================== drawing */
  const sizeCanvas = (c: HTMLCanvasElement, g: CanvasRenderingContext2D) => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.round(width * dpr), h = Math.round(height * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  let lowDrawn = true, topDrawn = true;
  const drawRing = (g: CanvasRenderingContext2D, r: Ring, t: number) => {
    const ease = 1 - Math.pow(1 - t, 3);
    if (r.flash && t < 0.25) {
      const gr = g.createRadialGradient(r.x, r.y, 0, r.x, r.y, r.flash);
      gr.addColorStop(0, rgba(r.color, 0.45 * (1 - t / 0.25)));
      gr.addColorStop(1, rgba(r.color, 0));
      g.fillStyle = gr;
      g.fillRect(r.x - r.flash, r.y - r.flash, r.flash * 2, r.flash * 2);
    }
    g.beginPath();
    g.arc(r.x, r.y, r.implode ? 6 + (1 - ease) * r.radius : 6 + ease * r.radius, 0, Math.PI * 2);
    g.strokeStyle = rgba(r.color, r.implode ? 0.7 * Math.min(1, t * 4) * (1 - t * 0.5) : 0.6 * (1 - t));
    g.lineWidth = r.width * (1 - t) + 0.5;
    g.stroke();
  };
  const drawLow = (dt: number) => {
    sizeCanvas(fxLow, ctxLow);
    const g = ctxLow;
    if (lowDrawn) g.clearRect(0, 0, width, height);
    lowDrawn = particles.length > 0 || rings.some((r) => !r.top);
    if (!lowDrawn) return;
    const k = dt / 16.67;
    for (const r of rings) if (!r.top && r.age >= 0) drawRing(g, r, r.age / r.dur);
    for (let i = particles.length - 1; i >= 0; i--) {
      const q = particles[i];
      q.life -= dt / 1000;
      if (q.life <= 0) { particles[i] = particles[particles.length - 1]; particles.pop(); continue; }
      // zero gravity: debris just drifts and slows down
      q.vx *= Math.pow(0.975, k);
      q.vy *= Math.pow(0.975, k);
      q.x += q.vx * k;
      q.y += q.vy * k;
      const a = Math.min(1, (q.life / q.max) * 1.6) * 0.9;
      g.fillStyle = rgba(q.color, a);
      const s = q.glow ? q.size * 1.4 : q.size;
      g.fillRect(q.x - s, q.y - s, s * 2, s * 2);
    }
  };
  const drawPU = (g: CanvasRenderingContext2D, p: PU) => {
    const c = p.kind === 'blast' ? BLAST_C : LIFE_C;
    const remain = clamp((p.end - gt) / p.dur, 0, 1);
    const outer = puOuter(p);
    const charged = p.fill >= 1;
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 90);
    g.save();
    // soft halo so it reads over the logos
    g.beginPath();
    g.arc(p.x, p.y, outer + 6, 0, Math.PI * 2);
    g.fillStyle = 'rgba(5,10,12,0.55)';
    g.fill();
    // shrinking timer ring
    g.beginPath();
    g.arc(p.x, p.y, outer, 0, Math.PI * 2);
    g.strokeStyle = rgba(c, 0.9);
    g.lineWidth = 3;
    g.stroke();
    // timer arc on top of it (remaining time)
    g.beginPath();
    g.arc(p.x, p.y, outer + 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * remain);
    g.strokeStyle = rgba(WHITE, 0.55);
    g.lineWidth = 2;
    g.stroke();
    // inner fill growing up from the bottom of the target
    const r = p.R * p.fill;
    if (r > 0.5) {
      g.beginPath();
      g.arc(p.x, p.y, r, 0, Math.PI * 2);
      g.fillStyle = rgba(c, charged ? 0.55 + pulse * 0.25 : 0.45);
      g.fill();
    }
    // threshold (target) outline
    g.setLineDash(p.kind === 'blast' ? [6, 5] : []);
    g.beginPath();
    g.arc(p.x, p.y, p.R, 0, Math.PI * 2);
    g.strokeStyle = charged ? rgba(WHITE, 0.95) : rgba(WHITE, 0.5);
    g.lineWidth = charged ? 2.5 : 1.5;
    g.stroke();
    g.setLineDash([]);
    // icon
    g.fillStyle = '#fff';
    g.strokeStyle = '#fff';
    g.lineWidth = 3;
    g.lineCap = 'round';
    const s = p.R * 0.38;
    if (p.kind === 'blast') {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + performance.now() / 900;
        g.beginPath();
        g.moveTo(p.x + Math.cos(a) * s * 0.35, p.y + Math.sin(a) * s * 0.35);
        g.lineTo(p.x + Math.cos(a) * s * (i % 2 ? 0.8 : 1.1), p.y + Math.sin(a) * s * (i % 2 ? 0.8 : 1.1));
        g.stroke();
      }
    } else {
      g.beginPath();
      g.moveTo(p.x, p.y + s * 0.9);
      g.bezierCurveTo(p.x - s * 1.4, p.y - s * 0.1, p.x - s * 0.6, p.y - s * 1.2, p.x, p.y - s * 0.4);
      g.bezierCurveTo(p.x + s * 0.6, p.y - s * 1.2, p.x + s * 1.4, p.y - s * 0.1, p.x, p.y + s * 0.9);
      g.fill();
    }
    // labels
    g.font = '10px "Press Start 2P", monospace';
    g.textAlign = 'center';
    g.fillStyle = rgba(c, 1);
    g.fillText(p.kind === 'blast' ? 'BLAST' : '+1 LIFE', p.x, p.y - outer - 16);
    g.fillStyle = '#fff';
    g.fillText(`${Math.max(0, (p.end - gt) / 1000).toFixed(1)}`, p.x, p.y + outer + 24);
    if (charged) {
      g.fillStyle = rgba(c, 0.6 + pulse * 0.4);
      g.fillText('HOLD IT!', p.x, p.y + outer + 40);
    }
    g.restore();
  };
  const drawTop = (dt: number) => {
    sizeCanvas(fxTop, ctxTop);
    const g = ctxTop;
    if (topDrawn) g.clearRect(0, 0, width, height);
    topDrawn = !!pu || !!charge || holes.length > 0 || shielded() || rings.some((r) => r.top);
    // ages for all rings advance here (once per frame)
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.age += dt / 1000;
      if (r.age >= r.dur) { rings.splice(i, 1); continue; }
      if (r.top && r.age >= 0) drawRing(g, r, r.age / r.dur);
    }
    if (holes.length) drawHoles(g);
    if (shielded()) drawShield(g);
    if (pu) drawPU(g, pu);
    if (charge) {
      const s = Math.min(heldFor(), CHARGE.MAX);
      const p = s / CHARGE.MAX, full = s >= CHARGE.MAX;
      if (full && !charge.full) { charge.full = true; playChargeFull(); }
      charge.hum.update(p, full);
      const c = chargeColor(s);
      // centred exactly on the pointer; the excitement shows in the ring's radius, not its position
      const { x, y } = charge;
      const r = CHARGE.RING + (full ? Math.sin(performance.now() / 40) * 1.5 : (Math.random() - 0.5) * p * p * 2);
      g.save();
      g.lineCap = 'round';
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2);
      g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 3; g.stroke();
      g.shadowColor = rgba(c, 0.9); g.shadowBlur = 6 + p * 14;
      g.beginPath(); g.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.001, p));
      g.strokeStyle = rgba(c, 0.95); g.lineWidth = 3 + p * 1.5; g.stroke();
      g.restore();
    }
  };

  /* ============================================================== HUD */
  const hudCache: Record<string, string> = {};
  const setText = (key: string, e: HTMLElement, v: string) => { if (hudCache[key] !== v) { hudCache[key] = v; e.textContent = v; } };
  const updateBuffs = () => {
    el.boost.hidden = boosts === 0;
    el.boost.textContent = `DMG +${boosts * 50}%`;
    el.frenzy.hidden = !frenzy();
  };
  // 5 pips per super-boss cycle: each spawned boss fills one; the next pip fills with score progress
  const updateTrack = () => {
    const inCycle = boss?.super ? 5 : bossCount % 5;
    const prev = bossThreshold(bossCount), next = nextBossAt;
    const part = boss ? 0 : clamp((score - prev) / Math.max(1, next - prev), 0, 1);
    const key = `${inCycle}|${part.toFixed(2)}|${!!boss?.super}`;
    if (hudCache.track === key) return;
    hudCache.track = key;
    el.track.querySelectorAll<HTMLElement>('.survival__pip-fill').forEach((f, i) => {
      const v = i < inCycle ? 1 : i === inCycle ? part : 0;
      f.style.transform = `scaleX(${v})`;
    });
    el.track.classList.toggle('is-imminent', inCycle === 4 && !boss);
    el.track.classList.toggle('is-active', !!boss?.super);
  };
  const updateHud = () => {
    updateTrack();
    if (frenzy()) setText('fz', el.frenzy, `MAX POWER ${((frenzyUntil - gt) / 1000).toFixed(1)}s`);
    setText('score', el.score, String(score).padStart(5, '0'));
    const n = logos.length;
    setText('count', el.count, `${n}/${RULES.OVERFLOW_LIMIT}`);
    el.countWrap.classList.toggle('is-warn', n > RULES.OVERFLOW_LIMIT * 0.85);
    if (boss) {
      const f = clamp(boss.hp / boss.max, 0, 1);
      const fs = f.toFixed(3);
      if (hudCache.bossF !== fs) { hudCache.bossF = fs; el.bossFill.style.transform = `scaleX(${fs})`; }
      const left = Math.max(0, (boss.end - gt) / 1000);
      setText('bossT', el.bossTime, `${left.toFixed(1)}s`);
      const ml = boss.super ? minionsLeft() : 0;
      setText('bossHp', el.bossHp, ml ? `SHIELD · ${ml} MINION${ml > 1 ? 'S' : ''}` : `${Math.ceil(Math.max(0, boss.hp))}/${boss.max}`);
      el.boss.classList.toggle('is-urgent', left < 8);
    }
    if (overflowEnd !== null) {
      el.overflow.hidden = false;
      setText('ovT', el.overflowTime, Math.max(0, (overflowEnd - gt) / 1000).toFixed(1));
      setText('ovN', el.overflowCount, `${n} / ${RULES.OVERFLOW_LIMIT} LOGOS`);
    } else if (!el.overflow.hidden) el.overflow.hidden = true;
  };

  /* ============================================================= step */
  const confine = () => {
    const all = boss ? [...logos, boss.logo] : logos;
    for (const l of all) {
      const { body } = l;
      const r = Math.max(l.w, l.h) / 2;
      let { x: vx, y: vy } = body.velocity;
      let sp = Math.hypot(vx, vy);
      if (sp > MAX_SPEED) { vx = (vx / sp) * MAX_SPEED; vy = (vy / sp) * MAX_SPEED; sp = MAX_SPEED; Body.setVelocity(body, { x: vx, y: vy }); }
      // keep floating: anything slower than its cruise speed is eased back up
      if (body !== grab.body && sp < l.cruise) {
        if (sp < 0.05) { const a = Math.random() * Math.PI * 2; vx = Math.cos(a) * 0.1; vy = Math.sin(a) * 0.1; sp = 0.1; }
        const k = lerp(sp, l.cruise, 0.04) / sp;
        Body.setVelocity(body, { x: vx * k, y: vy * k });
        vx *= k; vy *= k;
      }
      const { x, y } = body.position;
      const cx = clamp(x, r, width - r), cy = clamp(y, r, height - r);
      if (cx !== x || cy !== y) {
        Body.setPosition(body, { x: cx, y: cy });
        Body.setVelocity(body, { x: cx !== x ? -vx : vx, y: cy !== y ? -vy : vy });
      }
    }
  };
  const stepGolden = () => {
    for (const l of logos) {
      if (l.golden && gt > l.goldUntil) { l.golden = false; l.el.classList.remove('is-golden'); }
      // red hunters steer hard toward the pointer
      if (l.red && l.body !== grab.body && gt - l.born > GRACE) {
        const dx = ptrX - l.body.position.x, dy = ptrY - l.body.position.y;
        const d = Math.hypot(dx, dy) || 1;
        const sp = l.swarm && swarmCenter ? 1.2 : 7;
        const tx = l.swarm && swarmCenter ? (swarmCenter.x + (l.body.position.x - swarmCenter.x) / (Math.hypot(l.body.position.x - swarmCenter.x, l.body.position.y - swarmCenter.y) || 1) * 85 - l.body.position.x) : dx / d * sp;
        const ty = l.swarm && swarmCenter ? (swarmCenter.y + (l.body.position.y - swarmCenter.y) / (Math.hypot(l.body.position.x - swarmCenter.x, l.body.position.y - swarmCenter.y) || 1) * 85 - l.body.position.y) : dy / d * sp;
        Body.setVelocity(l.body, { x: lerp(l.body.velocity.x, tx, 0.16), y: lerp(l.body.velocity.y, ty, 0.16) });
        // touching the cursor shoves it (a decaying kick, not a stop)
        if (gt >= l.nextJink) {
          const px = ptrX - l.body.position.x, py = ptrY - l.body.position.y;
          const pd = Math.hypot(px, py);
          if (pd < l.w / 2 + 26 && pd > 1) {
            l.nextJink = gt + 350;
            shoveX += (px / pd) * 34;
            shoveY += (py / pd) * 34;
            const m = Math.hypot(shoveX, shoveY);
            if (m > 80) { shoveX = (shoveX / m) * 80; shoveY = (shoveY / m) * 80; }
          }
        }
      }
      // purple logos shed violet particles
      if (l.purple && gt >= l.nextJink) {
        l.nextJink = gt + 70;
        const a = Math.random() * Math.PI * 2, max = 0.5 + Math.random() * 0.5;
        particles.push({
          x: l.body.position.x + Math.cos(a) * l.w * 0.45, y: l.body.position.y + Math.sin(a) * l.h * 0.45,
          vx: Math.cos(a) * 0.8, vy: Math.sin(a) * 0.8, life: max, max,
          size: 0.8 + Math.random() * 1.4, color: PURPLE, glow: true,
        });
      }
      // rainbow logos dart off in a new random direction every few hundred ms
      if (l.rainbow && gt >= l.nextJink && l.body !== grab.body) {
        l.nextJink = gt + 250 + Math.random() * 450;
        const a = Math.random() * Math.PI * 2, v = 4 + Math.random() * 4;
        Body.setVelocity(l.body, { x: Math.cos(a) * v, y: Math.sin(a) * v });
        Body.setAngularVelocity(l.body, (Math.random() - 0.5) * 0.3);
      }
    }
    if (el.frenzy && !el.frenzy.hidden !== frenzy()) updateBuffs();
  };
  const stepSpawns = () => {
    if (boss?.super) { nextSpawn = gt + spawnGap(); return; } // the super boss fight is just you, him and his minions
    if (gt >= nextSpawn) {
      const n = batchNow();
      for (let i = 0; i < n; i++) spawnOne();
      nextSpawn = gt + spawnGap();
    }
    // never let the arena go quiet
    if (logos.length < floorPop()) spawnOne();
    if (!boss && score >= nextBossAt) spawnBoss();
  };
  const stepTimers = () => {
    // boss clock
    if (boss) {
      const left = Math.ceil((boss.end - gt) / 1000);
      if (left <= 5 && left !== boss.lastTick) { boss.lastTick = left; playAlarm(); }
      if (gt >= boss.end) endBoss(false);
    }
    // overflow
    if (logos.length > RULES.OVERFLOW_LIMIT) {
      if (overflowEnd === null) { overflowEnd = gt + RULES.OVERFLOW_TIME; overflowSec = -1; }
      const sec = Math.ceil((overflowEnd - gt) / 1000);
      if (sec !== overflowSec) { overflowSec = sec; playAlarm(); }
      if (gt >= overflowEnd) {
        overflowEnd = null;
        // purge the oldest extras so one overflow can't chain into several lost lives
        const extra = logos.length - RULES.OVERFLOW_PURGE_TO;
        logos.slice(0, Math.max(0, extra)).forEach((l) => kill(l, false));
        loseLife('OVERFLOW');
      }
    } else overflowEnd = null;
    // power-up checks, anchored to the game clock
    while (gt >= checkIndex * RULES.CHECK_EVERY && !over) { runCheck(checkIndex); checkIndex++; }
  };

  // the stage scales around the ambush centre; matter's mouse is told the inverse scale
  const applyZoom = () => {
    if (!stage) return;
    if (zoom === 1) { stage.style.transform = ''; stage.style.transformOrigin = ''; }
    else { stage.style.transformOrigin = `${zoomOX}px ${zoomOY}px`; stage.style.transform = `scale(${zoom.toFixed(4)})`; }
    if (mouse) Mouse.setScale(mouse, { x: 1 / zoom, y: 1 / zoom });
  };
  const toView = (x: number, y: number) => ({ x: zoomOX + (x - zoomOX) * zoom, y: zoomOY + (y - zoomOY) * zoom });
  const toStage = (x: number, y: number) => ({ x: zoomOX + (x - zoomOX) / zoom, y: zoomOY + (y - zoomOY) / zoom });
  const lastTf = new WeakMap<HTMLElement, string>();
  const render = () => {
    const all = boss ? [...logos, boss.logo] : logos;
    for (const { el: e, body, w, h } of all) {
      const t = `translate(${(body.position.x - w / 2).toFixed(1)}px,${(body.position.y - h / 2).toFixed(1)}px) rotate(${body.angle.toFixed(3)}rad)`;
      if (lastTf.get(e) !== t) { lastTf.set(e, t); e.style.transform = t; }
    }
  };

  const tick = (now: number) => {
    raf = 0;
    if (!open || paused) return;
    const dt = Math.min(now - last, 1000 / 30);
    last = now;
    if (running) {
      const step = Math.min(dt, 1000 / 60);
      gt += dt;
      Engine.update(engine, step);
      applyDamage();
      stepGolden();
      stepPU(dt);
      stepHoles(dt);
      { const f = Math.pow(0.88, dt / 16.67); shoveX *= f; shoveY *= f; }
      if (swarmCenter && !logos.some((o) => o.swarm)) { swarmCenter = null; root.classList.remove('is-trapped'); toast('FREE!', 'is-good'); }
      stepTimers();
      if (running) stepSpawns();
      confine();
      render();
      updateHud();
    }
    { const target = swarmCenter && running ? 1.3 : 1; if (zoom !== target) { zoom = lerp(zoom, target, 1 - Math.pow(0.9, dt / 16.67)); if (Math.abs(target - zoom) < 0.002) zoom = target; applyZoom(); } }
    drawLow(dt);
    drawTop(dt);
    // after game over keep animating only until the last effects have faded
    if (running || lowDrawn || topDrawn || rings.length || zoom !== 1) raf = requestAnimationFrame(tick);
  };
  const startLoop = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } };

  /* ======================================================= lifecycle */
  const clearRun = () => {
    run++;
    endCharge();
    tap = null;
    release();
    if (pu) pu.resolved = true;
    pu = null;
    for (const l of logos) removeLogo(l);
    logos = [];
    if (boss) removeLogo(boss.logo);
    boss = null;
    byBody.clear();
    pending.clear();
    particles.length = 0;
    rings.length = 0;
    overflowEnd = null;
    stage.querySelectorAll('.survival__plus').forEach((e) => e.remove());
    el.toasts.textContent = '';
  };
  const startRun = () => {
    clearRun();
    gt = 0; score = 0; lives = RULES.LIVES; lostLife = false; kills = 0; boosts = 0; frenzyUntil = 0; holes = []; shoveX = shoveY = 0;
    bossCount = 0; nextBossAt = bossThreshold(1); checkIndex = 1; nextSpawn = 1200; swarmCenter = null; zoom = 1; applyZoom(); root.classList.remove('is-trapped');
    over = false; paused = false; running = true;
    for (const k in hudCache) delete hudCache[k];
    el.boss.hidden = true;
    el.overflow.hidden = true;
    el.over.hidden = true;
    el.pause.hidden = true;
    root.classList.remove('is-over', 'is-hurt', 'is-heal');
    showLives();
    updateBuffs();
    for (let i = 0; i < 12; i++) {
      const base = randomBase();
      makeLogo(base, base + Math.random() * (width - base * 2), 80 + base + Math.random() * (height - base * 2 - 80));
    }
    toast('SURVIVE', '');
    updateHud();
    render();
    startLoop();
  };
  function gameOver() {
    if (over) return;
    over = true;
    running = false;
    // cancel everything that could still fire
    if (pu) pu.resolved = true;
    pu = null;
    overflowEnd = null;
    endCharge();
    tap = null;
    release();
    pending.clear();
    frenzyUntil = 0;
    holes = [];
    swarmCenter = null;
    root.classList.remove('is-trapped');
    el.boss.hidden = true;
    el.overflow.hidden = true;
    el.frenzy.hidden = true;
    playGameOver();
    el.overScore.textContent = String(score).padStart(5, '0');
    el.overStats.textContent = `${kills} logos · ${bossCount} boss${bossCount === 1 ? '' : 'es'} · ${Math.floor(gt / 60000)}:${String(Math.floor(gt / 1000) % 60).padStart(2, '0')}`;
    root.classList.add('is-over');
    el.over.hidden = false;
    (el.over.querySelector('button') as HTMLButtonElement | null)?.focus({ preventScroll: true });
  }
  const pause = () => {
    if (!open || paused || over) return;
    paused = true;
    endCharge(); // a held charge is dropped, not fired
    tap = null;
    pu?.holds.clear();
    release();
    cancelAnimationFrame(raf);
    raf = 0;
    el.pause.hidden = false;
  };
  const resume = () => {
    if (!open || !paused) return;
    if (document.hidden) return;
    paused = false;
    el.pause.hidden = true;
    if (enteredFs && !document.fullscreenElement) requestFs();
    startLoop();
  };

  const requestFs = () => {
    const d = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    try {
      if (d.requestFullscreen) d.requestFullscreen({ navigationUI: 'hide' }).then(() => { enteredFs = true; }, () => {});
      else if (d.webkitRequestFullscreen) { d.webkitRequestFullscreen(); enteredFs = true; }
    } catch { /* not supported: the fixed overlay still fills the viewport */ }
  };
  const exitFs = () => {
    const d = document as Document & { webkitExitFullscreen?: () => void; webkitFullscreenElement?: Element };
    if (d.fullscreenElement) d.exitFullscreen().catch(() => {});
    else if (d.webkitFullscreenElement) d.webkitExitFullscreen?.();
  };

  const openGame = () => {
    if (open) return;
    build();
    open = true;
    enteredFs = false;
    html.classList.add('survival-open');
    root.hidden = false;
    setCursorResist((x, y) => resistRef(x, y));
    requestFs();
    window.dispatchEvent(new Event('viewchange')); // the card game & other home loops pause
    requestAnimationFrame(() => {
      measure();
      startRun();
    });
  };
  const closeGame = () => {
    if (!open) return;
    open = false;
    running = false;
    paused = false;
    over = false;
    cancelAnimationFrame(raf);
    raf = 0;
    clearRun();
    root.hidden = true;
    root.classList.remove('is-over');
    html.classList.remove('survival-open');
    setCursorResist(null);
    exitFs();
    enteredFs = false;
    window.dispatchEvent(new Event('viewchange')); // home loops resume
    trigger.focus({ preventScroll: true });
  };

  const measure = () => {
    const w = root.clientWidth, h = root.clientHeight;
    if (w === width && h === height) return;
    width = w; height = h;
    buildWalls();
    if (open) confine();
  };

  /* ============================================================ build */
  function build() {
    if (built) return;
    built = true;
    root = document.createElement('div');
    root.className = 'survival';
    root.hidden = true;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Logo survival');
    const heart = pixelIcon(PIXEL_HEART, 21);
    root.innerHTML = `
      <div class="survival__cam"><div class="survival__stage">
        <canvas class="survival__fx survival__fx--low" aria-hidden="true"></canvas>
        <canvas class="survival__fx survival__fx--top" aria-hidden="true"></canvas>
      </div></div>
      <div class="survival__hud">
        <div class="survival__left">
          <span class="survival__score" aria-live="polite">00000</span>
          <span class="survival__buffs"><span class="survival__boost" hidden></span><span class="survival__frenzy" hidden></span></span>
          <span class="survival__lives" role="img">${[0, 1, 2].map(() => `<span class="survival__heart">${heart}</span>`).join('')}</span>
        </div>
        <div class="survival__boss" hidden>
          <div class="survival__boss-row"><span class="survival__boss-name"><span class="survival__skull">${pixelIcon(PIXEL_SKULL, 14)}</span><span class="survival__boss-label">BOSS</span></span><span class="survival__boss-hp"></span><span class="survival__boss-time">30.0s</span></div>
          <div class="survival__boss-bar"><span class="survival__boss-fill"></span></div>
        </div>
        <div class="survival__right">
          <span class="survival__count"><span class="survival__count-label">LOGOS</span> <span class="survival__count-n">0/50</span></span>
          <button class="survival__btn survival__mute" type="button" aria-label="Mute game sounds">${muteIcons}</button>
          <button class="survival__btn survival__pausebtn" type="button" aria-label="Pause">${icon('pause')}</button>
          <button class="survival__btn survival__exit" type="button" aria-label="Exit survival mode">${icon('close')}</button>
        </div>
      </div>
      <div class="survival__overflow" hidden role="alert">
        <span class="survival__overflow-title">OVERFLOW</span>
        <span class="survival__overflow-time">3.0</span>
        <span class="survival__overflow-count"></span>
      </div>
      <div class="survival__toasts" aria-live="polite"></div>
      <div class="survival__track" aria-label="Bosses until the super boss">
        ${[0, 1, 2, 3, 4].map((i) => `<span class="survival__pip${i === 4 ? ' is-final' : ''}"><span class="survival__pip-fill"></span></span>`).join('')}
        <span class="survival__track-skull">${pixelIcon(PIXEL_SKULL, 18)}</span>
      </div>
      <div class="survival__menu survival__pause" hidden>
        <div class="survival__panel">
          <p class="survival__title">PAUSED</p>
          <div class="survival__actions">
            <button class="survival__action is-primary" type="button" data-act="resume">Resume</button>
            <button class="survival__action" type="button" data-act="home">Back to Homepage</button>
          </div>
        </div>
      </div>
      <div class="survival__menu survival__over" hidden>
        <div class="survival__panel">
          <p class="survival__title">GAME OVER</p>
          <p class="survival__final"></p>
          <p class="survival__stats"></p>
          <div class="survival__actions">
            <button class="survival__action is-primary" type="button" data-act="again">Play Again</button>
            <button class="survival__action" type="button" data-act="home">Back to Homepage</button>
          </div>
        </div>
      </div>`;
    document.body.append(root);
    const q = (s: string) => root.querySelector<HTMLElement>(s)!;
    stage = q('.survival__stage');
    fxLow = q('.survival__fx--low') as HTMLCanvasElement;
    fxTop = q('.survival__fx--top') as HTMLCanvasElement;
    ctxLow = fxLow.getContext('2d')!;
    ctxTop = fxTop.getContext('2d')!;
    el = {
      score: q('.survival__score'), boost: q('.survival__boost'), frenzy: q('.survival__frenzy'), lives: q('.survival__lives'), boss: q('.survival__boss'),
      bossName: q('.survival__boss-name'), bossHp: q('.survival__boss-hp'), bossTime: q('.survival__boss-time'),
      bossFill: q('.survival__boss-fill'), bossLabel: q('.survival__boss-label'), track: q('.survival__track'), countWrap: q('.survival__count'), count: q('.survival__count-n'),
      overflow: q('.survival__overflow'), overflowTime: q('.survival__overflow-time'), overflowCount: q('.survival__overflow-count'),
      toasts: q('.survival__toasts'), pause: q('.survival__pause'), over: q('.survival__over'),
      overScore: q('.survival__over .survival__final'), overStats: q('.survival__over .survival__stats'),
    };

    // physics mouse on the stage only (HUD and menus sit outside it)
    mouse = Mouse.create(stage);
    const m = mouse as unknown as { mousewheel: EventListener; element: HTMLElement };
    m.element.removeEventListener('wheel', m.mousewheel);
    m.element.removeEventListener('mousewheel', m.mousewheel);
    m.element.removeEventListener('DOMMouseScroll', m.mousewheel);
    grab = MouseConstraint.create(engine, { mouse, constraint: { stiffness: 0.2, damping: 0.1, render: { visible: false } } });
    Composite.add(engine.world, grab);
    Events.on(grab, 'startdrag', (ev) => {
      const e = ev as unknown as { body: Matter.Body };
      if (byBody.get(e.body.id)?.boss) { release(); return; } // bosses can't be picked up
      root.classList.add('is-grabbing');
    });
    Events.on(grab, 'enddrag', () => root.classList.remove('is-grabbing'));

    // collisions: hard impacts hurt (thrown logos into the boss included), with soft knocks
    let hitsThisFrame = 0;
    const lastHit = new Map<number, number>();
    Events.on(engine, 'beforeUpdate', () => { hitsThisFrame = 0; });
    Events.on(engine, 'collisionStart', (ev) => {
      const now = performance.now();
      for (const pair of ev.pairs) {
        const { bodyA, bodyB, collision } = pair;
        const n = collision.normal;
        const rel = Math.abs((bodyA.velocity.x - bodyB.velocity.x) * n.x + (bodyA.velocity.y - bodyB.velocity.y) * n.y);
        if (rel > 7) {
          const dmg = (rel - 7) * 0.009;
          const a = byBody.get(bodyA.id), b = byBody.get(bodyB.id);
          if (a) damage(a, dmg, dmg * 0.6);
          if (b) damage(b, dmg, dmg * 0.6);
        }
        if (rel < 2 || hitsThisFrame >= 2) continue;
        const mover = bodyA.isStatic ? bodyB : bodyA;
        if (now - (lastHit.get(mover.id) ?? 0) < 80) continue;
        lastHit.set(mover.id, now);
        if (lastHit.size > 400) lastHit.clear();
        hitsThisFrame++;
        playHit(Math.min(1, (rel - 2) / 20), 0.5);
      }
    });

    /* ---------- pointer routing: power-up presses never reach the attack controls ---------- */
    // red hunters drag the pointer toward themselves; a swarm pins it to its centre.
    // The stage fills the viewport, so stage coords == cursor viewport coords.
    // x, y are viewport coords (the overlay sits at 0,0); free movement while paused / over
    const resistAt = (x: number, y: number) => {
      if (!running || paused || over) return { dx: 0, dy: 0 };
      if (swarmCenter) {
        // confined inside the ring: you can move (and get bounced) but not leave it
        const c = toView(swarmCenter.x, swarmCenter.y);
        const dx = x - c.x, dy = y - c.y;
        const d = Math.hypot(dx, dy);
        const R = 55 * zoom;
        let tx = x, ty = y;
        if (d > R) { tx = c.x + (dx / d) * R; ty = c.y + (dy / d) * R; }
        return { dx: tx - x + shoveX * 0.5, dy: ty - y + shoveY * 0.5 };
      }
      let dx = shoveX, dy = shoveY;
      for (const l of logos) {
        if (!l.red) continue;
        const v = toView(l.body.position.x, l.body.position.y);
        const lx = v.x - x, ly = v.y - y;
        const d = Math.hypot(lx, ly);
        if (d > 160 || d < 1) continue;
        const k = (1 - d / 160) * 15;
        dx += (lx / d) * k;
        dy += (ly / d) * k;
      }
      const m = Math.hypot(dx, dy);
      if (m > 90) { dx = (dx / m) * 90; dy = (dy / m) * 90; }
      return { dx, dy };
    };
    const local = (cx: number, cy: number) => {
      const p0 = toStage(cx, cy);
      ptrX = clamp(p0.x, 0, width); ptrY = clamp(p0.y, 0, height);
      const o = resistAt(cx, cy);
      const p = toStage(cx + o.dx, cy + o.dy);
      return { x: clamp(p.x, 0, width), y: clamp(p.y, 0, height) };
    };
    resistRef = resistAt;
    const puPointers = new Set<number>();
    // capture phase on the root runs before matter's own listeners on the stage
    root.addEventListener('pointerdown', (e) => {
      if (!stage.contains(e.target as Node)) return;
      const { x, y } = local(e.clientX, e.clientY);
      if (!running) { e.stopPropagation(); return; }
      if (inPU(x, y)) {
        e.stopPropagation();
        e.preventDefault();
        puPointers.add(e.pointerId);
        pu!.holds.set(e.pointerId, { x, y });
        puClick();
        try { stage.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      }
    }, { capture: true });
    const blockIfPU = (cx: number, cy: number, e: Event) => {
      const { x, y } = local(cx, cy);
      if (!running || inPU(x, y)) { e.stopPropagation(); if (e.cancelable) e.preventDefault(); }
    };
    root.addEventListener('mousedown', (e) => { if (stage.contains(e.target as Node)) blockIfPU(e.clientX, e.clientY, e); }, { capture: true });
    root.addEventListener('touchstart', (e) => {
      if (!stage.contains(e.target as Node)) return;
      const t = e.changedTouches[0];
      if (t) blockIfPU(t.clientX, t.clientY, e);
    }, { capture: true, passive: false });

    // standard attack (bubble phase: only reached when the press was not on a power-up)
    stage.addEventListener('pointerdown', (e) => {
      if (!running || e.button !== 0 || puPointers.has(e.pointerId)) return;
      const { x, y } = local(e.clientX, e.clientY);
      if (frenzy()) { // rainbow reward: every press is an instant full-charge blast
        release();
        explode(x, y, 1, TIER_COLORS[3], TIER_DMG[3]);
        playBoom(3);
        return;
      }
      const bodies = logos.map((l) => l.body);
      if (boss) bodies.push(boss.logo.body);
      const hit = Query.point(bodies, { x, y });
      if (!hit.length || (boss && hit[0] === boss.logo.body)) {
        endCharge();
        charge = { x, y, t0: performance.now(), id: e.pointerId, hum: startChargeHum(), full: false };
        root.classList.add('is-charging');
        grab.collisionFilter.mask = 0;
      } else {
        tap = { x, y, cx: e.clientX, cy: e.clientY, t: performance.now(), id: e.pointerId };
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (!open) return;
      { const p0 = toStage(e.clientX, e.clientY); ptrX = clamp(p0.x, 0, width); ptrY = clamp(p0.y, 0, height); }
      if (puPointers.has(e.pointerId) && pu) {
        const h = pu.holds.get(e.pointerId);
        if (h) { const p = local(e.clientX, e.clientY); h.x = p.x; h.y = p.y; }
      }
      if (charge && e.pointerId === charge.id) { const p = local(e.clientX, e.clientY); charge.x = p.x; charge.y = p.y; }
      if (grab?.body) {
        const p = local(e.clientX, e.clientY);
        mouse.position.x = mouse.absolute.x = p.x;
        mouse.position.y = mouse.absolute.y = p.y;
      }
    });
    const up = (e: PointerEvent) => {
      if (!open) return;
      if (puPointers.delete(e.pointerId)) { pu?.holds.delete(e.pointerId); return; } // power-up press: nothing else
      if (charge && e.pointerId === charge.id) fireCharge();
      if (tap && tap.id === e.pointerId) {
        const quick = performance.now() - tap.t < 220;
        const still = Math.hypot(e.clientX - tap.cx, e.clientY - tap.cy) < 6;
        if (quick && still && running) { release(); explode(tap.x, tap.y); playBoom(0); }
        tap = null;
      }
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', (e) => {
      if (!open) return;
      if (puPointers.delete(e.pointerId)) pu?.holds.delete(e.pointerId);
      if (charge && e.pointerId === charge.id) endCharge();
      if (tap?.id === e.pointerId) tap = null;
    });
    window.addEventListener('mouseup', () => { if (open) release(); });
    window.addEventListener('touchend', () => { if (open) release(); });

    /* ---------- HUD buttons & menus ---------- */
    const muteBtn = q('.survival__mute');
    const showMute = (mu: boolean) => {
      muteBtn.classList.toggle('is-muted', mu);
      muteBtn.setAttribute('aria-pressed', String(mu));
      muteBtn.setAttribute('aria-label', mu ? 'Unmute game sounds' : 'Mute game sounds');
    };
    showMute(isGameMuted());
    onGameMuteChange(showMute);
    muteBtn.addEventListener('click', () => setGameMuted(!isGameMuted()));
    q('.survival__pausebtn').addEventListener('click', () => (paused ? resume() : pause()));
    q('.survival__exit').addEventListener('click', closeGame);
    root.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => {
      b.addEventListener('click', () => {
        const act = b.dataset.act;
        if (act === 'resume') resume();
        else if (act === 'again') { if (enteredFs && !document.fullscreenElement) requestFs(); startRun(); }
        else if (act === 'home') closeGame();
      });
    });
    root.addEventListener('keydown', (e) => {
      if ((e.key === 'p' || e.key === 'P') && !over) { paused ? resume() : pause(); }
    });

    /* ---------- focus, visibility, fullscreen, resize ---------- */
    document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
    window.addEventListener('blur', () => pause());
    const fsChange = () => {
      const d = document as Document & { webkitFullscreenElement?: Element };
      const fs = d.fullscreenElement || d.webkitFullscreenElement;
      if (fs) enteredFs = true;
      else if (open && enteredFs) pause(); // user left fullscreen (Esc / gesture): pause, let them choose
    };
    document.addEventListener('fullscreenchange', fsChange);
    document.addEventListener('webkitfullscreenchange', fsChange);
    new ResizeObserver(() => { if (open) measure(); }).observe(root);
  }

  trigger.addEventListener('click', openGame);

  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__survival = {
      powerUp: (k: 'blast' | 'life' = 'blast') => spawnPU(k),
      boss: () => { if (!boss) spawnBoss(); },
      superBoss: () => { if (!boss) { bossCount = 4; spawnBoss(); } },
      hole: () => blackHole(width / 2, height / 2),
      swarm: () => { const l = makeLogo(randomBase(), width / 2, height / 2, { red: true }); startSwarm(l); },
      score: (n: number) => { score += n; },
      spawn: (n = 10) => { for (let i = 0; i < n; i++) spawnOne(); },
      state: () => ({ gt, score, lives, logos: logos.length, boss: boss ? { hp: boss.hp, max: boss.max } : null, pu: pu ? { kind: pu.kind, fill: pu.fill } : null, paused, over }),
    };
  }
}
