/**
 * Fullscreen survival mode for the logo mini-game.
 *
 * A separate game instance in a fixed overlay (the small card game is paused meanwhile):
 * zero gravity, ever-growing waves of tougher logos, a boss every 500 points (30 s to beat
 * it), an overflow limit (more than 75 logos → 3 s to clear them), three lives and two
 * power-ups (spin-to-blast / extra life).
 *
 * Combat: a level-based shooter. The Blaster fires on its own at the nearest logo; kills drop
 * XP orbs that the cursor collects; every level-up pauses the game for a choice of 3 upgrades
 * (game/upgrades.ts) that add damage, new weapons (game/arsenal.ts) and abilities. A click sets
 * off an explosion (cooldown). Wardens make every other logo tougher until they die.
 */
import Matter from 'matter-js';
// the game's pixel font, self-hosted so it never falls back to a smooth font
import '@fontsource/press-start-2p/latin-400.css';
import {
  playHit, playBoom, playChargeFull, startChargeHum, playDeath, playNuke,
  playBossSpawn, playBossDown, playBossHit, playLifeLost, playLifeGain,
  playPowerSpawn, playPowerFail, playAlarm, playGameOver,
  playShoot, playZap, playPickup, playLevelUp, playPick, playCardHover,
  isGameMuted, setGameMuted, onGameMuteChange,
} from './audio';
import { getKnobs } from './perf';
import { setCursorResist } from './cursor';
import { gameRecord, personalBest } from './record';
import { createArsenal, type Target as ArsTarget } from './game/arsenal';
import { UPGRADES, BY_ID, RARITY, computeStats, rollCards, xpNeed, lv, type Levels, type Card, type Stats, type UpgradeId } from './game/upgrades';
import { iconSvg } from './game/icons';

const { Engine, Bodies, Body, Composite, Events } = Matter;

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
  CHECK_EVERY: 30000, // power-up spawn checks (spin every check, life every 2nd)
  BLAST_CHANCE: 0.3,
  LIFE_CHANCE: 0.1,
  PU_TIME: 5000,
  PU_MAX_FILL: 1.2, // inner circle may overshoot the threshold by 20 %
  RED_AFTER: 1500, // red hunters only spawn once the score reaches this
  MAX_POWER_TIME: 10000, // rainbow logo: maximum power for 10 s
  SPIN_TURNS: 1.4, // spin power-up: turns per second the cursor must reach on the ring
  SPIN_HOLD: 200, // … and keep up for this long (ms)
  WARDEN_AFTER: 1500, // Wardens appear once the score reaches this …
  WARDEN_EVERY: 45000, // … and again this long after the last one died
  WARDEN_BUFF: 1.6, // while one lives, every other logo has +60 % health
};
// a basic logo at the start of a run has 100 HP = shrinking from size 1 to DEATH_SIZE
const HP = (1 - DEATH_SIZE) / 100;
type RGB0 = [number, number, number];
const HEAT: RGB0[] = [[235, 240, 245], [255, 226, 120], [255, 150, 40], [255, 80, 30]];
const heatColor = (p: number): RGB0 => {
  const t = Math.max(0, Math.min(1, p)) * (HEAT.length - 1);
  const i = Math.min(HEAT.length - 2, Math.floor(t)), k = t - i, a = HEAT[i], c = HEAT[i + 1];
  return [a[0] + (c[0] - a[0]) * k, a[1] + (c[1] - a[1]) * k, a[2] + (c[2] - a[2]) * k];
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
    green: boolean; rainbow: boolean; nextJink: number; red: boolean; purple: boolean; minion: boolean;
    warden: boolean; slowUntil: number; slow: number;
  };
  type Boss = { logo: Logo; hp: number; max: number; end: number; index: number; lastFlash: number; lastTick: number; super: boolean };
  type PU = {
    kind: 'spin' | 'life'; x: number; y: number; R: number; start: number; end: number; dur: number;
    fill: number; holds: Map<number, { x: number; y: number }>; resolved: boolean;
    // spin: the cursor is held on a circular track while the player spins round it
    locked: boolean; ang: number | null; omega: number; okSince: number | null; hum: ReturnType<typeof startChargeHum> | null;
  };
  type Particle = { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: RGB; glow: boolean };
  type Ring = { x: number; y: number; age: number; radius: number; color: RGB; dur: number; flash: number; width: number; top: boolean; implode?: boolean };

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
  // progression
  let levels: Levels = {};
  let stats: Stats = computeStats({});
  let plvl = 1, xp = 0, levelsWaiting = 0, choosing = false, rerollsUsed = 0;
  let cards: Card[] = [];
  let shieldReadyAt = 0, secondWindUsed = false, bangReadyAt = 0;
  let warden: Logo | null = null, nextWardenAt = 0;
  const swarmCenter: { x: number; y: number } | null = null; // (the old red ambush is gone)
  let holes: { x: number; y: number; end: number; radius: number }[] = [];
  let shieldHit = 0;
  let zoom = 1, zoomOX = 0, zoomOY = 0; // camera zoom onto a red ambush
  let shoveX = 0, shoveY = 0; // decaying push from red-logo hits on the cursor
  let ptrX = 0, ptrY = 0; // last pointer position in stage coords
  let resistRef: (x: number, y: number) => { dx: number; dy: number } = () => ({ dx: 0, dy: 0 });
  let frenzyUntil = 0; // rainbow reward: maximum power until this game time
  const frenzy = () => running && gt < frenzyUntil;
  let checkIndex = 1;
  let nextSpawn = 0;
  let overflowEnd: number | null = null, overflowSec = -1;
  let anchorX = 0, anchorY = 0; // the cursor as the player sees it, stage coords
  let clientX = -1, clientY = -1; // last pointer position (viewport), tracked even while closed
  let lastBoomSound = 0;
  const prof = { engine: 0, weapons: 0, draw: 0, frames: 0 };
  let runToken: Promise<string | null> | null = null;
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

  /* ======================================================== difficulty */
  const minutes = () => gt / 60000;
  // 0 → ~1 over the first several minutes / couple of thousand points, then keeps creeping up
  const level = () => minutes() / 4 + score / 2500;
  const sizeScale = () => clamp(Math.min(width, height) / 760, 0.62, 1.15);
  // toughness: a capped time/score ramp plus an uncapped score term, so health keeps climbing
  const toughNow = () => (1 + Math.min(3, level() * 1.4) + score / 2500) * (1 + 0.06 * (plvl - 1));
  const cruiseNow = () => (1.1 + Math.min(2.2, level() * 1.2)) * (0.75 + Math.random() * 0.5);
  const spawnGap = () => Math.max(300, 1500 - minutes() * 200 - score * 0.15) / (1 + 0.04 * (plvl - 1));
  const batchNow = () => Math.min(5, 1 + Math.floor(minutes() / 1.5) + Math.floor(score / 900));
  const floorPop = () => Math.min(22, 8 + Math.floor(minutes() * 2.5));

  /* ============================================================= logos */
  const tierClass = (t: number) => (t >= 3.4 ? 't3' : t >= 2.4 ? 't2' : t >= 1.6 ? 't1' : '');
  const makeLogo = (base: number, x: number, y: number, opts: { boss?: boolean; golden?: boolean; red?: boolean; purple?: boolean; minion?: boolean; warden?: boolean } = {}) => {
    // special rolls: purple 1/200, rainbow 1/100, green 1/100, red 1/20 (score ≥ 1500), golden 1/30
    const roll = Math.random();
    const forced = opts.boss || opts.golden || opts.red || opts.purple || opts.minion || opts.warden;
    const purple = !!opts.purple || (!forced && roll < 1 / 200);
    const rainbow = !forced && !purple && roll < 1 / 200 + 1 / 100;
    const green = !forced && !purple && !rainbow && roll < 1 / 200 + 2 / 100;
    const red = !!opts.red || (!forced && !purple && !rainbow && !green && score >= RULES.RED_AFTER && roll < 1 / 200 + 2 / 100 + 1 / 20);
    const golden = !opts.boss && !opts.minion && !opts.warden && !purple && !rainbow && !green && !red && (opts.golden || Math.random() < 1 / 30);
    // specials are bigger and tougher: green/rainbow +75 % size & health, purple 2× size/mass & 3× hp, red 2× hp
    if (green || rainbow) base = Math.round(base * 1.75);
    if (purple) base = Math.round(base * 2);
    if (opts.warden) base = Math.round(base * 1.9);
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
    const tough = opts.boss ? 1 : toughNow() * (opts.warden ? 10 : purple ? 3 : red ? 3 : opts.minion ? 3 : green || rainbow ? 1.75 : 1);
    const l: Logo = {
      el: e, body, base, hp: 1, w, h, born: gt, tough, golden, goldUntil: gt + GRACE + 5000,
      cruise: opts.boss ? 0.8 : opts.warden ? 0.55 : rainbow ? 4.5 : red ? 6.5 : purple ? 0.8 : cruiseNow(), boss: !!opts.boss,
      green, rainbow, nextJink: 0, red, purple, minion: !!opts.minion, warden: !!opts.warden, slowUntil: 0, slow: 0,
    };
    if (opts.minion) { l.cruise = 1; e.classList.add('is-minion'); }
    if (opts.warden) e.classList.add('is-warden');
    if (golden) e.classList.add('is-golden');
    if (green) e.classList.add('is-green');
    if (rainbow) e.classList.add('is-rainbow');
    if (red) e.classList.add('is-red');
    if (purple) e.classList.add('is-purple');
    const tc = tierClass(tough);
    if (tc && !green && !rainbow && !red && !purple && !opts.minion && !opts.warden) e.classList.add(tc);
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
  };
  // the Warden: a big, slow, very tough logo that makes every other logo 60 % tougher
  const spawnWarden = () => {
    const base = Math.round(randomBase() * 1.05);
    const m = base * 1.2;
    const x = m + Math.random() * (width - 2 * m), y = 90 + m + Math.random() * (height - 2 * m - 90);
    const l = makeLogo(base, x, y, { warden: true });
    l.el.classList.add('is-spawning');
    warden = l;
    root.classList.add('is-warded');
    playBossSpawn();
    toast('A WARDEN APPEARED · ALL LOGOS +60% HP', 'is-boss');
    burst(x, y, l.w * 1.6, PURPLE, 30);
  };

  const removeLogo = (l: Logo) => {
    if (l === warden) { warden = null; root.classList.remove('is-warded'); nextWardenAt = gt + RULES.WARDEN_EVERY; }
    byBody.delete(l.body.id);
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
    if (warden && l !== warden) a /= RULES.WARDEN_BUFF; // the Warden's aura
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
    addScore(5 * Math.round((pts * stats.scoreMul) / 5), l.body.position.x, l.body.position.y, goldKill);
    // XP stays where it fell until the cursor collects it
    const special = l.minion || l.green || l.rainbow || l.purple || goldKill;
    // tougher logos are worth more, so levelling keeps pace with the difficulty
    const worth = Math.max(1, Math.ceil(toughNow() * 0.75));
    arsenal.dropXP(l.body.position.x, l.body.position.y, l.warden ? 20 * worth : special ? 5 * worth : l.red ? 3 * worth : worth);
    if (goldKill) goldNuke(l.body.position.x, l.body.position.y);
    if (l.green) {
      // green booster: an instant half level of XP
      playLifeGain();
      burst(l.body.position.x, l.body.position.y, 90, LIFE_C, 30);
      const bonus = Math.ceil(xpNeed(plvl) * 0.5);
      toast(`+${bonus} XP`, 'is-good');
      gainXP(bonus / stats.xpMul);
    }
    if (l.warden) {
      warden = null;
      root.classList.remove('is-warded');
      nextWardenAt = gt + RULES.WARDEN_EVERY;
      burst(l.body.position.x, l.body.position.y, l.base * 1.8, PURPLE, 60);
      shake();
      playBossDown();
      toast('WARDEN DOWN · AURA GONE', 'is-good');
    }
    if (l.purple) blackHole(l.body.position.x, l.body.position.y);

    if (l.minion && boss?.super && minionsLeft() === 0) {
      playBossHit();
      toast('SHIELD DOWN', 'is-good');
      if (boss) burst(boss.logo.body.position.x, boss.logo.body.position.y, boss.logo.w, TIER_COLORS[3], 40);
    }
    if (l.rainbow) {
      frenzyUntil = gt + RULES.MAX_POWER_TIME;
      playChargeFull();
      burst(l.body.position.x, l.body.position.y, 120, TIER_COLORS[3], 40);
      toast('MAX POWER · 2× FIRE RATE · EXPLOSIVE', 'is-frenzy');
    }
  };
  const isSpecial = (l: Logo) => l.boss || l.minion || l.warden || l.green || l.rainbow || l.red || l.purple || (l.golden && gt < l.goldUntil);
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
    const max = stats.maxLives;
    const hearts = el.lives.querySelectorAll('.survival__heart');
    if (hearts.length !== max) el.lives.innerHTML = Array.from({ length: max }, () => `<span class="survival__heart">${pixelIcon(PIXEL_HEART, 21)}</span>`).join('');
    el.lives.querySelectorAll('.survival__heart').forEach((h, i) => h.classList.toggle('is-lost', i >= lives));
    el.lives.setAttribute('aria-label', `${lives} of ${max} lives`);
  };
  const loseLife = (reason: string) => {
    if (!running || over) return;
    // Shield: blocks one lost life, then recharges
    if (stats.shieldCd && gt >= shieldReadyAt) {
      shieldReadyAt = gt + stats.shieldCd * 1000;
      playBossHit();
      flash('is-heal');
      toast(`SHIELD BLOCKED · ${reason}`, 'is-good');
      purge(false);
      return;
    }
    // Second Wind: the last life comes back once, with a clean screen
    if (lives <= 1 && stats.secondWind && !secondWindUsed) {
      secondWindUsed = true;
      playLifeGain();
      flash('is-heal');
      toast('SECOND WIND!', 'is-frenzy');
      purge(false);
      return;
    }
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
    if (lives < stats.maxLives) lives++;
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
    const max = Math.round((28 + (bossCount - 1) * 14 + score / 45) * 1.5 * (sup ? 2.5 : 1) * (1 + 0.1 * (plvl - 1)));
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
    const m = R * 2.6;
    const x = m + Math.random() * Math.max(1, width - 2 * m);
    const y = m + 70 + Math.random() * Math.max(1, height - 2 * m - 70);
    pu = { kind, x, y, R, start: gt, end: gt + RULES.PU_TIME, dur: RULES.PU_TIME, fill: 0, holds: new Map(), resolved: false, locked: false, ang: null, omega: 0, okSince: null, hum: null };
    playPowerSpawn();
    toast(kind === 'spin' ? 'SPIN POWER-UP' : 'EXTRA LIFE', kind === 'spin' ? 'is-blast' : 'is-good');
  };
  // the hit area: the outer timer ring (never smaller than a comfortable touch target)
  const puOuter = (p: PU) => p.R * (1 + 0.8 * clamp((p.end - gt) / p.dur, 0, 1));
  const inPU = (x: number, y: number) => !!pu && Math.hypot(x - pu.x, y - pu.y) <= Math.max(puOuter(pu), pu.R * 1.3);
  // spin power-up: the circular track the cursor is held on
  const spinTrack = (p: PU) => p.R * 1.35;
  const spinNeed = () => RULES.SPIN_TURNS * Math.PI * 2; // rad/s
  const unlockSpin = (p: PU) => {
    p.locked = false;
    p.hum?.stop();
    p.hum = null;
    root.classList.remove('is-spinning');
  };
  const resolvePU = () => {
    const p = pu;
    if (!p || p.resolved) return;
    p.resolved = true;
    pu = null; // slot is free immediately
    unlockSpin(p);
    if (p.fill >= 1) {
      if (p.kind === 'spin') powerBlast(p.x, p.y, Math.hypot(width, height)); // whole map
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
    const spinOk = Math.random() < RULES.BLAST_CHANCE;
    if (lifeOk) spawnPU('life');
    else if (spinOk) spawnPU('spin');
  };
  const stepPU = (dt: number) => {
    const p = pu;
    if (!p) return;
    const s = dt / 1000;
    if (p.kind === 'spin') {
      // the cursor gets caught when it touches the ring; from then on only real rotation counts:
      // the pointer's angle round the centre is tracked and its angular velocity smoothed
      const rx = ptrX - p.x, ry = ptrY - p.y;
      if (!p.locked && Math.hypot(anchorX - p.x, anchorY - p.y) <= spinTrack(p) + 16) {
        p.locked = true;
        p.ang = null;
        p.omega = 0; // only spinning on the ring counts, not the approach
        p.hum = startChargeHum();
        root.classList.add('is-spinning');
      }
      if (p.locked && Math.hypot(rx, ry) > 2) {
        const a = Math.atan2(ry, rx);
        if (p.ang !== null && dt > 0) {
          let da = a - p.ang;
          if (da > Math.PI) da -= Math.PI * 2;
          else if (da < -Math.PI) da += Math.PI * 2;
          const w = da / s; // rad/s
          p.omega += (w - p.omega) * (1 - Math.exp(-dt / 120));
        }
        p.ang = a;
      } else if (p.locked) p.omega *= Math.exp(-dt / 200);
      p.fill = clamp(Math.abs(p.omega) / spinNeed(), 0, RULES.PU_MAX_FILL);
      p.hum?.update(Math.min(1, p.fill), p.fill >= 1);
      if (p.fill >= 1) {
        if (p.okSince === null) p.okSince = gt;
        if (gt - p.okSince >= RULES.SPIN_HOLD) { p.fill = 1; resolvePU(); return; }
      } else p.okSince = null;
      if (gt >= p.end) resolvePU();
      return;
    }
    let holding = false;
    for (const h of p.holds.values()) if (Math.hypot(h.x - p.x, h.y - p.y) <= p.R * 1.15) { holding = true; break; }
    const room = clamp(1 - p.fill / RULES.PU_MAX_FILL, 0, 1);
    if (holding) p.fill += (2.4 * Math.pow(room, 0.7) - 0.02) * s; // still slows near the top, but gently
    else p.fill -= 0.18 * s;
    p.fill = clamp(p.fill, 0, RULES.PU_MAX_FILL);
    if (gt >= p.end) resolvePU();
  };
  const puClick = () => {
    if (!pu || pu.kind !== 'life') return; // pressing never helps the spin power-up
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

  /* ============================================================ combat */
  const overflowLimit = () => RULES.OVERFLOW_LIMIT + stats.overflowPlus;
  // the cursor as the player sees it (red hunters and the spin ring can move it off the raw
  // pointer), in stage coordinates: the weapons fire from here and XP flies here
  const updateAnchor = () => {
    if (clientX < 0) { anchorX = width / 2; anchorY = height / 2; return; }
    const p0 = toStage(clientX, clientY);
    ptrX = clamp(p0.x, 0, width); ptrY = clamp(p0.y, 0, height);
    const o = resistRef(clientX, clientY);
    const p = toStage(clientX + o.dx, clientY + o.dy);
    anchorX = clamp(p.x, 0, width); anchorY = clamp(p.y, 0, height);
  };
  /** damage in HP (a basic logo starts with 100), plus a nudge along (dirx, diry) */
  const hitHP = (L: Logo, dmg: number, dirx = 0, diry = 0, push = 0) => {
    if (!byBody.has(L.body.id) && !L.boss) return;
    damage(L, dmg * HP * (L.boss || L.warden ? stats.bossMul : 1));
    if (push) {
      const k = push * (L.boss ? 0.05 : L.warden ? 0.15 : isSpecial(L) ? 0.5 : 1);
      Body.setVelocity(L.body, { x: L.body.velocity.x + dirx * k, y: L.body.velocity.y + diry * k });
    }
  };
  /** area damage around (x, y): full damage in the middle, half at the edge, a small shove */
  const blastAt = (x: number, y: number, r: number, dmg: number, color: RGB, push: number) => {
    const all = boss ? [...logos, boss.logo] : logos;
    for (const L of all) {
      const dx = L.body.position.x - x, dy = L.body.position.y - y, d = Math.hypot(dx, dy) || 1;
      const R = r + L.w * 0.45;
      if (d > R) continue;
      const fall = 1 - 0.5 * (d / R);
      hitHP(L, dmg * fall, dx / d, dy / d, push * fall);
    }
    rings.push({ x, y, age: 0, radius: r, color, dur: 0.4, flash: r * 0.8, width: 2, top: false });
    debris(x, y, Math.round(Math.min(18, 6 + r / 8) * getKnobs().particles), color, 1.5, 5 + r / 30);
    const now = performance.now();
    if (now - lastBoomSound > 60) { lastBoomSound = now; playBoom(r > 100 ? 1 : 0); }
  };
  // the restored click explosion: its old look, much less shove, a cooldown
  const bang = (x: number, y: number) => {
    if (gt < bangReadyAt) { rings.push({ x, y, age: 0, radius: 16, color: RED, dur: 0.25, flash: 0, width: 1, top: true }); return; }
    bangReadyAt = gt + stats.bangCd * 1000;
    const radius = stats.bangR * sizeScale();
    const all = boss ? [...logos, boss.logo] : logos;
    for (const L of all) {
      let dx = L.body.position.x - x, dy = L.body.position.y - y;
      if (Math.hypot(dx, dy) < 4) { const a = Math.random() * Math.PI * 2; dx = Math.cos(a) * 4; dy = Math.sin(a) * 4; }
      const d = Math.max(0, Math.hypot(dx, dy) - L.w * 0.4);
      if (d > radius) continue;
      const fall = Math.pow(1 - d / radius, 1.2);
      const dd = Math.hypot(dx, dy) || 1;
      hitHP(L, stats.bangDmg * (0.4 + 0.6 * fall), dx / dd, dy / dd, 2 * fall); // was a 20-strength launch
      Body.setAngularVelocity(L.body, L.body.angularVelocity + (Math.random() - 0.5) * 0.08 * fall);
    }
    debris(x, y, Math.round(34 * getKnobs().particles), WHITE, 2, 7, false);
    rings.push({ x, y, age: 0, radius: radius * 0.75, color: WHITE, dur: 0.55, flash: 70, width: 2, top: false });
    rings.push({ x, y, age: -0.06, radius, color: WHITE, dur: 0.5, flash: 0, width: 1, top: false });
    playBoom(0);
  };
  const frostAt = (x: number, y: number, r: number, slow: number, dur: number) => {
    for (const L of logos) {
      if (Math.hypot(L.body.position.x - x, L.body.position.y - y) > r + L.w * 0.5) continue;
      L.slowUntil = gt + dur * 1000;
      L.slow = slow;
      L.el.classList.add('is-frozen');
      hitHP(L, 10 * stats.dmgMul);
    }
    rings.push({ x, y, age: 0, radius: r, color: [170, 232, 255], dur: 0.45, flash: r * 0.6, width: 2, top: false });
  };
  // the targets the weapons see this frame (fresh spawns are still invulnerable, so skipped)
  let targetsNow: ArsTarget[] = [];
  const refreshTargets = () => {
    targetsNow = [];
    for (const l of logos) if (gt - l.born >= GRACE) targetsNow.push(l);
    if (boss) targetsNow.push(boss.logo);
  };
  const arsenal = createArsenal({
    targets: () => targetsNow,
    alive: (t) => byBody.has(t.body.id) || (!!boss && boss.logo === t),
    anchor: () => ({ x: anchorX, y: anchorY }),
    size: () => ({ w: width, h: height }),
    hit: (t, dmg, o) => {
      hitHP(t as Logo, dmg, o.dirx, o.diry, o.push);
      if (o.crit) debris(o.x, o.y, 4, GOLD, 1, 3, true);
    },
    blast: blastAt,
    frost: frostAt,
    collectXP: (n) => gainXP(n),
    frenzy: () => frenzy(),
    spark: (x, y, c, n) => {
      if (particles.length > 600) return;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, v = 0.3 + Math.random(), max = 0.2 + Math.random() * 0.25;
        particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: max, max, size: 0.8 + Math.random(), color: c, glow: true });
      }
    },
    sound: { shoot: playShoot, zap: playZap, pickup: playPickup },
  });

  /* ======================================================= levelling */
  const refreshStats = () => {
    stats = computeStats(levels);
    arsenal.setStats(stats);
    if (lives > stats.maxLives) lives = stats.maxLives;
  };
  function gainXP(n: number) {
    if (!running) return;
    xp += n * stats.xpMul;
    while (xp >= xpNeed(plvl)) { xp -= xpNeed(plvl); plvl++; levelsWaiting++; }
    if (levelsWaiting > 0 && !choosing) openLevelUp();
  }
  const cardHtml = (c: Card, i: number) => {
    if (c.kind === 'fallback') {
      const heal = c.id === 'heal';
      return `<button type="button" class="survival__card r-common" data-i="${i}"><span class="survival__card-key">${i + 1}</span>
        <span class="survival__card-icon">${iconSvg(heal ? 'heal' : 'score', 48)}</span><span class="survival__card-rarity">BONUS</span>
        <span class="survival__card-name">${heal ? 'Patch Up' : 'Jackpot'}</span><span class="survival__card-lv">EVERYTHING MAXED</span>
        <span class="survival__card-desc">${heal ? 'Heal 1 life' : '+50 score'}</span></button>`;
    }
    const u = BY_ID[c.id];
    const cur = lv(levels, c.id);
    const kind = u.kind === 'weapon' ? 'WEAPON' : u.kind === 'evolution' ? 'EVOLVED' : u.kind === 'legendary' ? 'SPECIAL' : 'UPGRADE';
    return `<button type="button" class="survival__card r-${u.rarity}" data-i="${i}" style="--rc:${RARITY[u.rarity].color}"><span class="survival__card-key">${i + 1}</span>
      <span class="survival__card-icon">${iconSvg(u.id, 48)}</span>
      <span class="survival__card-rarity">${RARITY[u.rarity].label} · ${kind}</span>
      <span class="survival__card-name">${u.name}</span>
      <span class="survival__card-lv">${cur === 0 ? 'NEW' : `LV ${cur} → ${cur + 1}`}${u.max > 1 ? ` / ${u.max}` : ''}</span>
      <span class="survival__card-desc">${u.desc(c.next)}</span></button>`;
  };
  const renderCards = () => {
    el.cards.innerHTML = cards.map(cardHtml).join('');
    const left = stats.rerolls - rerollsUsed;
    el.reroll.textContent = `REROLL (${Math.max(0, left)})`;
    (el.reroll as HTMLButtonElement).disabled = left <= 0;
    setText('lvsub', el.lvSub, `LV ${plvl - levelsWaiting + 1} · CHOOSE ONE${levelsWaiting > 1 ? ` · ${levelsWaiting} TO PICK` : ''}`);
  };
  function openLevelUp() {
    choosing = true;
    cancelAnimationFrame(raf);
    raf = 0;
    pu?.holds.clear();
    cards = rollCards(levels, stats.luck);
    renderCards();
    el.levelup.hidden = false;
    root.classList.add('is-choosing');
    playLevelUp();
    el.cards.querySelector<HTMLButtonElement>('.survival__card')?.focus({ preventScroll: true });
  }
  const reroll = () => {
    if (!choosing || rerollsUsed >= stats.rerolls) return;
    rerollsUsed++;
    cards = rollCards(levels, stats.luck);
    renderCards();
    playCardHover();
  };
  const choose = (i: number) => {
    const c = cards[i];
    if (!choosing || !c) return;
    playPick();
    if (c.kind === 'fallback') {
      if (c.id === 'heal') gainLife(); else addScore(50, width / 2, height / 2, true);
    } else {
      const was = lv(levels, c.id);
      levels = { ...levels, [c.id]: c.next };
      refreshStats();
      if (c.id === 'fortress') lives = Math.min(stats.maxLives, lives + 1);
      if (BY_ID[c.id].kind === 'evolution') toast(`EVOLVED: ${BY_ID[c.id].name.toUpperCase()}`, 'is-frenzy');
      else if (was === 0 && BY_ID[c.id].kind === 'weapon') toast(`NEW WEAPON: ${BY_ID[c.id].name.toUpperCase()}`, 'is-good');
      showLives();
      updateOwned();
    }
    levelsWaiting--;
    if (levelsWaiting > 0) { cards = rollCards(levels, stats.luck); renderCards(); el.cards.querySelector<HTMLButtonElement>('.survival__card')?.focus({ preventScroll: true }); return; }
    choosing = false;
    el.levelup.hidden = true;
    root.classList.remove('is-choosing');
    if (!paused) startLoop();
  };
  // the owned upgrades, as small pixel icons with their level
  const updateOwned = () => {
    const owned = UPGRADES.filter((u) => lv(levels, u.id) > 0);
    el.owned.innerHTML = owned.map((u) => `<span class="survival__own r-${u.rarity}" title="${u.name}" style="--rc:${RARITY[u.rarity].color}">${iconSvg(u.id, 24)}${u.max > 1 ? `<b>${lv(levels, u.id)}</b>` : ''}</span>`).join('');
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
    lowDrawn = particles.length > 0 || rings.some((r) => !r.top) || !!warden;
    if (!lowDrawn) return;
    const k = dt / 16.67;
    if (warden) {
      // the Warden's aura: faint lines to every logo it protects, and a pulsing ring
      const wx = warden.body.position.x, wy = warden.body.position.y;
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 260);
      g.strokeStyle = rgba(PURPLE, 0.12 + 0.06 * pulse);
      g.lineWidth = 1;
      g.beginPath();
      for (const l of logos) if (l !== warden) { g.moveTo(wx, wy); g.lineTo(l.body.position.x, l.body.position.y); }
      g.stroke();
      g.strokeStyle = rgba(PURPLE, 0.35 + 0.3 * pulse);
      g.lineWidth = 2;
      g.beginPath(); g.arc(wx, wy, warden.w * (0.75 + 0.08 * pulse), 0, Math.PI * 2); g.stroke();
    }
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
  // spin power-up: a track the cursor rides on, a speed gauge round it, spinning arrows inside
  const drawSpin = (g: CanvasRenderingContext2D, p: PU) => {
    const now = performance.now();
    const c = BLAST_C;
    const T = spinTrack(p);
    const remain = clamp((p.end - gt) / p.dur, 0, 1);
    const prog = clamp(p.fill, 0, 1);
    const pulse = 0.5 + 0.5 * Math.sin(now / 90);
    g.save();
    g.beginPath(); g.arc(p.x, p.y, T + 26, 0, Math.PI * 2);
    g.fillStyle = 'rgba(5,10,12,0.5)'; g.fill();
    // the track: a broad band with dashes that run with the player's spin
    g.lineCap = 'round';
    g.strokeStyle = rgba(c, p.locked ? 0.28 : 0.16);
    g.lineWidth = 16;
    g.beginPath(); g.arc(p.x, p.y, T, 0, Math.PI * 2); g.stroke();
    g.setLineDash([4, 12]);
    g.lineDashOffset = p.locked ? -((p.ang ?? 0) * T) : -now / 40;
    g.strokeStyle = rgba(WHITE, p.locked ? 0.75 : 0.45);
    g.lineWidth = 2;
    g.beginPath(); g.arc(p.x, p.y, T, 0, Math.PI * 2); g.stroke();
    g.setLineDash([]);
    // speed gauge: fills as the spin approaches the required speed, white-hot at the top
    const gc = prog >= 1 ? WHITE : heatColor(prog);
    g.shadowColor = rgba(gc, 0.9); g.shadowBlur = 6 + prog * 16;
    g.strokeStyle = rgba(gc, 0.95);
    g.lineWidth = 5;
    g.beginPath(); g.arc(p.x, p.y, T + 15, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.002, prog)); g.stroke();
    g.shadowBlur = 0;
    // required-speed mark at the top of the gauge
    g.strokeStyle = rgba(WHITE, 0.9); g.lineWidth = 2;
    g.beginPath(); g.moveTo(p.x, p.y - T - 9); g.lineTo(p.x, p.y - T - 21); g.stroke();
    // time left (thin outer arc)
    g.strokeStyle = rgba(WHITE, 0.4); g.lineWidth = 2;
    g.beginPath(); g.arc(p.x, p.y, T + 23, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * remain); g.stroke();
    // centre: two curved arrows turning with the measured spin
    const spin = p.locked ? (p.ang ?? 0) : now / 600;
    const ir = p.R * 0.5;
    g.strokeStyle = rgba(c, 0.95); g.fillStyle = rgba(c, 0.95); g.lineWidth = 3;
    for (let k = 0; k < 2; k++) {
      const a0 = spin + k * Math.PI, a1 = a0 + Math.PI * 0.7;
      g.beginPath(); g.arc(p.x, p.y, ir, a0, a1); g.stroke();
      const hx = p.x + Math.cos(a1) * ir, hy = p.y + Math.sin(a1) * ir, ta = a1 + Math.PI / 2;
      g.beginPath();
      g.moveTo(hx + Math.cos(ta) * 7, hy + Math.sin(ta) * 7);
      g.lineTo(hx + Math.cos(ta + 2.4) * 6, hy + Math.sin(ta + 2.4) * 6);
      g.lineTo(hx + Math.cos(ta - 2.4) * 6, hy + Math.sin(ta - 2.4) * 6);
      g.closePath(); g.fill();
    }
    g.font = '10px "Press Start 2P", monospace';
    g.textAlign = 'center';
    g.fillStyle = rgba(c, 1);
    g.fillText(p.locked ? 'SPIN IT!' : 'SPIN BLAST', p.x, p.y - T - 32);
    g.fillStyle = '#fff';
    g.fillText(p.locked ? `${Math.round(prog * 100)}%` : `${Math.max(0, (p.end - gt) / 1000).toFixed(1)}`, p.x, p.y + T + 44);
    if (!p.locked) { g.fillStyle = rgba(WHITE, 0.55 + pulse * 0.3); g.fillText('TOUCH THE RING', p.x, p.y + T + 60); }
    g.restore();
  };
  const drawPU = (g: CanvasRenderingContext2D, p: PU) => {
    if (p.kind === 'spin') { drawSpin(g, p); return; }
    const c = LIFE_C;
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
    g.setLineDash([]);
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
    {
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
    g.fillText('+1 LIFE', p.x, p.y - outer - 16);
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
    topDrawn = !!pu || running || holes.length > 0 || shielded() || rings.some((r) => r.top);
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
    if (running) {
      arsenal.draw(g);
      // click-explosion cooldown: a ring round the cursor that closes as it recharges
      const left = (bangReadyAt - gt) / (stats.bangCd * 1000);
      if (left > 0) {
        g.strokeStyle = 'rgba(255,255,255,0.55)';
        g.lineWidth = 2;
        g.beginPath(); g.arc(anchorX, anchorY, 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - left)); g.stroke();
      }
      // shield ready: a faint blue ring
      if (stats.shieldCd && gt >= shieldReadyAt) {
        g.strokeStyle = 'rgba(80,150,255,0.45)';
        g.lineWidth = 1;
        g.beginPath(); g.arc(anchorX, anchorY, 28, 0, Math.PI * 2); g.stroke();
      }
    }
  };

  /* ============================================================== HUD */
  const hudCache: Record<string, string> = {};
  const setText = (key: string, e: HTMLElement, v: string) => { if (hudCache[key] !== v) { hudCache[key] = v; e.textContent = v; } };
  const updateBuffs = () => {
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
    { const r = gameRecord.get(); el.record.classList.toggle('is-beaten', r !== null && score > r); }
    if (frenzy()) setText('fz', el.frenzy, `MAX POWER ${((frenzyUntil - gt) / 1000).toFixed(1)}s`);
    // XP bar and level
    const need = xpNeed(plvl);
    const f = clamp(xp / need, 0, 1).toFixed(3);
    if (hudCache.xpF !== f) { hudCache.xpF = f; el.xpFill.style.transform = `scaleX(${f})`; }
    setText('lvl', el.lvl, `LV ${plvl}`);
    setText('xpN', el.xpN, `${Math.floor(xp)}/${need} XP`);
    const best = Math.max(personalBest.get(), score);
    setText('best', el.bestN, String(best).padStart(5, '0'));
    el.bestWrap.classList.toggle('is-beaten', score > 0 && score >= personalBest.get() && personalBest.get() > 0);
    setText('score', el.score, String(score).padStart(5, '0'));
    const n = logos.length;
    setText('count', el.count, `${n}/${overflowLimit()}`);
    el.countWrap.classList.toggle('is-warn', n > overflowLimit() * 0.85);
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
      setText('ovN', el.overflowCount, `${n} / ${overflowLimit()} LOGOS`);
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
      // frost: slowed logos are held to a fraction of their cruise speed
      const cap = l.slowUntil > gt ? Math.max(0.3, l.cruise * (1 - l.slow) * 1.5) : MAX_SPEED;
      if (sp > cap) { vx = (vx / sp) * cap; vy = (vy / sp) * cap; sp = cap; Body.setVelocity(body, { x: vx, y: vy }); }
      // keep floating: anything slower than its cruise speed is eased back up
      if (sp < l.cruise) {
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
      if (l.slowUntil && gt > l.slowUntil) { l.slowUntil = 0; l.el.classList.remove('is-frozen'); }
      // red hunters steer hard toward the pointer
      if (l.red && gt - l.born > GRACE) {
        const dx = ptrX - l.body.position.x, dy = ptrY - l.body.position.y;
        const d = Math.hypot(dx, dy) || 1;
        const sl = l.slowUntil > gt ? 1 - l.slow : 1;
        const tx = dx / d * 7 * sl, ty = dy / d * 7 * sl;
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
      if (l.rainbow && gt >= l.nextJink) {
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
    if (!warden && score >= RULES.WARDEN_AFTER && gt >= nextWardenAt && logos.length < RULES.HARD_CAP) spawnWarden();
  };
  const stepTimers = () => {
    // boss clock
    if (boss) {
      const left = Math.ceil((boss.end - gt) / 1000);
      if (left <= 5 && left !== boss.lastTick) { boss.lastTick = left; playAlarm(); }
      if (gt >= boss.end) endBoss(false);
    }
    // overflow
    if (logos.length > overflowLimit()) {
      if (overflowEnd === null) { overflowEnd = gt + RULES.OVERFLOW_TIME + stats.overflowTimePlus; overflowSec = -1; }
      const sec = Math.ceil((overflowEnd - gt) / 1000);
      if (sec !== overflowSec) { overflowSec = sec; playAlarm(); }
      if (gt >= overflowEnd) {
        overflowEnd = null;
        // purge the oldest extras so one overflow can't chain into several lost lives
        const extra = logos.length - (RULES.OVERFLOW_PURGE_TO + stats.overflowPlus);
        logos.slice(0, Math.max(0, extra)).forEach((l) => kill(l, false));
        loseLife('OVERFLOW');
      }
    } else overflowEnd = null;
    // power-up checks, anchored to the game clock
    while (gt >= checkIndex * RULES.CHECK_EVERY && !over) { runCheck(checkIndex); checkIndex++; }
  };

  // the stage scales around the ambush centre
  const applyZoom = () => {
    if (!stage) return;
    if (zoom === 1) { stage.style.transform = ''; stage.style.transformOrigin = ''; }
    else { stage.style.transformOrigin = `${zoomOX}px ${zoomOY}px`; stage.style.transform = `scale(${zoom.toFixed(4)})`; }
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
    if (!open || paused || choosing) return;
    const dt = Math.min(now - last, 1000 / 30);
    last = now;
    if (running) {
      const step = Math.min(dt, 1000 / 60);
      gt += dt;
      const t0 = performance.now();
      Engine.update(engine, step);
      const t1 = performance.now();
      updateAnchor();
      refreshTargets();
      arsenal.step(dt / 1000);
      if (import.meta.env.DEV) { prof.engine += t1 - t0; prof.weapons += performance.now() - t1; prof.frames++; }
      applyDamage();
      stepGolden();
      stepPU(dt);
      stepHoles(dt);
      { const f = Math.pow(0.88, dt / 16.67); shoveX *= f; shoveY *= f; }
      stepTimers();
      if (running) stepSpawns();
      confine();
      render();
      updateHud();
    }
    { const target = swarmCenter && running ? 1.3 : 1; if (zoom !== target) { zoom = lerp(zoom, target, 1 - Math.pow(0.9, dt / 16.67)); if (Math.abs(target - zoom) < 0.002) zoom = target; applyZoom(); } }
    const d0 = performance.now();
    drawLow(dt);
    drawTop(dt);
    if (import.meta.env.DEV) prof.draw += performance.now() - d0;
    // after game over keep animating only until the last effects have faded
    if (running || lowDrawn || topDrawn || rings.length || zoom !== 1) raf = requestAnimationFrame(tick);
  };
  const startLoop = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } };

  /* ======================================================= lifecycle */
  const clearRun = () => {
    run++;
    if (pu) { pu.resolved = true; unlockSpin(pu); }
    pu = null;
    warden = null;
    root.classList.remove('is-warded', 'is-choosing');
    choosing = false;
    if (el.levelup) el.levelup.hidden = true;
    arsenal.reset();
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
    gt = 0; score = 0; lives = RULES.LIVES; lostLife = false; kills = 0; frenzyUntil = 0; holes = []; shoveX = shoveY = 0;
    levels = {}; plvl = 1; xp = 0; levelsWaiting = 0; rerollsUsed = 0; cards = [];
    shieldReadyAt = 0; secondWindUsed = false; bangReadyAt = 0; nextWardenAt = 0;
    refreshStats();
    arsenal.reset();
    updateOwned();
    updateAnchor();
    runToken = gameRecord.startRun(); // ask the record server for a one-time run ticket
    bossCount = 0; nextBossAt = bossThreshold(1); checkIndex = 1; nextSpawn = 1200; zoom = 1; applyZoom(); root.classList.remove('is-trapped');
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
    toast('SURVIVE · CLICK TO EXPLODE', '');
    updateHud();
    render();
    startLoop();
  };
  function gameOver() {
    if (over) return;
    over = true;
    running = false;
    // cancel everything that could still fire
    if (pu) { pu.resolved = true; unlockSpin(pu); }
    pu = null;
    overflowEnd = null;
    pending.clear();
    frenzyUntil = 0;
    holes = [];
    choosing = false;
    el.levelup.hidden = true;
    root.classList.remove('is-trapped', 'is-choosing');
    el.boss.hidden = true;
    el.overflow.hidden = true;
    el.frenzy.hidden = true;
    playGameOver();
    el.overScore.textContent = String(score).padStart(5, '0');
    el.overStats.textContent = `LV ${plvl} · ${kills} logos · ${bossCount} boss${bossCount === 1 ? '' : 'es'} · ${Math.floor(gt / 60000)}:${String(Math.floor(gt / 1000) % 60).padStart(2, '0')}`;
    // personal best (this browser) always; the world record too when the server is set up
    const prevBest = personalBest.get();
    const newBest = personalBest.save(score);
    el.newBest.hidden = !newBest;
    el.bestLine.textContent = newBest ? (prevBest > 0 ? `PREVIOUS BEST ${String(prevBest).padStart(5, '0')}` : '') : `YOUR BEST ${String(prevBest).padStart(5, '0')}`;
    el.bestLine.hidden = !el.bestLine.textContent;
    submitRecord();
    root.classList.add('is-over');
    el.over.hidden = false;
    (el.over.querySelector('button') as HTMLButtonElement | null)?.focus({ preventScroll: true });
  }
  /* ====================================================== world record */
  // the HUD shows the record; it lights up once this run's score passes it
  const showRecord = (n: number | null) => {
    if (!el.record) return;
    el.record.hidden = n === null;
    el.record.classList.toggle('is-beaten', n !== null && score > n);
    if (n !== null) setText('rec', el.recordN, String(n).padStart(5, '0'));
  };
  const submitRecord = async () => {
    el.newRec.hidden = true;
    el.best.hidden = true;
    const id = run;
    const token = runToken ? await runToken : null;
    runToken = null; // a ticket is sent once, never again
    if (!token || score <= 0) return;
    const res = await gameRecord.submit(token, { score, ms: Math.round(gt), kills, bosses: bossCount });
    if (id !== run || !res) return;
    if (res.isNew) { el.newRec.hidden = false; playBossDown(); }
    else { el.best.hidden = false; el.best.textContent = `WORLD RECORD ${String(res.record).padStart(5, '0')}`; }
  };

  const pause = () => {
    if (!open || paused || over) return;
    paused = true;
    pu?.holds.clear();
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
    if (!choosing) startLoop();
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

  const openGame = (e?: MouseEvent) => {
    if (open) return;
    // the cursor's position is known from the start: the opening click knows where it is (keyboard
    // activation has no position, so the button's centre stands in)
    if (e && e.detail > 0) { clientX = e.clientX; clientY = e.clientY; }
    else if (clientX < 0) { const r = trigger.getBoundingClientRect(); clientX = r.left + r.width / 2; clientY = r.top + r.height / 2; }
    build();
    open = true;
    enteredFs = false;
    html.classList.add('survival-open');
    root.hidden = false;
    setCursorResist((x, y) => resistRef(x, y));
    gameRecord.poll(true);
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
    gameRecord.poll(false);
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
      <div class="survival__xp" aria-hidden="true"><span class="survival__xp-fill"></span></div>
      <div class="survival__hud">
        <div class="survival__left">
          <span class="survival__score" aria-live="polite">00000</span>
          <span class="survival__level"><span class="survival__lvl">LV 1</span> <span class="survival__xp-n">0/12 XP</span></span>
          <span class="survival__bestline"><span class="survival__best-label">BEST</span> <span class="survival__best-n">00000</span></span>
          <span class="survival__record" hidden><span class="survival__record-label">WORLD RECORD</span> <span class="survival__record-n">00000</span></span>
          <span class="survival__buffs"><span class="survival__frenzy" hidden></span></span>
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
      <div class="survival__owned" aria-label="Your upgrades"></div>
      <div class="survival__menu survival__levelup" hidden>
        <div class="survival__lvpanel">
          <p class="survival__title survival__lvtitle">LEVEL UP!</p>
          <p class="survival__lvsub">CHOOSE ONE</p>
          <div class="survival__cards" role="group" aria-label="Upgrades"></div>
          <button class="survival__action survival__reroll" type="button">REROLL (1)</button>
          <p class="survival__lvhint">1 · 2 · 3 TO PICK · R TO REROLL</p>
        </div>
      </div>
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
          <p class="survival__newrec" hidden>NEW WORLD RECORD!</p>
          <p class="survival__newbest" hidden>NEW BEST!</p>
          <p class="survival__stats"></p>
          <p class="survival__mybest" hidden></p>
          <p class="survival__best" hidden></p>
          <div class="survival__actions">
            <button class="survival__action is-primary" type="button" data-act="again">Play Again</button>
            <button class="survival__action" type="button" data-act="home">Back to Homepage</button>
          </div>
        </div>
      </div>`;
    document.body.append(root);
    const q = (s: string) => root.querySelector<HTMLElement>(s)!;
    queueMicrotask(() => gameRecord.onChange(showRecord));
    stage = q('.survival__stage');
    fxLow = q('.survival__fx--low') as HTMLCanvasElement;
    fxTop = q('.survival__fx--top') as HTMLCanvasElement;
    ctxLow = fxLow.getContext('2d')!;
    ctxTop = fxTop.getContext('2d')!;
    el = {
      score: q('.survival__score'), frenzy: q('.survival__frenzy'),
      xpFill: q('.survival__xp-fill'), lvl: q('.survival__lvl'), xpN: q('.survival__xp-n'), bestN: q('.survival__best-n'), bestWrap: q('.survival__bestline'),
      owned: q('.survival__owned'), levelup: q('.survival__levelup'), cards: q('.survival__cards'), reroll: q('.survival__reroll'), lvSub: q('.survival__lvsub'),
      newBest: q('.survival__newbest'), bestLine: q('.survival__mybest'),
      record: q('.survival__record'), recordN: q('.survival__record-n'), newRec: q('.survival__newrec'), best: q('.survival__best'), lives: q('.survival__lives'), boss: q('.survival__boss'),
      bossName: q('.survival__boss-name'), bossHp: q('.survival__boss-hp'), bossTime: q('.survival__boss-time'),
      bossFill: q('.survival__boss-fill'), bossLabel: q('.survival__boss-label'), track: q('.survival__track'), countWrap: q('.survival__count'), count: q('.survival__count-n'),
      overflow: q('.survival__overflow'), overflowTime: q('.survival__overflow-time'), overflowCount: q('.survival__overflow-count'),
      toasts: q('.survival__toasts'), pause: q('.survival__pause'), over: q('.survival__over'),
      overScore: q('.survival__over .survival__final'), overStats: q('.survival__over .survival__stats'),
    };

    // collisions: hard impacts hurt (logos knocked into others or the boss included), with soft knocks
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
      if (pu?.kind === 'spin' && pu.locked) {
        // caught by the spin ring: the cursor rides the track at the pointer's angle round its centre
        const c = toView(pu.x, pu.y);
        const dx = x - c.x, dy = y - c.y, d = Math.hypot(dx, dy) || 1;
        const T = spinTrack(pu) * zoom;
        return { dx: c.x + (dx / d) * T - x, dy: c.y + (dy / d) * T - y };
      }
      if (swarmCenter) {
        // confined inside the ring: you can move (and get bounced) but not leave it
        const c = toView(swarmCenter.x, swarmCenter.y);
        const dx = x - c.x, dy = y - c.y;
        const d = Math.hypot(dx, dy);
        const R = 70 * zoom; // room to sweep round the inside of the ring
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
    // a press holds the extra-life power-up when it's on it; anywhere else it's the click explosion
    root.addEventListener('pointerdown', (e) => {
      if (!stage.contains(e.target as Node)) return;
      clientX = e.clientX; clientY = e.clientY;
      if (!running || paused || choosing) return;
      const { x, y } = local(e.clientX, e.clientY);
      if (pu?.kind !== 'life' || !inPU(x, y)) { if (e.button === 0) bang(x, y); return; }
      puPointers.add(e.pointerId);
      pu.holds.set(e.pointerId, { x, y });
      puClick();
      try { stage.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    }, { capture: true });
    window.addEventListener('pointermove', (e) => {
      if (!open) return;
      clientX = e.clientX; clientY = e.clientY;
      { const p0 = toStage(e.clientX, e.clientY); ptrX = clamp(p0.x, 0, width); ptrY = clamp(p0.y, 0, height); }
      if (puPointers.has(e.pointerId) && pu) {
        const h = pu.holds.get(e.pointerId);
        if (h) { const p = local(e.clientX, e.clientY); h.x = p.x; h.y = p.y; }
      }
    });
    const up = (e: PointerEvent) => {
      if (!open) return;
      if (puPointers.delete(e.pointerId)) pu?.holds.delete(e.pointerId);
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);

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
    el.cards.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('.survival__card');
      if (b) choose(Number(b.dataset.i));
    });
    el.cards.addEventListener('pointerover', (e) => { if ((e.target as Element).closest('.survival__card') && (e.target as Element) !== (e.relatedTarget as Element | null)?.closest?.('.survival__card')) playCardHover(); });
    el.reroll.addEventListener('click', reroll);
    window.addEventListener('keydown', (e) => {
      if (!open || e.ctrlKey || e.metaKey || e.altKey) return;
      if (choosing && !paused) {
        if (e.key === '1' || e.key === '2' || e.key === '3') { e.preventDefault(); choose(Number(e.key) - 1); return; }
        if (e.key === 'r' || e.key === 'R') { e.preventDefault(); reroll(); return; }
      }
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
  window.addEventListener('pointermove', (e) => { if (!open) { clientX = e.clientX; clientY = e.clientY; } }, { passive: true });

  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__survival = {
      powerUp: (k: 'spin' | 'life' = 'spin') => spawnPU(k),
      green: (n = 1) => { for (let i = 0; i < n; i++) { const l = makeLogo(randomBase(), width / 2, height / 2); l.green = true; l.born = -GRACE; kill(l); } },
      xp: (n: number) => gainXP(n),
      give: (id: UpgradeId, n = 1) => { levels = { ...levels, [id]: Math.min(BY_ID[id].max, lv(levels, id) + n) }; refreshStats(); showLives(); updateOwned(); },
      lv: () => ({ plvl, xp: +xp.toFixed(1), need: xpNeed(plvl), choosing, levels, cards: cards.map((c) => c.id) }),
      pick: (i: number) => choose(i),
      warden: () => { if (!warden) spawnWarden(); return warden ? warden.body.id : null; },
      wardenOn: () => !!warden,
      arms: () => ({ ...arsenal.counts(), orbXP: arsenal.orbTotal() }),
      orb: () => { const o = arsenal.nearestOrb(anchorX, anchorY); return o ? toView(o.x, o.y) : null; },
      bang: (x: number, y: number) => bang(x, y),
      place: (x: number, y: number) => { const l = makeLogo(48, x, y); l.golden = false; l.el.classList.remove('is-golden'); l.born = -GRACE; l.cruise = 0; Body.setVelocity(l.body, { x: 0, y: 0 }); Body.setAngularVelocity(l.body, 0); return l.body.id; },
      logo: (id: number) => { const l = byBody.get(id); return l ? { hp: +l.hp.toFixed(3), vx: +l.body.velocity.x.toFixed(2), vy: +l.body.velocity.y.toFixed(2), x: Math.round(l.body.position.x), y: Math.round(l.body.position.y) } : null; },
      die: () => { lives = 1; loseLife('TEST'); },
      maxPower: () => { frenzyUntil = gt + RULES.MAX_POWER_TIME; },
      prof: (reset = false) => { const r = { ...prof }; if (reset) { prof.engine = prof.weapons = prof.draw = 0; prof.frames = 0; } return r; },
      puPos: () => (pu ? { ...toView(pu.x, pu.y), T: spinTrack(pu) * zoom } : null),
      spin: () => (pu ? { locked: pu.locked, omega: +pu.omega.toFixed(2), fill: +pu.fill.toFixed(2) } : null),
      boss: () => { if (!boss) spawnBoss(); },
      superBoss: () => { if (!boss) { bossCount = 4; spawnBoss(); } },
      hole: () => blackHole(width / 2, height / 2),
      score: (n: number) => { score += n; },
      spawn: (n = 10) => { for (let i = 0; i < n; i++) spawnOne(); },
      state: () => ({ gt, score, lives, plvl, logos: logos.length, boss: boss ? { hp: boss.hp, max: boss.max } : null, pu: pu ? { kind: pu.kind, fill: pu.fill } : null, paused, over }),
    };
  }
}
