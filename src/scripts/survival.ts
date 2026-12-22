/**
 * Fullscreen survival mode for the logo mini-game.
 *
 * A separate game instance in a fixed overlay (the small card game is paused meanwhile):
 * zero gravity, ever-growing waves of tougher logos, a boss every 500 points (30 s to beat
 * it), an overflow limit (more than 75 logos → 3 s to clear them), three lives and two
 * power-ups (a power circle: stand in it 3 s with weapons off to wipe the screen / extra life).
 *
 * Combat: a level-based shooter. The Blaster fires on its own at the nearest logo; kills drop
 * XP orbs that the cursor collects; every level-up pauses the game for a choice of 3 upgrades
 * (game/upgrades.ts) that add damage, new weapons (game/arsenal.ts) and abilities. A click sets
 * off an explosion (cooldown). Wardens make every other logo tougher until they die.
 * Synergies (game/synergies.ts) reward owning certain upgrades / items together; chests (stand in
 * them 1 s) give items (game/items.ts, five carried at most); one ultimate per run (Event Horizon,
 * Rage Engine or Sentinel) is offered from level 6 and can then be upgraded.
 */
import { drawLaser } from './game/bullets';
import Matter from 'matter-js';
// the game's pixel font, self-hosted so it never falls back to a smooth font
import '@fontsource/press-start-2p/latin-400.css';
import { startChargeHum, isGameMuted, setGameMuted, onGameMuteChange } from './audio';
import {
  playHit, playBoom, playChargeFull, playDeath, playNuke, warmSounds,
  playBossSpawn, playBossDown, playBossHit, playLifeLost, playLifeGain,
  playPowerSpawn, playPowerFail, playAlarm, playGameOver,
  playShoot, playZap, playPickup, playLevelUp, playPick, playCardHover,
  playPortalOpen, playPortalEnter, playVictory, playChallengeFail, playJump, playPortalCrack, playStep, playEvilLaugh, playAbyss, playComboUp, playComboLost, playChestCharge, playChestOpen, playEnemyShot, playLaserWarn,
} from './game/sfx8';
import { getKnobs, isLite } from './perf';
import { createMusic } from './game/music';
import { pixelize } from './game/pixelize';
import { SHOP_ITEMS, SHOP_BY_ID, SHOP_BUYS, rollStock, applyShop, type ShopId } from './game/shop';
import { biomeFor, paintBiome, BIOME_COLOR, BIOME_NAME, type Biome } from './game/biomes';
import { createSnake, createSpider, type Mega } from './game/megabosses';
import { setCursorResist } from './cursor';
import { gameRecord, personalBest } from './record';
import { createArsenal, type Target as ArsTarget } from './game/arsenal';
import { UPGRADES, BY_ID, RARITY, computeStats, rollCards, xpNeed, lv, ultOf, type Levels, type Card, type Stats, type UpgradeId } from './game/upgrades';
import { ITEM_BY_ID, ITEM_RARITY, INV_MAX, rollItem, itemDesc, type ItemInst, type ItemRarity } from './game/items';
import { SYNERGIES, SYN_BY_ID, partTier, synergyTiers, type SynId } from './game/synergies';
import { createHostile, RED as H_RED, PINK as H_PINK, ORANGE as H_ORANGE, VIOLET as H_VIOLET } from './game/hostile';
import { createEldritch, GW as ELD_W, GH as ELD_H } from './game/eldritch';
import { setTurretZone, createTurretPainter, createOrbiterPainter, tierOf, TIER, type Tier } from './game/turrets';
import { createWatcherPainter, createSeerPainter, createBurner, WATCHER_N, SEER_N, WATCH_ROT, WATCH_STILL } from './game/eyes';
import { iconSvg } from './game/icons';
import { pixelateLogo } from './game/pixel-logo';
import { comboColor, comboTier, comboCss, COMBO_MAX } from './game/combo';
import { createChallenge, drawPortal, CH_INFO, CH_KINDS, type ChKind, type Challenge } from './game/portals';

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
  BOSS_EVERY: 900,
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
  EYE_LEVEL: 5, // eye turrets start appearing from this player level
  EYE_MAX: 12, // a turret absorbs at most this many eyes
  ORBIT_DIST: 210, // px: how far released eyes circle round the player
  ORBITERS_MAX: 16, // the final form stops spawning eyes above this many orbiters
  MAX_POWER_TIME: 10000, // rainbow logo: maximum power for 10 s
  SPIN_TURNS: 1.4, // spin power-up: turns per second the cursor must reach on the ring
  SPIN_HOLD: 200, // … and keep up for this long (ms)
  WARDEN_LEVEL: 7, // Wardens appear from this player level …
  WARDEN_EVERY: 45000, // … and again this long after the last one died
  WARDEN_BUFF: 1.6, // while one lives, every other logo has +60 % health
  CHEST_FIRST: 45000, // the first upgrade chest appears after this much game time …
  CHEST_EVERY: 70000, // … then one roughly this often (and one drops from every boss)
  CHEST_LIFE: 30000, // a chest waits this long (a power-up only 5 s)
  CHEST_MAX: 2,
  CHEST_R: 46, // stand inside this circle …
  CHEST_HOLD: 1000, // … for this long (ms, continuous) to open it
  CIRCLE_HOLD: 3000, // the power circle: stand in it this long (weapons off) to fire it
  CIRCLE_TIME: 9000, // how long a power circle waits
  CHEST_UPGRADE_CHANCE: 0.4, // a normal chest also holds an upgrade pick this often (boss chests always)
  LATE_LEVEL: 50, // the late game: tougher, bigger, more logos, shields, eye spheres
  ABYSS_LEVEL: 100, // the abomination: pure survival
  HURT_GRACE: 1500, // ms of invulnerability after an enemy attack hits the cursor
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
const SHIELD_C: RGB = [90, 220, 255];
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
/* megaboss marks for the health bar: a shield, a coiled snake of eyes, a spider */
const PIXEL_SHIELD = ['XXXXXXXXX', 'X.......X', 'X.XXXXX.X', 'X.X...X.X', 'X.X.X.X.X', 'X.X...X.X', '.X.XXX.X.', '..X...X..', '...XXX...'];
const PIXEL_SNAKE = ['....XXX..', '...X.X.X.', '...XXXXX.', '.....XX..', '..XXX....', '.X...X...', '.X...X...', '..XXX.XX.', '.......XX'];
const PIXEL_SPIDER = ['X.......X', '.X..X..X.', '..X.X.X..', 'X..XXX..X', '.XXX.XXX.', 'X..XXX..X', '..X.X.X..', '.X.....X.', 'X.......X'];

export function initSurvival(card: HTMLElement, svgMarkup: string) {
  // in the survival game every logo is drawn in pixels, like the rest of the game
  let logoMarkup = svgMarkup;
  pixelateLogo(svgMarkup).then((px) => {
    if (!px) return;
    logoMarkup = px;
    document.querySelectorAll<HTMLElement>('.survival__logo').forEach((e) => { e.innerHTML = px; });
  });
  const trigger = card.querySelector<HTMLButtonElement>('.playground__full');
  if (!trigger) return;
  const tpl = card.querySelector<HTMLTemplateElement>('.survival-icons');
  const icon = (name: string) => tpl?.content.querySelector(`[data-icon="${name}"]`)?.innerHTML ?? '';
  const muteIcons = card.querySelector('.playground__mute')?.innerHTML ?? '';
  /** 12×12 pixel icons for the HUD buttons, drawn like the card game's (crisp squares) */
  const PX: Record<string, string[]> = {
    pause: ['............', '............', '..aaa..aaa..', '..aaa..aaa..', '..aaa..aaa..', '..aaa..aaa..', '..aaa..aaa..', '..aaa..aaa..', '..aaa..aaa..', '..aaa..aaa..', '............', '............'],
    close: ['............', '.aa......aa.', '.aaa....aaa.', '..aaa..aaa..', '...aaaaaa...', '....aaaa....', '....aaaa....', '...aaaaaa...', '..aaa..aaa..', '.aaa....aaa.', '.aa......aa.', '............'],
  };
  const pxIcon = (name: string) => `<svg class="card-px px-btn" viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true" focusable="false"><g class="px-a">${PX[name].flatMap((row, y) => [...row].map((ch, x) => (ch === 'a' ? `<rect x="${x}" y="${y}" width="1" height="1"/>` : ''))).join('')}</g></svg>`;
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
    green: boolean; rainbow: boolean; nextJink: number; purple: boolean; minion: boolean;
    warden: boolean; slowUntil: number; slow: number;
    poisonDps: number; poisonUntil: number;
    /** late-game shield: absorbs damage before the logo starts to shrink */
    sh: number; shMax: number; shHit: number;
    /** eye spheres: their own health pool (they never shrink) */
    eye: EyeOrb | null;
    /** the eye turret (stationary, absorbs new eyes) */
    tur: TurretState | null;
    /** a released eye circling the player */
    orb: OrbState | null;
    /** a megaboss's hittable part (snake segment, spider eye): not a physics body, hits go to the boss */
    stub?: boolean;
    /** a zone enemy (jungle / ice / volcano): its own health pool, moved by hand, drawn on the canvas */
    zf?: ZF | null;
  };
  type TurretState = {
    count: number; hp: number; max: number; tier: Tier; paint: ReturnType<typeof createTurretPainter>;
    opened: number; atkAt: number; laserAt: number; spawnAt: number; volleys: number; nextVolley: number;
    flash: number; charge: number; dying: number; released: boolean; clock: number;
  };
  type OrbState = { hp: number; max: number; a: number; spin: number; dist: number; moveAt: number; atkAt: number; charge: number; flash: number; clock: number; paint: ReturnType<typeof createOrbiterPainter> };
  type EyeOrb = {
    kind: 'watcher' | 'seer'; hp: number; max: number; flash: number; clock: number; rot: number; atkAt: number;
    volleys: number; nextVolley: number; lid: number; blinkAt: number; charge: number; R: number;
    paint: ReturnType<typeof createWatcherPainter> | ReturnType<typeof createSeerPainter>;
    /** killed: the same pixel fire as the abyss swap climbs it, but nothing is underneath */
    dying: number; burner: ReturnType<typeof createBurner> | null;
  };
  type BossKind = 'logo' | 'snake' | 'spider';
  type Boss = { logo: Logo; hp: number; max: number; end: number; index: number; lastFlash: number; lastTick: number; super: boolean; kind: BossKind; mega: Mega | null; stubs: Logo[] };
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
  let elites: Logo[] = [];
  /* the shop: coins dropped by bosses, six exclusive boosts per run, three purchases */
  let coins = 0, purchases = 0, shopOpen = false, stock: ShopId[] = rollStock();
  const shopOwned = new Set<ShopId>();
  let coinDrops: { x: number; y: number; vx: number; vy: number; born: number }[] = [];
  /* relative mouse control: while you play, the pointer is locked and only its MOVEMENT drives your
     cursor (a virtual pointer vX/vY, in client coords). Menus release the lock so the real mouse can
     click; your cursor stays exactly where it was and carries on from there when play resumes. */
  let vX = -1, vY = -1, lockUsed = false;
  const locked = () => !!root && document.pointerLockElement === root;
  const wantsLock = () => open && running && !paused && !choosing && !boonOpen && !over;
  /** a shield that drifts down from the top now and then: catch it for 10 s of immunity to every shot and beam */
  let shieldDrop: { x: number; y: number; born: number } | null = null, nextShieldAt = 0, bulletImmuneUntil = 0;
  // megabosses: which kind came last (never twice in a row), a forced kind (dev), dying ones still animating
  let lastMega: BossKind | null = null, forceMega: BossKind | null = null, megaFx: Mega[] = [];
  /** everything of the boss that can be hit: the logo, or a megaboss's parts */
  const bossAll = (): Logo[] => (!boss ? [] : boss.mega ? boss.stubs : [boss.logo]);
  const music = createMusic();
  let bossCount = 0, nextBossAt = RULES.BOSS_EVERY, bossCalmUntil = 0, calmScore = 0;
  let pu: PU | null = null;
  // progression
  let levels: Levels = {};
  let stats: Stats = computeStats({});
  let plvl = 1, xp = 0, choosing = false, rerollsUsed = 0;
  // upgrade picks waiting to be shown: one per level gained, one per chest opened
  let picks: ('level' | 'chest' | 'item')[] = [];
  /* items, synergies, ultimates */
  let inv: ItemInst[] = [];
  let itemQueue: ItemInst[] = [];
  let synKnown: Partial<Record<SynId, number>> = {};
  const recent = new Map<string, number>();
  let ultDrought = 0;
  let combo = 0, comboUntil = 0, reaperCount = 0, regenAt = 0;
  let speedPx = 0, lastSpX = -1, lastSpY = -1;
  let shocks: { x: number; y: number; r: number; dmg: number; color: RGB; at: number }[] = [];
  let poisonTick = 0;
  /* late game: enemy attacks, eye spheres, the abyss */
  const hostile = createHostile();
  /* eye turrets: one at a time; new eyes open on a grid cell, then fly into it */
  let turret: Logo | null = null;
  type Eyeling = { x: number; y: number; born: number; flyAt: number; fx: number; fy: number; paint: ReturnType<typeof createTurretPainter> };
  let eyelings: Eyeling[] = [];
  let nextEyelingAt = 0;
  let hurtUntil = 0, lateAnnounced = false, nextEyeAt = 0, god = false; // god: dev-only test switch
  /** game-clock timers: they freeze with the game (pause, level-up, portal challenges) and an
      owner can be cancelled as a whole (a defeated boss leaves nothing behind) */
  type Later = { at: number; f: () => void; owner?: object; run: number };
  let laters: Later[] = [];
  const after = (ms: number, f: () => void, owner?: object) => { laters.push({ at: gt + ms, f, owner, run }); };
  const cancelLater = (owner: object) => { laters = laters.filter((l) => l.owner !== owner); };
  const stepLaters = () => {
    if (!laters.length) return;
    const due = laters.filter((l) => l.at <= gt);
    if (!due.length) return;
    laters = laters.filter((l) => l.at > gt);
    for (const l of due) if (l.run === run && running) l.f();
  };
  /* ---------- portal challenges (level 50+) ---------- */
  type Portal = { kind: ChKind; x: number; y: number; born: number; hold: number; closing: number; cracks: { x: number; y: number }[][]; beat: number };
  const CRACK1 = 0, CRACK2 = 480, BREAK = 1050, OPEN = 1900; // ms after the portal is born
  let portal: Portal | null = null, nextPortalAt = 0, lastPortalKind: ChKind | null = null;
  const abyssWon = new Set<ChKind>(); let abyssScore = 0;
  /** the challenge in progress; while set the main game is frozen (gt does not move) */
  type PMode = { phase: 'in' | 'intro' | 'play' | 'end' | 'out' | 'back'; t: number; kind: ChKind; ch: Challenge | null; won: boolean; px: number; py: number; ax: number; ay: number; endAt: number };
  let pmode: PMode | null = null;
  let retX = 0, retY = 0; // the cursor's offset from the mouse after a menu / challenge (melts as you move)
  /** where the player was when a menu dimmed the screen: the game resumes from exactly there, however
      the choice was made (mouse or keyboard) — the cursor no longer jumps to the clicked card */
  let heldAnchor: { x: number; y: number } | null = null;
  const holdAnchor = () => { if (!heldAnchor && running && !over) heldAnchor = { x: anchorX, y: anchorY }; };
  type BoonId = 'prism' | 'ricochet' | 'mirror' | 'comet' | 'phoenix' | 'meteor' | 'deadeye' | 'plumb' | 'focus';
  let boons: BoonId[] = [];
  let boonOpen = false, boonCards: BoonId[] = [];
  type Bolt = { x: number; y: number; vx: number; vy: number; life: number; dmg: number; home: boolean; c: RGB };
  let bolts: Bolt[] = [];
  type BoonFx = {
    rainAt: number; prismTokens: number; mirrorAt: number; phoenixAt: number; meteorAt: number; stillMs: number; deadeyeAt: number; plumbAt: number; focusAt: number; trailAt: number; trailHitAt: number;
    seers: { x: number; y: number; vx: number; vy: number; hit: Map<Logo, number> }[];
    trail: { x: number; y: number; born: number }[];
    meteors: { x: number; y: number; at: number }[];
    beams: { x1: number; y1: number; x2: number; y2: number; born: number; c: RGB; w: number }[];
    plumb: { x: number; y: number; at: number } | null;
    pulses: { x: number; y: number; born: number; c: RGB; r: number }[];
  };
  const freshFx = (): BoonFx => ({ rainAt: 0, prismTokens: 30, mirrorAt: 0, phoenixAt: 0, meteorAt: 0, stillMs: 0, deadeyeAt: 0, plumbAt: 0, focusAt: 0, trailAt: 0, trailHitAt: 0, seers: [], trail: [], meteors: [], beams: [], plumb: null, pulses: [] });
  let bfx = freshFx();
  let bossIntroAt = -1e9;
  type BossAtk = { at: number; n: number };
  let bossAtk: BossAtk = { at: 0, n: 0 };
  type Abyss = {
    start: number; // gt when it began
    fightAt: number; // gt when the attacks start (after the reveal)
    nextAt: number[]; // per attack layer: when its next pattern starts
    eld: ReturnType<typeof createEldritch>;
    offX: number; offY: number; // cursor offset that carries the player to the bottom
    hurtFlash: number;
    /** the eye minions that jump out of it after a minute (watchers ⇄ seers every 30 s) */
    minions: Minion[];
    nextSwap: number;
    minionKind: 'watcher' | 'seer' | null;
    /** transformations done in this wave (two, then they burn up), and the breather after */
    swaps: number; restUntil: number;
    /** the finale (5 minutes in): the head burns away and the eye floods the screen */
    finale: number;
    /** hearts drifting down before the finale: catch one for a life */
    hearts: { x: number; y: number; vy: number; sway: number }[];
    nextHeart: number;
  };
  type Minion = {
    kind: 'watcher' | 'seer'; side: -1 | 1; born: number; leaving: number; atkAt: number; volleys: number; nextVolley: number;
    lid: number; blinkAt: number; clock: number; rot: number; x: number; y: number; scale: number; R: number;
    paint: ReturnType<typeof createWatcherPainter> | ReturnType<typeof createSeerPainter>;
    /** swapping kinds: the old skin burns away to show the new one (from → paint) */
    burnAt: number; from: ReturnType<typeof createWatcherPainter> | ReturnType<typeof createSeerPainter> | null; fromKind: 'watcher' | 'seer'; fromR: number;
    burner: ReturnType<typeof createBurner>;
    dying?: boolean;
  };
  let abyss: Abyss | null = null;
  const ABYSS_INTRO = 4600; // darkness → the eye opens → the halves emerge from the shadow
  const abyssBest = { get: () => { try { return Number(localStorage.getItem('survival-abyss-best')) || 0; } catch { return 0; } }, save: (ms: number) => { try { if (ms > abyssBest.get()) { localStorage.setItem('survival-abyss-best', String(Math.round(ms))); return true; } } catch { /* private */ } return false; } };
  const fmtTime = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${Math.floor((ms % 1000) / 100)}`;
  type Chest = { x: number; y: number; born: number; until: number; hold: number; boss: boolean; opened: boolean };
  let chests: Chest[] = [];
  let nextChestAt = 0;
  let inPUWas = false;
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
  /*
   * Difficulty follows the player's LEVEL, not the clock or the score: every level adds a small,
   * steady step, so a build that keeps picking sensible upgrades keeps pace. Rough demand
   * (enemy HP arriving per second) vs level 1: ×2.8 at 10, ×7 at 20, ×14 at 30, while a typical
   * build has ×4, ×10 and ×20 the damage by then.
   */
  const sizeScale = () => clamp(Math.min(width, height) / 760, 0.62, 1.15);
  const L1 = () => plvl - 1;
  /** levels past 50 (the late game) */
  const L50 = () => Math.max(0, plvl - RULES.LATE_LEVEL);
  /** levels 90–99: the final climb to the abyss, much harder every level (×1.18 … ×3.2 on top of everything) */
  const L90 = () => Math.max(0, plvl - 89);
  const finalMul = () => (L90() ? 1 + 0.18 * L90() + 0.022 * L90() * L90() : 1);
  const lateMul = () => (plvl >= RULES.LATE_LEVEL ? 1.25 * (1 + 0.025 * L50() + 0.0003 * L50() * L50()) : 1) * finalMul();
  const toughNow = () => (1 + 0.07 * L1() + 0.0025 * L1() * L1()) * lateMul();
  const cruiseNow = () => (1.1 + Math.min(2, 0.05 * L1())) * (0.75 + Math.random() * 0.5) * (1 + 0.05 * L90());
  const spawnGap = () => Math.max(L90() ? 110 : 200, 1600 / (1 + 0.06 * L1()) / (1 + 0.025 * L50()) / (1 + 0.12 * L90()));
  const batchNow = () => 1;
  const floorPop = () => Math.min(24, 8 + Math.floor(L1() * 0.6)) + Math.min(16, Math.floor(L50() * 0.3)) + Math.floor(L90() * 1.5);

  /* ============================================================= logos */
  const tierClass = (t: number) => (t >= 3.4 ? 't3' : t >= 2.4 ? 't2' : t >= 1.6 ? 't1' : '');
  const makeLogo = (base: number, x: number, y: number, opts: { boss?: boolean; golden?: boolean; purple?: boolean; minion?: boolean; warden?: boolean } = {}) => {
    // special rolls: purple 1/200, rainbow 1/100, green 1/100, golden 1/30
    const roll = Math.random();
    const forced = opts.boss || opts.golden || opts.purple || opts.minion || opts.warden;
    const purple = !!opts.purple || (!forced && roll < 1 / 200);
    const rainbow = !forced && !purple && roll < 1 / 200 + 1 / 100;
    const green = !forced && !purple && !rainbow && roll < 1 / 200 + 2 / 100;
    const golden = !opts.boss && !opts.minion && !opts.warden && !purple && !rainbow && !green && (opts.golden || Math.random() < 1 / 30);
    // specials are bigger and tougher: green/rainbow +75 % size & health, purple 2× size/mass & 3× hp
    if (green || rainbow) base = Math.round(base * 1.75);
    if (purple) base = Math.round(base * 2);
    if (opts.warden) base = Math.round(base * 1.9);
    const e = document.createElement('span');
    e.className = 'survival__logo';
    e.innerHTML = logoMarkup;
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
    const tough = opts.boss ? 1 : toughNow() * (opts.warden ? 6 : purple ? 3 : opts.minion ? 3 : green || rainbow ? 1.75 : 1);
    const l: Logo = {
      el: e, body, base, hp: 1, w, h, born: gt, tough, golden, goldUntil: gt + GRACE + 5000,
      cruise: opts.boss ? 0.8 : opts.warden ? 0.55 : rainbow ? 4.5 : purple ? 0.8 : cruiseNow(), boss: !!opts.boss,
      green, rainbow, nextJink: 0, purple, minion: !!opts.minion, warden: !!opts.warden, slowUntil: 0, slow: 0,
      poisonDps: 0, poisonUntil: 0, sh: 0, shMax: 0, shHit: 0, eye: null, tur: null, orb: null,
    };
    // late game: some logos carry a shield layer that has to break first
    if (!opts.boss && !opts.minion && plvl >= RULES.LATE_LEVEL && Math.random() < Math.min(0.6, 0.15 + 0.01 * L50())) {
      l.shMax = l.sh = 0.7 * Math.min(1.5, 0.5 + 0.015 * L50());
      e.classList.add('is-shielded');
    }
    if (opts.minion) { l.cruise = 1; e.classList.add('is-minion'); }
    if (opts.warden) e.classList.add('is-warden');
    if (golden) e.classList.add('is-golden');
    if (green) e.classList.add('is-green');
    if (rainbow) e.classList.add('is-rainbow');
    if (purple) e.classList.add('is-purple');
    const tc = tierClass(tough);
    if (tc && !green && !rainbow && !purple && !opts.minion && !opts.warden) e.classList.add(tc);
    if (opts.boss) e.classList.add('is-boss');
    byBody.set(body.id, l);
    Composite.add(engine.world, body);
    const a = Math.random() * Math.PI * 2;
    Body.setVelocity(body, { x: Math.cos(a) * l.cruise, y: Math.sin(a) * l.cruise });
    Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.03);
    if (!opts.boss) logos.push(l);
    return l;
  };
  const randomBase = () => Math.round((34 + Math.floor(Math.random() * 5) * 7) * sizeScale() * 1.1 * (1 + Math.min(0.5, 0.01 * L50())));
  // new logos drift in from just inside a random edge, heading into the arena
  const spawnOne = () => {
    if (logos.length >= RULES.HARD_CAP) return;
    if (biome && !abyss && Math.random() < zoneShare() && spawnZoneFoe()) return;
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
    hostile.cancel(l); // its laser telegraphs die with it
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
    if (l.sh > 0) {
      const take = Math.min(l.sh, a);
      l.sh -= take; a -= take; l.shHit = gt;
      if (l.sh <= 0) { l.sh = 0; l.el.classList.remove('is-shielded'); debris(l.body.position.x, l.body.position.y, 14, SHIELD_C, 1.5, 4); playBossHit(); }
      if (a <= 0) return;
    }
    pending.set(l, (pending.get(l) ?? 0) + a);
  };
  const applyDamage = () => {
    for (const [l, amount] of pending) {
      if (!byBody.has(l.body.id)) continue;
      if (l.zf) { zoneDamage(l, amount / HP); continue; }
      if (l.tur) {
        // turrets never shrink: their eyelids close as health drops
        const t = l.tur;
        if (t.dying) continue;
        t.hp -= amount / HP;
        t.flash = 0.1;
        if (t.hp <= 0) { t.hp = 0; t.dying = gt; playBossHit(); } // closes, then bursts (stepTurrets)
        continue;
      }
      if (l.orb) {
        l.orb.hp -= amount / HP;
        l.orb.flash = 0.1;
        if (l.orb.hp <= 0) kill(l);
        continue;
      }
      if (l.eye) {
        // eye spheres never shrink: damage only shows in their health bar and a white flash
        if (l.eye.dying) continue;
        l.eye.hp -= amount / HP;
        l.eye.flash = 0.12;
        if (l.eye.hp <= 0) {
          // it burns away (stepEyes finishes it off once the fire reaches the top)
          l.eye.hp = 0; l.eye.dying = gt; l.eye.charge = 0;
          l.eye.burner = createBurner(l.eye.kind === 'watcher' ? WATCHER_N : SEER_N);
          playNuke();
        }
        continue;
      }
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
  const kill = (l: Logo, scored = true, dropsXP = true) => {
    const i = logos.indexOf(l);
    if (i < 0) return;
    logos.splice(i, 1);
    removeLogo(l);
    if (l === turret) turret = null;
    if (elites.includes(l)) elites = elites.filter((e) => e !== l);
    shatter(l.body.position.x, l.body.position.y, l.base, l.body.velocity);
    if (!scored) return;
    kills++;
    // Combo: every kill within the window adds a point (up to 50); missing the window loses it all
    if (stats.rage) { combo = Math.min(stats.rage.max, (gt < comboUntil ? combo : 0) + 1); comboUntil = gt + stats.rage.keep * 1000; }
    // Reaper: every Nth kill sends a death wave over the whole screen
    if (stats.reaper && ++reaperCount >= stats.reaper.every) { reaperCount = 0; reaperWave(); }
    const now = performance.now();
    deathQueue = Math.max(now, deathQueue) + 40;
    if (deathQueue - now < 500) playDeath((l.base - 24) / 40, (deathQueue - now) / 1000);
    const goldKill = l.golden && gt < l.goldUntil;
    const pts = goldKill ? 50 : 5 * Math.floor(l.tough);
    addScore(5 * Math.round((pts * stats.scoreMul) / 5), l.body.position.x, l.body.position.y, goldKill);
    // XP stays where it fell until the cursor collects it
    const special = l.minion || l.green || l.rainbow || l.purple || goldKill;
    // tougher logos are worth more, so levelling keeps pace with the difficulty
    // (fractional: the XP curve is steep, so each kill's worth grows gently with the level)
    const worth = 0.6 + 0.3 * toughNow();
    if (dropsXP) arsenal.dropXP(l.body.position.x, l.body.position.y, l.zf ? (l.zf.kind === 'golem' ? 12 : 4) * worth : l.tur ? (3 + 2 * l.tur.count) * worth : l.orb ? worth : l.warden ? 20 * worth : special ? 5 * worth : worth);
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
    if (l.eye) {
      // every eye sphere pays exactly one chest (it's flagged dead above, so this runs once)
      burst(l.body.position.x, l.body.position.y, l.eye.R * 2.4, RED, 50);
      shake();
      playBossDown();
      spawnChest(l.body.position.x, l.body.position.y, false, true);
      toast(l.eye.kind === 'watcher' ? 'WATCHER DOWN · CHEST!' : 'SEER DOWN · CHEST!', 'is-good');
    }

    if (l.zf) zoneDied(l);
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
  const reaperWave = () => {
    if (!stats.reaper) return;
    const all = boss ? [...logos, ...bossAll()] : logos.slice();
    for (const L of all) hitHP(L, stats.reaper.dmg);
    rings.push({ x: anchorX, y: anchorY, age: 0, radius: Math.hypot(width, height), color: [176, 102, 255], dur: 0.7, flash: 0, width: 3, top: false });
    flash('is-heal');
    playNuke();
  };
  const isSpecial = (l: Logo) => l.boss || l.minion || l.warden || l.green || l.rainbow || l.purple || (l.golden && gt < l.goldUntil);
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
  // the black hole is painted small and scaled up without smoothing, animated in steps (pixel art)
  const HOLE_PX = 4;
  const holeCv = document.createElement('canvas');
  const holeG = holeCv.getContext('2d')!;
  const drawHoles = (out: CanvasRenderingContext2D) => {
    const t = Math.floor((performance.now() / 1000) * 12) / 12; // 12 fps steps
    for (const h of holes) {
      const life = clamp((h.end - gt) / 4000, 0, 1);
      const s = Math.min(1, (1 - life) / 0.08) * Math.min(1, life / 0.1); // open fast, collapse at the end
      if (s <= 0.01) continue;
      const H = 30 * s * sizeScale(); // event horizon radius
      // faint reach boundary: a dashed pixel ring
      out.save();
      out.strokeStyle = rgba(PURPLE, 0.25 * s); out.lineWidth = HOLE_PX; out.setLineDash([HOLE_PX, HOLE_PX * 2]);
      out.beginPath(); out.arc(Math.round(h.x), Math.round(h.y), h.radius, 0, Math.PI * 2); out.stroke();
      out.restore();
      const box = Math.ceil((H * 14) / HOLE_PX);
      if (holeCv.width !== box) { holeCv.width = box; holeCv.height = box; }
      holeG.setTransform(1, 0, 0, 1, 0, 0);
      holeG.clearRect(0, 0, box, box);
      holeG.imageSmoothingEnabled = false;
      const g = holeG;
      g.save();
      g.setTransform(1 / HOLE_PX, 0, 0, 1 / HOLE_PX, box / 2, box / 2);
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
      out.save();
      out.imageSmoothingEnabled = false;
      const D = box * HOLE_PX;
      out.drawImage(holeCv, Math.round(h.x - D / 2), Math.round(h.y - D / 2), D, D);
      out.restore();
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
    // (no bounce on the score: it just counts)
  };

  /* ============================================================= lives */
  const showLives = () => {
    const max = stats.maxLives;
    const hearts = el.lives.querySelectorAll('.survival__heart');
    if (hearts.length !== max) el.lives.innerHTML = Array.from({ length: max }, () => `<span class="survival__heart">${pixelIcon(PIXEL_HEART, 21)}</span>`).join('');
    el.lives.querySelectorAll('.survival__heart').forEach((h, i) => h.classList.toggle('is-lost', i >= lives));
    el.lives.setAttribute('aria-label', `${lives} of ${max} lives`);
  };
  const loseLife = (reason: string) => {
    if (!running || over || god) return;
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
    if (boons.includes('phoenix') && gt >= bfx.phoenixAt && !abyss) {
      // Phoenix Heart: the hit becomes a firestorm instead
      bfx.phoenixAt = gt + 45000; hurtUntil = gt + 3000;
      hostile.clear();
      boonBlast(anchorX, anchorY, 420 * sizeScale(), 1200, [255, 140, 40]);
      bfx.pulses.push({ x: anchorX, y: anchorY, born: gt, c: [255, 160, 60], r: 360 });
      playLifeGain(); flash('is-heal'); shake(); toast('PHOENIX HEART!', 'is-frenzy');
      return;
    }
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
    // a wipe-out pays score but no XP: otherwise one boss kill would flood several levels (and
    // the level-based difficulty with them) at once; the boss's chest is the reward instead
    const all = logos.slice();
    for (const l of all) kill(l, scored, false);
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
  /** a big centred title card (megabosses): a small line over a large name */
  const banner = (sub: string, title: string, cls = '') => {
    const host = root.querySelector<HTMLElement>('.survival__megabanner');
    if (!host) return;
    host.innerHTML = '';
    const b = document.createElement('div');
    b.className = `survival__bannercard ${cls}`;
    b.innerHTML = `<span class="survival__bannersub"></span><span class="survival__bannertitle"></span>`;
    (b.firstChild as HTMLElement).textContent = sub; (b.lastChild as HTMLElement).textContent = title;
    host.append(b);
    b.addEventListener('animationend', (e) => { if (e.target === b) b.remove(); });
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
    // which megaboss: random, never the same one twice in a row
    let kind: BossKind = 'logo';
    if (sup) { const pool = (['logo', 'snake', 'spider'] as BossKind[]).filter((k) => k !== lastMega); kind = forceMega ?? pool[Math.floor(Math.random() * pool.length)]; lastMega = kind; forceMega = null; }
    const base = Math.round(Math.min(clamp(Math.min(width, height) * 0.26, 110, 240) * (sup ? 2 : 1), Math.min(width, height) * 0.6));
    const x = width / 2 + (Math.random() - 0.5) * width * 0.3;
    const y = height / 2 + (Math.random() - 0.5) * height * 0.2;
    const l = makeLogo(base, x, y, { boss: true });
    if (sup && kind === 'logo') l.el.classList.add('is-super');
    const max = Math.round((28 + (bossCount - 1) * 10) * 1.5 * (sup ? 2.5 : 1) * (1 + 0.08 * (plvl - 1)) * (kind === 'snake' ? 1.8 : kind === 'spider' ? 1.4 : 1));
    boss = { logo: l, hp: max, max, end: gt + (kind !== 'logo' ? 80000 : sup ? 60000 : RULES.BOSS_TIME), index: bossCount, lastFlash: 0, lastTick: -1, super: sup, kind, mega: null, stubs: [] };
    if (kind !== 'logo') {
      // the snake and spider are drawn; the logo stays as their invisible, unmovable core
      l.el.style.display = 'none';
      Body.setStatic(l.body, true);
      l.body.isSensor = true;
      l.body.collisionFilter = { group: 0, category: 0, mask: 0 };
      const b = boss;
      const host = {
        size: () => ({ w: width, h: height }), anchor: () => ({ x: anchorX, y: anchorY }), hostile, owner: b,
        hurt: (why: string) => hurt(why), burst: (x: number, y: number, r: number, c: RGB, n: number) => burst(x, y, r, c, n),
        shake: () => shake(), pop: (sz: number) => playDeath(sz), step: () => playStep(),
      };
      b.mega = kind === 'snake' ? createSnake(host) : createSpider(host);
      for (const o of logos.slice()) kill(o, false, false); // the arena is cleared for it: a megaboss fights alone
    }
    // eyes that were still opening would become a new turret mid-fight: they fizzle instead
    for (const e of eyelings) if (!e.flyAt) burst(e.x, e.y, 40, RED, 10);
    eyelings = eyelings.filter((e) => e.flyAt);
    nextBossAt = bossThreshold(bossCount + 1);
    playBossSpawn();
    music.play(sup ? 'mega' : 'boss');
    arsenal.hurt(); // the Sentinel drops back to its first stage
    if (sup) { banner(kind === 'logo' ? 'MEGABOSS · KILL THE MINIONS' : 'MEGABOSS', kind === 'snake' ? 'THE SNAKE' : kind === 'spider' ? 'THE SPIDER' : 'THE SHIELDED ONE', 'is-mega'); after(250, () => playEvilLaugh()); }
    else toast(`BOSS ${bossCount} INCOMING`, 'is-boss');
    if (kind === 'logo') burst(x, y, base * 1.4, RED, 40);
    if (sup && kind === 'logo') {
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const d = base * 0.95;
        const m = makeLogo(Math.round(randomBase() * 1.7), clamp(x + Math.cos(a) * d, 80, width - 80), clamp(y + Math.sin(a) * d, 120, height - 80), { minion: true });
        m.el.classList.add('is-spawning');
      }
    }
    el.boss.hidden = false;
    // the bar arrives in two beats: the frame opens from the middle, then the health pours in from
    // the centre outwards (restart the CSS animation for every boss)
    bossIntroAt = gt;
    el.boss.classList.remove('is-intro'); void el.boss.offsetWidth; el.boss.classList.add('is-intro');
    el.boss.classList.toggle('is-super', sup);
    // every megaboss gets its own mark and frame on the health bar
    if (sup) el.boss.dataset.mega = kind; else delete el.boss.dataset.mega;
    const skull = el.boss.querySelector('.survival__skull');
    if (skull) skull.innerHTML = pixelIcon(!sup ? PIXEL_SKULL : kind === 'snake' ? PIXEL_SNAKE : kind === 'spider' ? PIXEL_SPIDER : PIXEL_SHIELD, sup ? 18 : 14);
    el.bossLabel.textContent = kind === 'snake' ? 'MEGABOSS · SNAKE' : kind === 'spider' ? 'MEGABOSS · SPIDER' : sup ? 'MEGABOSS · SHIELDED' : `BOSS ${bossCount}`;
  };
  const minionsLeft = () => logos.reduce((n, l) => n + (l.minion ? 1 : 0), 0);
  const shielded = () => !!boss && boss.super && minionsLeft() > 0;
  const endBoss = (defeated: boolean, quiet = false) => {
    const b = boss;
    if (!b) return;
    boss = null; // free first: no second resolution from the same event
    bossCalmUntil = gt + 10000; calmScore = score;
    if (!over) music.play(baseSong());
    // everything it was still preparing dies with it: queued attacks, laser telegraphs, beams, bombs
    cancelLater(b); hostile.cancel(b); bossAtk = { at: 0, n: bossAtk.n };
    el.boss.hidden = true;
    if (b.mega) { const c = b.mega.core(); Body.setPosition(b.logo.body, c); if (defeated) b.mega.die(); else { b.mega.die(); } megaFx.push(b.mega); }
    const { x, y } = b.logo.body.position;
    removeLogo(b.logo);
    nextBossAt = Math.max(nextBossAt, bossThreshold(bossCount + 1));
    if (defeated) {
      if (!b.mega) { burst(x, y, b.logo.base * 2.2, WHITE, 120); burst(x, y, b.logo.base * 1.6, RED, 0); }
      shake();
      playBossDown();
      addScore(100 + b.index * 50, x, y, true);
      toast('BOSS DEFEATED', 'is-good');
      after(600, () => { if (!over) spawnChest(x, y, true); }); // every boss drops a chest (with a rarer item and an upgrade)
      dropCoins(x, y, (b.super ? 10 : 3 + Math.floor(b.index / 2)) * (shopOwned.has('midas') ? 2 : 1));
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
    if (boss.mega?.immune()) return; // still entering the screen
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
    const dur = kind === 'spin' ? RULES.CIRCLE_TIME : RULES.PU_TIME;
    pu = { kind, x, y, R, start: gt, end: gt + dur, dur, fill: 0, holds: new Map(), resolved: false, locked: false, ang: null, omega: 0, okSince: null, hum: null };
    playPowerSpawn();
    toast(kind === 'spin' ? 'POWER CIRCLE · STAND IN IT 3s' : 'EXTRA LIFE', kind === 'spin' ? 'is-blast' : 'is-good');
  };
  // the hit area: the outer timer ring (never smaller than a comfortable touch target)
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
      if (p.kind === 'spin') powerBlast(p.x, p.y, Math.hypot(width, height)); // whole map (fires once: the slot is already free)
      else { burst(p.x, p.y, p.R * 3, LIFE_C, 60); gainLife(); }
      playPick();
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
      // the power circle: stand inside for 3 continuous seconds (weapons off meanwhile); leaving resets it
      const inside = Math.hypot(anchorX - p.x, anchorY - p.y) <= spinTrack(p);
      if (inside) {
        if (!p.locked) { p.locked = true; p.hum = startChargeHum(); root.classList.add('is-spinning'); }
        p.fill = Math.min(1, p.fill + dt / RULES.CIRCLE_HOLD);
        p.hum?.update(p.fill, p.fill >= 1);
        if (p.fill >= 1) { resolvePU(); return; }
      } else if (p.locked) {
        // stepped out before it fired: progress is lost
        if (p.fill > 0.08) { rings.push({ x: p.x, y: p.y, age: 0, radius: spinTrack(p), color: RED, dur: 0.35, flash: 0, width: 2, top: true }); playPowerFail(); }
        p.fill = 0;
        unlockSpin(p);
      }
      // it waits for a charge already under way
      if (gt >= p.end && !p.locked) resolvePU();
      return;
    }
    // the extra-life box charges while the cursor stands inside it (no clicking), drains when it leaves
    const inside = cursorInPU(p);
    if (inside) p.fill += 0.85 * s;
    else p.fill -= 0.25 * s;
    p.fill = clamp(p.fill, 0, 1);
    if (p.fill >= 1) { resolvePU(); return; } // collected
    if (gt >= p.end) resolvePU();
  };
  // the box's activation area (the life box is a square, the spin ring its track)
  function cursorInPU(p: PU) {
    if (p.kind === 'spin') return p.locked;
    const h = p.R * 1.2;
    return Math.abs(anchorX - p.x) <= h && Math.abs(anchorY - p.y) <= h;
  }
  /** inside an active power-up: every attack is off until the cursor steps out */
  const disarmed = () => !!pu && !pu.resolved && cursorInPU(pu);
  // feedback when the cursor steps in / out of a power-up
  const stepPUFeedback = () => {
    const now = disarmed();
    if (now !== inPUWas) {
      inPUWas = now;
      root.classList.toggle('is-disarmed', now);
      if (now && pu) { playCardHover(); rings.push({ x: pu.x, y: pu.y, age: 0, radius: pu.R * 1.5, color: pu.kind === 'life' ? LIFE_C : BLAST_C, dur: 0.35, flash: 0, width: 2, top: true }); toast('WEAPONS OFF · CHARGING', ''); }
    }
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
    const wl = megaWalls();
    if (wl) anchorX = clamp(anchorX, wl + 10, width - wl - 10);
  };
  /** damage in HP (a basic logo starts with 100), plus a nudge along (dirx, diry) */
  const hitHP = (L: Logo, dmg: number, dirx = 0, diry = 0, push = 0) => {
    if (!byBody.has(L.body.id) && !L.boss) return;
    damage(L, dmg * HP * (L.boss || L.warden ? stats.bossMul : 1));
    if (push && !L.stub && !L.body.isStatic) {
      const k = push * (L.boss ? 0.05 : L.warden ? 0.15 : isSpecial(L) ? 0.5 : 1);
      Body.setVelocity(L.body, { x: L.body.velocity.x + dirx * k, y: L.body.velocity.y + diry * k });
    }
  };
  /** area damage around (x, y): full damage in the middle, half at the edge, a small shove */
  const blastAt = (x: number, y: number, r: number, dmg: number, color: RGB, push: number, echo = false) => {
    // Aftershock: every explosion goes off again a moment later
    if (stats.aftershock && !echo && shocks.length < 40) shocks.push({ x, y, r: r * 0.85, dmg: dmg * stats.aftershock, color, at: gt + 350 });
    const all = boss ? [...logos, ...bossAll()] : logos;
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
    if (disarmed() || abyss) return; // standing in a power-up (or in the abyss): no attacks
    if (gt < bangReadyAt) { rings.push({ x, y, age: 0, radius: 16, color: RED, dur: 0.25, flash: 0, width: 1, top: true }); return; }
    bangReadyAt = gt + stats.bangCd * 1000;
    // Event Horizon turns the click into a gravity well
    if (arsenal.well(x, y)) { playZap(); return; }
    const radius = stats.bangR * sizeScale();
    const all = boss ? [...logos, ...bossAll()] : logos;
    for (const L of all) {
      let dx = L.body.position.x - x, dy = L.body.position.y - y;
      if (Math.hypot(dx, dy) < 4) { const a = Math.random() * Math.PI * 2; dx = Math.cos(a) * 4; dy = Math.sin(a) * 4; }
      const d = Math.max(0, Math.hypot(dx, dy) - L.w * 0.4);
      if (d > radius) continue;
      const fall = Math.pow(1 - d / radius, 1.2);
      const dd = Math.hypot(dx, dy) || 1;
      hitHP(L, stats.bangDmg * (0.4 + 0.6 * fall), dx / dd, dy / dd, 2 * fall); // was a 20-strength launch
      if (!L.stub) Body.setAngularVelocity(L.body, L.body.angularVelocity + (Math.random() - 0.5) * 0.08 * fall);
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
    for (const l of logos) if (gt - l.born >= GRACE && !(l.tur && l.tur.dying) && !(l.eye && l.eye.dying)) targetsNow.push(l);
    if (boss) targetsNow.push(...bossAll());
  };
  const arsenal = createArsenal({
    targets: () => targetsNow,
    alive: (t) => byBody.has(t.body.id) || (!!boss && (boss.logo === t || boss.stubs.includes(t as Logo))),
    anchor: () => ({ x: anchorX, y: anchorY }),
    size: () => ({ w: width, h: height }),
    hit: (t, dmg, o) => {
      if (shellBlocks(t as Logo, o.x, o.y)) return; // a Glacier Shell's front
      hitHP(t as Logo, dmg, o.dirx, o.diry, o.push);
      if (o.crit) debris(o.x, o.y, 4, GOLD, 1, 3, true);
    },
    blast: blastAt,
    frost: frostAt,
    collectXP: (n) => gainXP(n),
    frenzy: () => frenzy(),
    priority: () => (warden && gt - warden.born >= GRACE ? warden : null),
    disarmed: () => disarmed() || !!abyss, // the abyss: no attacks at all
    spark: (x, y, c, n) => {
      if (particles.length > 600) return;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, v = 0.3 + Math.random(), max = 0.2 + Math.random() * 0.25;
        particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: max, max, size: 0.8 + Math.random(), color: c, glow: true });
      }
    },
    sound: { shoot: playShoot, zap: playZap, pickup: playPickup },
    poison: (t, total, dur) => {
      const L = t as Logo;
      if (total <= 0) return;
      const left = L.poisonUntil > gt ? (L.poisonDps * (L.poisonUntil - gt)) / 1000 : 0;
      L.poisonDps = Math.min(4000, (left + total) / dur);
      L.poisonUntil = gt + dur * 1000;
      L.el.classList.add('is-poisoned');
    },
    chill: (t, slow, dur) => {
      const L = t as Logo;
      L.slow = L.slowUntil > gt ? Math.max(L.slow, slow) : slow;
      L.slowUntil = Math.max(L.slowUntil, gt + dur * 1000);
      L.el.classList.add('is-frozen');
    },
    hpFrac: (t) => {
      const L = t as Logo;
      if (L.boss && boss) return clamp(boss.hp / boss.max, 0, 1);
      if (L.tur) return clamp(L.tur.hp / L.tur.max, 0, 1);
      if (L.zf) return clamp(L.zf.hp / L.zf.max, 0, 1);
      if (L.orb) return clamp(L.orb.hp / L.orb.max, 0, 1);
      if (L.eye) return clamp(L.eye.hp / L.eye.max, 0, 1);
      return clamp((L.hp - DEATH_SIZE) / (1 - DEATH_SIZE), 0, 1);
    },
    slowed: (t) => (t as Logo).slowUntil > gt,
    pull: (x, y, r, k, dt) => {
      for (const L of logos) {
        const dx = x - L.body.position.x, dy = y - L.body.position.y, d = Math.hypot(dx, dy);
        if (d > r || d < 4) continue;
        const f = k * 10 * dt * (1 - d / r) * (L.warden ? 0.3 : 1);
        Body.setVelocity(L.body, { x: L.body.velocity.x + (dx / d) * f, y: L.body.velocity.y + (dy / d) * f });
      }
    },
    shove: (x, y, r, dmg) => {
      const all = boss ? [...logos, ...bossAll()] : logos;
      for (const L of all) {
        const dx = L.body.position.x - x, dy = L.body.position.y - y, d = Math.hypot(dx, dy) || 1;
        if (d > r + L.w * 0.5) continue;
        const f = 1 - Math.min(1, d / (r + L.w * 0.5));
        hitHP(L, dmg * (0.5 + 0.5 * f), dx / d, dy / d, 3 + 6 * f);
      }
      rings.push({ x, y, age: 0, radius: r, color: [200, 208, 216], dur: 0.4, flash: 0, width: 3, top: false });
    },
    bonusXP: (frac) => { const n = xpNeed(plvl) * frac; if (n > 0) { toast(`+${Math.round(n)} XP`, 'is-good'); gainXP(n / stats.xpMul); } },
    rage: () => (stats.rage && gt < comboUntil ? combo : 0),
    tough: () => toughNow(),
    nudge: (t, vx, vy) => { const L = t as Logo; if (L.boss) return; Body.setVelocity(L.body, { x: L.body.velocity.x + vx, y: L.body.velocity.y + vy }); },
    speed: () => speedPx,
    lostLives: () => Math.max(0, stats.maxLives - lives),
    logoCount: () => logos.length,
  });

  /* ======================================================= levelling */
  const refreshStats = () => {
    stats = applyShop(computeStats(levels, inv), shopOwned);
    arsenal.setStats(stats);
    if (lives > stats.maxLives) lives = stats.maxLives;
    // announce synergies that just switched on, or grew
    const now = synergyTiers(levels, inv);
    for (const id of Object.keys(now) as SynId[]) {
      const t = now[id]!, was = synKnown[id] ?? 0;
      if (!was) announce('SYNERGY', SYN_BY_ID[id].name, SYN_BY_ID[id].desc(t), SYN_BY_ID[id].parts, SYN_BY_ID[id].color);
      else if (t > was) toast(`${SYN_BY_ID[id].name.toUpperCase()} ${roman(t)}`, 'is-good');
    }
    synKnown = now;
    updateSyns();
  };
  const roman = (n: number) => ['', 'I', 'II', 'III', 'IV', 'V'][n] ?? String(n);
  const partIcon = (part: string, size: number) => (part.startsWith('item:') ? iconSvg(`item-${part.slice(5)}`, size) : iconSvg(part, size));
  const partName = (part: string) => (part.startsWith('item:') ? ITEM_BY_ID[part.slice(5) as keyof typeof ITEM_BY_ID].name : BY_ID[part as UpgradeId]?.name ?? part);
  /** the big banner for a synergy or an ultimate: which parts made it, and what it does */
  let bannerT = 0;
  const announce = (kicker: string, name: string, desc: string, parts: string[], color: string) => {
    if (!el.banner) return;
    el.banner.style.setProperty('--sc', color);
    el.banner.innerHTML = `<span class="survival__banner-kick">${kicker}</span>
      <span class="survival__banner-parts">${parts.map((p, i) => `${i ? '<b>+</b>' : ''}<span class="survival__banner-part" title="${partName(p)}">${partIcon(p, 30)}</span>`).join('')}</span>
      <span class="survival__banner-name">${name}</span><span class="survival__banner-desc">${desc}</span>`;
    el.banner.hidden = false;
    el.banner.classList.remove('is-in'); void el.banner.offsetWidth; el.banner.classList.add('is-in');
    clearTimeout(bannerT);
    bannerT = window.setTimeout(() => { el.banner.hidden = true; }, 3200);
    playChargeFull();
    rings.push({ x: anchorX, y: anchorY, age: 0, radius: 160, color: [255, 255, 255], dur: 0.6, flash: 90, width: 3, top: true });
  };
  function gainXP(n: number) {
    if (!running) return;
    xp += n * stats.xpMul;
    if (abyss) return;
    while (xp >= xpNeed(plvl)) { xp -= xpNeed(plvl); plvl++; picks.push('level'); }
    checkBiome();
    if (plvl >= RULES.ABYSS_LEVEL) { startAbyss(); return; }
    if (plvl >= RULES.LATE_LEVEL && !lateAnnounced) {
      lateAnnounced = true;
      announce('LEVEL 50', 'The Swarm Hardens', 'Bigger, tougher logos with shields, and red-eye spheres that shoot back. Each sphere drops a chest.', [], '#ff3848');
      flash('is-hurt'); playBossSpawn();
    }
    if (picks.length && !choosing) openLevelUp();
  }
  /** what a card would do for your synergies: complete one, grow one, or bring one closer */
  const synHint = (part: string) => {
    const L2 = { ...levels } as Record<string, number>;
    const inv2 = inv.slice();
    if (part.startsWith('item:')) inv2.push({ id: part.slice(5) as ItemInst['id'], rarity: 'common', uid: -1 });
    else L2[part] = (L2[part] ?? 0) + 1;
    const before = synergyTiers(levels, inv), after = synergyTiers(L2, inv2);
    for (const sy of SYNERGIES) {
      if (!sy.parts.includes(part)) continue;
      if (after[sy.id] && !before[sy.id]) return `<span class="survival__card-syn is-new" style="--sc:${sy.color}">★ ACTIVATES ${sy.name.toUpperCase()}</span>`;
    }
    for (const sy of SYNERGIES) {
      if (!sy.parts.includes(part)) continue;
      if ((after[sy.id] ?? 0) > (before[sy.id] ?? 0)) return `<span class="survival__card-syn" style="--sc:${sy.color}">▲ ${sy.name.toUpperCase()} ${roman(after[sy.id]!)}</span>`;
    }
    for (const sy of SYNERGIES) {
      if (!sy.parts.includes(part) || before[sy.id]) continue;
      const have = sy.parts.filter((p) => partTier(L2, inv2, p) > 0).length;
      if (have > 1 || (have === 1 && sy.parts.some((p) => p !== part && partTier(levels, inv, p) > 0))) return `<span class="survival__card-syn" style="--sc:${sy.color}">◆ ${sy.name.toUpperCase()} ${have}/${sy.parts.length}</span>`;
    }
    return '';
  };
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
    const kind = u.kind === 'weapon' ? 'WEAPON' : u.kind === 'evolution' ? 'EVOLVED' : u.kind === 'legendary' ? 'SPECIAL' : u.kind === 'ultimate' ? (cur ? 'POWER UP' : 'ONLY ONE PER RUN') : 'UPGRADE';
    return `<button type="button" class="survival__card r-${u.rarity}" data-i="${i}" style="--rc:${RARITY[u.rarity].color}"><span class="survival__card-key">${i + 1}</span>
      <span class="survival__card-icon">${iconSvg(u.id, 48)}</span>
      <span class="survival__card-rarity">${RARITY[u.rarity].label} · ${kind}</span>
      <span class="survival__card-name">${u.name}</span>
      <span class="survival__card-lv">${cur === 0 ? 'NEW' : `LV ${cur} → ${cur + 1}`}${u.max > 1 ? ` / ${u.max}` : ''}</span>
      <span class="survival__card-desc">${u.desc(c.next)}</span>${synHint(c.id)}</button>`;
  };
  const itemCardHtml = (it: ItemInst) => {
    const R = ITEM_RARITY[it.rarity];
    return `<div class="survival__card survival__itemcard r-${it.rarity}" style="--rc:${R.color}">
      <span class="survival__card-icon">${iconSvg(`item-${it.id}`, 64)}</span>
      <span class="survival__card-rarity">${R.label} · ITEM</span>
      <span class="survival__card-name">${ITEM_BY_ID[it.id].name}</span>
      <span class="survival__card-desc">${itemDesc(it)}</span>${synHint(`item:${it.id}`)}</div>`;
  };
  const slotHtml = (it: ItemInst | undefined, i: number, swap: boolean) => (it
    ? `<button type="button" class="survival__slot r-${it.rarity}" data-slot="${i}" style="--rc:${ITEM_RARITY[it.rarity].color}" ${swap ? '' : 'disabled'} title="${ITEM_BY_ID[it.id].name}: ${itemDesc(it)}">${iconSvg(`item-${it.id}`, 30)}<span class="survival__slot-key">${i + 1}</span></button>`
    : `<span class="survival__slot is-empty"></span>`);
  const renderItem = () => {
    const it = itemQueue[0];
    if (!it) return;
    const full = inv.length >= INV_MAX;
    el.levelup.classList.add('is-item', 'is-chest');
    el.cards.innerHTML = itemCardHtml(it);
    el.slots.innerHTML = Array.from({ length: INV_MAX }, (_, i) => slotHtml(inv[i], i, full)).join('');
    el.bagHint.textContent = full ? 'BAG FULL · CLICK AN ITEM TO SWAP IT FOR THE NEW ONE' : `BAG ${inv.length} / ${INV_MAX}`;
    el.bag.hidden = false;
    el.reroll.hidden = true;
    el.take.hidden = false;
    el.take.textContent = full ? 'LEAVE IT' : 'TAKE IT';
    setText('lvtitle', el.lvTitle, 'TREASURE!');
    setText('lvsub', el.lvSub, `NEW ${ITEM_RARITY[it.rarity].label} ITEM${picks.length > 1 ? ` · ${picks.length} TO PICK` : ''}`);
    el.lvHint.textContent = full ? '1–5 TO SWAP · L TO LEAVE IT' : 'ENTER OR 1 TO TAKE IT';
    el.take.focus({ preventScroll: true });
  };
  const renderCards = () => {
    el.levelup.classList.remove('is-item');
    el.bag.hidden = true;
    el.take.hidden = true;
    el.reroll.hidden = false;
    el.lvHint.textContent = '1 · 2 · 3 TO PICK · R TO REROLL';
    el.cards.innerHTML = cards.map(cardHtml).join('');
    const left = stats.rerolls - rerollsUsed;
    el.reroll.textContent = `REROLL (${Math.max(0, left)})`;
    (el.reroll as HTMLButtonElement).disabled = left <= 0;
    // the title says where this pick came from: a level gained or a chest opened
    const chest = picks[0] === 'chest';
    const levelsLeft = picks.filter((k) => k === 'level').length;
    setText('lvtitle', el.lvTitle, chest ? 'TREASURE!' : 'LEVEL UP!');
    el.levelup.classList.toggle('is-chest', chest);
    setText('lvsub', el.lvSub, `${chest ? 'UPGRADE CHEST' : `LV ${plvl - levelsLeft + 1}`} · CHOOSE ONE${picks.length > 1 ? ` · ${picks.length} TO PICK` : ''}`);
  };
  /** a fresh hand of cards (keeps the choices varied and makes sure the ultimates turn up) */
  const deal = () => {
    for (const [k, v] of recent) { const n = v * 0.6; if (n < 0.05) recent.delete(k); else recent.set(k, n); }
    cards = rollCards(levels, stats.luck, { plvl, inv, recent, ultDrought });
    for (const c of cards) if (c.kind === 'upgrade') recent.set(c.id, (recent.get(c.id) ?? 0) + 1);
    if (!ultOf(levels) && plvl >= 6) ultDrought = cards.some((c) => c.kind === 'upgrade' && BY_ID[c.id].kind === 'ultimate') ? 0 : ultDrought + 1;
  };
  const showPick = () => {
    if (picks[0] === 'item') renderItem();
    else { deal(); renderCards(); el.cards.querySelector<HTMLButtonElement>('.survival__card')?.focus({ preventScroll: true }); }
  };
  function openLevelUp() {
    holdAnchor();
    choosing = true;
    cancelAnimationFrame(raf);
    raf = 0;
    el.levelup.hidden = false;
    root.classList.add('is-choosing');
    playLevelUp();
    showPick();
  }
  const reroll = () => {
    if (!choosing || picks[0] === 'item' || rerollsUsed >= stats.rerolls) return;
    rerollsUsed++;
    deal();
    renderCards();
    playCardHover();
  };
  /** one pick is done: the next one in the queue, or back to the game */
  const nextPick = () => {
    picks.shift(); // exactly one reward per level / chest / item
    if (picks.length > 0) { showPick(); return; }
    choosing = false;
    el.levelup.hidden = true;
    el.levelup.classList.remove('is-item');
    root.classList.remove('is-choosing');
    if (!paused) startLoop();
  };
  const choose = (i: number) => {
    const c = cards[i];
    if (!choosing || picks[0] === 'item' || !c) return;
    playPick();
    if (c.kind === 'fallback') {
      if (c.id === 'heal') gainLife(); else addScore(50, width / 2, height / 2, true);
    } else {
      const was = lv(levels, c.id);
      const u = BY_ID[c.id];
      // never two different ultimates (a stale card can't sneak one in)
      if (u.kind === 'ultimate' && ultOf(levels) && ultOf(levels) !== c.id) { nextPick(); return; }
      levels = { ...levels, [c.id]: c.next };
      refreshStats();
      if (c.id === 'fortress' || c.id === 'vitality') lives = Math.min(stats.maxLives, lives + 1);
      if (u.kind === 'ultimate' && was === 0) announce('ULTIMATE UNLOCKED', u.name, u.desc(1), [c.id], RARITY.ultimate.color);
      else if (u.kind === 'ultimate') toast(`${u.name.toUpperCase()} LV ${c.next}`, 'is-frenzy');
      else if (u.kind === 'evolution') toast(`EVOLVED: ${u.name.toUpperCase()}`, 'is-frenzy');
      else if (was === 0 && u.kind === 'weapon') toast(`NEW WEAPON: ${u.name.toUpperCase()}`, 'is-good');
      showLives();
      updateOwned();
    }
    nextPick();
  };
  /** take the chest's item (into a free slot, or in place of slot `swap`), or leave it */
  const takeItem = (swap?: number) => {
    if (!choosing || picks[0] !== 'item') return;
    const it = itemQueue[0];
    if (!it) { nextPick(); return; }
    const full = inv.length >= INV_MAX;
    if (full && swap === undefined) return; // full: pick a slot to swap, or leave it
    itemQueue.shift();
    if (swap !== undefined && full) {
      const old = inv[swap];
      inv = inv.map((x, k) => (k === swap ? it : x));
      toast(`${ITEM_BY_ID[old.id].name.toUpperCase()} → ${ITEM_BY_ID[it.id].name.toUpperCase()}`, 'is-good');
    } else {
      inv = [...inv, it];
      toast(`+ ${ITEM_BY_ID[it.id].name.toUpperCase()}`, 'is-good');
    }
    playPick();
    refreshStats();
    if (it.id === 'locket' && lives < stats.maxLives) { lives++; flash('is-heal'); playLifeGain(); }
    showLives();
    updateInv();
    nextPick();
  };
  const leaveItem = () => {
    if (!choosing || picks[0] !== 'item') return;
    itemQueue.shift();
    playCardHover();
    nextPick();
  };
  // the HUD bag: five slots, rarity-coloured, hover for what each does
  const updateInv = () => {
    if (!el.inv) return;
    el.inv.innerHTML = Array.from({ length: INV_MAX }, (_, i) => {
      const it = inv[i];
      return it ? `<span class="survival__islot r-${it.rarity}" style="--rc:${ITEM_RARITY[it.rarity].color}" title="${ITEM_BY_ID[it.id].name} (${ITEM_RARITY[it.rarity].label.toLowerCase()}): ${itemDesc(it)}">${iconSvg(`item-${it.id}`, 22)}</span>` : '<span class="survival__islot is-empty"></span>';
    }).join('');
    el.inv.setAttribute('aria-label', `Items: ${inv.length ? inv.map((it) => ITEM_BY_ID[it.id].name).join(', ') : 'none'}`);
  };
  // active synergies: small chips under the logo count
  const updateSyns = () => {
    if (!el.syns) return;
    const ids = Object.keys(synKnown) as SynId[];
    el.syns.innerHTML = ids.map((id) => {
      const sy = SYN_BY_ID[id], t = synKnown[id]!;
      return `<span class="survival__syn" style="--sc:${sy.color}" title="${sy.name} ${roman(t)}: ${sy.desc(t)} (${sy.parts.map(partName).join(' + ')})">${sy.parts.map((p) => partIcon(p, 14)).join('')}<span>${sy.name.toUpperCase()} ${roman(t)}</span></span>`;
    }).join('');
  };
  /** pause menu: the whole build with plain descriptions */
  const renderBuild = () => {
    if (!el.build) return;
    const u = ultOf(levels);
    const parts: string[] = [];
    const owned = UPGRADES.filter((c) => lv(levels, c.id) > 0 && c.id !== u);
    parts.push(`<p class="survival__build-h">CARDS ${owned.length + (u ? 1 : 0)}</p>${owned.length ? `<div class="survival__deck">${owned.map((c) => { const L = lv(levels, c.id); return `<div class="survival__dcard"><div class="survival__dcard-top">${iconSvg(c.id, 32)}<span><b>${c.name}</b><i>LV ${L}${c.max ? ` / ${c.max}` : ''}</i></span></div><ul>${Array.from({ length: L }, (_, k) => `<li>${c.desc(k + 1)}</li>`).join('')}</ul></div>`; }).join('')}</div>` : '<p class="survival__build-row is-faint">Level up to pick cards</p>'}`);
    if (shopOwned.size) parts.push(`<p class="survival__build-h">SHOP ${shopOwned.size}/${SHOP_BUYS}</p>${[...shopOwned].map((id) => `<p class="survival__build-row" style="--rc:#b066ff">${iconSvg(`shop-${id}`, 20)}<span><b>${SHOP_BY_ID[id].name}</b> ${SHOP_BY_ID[id].desc}</span></p>`).join('')}`);
    if (u) parts.push(`<p class="survival__build-h">ULTIMATE</p><p class="survival__build-row">${iconSvg(u, 20)}<span><b>${BY_ID[u].name} LV ${lv(levels, u)}</b> ${BY_ID[u].desc(1)}</span></p>`);
    parts.push(`<p class="survival__build-h">ITEMS ${inv.length}/${INV_MAX}</p>${inv.length ? inv.map((it) => `<p class="survival__build-row" style="--rc:${ITEM_RARITY[it.rarity].color}">${iconSvg(`item-${it.id}`, 20)}<span><b>${ITEM_BY_ID[it.id].name}</b> <i>${ITEM_RARITY[it.rarity].label}</i> ${itemDesc(it)}</span></p>`).join('') : '<p class="survival__build-row is-faint">Open chests to find items</p>'}`);
    const ids = Object.keys(synKnown) as SynId[];
    parts.push(`<p class="survival__build-h">SYNERGIES</p>${ids.length ? ids.map((id) => `<p class="survival__build-row" style="--rc:${SYN_BY_ID[id].color}">${SYN_BY_ID[id].parts.map((p) => partIcon(p, 16)).join('')}<span><b>${SYN_BY_ID[id].name} ${roman(synKnown[id]!)}</b> ${SYN_BY_ID[id].desc(synKnown[id]!)}</span></p>`).join('') : '<p class="survival__build-row is-faint">Own the right upgrades together — cards marked ◆ / ★ lead to one</p>'}`);
    el.build.innerHTML = parts.join('');
  };
  /* ========================================================= the shop */
  const shopInfo = (id: ShopId | null) => {
    if (!id) { el.shopInfo.innerHTML = '<span class="is-faint">Hover an item to see what it does · click to buy</span>'; return; }
    const it = SHOP_BY_ID[id], owned = shopOwned.has(id);
    const why = owned ? 'YOURS' : purchases >= SHOP_BUYS ? 'NO PURCHASES LEFT THIS RUN' : coins < it.price ? `NEED ${it.price - coins} MORE COIN${it.price - coins > 1 ? 'S' : ''}` : 'CLICK TO BUY';
    el.shopInfo.innerHTML = `${iconSvg(`shop-${id}`, 36)}<span><b>${it.name}</b> <i>● ${it.price}</i><br>${it.desc}</span><em class="${why === 'CLICK TO BUY' || why === 'YOURS' ? 'is-ok' : ''}">${why}</em>`;
  };
  const renderShop = () => {
    el.shopWallet.textContent = `● ${coins}`;
    el.shopLeft.textContent = `${SHOP_BUYS - purchases}/${SHOP_BUYS} PURCHASES LEFT`;
    const tile = (id: ShopId) => {
      const it = SHOP_BY_ID[id], owned = shopOwned.has(id), can = !owned && purchases < SHOP_BUYS && coins >= it.price;
      return `<button class="survival__ware${owned ? ' is-sold' : ''}${can ? '' : ' is-dim'}" type="button" data-ware="${id}" aria-label="${it.name}, ${it.price} coins: ${it.desc}">${iconSvg(`shop-${id}`, 48)}<span class="survival__tag">${owned ? 'SOLD' : `● ${it.price}`}</span></button>`;
    };
    el.shelves.innerHTML = [stock.slice(0, 3), stock.slice(3, 6)].map((row) => `<div class="survival__shelf">${row.map(tile).join('')}</div>`).join('');
    shopInfo(null);
  };
  const updateCoins = () => { el.coins.textContent = String(coins); el.shopBtn.classList.toggle('has-coins', coins > 0); };
  /** the shop opens only from a menu (pause, level-up cards, items, boons): never mid-fight */
  const inMenu = () => open && running && !over && (paused || choosing || boonOpen);
  const openShop = () => {
    if (!inMenu() || shopOpen) return;
    shopOpen = true;
    renderShop(); el.shop.hidden = false;
    music.muffle(false); if (!isGameMuted()) music.play('shop');
    el.keeperSay.textContent = KEEPER_HELLO[Math.floor(Math.random() * KEEPER_HELLO.length)];
    playPick();
  };
  const closeShop = () => {
    if (!shopOpen) return;
    shopOpen = false; el.shop.hidden = true; // back to the menu it was opened from
    if (!isGameMuted()) music.play(boss ? (boss.super ? 'mega' : 'boss') : baseSong());
  };
  const KEEPER_HELLO = ['Coins first. Then we talk. Three purchases a run, no exceptions.', 'You bring boss coin. I bring things nobody else sells.', 'Browse. Don\'t touch the glass.', 'Every item here is one of a kind. Like me.'];
  const KEEPER_SOLD = ['A wise investment.', 'Pleasure doing business.', 'Spend it well.', 'No refunds.', 'Excellent taste.'];
  /** the purchase: the keeper nods, the coins pour into the till, the item flies off the shelf to you */
  const saleFx = (tile: HTMLElement | null) => {
    const k = el.keeper;
    k.classList.remove('is-sale'); void k.offsetWidth; k.classList.add('is-sale');
    el.keeperSay.textContent = KEEPER_SOLD[Math.floor(Math.random() * KEEPER_SOLD.length)];
    const fx = el.keeperFx;
    fx.innerHTML = Array.from({ length: 14 }, (_, i) => `<i style="--a:${(i / 14) * 360}deg;--d:${40 + (i % 3) * 18}px;--t:${i * 30}ms"></i>`).join('');
    if (tile) {
      const ic = tile.querySelector('svg');
      if (ic) {
        const a = ic.getBoundingClientRect(), b = el.keeper.getBoundingClientRect();
        const fly = ic.cloneNode(true) as SVGElement;
        fly.classList.add('survival__flyware');
        fly.style.left = `${a.left}px`; fly.style.top = `${a.top}px`;
        fly.style.setProperty('--dx', `${b.left + b.width / 2 - a.left - a.width / 2}px`);
        fly.style.setProperty('--dy', `${b.top + 30 - a.top - a.height / 2}px`);
        document.body.appendChild(fly);
        setTimeout(() => fly.remove(), 900);
      }
    }
  };
  const buyWare = (id: ShopId) => {
    const it = SHOP_BY_ID[id];
    if (shopOwned.has(id) || purchases >= SHOP_BUYS || coins < it.price) { playPowerFail(); shopInfo(id); return; }
    coins -= it.price; purchases++; shopOwned.add(id);
    refreshStats(); updateCoins(); playChestOpen();
    const tile = el.shelves.querySelector<HTMLElement>(`[data-ware="${id}"]`);
    saleFx(tile);
    renderShop(); shopInfo(id);
    const sold = el.shelves.querySelector<HTMLElement>(`[data-ware="${id}"]`);
    sold?.classList.add('is-stamped');
    if (shopOpen && el.build && !el.pause.hidden) renderBuild();
  };
  /** a boss falls: coins burst out of it and have to be picked up */
  const dropCoins = (x: number, y: number, n: number) => {
    for (let k = 0; k < n; k++) { const a = Math.random() * Math.PI * 2, sp = 180 + Math.random() * 260; coinDrops.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, born: gt + k * 30 }); }
  };
  const stepCoins = (dt: number) => {
    const s = dt / 1000;
    for (let i = coinDrops.length - 1; i >= 0; i--) {
      const c = coinDrops[i];
      if (gt < c.born) continue;
      c.vx *= Math.pow(0.04, s); c.vy *= Math.pow(0.04, s);
      const dx = anchorX - c.x, dy = anchorY - c.y, d = Math.hypot(dx, dy) || 1;
      if (gt - c.born > 500 && d < 170 * sizeScale()) { c.vx += (dx / d) * 2600 * s; c.vy += (dy / d) * 2600 * s; }
      c.x = clamp(c.x + c.vx * s, 20, width - 20); c.y = clamp(c.y + c.vy * s, 60, height - 20);
      if (d < 34) { coinDrops.splice(i, 1); coins++; updateCoins(); playPickup(); continue; }
      if (gt - c.born > 30000) coinDrops.splice(i, 1);
    }
  };
  const drawCoins = (g: CanvasRenderingContext2D) => {
    const P = 3;
    for (const c of coinDrops) {
      if (gt < c.born) continue;
      const age = gt - c.born;
      if (age > 26000 && Math.floor(age / 120) % 2) continue; // blinking: about to vanish
      const spin = Math.abs(Math.cos(age / 180 + c.x)), w = Math.max(1, Math.round(4 * spin));
      const x = Math.round(c.x / P) * P, y = Math.round(c.y / P) * P;
      g.fillStyle = 'rgba(255,216,74,0.25)'; g.fillRect(x - 6 * P, y - 6 * P, 12 * P, 12 * P);
      g.fillStyle = '#b07a12'; g.fillRect(x - (w + 1) * P, y - 4 * P, (w + 1) * 2 * P, 8 * P);
      g.fillStyle = '#ffd84a'; g.fillRect(x - w * P, y - 4 * P, w * 2 * P, 8 * P);
      if (w > 1) { g.fillStyle = '#fff6c0'; g.fillRect(x - (w - 1) * P, y - 3 * P, P, 3 * P); }
    }
  };

  /* ========================================================= chests */
  // an upgrade chest waits much longer than a power-up; reaching it opens the 3-card picker
  // (no XP, no level): one chest = one upgrade
  const spawnChest = (x?: number, y?: number, fromBoss = false, force = false) => {
    if (abyss) return;
    if (chests.length >= RULES.CHEST_MAX && !fromBoss && !force) return;
    const m = 70;
    const cx = x ?? m + Math.random() * (width - 2 * m);
    const cy = y ?? 110 + Math.random() * (height - 110 - m);
    chests.push({ x: clamp(cx, m, width - m), y: clamp(cy, 110, height - m), born: gt, until: gt + RULES.CHEST_LIFE, hold: 0, boss: fromBoss, opened: false });
    playPowerSpawn();
    toast(fromBoss ? 'BOSS CHEST!' : 'CHEST · STAND IN IT 1s', 'is-frenzy');
  };
  /** opening: once only (flagged and removed at once), an item into the queue, sometimes an upgrade too */
  const openChest = (c: Chest) => {
    if (c.opened) return;
    c.opened = true;
    const i = chests.indexOf(c);
    if (i >= 0) chests.splice(i, 1);
    burst(c.x, c.y, 90, GOLD, 40);
    playChestOpen();
    itemQueue.push(rollItem(stats.itemLuck, c.boss ? 'rare' : 'common'));
    picks.push('item');
    if (c.boss || Math.random() < RULES.CHEST_UPGRADE_CHANCE) picks.push('chest');
    if (!choosing) openLevelUp();
  };
  const stepChests = (dt: number) => {
    if (gt >= nextChestAt) { spawnChest(); nextChestAt = gt + RULES.CHEST_EVERY * stats.chestMul * (0.8 + Math.random() * 0.4); }
    for (let i = chests.length - 1; i >= 0; i--) {
      const c = chests[i];
      if (c.opened) continue;
      if (gt >= c.until && c.hold <= 0) { chests.splice(i, 1); rings.push({ x: c.x, y: c.y, age: 0, radius: 30, color: GOLD, dur: 0.4, flash: 0, width: 2, top: true }); continue; }
      // stand inside the circle for a full second; stepping out resets it
      const inside = !choosing && Math.hypot(anchorX - c.x, anchorY - c.y) <= RULES.CHEST_R;
      if (inside) {
        c.hold += dt;
        playChestCharge(Math.min(1, c.hold / RULES.CHEST_HOLD)); // a music box winding up
        if (c.hold >= RULES.CHEST_HOLD) openChest(c);
      } else c.hold = 0;
    }
  };
  // pixel chest, drawn 3 px per pixel: gold trim, wooden body, a keyhole; it bobs and sparkles
  const CHEST_PX = [
    '..dddddddddd..', '.dyyyyyyyyyyd.', 'dyobbbbbbbboyd', 'dyobbbbbbbboyd', 'dyyyyyyyyyyyyd',
    'dyobbbywbbboyd', 'dyobbbyybbboyd', 'dyobbbbbbbboyd', 'dyyyyyyyyyyyyd', '.dddddddddddd.',
  ];
  const CHEST_C: Record<string, string> = { d: '#3a2410', y: '#ffd84a', o: '#c8861e', b: '#8a4b1c', w: '#ffffff' };
  const drawChests = (g: CanvasRenderingContext2D) => {
    const now = performance.now();
    for (const c of chests) {
      const left = (c.until - gt) / RULES.CHEST_LIFE;
      if (c.until - gt < 5000 && c.hold <= 0 && Math.floor(now / 150) % 2 === 0) continue; // blinks in its last 5 s
      const px = 4, bob = Math.round(Math.sin(now / 300 + c.x) * 2);
      const x0 = Math.round(c.x - 7 * px), y0 = Math.round(c.y - 5 * px + bob);
      // glow and reach ring
      const near = Math.hypot(anchorX - c.x, anchorY - c.y) < RULES.CHEST_R * 3;
      g.fillStyle = `rgba(255,216,74,${near ? 0.22 : 0.12})`;
      g.beginPath(); g.arc(c.x, c.y, 42 + Math.sin(now / 200) * 3, 0, Math.PI * 2); g.fill();
      CHEST_PX.forEach((row, y) => { for (let x = 0; x < row.length; x++) { const k = row[x]; if (k === '.') continue; g.fillStyle = CHEST_C[k]; g.fillRect(x0 + x * px, y0 + y * px, px, px); } });
      // the activation circle (dashed), the time left (thin) and the hold progress (thick, white)
      g.strokeStyle = `rgba(255,216,74,${near ? 0.7 : 0.4})`; g.lineWidth = 1;
      g.setLineDash([4, 5]);
      g.beginPath(); g.arc(c.x, c.y, RULES.CHEST_R, 0, Math.PI * 2); g.stroke();
      g.setLineDash([]);
      g.strokeStyle = 'rgba(255,216,74,0.8)'; g.lineWidth = 2;
      g.beginPath(); g.arc(c.x, c.y, RULES.CHEST_R + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left); g.stroke();
      if (c.hold > 0) {
        const k = Math.min(1, c.hold / RULES.CHEST_HOLD);
        g.strokeStyle = '#ffffff'; g.lineWidth = 5;
        g.beginPath(); g.arc(c.x, c.y, RULES.CHEST_R - 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); g.stroke();
      }
      // sparkles
      const sa = now / 400 + c.y;
      g.fillStyle = '#fff';
      g.fillRect(Math.round(c.x + Math.cos(sa) * 36) - 1, Math.round(c.y + Math.sin(sa) * 26) - 1, 3, 3);
      g.font = '8px "Press Start 2P", monospace'; g.textAlign = 'center'; g.fillStyle = '#ffd84a';
      g.fillText(c.boss ? 'BOSS CHEST' : 'CHEST', c.x, c.y - 34 + bob);
      g.fillStyle = c.hold > 0 ? '#ffffff' : 'rgba(255,255,255,0.7)';
      g.fillText(c.hold > 0 ? `${Math.round(Math.min(1, c.hold / RULES.CHEST_HOLD) * 100)}%` : 'HOLD 1s', c.x, c.y + RULES.CHEST_R + 20);
    }
  };
  // the Warden: a crown above it and its own health bar (it's the priority target)
  const CROWN = ['y.y.y.y', 'yyyyyyy', 'ywyrywy', 'yyyyyyy'];
  const drawWarden = (g: CanvasRenderingContext2D) => {
    if (!warden) return;
    const { x, y } = warden.body.position;
    const top = y - warden.h * 0.6 - 18;
    const px = 3;
    const c: Record<string, string> = { y: '#ffd84a', w: '#ffffff', r: '#b066ff' };
    CROWN.forEach((row, j) => { for (let i = 0; i < row.length; i++) { const k = row[i]; if (k === '.') continue; g.fillStyle = c[k]; g.fillRect(Math.round(x - 3.5 * px + i * px), Math.round(top - 6 + j * px), px, px); } });
    const f = clamp((warden.hp - DEATH_SIZE) / (1 - DEATH_SIZE), 0, 1);
    const w = Math.max(60, warden.w * 0.9);
    g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(Math.round(x - w / 2) - 1, Math.round(top + 10), Math.round(w) + 2, 6);
    g.fillStyle = '#b066ff'; g.fillRect(Math.round(x - w / 2), Math.round(top + 11), Math.round(w * f), 4);
    g.font = '7px "Press Start 2P", monospace'; g.textAlign = 'center'; g.fillStyle = '#d7b0ff';
    g.fillText('WARDEN · +60% HP AURA', x, top + 26);
  };

  // the owned upgrades, as small pixel icons with their level
  const updateOwned = () => {
    const owned = UPGRADES.filter((u) => lv(levels, u.id) > 0);
    el.owned.innerHTML = owned.map((u) => `<span class="survival__own r-${u.rarity}" title="${u.name}" style="--rc:${RARITY[u.rarity].color}">${iconSvg(u.id, 24)}${u.max > 1 ? `<b>${lv(levels, u.id)}</b>` : ''}</span>`).join('');
  };

  /* ========================================================== drawing */
  const sizeCanvas = (c: HTMLCanvasElement, g: CanvasRenderingContext2D) => {
    const dpr = Math.min(window.devicePixelRatio || 1, isLite() ? 1 : 1.5);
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
    const inside = p.locked;
    const pulse = 0.5 + 0.5 * Math.sin(now / 90);
    g.save();
    // the activation area
    g.beginPath(); g.arc(p.x, p.y, T, 0, Math.PI * 2);
    g.fillStyle = rgba(c, inside ? 0.16 + 0.08 * pulse : 0.08); g.fill();
    g.setLineDash([6, 8]); g.lineDashOffset = -now / 40;
    g.strokeStyle = rgba(inside ? WHITE : c, inside ? 0.9 : 0.6); g.lineWidth = 2;
    g.stroke();
    g.setLineDash([]);
    // charge: a thick arc that fills over 3 s, white-hot near the end
    const gc = prog >= 0.98 ? WHITE : heatColor(prog);
    g.shadowColor = rgba(gc, 0.9); g.shadowBlur = 6 + prog * 16;
    g.strokeStyle = rgba(gc, 0.95); g.lineWidth = 7;
    g.beginPath(); g.arc(p.x, p.y, T + 12, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.002, prog)); g.stroke();
    g.shadowBlur = 0;
    // time left (thin outer arc)
    g.strokeStyle = rgba(WHITE, 0.4); g.lineWidth = 2;
    g.beginPath(); g.arc(p.x, p.y, T + 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * remain); g.stroke();
    // centre: a pixel burst that grows with the charge
    const px = 4, k = 1 + prog * 1.5;
    g.fillStyle = rgba(c, 0.95);
    for (const [dx, dy] of [[0, -2], [0, 2], [-2, 0], [2, 0], [0, 0], [-1, -1], [1, 1], [1, -1], [-1, 1]]) g.fillRect(Math.round(p.x + dx * px * k - px), Math.round(p.y + dy * px * k - px), px * 2, px * 2);
    g.font = '10px "Press Start 2P", monospace';
    g.textAlign = 'center';
    g.fillStyle = rgba(c, 1);
    g.fillText('POWER CIRCLE', p.x, p.y - T - 32);
    g.fillStyle = '#fff';
    g.fillText(inside ? `${(Math.max(0, 1 - prog) * RULES.CIRCLE_HOLD / 1000).toFixed(1)}s` : `${Math.max(0, (p.end - gt) / 1000).toFixed(1)}`, p.x, p.y + T + 40);
    g.font = '8px "Press Start 2P", monospace';
    if (!inside) { g.fillStyle = rgba(WHITE, 0.55 + pulse * 0.3); g.fillText('STAND INSIDE FOR 3s', p.x, p.y + T + 58); }
    else { g.fillStyle = rgba(WHITE, 0.6); g.fillText('CHARGING · WEAPONS OFF', p.x, p.y + T + 58); }
    g.restore();
  };
  // the extra-life box: stand inside it until it fills
  const drawPU = (g: CanvasRenderingContext2D, p: PU) => {
    if (p.kind === 'spin') { drawSpin(g, p); return; }
    const c = LIFE_C;
    const remain = clamp((p.end - gt) / p.dur, 0, 1);
    const h = Math.round(p.R * 1.2);
    const inside = cursorInPU(p);
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 90);
    const x0 = Math.round(p.x - h), y0 = Math.round(p.y - h), sz = h * 2;
    g.save();
    g.fillStyle = 'rgba(5,10,12,0.6)';
    g.fillRect(x0 - 6, y0 - 6, sz + 12, sz + 12);
    // charge fills the box from the bottom
    const fh = Math.round(sz * p.fill);
    g.fillStyle = rgba(c, inside ? 0.45 + 0.15 * pulse : 0.3);
    g.fillRect(x0, y0 + sz - fh, sz, fh);
    // frame: thick and bright while you're in it
    g.strokeStyle = rgba(inside ? WHITE : c, inside ? 1 : 0.9);
    g.lineWidth = inside ? 4 : 3;
    g.strokeRect(x0, y0, sz, sz);
    // time left: a bar under the box
    g.fillStyle = rgba(WHITE, 0.25); g.fillRect(x0, y0 + sz + 10, sz, 3);
    g.fillStyle = rgba(WHITE, 0.8); g.fillRect(x0, y0 + sz + 10, Math.round(sz * remain), 3);
    // pixel heart
    const H = ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'];
    const px = Math.max(3, Math.round(p.R / 10));
    g.fillStyle = '#fff';
    H.forEach((row, j) => { for (let i = 0; i < 7; i++) if (row[i] === 'X') g.fillRect(Math.round(p.x - 3.5 * px + i * px), Math.round(p.y - 3.5 * px + j * px), px, px); });
    g.font = '10px "Press Start 2P", monospace';
    g.textAlign = 'center';
    g.fillStyle = rgba(c, 1);
    g.fillText('+1 LIFE', p.x, y0 - 14);
    g.fillStyle = inside ? rgba(WHITE, 0.6 + 0.4 * pulse) : rgba(WHITE, 0.7);
    g.font = '8px "Press Start 2P", monospace';
    g.fillText(inside ? `CHARGING ${Math.round(p.fill * 100)}% · WEAPONS OFF` : 'STAND INSIDE', p.x, y0 + sz + 30);
    g.restore();
  };
  const drawTop = (dt: number) => {
    sizeCanvas(fxTop, ctxTop);
    const g = ctxTop;
    if (topDrawn) g.clearRect(0, 0, width, height);
    topDrawn = !!pu || running || !!abyss || holes.length > 0 || shielded() || rings.some((r) => r.top) || !!boss?.mega || megaFx.length > 0;
    // ages for all rings advance here (once per frame)
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.age += dt / 1000;
      if (r.age >= r.dur) { rings.splice(i, 1); continue; }
      if (r.top && r.age >= 0) drawRing(g, r, r.age / r.dur);
    }
    if (holes.length) drawHoles(g);
    if (shielded()) drawShield(g);
    if (running) drawChests(g);
    if (pu) drawPU(g, pu);
    if (running) {
      drawWarden(g);
      drawShields(g);
      drawZone(g);
      drawEyes(g);
      drawTurrets(g);
      arsenal.draw(g);
      // the abyss covers everything below it; only its shots (and your cursor) sit on top
      if (abyss) drawAbyss(g);
      hostile.draw(g, gt / 1000);
      drawBoons(g);
      drawShieldDrop(g);
      drawCoins(g);
      drawBiomeWave(g);
      // megabosses (and the spider's walls) render above everything else
      for (const m of megaFx) { m.drawUnder(g, gt / 1000); m.draw(g, gt / 1000); }
      if (boss?.mega) { boss.mega.drawUnder(g, gt / 1000); boss.mega.draw(g, gt / 1000); }
      if (portal) drawMainPortal(g);
      drawLens();
      // just hit: the cursor blinks while it can't be hurt
      if (gt < hurtUntil && Math.floor(gt / 90) % 2 === 0) { g.strokeStyle = '#ff3848'; g.lineWidth = 3; g.beginPath(); g.arc(anchorX, anchorY, 16, 0, Math.PI * 2); g.stroke(); }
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
  /* Combo counter (top right, under the buttons) and the cursor share the combo's colour; the
     higher the combo the livelier it gets: calm → glow + a few sparks → rainbow → MAX */
  let comboShown = -1, comboTierShown = -1, sparkAcc = 0, lastSparkT = 0;
  const html = document.documentElement;
  const updateCombo = () => {
    const n = stats.rage && gt < comboUntil ? combo : 0;
    if (!n) {
      if (comboShown !== 0) { comboShown = 0; el.combo.hidden = true; html.classList.remove('combo-on', 'combo-rainbow'); html.style.removeProperty('--combo-c'); }
      return;
    }
    const t = performance.now() / 1000, c = comboCss(comboColor(n, t)), tier = comboTier(n);
    el.combo.style.setProperty('--cc', c);
    html.style.setProperty('--combo-c', c);
    if (n !== comboShown) {
      el.comboN.textContent = `x${n}`;
      el.combo.querySelector('.survival__combo-label')!.textContent = n >= COMBO_MAX ? 'MAX COMBO' : 'COMBO';
      if (comboShown >= 0 && n > comboShown) { el.comboN.classList.remove('is-bump'); void el.comboN.offsetWidth; el.comboN.classList.add('is-bump'); }
      comboShown = n; el.combo.hidden = false; html.classList.add('combo-on');
    }
    if (tier !== comboTierShown) { if (tier > comboTierShown && tier > 0 && comboTierShown >= 0) playComboUp(tier); comboTierShown = tier; el.combo.dataset.tier = String(tier); html.classList.toggle('combo-rainbow', tier >= 4); }
    // the time left to keep it
    el.comboBar.style.transform = `scaleX(${clamp((comboUntil - gt) / ((stats.rage?.keep ?? 2) * 1000), 0, 1).toFixed(3)})`;
    // sparks: a few from tier 1, more as it climbs (never a shower)
    const dt = Math.min(0.1, t - lastSparkT); lastSparkT = t;
    sparkAcc += dt * [0, 1.5, 3, 4.5, 6, 8][tier];
    while (sparkAcc >= 1) {
      sparkAcc--;
      const sp = document.createElement('i');
      sp.className = 'survival__spark';
      const a = Math.random() * Math.PI * 2, d = 18 + Math.random() * 26;
      sp.style.setProperty('--dx', `${Math.cos(a) * d}px`); sp.style.setProperty('--dy', `${Math.sin(a) * d}px`);
      el.combo.append(sp);
      window.setTimeout(() => sp.remove(), 700);
    }
  };
  const updateHud = () => {
    if (abyss) {
      const ms = Math.max(0, gt - abyss.fightAt);
      setText('abT', el.abyssT, fmtTime(ms));
      setText('abB', el.abyssB, `BEST ${fmtTime(Math.max(abyssBest.get(), ms))}`);
    }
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
    updateCombo();
    if (boss) {
      const intro = clamp((gt - bossIntroAt - 380) / 650, 0, 1), ei = 1 - (1 - intro) ** 3;
      const f = clamp(boss.hp / boss.max, 0, 1) * ei;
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

  /* ======================================================= enemy attacks on the player */
  /** an enemy attack reached the cursor: −1 life (shield / second wind still help), a moment of grace */
  const hurt = (reason: string) => {
    if (!running || over || gt < hurtUntil || god) return;
    hurtUntil = gt + RULES.HURT_GRACE;
    hostile.clearNear(anchorX, anchorY, 150);
    rings.push({ x: anchorX, y: anchorY, age: 0, radius: 90, color: RED, dur: 0.45, flash: 40, width: 3, top: true });
    if (stats.shieldCd && gt >= shieldReadyAt && !abyss) {
      shieldReadyAt = gt + stats.shieldCd * 1000;
      playBossHit(); flash('is-heal'); toast(`SHIELD BLOCKED · ${reason}`, 'is-good');
      return;
    }
    arsenal.hurt(); // Sentinel drops back to its first stage
    if (lives <= 1 && stats.secondWind && !secondWindUsed) {
      secondWindUsed = true; playLifeGain(); flash('is-heal'); toast('SECOND WIND!', 'is-frenzy');
      hostile.clear();
      return;
    }
    lives = Math.max(0, lives - 1);
    lostLife = true;
    showLives();
    playLifeLost();
    flash('is-hurt');
    shake();
    toast(`−1 LIFE · ${reason}`, 'is-bad');
    if (abyss) abyss.hurtFlash = 1;
    if (lives <= 0) gameOver();
  };

  const stepShieldDrop = (dt: number) => {
    // shields only fall in the abyss
    if (!abyss || gt < abyss.fightAt) { shieldDrop = null; return; }
    if (!nextShieldAt) nextShieldAt = gt + 20000 + Math.random() * 15000;
    if (!shieldDrop && gt >= nextShieldAt && !choosing && !boonOpen) shieldDrop = { x: 120 + Math.random() * (width - 240), y: -40, born: gt };
    const d = shieldDrop;
    if (!d) return;
    d.y += (dt / 1000) * 80 * sizeScale();
    const x = d.x + Math.sin((gt - d.born) / 700) * 40;
    if (Math.hypot(anchorX - x, anchorY - d.y) < 38 * sizeScale()) {
      shieldDrop = null; nextShieldAt = gt + 55000 + Math.random() * 30000;
      bulletImmuneUntil = gt + 10000;
      playLifeGain(); flash('is-heal'); toast('SHIELD · IMMUNE TO SHOTS FOR 10s', 'is-good');
      rings.push({ x: anchorX, y: anchorY, age: 0, radius: 70, color: [80, 236, 255], dur: 0.5, flash: 30, width: 3, top: true });
    } else if (d.y > height + 50) { shieldDrop = null; nextShieldAt = gt + 40000 + Math.random() * 25000; }
  };
  const drawShieldDrop = (g: CanvasRenderingContext2D) => {
    const P = Math.max(3, Math.round(4 * sizeScale()));
    if (shieldDrop) {
      const d = shieldDrop, x = d.x + Math.sin((gt - d.born) / 700) * 40, y = d.y, rows = PIXEL_SHIELD;
      const pulse = 0.5 + 0.5 * Math.sin(gt / 160);
      g.fillStyle = `rgba(80,236,255,${(0.12 + 0.12 * pulse).toFixed(3)})`; g.beginPath(); g.arc(x, y, P * 9, 0, Math.PI * 2); g.fill();
      // a little trail of light above it
      g.fillStyle = 'rgba(80,236,255,0.35)'; for (let k = 1; k < 6; k++) g.fillRect(Math.round(x - P / 2 + Math.sin((gt - d.born - k * 120) / 700) * 40 - Math.sin((gt - d.born) / 700) * 40), Math.round(y - P * 6 - k * P * 2), P, P);
      rows.forEach((row, ry) => [...row].forEach((ch, rx) => { if (ch !== 'X') return; g.fillStyle = (rx + ry) % 5 === 0 ? '#ffffff' : '#50ecff'; g.fillRect(Math.round(x + (rx - row.length / 2) * P), Math.round(y + (ry - rows.length / 2) * P), P, P); }));
    }
    if (gt < bulletImmuneUntil) {
      const left = (bulletImmuneUntil - gt) / 10000, blink = left < 0.2 && Math.floor(gt / 120) % 2;
      g.strokeStyle = blink ? 'rgba(80,236,255,0.25)' : 'rgba(80,236,255,0.85)'; g.lineWidth = 4;
      g.beginPath(); g.arc(anchorX, anchorY, 30, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = '#ffffff'; g.lineWidth = 4; g.beginPath(); g.arc(anchorX, anchorY, 38, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left); g.stroke();
    }
  };
  /* ---------- environments: level 25 jungle, 50 ice, 75 molten (a wave from the cursor reveals each) ---------- */
  let biome: Biome | null = null, biomeWave: { kind: Biome; x: number; y: number; at: number } | null = null, nextErupt = 0;
  const biomeEls = () => [...root.querySelectorAll<HTMLElement>('.survival__biome')];
  /** the song for normal play: the environment's theme, or the chill one before level 25 */
  const baseSong = () => biome ?? 'main';
  const checkBiome = () => {
    const want = biomeFor(plvl);
    if (!want || want === biome || biomeWave?.kind === want) return;
    const [, reveal] = biomeEls();
    if (!reveal) return;
    reveal.style.backgroundImage = `url(${paintBiome(want, width, height)})`;
    reveal.style.clipPath = `circle(0px at ${anchorX}px ${anchorY}px)`;
    reveal.style.opacity = '1';
    biomeWave = { kind: want, x: anchorX, y: anchorY, at: gt };
    playPortalOpen(); toast(`LEVEL ${plvl < 50 ? 25 : plvl < 75 ? 50 : 75} · ${BIOME_NAME[want]}`, 'is-frenzy');
  };
  const stepBiome = (dt: number) => {
    const w = biomeWave;
    if (w) {
      const r = ((gt - w.at) / 1000) * 1300 * sizeScale(), far = Math.hypot(Math.max(w.x, width - w.x), Math.max(w.y, height - w.y));
      const [base, reveal] = biomeEls();
      if (r >= far) {
        base.style.backgroundImage = reveal.style.backgroundImage; base.style.opacity = '1';
        reveal.style.opacity = '0'; reveal.style.clipPath = '';
        biome = w.kind; biomeWave = null; root.dataset.biome = biome; setTurretZone(biome);
        if (!boss && !abyss) music.play(biome); // the environment brings its own music
      } else reveal.style.clipPath = `circle(${Math.round(r / 4) * 4}px at ${w.x}px ${w.y}px)`;
    }
    // the molten depths erupt: warned like a bomb, then it bursts
    if (biome === 'hell' && !abyss && !boss?.mega) {
      if (!nextErupt) nextErupt = gt + 5000;
      if (gt >= nextErupt) {
        nextErupt = gt + 5000 + Math.random() * 4000;
        const n = 1 + Math.floor(Math.random() * 2);
        for (let k = 0; k < n; k++) {
          const near = k === 0 && Math.random() < 0.5;
          const x = near ? clamp(anchorX + (Math.random() - 0.5) * 240, 60, width - 60) : 60 + Math.random() * (width - 120);
          const y = near ? clamp(anchorY + (Math.random() - 0.5) * 240, 90, height - 60) : 90 + Math.random() * (height - 150);
          hostile.bomb(x, y, 80 * sizeScale(), 1.2 + k * 0.15);
        }
      }
    }
    void dt;
  };
  const drawBiomeWave = (g: CanvasRenderingContext2D) => {
    const w = biomeWave;
    if (!w) return;
    const r = ((gt - w.at) / 1000) * 1300 * sizeScale(), c = BIOME_COLOR[w.kind];
    g.strokeStyle = `rgba(${c[0]},${c[1]},${c[2]},0.9)`; g.lineWidth = 8; g.beginPath(); g.arc(w.x, w.y, r, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = `rgba(${c[0]},${c[1]},${c[2]},0.35)`; g.lineWidth = 16; g.beginPath(); g.arc(w.x, w.y, Math.max(0, r - 20), 0, Math.PI * 2); g.stroke();
  };
  const resetBiome = () => {
    biome = null; biomeWave = null; nextErupt = 0; delete root.dataset.biome; setTurretZone('base');
    for (const e of biomeEls()) { e.style.backgroundImage = ''; e.style.opacity = '0'; e.style.clipPath = ''; }
  };
  /** megaboss controllers: step, keep the core and the hittable parts where they are drawn, push the cursor */
  let stubSeq = 0;
  const stepMega = (dt: number) => {
    for (let i = megaFx.length - 1; i >= 0; i--) { megaFx[i].step(dt, 0); if (megaFx[i].done()) megaFx.splice(i, 1); }
    const b = boss;
    if (!b || !b.mega) return;
    const M = b.mega;
    M.step(dt, Math.max(0, b.hp / b.max));
    Body.setPosition(b.logo.body, M.core());
    const parts = M.parts();
    while (b.stubs.length > parts.length) b.stubs.pop();
    while (b.stubs.length < parts.length) {
      const body = { id: -1000 - ++stubSeq, position: { x: 0, y: 0 }, velocity: { x: 0, y: 0 }, angle: 0, anglePrev: 0, angularVelocity: 0, isStatic: true } as unknown as Matter.Body;
      b.stubs.push({ ...b.logo, body, el: document.createElement('div'), stub: true, boss: true, poisonUntil: 0, poisonDps: 0 });
    }
    parts.forEach((p, i) => { const S = b.stubs[i]; S.body.position.x = p.x; S.body.position.y = p.y; S.w = S.h = p.r * 2; });
    // the spider's walk scrolls the arena: it pushes the cursor (moving the mouse works against it)
    const push = M.push();
    if (push && !choosing && !boonOpen && !paused) { retY = clamp(retY + push * dt, -height, height); updateAnchor(); if ((anchorY <= 6 && push < 0) || (anchorY >= height - 6 && push > 0)) retY -= push * dt; }
  };
  /** the spider's walls, while they stand: the cursor can't go into them */
  const megaWalls = () => { let w = boss?.mega ? boss.mega.walls() : 0; for (const m of megaFx) w = Math.max(w, m.walls()); return w; };
  /** bosses fight back: rings of shots, telegraphed bombs, sweeping lasers — more and faster as you go */
  const stepBossAttacks = () => {
    const b = boss;
    if (!b) { bossAtk.at = 0; return; }
    if (b.mega) return; // the snake and spider run their own patterns
    if (!bossAtk.at) { bossAtk = { at: gt + 2200, n: 0 }; return; } // a breath after it appears
    if (gt < bossAtk.at) return;
    const tier = b.index + L50() / 10 + (b.super ? 2 : 0);
    const { x, y } = b.logo.body.position;
    const toP = Math.atan2(anchorY - y, anchorX - x);
    // which attacks this boss knows: the first boss only rings, later ones mix all three
    const kinds = b.index <= 1 && !b.super ? ['ring'] : b.index === 2 && !b.super ? ['ring', 'bombs'] : ['ring', 'bombs', 'sweep'];
    let seq = b.super || tier >= 6 ? [kinds[bossAtk.n % kinds.length], kinds[(bossAtk.n + 1) % kinds.length]] : [kinds[bossAtk.n % kinds.length]];
    // one rotating laser at a time: never two in one combo, never while the last one still sweeps
    if (hostile.sweeping(b)) seq = seq.filter((k) => k !== 'sweep');
    seq = seq.filter((k, i) => k !== 'sweep' || seq.indexOf('sweep') === i);
    if (!seq.length) seq = ['ring'];
    bossAtk.n++;
    const sp = Math.min(290, 140 + 12 * tier);
    seq.forEach((kind, k) => {
      const delay = k * 900;
      const id = run;
      const go = () => {
        if (id !== run || !boss || boss !== b || !running) return;
        const bx = b.logo.body.position.x, by = b.logo.body.position.y;
        if (kind === 'ring') {
          const n = Math.min(36, 10 + Math.round(2 * tier));
          const gapAt = Math.floor(Math.random() * n);
          hostile.ring(bx, by, n, sp, Math.random(), { r: 5, c: H_RED, sk: 'orb' }, gapAt, 3);
          if (b.super || tier >= 4) after(420, () => { if (boss === b) hostile.ring(b.logo.body.position.x, b.logo.body.position.y, n, sp * 0.85, Math.PI / n + Math.random() * 0.2, { r: 5, c: H_PINK, sk: 'orb' }, (gapAt + 5) % n, 3); }, b);
        } else if (kind === 'bombs') {
          const n = Math.min(7, 2 + Math.floor(tier / 2));
          const warn = Math.max(0.8, 1.25 - 0.04 * tier);
          hostile.bomb(anchorX, anchorY, 70, warn, undefined, b);
          for (let i = 1; i < n; i++) {
            const a = Math.random() * Math.PI * 2, d = 120 + Math.random() * 180;
            hostile.bomb(clamp(anchorX + Math.cos(a) * d, 40, width - 40), clamp(anchorY + Math.sin(a) * d, 90, height - 40), 64, warn + i * 0.08, undefined, b);
          }
        } else {
          // sweeping lasers: the whole swept wedge is shaded during the warning; step out of it
          // exactly one rotating beam per boss; a second waits until the first has fully finished
          if (hostile.sweeping(b)) return;
          const dir = bossAtk.n % 2 ? 1 : -1;
          const spin = dir * Math.min(1.6, 0.9 + 0.06 * tier);
          hostile.laser({ x: bx, y: by, a: toP - dir * 0.95, spin, warn: Math.max(0.85, 1.2 - 0.03 * tier), dur: 1.5, w: 16, c: H_RED, owner: b, follow: () => (boss === b ? b.logo.body.position : null) });
        }
      };
      if (delay) after(delay, go, b); else go();
    });
    // cooldown: a sweep (warning + 1.5 s beam) always finishes before the next combo begins
    bossAtk.at = gt + Math.max(seq.includes('sweep') ? 3000 : 1500, 3300 - 140 * tier) + (seq.length - 1) * 900;
  };

  /* ======================================================= portal challenges (level 50+) */
  const BOON: Record<BoonId, { kind: ChKind; name: string; power: number; desc: string }> = {
    prism: { kind: 'seer', name: 'Prism Aegis', power: 5, desc: 'A wide ring round you shatters enemy shots (up to 30 a second); every shard flies back as a homing bolt that hits hard.' },
    ricochet: { kind: 'seer', name: 'Seer Swarm', power: 5, desc: 'Four friendly Seers roll round the screen, crushing what they touch; every wall bounce sprays a ring of bolts.' },
    mirror: { kind: 'seer', name: 'Mirror Storm', power: 5, desc: 'Every 4 s every enemy shot on screen turns round and hunts its owners as a homing bolt.' },
    comet: { kind: 'lava', name: 'Inferno Trail', power: 4, desc: 'Moving fast leaves a trail of fire that burns enemies heavily and melts enemy shots it touches.' },
    phoenix: { kind: 'lava', name: 'Phoenix Heart', power: 5, desc: 'Every 45 s the next hit becomes a screen-wide firestorm instead, with 3 s of safety.' },
    meteor: { kind: 'lava', name: 'Meteor Rain', power: 5, desc: 'Flick the cursor: a meteor slams down where you stop. Every 10 s five more fall on enemies by themselves.' },
    deadeye: { kind: 'maze', name: 'Railgun', power: 5, desc: 'Hold still for a moment: every 0.6 s a rail shot pierces the toughest enemy and everything behind it, to the edge.' },
    plumb: { kind: 'maze', name: 'Plumb Lines', power: 4, desc: 'Every 4 s a brick beam crosses the whole screen along your row and column. Line enemies up.' },
    focus: { kind: 'maze', name: 'Singularity Core', power: 5, desc: 'Enemies near your cursor are dragged in and ground down — position yourself in the crowd.' },
  };

  const BOON_POOL: Record<ChKind, BoonId[]> = { seer: ['prism', 'ricochet', 'mirror'], lava: ['comet', 'phoenix', 'meteor'], maze: ['deadeye', 'plumb', 'focus'] };
  const hexOf = (c: RGB) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  const foes = () => (boss ? [...logos, ...bossAll()] : logos).filter((L) => !L.tur?.dying && !L.eye?.dying);
  /** portal-power damage: scales with the level for normal enemies (in HP units), flat for bosses */
  /** portal-power damage scales with the level (bosses too, more gently) */
  const boonHit = (L: Logo, base: number, dirx = 0, diry = 0, push = 0) => hitHP(L, L.boss ? base * 1.5 * (1 + 0.25 * Math.max(0, toughNow() - 1)) : base * toughNow(), dirx, diry, push);
  const boonBlast = (x: number, y: number, r: number, base: number, c: RGB) => {
    for (const L of foes()) {
      const dx = L.body.position.x - x, dy = L.body.position.y - y, d = Math.hypot(dx, dy) || 1;
      if (d > r + L.w * 0.45) continue;
      boonHit(L, base * (1 - 0.4 * Math.min(1, d / r)), dx / d, dy / d, 6);
    }
    burst(x, y, r, c, 40);
  };
  const portalR = () => Math.round(clamp(Math.min(width, height) * 0.12, 80, 124));
  const updateBoonBar = () => {
    if (!el.boonbar) return;
    el.boonbar.innerHTML = boons.map((b) => `<span class="survival__boon" style="--bc:${hexOf(CH_INFO[BOON[b].kind].color)}" title="${BOON[b].name}">${BOON[b].name.toUpperCase()}</span>`).join('');
  };
  const spawnPortal = () => {
    if (abyss) { nextPortalAt = gt + 5000; return; } // no portals in the abyss
    const open = CH_KINDS.filter((k) => !(abyss && abyssWon.has(k)));
    if (!open.length) { nextPortalAt = Infinity; return; }
    const kinds = open.length > 1 ? open.filter((k) => k !== lastPortalKind) : open;
    const kind = kinds[Math.floor(Math.random() * kinds.length)];
    let x = width / 2, y = height / 2;
    for (let k = 0; k < 24; k++) {
      x = 130 + Math.random() * Math.max(10, width - 260); y = 170 + Math.random() * Math.max(10, height - 300);
      if (Math.hypot(x - anchorX, y - anchorY) > 260) break;
    }
    // two jagged cracks across the spot (they appear one after the other, pulse in the portal's
    // colour, then the space breaks open and the portal grows out of them)
    const crack = (a: number) => {
      const pts: { x: number; y: number }[] = [], L = portalR() * 1.7, n = 9;
      for (let k = 0; k <= n; k++) {
        const t = k / n - 0.5, j = k === 0 || k === n ? 0 : (Math.random() - 0.5) * portalR() * 0.45;
        pts.push({ x: x + Math.cos(a) * L * t * 2 - Math.sin(a) * j, y: y + Math.sin(a) * L * t * 2 + Math.cos(a) * j });
      }
      return pts;
    };
    const a0 = Math.random() * Math.PI;
    portal = { kind, x, y, born: gt, hold: 0, closing: 0, cracks: [crack(a0), crack(a0 + Math.PI / 2 + (Math.random() - 0.5) * 0.6)], beat: 0 };
    lastPortalKind = kind;
    playPortalCrack();
    toast(`${CH_INFO[kind].name} · STAND IN IT`, 'is-frenzy');
  };
  const stepPortal = (dt: number) => {
    if (abyss) { if (portal && !portal.closing) portal.closing = gt; if (!portal) return; }
    if (plvl < RULES.LATE_LEVEL && !portal) return;
    if (!portal) {
      if (!nextPortalAt) nextPortalAt = gt + 35000 + Math.random() * 25000;
      if (gt < nextPortalAt) return;
      if (boss || over || choosing || pu || boonOpen) { nextPortalAt = gt + 5000; return; } // never during a boss or a power-up
      spawnPortal();
      return;
    }
    const P = portal, age = gt - P.born;
    // a portal always stays its full time (bosses, the abyss … nothing closes it early)
    if (!P.closing && age > 26000) P.closing = gt;
    if (P.closing) { P.hold = 0; if (gt - P.closing > 700) { portal = null; nextPortalAt = gt + 80000 + Math.random() * 50000; } return; }
    // the beats: second crack, then the break-open
    if (P.beat === 0 && age >= CRACK2) { P.beat = 1; playPortalCrack(); }
    if (P.beat === 1 && age >= BREAK) { P.beat = 2; playPortalOpen(); burst(P.x, P.y, portalR() * 1.6, CH_INFO[P.kind].color, 24); }
    const inside = age > OPEN && Math.hypot(anchorX - P.x, anchorY - P.y) < portalR() && !pu && !choosing;
    if (inside) { P.hold += dt; if (P.hold >= 2000) enterPortal(); } else P.hold = 0; // leaving resets the progress
  };
  const drawMainPortal = (g: CanvasRenderingContext2D) => {
    const P = portal!, info = CH_INFO[P.kind], R = portalR(), age = gt - P.born;
    // 1 · the cracks: drawn as pixel runs, each flashing bright on its beat, then pulsing in colour
    if (age < OPEN + 300 && !P.closing) {
      const fade = clamp(1 - (age - BREAK) / 700, 0, 1);
      P.cracks.forEach((pts, i) => {
        const born = i === 0 ? CRACK1 : CRACK2;
        if (age < born) return;
        const since = age - born, grow = clamp(since / 160, 0, 1);
        const beat = Math.max(0, 1 - since / 260), pulse = 0.55 + 0.45 * Math.sin(age / 90);
        const c: RGB = beat > 0 ? [255, 255, 255] : info.color;
        const a = (beat > 0 ? 1 : pulse) * (age < BREAK ? 1 : fade);
        if (a <= 0) return;
        const n = pts.length - 1, upto = n * grow;
        g.fillStyle = rgba(c, a);
        for (let k = 0; k < upto; k++) {
          const p0 = pts[k], p1 = pts[k + 1], f = Math.min(1, upto - k), len = Math.hypot(p1.x - p0.x, p1.y - p0.y) * f;
          for (let d = 0; d <= len; d += 3) { const q = d / (len || 1) * f; g.fillRect(Math.round((p0.x + (p1.x - p0.x) * q) / 3) * 3 - 1, Math.round((p0.y + (p1.y - p0.y) * q) / 3) * 3 - 1, 4, 4); }
        }
        // a glow along the crack
        g.fillStyle = rgba(info.glow, 0.25 * a);
        for (const p of pts) g.fillRect(Math.round(p.x) - 5, Math.round(p.y) - 5, 10, 10);
      });
    }
    // 2 · it breaks open: the portal grows out of the cracks (closing shrinks it again)
    const k = clamp((age - BREAK) / (OPEN - BREAK), 0, 1), e = 1 - (1 - k) ** 3;
    const open = P.closing ? 1 - clamp((gt - P.closing) / 700, 0, 1) : e;
    if (open > 0) drawPortal(g, P.x, P.y, R, info.color, info.glow, gt / 1000, open);
    if (P.hold > 0) {
      const f = P.hold / 2000;
      g.strokeStyle = rgba(WHITE, 0.25); g.lineWidth = 6; g.beginPath(); g.arc(P.x, P.y, R + 12, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = rgba(info.glow, 1); g.beginPath(); g.arc(P.x, P.y, R + 12, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f); g.stroke();
    }
    if (open > 0.5) {
      g.font = "10px 'Press Start 2P', monospace"; g.textAlign = 'center'; g.fillStyle = rgba(info.glow, open);
      g.fillText(P.hold > 0 ? `${Math.ceil((2000 - P.hold) / 1000)}…` : info.name, P.x, P.y - R - 20);
    }
  };
  /* ── the portal bends what's around it: backdrop-filtered circles (an SVG displacement pinch) sit
     under the top canvas, so enemies, shots and the background warp while the portal stays crisp ── */
  let lensEls: HTMLElement[] = [], lensDisp: Element[] = [], lensMap = '', lensOn = [false, false, false];
  const lensMapUrl = () => {
    if (lensMap) return lensMap;
    const N = 96, cv = document.createElement('canvas'); cv.width = cv.height = N;
    const c2 = cv.getContext('2d')!, im = c2.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const dx = (x + 0.5 - N / 2) / (N / 2), dy = (y + 0.5 - N / 2) / (N / 2), d = Math.hypot(dx, dy) || 1e-6;
      // strongest just outside the rim, nothing at the very centre or the edge → a pinch with a slight swirl
      const k = d >= 1 ? 0 : Math.sin(Math.PI * Math.min(1, d) ** 0.8) * (1 - d) * 1.6;
      const ux = dx / d, uy = dy / d, sw = 0.35;
      const px = -(ux + -uy * sw) * k, py = -(uy + ux * sw) * k;
      const o = (y * N + x) * 4;
      im.data[o] = clamp(128 + px * 127, 0, 255); im.data[o + 1] = clamp(128 + py * 127, 0, 255); im.data[o + 2] = 128; im.data[o + 3] = 255;
    }
    c2.putImageData(im, 0, 0);
    return (lensMap = cv.toDataURL());
  };
  const lensSet = (i: number, x: number, y: number, r: number, scale: number) => {
    const e = lensEls[i]; if (!e) return;
    const on = scale > 0.5 && r > 4;
    if (on !== lensOn[i]) { lensOn[i] = on; e.hidden = !on; }
    if (!on) return;
    e.style.transform = `translate(${(x - r).toFixed(1)}px,${(y - r).toFixed(1)}px)`;
    const d = `${(r * 2).toFixed(0)}px`;
    if (e.style.width !== d) { e.style.width = d; e.style.height = d; }
    lensDisp[i].setAttribute('scale', scale.toFixed(1));
  };
  const drawLens = () => {
    if (!lensEls.length) return;
    const P = portal;
    if (!P) { for (let i = 0; i < 3; i++) lensSet(i, 0, 0, 0, 0); return; } // shown on every device
    const R = portalR(), age = gt - P.born, t = gt / 1000;
    // the cracks: a small pinch on each, kicking on its beat ("tum tum"), gone once it has broken open
    P.cracks.forEach((pts, i) => {
      const born = i === 0 ? CRACK1 : CRACK2;
      if (age < born || age > OPEN || P.closing) { lensSet(i + 1, 0, 0, 0, 0); return; }
      let cx = 0, cy = 0; for (const p of pts) { cx += p.x; cy += p.y; } cx /= pts.length; cy /= pts.length;
      let span = 0; for (const p of pts) span = Math.max(span, Math.hypot(p.x - cx, p.y - cy));
      const since = age - born, beat = Math.max(0, 1 - since / 320), fade = age < BREAK ? 1 : clamp(1 - (age - BREAK) / 500, 0, 1);
      lensSet(i + 1, cx, cy, span + 34, (10 + 22 * beat + 4 * Math.sin(age / 90)) * fade);
    });
    // the open portal: a wider, softer pinch that breathes slowly
    const k = clamp((age - BREAK) / (OPEN - BREAK), 0, 1), open = P.closing ? 1 - clamp((gt - P.closing) / 700, 0, 1) : 1 - (1 - k) ** 3;
    lensSet(0, P.x, P.y, R * 2.7, open * (26 + 6 * Math.sin(t * 2.1)));
  };
  const reduceFx = () => document.documentElement.classList.contains('perf-frozen');
  const ease = (k: number) => { k = clamp(k, 0, 1); return k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2; };
  const setVeil = (v: number) => { el.veil.style.opacity = String(clamp(v, 0, 1)); };
  const chDims = () => ({ w: root.clientWidth, h: root.clientHeight });
  let chCtx: CanvasRenderingContext2D | null = null;
  const sizeCh = () => {
    const { w, h } = chDims(), dpr = Math.min(isLite() ? 1 : 2, window.devicePixelRatio || 1);
    const c = el.ch as HTMLCanvasElement;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    chCtx = c.getContext('2d')!;
    pixelize(chCtx);
    chCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    chCtx.imageSmoothingEnabled = false;
  };
  const enterPortal = () => {
    const P = portal!;
    portal = null;
    nextPortalAt = gt + 90000 + Math.random() * 50000;
    pmode = { phase: 'in', t: 0, kind: P.kind, ch: null, won: false, px: P.x, py: P.y, ax: anchorX, ay: anchorY, endAt: 0 };
    playPortalEnter();
    root.classList.add('is-challenge');
  };
  const portalClick = () => {
    const P = pmode;
    if (!P || !P.ch) return;
    if (P.phase === 'intro' && P.t > 700) { startChallenge(); return; }
    if (P.phase === 'play' && P.kind === 'lava') { P.ch.jump(); playJump(); }
  };
  const startChallenge = () => {
    const P = pmode!;
    P.phase = 'play'; P.t = 0;
    setVeil(0);
    P.ch!.start();
    el.chintro.hidden = true;
  };
  const chPointer = () => { const r = root.getBoundingClientRect(); return { x: clientX - r.left, y: clientY - r.top }; };
  const drawChallenge = () => {
    const P = pmode!;
    if (!P.ch || !chCtx) return;
    P.ch.draw(chCtx, performance.now() / 1000);
    const h = P.ch.hud();
    el.chmain.textContent = h.main; el.chsub.textContent = h.sub;
    el.chhud.classList.toggle('is-danger', h.danger);
  };
  const endPortalMode = (silent = false) => {
    if (!pmode || !el.ch) { pmode = null; return; }
    pmode = null;
    el.ch.hidden = true; el.chhud.hidden = true; el.chintro.hidden = true; setVeil(0);
    root.classList.remove('is-challenge');
    zoom = 1; applyZoom();
    void silent;
  };
  const stepPortalMode = (dt: number) => {
    const P = pmode!;
    P.t += dt;
    const ptr = chPointer();
    switch (P.phase) {
      case 'in': {
        // the camera dives into the portal, then everything goes black
        zoomOX = P.px; zoomOY = P.py; zoom = 1 + 1.8 * ease(P.t / 750); applyZoom();
        setVeil((P.t - 320) / 430);
        if (P.t >= 780) {
          const { w, h } = chDims();
          P.ch = createChallenge(P.kind, w, h);
          el.ch.hidden = false; sizeCh();
          zoom = 1; applyZoom();
          const info = CH_INFO[P.kind];
          el.chintro.style.setProperty('--cc', hexOf(info.color)); el.chhud.style.setProperty('--cc', hexOf(info.color));
          el.chtitle.textContent = info.name; el.chgoal.textContent = info.goal; el.chdesc.textContent = info.intro;
          el.chname.textContent = info.name;
          el.chintro.hidden = false; el.chhud.hidden = false;
          P.phase = 'intro'; P.t = 0;
        }
        return;
      }
      case 'intro': {
        setVeil(1 - P.t / 450);
        P.ch!.step(dt / 1000, ptr.x, ptr.y);
        el.chgo.textContent = `CLICK TO START · ${Math.max(1, Math.ceil((4200 - P.t) / 1000))}`;
        if (P.t >= 4200) startChallenge();
        break;
      }
      case 'play': {
        const ev = P.ch!.step(dt / 1000, ptr.x, ptr.y);
        if (ev === 'hit') { playLifeLost(); }
        else if (ev === 'reset') { playPowerFail(); }
        else if (ev === 'won') {
          if (P.kind === 'seer') { playPowerSpawn(); P.won = true; } // frozen, the return portal opens
          else { P.won = true; P.phase = 'end'; P.endAt = P.t + 450; }
        } else if (ev === 'exit') { P.won = true; P.phase = 'end'; P.endAt = P.t; }
        else if (ev === 'lost') { P.won = false; P.phase = 'end'; P.endAt = P.t + 1100; playChallengeFail(); }
        break;
      }
      case 'end': {
        P.ch!.step(dt / 1000, ptr.x, ptr.y);
        if (P.t >= P.endAt) { P.phase = 'out'; P.t = 0; if (P.won) { playVictory(); if (abyss) abyssWon.add(P.kind); } }
        break;
      }
      case 'out': {
        // the same transition in reverse: fade to black…
        setVeil(P.t / 420);
        if (P.t >= 440) {
          el.ch.hidden = true; el.chhud.hidden = true; el.chintro.hidden = true;
          root.classList.remove('is-challenge');
          P.ch = null;
          P.phase = 'back'; P.t = 0;
          zoomOX = P.px; zoomOY = P.py; zoom = 2.8; applyZoom();
        }
        return;
      }
      case 'back': {
        // …then the main game comes back, zooming out of the portal, exactly as it was
        setVeil(1 - P.t / 520);
        zoom = 1 + 1.8 * (1 - ease(P.t / 820)); applyZoom();
        if (P.t >= 840) {
          zoom = 1; applyZoom(); setVeil(0);
          const won = P.won, kind = P.kind;
          pmode = null;
          // the cursor resumes where it was and glides back to the pointer; a moment of safety
          updateAnchor();
          retX = P.ax - anchorX; retY = P.ay - anchorY;
          updateAnchor();
          hurtUntil = gt + 1800;
          last = performance.now();
          if (won) openBoons(kind);
          else { toast('CHALLENGE FAILED · NOTHING LOST', 'is-bad'); }
        }
        return;
      }
    }
    drawChallenge();
  };
  const boonCard = (id: BoonId, i: number) => {
    const b = BOON[id], info = CH_INFO[b.kind];
    return `<button type="button" class="survival__card survival__booncard" data-i="${i}" style="--rc:${hexOf(info.color)}"><span class="survival__card-key">${i + 1}</span>
      <span class="survival__card-icon survival__boonicon" aria-hidden="true">${'◆'}</span>
      <span class="survival__card-rarity">PORTAL POWER · ${'★'.repeat(b.power)}${'☆'.repeat(5 - b.power)}</span>
      <span class="survival__card-name">${b.name}</span>
      <span class="survival__card-lv">${b.power >= 5 ? 'MYTHIC' : 'LEGENDARY+'} · PERMANENT</span>
      <span class="survival__card-desc">${b.desc}</span></button>`;
  };
  const openBoons = (kind: ChKind) => {
    const pool = BOON_POOL[kind].filter((b) => !boons.includes(b));
    if (!pool.length) { gainLife(); addScore(500, anchorX, anchorY, true); toast('ALL POWERS OWNED · +1 LIFE', 'is-good'); return; }
    boonCards = pool.sort(() => Math.random() - 0.5).slice(0, 3);
    el.boonsub.textContent = `${CH_INFO[kind].name} CLEARED · CHOOSE ONE`;
    el.booncards.innerHTML = boonCards.map(boonCard).join('');
    el.boons.style.setProperty('--cc', hexOf(CH_INFO[kind].color));
    holdAnchor();
    boonOpen = true;
    cancelAnimationFrame(raf); raf = 0;
    el.boons.hidden = false;
  };
  const chooseBoon = (i: number) => {
    if (!boonOpen || !boonCards[i]) return;
    const id = boonCards[i];
    boons.push(id);
    if (id === 'ricochet') for (let k = 0; k < 4; k++) { const a = Math.random() * Math.PI * 2; bfx.seers.push({ x: anchorX, y: anchorY, vx: Math.cos(a) * 380, vy: Math.sin(a) * 380, hit: new Map() }); }
    boonOpen = false;
    el.boons.hidden = true;
    playPick();
    toast(`${BOON[id].name.toUpperCase()} ACQUIRED`, 'is-frenzy');
    updateBoonBar();
    startLoop();
  };
  const nearestFoe = (x: number, y: number, max = 1e9) => {
    let best: Logo | null = null, bd = max;
    for (const L of foes()) { const d = Math.hypot(L.body.position.x - x, L.body.position.y - y); if (d < bd) { bd = d; best = L; } }
    return best;
  };
  const stepBoons = (dt: number) => {
    const s = dt / 1000;
    if (!boons.length && !bolts.length) return;
    const has = (b: BoonId) => boons.includes(b);
    const quiet = !!abyss; // the abyss allows no weapons
    // friendly bolts (Prism shards, Mirror, Ricochet sprays)
    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i];
      b.life -= s;
      if (b.home) { const T = nearestFoe(b.x, b.y, 700); if (T) { const a = Math.atan2(T.body.position.y - b.y, T.body.position.x - b.x), sp = Math.hypot(b.vx, b.vy), cur = Math.atan2(b.vy, b.vx); let d = a - cur; d = Math.atan2(Math.sin(d), Math.cos(d)); const na = cur + clamp(d, -6 * s, 6 * s); b.vx = Math.cos(na) * sp; b.vy = Math.sin(na) * sp; } }
      b.x += b.vx * s; b.y += b.vy * s;
      if (b.life <= 0 || b.x < -40 || b.y < -40 || b.x > width + 40 || b.y > height + 40) { bolts.splice(i, 1); continue; }
      for (const L of foes()) { if (Math.hypot(L.body.position.x - b.x, L.body.position.y - b.y) < L.w * 0.45 + 5) { boonHit(L, b.dmg, b.vx / 400, b.vy / 400, 2); bolts.splice(i, 1); break; } }
    }
    if (quiet) return;
    const U = sizeScale();
    if (has('prism')) {
      bfx.prismTokens = Math.min(30, bfx.prismTokens + 30 * s);
      const got = hostile.absorb(anchorX, anchorY, 84 * U, Math.floor(bfx.prismTokens));
      bfx.prismTokens -= got.length;
      for (const g of got) { const a = Math.random() * Math.PI * 2; bolts.push({ x: g.x, y: g.y, vx: Math.cos(a) * 460, vy: Math.sin(a) * 460, life: 2.4, dmg: 90, home: true, c: [200, 140, 255] }); }
    }
    if (has('mirror') && gt >= bfx.mirrorAt) {
      bfx.mirrorAt = gt + 4000;
      const sh = hostile.takeShots();
      for (const o of sh.slice(0, 200)) bolts.push({ x: o.x, y: o.y, vx: -o.vx * 1.6, vy: -o.vy * 1.6, life: 3, dmg: 70, home: true, c: [226, 180, 255] });
      if (sh.length) { bfx.pulses.push({ x: anchorX, y: anchorY, born: gt, c: [190, 120, 255], r: Math.max(width, height) * 0.7 }); playZap(); }
    }
    if (has('ricochet')) {
      for (const r of bfx.seers) {
        r.x += r.vx * s; r.y += r.vy * s;
        let wall = false;
        if (r.x < 16) { r.x = 16; r.vx = Math.abs(r.vx); wall = true; } if (r.x > width - 16) { r.x = width - 16; r.vx = -Math.abs(r.vx); wall = true; }
        if (r.y < 16) { r.y = 16; r.vy = Math.abs(r.vy); wall = true; } if (r.y > height - 16) { r.y = height - 16; r.vy = -Math.abs(r.vy); wall = true; }
        if (wall) for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2 + Math.random(); bolts.push({ x: r.x, y: r.y, vx: Math.cos(a) * 420, vy: Math.sin(a) * 420, life: 1.6, dmg: 45, home: false, c: [200, 140, 255] }); }
        for (const L of foes()) {
          if (Math.hypot(L.body.position.x - r.x, L.body.position.y - r.y) > L.w * 0.45 + 16) continue;
          if ((r.hit.get(L) ?? 0) > gt) continue;
          r.hit.set(L, gt + 350);
          boonHit(L, 160, r.vx / 380, r.vy / 380, 8);
        }
      }
    }
    if (has('comet')) {
      if (speedPx > 380 && gt >= bfx.trailAt) { bfx.trailAt = gt + 30; bfx.trail.push({ x: anchorX, y: anchorY, born: gt }); }
      bfx.trail = bfx.trail.filter((p) => gt - p.born < 1600);
      if (gt >= bfx.trailHitAt && bfx.trail.length) {
        bfx.trailHitAt = gt + 200;
        for (const L of foes()) if (bfx.trail.some((p) => Math.hypot(L.body.position.x - p.x, L.body.position.y - p.y) < L.w * 0.45 + 28)) boonHit(L, 120);
        for (const p of bfx.trail) hostile.absorb(p.x, p.y, 26, 4); // the fire melts shots
      }
    }
    if (has('meteor')) {
      if (speedPx > 1300 && gt >= bfx.meteorAt) { bfx.meteorAt = gt + 800; bfx.meteors.push({ x: anchorX, y: anchorY, at: gt + 450 }); }
      // and every 10 s a shower of five onto enemies
      if (gt >= bfx.rainAt) {
        bfx.rainAt = gt + 10000;
        const list = foes().slice().sort(() => Math.random() - 0.5).slice(0, 5);
        list.forEach((L, k) => bfx.meteors.push({ x: L.body.position.x, y: L.body.position.y, at: gt + 500 + k * 160 }));
      }
      for (let i = bfx.meteors.length - 1; i >= 0; i--) {
        const m = bfx.meteors[i];
        if (gt < m.at) continue;
        bfx.meteors.splice(i, 1);
        boonBlast(m.x, m.y, 200 * U, 600, [255, 150, 40]); shake(); playBoom(2);
      }
    }
    if (has('deadeye')) {
      bfx.stillMs = speedPx < 70 ? bfx.stillMs + dt : 0;
      if (bfx.stillMs > 400 && gt >= bfx.deadeyeAt) {
        let T: Logo | null = null, best = -1;
        for (const L of foes()) { const d = Math.hypot(L.body.position.x - anchorX, L.body.position.y - anchorY); if (d > 900) continue; const v = L.boss ? 1e9 : L.w * L.tough; if (v > best) { best = v; T = L; } }
        if (T) {
          bfx.deadeyeAt = gt + 600;
          const a = Math.atan2(T.body.position.y - anchorY, T.body.position.x - anchorX), len = Math.hypot(width, height) * 1.2;
          const x2 = anchorX + Math.cos(a) * len, y2 = anchorY + Math.sin(a) * len;
          for (const L of foes()) {
            const cx = L.body.position.x - anchorX, cy = L.body.position.y - anchorY, along = cx * Math.cos(a) + cy * Math.sin(a);
            if (along < 0) continue;
            if (Math.abs(cx * Math.sin(a) - cy * Math.cos(a)) < L.w * 0.45 + 18) boonHit(L, 420, Math.cos(a), Math.sin(a), 4);
          }
          bfx.beams.push({ x1: anchorX, y1: anchorY, x2, y2, born: gt, c: [120, 255, 200], w: 10 });
          playZap();
        }
      }
    }
    if (has('plumb')) {
      if (!bfx.plumb && gt >= bfx.plumbAt) { bfx.plumbAt = gt + 4000; bfx.plumb = { x: anchorX, y: anchorY, at: gt + 400 }; }
      const P = bfx.plumb;
      if (P && gt >= P.at) {
        bfx.plumb = null;
        for (const L of foes()) if (Math.abs(L.body.position.x - P.x) < L.w * 0.45 + 30 || Math.abs(L.body.position.y - P.y) < L.w * 0.45 + 30) boonHit(L, 520);
        bfx.beams.push({ x1: P.x, y1: 0, x2: P.x, y2: height, born: gt, c: [60, 230, 160], w: 60 });
        bfx.beams.push({ x1: 0, y1: P.y, x2: width, y2: P.y, born: gt, c: [60, 230, 160], w: 60 });
        playBoom(1);
      }
    }
    if (has('focus') && gt >= bfx.focusAt) {
      bfx.focusAt = gt + 200;
      for (const L of foes()) {
        const dx = anchorX - L.body.position.x, dy = anchorY - L.body.position.y, d = Math.hypot(dx, dy) || 1;
        if (d > 160 * U + L.w * 0.45) continue;
        boonHit(L, 24);
        if (!L.boss) Body.setVelocity(L.body, { x: L.body.velocity.x + (dx / d) * 1.4, y: L.body.velocity.y + (dy / d) * 1.4 }); // dragged in
      }
    }
    bfx.beams = bfx.beams.filter((b) => gt - b.born < 300);
    bfx.pulses = bfx.pulses.filter((p) => gt - p.born < 600);
  };
  const drawBoons = (g: CanvasRenderingContext2D) => {
    const U = sizeScale();
    for (const b of bolts) { g.fillStyle = rgba(b.c, 1); g.fillRect(Math.round(b.x - 4), Math.round(b.y - 4), 8, 8); g.fillStyle = '#fff'; g.fillRect(Math.round(b.x - 1), Math.round(b.y - 1), 3, 3); }
    if (!boons.length) return;
    if (boons.includes('prism') && !abyss) {
      g.strokeStyle = 'rgba(200,140,255,0.55)'; g.lineWidth = 2; g.setLineDash([6, 6]); g.lineDashOffset = -gt / 40;
      g.beginPath(); g.arc(anchorX, anchorY, 84 * U, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
    }
    if (boons.includes('focus') && !abyss) {
      g.strokeStyle = 'rgba(60,230,160,0.35)'; g.lineWidth = 2; g.setLineDash([3, 9]); g.lineDashOffset = gt / 30;
      g.beginPath(); g.arc(anchorX, anchorY, 160 * U, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
    }
    for (const r of bfx.seers) {
      g.fillStyle = 'rgba(170,80,255,0.3)'; g.fillRect(Math.round(r.x - 18), Math.round(r.y - 18), 36, 36);
      g.fillStyle = '#1a0c28'; g.fillRect(Math.round(r.x - 14), Math.round(r.y - 14), 28, 28);
      g.fillStyle = '#e0c0ff'; g.fillRect(Math.round(r.x - 8), Math.round(r.y - 6), 16, 12);
      g.fillStyle = '#7a2cff'; g.fillRect(Math.round(r.x - 4), Math.round(r.y - 4), 8, 8);
    }
    for (const p of bfx.trail) { const k = 1 - (gt - p.born) / 1100; g.fillStyle = `rgba(255,${120 + 100 * k | 0},40,${(0.7 * k).toFixed(3)})`; const z = Math.round(10 + 14 * k); g.fillRect(Math.round(p.x - z / 2), Math.round(p.y - z / 2), z, z); }
    for (const m of bfx.meteors) {
      const k = clamp(1 - (m.at - gt) / 500, 0, 1);
      g.strokeStyle = 'rgba(255,150,40,0.8)'; g.lineWidth = 2; g.beginPath(); g.arc(m.x, m.y, 170 * U * (1 - 0.6 * k), 0, Math.PI * 2); g.stroke();
      const mx = m.x - 260 * (1 - k), my = m.y - 420 * (1 - k);
      g.fillStyle = 'rgba(255,120,30,0.5)'; g.fillRect(Math.round(mx - 30), Math.round(my - 50), 30, 50);
      g.fillStyle = '#ffb020'; g.fillRect(Math.round(mx - 14), Math.round(my - 14), 28, 28); g.fillStyle = '#fff4c0'; g.fillRect(Math.round(mx - 6), Math.round(my - 6), 12, 12);
    }
    if (bfx.plumb) {
      const P = bfx.plumb, on = Math.floor(gt / 70) % 2 === 0;
      g.fillStyle = `rgba(60,230,160,${on ? 0.25 : 0.12})`; g.fillRect(Math.round(P.x - 23), 0, 46, height); g.fillRect(0, Math.round(P.y - 23), width, 46);
    }
    for (const b of bfx.beams) {
      const k = 1 - (gt - b.born) / 300;
      drawLaser(g, b.x1, b.y1, Math.atan2(b.y2 - b.y1, b.x2 - b.x1), Math.hypot(b.x2 - b.x1, b.y2 - b.y1), b.w, b.c, gt / 1000, 0.5 + 0.5 * k, k);
    }
    for (const p of bfx.pulses) { const k = (gt - p.born) / 600; g.strokeStyle = rgba(p.c, 1 - k); g.lineWidth = 6; g.beginPath(); g.arc(p.x, p.y, p.r * k, 0, Math.PI * 2); g.stroke(); }
  };

  /* ======================================================= eye turrets (level 5+) */
  const CELL = () => Math.round(44 * sizeScale());
  const lvlHP = () => (1 + 0.07 * L1() + 0.0025 * L1() * L1()) * lateMul();
  const EYE_HP = () => 150 * lvlHP(); // per absorbed eye (weapon damage points)
  const ORB_HP = () => 55 * lvlHP();
  const OPEN_MS = 520, FLY_MS = 620, DIE_MS = 480;
  /** a fresh enemy of this kind: drawn on the canvas, its own health, no shields / gold */
  const bareLogo = (D: number, x: number, y: number) => {
    const l = makeLogo(D, x, y);
    l.golden = false; l.el.classList.remove('is-golden', 't1', 't2', 't3', 'is-shielded'); l.sh = l.shMax = 0;
    l.el.style.visibility = 'hidden';
    l.tough = 1;
    return l;
  };
  /** a new eye opens on a random grid cell (away from the cursor and the edges) */
  const spawnEyeling = (x?: number, y?: number) => {
    const c = CELL();
    let px = x ?? 0, py = y ?? 0;
    if (x === undefined || y === undefined) {
      for (let k = 0; k < 20; k++) {
        const cols = Math.floor(width / c), rows = Math.floor(height / c);
        px = (2 + Math.floor(Math.random() * Math.max(1, cols - 4)) + 0.5) * c;
        py = (3 + Math.floor(Math.random() * Math.max(1, rows - 5)) + 0.5) * c;
        if (Math.hypot(px - anchorX, py - anchorY) > 220) break;
      }
    }
    eyelings.push({ x: px, y: py, born: gt, flyAt: 0, fx: px, fy: py, paint: createTurretPainter(1) });
    playPowerSpawn();
  };
  const createTurret = (x: number, y: number) => {
    const D = CELL() * TIER[1].cells;
    const l = bareLogo(D, x, y);
    Body.setStatic(l.body, true); // a turret: it never moves
    Body.setAngle(l.body, 0);
    const hp = EYE_HP();
    l.tur = { count: 1, hp, max: hp, tier: 1, paint: createTurretPainter(1), opened: gt, atkAt: gt + 1600, laserAt: gt + 4000, spawnAt: gt + 6000, volleys: 0, nextVolley: 0, flash: 0, charge: 0, dying: 0, released: false, clock: 0 };
    turret = l;
    toast('AN EYE TURRET OPENS', 'is-boss');
    return l;
  };
  /** an eye flew in: +1 count, more health, and maybe the next form */
  const mergeInto = (l: Logo) => {
    const t = l.tur!;
    if (t.dying || t.count >= RULES.EYE_MAX) return false;
    t.count++;
    const per = EYE_HP();
    t.max += per; t.hp += per;
    const next = tierOf(t.count);
    const { x, y } = l.body.position;
    rings.push({ x, y, age: 0, radius: CELL() * TIER[next].cells * 0.7, color: RED, dur: 0.4, flash: 40, width: 3, top: true });
    if (next !== t.tier) {
      // grow into the next form (growing is fine: only damage must never shrink it)
      const k = TIER[next].cells / TIER[t.tier].cells;
      Body.scale(l.body, k, k);
      l.w *= k; l.h *= k; l.base *= k;
      t.tier = next;
      t.paint = createTurretPainter(next);
      t.atkAt = Math.max(t.atkAt, gt + 900);
      burst(x, y, CELL() * TIER[next].cells, RED, 30);
      shake(); playBossSpawn();
      toast(next === 10 ? 'THE EYE AWAKENS · FINAL FORM' : next === 5 ? 'EYE TURRET ×5 · LASERS' : 'EYE TURRET ×3 · VOLLEYS', 'is-boss');
    } else { playPickup(); toast(`EYE TURRET ×${t.count}`, ''); }
    return true;
  };
  /** a released eye: circles the player at its own distance and speed, firing with recoil */
  const spawnOrbiter = (x: number, y: number, vx: number, vy: number) => {
    const l = bareLogo(Math.round(CELL() * 0.62), x, y);
    l.body.frictionAir = 0.06;
    Body.setVelocity(l.body, { x: vx, y: vy });
    const hp = ORB_HP();
    l.orb = { hp, max: hp, a: Math.atan2(y - anchorY, x - anchorX), spin: (Math.random() < 0.5 ? -1 : 1) * (0.45 + Math.random() * 0.4), dist: RULES.ORBIT_DIST * (0.85 + Math.random() * 0.3), moveAt: gt + 2500 + Math.random() * 2000, atkAt: gt + 1400 + Math.random() * 900, charge: 0, flash: 0, clock: Math.random() * 5, paint: createOrbiterPainter() };
    return l;
  };
  const orbiterCount = () => logos.reduce((n, l) => n + (l.orb ? 1 : 0), 0);
  /** volleys of n bullets aimed at where the player is now */
  /** the eye turrets' shot colour follows the zone */
  const turC = (): [number, number, number] => (abyss ? H_RED : biome === 'jungle' ? [150, 230, 60] : biome === 'ice' ? [120, 220, 255] : biome === 'hell' ? [255, 160, 30] : H_RED);
  const volley = (x: number, y: number, n: number, spread: number, sp: number) => {
    const a = Math.atan2(anchorY - y, anchorX - x);
    hostile.fan(x, y, a, n, spread, sp, { r: 5, c: turC(), sk: 'shuriken' });
  };
  const stepTurrets = (dt: number) => {
    if (abyss) return;
    const s = dt / 1000;
    if (plvl >= RULES.EYE_LEVEL) {
      if (!nextEyelingAt) nextEyelingAt = gt + 6000;
      if (gt >= nextEyelingAt && !boss) { // no new eye turrets during any boss encounter
        // past level 50 some arrive already grown: elite turrets that stand alone (at most two)
        if (plvl >= 50 && elites.length < 2 && Math.random() < 0.35) spawnElite(); else spawnEyeling();
        nextEyelingAt = gt + Math.max(8000, 24000 - 300 * L1()) * (0.8 + Math.random() * 0.4) * (boss ? 1.6 : 1);
      }
    }
    // new eyes: open, then fly into the turret (or become it); each is handled exactly once
    for (let i = eyelings.length - 1; i >= 0; i--) {
      const e = eyelings[i];
      const age = gt - e.born;
      if (age < OPEN_MS) continue;
      const host = turret && !turret.tur!.dying ? turret : null;
      if (!e.flyAt) {
        if (!host) { if (turret) continue; eyelings.splice(i, 1); createTurret(e.x, e.y); continue; } // a dying turret: wait
        if (host.tur!.count >= RULES.EYE_MAX) { eyelings.splice(i, 1); burst(e.x, e.y, 40, RED, 10); continue; }
        e.flyAt = gt; e.fx = e.x; e.fy = e.y;
        continue;
      }
      const k = (gt - e.flyAt) / FLY_MS;
      if (k < 1) {
        const tx = host ? host.body.position.x : e.fx, ty = host ? host.body.position.y : e.fy;
        e.x = lerp(e.fx, tx, k * k); e.y = lerp(e.fy, ty, k * k) - Math.sin(k * Math.PI) * 60;
        continue;
      }
      eyelings.splice(i, 1);
      if (host) mergeInto(host); else if (!turret) createTurret(e.x, e.y);
    }
    // the merging turret, plus any elite turrets (level 50+: born already grown, they never merge)
    for (const L of [turret, ...elites]) if (L && L.tur) stepOneTurret(L, s);
  };
  const stepOneTurret = (l: Logo, s: number) => {
    const t = l.tur!, { x, y } = l.body.position;
    t.clock += s;
    t.flash = Math.max(0, t.flash - s);
    if (t.dying) {
      // fully shut, then it bursts and every eye it absorbed escapes — exactly `count` of them
      if (gt - t.dying >= DIE_MS && !t.released) {
        t.released = true;
        const n = t.count;
        for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2 + Math.random() * 0.3; spawnOrbiter(x + Math.cos(a) * 18, y + Math.sin(a) * 18, Math.cos(a) * 6, Math.sin(a) * 6); }
        burst(x, y, CELL() * TIER[t.tier].cells * 1.6, RED, 50);
        shake(); playBossDown();
        toast(`THE EYE BURSTS · ${n} ESCAPE${n > 1 ? '' : 'S'}`, 'is-boss');
        if (t.count >= 5) spawnChest(x, y, false, true);
        kill(l);
      }
      return;
    }
    if (gt - t.opened < OPEN_MS) return;
    const sp = Math.min(270, 160 + 3 * L1());
    t.charge = 0;
    if (t.volleys && gt >= t.nextVolley) {
      volley(x, y, 3, 0.26, sp);
      t.volleys--; t.nextVolley = gt + 260;
    }
    if (gt >= t.atkAt - 450) t.charge = 1; // telegraph: it pulses before firing
    if (gt >= t.atkAt) {
      if (t.tier === 1) volley(x, y, 1, 0, sp);
      else { t.volleys = 3; t.nextVolley = gt; }
      const every = t.tier === 10 ? 2200 : t.tier === 5 ? 2600 : t.tier === 3 ? 3000 : Math.max(2000, 3200 - 20 * L1());
      t.atkAt = gt + every;
    }
    if (t.tier >= 5 && gt >= t.laserAt) {
      hostile.laser({ x, y, a: Math.atan2(anchorY - y, anchorX - x), track: true, lock: 0.35, warn: 1.0, dur: 0.45, w: t.tier === 10 ? 20 : 14, c: turC(), owner: l, follow: () => (byBody.has(l.body.id) ? l.body.position : null) });
      t.laserAt = gt + (t.tier === 10 ? 3800 : 4600);
    }
    // the final form breeds: an eye crawls out of the cavity every few seconds
    if (t.tier === 10 && gt >= t.spawnAt) {
      t.spawnAt = gt + 6000;
      if (orbiterCount() < RULES.ORBITERS_MAX) { const a = Math.random() * Math.PI * 2; spawnOrbiter(x, y, Math.cos(a) * 5, Math.sin(a) * 5); rings.push({ x, y, age: 0, radius: 40, color: H_VIOLET, dur: 0.35, flash: 0, width: 3, top: true }); }
    }
  };
  /** level 50+: an elite turret appears already grown (×3, ×5 or the ×10 spawner); it stands alone */
  const spawnElite = () => {
    const roll = Math.random(), tier: Tier = roll < 0.5 ? 3 : roll < 0.85 ? 5 : 10, count = tier;
    const c = CELL(), D = c * TIER[tier].cells;
    let px = width / 2, py = height / 2;
    for (let k = 0; k < 20; k++) {
      px = D + Math.random() * (width - 2 * D); py = D + 80 + Math.random() * (height - 2 * D - 80);
      if (Math.hypot(px - anchorX, py - anchorY) > 300 && (!turret || Math.hypot(px - turret.body.position.x, py - turret.body.position.y) > D * 2)) break;
    }
    const l = bareLogo(D, px, py);
    Body.setStatic(l.body, true); Body.setAngle(l.body, 0);
    const hp = EYE_HP() * count;
    l.tur = { count, hp, max: hp, tier, paint: createTurretPainter(tier), opened: gt, atkAt: gt + 1800, laserAt: gt + 3500, spawnAt: gt + 5000, volleys: 0, nextVolley: 0, flash: 0, charge: 0, dying: 0, released: false, clock: 0 };
    elites.push(l);
    burst(px, py, D, RED, 30); shake(); playBossSpawn();
    toast(tier === 10 ? 'AN ELDER EYE OPENS · IT BREEDS' : `AN ELITE EYE OPENS · ×${count}`, 'is-boss');
  };
  const stepOrbiters = (dt: number) => {
    const s = dt / 1000;
    for (const l of logos) {
      const o = l.orb;
      if (!o) continue;
      o.clock += s;
      o.flash = Math.max(0, o.flash - s);
      // circle the player; every few seconds pick a new distance / direction
      o.a += o.spin * s;
      if (gt >= o.moveAt) { o.moveAt = gt + 2500 + Math.random() * 2500; o.dist = RULES.ORBIT_DIST * (0.8 + Math.random() * 0.45); if (Math.random() < 0.35) o.spin = -o.spin; }
      const tx = clamp(anchorX + Math.cos(o.a) * o.dist, 20, width - 20), ty = clamp(anchorY + Math.sin(o.a) * o.dist, 20, height - 20);
      const p = l.body.position, v = l.body.velocity;
      const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy) || 1;
      const want = Math.min(6, d * 0.05);
      // steering is gentle, so the recoil kick from a shot is visible before it settles
      Body.setVelocity(l.body, { x: lerp(v.x, (dx / d) * want, 0.08), y: lerp(v.y, (dy / d) * want, 0.08) });
      o.charge = gt >= o.atkAt - 380 ? 1 : 0;
      if (gt >= o.atkAt) {
        const a = Math.atan2(anchorY - p.y, anchorX - p.x);
        hostile.shot(p.x, p.y, a, Math.min(300, 210 + 3 * L1()), { r: 4.5, c: biome ? turC() : H_PINK, sk: 'dart' });
        Body.setVelocity(l.body, { x: l.body.velocity.x - Math.cos(a) * 8, y: l.body.velocity.y - Math.sin(a) * 8 }); // recoil
        o.atkAt = gt + 1700 + Math.random() * 900;
      }
    }
  };
  const drawTurrets = (g: CanvasRenderingContext2D) => {
    const now = gt / 1000;
    const bar = (x: number, y: number, w: number, f: number, flash: boolean) => {
      g.fillStyle = 'rgba(0,0,0,0.65)'; g.fillRect(Math.round(x - w / 2) - 1, Math.round(y) - 1, Math.round(w) + 2, 5);
      g.fillStyle = flash ? '#ffffff' : '#ff3848'; g.fillRect(Math.round(x - w / 2), Math.round(y), Math.round(w * f), 3);
    };
    g.save();
    g.imageSmoothingEnabled = false;
    for (const e of eyelings) {
      // a new eye: pops up and opens
      const k = clamp((gt - e.born) / OPEN_MS, 0, 1);
      e.paint.paint(1 - k, 0, 0, 0, 0, now);
      const D = CELL() * (e.flyAt ? 0.8 : 0.4 + 0.6 * (1 - Math.cos(k * Math.PI * 2.4) * Math.exp(-k * 3)));
      g.drawImage(e.paint.canvas, Math.round(e.x - D / 2), Math.round(e.y - D / 2), Math.round(D), Math.round(D));
    }
    for (const l of logos) {
      const { x, y } = l.body.position;
      const lx = clamp((anchorX - x) / 300, -1, 1), ly = clamp((anchorY - y) / 300, -1, 1);
      if (l.tur) {
        const t = l.tur, f = clamp(t.hp / t.max, 0, 1);
        // the eyelids close as health drops; dying: they shut completely
        const opening = clamp((gt - t.opened) / OPEN_MS, 0, 1);
        const lid = t.dying ? clamp(0.85 + (gt - t.dying) / DIE_MS * 0.15, 0, 1) : Math.max(1 - opening, (1 - f) * 0.85);
        t.paint.paint(lid, lx, ly, t.flash, t.charge, t.clock);
        const D = CELL() * TIER[t.tier].cells;
        const shakeX = t.dying ? (Math.random() - 0.5) * 4 : 0;
        g.drawImage(t.paint.canvas, Math.round(x - D / 2 + shakeX), Math.round(y - D / 2), Math.round(D), Math.round(D));
        if (!t.dying) {
          bar(x, y - D / 2 - 12, Math.max(40, D * 0.9), f, t.flash > 0);
          g.font = '7px "Press Start 2P", monospace'; g.textAlign = 'center'; g.fillStyle = '#ff8090';
          g.fillText(`×${t.count}`, x, y - D / 2 - 16);
        }
      } else if (l.orb) {
        const o = l.orb, f = clamp(o.hp / o.max, 0, 1);
        o.paint.paint((1 - f) * 0.8, lx, ly, o.flash, o.charge, o.clock);
        const D = Math.round(CELL() * 0.62);
        g.drawImage(o.paint.canvas, Math.round(x - D / 2), Math.round(y - D / 2), D, D);
        if (f < 1) bar(x, y - D / 2 - 7, D, f, o.flash > 0);
      }
    }
    g.restore();
  };

  /* ======================================================= eye spheres (level 50+) */
  const eyesAlive = () => logos.reduce((n, l) => n + (l.eye ? 1 : 0), 0);
  const spawnEye = (kind: 'watcher' | 'seer') => {
    const R = Math.round((kind === 'watcher' ? 62 : 44) * sizeScale());
    const m = R + 30;
    const x = m + Math.random() * (width - 2 * m), y = m + 70 + Math.random() * (height - 2 * m - 70);
    const l = makeLogo(R * 2, x, y);
    l.golden = false; l.el.classList.remove('is-golden', 't1', 't2', 't3', 'is-shielded'); l.sh = l.shMax = 0;
    l.el.style.visibility = 'hidden'; // drawn on the canvas instead (pixel art that never deforms)
    l.tough = 1; l.cruise = kind === 'watcher' ? 0.45 : 0.7;
    const hpMul = 1 + 0.05 * L50();
    const max = Math.round((kind === 'watcher' ? 2600 : 1300) * 4 * hpMul * (1 + 0.07 * L1() + 0.0025 * L1() * L1()) / 12);
    l.eye = {
      kind, hp: max, max, flash: 0, clock: 0, rot: Math.random() * 6, atkAt: gt + 2500, volleys: 0, nextVolley: 0,
      lid: 0, blinkAt: gt + 1500 + Math.random() * 2000, charge: 0, R,
      paint: kind === 'watcher' ? createWatcherPainter() : createSeerPainter(),
      dying: 0, burner: null,
    };
    playBossSpawn();
    toast(kind === 'watcher' ? 'A WATCHER APPEARS' : 'A SEER APPEARS', 'is-boss');
    burst(x, y, R * 2, RED, 30);
  };
  const stepEyes = (dt: number) => {
    if (abyss || plvl < RULES.LATE_LEVEL) return;
    if (!nextEyeAt) nextEyeAt = gt + 8000;
    // more and more of them as level 100 gets closer: up to 7 at once, one every ~5 s near the end
    const cap = Math.min(7, 1 + Math.floor(L50() / 8));
    if (gt >= nextEyeAt && !boss) {
      if (eyesAlive() < cap) spawnEye(Math.random() < 0.35 ? 'watcher' : 'seer');
      nextEyeAt = gt + Math.max(5000, 30000 - L50() * 500) * (0.8 + Math.random() * 0.4);
    }
    const s = dt / 1000;
    for (const l of logos) {
      const o = l.eye;
      if (!o) continue;
      o.flash = Math.max(0, o.flash - s);
      o.clock += s;
      const { x, y } = l.body.position;
      if (o.dying) {
        Body.setVelocity(l.body, { x: l.body.velocity.x * 0.9, y: l.body.velocity.y * 0.9 });
        if (gt - o.dying >= EYE_BURN) kill(l); // chest, XP and the burst come from kill()
        continue;
      }
      if (o.kind === 'watcher') {
        const cyc = o.clock % (WATCH_ROT + WATCH_STILL);
        if (cyc < WATCH_ROT) o.rot += s * 0.55;
        // three rings in a row, then a long pause
        if (gt >= o.atkAt && !o.volleys) { o.volleys = 3; o.nextVolley = gt + 650; o.charge = 1; }
        if (o.volleys && gt >= o.nextVolley) {
          const n = Math.min(28, 14 + Math.floor(L50() / 6));
          hostile.ring(x, y, n, Math.min(260, 150 + L50() * 1.5), (3 - o.volleys) * (Math.PI / n), { r: 5, c: o.volleys % 2 ? H_RED : H_PINK, sk: 'star' }, Math.floor(Math.random() * n), 2);
          o.volleys--;
          o.nextVolley = gt + 450;
          if (!o.volleys) { o.charge = 0; o.atkAt = gt + Math.max(3500, 5600 - 30 * L50()); }
        }
      } else {
        // blinks now and then; fires an aimed laser with a tracking telegraph
        if (gt >= o.blinkAt) { o.lid = 1; o.blinkAt = gt + 1800 + Math.random() * 3200; }
        o.lid = Math.max(0, o.lid - s * 5);
        if (gt >= o.atkAt) {
          const warn = Math.max(0.75, 1.05 - 0.004 * L50());
          hostile.laser({ x, y, a: Math.atan2(anchorY - y, anchorX - x), track: true, lock: 0.35, warn, dur: 0.4, w: 15, c: H_RED, owner: l, follow: () => (byBody.has(l.body.id) ? l.body.position : null) });
          o.charge = warn;
          o.atkAt = gt + Math.max(2600, 4300 - 25 * L50());
        }
        o.charge = Math.max(0, o.charge - s);
      }
    }
  };
  const EYE_BURN = 1300;
  const blankEye = { watcher: document.createElement('canvas'), seer: document.createElement('canvas') };
  blankEye.watcher.width = blankEye.watcher.height = WATCHER_N; blankEye.seer.width = blankEye.seer.height = SEER_N;
  const drawEyes = (g: CanvasRenderingContext2D) => {
    for (const l of logos) {
      const o = l.eye;
      if (!o) continue;
      const { x, y } = l.body.position;
      const lx = clamp((anchorX - x) / 300, -1, 1), ly = clamp((anchorY - y) / 300, -1, 1);
      if (o.kind === 'watcher') {
        const cyc = o.clock % (WATCH_ROT + WATCH_STILL);
        (o.paint as ReturnType<typeof createWatcherPainter>).paint(o.rot, cyc >= WATCH_ROT, o.clock, o.flash, lx, ly);
      } else (o.paint as ReturnType<typeof createSeerPainter>).paint(o.lid, lx, ly, o.flash, o.charge);
      const N = o.kind === 'watcher' ? WATCHER_N : SEER_N, D = o.R * 2;
      let pic: HTMLCanvasElement = o.paint.canvas;
      if (o.dying && o.burner) {
        // the abyss's burn, but to nothing: fire climbs from the bottom and eats the whole sphere
        const p = clamp((gt - o.dying) / EYE_BURN, 0, 1);
        o.burner.paint(o.paint.canvas, blankEye[o.kind], p, gt / 1000);
        pic = o.burner.canvas;
        if (Math.random() < 0.6) particles.push({ x: x + (Math.random() - 0.5) * D * 0.8, y: y + D * (0.4 - p * 0.9), vx: (Math.random() - 0.5) * 0.4, vy: -1 - Math.random(), life: 0.5, max: 0.5, size: 1.4, color: [255, 150, 40], glow: true });
      }
      g.save();
      g.imageSmoothingEnabled = false;
      // a red glow while it charges an attack
      if (o.charge > 0) { g.fillStyle = `rgba(255,40,60,${0.18 + 0.12 * Math.sin(performance.now() / 60)})`; g.beginPath(); g.arc(x, y, o.R * 1.25, 0, Math.PI * 2); g.fill(); }
      g.drawImage(pic, Math.round(x - D / 2), Math.round(y - D / 2), D, D);
      void N;
      if (o.dying) { g.restore(); continue; } // no health bar while it burns
      // health bar (never the body) shows the damage
      const f = clamp(o.hp / o.max, 0, 1), w = Math.max(70, D * 0.9), top = Math.round(y - o.R - 18);
      g.fillStyle = 'rgba(0,0,0,0.65)'; g.fillRect(Math.round(x - w / 2) - 1, top - 1, Math.round(w) + 2, 7);
      g.fillStyle = o.flash > 0 ? '#ffffff' : '#ff3848'; g.fillRect(Math.round(x - w / 2), top, Math.round(w * f), 5);
      g.font = '7px "Press Start 2P", monospace'; g.textAlign = 'center'; g.fillStyle = '#ff8090';
      g.fillText(o.kind === 'watcher' ? 'WATCHER' : 'SEER', x, top - 5);
      g.restore();
    }
  };
  /* ======================================================= zone enemies (jungle 25 · ice 50 · volcano 75) */
  type ZKind = 'snapper' | 'spore' | 'glider' | 'shell' | 'roller' | 'hanger' | 'slug' | 'phoenix' | 'golem';
  type ZF = {
    kind: ZKind; hp: number; max: number; flash: number; clock: number; st: number; at: number;
    x: number; y: number; vx: number; vy: number; tx: number; ty: number; R: number; dir: number;
    reborn: boolean; drops: number[]; trail: { x: number; y: number; t: number }[];
  };
  const Z_NAMES: Record<ZKind, string> = { snapper: 'VINE SNAPPER', spore: 'SPORE POD', glider: 'LEAF GLIDER', shell: 'GLACIER SHELL', roller: 'AVALANCHE ROLLER', hanger: 'ICICLE HANGER', slug: 'MAGMA SLUG', phoenix: 'CINDER PHOENIX', golem: 'OBSIDIAN GOLEM' };
  const Z_KINDS: Record<Biome, ZKind[]> = { jungle: ['snapper', 'spore', 'glider'], ice: ['shell', 'roller', 'hanger'], hell: ['slug', 'phoenix', 'golem'] };
  const Z_CAP: Record<ZKind, number> = { snapper: 4, spore: 4, glider: 2, shell: 4, roller: 3, hanger: 6, slug: 3, phoenix: 2, golem: 2 };
  const Z_HP: Record<ZKind, number> = { snapper: 1.6, spore: 1.4, glider: 1.2, shell: 2.6, roller: 2.2, hanger: 1.2, slug: 3, phoenix: 2, golem: 7 };
  let vines: { x0: number; y0: number; x1: number; y1: number; until: number }[] = [];
  let quakes: { x: number; y: number; r: number; gap: number; born: number; hit: boolean }[] = [];
  let vineSlowUntil = 0;
  const zSeen = new Set<ZKind>();
  const zCount = (k: ZKind) => logos.reduce((n, l) => n + (l.zf?.kind === k ? 1 : 0), 0);
  const zAll = () => logos.reduce((n, l) => n + (l.zf ? 1 : 0), 0);
  /** share of new spawns that are the zone's own enemies: 12 % at the zone's start, 26 % near its end */
  const zoneShare = () => (biome ? 0.12 + 0.14 * clamp(((plvl - 25) % 25) / 24, 0, 1) : 0);
  const spawnZoneFoe = (kind?: ZKind): boolean => {
    if (!biome || abyss || logos.length >= RULES.HARD_CAP) return false;
    const pool = Z_KINDS[biome].filter((k) => zCount(k) < Z_CAP[k]);
    if (zAll() >= 10 && !kind) return false;
    const k = kind ?? pool[Math.floor(Math.random() * pool.length)];
    if (!k) return false;
    const sc = sizeScale();
    let x = 0, y = 0, R = 22 * sc, dir = 0;
    const edge = () => { const side = Math.floor(Math.random() * 4); const m = 60 * sc; x = side === 0 ? m : side === 1 ? width - m : m + Math.random() * (width - 2 * m); y = side === 2 ? m + 70 : side === 3 ? height - m : 70 + m + Math.random() * (height - 2 * m - 70); };
    switch (k) {
      case 'glider': dir = Math.random() < 0.5 ? 1 : -1; x = dir > 0 ? -40 : width + 40; y = height * (0.15 + Math.random() * 0.3); R = 20 * sc; break;
      case 'roller': dir = Math.random() < 0.5 ? 1 : -1; x = dir > 0 ? 30 : width - 30; y = height * (0.3 + Math.random() * 0.6); R = 14 * sc; break;
      case 'hanger': x = 60 + Math.random() * (width - 120); y = 78 * sc + 30; R = 16 * sc; break;
      case 'golem': edge(); R = 46 * sc; break;
      case 'shell': edge(); R = 26 * sc; break;
      case 'slug': edge(); R = 16 * sc; break;
      default: edge();
    }
    const l = makeLogo(Math.round(R * 2), x, y);
    l.golden = false; l.el.classList.remove('is-golden', 'is-green', 'is-rainbow', 'is-purple', 't1', 't2', 't3', 'is-shielded'); l.sh = l.shMax = 0;
    l.green = l.rainbow = l.purple = false;
    l.el.style.visibility = 'hidden'; // drawn on the canvas
    l.tough = 1; l.cruise = 0; l.w = l.h = R * 2;
    l.body.collisionFilter = { group: -1, category: 0, mask: 0 }; // moved by hand, never shoved
    Body.setVelocity(l.body, { x: 0, y: 0 }); Body.setAngularVelocity(l.body, 0); Body.setAngle(l.body, 0);
    const max = Z_HP[k] * 100 * toughNow();
    l.zf = { kind: k, hp: k === 'roller' ? max * 0.3 : max, max, flash: 0, clock: 0, st: 0, at: gt + 1200 + Math.random() * 1200, x, y, vx: 0, vy: 0, tx: x, ty: y, R, dir, reborn: false, drops: [], trail: [] };
    if (k === 'glider') { const n = 3; for (let i = 0; i < n; i++) l.zf.drops.push(dir > 0 ? width * (0.25 + i * 0.25) : width * (0.75 - i * 0.25)); }
    if (k === 'spore') l.zf.at = gt + 8000;
    if (k === 'hanger') l.zf.at = gt + 1500 + Math.random() * 2000;
    if (k === 'golem') l.zf.at = gt + 3500;
    if (!zSeen.has(k)) { zSeen.add(k); toast(`NEW ENEMY · ${Z_NAMES[k]}`, 'is-boss'); }
    burst(x, y, R * 2, BIOME_RGB(), 16);
    return true;
  };
  const BIOME_RGB = (): RGB => (biome === 'jungle' ? [120, 220, 70] : biome === 'ice' ? [150, 220, 255] : [255, 140, 40]);
  /** a hit on a Glacier Shell's front glances off (explosions and lasers don't come through here) */
  const shellBlocks = (L: Logo, hx: number, hy: number) => {
    const z = L.zf; if (!z || z.kind !== 'shell') return false;
    const dx = hx - z.x, dy = hy - z.y, d = Math.hypot(dx, dy);
    if (d < z.R * 0.35) return false;
    const face = Math.atan2(anchorY - z.y, anchorX - z.x), a = Math.atan2(dy, dx);
    const diff = Math.abs(Math.atan2(Math.sin(a - face), Math.cos(a - face)));
    if (diff > 1.05) return false;
    z.flash = 0.06;
    if (particles.length < 600) for (let i = 0; i < 3; i++) { const s = face + (Math.random() - 0.5) * 2; particles.push({ x: hx, y: hy, vx: Math.cos(s) * 1.4, vy: Math.sin(s) * 1.4, life: 0.25, max: 0.25, size: 1, color: [220, 248, 255], glow: true }); }
    return true;
  };
  /** damage reached a zone enemy (in damage units) */
  const zoneDamage = (l: Logo, a: number) => {
    const z = l.zf!;
    if (z.kind === 'golem' && z.hp > z.max * 0.5) a *= 0.5; // armoured until it cracks
    z.hp -= a; z.flash = 0.1;
    if (z.hp > 0) return;
    if (z.kind === 'phoenix' && z.st === 0 && !z.reborn) {
      // it falls to ash: shoot the ash within 3 s or it comes back
      z.st = 1; z.hp = z.max * 0.25; z.at = gt + 3000; z.vx = z.vy = 0;
      burst(z.x, z.y, z.R * 2, [255, 150, 40], 20); playBossHit();
      return;
    }
    kill(l);
  };
  /** the effects of a zone enemy's death (kill() calls this for scored kills) */
  const zoneDied = (l: Logo) => {
    const z = l.zf!;
    const sp = Math.min(260, 150 + 2 * L1());
    switch (z.kind) {
      case 'spore': hostile.ring(z.x, z.y, 6, sp * 0.55, Math.random(), { r: 5, c: [150, 230, 60], sk: 'orb', life: 6 }); break;
      case 'shell': for (let i = 0; i < 4; i++) hostile.shot(z.x, z.y, i * Math.PI / 2 + 0.6, sp * 0.9, { r: 5, c: [170, 236, 255], sk: 'gem', life: 7, wall: [12, width - 12] }); break;
      case 'roller': hostile.ring(z.x, z.y, 6, sp * 0.7, Math.random(), { r: 4, c: [220, 245, 255], sk: 'star', life: 4 }); break;
      case 'golem': shake(); playBossDown(); burst(z.x, z.y, z.R * 3, [255, 170, 40], 40); break;
      case 'phoenix': burst(z.x, z.y, z.R * 2, [255, 200, 60], 24); break;
      default: break;
    }
    burst(z.x, z.y, z.R * 1.6, BIOME_RGB(), 14);
  };
  const distSeg = (px: number, py: number, x0: number, y0: number, x1: number, y1: number) => {
    const vx = x1 - x0, vy = y1 - y0, L2 = vx * vx + vy * vy || 1, t = clamp(((px - x0) * vx + (py - y0) * vy) / L2, 0, 1);
    return Math.hypot(px - x0 - vx * t, py - y0 - vy * t);
  };
  const stepZone = (dt: number) => {
    const s = dt / 1000, sc = sizeScale(), spd = stats.enemySpeed;
    vines = vines.filter((v) => v.until > gt);
    for (const v of vines) if (distSeg(anchorX, anchorY, v.x0, v.y0, v.x1, v.y1) < 12 * sc) vineSlowUntil = gt + 350;
    // golem shockwaves: rings with one gap
    for (let i = quakes.length - 1; i >= 0; i--) {
      const q = quakes[i];
      q.r += 300 * sc * s;
      if (q.r > Math.hypot(width, height)) { quakes.splice(i, 1); continue; }
      const d = Math.hypot(anchorX - q.x, anchorY - (q.y)), a = Math.atan2(anchorY - q.y, anchorX - q.x);
      const off = Math.abs(Math.atan2(Math.sin(a - q.gap), Math.cos(a - q.gap)));
      if (!q.hit && Math.abs(d - q.r) < 10 && off > 0.34) { q.hit = true; hurt('SHOCKWAVE'); }
    }
    for (const l of logos.slice()) {
      const z = l.zf;
      if (!z) continue;
      z.flash = Math.max(0, z.flash - s); z.clock += s;
      const dx = anchorX - z.x, dy = anchorY - z.y, d = Math.hypot(dx, dy) || 1;
      const slow = (l.slowUntil > gt ? 1 - l.slow : 1) * spd;
      switch (z.kind) {
        case 'snapper': {
          if (z.st === 0) { // drift closer
            const k = d > 240 * sc ? 1 : d < 180 * sc ? -0.8 : 0; // stays at lunging distance
            z.vx = lerp(z.vx, (dx / d) * 60 * sc * k, 0.03); z.vy = lerp(z.vy, (dy / d) * 60 * sc * k, 0.03);
            if (gt >= z.at && d < 520 * sc) { z.st = 1; z.at = gt + 900; z.vx = z.vy = 0; }
          } else if (z.st === 1) { // aim: the line follows you, then locks
            if (gt < z.at - 300) { const L = Math.min(380 * sc, d + 60 * sc); z.tx = z.x + (dx / d) * L; z.ty = z.y + (dy / d) * L; }
            if (gt >= z.at) { z.st = 2; z.at = gt + 320; z.drops = [z.x, z.y]; playEnemyShot('dart'); }
          } else if (z.st === 2) { // lunge
            const k = 1 - (z.at - gt) / 320;
            const nx = lerp(z.drops[0], z.tx, clamp(k, 0, 1)), ny = lerp(z.drops[1], z.ty, clamp(k, 0, 1));
            z.vx = (nx - z.x) / Math.max(s, 0.001); z.vy = (ny - z.y) / Math.max(s, 0.001);
            if (Math.hypot(anchorX - nx, anchorY - ny) < z.R + 8) hurt('VINE SNAPPER');
            if (gt >= z.at) { z.st = 3; z.at = gt + 900; vines.push({ x0: z.drops[0], y0: z.drops[1], x1: z.tx, y1: z.ty, until: gt + 2000 }); z.vx = z.vy = 0; }
          } else if (gt >= z.at) { z.st = 0; z.at = gt + 2200 + Math.random() * 1500; }
          break;
        }
        case 'spore': {
          z.vx = lerp(z.vx, Math.cos(z.clock * 0.4 + l.body.id) * 25 * sc, 0.02); z.vy = lerp(z.vy, Math.sin(z.clock * 0.5 + l.body.id) * 25 * sc, 0.02);
          const left = clamp((z.at - gt) / 8000, 0, 1);
          z.R = (16 + 10 * (1 - left)) * sc; l.w = l.h = z.R * 2;
          if (gt >= z.at) { // it splits into three small, fast logos
            for (let i = 0; i < 3; i++) { const c = makeLogo(Math.round(randomBase() * 0.6), z.x, z.y); c.cruise = 3.2; const a = (i / 3) * Math.PI * 2 + Math.random(); Body.setVelocity(c.body, { x: Math.cos(a) * 3.2, y: Math.sin(a) * 3.2 }); c.born = gt - GRACE; }
            burst(z.x, z.y, z.R * 2.5, [150, 230, 60], 20); playBossHit();
            kill(l, false, false); continue;
          }
          break;
        }
        case 'glider': {
          z.vx = z.dir * width / 5 * slow; z.vy = Math.cos(z.clock * 3) * 70 * sc;
          if (z.drops.length && (z.dir > 0 ? z.x >= z.drops[0] : z.x <= z.drops[0])) {
            z.drops.shift();
            const bx = z.x + (Math.random() - 0.5) * 80 * sc, by = clamp(anchorY + (Math.random() - 0.5) * 160 * sc, 90, height - 40);
            hostile.bomb(bx, by, 46 * sc, 0.95, [190, 240, 60], l);
          }
          if (z.x < -80 || z.x > width + 80) { kill(l, false, false); continue; }
          break;
        }
        case 'shell': {
          // keeps a respectful distance and turns its shield to you
          const want = 260 * sc, k = d > want ? 1 : -0.6;
          z.vx = lerp(z.vx, (dx / d) * 40 * sc * k * slow, 0.05); z.vy = lerp(z.vy, (dy / d) * 40 * sc * k * slow, 0.05);
          break;
        }
        case 'roller': {
          // grows as it rolls; reaching the far edge it shatters into a spray of snow
          z.hp = Math.min(z.max, z.hp + z.max * 0.09 * s);
          const g = clamp(z.hp / z.max, 0, 1);
          z.R = (12 + 30 * g) * sc; l.w = l.h = z.R * 2;
          z.vx = z.dir * (90 + 330 * g) * sc * slow; z.vy = lerp(z.vy, clamp(dy, -1, 1) * 30 * sc, 0.02);
          if (d < z.R + 6) hurt('AVALANCHE');
          if ((z.dir > 0 && z.x > width - z.R) || (z.dir < 0 && z.x < z.R)) {
            const back = z.dir > 0 ? Math.PI : 0;
            hostile.fan(z.x, z.y, back, 7, 1.6, Math.min(300, 190 + 2 * L1()), { r: 4, c: [220, 245, 255], sk: 'star', life: 5 });
            burst(z.x, z.y, z.R * 2, [220, 245, 255], 20); playBoom(0);
            kill(l, false, false); continue;
          }
          break;
        }
        case 'hanger': {
          z.vx = z.vy = 0;
          if (z.st === 0 && gt >= z.at) { z.st = 1; z.at = gt + 1000; playLaserWarn(); }
          else if (z.st === 1 && gt >= z.at) {
            z.st = 0; z.at = gt + Math.max(2600, 4200 - 20 * L1()) * (0.8 + Math.random() * 0.4);
            hostile.shot(z.x, z.y + z.R, Math.PI / 2, 620 * sc, { r: 7, c: [200, 240, 255], sk: 'dart', life: 4 });
          }
          break;
        }
        case 'slug': {
          z.dir += clamp(Math.atan2(Math.sin(Math.atan2(dy, dx) - z.dir), Math.cos(Math.atan2(dy, dx) - z.dir)), -1, 1) * 0.5 * s + Math.sin(z.clock * 0.9) * 0.6 * s;
          z.vx = Math.cos(z.dir) * 45 * sc * slow; z.vy = Math.sin(z.dir) * 45 * sc * slow;
          const last = z.trail[z.trail.length - 1];
          if (!last || Math.hypot(last.x - z.x, last.y - z.y) > 6) z.trail.push({ x: z.x, y: z.y, t: gt });
          while (z.trail.length && gt - z.trail[0].t > 3000) z.trail.shift();
          for (const p of z.trail) if (gt - p.t > 350 && Math.hypot(anchorX - p.x, anchorY - p.y) < 10 * sc) { hurt('LAVA TRAIL'); break; }
          break;
        }
        case 'phoenix': {
          if (z.st === 0) {
            const a = Math.atan2(dy, dx) + Math.sin(z.clock * 1.3) * 1.2;
            const v = (d > 220 * sc ? 150 : 80) * sc * slow * (z.reborn ? 1.25 : 1);
            z.vx = lerp(z.vx, Math.cos(a) * v, 0.04); z.vy = lerp(z.vy, Math.sin(a) * v, 0.04);
            // flaming feathers: a fan of three at you (five once reborn)
            if (gt >= z.at) {
              z.at = gt + (z.reborn ? 1300 : 1700) * (0.85 + Math.random() * 0.3);
              const n = z.reborn ? 5 : 3, fsp = Math.min(330, 220 + 2 * L1());
              hostile.fan(z.x, z.y, Math.atan2(dy, dx), n, z.reborn ? 0.9 : 0.5, fsp, { r: 5, c: [255, 140, 30], sk: 'dart', life: 5 });
              playEnemyShot('dart');
            }
          } else {
            z.vx = z.vy = 0;
            if (gt >= z.at) { // missed it: reborn bigger, at full health, with a ring of fire
              z.st = 0; z.at = gt + 1500; z.reborn = true; z.max *= 1.3; z.hp = z.max; z.R *= 1.25; l.w = l.h = z.R * 2;
              hostile.ring(z.x, z.y, 10, Math.min(260, 160 + 2 * L1()), Math.random(), { r: 5, c: [255, 150, 40], sk: 'orb', life: 6 });
              burst(z.x, z.y, z.R * 3, [255, 200, 60], 30); playBossSpawn(); toast('THE PHOENIX IS REBORN', 'is-bad');
            }
          }
          break;
        }
        case 'golem': {
          if (z.st === 0) {
            z.vx = lerp(z.vx, (dx / d) * 24 * sc * slow, 0.03); z.vy = lerp(z.vy, (dy / d) * 24 * sc * slow, 0.03);
            if (gt >= z.at) { z.st = 1; z.at = gt + 1100; z.vx = z.vy = 0; }
          } else if (gt >= z.at) {
            z.st = 0; z.at = gt + 6000;
            quakes.push({ x: z.x, y: z.y + z.R * 0.6, r: z.R, gap: Math.random() * Math.PI * 2, born: gt, hit: false });
            shake(); playBoom(1);
          }
          break;
        }
      }
      // move by hand, inside the arena (gliders and rollers may leave the sides)
      z.x += z.vx * s; z.y += z.vy * s;
      if (z.kind !== 'glider' && z.kind !== 'roller') { z.x = clamp(z.x, z.R, width - z.R); z.y = clamp(z.y, 64 + z.R, height - z.R); }
      if (z.kind === 'roller') z.y = clamp(z.y, 64 + z.R, height - z.R);
      Body.setPosition(l.body, { x: z.x, y: z.y }); Body.setVelocity(l.body, { x: 0, y: 0 }); Body.setAngle(l.body, 0);
    }
  };
  /* ---------- drawing (pixel art, 3 px grid) ---------- */
  const ZP = 3;
  const zs = (v: number) => Math.round(v / ZP) * ZP;
  const zr = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: string) => { g.fillStyle = c; g.fillRect(zs(x), zs(y), Math.max(ZP, zs(w)), Math.max(ZP, zs(h))); };
  const zdisc = (g: CanvasRenderingContext2D, cx: number, cy: number, r: number, c: string) => { g.fillStyle = c; for (let y = -r; y <= r; y += ZP) { const w = Math.sqrt(Math.max(0, r * r - y * y)); g.fillRect(zs(cx - w), zs(cy + y), Math.max(ZP, zs(w * 2)), ZP); } };
  const zline = (g: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, c: string, w = ZP) => { const n = Math.max(1, Math.hypot(x2 - x1, y2 - y1) / 2); g.fillStyle = c; for (let i = 0; i <= n; i++) { const k = i / n; g.fillRect(zs(x1 + (x2 - x1) * k - w / 2), zs(y1 + (y2 - y1) * k - w / 2), w, w); } };
  const H_PIX = ['X...X', 'X...X', 'XXXXX', 'X...X', 'X...X'];
  const zH = (g: CanvasRenderingContext2D, x: number, y: number, u: number, c: string) => { g.fillStyle = c; u = Math.max(ZP, zs(u)); for (let r = 0; r < 5; r++) for (let q = 0; q < 5; q++) if (H_PIX[r][q] === 'X') g.fillRect(zs(x) + (q - 2.5) * u, zs(y) + (r - 2.5) * u, u, u); };
  const zbar = (g: CanvasRenderingContext2D, z: ZF) => {
    if (z.hp >= z.max || z.kind === 'roller') return;
    const w = Math.max(40, z.R * 2), x = z.x - w / 2, y = z.y - z.R - 14;
    g.fillStyle = 'rgba(0,0,0,0.65)'; g.fillRect(Math.round(x) - 1, Math.round(y) - 1, Math.round(w) + 2, 5);
    g.fillStyle = z.flash > 0 ? '#ffffff' : '#ff3848'; g.fillRect(Math.round(x), Math.round(y), Math.round(w * clamp(z.hp / z.max, 0, 1)), 3);
  };
  const drawZone = (g: CanvasRenderingContext2D) => {
    const now = gt / 1000, sc = sizeScale();
    g.save(); g.imageSmoothingEnabled = false;
    for (const v of vines) { const n = Math.hypot(v.x1 - v.x0, v.y1 - v.y0) / 6; const fade = clamp((v.until - gt) / 400, 0, 1); g.globalAlpha = fade; for (let i = 0; i <= n; i++) { const k = i / n, x = lerp(v.x0, v.x1, k), y = lerp(v.y0, v.y1, k) + Math.sin(k * 24) * 3; zr(g, x, y, 4, 4, '#2a7a24'); if (i % 4 === 2) { zr(g, x + 3, y - 4, 4, 3, '#46c43a'); zr(g, x - 4, y + 3, 4, 3, '#46c43a'); } } g.globalAlpha = 1; }
    for (const q of quakes) { const step = 0.035; for (let a = 0; a < Math.PI * 2; a += step) { const off = Math.abs(Math.atan2(Math.sin(a - q.gap), Math.cos(a - q.gap))); if (off < 0.34) continue; zr(g, q.x + Math.cos(a) * q.r - 3, q.y + Math.sin(a) * q.r - 3, 6, 6, Math.floor(now * 10 + a * 3) % 2 ? '#ffd84a' : '#ff8a1a'); } }
    for (const l of logos) {
      const z = l.zf;
      if (!z) continue;
      const { x, y, R } = z, fl = z.flash > 0;
      switch (z.kind) {
        case 'snapper': {
          if (z.st === 1 && Math.floor(now * 10) % 2) { const n = Math.hypot(z.tx - x, z.ty - y); for (let d = 0; d < n; d += 12) zr(g, x + (z.tx - x) * d / n, y + (z.ty - y) * d / n, 4, 4, '#c6e83a'); }
          const a = z.st >= 1 ? Math.atan2(z.ty - y, z.tx - x) : Math.atan2(anchorY - y, anchorX - x);
          const jaw = z.st === 1 ? 0.15 + 0.15 * Math.sin(now * 30) : z.st === 2 ? 0.6 : 0.2;
          zH(g, x, y, R / 3.2, fl ? '#ffffff' : '#46c43a');
          for (const sd of [-1, 1]) { const b = a + sd * (0.55 + jaw); zline(g, x + Math.cos(a + sd * 1.2) * R * 0.5, y + Math.sin(a + sd * 1.2) * R * 0.5, x + Math.cos(b) * R * 1.3, y + Math.sin(b) * R * 1.3, '#e8ffb0', 4); }
          break;
        }
        case 'spore': {
          const r = R + Math.sin(now * 6) * 1.5;
          zdisc(g, x, y, r + 3, '#0e2a10'); zdisc(g, x, y, r, fl ? '#ffffff' : '#2a7a24');
          for (let i = 0; i < 8; i++) { const a = i * 0.785 + now * 0.4; zdisc(g, x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6, 3, (Math.floor(now * 4) + i) % 2 ? '#c6e83a' : '#46c43a'); }
          zH(g, x, y, r / 5, '#e8ffb0');
          const left = Math.max(0, (z.at - gt) / 1000);
          if (left < 3) { g.font = '8px "Press Start 2P", monospace'; g.textAlign = 'center'; g.fillStyle = '#c6e83a'; g.fillText(left.toFixed(1), x, y + r + 16); }
          break;
        }
        case 'glider': {
          g.save(); g.translate(zs(x), zs(y)); g.rotate(Math.cos(z.clock * 3) * 0.3 * z.dir);
          for (let i = -R; i <= R; i += ZP) { const hh = Math.round(R * 0.45 * Math.sqrt(Math.max(0, 1 - (i * i) / (R * R)))); g.fillStyle = fl ? '#ffffff' : '#46c43a'; g.fillRect(i, -hh, ZP, hh * 2); }
          g.fillStyle = '#2a7a24'; g.fillRect(-R, -1, R * 2, ZP); g.fillStyle = '#e8ffb0'; g.fillRect(z.dir * R * 0.5, -4, ZP, ZP);
          g.restore();
          break;
        }
        case 'shell': {
          zH(g, x, y, R / 3.2, fl ? '#ffffff' : '#3a86c0'); zH(g, x, y, R / 7, '#e6fbff');
          const f = Math.atan2(anchorY - y, anchorX - x);
          for (let i = -6; i <= 6; i++) { const a = f + i * 0.17; zdisc(g, x + Math.cos(a) * R * 1.45, y + Math.sin(a) * R * 1.45, 5, i % 2 ? '#8ad8ff' : '#e6fbff'); zr(g, x + Math.cos(a) * R * 1.7 - 2, y + Math.sin(a) * R * 1.7 - 2, 3, 3, '#ffffff'); }
          break;
        }
        case 'roller': {
          for (let k = 1; k < 8; k++) zr(g, x - z.dir * (R + k * 8), y + R - 3 + ((k * 7) % 3), 4, 3, '#cfeaff');
          zdisc(g, x, y, R + 3, '#3a86c0'); zdisc(g, x, y, R, fl ? '#ffffff' : '#e6fbff');
          const a = z.x / (R + 1) * z.dir;
          for (let j = 0; j < 4; j++) { const aa = a + j * 1.57; zdisc(g, x + Math.cos(aa) * R * 0.55, y + Math.sin(aa) * R * 0.55, Math.max(3, R * 0.18), '#a6d6f3'); }
          break;
        }
        case 'hanger': {
          zr(g, x - R, 64, R * 2, y - 64 - R * 0.6, '#1e4466');
          zH(g, x, y, R / 3, fl ? '#ffffff' : '#3a86c0');
          for (let k = 0; k < 3; k++) zr(g, x - R * 0.5 + k * R * 0.5 - 1, y + R * 0.9, 3, 6 + (k % 2) * 4, '#e6fbff');
          if (z.st === 1 && Math.floor(now * 8) % 2) { g.fillStyle = 'rgba(138,216,255,0.16)'; g.fillRect(zs(x - 10 * sc), zs(y + R), zs(20 * sc), height); }
          break;
        }
        case 'slug': {
          for (const p of z.trail) { const age = (gt - p.t) / 1000; const c = age < 1 ? '#ffd84a' : age < 2 ? '#ff8a1a' : '#a8300a'; zr(g, p.x - 6 * sc, p.y - 6 * sc, 12 * sc, 12 * sc, c); }
          for (let i = 4; i >= 0; i--) { const bx = x - Math.cos(z.dir) * i * R * 0.7, by = y - Math.sin(z.dir) * i * R * 0.7; zdisc(g, bx, by, R * (1 - i * 0.12), i ? '#2a1008' : '#3a160a'); zdisc(g, bx, by - 2, R * (0.7 - i * 0.1), fl ? '#ffffff' : i % 2 ? '#ff5a10' : '#c8400a'); }
          zr(g, x + Math.cos(z.dir) * R * 0.6 - 2, y + Math.sin(z.dir) * R * 0.6 - 6, 3, 3, '#ffd84a');
          break;
        }
        case 'phoenix': {
          if (z.st === 1) {
            for (let i = 0; i < 9; i++) zdisc(g, x - R + i * R / 4, y + R * 0.3 - Math.abs(i - 4) * 2, 4, i % 3 ? '#4a3a34' : '#6b5a50');
            for (let e = 0; e < 5; e++) zr(g, x - R * 0.6 + e * R * 0.3, y - ((now * 30 + e * 7) % 20), 3, 3, Math.floor(now * 8 + e) % 2 ? '#ff5a10' : '#ffd84a');
            g.font = '8px "Press Start 2P", monospace'; g.textAlign = 'center'; g.fillStyle = '#ffd84a'; g.fillText(Math.max(0, (z.at - gt) / 1000).toFixed(1), x, y + R + 14);
          } else {
            const f = Math.sin(now * 14) > 0 ? -1 : 1, k = R / 14;
            for (const sd of [-1, 1]) for (let i = 0; i < 6; i++) zdisc(g, x + sd * (8 + i * 5) * k, y - f * i * 2.5 * k + i * 1.5 * k, (5 - i * 0.6) * k, i % 2 ? '#ff8a1a' : '#ffd84a');
            zdisc(g, x, y, 9 * k, '#b8360a'); zdisc(g, x, y - 2, 7 * k, fl ? '#ffffff' : '#ff8a1a');
            zr(g, x - 4 * k, y - 4 * k, 3, 3, '#fff0b0'); zr(g, x + 2 * k, y - 4 * k, 3, 3, '#fff0b0');
            for (let t = 0; t < 5; t++) zr(g, x + Math.sin(now * 6 + t) * 4, y + 10 * k + t * 5 * k, 4, 4, t % 2 ? '#ffd84a' : '#ff5a10');
          }
          break;
        }
        case 'golem': {
          const u = R / 42, up = z.st === 1 ? clamp(1 - (z.at - gt) / 1100, 0, 1) : 0, sh = z.st === 1 && z.at - gt < 120 ? Math.sin(now * 120) * 3 : 0;
          const X = x + sh, Y = y, edge = '#0c0810', st = fl ? '#ffffff' : '#211a2a', st2 = fl ? '#ffffff' : '#2e2438';
          zr(g, X - 30 * u, Y + 22 * u, 22 * u, 24 * u, edge); zr(g, X - 27 * u, Y + 22 * u, 16 * u, 21 * u, st2); zr(g, X + 8 * u, Y + 22 * u, 22 * u, 24 * u, edge); zr(g, X + 11 * u, Y + 22 * u, 16 * u, 21 * u, st2);
          zr(g, X - 42 * u, Y - 26 * u, 84 * u, 52 * u, edge); zr(g, X - 39 * u, Y - 23 * u, 78 * u, 46 * u, st);
          for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) if ((r + c) % 2) zr(g, X - 39 * u + c * 13 * u, Y - 23 * u + r * 11.5 * u, 13 * u, 11.5 * u, st2);
          zr(g, X - 15 * u, Y - 44 * u, 30 * u, 22 * u, edge); zr(g, X - 12 * u, Y - 41 * u, 24 * u, 17 * u, st2);
          zr(g, X - 9 * u, Y - 35 * u, 6 * u, 3 * u, '#ffd84a'); zr(g, X + 3 * u, Y - 35 * u, 6 * u, 3 * u, '#ffd84a');
          const ay = -up * 50 * u;
          for (const sd of [-1, 1]) { const sx = X + sd * 50 * u; zr(g, sx - 9 * u, Y - 24 * u + ay * 0.4, 18 * u, 34 * u, edge); zr(g, sx - 6 * u, Y - 21 * u + ay * 0.4, 12 * u, 28 * u, st2); zr(g, sx - 13 * u, Y + 10 * u + ay, 26 * u, 20 * u, edge); zr(g, sx - 10 * u, Y + 13 * u + ay, 20 * u, 14 * u, st); }
          if (z.hp <= z.max * 0.5) { zline(g, X - 30 * u, Y - 20 * u, X - 6 * u, Y + 4 * u, '#ffd84a', 3); zline(g, X - 6 * u, Y + 4 * u, X + 22 * u, Y - 16 * u, '#ff8a1a', 3); zline(g, X + 4 * u, Y + 6 * u, X + 12 * u, Y + 22 * u, '#ffd84a', 3); zline(g, X - 8 * u, Y - 41 * u, X + 2 * u, Y - 26 * u, '#ff8a1a', 3); }
          break;
        }
      }
      zbar(g, z);
    }
    // stuck in a vine: your cursor shows it
    if (gt < vineSlowUntil) { g.strokeStyle = '#7ad0ff'; g.lineWidth = 3; g.beginPath(); g.ellipse(anchorX, anchorY, 14, 14, 0, 0, Math.PI * 2); g.stroke(); }
    g.restore();
  };
  /** shields: a cyan pixel ring whose length is the shield left; flashes when hit */
  const drawShields = (g: CanvasRenderingContext2D) => {
    const now = gt;
    for (const l of logos) {
      if (l.sh <= 0 || l.eye) continue;
      const { x, y } = l.body.position, R = Math.max(l.w, l.h) * 0.62 + 4;
      const f = l.sh / l.shMax, hit = now - l.shHit < 120;
      g.strokeStyle = hit ? '#ffffff' : 'rgba(90,220,255,0.9)'; g.lineWidth = hit ? 4 : 3;
      g.setLineDash([5, 3]);
      g.beginPath(); g.arc(x, y, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f); g.stroke();
      g.setLineDash([]);
      g.strokeStyle = 'rgba(90,220,255,0.18)'; g.lineWidth = 1;
      g.beginPath(); g.arc(x, y, R + 3, 0, Math.PI * 2); g.stroke();
    }
  };

  /* ======================================================= level 100: the abyss */
  const startAbyss = () => {
    if (abyss || over) return;
    // the field is cleared (nothing scored), every pending reward is dropped
    for (const l of logos.slice()) kill(l, false, false);
    if (boss) endBoss(false, true);
    if (pu) { pu.resolved = true; unlockSpin(pu); pu = null; }
    chests = []; itemQueue = []; picks = []; shocks = []; eyelings = [];
    hostile.clear();
    // a clean slate: nothing from the normal game carries in (shots, XP orbs, mines, boon bolts …)
    arsenal.clearField(); bolts = []; turret = null; holes = [];
    if (portal) portal = null;
    nextPortalAt = gt + 25000 + Math.random() * 15000; abyssWon.clear(); abyssScore = 0; nextShieldAt = 0; shieldDrop = null;
    overflowEnd = null;
    choosing = false; el.levelup.hidden = true; root.classList.remove('is-choosing');
    abyss = { start: gt, fightAt: gt + ABYSS_INTRO + 600, nextAt: [0, 0, 0], eld: createEldritch(), offX: 0, offY: 0, hurtFlash: 0, minions: [], nextSwap: 0, minionKind: null, swaps: 0, restUntil: 0, finale: 0, hearts: [], nextHeart: 0 };
    zoomOX = width / 2; zoomOY = 0;
    root.classList.add('is-abyss');
    for (const e of biomeEls()) e.style.opacity = '0'; biomeWave = null; megaFx = [];
    el.abyss.hidden = false;
    el.toasts.textContent = ''; // no "click to explode" here
    playAbyss(); shake(); music.play('abyss');
    banner('LEVEL 100', 'THE ABYSS', 'is-mega');
    window.setTimeout(() => { if (abyss && running) toast('NO WEAPONS · SURVIVE', 'is-bad'); }, 1600);
  };
  /** the abomination's parts on screen */
  const abyssGeo = () => {
    // enormous: it fills the top of the screen, tentacles running off the top edge
    const sc = Math.min(width * 0.98 / ELD_W, height * 0.66 / ELD_H);
    const k = abyss ? clamp((gt - abyss.start) / ABYSS_INTRO, 0, 1) : 1;
    const ease = 1 - (1 - k) ** 3;
    const x0 = width / 2 - (ELD_W * sc) / 2, y0 = -sc * 9;
    const P = (gx: number, gy: number) => ({ x: x0 + gx * sc, y: y0 + gy * sc });
    return { sc, x0, y0, P, ease };
  };
  /** one attack pattern; returns how long it keeps that layer busy (ms) */
  const abyssPattern = (layer: number, T: number): number => {
    const A = abyss!;
    const I = 1 + T / 45; // intensity grows steadily
    const { P } = abyssGeo();
    const eye = P(A.eld.eye.x, A.eld.eye.y);
    const maw = P(A.eld.mawBottom.x, A.eld.mawBottom.y);
    const toP = Math.atan2(anchorY - eye.y, anchorX - eye.x);
    const id = run;
    const later = (ms: number, f: () => void) => after(ms, () => { if (id === run && abyss === A) f(); }, A);
    const pool = layer === 0 ? ['spiral', 'sweep', 'lasers', 'eyebeam', 'inward', 'giant', 'eyespin', 'rings', 'bombs', 'aimed', 'cross'] : layer === 1 ? ['inward', 'sweep', 'lasers', 'eyespin', 'bombs', 'aimed', 'rings'] : ['bombs', 'sweep', 'lasers', 'inward', 'spiral'];
    const kind = pool[Math.floor(Math.random() * Math.min(pool.length, 3 + Math.floor(T / 20)))];
    const sp = Math.min(300, 150 + 18 * I);
    switch (kind) {
      case 'spiral': {
        const arms = Math.min(6, 2 + Math.floor(I)), steps = 26, dir = Math.random() < 0.5 ? 1 : -1, off = Math.random() * 6;
        for (let k = 0; k < steps; k++) later(k * 95, () => { const e = P(A.eld.eye.x, A.eld.eye.y); for (let a = 0; a < arms; a++) hostile.shot(e.x, e.y, off + dir * k * 0.2 + (a / arms) * Math.PI * 2, sp * 0.85, { c: H_PINK, r: 5, sk: 'gem' }); });
        return steps * 95 + 600;
      }
      case 'rings': {
        const n = Math.min(44, 16 + Math.round(4 * I));
        for (let k = 0; k < 3; k++) later(k * 420, () => { const e = P(A.eld.eye.x, A.eld.eye.y); hostile.ring(e.x, e.y, n, sp * 0.8, k * (Math.PI / n), { c: k % 2 ? H_RED : H_ORANGE, r: 6, sk: 'ring' }, Math.floor(Math.random() * n), 3); });
        return 3 * 420 + 900;
      }
      case 'inward': {
        // waves of shots flying in from beyond the edges (left, right, bottom) towards the play area
        const waves = Math.min(9, 4 + Math.floor(I)), per = Math.min(22, 7 + Math.round(2.2 * I)), spd = Math.min(250, 130 + 14 * I);
        for (let w = 0; w < waves; w++) later(w * 480, () => {
          for (let k = 0; k < per; k++) {
            const edge = Math.random(), m = 30;
            const sx = edge < 0.38 ? -m : edge < 0.76 ? width + m : 40 + Math.random() * (width - 80);
            const sy = edge < 0.76 ? height * 0.35 + Math.random() * height * 0.65 : height + m;
            // aimed at a random spot in the lower play area (a few at the player)
            const tx = k % 6 === 0 ? anchorX : 60 + Math.random() * (width - 120), ty = k % 6 === 0 ? anchorY : height * 0.45 + Math.random() * height * 0.5;
            hostile.shot(sx, sy, Math.atan2(ty - sy, tx - sx), spd * (0.85 + Math.random() * 0.3), { c: w % 2 ? H_ORANGE : H_PINK, r: 5, life: 14, sk: 'dart' });
          }
        });
        return waves * 480 + 1000;
      }
      case 'lasers': {
        // lasers cutting straight across the screen at random: 4–7 at first, more the longer you last
        const n = Math.min(16, 4 + Math.floor(Math.random() * 4) + Math.floor(T / 25)), warn = Math.max(0.8, 1.2 - 0.015 * T);
        for (let k = 0; k < n; k++) later(k * 90, () => {
          const px = 40 + Math.random() * (width - 80), py = height * 0.3 + Math.random() * height * 0.68, a = Math.random() * Math.PI;
          hostile.laser({ x: px - Math.cos(a) * 3000, y: py - Math.sin(a) * 3000, a, len: 6000, warn, dur: 0.5, w: 12, c: k % 2 ? H_VIOLET : H_RED });
        });
        return n * 90 + warn * 1000 + 900;
      }
      case 'sweep': {
        // beams that come in from off screen and travel across the whole length of it
        // a beam that slides across part of the screen; the strip it will sweep is shaded first
        const n = Math.min(6, 2 + Math.floor(T / 40)), dur = Math.max(0.9, 1.3 - T * 0.002), warn = 1.0;
        for (let k = 0; k < n; k++) later(k * 650, () => {
          // half are upright beams sliding sideways, half lie flat and slide up or down; each covers 10 % of the screen
          const vertical = Math.random() < 0.5, fwd = Math.random() < 0.5 ? 1 : -1, t0 = gt;
          const full = vertical ? width : height, span = full * 0.1;
          const from = fwd > 0 ? Math.random() * (full - span) : span + Math.random() * (full - span);
          const pos = () => { const u = clamp(((gt - t0) / 1000 - warn) / dur, 0, 1); const v = from + fwd * span * u; return vertical ? { x: v, y: -40 } : { x: -40, y: v }; };
          const lo = Math.min(from, from + fwd * span);
          const zone = vertical ? { x: lo, y: 0, w: span, h: height } : { x: 0, y: lo, w: width, h: span };
          hostile.laser({ ...pos(), a: vertical ? Math.PI / 2 : 0, len: 4000, warn, dur, w: 22, c: k % 2 ? H_VIOLET : H_RED, follow: pos, zone });
        });
        return n * 650 + (warn + dur) * 1000 + 300;
      }
      case 'eyebeam': {
        // the eye: a wide static beam at where you are now (it does not follow)
        const e = () => P(A.eld.eye.x, A.eld.eye.y);
        hostile.laser({ x: eye.x, y: eye.y, a: toP, track: false, warn: 1.0, dur: 0.9, w: Math.min(90, 46 + T), c: H_RED, follow: e });
        return 2600;
      }
      case 'eyespin': {
        // the eye: a beam that sweeps round through a wide arc (the shaded wedge shows where)
        const e = () => P(A.eld.eye.x, A.eld.eye.y), dir = Math.random() < 0.5 ? -1 : 1;
        hostile.laser({ x: eye.x, y: eye.y, a: toP - dir * 1.1, spin: dir * 0.85, warn: 1.2, dur: 2.6, w: Math.min(56, 30 + T * 0.4), c: H_RED, follow: e });
        return 4400;
      }
      case 'giant': {
        // the eye's giant beam: it tracks you through a long warning, locks, then burns for over a second
        const e = () => P(A.eld.eye.x, A.eld.eye.y);
        hostile.laser({ x: eye.x, y: eye.y, a: toP, track: true, lock: 0.45, warn: Math.max(1.0, 1.5 - 0.01 * T), dur: 1.25, w: Math.min(110, 60 + 2 * T), c: H_RED, follow: e });
        return 3200;
      }
      case 'bombs': {
        const n = Math.min(10, 3 + Math.floor(I * 1.5)), warn = Math.max(0.85, 1.3 - 0.04 * I);
        hostile.bomb(anchorX, anchorY, 72, warn);
        for (let i = 1; i < n; i++) hostile.bomb(40 + Math.random() * (width - 80), height * 0.42 + Math.random() * (height * 0.55), 60 + Math.random() * 20, warn + i * 0.07, H_ORANGE);
        return warn * 1000 + n * 70 + 700;
      }
      case 'aimed': {
        const volleys = Math.min(7, 3 + Math.floor(I)), n = Math.min(11, 5 + Math.floor(I));
        for (let k = 0; k < volleys; k++) later(k * 300, () => { const e = P(A.eld.eye.x, A.eld.eye.y); hostile.fan(e.x, e.y, Math.atan2(anchorY - e.y, anchorX - e.x), n, 0.9, sp, { c: H_RED, r: 5, sk: 'dart' }); });
        return volleys * 300 + 800;
      }
      default: { // 'cross': the eye's tracking laser plus two from the jaws
        hostile.laser({ x: eye.x, y: eye.y, a: toP, track: true, lock: 0.35, warn: Math.max(0.8, 1.15 - 0.03 * I), dur: 0.55, w: 22, c: H_RED, follow: () => P(A.eld.eye.x, A.eld.eye.y) });
        const jl = P(30, A.eld.bottom), jr = P(66, A.eld.bottom);
        hostile.laser({ x: jl.x, y: jl.y, a: Math.atan2(anchorY - jl.y, anchorX - jl.x) - 0.35, warn: 1.1, dur: 0.5, w: 12, c: H_ORANGE });
        hostile.laser({ x: jr.x, y: jr.y, a: Math.atan2(anchorY - jr.y, anchorX - jr.x) + 0.35, warn: 1.1, dur: 0.5, w: 12, c: H_ORANGE });
        return 1900;
      }
    }
  };
  /** two eye minions leap out of the abomination (left and right), pop up to size and attack */
  const MINION_JUMP = 700, MINION_POP = 650, MINION_BURN = 1400;
  const spawnMinions = (A: Abyss, kind: 'watcher' | 'seer') => {
    A.minionKind = kind;
    for (const side of [-1, 1] as const) {
      A.minions.push({
        kind, side, born: gt, leaving: 0, atkAt: gt + MINION_JUMP + MINION_POP + 600 + (side > 0 ? 700 : 0), volleys: 0, nextVolley: 0,
        lid: 0, blinkAt: gt + 2000, clock: 0, rot: Math.random() * 6, x: 0, y: 0, scale: 0.3,
        R: Math.round(Math.min(width, height) * (kind === 'watcher' ? 0.075 : 0.06)),
        paint: kind === 'watcher' ? createWatcherPainter() : createSeerPainter(),
        burnAt: 0, from: null, fromKind: kind, fromR: 0, burner: createBurner(),
      });
    }
    playBossSpawn();
    toast(kind === 'watcher' ? 'WATCHERS EMERGE' : 'SEERS EMERGE', 'is-boss');
  };
  const stepMinions = (A: Abyss, T: number, dt: number) => {
    // after a minute the first pair; every 30 s they swap (watchers ⇄ seers)
    // waves: a pair leaps out, transforms twice (watchers ⇄ seers), then burns up; 30 s of breathing room, again
    if (!A.minionKind && T >= 60 && gt >= A.restUntil && !A.minions.length) { spawnMinions(A, 'watcher'); A.swaps = 0; A.nextSwap = gt + 22000; }
    if (A.minionKind && gt >= A.nextSwap && A.swaps >= 2) {
      for (const m of A.minions) { m.from = m.paint; m.fromKind = m.kind; m.fromR = m.R; m.burnAt = gt; m.dying = true; }
      A.minionKind = null; A.restUntil = gt + 30000;
      playNuke(); toast('THEY BURN UP · BREATHE', 'is-good');
    }
    if (A.minionKind && gt >= A.nextSwap) {
      A.swaps++;
      // the swap: each one's skin burns away from the bottom up, revealing the other kind beneath
      const next = A.minionKind === 'watcher' ? 'seer' : 'watcher';
      A.minionKind = next;
      for (const m of A.minions) {
        m.from = m.paint; m.fromKind = m.kind; m.fromR = m.R;
        m.kind = next;
        m.paint = next === 'watcher' ? createWatcherPainter() : createSeerPainter();
        m.R = Math.round(Math.min(width, height) * (next === 'watcher' ? 0.075 : 0.06));
        m.burnAt = gt; m.volleys = 0; m.atkAt = gt + MINION_BURN + 700 + (m.side > 0 ? 600 : 0);
      }
      playNuke();
      toast(next === 'watcher' ? 'THE SEERS BURN · WATCHERS' : 'THE WATCHERS BURN · SEERS', 'is-boss');
      A.nextSwap = gt + 22000;
    }
    const { P } = abyssGeo();
    const eye = P(A.eld.eye.x, A.eld.eye.y);
    const I = 1 + T / 45;
    for (let i = A.minions.length - 1; i >= 0; i--) {
      const m = A.minions[i];
      m.clock += dt / 1000;
      const home = { x: width / 2 + m.side * width * 0.36, y: Math.min(height * 0.46, eye.y + height * 0.2) + Math.sin(m.clock * 1.6 + m.side) * 10 };
      if (m.leaving) {
        // jump back into the eye, shrinking
        const k = clamp((gt - m.leaving) / 600, 0, 1);
        m.x = lerp(home.x, eye.x, k); m.y = lerp(home.y, eye.y, k) - Math.sin(k * Math.PI) * 90; m.scale = 1 - 0.8 * k;
        if (k >= 1) A.minions.splice(i, 1);
        continue;
      }
      const age = gt - m.born;
      if (age < MINION_JUMP) {
        // a hop out of the eye along an arc, small
        const k = age / MINION_JUMP;
        m.x = lerp(eye.x, home.x, k); m.y = lerp(eye.y, home.y, k) - Math.sin(k * Math.PI) * 140; m.scale = 0.3;
      } else {
        // then it pops up to size with a springy overshoot
        const k = clamp((age - MINION_JUMP) / MINION_POP, 0, 1);
        m.scale = k < 1 ? 0.3 + 0.7 * (1 - Math.cos(k * Math.PI * 3.2) * Math.exp(-k * 4.2)) : 1;
        m.x = home.x; m.y = home.y;
      }
      if (m.kind === 'watcher') m.rot += (m.clock % (WATCH_ROT + WATCH_STILL)) < WATCH_ROT ? 0.55 * dt / 1000 : 0;
      else { if (gt >= m.blinkAt) { m.lid = 1; m.blinkAt = gt + 1800 + Math.random() * 2500; } m.lid = Math.max(0, m.lid - 5 * dt / 1000); }
      if (age < MINION_JUMP + MINION_POP) continue;
      if (m.from && gt - m.burnAt < MINION_BURN) continue; // busy burning
      // attacks: watchers fire three rings, seers an aimed laser
      if (m.kind === 'watcher') {
        if (gt >= m.atkAt && !m.volleys) { m.volleys = 3; m.nextVolley = gt; }
        if (m.volleys && gt >= m.nextVolley) {
          const n = Math.min(26, 12 + Math.floor(2 * I));
          hostile.ring(m.x, m.y, n, Math.min(240, 130 + 15 * I), (3 - m.volleys) * (Math.PI / n), { r: 5, c: m.volleys % 2 ? H_RED : H_PINK, sk: 'star' }, Math.floor(Math.random() * n), 3);
          m.volleys--; m.nextVolley = gt + 420;
          if (!m.volleys) m.atkAt = gt + Math.max(2600, 4600 - 20 * T);
        }
      } else if (gt >= m.atkAt) {
        hostile.laser({ x: m.x, y: m.y, a: Math.atan2(anchorY - m.y, anchorX - m.x), track: true, lock: 0.35, warn: Math.max(0.8, 1.1 - 0.004 * T), dur: 0.45, w: 16, c: H_RED, follow: () => ({ x: m.x, y: m.y }) });
        m.atkAt = gt + Math.max(2200, 3600 - 15 * T);
      }
    }
  };
  const blankCv = document.createElement('canvas'); blankCv.width = blankCv.height = WATCHER_N;
  const drawMinions = (g: CanvasRenderingContext2D, A: Abyss) => {
    for (const m of A.minions) {
      const lx = clamp((anchorX - m.x) / 300, -1, 1), ly = clamp((anchorY - m.y) / 300, -1, 1);
      if (m.kind === 'watcher') (m.paint as ReturnType<typeof createWatcherPainter>).paint(m.rot, (m.clock % (WATCH_ROT + WATCH_STILL)) >= WATCH_ROT, m.clock, 0, lx, ly);
      else (m.paint as ReturnType<typeof createSeerPainter>).paint(m.lid, lx, ly, 0, gt < m.atkAt && m.atkAt - gt < 1100 ? 1 : 0);
      let cv: HTMLCanvasElement = m.paint.canvas;
      let R = m.R;
      if (m.from) {
        const p = (gt - m.burnAt) / MINION_BURN;
        if (p >= 1) { m.from = null; if (m.dying) continue; }
        else {
          // the old picture keeps its own size inside the bigger grid, so the sphere doesn't jump
          if (m.fromKind === 'watcher') (m.from as ReturnType<typeof createWatcherPainter>).paint(m.rot, false, m.clock, 0, lx, ly);
          else (m.from as ReturnType<typeof createSeerPainter>).paint(0, lx, ly, 0, 0);
          const big = Math.max(m.R, m.fromR), small = Math.min(m.R, m.fromR);
          m.burner.paint(m.from.canvas, m.dying ? blankCv : m.paint.canvas, p, gt / 1000);
          cv = m.burner.canvas;
          void small;
          R = big; // drawn at the bigger size; each picture keeps its own scale inside the grid
          // embers and heat round it
          if (Math.random() < 0.5) particles.push({ x: m.x + (Math.random() - 0.5) * big * 1.6, y: m.y + big * (0.8 - p * 1.6), vx: (Math.random() - 0.5) * 0.4, vy: -1 - Math.random(), life: 0.5, max: 0.5, size: 1.2, color: [255, 150, 40], glow: true });
        }
      }
      const D = Math.round(R * 2 * m.scale);
      // squash & stretch while it flies
      const fly = gt - m.born < MINION_JUMP || m.leaving;
      const sx = fly ? 0.85 : 1, sy = fly ? 1.2 : 1;
      g.save(); g.imageSmoothingEnabled = false;
      g.drawImage(cv, Math.round(m.x - (D * sx) / 2), Math.round(m.y - (D * sy) / 2), Math.round(D * sx), Math.round(D * sy));
      g.restore();
    }
  };
  const FINALE_AT = 300; // s of survival
  const FIN_BURN = 2400, FIN_MOVE = 2000;
  /** the finale: the eye floats to the centre and fires an ever faster, ever thicker flood */
  let finRot = 0, finNext = 0;
  const stepFinale = (A: Abyss, dt: number) => {
    const age = gt - A.finale;
    for (let i = A.minions.length - 1; i >= 0; i--) if (A.minions[i].dying && gt - A.minions[i].burnAt > MINION_BURN) A.minions.splice(i, 1);
    if (age < FIN_BURN + FIN_MOVE) return;
    const k = (age - FIN_BURN - FIN_MOVE) / 1000; // seconds of flood
    const c = finaleEye();
    finRot += dt / 1000 * (0.9 + k * 0.08);
    if (gt < finNext) return;
    // every ~120 ms (and faster): a spiral burst; speed climbs without a ceiling
    const arms = Math.min(48, 10 + Math.floor(k * 1.2));
    const sp = 120 + 26 * k;
    for (let a = 0; a < arms; a++) hostile.shot(c.x, c.y, finRot * (a % 2 ? -1 : 1) + (a / arms) * Math.PI * 2, sp, { c: a % 3 === 0 ? H_PINK : a % 3 === 1 ? H_RED : H_ORANGE, r: 5, life: 8, sk: 'gem' });
    finNext = gt + Math.max(45, 140 - k * 4);
  };
  /** where the eye is during the finale (head position → centre) */
  const finaleEye = () => {
    const A = abyss!;
    const { P } = abyssGeo();
    const from = P(A.eld.eye.x, A.eld.eye.y), to = { x: width / 2, y: height / 2 };
    const k = clamp((gt - A.finale - FIN_BURN) / FIN_MOVE, 0, 1), e = k * k * (3 - 2 * k);
    return { x: lerp(from.x, to.x, e), y: lerp(from.y, to.y, e), k: e };
  };
  /** a heart every 25–35 s falls slowly from the top; touching it heals one life */
  const stepHearts = (A: Abyss, dt: number) => {
    if (!A.nextHeart) A.nextHeart = gt + 20000;
    if (gt >= A.nextHeart) {
      A.hearts.push({ x: 60 + Math.random() * (width - 120), y: -30, vy: 70 + Math.random() * 30, sway: Math.random() * 6 });
      A.nextHeart = gt + 25000 + Math.random() * 10000;
    }
    const s = dt / 1000;
    for (let i = A.hearts.length - 1; i >= 0; i--) {
      const h = A.hearts[i];
      h.y += h.vy * s; h.sway += s * 2;
      const x = h.x + Math.sin(h.sway) * 30;
      if (Math.hypot(anchorX - x, anchorY - h.y) < 30) {
        A.hearts.splice(i, 1);
        burst(x, h.y, 70, LIFE_C, 30);
        if (lives < stats.maxLives) { lives++; showLives(); playLifeGain(); flash('is-heal'); toast('+1 LIFE', 'is-good'); }
        else { playPickup(); toast('LIVES FULL', ''); }
        continue;
      }
      if (h.y > height + 40) A.hearts.splice(i, 1);
    }
  };
  const drawHearts = (g: CanvasRenderingContext2D, A: Abyss) => {
    const px = 4, pulse = 0.5 + 0.5 * Math.sin(gt / 150);
    for (const h of A.hearts) {
      const x = h.x + Math.sin(h.sway) * 30;
      g.fillStyle = `rgba(255,70,100,${0.18 + 0.12 * pulse})`;
      g.beginPath(); g.arc(x, h.y, 26, 0, Math.PI * 2); g.fill();
      PIXEL_HEART.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (row[i] === 'X') { g.fillStyle = j < 2 && i < 3 ? '#ffb0c0' : '#ff3d5c'; g.fillRect(Math.round(x - 3.5 * px + i * px), Math.round(h.y - 3.5 * px + j * px), px, px); } });
    }
  };
  const stepAbyss = (dt: number) => {
    const A = abyss;
    if (!A) return;
    A.hurtFlash = Math.max(0, A.hurtFlash - dt / 600);
    if (gt < A.fightAt) return;
    const T = (gt - A.fightAt) / 1000;
    // surviving pays: the score ticks up the whole time, faster the longer you last
    abyssScore += (dt / 1000) * (20 + T * 1.5);
    if (abyssScore >= 1) { const n = Math.floor(abyssScore); abyssScore -= n; score += n; }
    if (T >= FINALE_AT && !A.finale) {
      // five minutes: the screen clears, the minions and the head burn away, the eye comes down
      A.finale = gt;
      root.classList.add('is-finale');
      hostile.clear();
      for (const m of A.minions) { m.from = m.paint; m.fromKind = m.kind; m.fromR = m.R; m.burnAt = gt; m.dying = true; }
      playNuke(); shake(); flash('is-hurt');
      toast('IT WILL NOT DIE · NEITHER WILL IT STOP', 'is-boss');
    }
    if (A.finale) { A.hearts = []; stepFinale(A, dt); return; }
    stepMinions(A, T, dt);
    stepHearts(A, dt);
    // layers join in as it goes on: a second stream after 40 s, a third after 100 s
    const layers = T > 100 ? 3 : T > 40 ? 2 : 1;
    for (let k = 0; k < layers; k++) {
      if (gt < A.nextAt[k]) continue;
      const busy = abyssPattern(k, T);
      const rest = Math.max(250, (k ? 2600 : 1300) - T * 9);
      A.nextAt[k] = gt + busy * (k ? 1 : Math.max(0.55, 1 - T / 260)) + rest;
    }
    if (A.finale) return;
    // touching the abomination itself hurts
    const { P } = abyssGeo();
    const bot = P(48, A.eld.bottom);
    if (anchorY < bot.y - 6 && Math.abs(anchorX - width / 2) < (68 / 2) * abyssGeo().sc) hurt('THE ABYSS');
  };
  /* the finale's violet sky, dissolving in square by square */
  const VIOLET_CELL = 14;
  const violetBg = document.createElement('canvas'), violetMix = document.createElement('canvas'), violetMask = document.createElement('canvas');
  let violetNoise: Float32Array | null = null;
  const drawViolet = (g: CanvasRenderingContext2D, k: number) => {
    if (k <= 0) return;
    if (violetBg.width !== width || violetBg.height !== height) {
      violetBg.width = violetMix.width = width; violetBg.height = violetMix.height = height;
      const vg = violetBg.getContext('2d')!;
      const grd = vg.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, Math.hypot(width, height) * 0.6);
      grd.addColorStop(0, '#3a0a66'); grd.addColorStop(0.55, '#14032a'); grd.addColorStop(1, '#05010d');
      vg.fillStyle = grd; vg.fillRect(0, 0, width, height);
      violetMask.width = Math.ceil(width / VIOLET_CELL); violetMask.height = Math.ceil(height / VIOLET_CELL);
      violetNoise = Float32Array.from({ length: violetMask.width * violetMask.height }, () => Math.random());
    }
    if (k >= 1) { g.drawImage(violetBg, 0, 0); return; }
    const mg = violetMask.getContext('2d')!, img = mg.createImageData(violetMask.width, violetMask.height);
    for (let i = 0; i < violetNoise!.length; i++) if (violetNoise![i] < k) img.data[i * 4 + 3] = 255;
    mg.putImageData(img, 0, 0);
    const xg = violetMix.getContext('2d')!;
    xg.globalCompositeOperation = 'source-over';
    xg.clearRect(0, 0, width, height);
    xg.drawImage(violetBg, 0, 0);
    xg.globalCompositeOperation = 'destination-in';
    xg.imageSmoothingEnabled = false;
    xg.drawImage(violetMask, 0, 0, violetMask.width * VIOLET_CELL, violetMask.height * VIOLET_CELL);
    xg.globalCompositeOperation = 'source-over';
    g.drawImage(violetMix, 0, 0);
  };
  const drawAbyss = (g: CanvasRenderingContext2D) => {
    const A = abyss;
    if (!A) return;
    if (A.finale) drawViolet(g, clamp((gt - A.finale - FIN_BURN * 0.5) / 1500, 0, 1));
    const geo = abyssGeo();
    const T = Math.max(0, (gt - A.fightAt) / 1000);
    const t = (gt - A.start) / 1000;
    const burn = A.finale ? clamp((gt - A.finale) / FIN_BURN, 0, 1) : 0;
    const violet = A.finale ? clamp((gt - A.finale - FIN_BURN * 0.5) / 1500, 0, 1) : 0; // the finale turns purple
    // the intro: darkness; at 0.5 s the eye opens (1 s); from 1.6 s the body emerges from the shadow (2.4 s)
    const lid = t < 0.5 ? 1 : clamp(1 - (t - 0.5) / 1.0, 0, 1) ** 2;
    const shade = clamp(1 - (t - 1.6) / 2.4, 0, 1);
    A.eld.paint(t, 0.5 + 0.5 * Math.sin(t * 1.3), A.finale ? 1 : clamp(T / 150, 0, 1), burn, violet, lid, shade);
    g.save();
    // a red pulse in the dark behind it
    const grd = g.createRadialGradient(width / 2, geo.y0 + ELD_H * geo.sc * 0.45, 10, width / 2, geo.y0 + ELD_H * geo.sc * 0.45, ELD_W * geo.sc * 0.7);
    const glowC = A.finale ? '150,60,255' : '255,40,40';
    grd.addColorStop(0, `rgba(${glowC},${0.16 + 0.06 * Math.sin(t * 2)})`); grd.addColorStop(1, `rgba(${glowC},0)`);
    g.fillStyle = grd; g.fillRect(0, 0, width, height);
    // darkness over the arena while it wakes; the eye glows through it
    if (shade > 0) {
      g.fillStyle = `rgba(0,0,0,${0.92 * shade})`; g.fillRect(0, 0, width, height);
      const e = geo.P(A.eld.eye.x, A.eld.eye.y), r = A.eld.eye.r * geo.sc;
      const eg = g.createRadialGradient(e.x, e.y, r * 0.5, e.x, e.y, r * 4);
      eg.addColorStop(0, `rgba(255,40,60,${0.35 * (1 - lid)})`); eg.addColorStop(1, 'rgba(255,40,60,0)');
      g.fillStyle = eg; g.fillRect(e.x - r * 4, e.y - r * 4, r * 8, r * 8);
    }
    g.imageSmoothingEnabled = false;
    // finale: the whole picture slides so the eye ends up in the middle of the screen
    let ox = 0, oy = 0;
    if (A.finale) { const e0 = geo.P(A.eld.eye.x, A.eld.eye.y), e1 = finaleEye(); ox = e1.x - e0.x; oy = e1.y - e0.y; }
    g.drawImage(A.eld.canvas, Math.round(geo.x0 + ox), Math.round(geo.y0 + oy), Math.round(ELD_W * geo.sc), Math.round(ELD_H * geo.sc));
    g.restore();
    drawMinions(g, A);
    drawHearts(g, A);
    if (A.hurtFlash > 0) { g.fillStyle = `rgba(255,30,40,${0.25 * A.hurtFlash})`; g.fillRect(0, 0, width, height); }
    // intro: point the player to the bottom
    if (gt < A.fightAt) {
      g.font = '10px "Press Start 2P", monospace'; g.textAlign = 'center'; g.fillStyle = `rgba(255,255,255,${0.5 + 0.5 * Math.sin(gt / 120)})`;
      g.fillText('STAY LOW · DODGE EVERYTHING', width / 2, height - 60);
    }
  };
  /** the cursor offset that carries the player to the bottom during the reveal, then fades as you move */
  const abyssOffset = (x: number, y: number) => {
    const A = abyss;
    if (!A) return { dx: 0, dy: 0 };
    const k = clamp((gt - A.start) / ABYSS_INTRO, 0, 1);
    if (k < 1) {
      const e = k * k * (3 - 2 * k);
      const tx = width / 2, ty = height * 0.86;
      A.offX = (tx - x) * e; A.offY = (ty - y) * e;
    }
    return { dx: A.offX, dy: A.offY };
  };

  /* ============================================================= step */
  // poison ticks, aftershocks, regeneration, the rage combo running out
  const stepEffects = () => {
    if (gt >= poisonTick) {
      poisonTick = gt + 250;
      const all = boss ? [...logos, ...bossAll()] : logos;
      for (const L of all) {
        if (!L.poisonUntil) continue;
        if (gt > L.poisonUntil) { L.poisonUntil = 0; L.poisonDps = 0; L.el.classList.remove('is-poisoned'); continue; }
        hitHP(L, L.poisonDps * 0.25);
      }
    }
    for (let i = shocks.length - 1; i >= 0; i--) {
      const k = shocks[i];
      if (gt < k.at) continue;
      shocks.splice(i, 1);
      blastAt(k.x, k.y, k.r, k.dmg, k.color, 0.6, true);
    }
    if (stats.regen && lives < stats.maxLives) {
      if (!regenAt) regenAt = gt + stats.regen * 1000;
      else if (gt >= regenAt) { regenAt = 0; gainLife(); }
    } else regenAt = 0;
    if (combo && gt >= comboUntil) { if (combo >= 5) playComboLost(); combo = 0; }
  };
  const confine = () => {
    const all = boss ? [...logos, boss.logo] : logos;
    for (const l of all) {
      const { body } = l;
      if (l.tur || l.zf) continue; // turrets are static; zone enemies move themselves
      const r = Math.max(l.w, l.h) / 2;
      let { x: vx, y: vy } = body.velocity;
      let sp = Math.hypot(vx, vy);
      // frost: slowed logos are held to a fraction of their cruise speed
      const cruise = l.cruise * stats.enemySpeed; // Time Warp / Frost Charm
      const cap = l.slowUntil > gt ? Math.max(0.3, cruise * (1 - l.slow) * 1.5) : MAX_SPEED;
      if (sp > cap) { vx = (vx / sp) * cap; vy = (vy / sp) * cap; sp = cap; Body.setVelocity(body, { x: vx, y: vy }); }
      // keep floating: anything slower than its cruise speed is eased back up (orbiters steer themselves)
      if (sp < cruise && !l.orb) {
        if (sp < 0.05) { const a = Math.random() * Math.PI * 2; vx = Math.cos(a) * 0.1; vy = Math.sin(a) * 0.1; sp = 0.1; }
        const k = lerp(sp, cruise, 0.04) / sp;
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
    if (abyss) return; // nothing but the abomination
    if (boss?.super) { nextSpawn = gt + spawnGap(); return; } // the super boss fight is just you, him and his minions
    if (gt >= nextSpawn) {
      const n = batchNow();
      for (let i = 0; i < n; i++) spawnOne();
      nextSpawn = gt + spawnGap();
    }
    // never let the arena go quiet
    if (logos.length < floorPop()) spawnOne();
    // for 10 s after a boss falls, score doesn't count towards the next one (no back-to-back bosses)
    if (gt < bossCalmUntil) nextBossAt += score - calmScore;
    calmScore = score;
    if (!boss && gt >= bossCalmUntil && score >= nextBossAt) spawnBoss();
    if (!warden && plvl >= RULES.WARDEN_LEVEL && gt >= nextWardenAt && logos.length < RULES.HARD_CAP) spawnWarden();
  };
  const stepTimers = () => {
    // boss clock
    if (boss) {
      const left = Math.ceil((boss.end - gt) / 1000);
      if (left <= 5 && left !== boss.lastTick) { boss.lastTick = left; playAlarm(); }
      if (gt >= boss.end) endBoss(false);
    }
    if (abyss) return;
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
    if (!open || paused || choosing || boonOpen) return;
    const dt = Math.min(now - last, 1000 / 30);
    last = now;
    // a portal challenge: the main game stays frozen exactly as it was (nothing below runs)
    if (pmode) { stepPortalMode(dt); raf = requestAnimationFrame(tick); return; }
    if (running) {
      const step = Math.min(dt, 1000 / 60);
      gt += dt;
      const t0 = performance.now();
      Engine.update(engine, step);
      const t1 = performance.now();
      updateAnchor();
      // cursor speed (Slipstream, Sentinel)
      if (lastSpX >= 0 && dt > 0) speedPx = lerp(speedPx, Math.hypot(anchorX - lastSpX, anchorY - lastSpY) / (dt / 1000), 0.25);
      lastSpX = anchorX; lastSpY = anchorY;
      stepPUFeedback();
      refreshTargets();
      arsenal.step(dt / 1000);
      if (!abyss) stepChests(dt);
      stepEffects();
      stepLaters();
      stepPortal(dt);
      stepBoons(dt);
      stepBossAttacks();
      stepMega(dt / 1000);
      stepEyes(dt);
      stepZone(dt);
      stepTurrets(dt);
      stepOrbiters(dt);
      stepAbyss(dt);
      stepShieldDrop(dt);
      stepCoins(dt);
      stepBiome(dt);
      if (gt < bulletImmuneUntil) { hostile.step(dt / 1000, anchorX, anchorY, 5); hostile.clearNear(anchorX, anchorY, 34); }
      else if (hostile.step(dt / 1000, anchorX, anchorY, 5)) hurt(abyss ? 'THE ABYSS' : boss ? 'BOSS ATTACK' : 'EYE ATTACK');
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
    if (abyss && gt - abyss.start < ABYSS_INTRO + 200) {
      // the reveal: start close on the eye, pull back to show the whole thing looming at the top
      const k = clamp((gt - abyss.start) / ABYSS_INTRO, 0, 1), e = 1 - (1 - k) ** 3;
      zoomOX = width / 2; zoomOY = 0; zoom = 1.7 - 0.7 * e; applyZoom();
    } else { const target = swarmCenter && running ? 1.3 : 1; if (zoom !== target) { zoom = lerp(zoom, target, 1 - Math.pow(0.9, dt / 16.67)); if (Math.abs(target - zoom) < 0.002) zoom = target; applyZoom(); } }
    const d0 = performance.now();
    drawLow(dt);
    drawTop(dt);
    if (import.meta.env.DEV) prof.draw += performance.now() - d0;
    // after game over keep animating only until the last effects have faded
    if (running || lowDrawn || topDrawn || rings.length || zoom !== 1) raf = requestAnimationFrame(tick);
  };
  const startLoop = () => {
    if (lockUsed) heldAnchor = null; // relative control: the cursor never moved, nothing to restore
    if (heldAnchor && !pmode) {
      const h = heldAnchor;
      heldAnchor = null;
      retX = retY = 0; updateAnchor();
      retX = h.x - anchorX; retY = h.y - anchorY; updateAnchor();
    }
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
  };

  /* ======================================================= lifecycle */
  const clearRun = () => {
    run++;
    if (pu) { pu.resolved = true; unlockSpin(pu); }
    pu = null;
    warden = null;
    chests = [];
    picks = [];
    itemQueue = [];
    shocks = [];
    eyelings = [];
    turret = null;
    abyss = null;
    hostile.clear();
    laters = [];
    endPortalMode(true);
    heldAnchor = null;
    portal = null; nextPortalAt = 0; boons = []; bolts = []; bfx = freshFx(); retX = retY = 0;
    boonOpen = false; if (el.boons) el.boons.hidden = true; updateBoonBar();
    if (el.abyss) el.abyss.hidden = true;
    if (el.banner) el.banner.hidden = true;
    root.classList.remove('is-abyss', 'is-finale');
    root.classList.remove('is-warded', 'is-choosing', 'is-disarmed', 'is-spinning');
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
    levels = {}; plvl = 1; xp = 0; picks = []; rerollsUsed = 0; cards = [];
    inv = []; itemQueue = []; synKnown = {}; recent.clear(); ultDrought = 0;
    hurtUntil = 0; lateAnnounced = false; nextEyeAt = 0; bossAtk = { at: 0, n: 0 };
    resetBiome();
    vines = []; quakes = []; zSeen.clear(); vineSlowUntil = 0;
    coins = 0; purchases = 0; shopOwned.clear(); stock = rollStock(); coinDrops = []; shopOpen = false; if (el.shop) el.shop.hidden = true; updateCoins();
    turret = null; elites = []; eyelings = []; nextEyelingAt = 0; shieldDrop = null; nextShieldAt = 0; bulletImmuneUntil = 0;
    combo = 0; comboUntil = 0; comboShown = -1; comboTierShown = -1; document.documentElement.classList.remove('combo-on', 'combo-rainbow'); reaperCount = 0; regenAt = 0; speedPx = 0; lastSpX = lastSpY = -1; shocks = []; poisonTick = 0;
    chests = []; nextChestAt = RULES.CHEST_FIRST; inPUWas = false; root.classList.remove('is-disarmed');
    shieldReadyAt = 0; secondWindUsed = false; bangReadyAt = 0; nextWardenAt = 0;
    refreshStats();
    arsenal.reset();
    updateOwned();
    updateInv();
    updateAnchor();
    runToken = gameRecord.startRun(); // ask the record server for a one-time run ticket
    bossCount = 0; nextBossAt = bossThreshold(1); bossCalmUntil = 0; calmScore = 0; checkIndex = 1; nextSpawn = 1200; zoom = 1; applyZoom(); root.classList.remove('is-trapped');
    over = false; paused = false; running = true;
    music.play(baseSong()); music.duck(1);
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
    hostile.clear();
    frenzyUntil = 0;
    holes = [];
    choosing = false;
    el.levelup.hidden = true;
    root.classList.remove('is-trapped', 'is-choosing');
    el.boss.hidden = true;
    el.overflow.hidden = true;
    el.frenzy.hidden = true;
    playGameOver();
    music.stop(1.2);
    el.overScore.textContent = String(score).padStart(5, '0');
    el.overTitle.textContent = abyss ? 'CONSUMED' : 'GAME OVER';
    if (abyss) {
      const ms = Math.max(0, gt - abyss.fightAt);
      const newRec = JUMP === null && abyssBest.save(ms); // playtest-link runs never count
      el.overAbyss.hidden = false;
      el.overAbyss.innerHTML = `SURVIVED THE ABYSS <b>${fmtTime(ms)}</b>${newRec ? '<span>NEW BEST!</span>' : `<i>BEST ${fmtTime(abyssBest.get())}</i>`}`;
    } else el.overAbyss.hidden = true;
    el.overStats.textContent = `LV ${plvl} · ${kills} logos · ${bossCount} boss${bossCount === 1 ? '' : 'es'} · ${Math.floor(gt / 60000)}:${String(Math.floor(gt / 1000) % 60).padStart(2, '0')}`;
    // personal best (this browser) always; the world record too when the server is set up
    const prevBest = personalBest.get();
    const newBest = JUMP === null && personalBest.save(score);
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
    if (!token || score <= 0 || JUMP !== null) return;
    const res = await gameRecord.submit(token, { score, ms: Math.round(gt), kills, bosses: bossCount });
    if (id !== run || !res) return;
    if (res.isNew) { el.newRec.hidden = false; playBossDown(); }
    else { el.best.hidden = false; el.best.textContent = `WORLD RECORD ${String(res.record).padStart(5, '0')}`; }
  };

  let pausedAt = 0, escResumeAt = -1e9, resumedAt = -1e9, fsPending = false;
  /** resuming from a click or key is a user gesture: grab the pointer again right away */
  let lockSoon = () => {};
  const pause = () => {
    // a level-up / item / boon screen already holds the game: no pause menu stacked on top of it
    if (!open || paused || over || choosing || boonOpen) return;
    holdAnchor();
    paused = true; pausedAt = performance.now();
    pu?.holds.clear();
    cancelAnimationFrame(raf);
    raf = 0;
    renderBuild();
    el.pause.hidden = false;
    // pausing leaves fullscreen; resuming goes back into it
    if (document.fullscreenElement) exitFs();
  };
  const resume = () => {
    if (!open || !paused || shopOpen) return;
    if (document.hidden) return;
    paused = false;
    el.pause.hidden = true;
    resumedAt = performance.now();
    if (!choosing && !boonOpen) startLoop();
    // back into fullscreen first: entering it drops any pointer lock, so the lock is taken once
    // fullscreen is in (fsChange); without fullscreen, lock right away
    if (enteredFs && !document.fullscreenElement) requestFs();
    else if (lockUsed) lockSoon();
  };

  const requestFs = () => {
    const d = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    try {
      if (fsPending) return;
      if (d.requestFullscreen) { fsPending = true; d.requestFullscreen({ navigationUI: 'hide' }).then(() => { enteredFs = true; fsPending = false; }, () => { fsPending = false; }); }
      else if (d.webkitRequestFullscreen) { d.webkitRequestFullscreen(); enteredFs = true; }
    } catch { /* not supported: the fixed overlay still fills the viewport */ }
  };
  const exitFs = () => {
    const d = document as Document & { webkitExitFullscreen?: () => void; webkitFullscreenElement?: Element };
    if (d.fullscreenElement) d.exitFullscreen().catch(() => {});
    else if (d.webkitFullscreenElement) d.webkitExitFullscreen?.();
  };

  /** playtest links: ?abyss = straight into the abyss (level 100), ?abyss=finale = its 5:00 finale.
      Play Again goes back to the same spot. */
  const JUMP = new URLSearchParams(location.search).get('abyss');
  const jumpFromUrl = () => {
    if (JUMP === null) return;
    plvl = RULES.ABYSS_LEVEL; xp = 0; refreshStats(); checkBiome(); startAbyss();
    if (abyss && JUMP === 'finale') abyss.fightAt = gt - FINALE_AT * 1000; // T = 5:00 on the next frame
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
    setTimeout(() => warmSounds(), 400);
    window.dispatchEvent(new Event('viewchange')); // the card game & other home loops pause
    requestAnimationFrame(() => {
      measure();
      startRun();
      jumpFromUrl();
    });
  };
  const closeGame = () => {
    if (!open) return;
    open = false;
    music.stop(0.3);
    if (locked()) document.exitPointerLock();
    vX = vY = -1; lockUsed = false;
    document.documentElement.classList.remove('combo-on', 'combo-rainbow');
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
    hostile.setSize(w, h);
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
      <div class="survival__biome" aria-hidden="true"></div><div class="survival__biome is-reveal" aria-hidden="true"></div>
      <div class="survival__cam"><div class="survival__stage">
        <canvas class="survival__fx survival__fx--low" aria-hidden="true"></canvas>
        <div class="survival__lens" data-l="0" hidden aria-hidden="true"></div><div class="survival__lens" data-l="1" hidden aria-hidden="true"></div><div class="survival__lens" data-l="2" hidden aria-hidden="true"></div>
        <canvas class="survival__fx survival__fx--top" aria-hidden="true"></canvas>
      </div></div>
      <svg class="survival__defs" width="0" height="0" aria-hidden="true">${[0, 1, 2].map((i) => `<filter id="sv-pinch${i}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feImage result="m" preserveAspectRatio="none"/><feDisplacementMap in="SourceGraphic" in2="m" scale="0" xChannelSelector="R" yChannelSelector="G"/></filter>`).join('')}</svg>
      <canvas class="survival__ch" hidden aria-hidden="true"></canvas>
      <div class="survival__chhud" hidden aria-live="off"><span class="survival__chname"></span><span class="survival__chmain"></span><span class="survival__chsub"></span></div>
      <div class="survival__chintro" hidden role="status">
        <p class="survival__chtitle"></p><p class="survival__chgoal"></p><p class="survival__chdesc"></p>
        <p class="survival__chfine">FAILING COSTS NOTHING · YOUR RUN IS FROZEN UNTIL YOU RETURN</p>
        <p class="survival__chgo"></p>
      </div>
      <div class="survival__veil" aria-hidden="true"></div>
      <div class="survival__xp" aria-hidden="true"><span class="survival__xp-fill"></span></div>
      <div class="survival__hud">
        <div class="survival__left">
          <span class="survival__score" aria-live="polite">00000</span>
          <span class="survival__level"><span class="survival__lvl">LV 1</span> <span class="survival__xp-n">0/12 XP</span></span>
          <span class="survival__bestline"><span class="survival__best-label">BEST</span> <span class="survival__best-n">00000</span></span>
          <span class="survival__record" hidden><span class="survival__record-label">WORLD RECORD</span> <span class="survival__record-n">00000</span></span>
          <span class="survival__buffs"><span class="survival__frenzy" hidden></span></span>
          <span class="survival__boonbar" aria-label="Portal powers"></span>
          <span class="survival__lives" role="img">${[0, 1, 2].map(() => `<span class="survival__heart">${heart}</span>`).join('')}</span>
        </div>
        <div class="survival__boss" hidden>
          <div class="survival__boss-row"><span class="survival__boss-name"><span class="survival__skull">${pixelIcon(PIXEL_SKULL, 14)}</span><span class="survival__boss-label">BOSS</span></span><span class="survival__boss-hp"></span><span class="survival__boss-time">30.0s</span></div>
          <div class="survival__boss-bar"><span class="survival__boss-fill"></span></div>
        </div>
        <div class="survival__combo" hidden aria-live="off"><span class="survival__combo-label">COMBO</span><span class="survival__combo-n">x0</span><span class="survival__combo-bar"><i></i></span></div>
        <div class="survival__right">
          <span class="survival__count"><span class="survival__count-label">LOGOS</span> <span class="survival__count-n">0/50</span></span>
          <button class="survival__btn survival__mute" type="button" aria-label="Mute game sounds">${muteIcons}</button>
          <button class="survival__btn survival__pausebtn" type="button" aria-label="Pause">${pxIcon('pause')}</button>
          <button class="survival__btn survival__exit" type="button" aria-label="Exit survival mode">${pxIcon('close')}</button>
        </div>
      </div>
      <div class="survival__overflow" hidden role="alert">
        <span class="survival__overflow-title">OVERFLOW</span>
        <span class="survival__overflow-time">3.0</span>
        <span class="survival__overflow-count"></span>
      </div>
      <div class="survival__toasts" aria-live="polite"></div>
      <div class="survival__megabanner" aria-live="assertive"></div>
      <div class="survival__owned" aria-label="Your upgrades"></div>
      <div class="survival__inv" role="img" aria-label="Items: none"></div>
      <div class="survival__you" hidden aria-hidden="true"><span>YOU</span></div>
      <button class="survival__shopbtn" type="button" hidden aria-label="Open the shop (B)">${iconSvg('shop', 30)}<span class="survival__coins">0</span><kbd>B</kbd></button>
      <div class="survival__shop" hidden role="dialog" aria-modal="true" aria-label="Shop">
        <div class="survival__shop-panel">
          <div class="survival__shop-awning" aria-hidden="true"></div>
          <div class="survival__shop-head"><span class="survival__shop-name">THE H MART</span><span class="survival__shop-wallet"></span><span class="survival__shop-left"></span></div>
          <div class="survival__shop-body">
            <div class="survival__keeper" aria-hidden="true">
              <div class="survival__keeper-head"><svg class="survival__keeper-h" viewBox="0 0 26 31" shape-rendering="crispEdges" aria-hidden="true"><path fill="#0b0b10" d="M2 0h7v1h-7zM2 1h1v1h-1zM8 1h1v1h-1zM2 2h1v1h-1zM8 2h1v1h-1zM2 3h1v1h-1zM9 3h1v1h-1zM1 4h10v1h-10zM18 4h7v1h-7zM1 5h1v1h-1zM9 5h1v1h-1zM17 5h1v1h-1zM23 5h1v1h-1zM1 6h1v1h-1zM9 6h1v1h-1zM17 6h1v1h-1zM23 6h1v1h-1zM1 7h1v1h-1zM3 7h3v1h-3zM9 7h1v1h-1zM17 7h1v1h-1zM20 7h3v1h-3zM24 7h1v1h-1zM1 8h1v1h-1zM4 8h3v1h-3zM9 8h1v1h-1zM17 8h1v1h-1zM19 8h3v1h-3zM24 8h1v1h-1zM1 9h1v1h-1zM4 9h1v1h-1zM6 9h1v1h-1zM9 9h1v1h-1zM17 9h1v1h-1zM22 9h1v1h-1zM24 9h1v1h-1zM1 10h1v1h-1zM9 10h1v1h-1zM17 10h1v1h-1zM20 10h1v1h-1zM24 10h1v1h-1zM1 11h1v1h-1zM9 11h1v1h-1zM17 11h1v1h-1zM24 11h1v1h-1zM1 12h1v1h-1zM9 12h9v1h-9zM25 12h1v1h-1zM1 13h1v1h-1zM25 13h1v1h-1zM1 14h1v1h-1zM10 14h6v1h-6zM25 14h1v1h-1zM1 15h1v1h-1zM24 15h1v1h-1zM1 16h1v1h-1zM9 16h9v1h-9zM24 16h1v1h-1zM1 17h1v1h-1zM9 17h1v1h-1zM17 17h1v1h-1zM24 17h1v1h-1zM1 18h1v1h-1zM9 18h1v1h-1zM17 18h1v1h-1zM24 18h1v1h-1zM1 19h1v1h-1zM9 19h1v1h-1zM11 19h2v1h-2zM14 19h2v1h-2zM17 19h1v1h-1zM24 19h1v1h-1zM1 20h10v1h-10zM16 20h9v1h-9zM0 21h1v1h-1zM10 21h1v1h-1zM16 21h1v1h-1zM25 21h1v1h-1zM0 22h1v1h-1zM11 22h1v1h-1zM15 22h1v1h-1zM25 22h1v1h-1zM0 23h1v1h-1zM25 23h1v1h-1zM0 24h1v1h-1zM25 24h1v1h-1zM0 25h1v1h-1zM11 25h1v1h-1zM15 25h1v1h-1zM25 25h1v1h-1zM0 26h1v1h-1zM12 26h1v1h-1zM14 26h1v1h-1zM25 26h1v1h-1zM0 27h1v1h-1zM24 27h1v1h-1zM0 28h1v1h-1zM24 28h1v1h-1zM0 29h1v1h-1zM24 29h1v1h-1zM0 30h26v1h-26z"/><path fill="#1c1c26" d="M3 1h5v1h-5zM3 2h5v1h-5z"/><path fill="#b066ff" d="M3 3h6v1h-6z"/><path fill="#f4f4f6" d="M2 5h7v1h-7zM18 5h5v1h-5zM2 6h7v1h-7zM18 6h5v1h-5zM2 7h1v1h-1zM6 7h3v1h-3zM18 7h2v1h-2zM23 7h1v1h-1zM2 8h2v1h-2zM7 8h2v1h-2zM18 8h1v1h-1zM22 8h2v1h-2zM2 9h2v1h-2zM5 9h1v1h-1zM7 9h2v1h-2zM18 9h1v1h-1zM23 9h1v1h-1zM2 10h7v1h-7zM23 10h1v1h-1zM2 11h7v1h-7zM18 11h1v1h-1zM22 11h1v1h-1zM2 12h7v1h-7zM18 12h6v1h-6zM2 13h22v1h-22zM2 14h8v1h-8zM16 14h8v1h-8zM2 15h22v1h-22zM2 16h7v1h-7zM18 16h6v1h-6zM2 17h7v1h-7zM18 17h6v1h-6zM3 18h6v1h-6zM18 18h5v1h-5zM4 19h4v1h-4zM13 19h1v1h-1zM19 19h3v1h-3zM11 20h5v1h-5zM11 21h1v1h-1zM15 21h1v1h-1z"/><path fill="#ffd84a" d="M19 9h3v1h-3zM18 10h2v1h-2zM21 10h2v1h-2zM19 11h3v1h-3zM23 11h1v1h-1zM24 12h1v1h-1zM24 13h1v1h-1zM24 14h1v1h-1zM10 27h1v1h-1zM17 27h1v1h-1zM10 29h1v1h-1zM17 29h1v1h-1z"/><path fill="#c3c3cc" d="M2 18h1v1h-1zM23 18h1v1h-1zM2 19h2v1h-2zM8 19h1v1h-1zM18 19h1v1h-1zM22 19h2v1h-2z"/><path fill="#191922" d="M1 21h9v1h-9zM17 21h8v1h-8zM1 22h2v1h-2zM6 22h5v1h-5zM16 22h4v1h-4zM22 22h3v1h-3zM1 23h4v1h-4zM8 23h3v1h-3zM16 23h3v1h-3zM21 23h4v1h-4zM1 24h6v1h-6zM8 24h3v1h-3zM16 24h2v1h-2zM20 24h5v1h-5zM1 25h7v1h-7zM9 25h2v1h-2zM16 25h2v1h-2zM19 25h6v1h-6zM1 26h11v1h-11zM15 26h10v1h-10zM1 27h9v1h-9zM11 27h6v1h-6zM18 27h6v1h-6zM1 28h23v1h-23zM1 29h9v1h-9zM11 29h6v1h-6zM18 29h6v1h-6z"/><path fill="#d01a32" d="M12 21h3v1h-3zM12 22h3v1h-3zM11 23h5v1h-5zM11 24h5v1h-5zM12 25h3v1h-3z"/><path fill="#2c2c3a" d="M3 22h3v1h-3zM20 22h2v1h-2zM5 23h3v1h-3zM19 23h2v1h-2zM7 24h1v1h-1zM18 24h2v1h-2zM8 25h1v1h-1zM18 25h1v1h-1zM13 26h1v1h-1z"/></svg></div>
              <p class="survival__keeper-say">Coins first. Then we talk. Three purchases a run, no exceptions.</p>
              <div class="survival__keeper-fx" aria-hidden="true"></div>
            </div>
            <div class="survival__shelves"></div>
          </div>
          <div class="survival__shop-info" aria-live="polite"></div>
          <button class="survival__action survival__shop-close" type="button">LEAVE · B</button>
        </div>
      </div>
      <div class="survival__syns" aria-label="Active synergies"></div>
      <div class="survival__banner" hidden role="status"></div>
      <div class="survival__abyss" hidden aria-live="off"><span class="survival__abyss-label">SURVIVE</span><span class="survival__abyss-t">0:00.0</span><span class="survival__abyss-b"></span></div>
      <div class="survival__menu survival__levelup" hidden>
        <div class="survival__lvpanel">
          <p class="survival__title survival__lvtitle">LEVEL UP!</p>
          <p class="survival__lvsub">CHOOSE ONE</p>
          <div class="survival__cards" role="group" aria-label="Upgrades"></div>
          <div class="survival__bag" hidden><p class="survival__baghint"></p><div class="survival__slots" role="group" aria-label="Your items"></div></div>
          <button class="survival__action is-primary survival__take" type="button" hidden>TAKE IT</button>
          <button class="survival__action survival__reroll" type="button">REROLL (1)</button>
          <p class="survival__lvhint">1 · 2 · 3 TO PICK · R TO REROLL</p>
        </div>
      </div>
      <div class="survival__menu survival__levelup survival__boons" hidden>
        <div class="survival__lvpanel">
          <p class="survival__title survival__boontitle">PORTAL POWER</p>
          <p class="survival__lvsub survival__boonsub">CHOOSE ONE</p>
          <div class="survival__cards survival__booncards" role="group" aria-label="Portal powers"></div>
          <p class="survival__lvhint">1 · 2 · 3 TO PICK · STAYS FOR THE WHOLE RUN</p>
        </div>
      </div>
      <div class="survival__track" aria-label="Bosses until the super boss">
        ${[0, 1, 2, 3, 4].map((i) => `<span class="survival__pip${i === 4 ? ' is-final' : ''}"><span class="survival__pip-fill"></span></span>`).join('')}
        <span class="survival__track-skull">${pixelIcon(PIXEL_SKULL, 18)}</span>
      </div>
      <div class="survival__menu survival__pause" hidden>
        <div class="survival__panel">
          <p class="survival__title">PAUSED</p>
          <div class="survival__build"></div>
          <div class="survival__actions">
            <button class="survival__action is-primary" type="button" data-act="resume">Resume</button>
            <button class="survival__action" type="button" data-act="home">Back to Homepage</button>
          </div>
        </div>
      </div>
      <div class="survival__menu survival__over" hidden>
        <div class="survival__panel">
          <p class="survival__title survival__overtitle">GAME OVER</p>
          <p class="survival__overabyss" hidden></p>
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
    lensEls = [...root.querySelectorAll<HTMLElement>('.survival__lens')];
    lensDisp = [...root.querySelectorAll('.survival__defs feDisplacementMap')];
    root.querySelectorAll('.survival__defs feImage').forEach((im) => im.setAttribute('href', lensMapUrl()));
    lensEls.forEach((e, i) => { e.style.setProperty('backdrop-filter', `url(#sv-pinch${i})`); e.style.setProperty('-webkit-backdrop-filter', `url(#sv-pinch${i})`); });
    ctxLow = fxLow.getContext('2d')!;
    ctxTop = fxTop.getContext('2d')!;
    // every circle the game draws comes out as pixel art (see pixelize.ts)
    pixelize(ctxLow); pixelize(ctxTop);
    el = {
      score: q('.survival__score'), frenzy: q('.survival__frenzy'),
      xpFill: q('.survival__xp-fill'), lvl: q('.survival__lvl'), xpN: q('.survival__xp-n'), bestN: q('.survival__best-n'), bestWrap: q('.survival__bestline'),
      owned: q('.survival__owned'), levelup: q('.survival__levelup'), cards: q('.survival__cards'), reroll: q('.survival__reroll'), lvSub: q('.survival__lvsub'), lvTitle: q('.survival__lvtitle'),
      newBest: q('.survival__newbest'), bestLine: q('.survival__mybest'),
      inv: q('.survival__inv'), shop: q('.survival__shop'), shopBtn: q('.survival__shopbtn'), coins: q('.survival__coins'), shelves: q('.survival__shelves'), shopInfo: q('.survival__shop-info'), shopWallet: q('.survival__shop-wallet'), shopLeft: q('.survival__shop-left'), you: q('.survival__you'), keeper: q('.survival__keeper'), keeperSay: q('.survival__keeper-say'), keeperFx: q('.survival__keeper-fx'), syns: q('.survival__syns'), banner: q('.survival__banner'), bag: q('.survival__bag'), bagHint: q('.survival__baghint'),
      slots: q('.survival__slots'), take: q('.survival__take'), lvHint: q('.survival__lvhint'), build: q('.survival__build'),
      abyss: q('.survival__abyss'), abyssT: q('.survival__abyss-t'), abyssB: q('.survival__abyss-b'), overTitle: q('.survival__overtitle'), overAbyss: q('.survival__overabyss'),
      record: q('.survival__record'), recordN: q('.survival__record-n'), newRec: q('.survival__newrec'), best: q('.survival__best'), lives: q('.survival__lives'), boss: q('.survival__boss'),
      ch: q('.survival__ch'), chhud: q('.survival__chhud'), chname: q('.survival__chname'), chmain: q('.survival__chmain'), chsub: q('.survival__chsub'),
      chintro: q('.survival__chintro'), chtitle: q('.survival__chtitle'), chgoal: q('.survival__chgoal'), chdesc: q('.survival__chdesc'), chgo: q('.survival__chgo'), veil: q('.survival__veil'),
      boons: q('.survival__boons'), boonsub: q('.survival__boonsub'), booncards: q('.survival__booncards'), boonbar: q('.survival__boonbar'),
      combo: q('.survival__combo'), comboN: q('.survival__combo-n'), comboBar: q('.survival__combo-bar i'),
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
    // a swarm pins the pointer to its centre; shoves (recoil, swarm bounces) nudge it.
    // The stage fills the viewport, so stage coords == cursor viewport coords.
    // x, y are viewport coords (the overlay sits at 0,0); free movement while paused / over
    // menus (level-up cards, items, portal powers): the cursor is exactly the mouse, so you can click what you see
    const resistAt = (x: number, y: number) => {
      const lk = locked() && vX >= 0;
      const o = resistBase(lk ? vX : x, lk ? vY : y);
      // locked: the real pointer is frozen at x, y; the cursor is drawn at the virtual pointer
      if (lk) { o.dx += vX - x; o.dy += vY - y; }
      // the spider's brick walls are solid: the cursor stops at them (drawn and played alike)
      const wl = megaWalls();
      if (wl && running && !paused && !choosing && !boonOpen && !pmode) {
        const lo = toView(wl + 12, 0).x, hi = toView(width - wl - 12, 0).x;
        const tx = clamp(x + o.dx, lo, hi);
        o.dx = tx - x;
      }
      return o;
    };
    const resistBase = (x: number, y: number) => {
      if (!running || paused || over || choosing || boonOpen) return { dx: 0, dy: 0 };
      if (abyss) return abyssOffset(x, y);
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
      if (pmode) return { dx: 0, dy: 0 };
      let dx = shoveX, dy = shoveY;
      const m = Math.hypot(dx, dy);
      if (m > 90) { dx = (dx / m) * 90; dy = (dy / m) * 90; }
      return { dx: dx + retX * zoom, dy: dy + retY * zoom };
    };
    const local = (cx: number, cy: number) => {
      const p0 = toStage(cx, cy);
      ptrX = clamp(p0.x, 0, width); ptrY = clamp(p0.y, 0, height);
      const o = resistAt(cx, cy);
      const p = toStage(cx + o.dx, cy + o.dy);
      return { x: clamp(p.x, 0, width), y: clamp(p.y, 0, height) };
    };
    resistRef = resistAt;
    // a click anywhere on the stage is the explosion (power-ups and chests work by standing in them)
    root.addEventListener('pointerdown', (e) => {
      if (!stage.contains(e.target as Node) && !(pmode && e.target === el.ch)) return;
      const lk = locked() && vX >= 0, ex = lk ? vX : e.clientX, ey = lk ? vY : e.clientY;
      clientX = ex; clientY = ey;
      if (pmode) { if (e.button === 0 && !paused) portalClick(); return; }
      if (!running || paused || choosing || boonOpen || e.button !== 0) return;
      const { x, y } = local(ex, ey);
      bang(x, y);
    }, { capture: true });
    window.addEventListener('pointermove', (ev) => {
      if (!open) return;
      let e: { clientX: number; clientY: number } = ev;
      if (locked()) {
        if (vX < 0) { vX = ev.clientX; vY = ev.clientY; }
        vX = clamp(vX + ev.movementX, 0, window.innerWidth - 1); vY = clamp(vY + ev.movementY, 0, window.innerHeight - 1);
        e = { clientX: vX, clientY: vY };
      } else if (lockUsed && running && !over) {
        // menus: the real mouse is for clicking; your cursor stays put
        if (!wantsLock()) return;
        // playing but the lock is gone (another window, the browser refused to re-lock): follow the real
        // mouse instead of freezing, and carry on relative from here once the lock is back
        vX = ev.clientX; vY = ev.clientY; retX = retY = 0;
      }
      // the offset left by a menu melts away as the mouse moves (standing still keeps it exact)
      if (gt < vineSlowUntil && running && !paused && !choosing && !boonOpen && !pmode && clientX >= 0) {
        retX -= (e.clientX - clientX) * 0.6; retY -= (e.clientY - clientY) * 0.6;
        const m = Math.hypot(retX, retY); if (m > 220) { retX *= 220 / m; retY *= 220 / m; }
      } else if ((retX || retY) && running && !paused && !choosing && !boonOpen && !pmode && clientX >= 0) {
        const m = Math.hypot(e.clientX - clientX, e.clientY - clientY), mag = Math.hypot(retX, retY);
        const k = Math.max(0, mag - m * 0.9) / (mag || 1);
        retX *= k; retY *= k; if (Math.abs(retX) + Math.abs(retY) < 0.5) retX = retY = 0;
      }
      // the mouse reached an edge of the screen: it can't go further, so the cursor must not be held
      // back from that edge either. Drop the offset on that axis (mouse and cursor stay in sync)
      if (running && !pmode) {
        const E = 3, vw = window.innerWidth, vh = window.innerHeight;
        if ((e.clientX <= E && retX > 0) || (e.clientX >= vw - 1 - E && retX < 0)) retX = 0;
        if ((e.clientY <= E && retY > 0) || (e.clientY >= vh - 1 - E && retY < 0)) retY = 0;
      }
      // after the reveal the carried-down offset melts away as you move (never a jump)
      if (abyss && running && gt - abyss.start >= ABYSS_INTRO && clientX >= 0) {
        const m = Math.hypot(e.clientX - clientX, e.clientY - clientY), k = Math.exp(-m / 1400);
        abyss.offX *= k; abyss.offY *= k;
      }
      clientX = e.clientX; clientY = e.clientY;
      { const p0 = toStage(e.clientX, e.clientY); ptrX = clamp(p0.x, 0, width); ptrY = clamp(p0.y, 0, height); }
    });

    /* ---------- HUD buttons & menus ---------- */
    el.shopBtn.addEventListener('click', (e) => { e.stopPropagation(); shopOpen ? closeShop() : openShop(); });
    el.shopBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    q('.survival__shop-close').addEventListener('click', (e) => { e.stopPropagation(); closeShop(); });
    el.shop.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.shop.addEventListener('click', (e) => {
      e.stopPropagation();
      const w = (e.target as HTMLElement).closest<HTMLElement>('[data-ware]');
      if (w) buyWare(w.dataset.ware as ShopId);
      else if (e.target === el.shop) closeShop();
    });
    const hoverWare = (e: Event) => { const w = (e.target as HTMLElement).closest<HTMLElement>('[data-ware]'); shopInfo(w ? (w.dataset.ware as ShopId) : null); if (w && e.type === 'pointerover') playCardHover(); };
    el.shelves.addEventListener('pointerover', hoverWare);
    el.shelves.addEventListener('focusin', hoverWare);
    el.shelves.addEventListener('pointerleave', () => shopInfo(null));
    const muteBtn = q('.survival__mute');
    const showMute = (mu: boolean) => {
      muteBtn.classList.toggle('is-muted', mu);
      muteBtn.setAttribute('aria-pressed', String(mu));
      muteBtn.setAttribute('aria-label', mu ? 'Unmute game sounds' : 'Mute game sounds');
    };
    showMute(isGameMuted());
    onGameMuteChange(showMute);
    // muting stops the music; unmuting mid-run picks the right song up again
    onGameMuteChange((m) => { if (m) music.stop(0.2); else if (open && running && !over) { music.play(boss ? (boss.super ? 'mega' : 'boss') : baseSong()); } });
    // any menu over the game (level-up cards, items, portal powers, pause, a challenge's intro) muffles the music
    const tryLock = () => {
      if (wantsLock() && enteredFs && !document.fullscreenElement && performance.now() - resumedAt > 300) requestFs();
      if (!wantsLock() || locked() || !root.requestPointerLock) return;
      if (vX < 0) { vX = clientX >= 0 ? clientX : window.innerWidth / 2; vY = clientY >= 0 ? clientY : window.innerHeight / 2; }
      try { const pr = root.requestPointerLock() as unknown as Promise<void> | undefined; pr?.catch?.(() => {}); } catch { /* not allowed now */ }
    };
    lockSoon = () => { vX = clientX; vY = clientY; tryLock(); };
    window.addEventListener('click', tryLock);
    window.addEventListener('keyup', tryLock);
    document.addEventListener('pointerlockchange', () => {
      if (locked()) { lockUsed = true; return; }
      // Esc released it mid-play: pause (a click resumes and locks again). Not when it was dropped by
      // the fullscreen switch right after resuming: that opened a second pause menu
      if (wantsLock() && performance.now() - resumedAt > 1500) pause();
    });
    setInterval(() => { if (locked() && !wantsLock()) document.exitPointerLock(); }, 60);
    setInterval(() => {
      const m = inMenu();
      el.shopBtn.hidden = !m;
      el.you.hidden = !m || !!pmode;
      if (m) {
        const h = heldAnchor ?? { x: anchorX, y: anchorY };
        el.you.style.transform = `translate(${zoomOX + (h.x - zoomOX) * zoom}px, ${zoomOY + (h.y - zoomOY) * zoom}px)`;
      }
    }, 50);
    setInterval(() => { if (open && running) music.muffle(!over && !shopOpen && (paused || choosing || boonOpen || (!!pmode && pmode.phase === 'intro'))); }, 120);
    muteBtn.addEventListener('click', () => setGameMuted(!isGameMuted()));
    q('.survival__pausebtn').addEventListener('click', () => (paused ? resume() : pause()));
    q('.survival__exit').addEventListener('click', closeGame);
    root.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => {
      b.addEventListener('click', () => {
        const act = b.dataset.act;
        if (act === 'resume') resume();
        else if (act === 'again') { if (enteredFs && !document.fullscreenElement) requestFs(); startRun(); jumpFromUrl(); }
        else if (act === 'home') closeGame();
      });
    });
    el.cards.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('.survival__card');
      if (b) choose(Number(b.dataset.i));
    });
    el.booncards.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('.survival__card');
      if (b) chooseBoon(Number(b.dataset.i));
    });
    el.chintro.addEventListener('pointerdown', () => portalClick());
    el.cards.addEventListener('pointerover', (e) => { if ((e.target as Element).closest('.survival__card') && (e.target as Element) !== (e.relatedTarget as Element | null)?.closest?.('.survival__card')) playCardHover(); });
    el.reroll.addEventListener('click', reroll);
    el.take.addEventListener('click', () => (inv.length >= INV_MAX ? leaveItem() : takeItem()));
    el.slots.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('.survival__slot[data-slot]');
      if (b && inv.length >= INV_MAX) takeItem(Number(b.dataset.slot));
    });
    window.addEventListener('keydown', (e) => {
      if (!open || e.ctrlKey || e.metaKey || e.altKey) return;
      if (shopOpen) { if (e.key !== 'Escape' && e.key !== 'b' && e.key !== 'B') return; }
      if (boonOpen && !paused && /^[1-3]$/.test(e.key)) { e.preventDefault(); chooseBoon(Number(e.key) - 1); return; }
      if (pmode && !paused && (e.key === ' ' || e.key === 'w' || e.key === 'W' || e.key === 'ArrowUp')) { e.preventDefault(); portalClick(); return; }
      if (choosing && !paused && picks[0] === 'item') {
        const full = inv.length >= INV_MAX;
        if (full && /^[1-5]$/.test(e.key)) { e.preventDefault(); takeItem(Number(e.key) - 1); return; }
        if (!full && (e.key === '1' || e.key === 'Enter')) { e.preventDefault(); takeItem(); return; }
        if (e.key === 'l' || e.key === 'L') { e.preventDefault(); leaveItem(); return; }
      } else if (choosing && !paused) {
        if (e.key === '1' || e.key === '2' || e.key === '3') { e.preventDefault(); choose(Number(e.key) - 1); return; }
        if (e.key === 'r' || e.key === 'R') { e.preventDefault(); reroll(); return; }
      }
      if (shopOpen && (e.key === 'b' || e.key === 'B' || e.key === 'Escape')) { e.preventDefault(); closeShop(); return; }
      if (e.key === 'b' || e.key === 'B') { e.preventDefault(); openShop(); return; }
      // Esc while paused resumes (but not the same Esc that just paused by leaving pointer lock / fullscreen)
      if (e.key === 'Escape' && paused && !over && !shopOpen && performance.now() - pausedAt > 400) { e.preventDefault(); escResumeAt = performance.now(); resume(); return; }
      if ((e.key === 'p' || e.key === 'P') && !over) { paused ? resume() : pause(); }
    });

    /* ---------- focus, visibility, fullscreen, resize ---------- */
    document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
    window.addEventListener('blur', () => pause());
    const fsChange = () => {
      const d = document as Document & { webkitFullscreenElement?: Element };
      const fs = d.fullscreenElement || d.webkitFullscreenElement;
      if (fs) { enteredFs = true; if (lockUsed && wantsLock() && !locked()) lockSoon(); }
      // left fullscreen mid-play (Esc / gesture): that is a pause. pause() itself leaves fullscreen
      // too, so this does nothing then; nor right after a resume
      else if (open && enteredFs && !paused && performance.now() - resumedAt > 1500 && performance.now() - escResumeAt > 800) pause();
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
      wardenHp: () => (warden ? +warden.hp.toFixed(3) : null),
      chest: (x?: number, y?: number) => spawnChest(x, y),
      chests: () => chests.map((c) => ({ ...toView(c.x, c.y), left: Math.round((c.until - gt) / 1000) })),
      picks: () => picks.slice(),
      disarmed: () => disarmed(),
      tough: () => +toughNow().toFixed(2),
      arms: () => ({ ...arsenal.counts(), orbXP: arsenal.orbTotal() }),
      orb: () => { const o = arsenal.nearestOrb(anchorX, anchorY); return o ? toView(o.x, o.y) : null; },
      bang: (x: number, y: number) => bang(x, y),
      place: (x: number, y: number) => { const l = makeLogo(48, x, y); l.golden = false; l.el.classList.remove('is-golden'); l.born = -GRACE; l.cruise = 0; Body.setVelocity(l.body, { x: 0, y: 0 }); Body.setAngularVelocity(l.body, 0); return l.body.id; },
      logo: (id: number) => { const l = byBody.get(id); return l ? { hp: +l.hp.toFixed(3), vx: +l.body.velocity.x.toFixed(2), vy: +l.body.velocity.y.toFixed(2), x: Math.round(l.body.position.x), y: Math.round(l.body.position.y) } : null; },
      die: () => { lives = 1; loseLife('TEST'); },
      maxPower: () => { frenzyUntil = gt + RULES.MAX_POWER_TIME; },
      prof: (reset = false) => { const r = { ...prof }; if (reset) { prof.engine = prof.weapons = prof.draw = 0; prof.frames = 0; } return r; },
      puPos: () => (pu ? { ...toView(pu.x, pu.y), T: spinTrack(pu) * zoom } : null),
      spin: () => (pu ? { locked: pu.locked, fill: +pu.fill.toFixed(3), kind: pu.kind } : null),
      item: (id: ItemInst['id'], rarity: ItemRarity = 'common') => { itemQueue.push({ ...rollItem(), id, rarity }); picks.push('item'); if (!choosing) openLevelUp(); },
      inv: () => inv.map((it) => `${it.id}:${it.rarity}`),
      take: (slot?: number) => takeItem(slot),
      leave: () => leaveItem(),
      syn: () => ({ ...synKnown }),
      ult: () => ultOf(levels),
      combo: () => combo,
      setCombo: (n: number) => { combo = n; comboUntil = gt + 60000; },
      chestHold: () => chests.map((c) => +c.hold.toFixed(0)),
      queue: () => ({ picks: picks.slice(), items: itemQueue.map((i) => i.id), cards: cards.map((c) => c.id), mode: picks[0] ?? null }),
      stats: () => stats,
      god: (on = true) => { god = on; },
      eyeling: (x?: number, y?: number) => spawnEyeling(x, y),
      turret: () => (turret?.tur ? { count: turret.tur.count, tier: turret.tur.tier, hp: Math.round(turret.tur.hp), max: Math.round(turret.tur.max), dying: !!turret.tur.dying, w: Math.round(turret.w), ...toView(turret.body.position.x, turret.body.position.y) } : null),
      turrets: () => logos.filter((l) => l.tur).length,
      eyelings: () => eyelings.length,
      orbiters: () => logos.filter((l) => l.orb).map((l) => ({ hp: Math.round(l.orb!.hp), ...toView(l.body.position.x, l.body.position.y) })),
      setTurret: (n: number) => { if (!turret) createTurret(width * 0.7, height * 0.4); for (let k = turret!.tur!.count; k < n; k++) mergeInto(turret!); },
      nextEyeling: (ms: number) => { nextEyelingAt = gt + ms; },
      hurtTurret: (n: number) => { if (turret) hitHP(turret, n); },
      hurtEyes: (n: number) => { for (const l of logos.slice()) if (l.eye) hitHP(l, n); },
      setLevel: (n: number) => { plvl = n; xp = 0; refreshStats(); checkBiome(); if (n >= RULES.ABYSS_LEVEL) startAbyss(); },
      eye: (k: 'watcher' | 'seer' = 'seer') => spawnEye(k),
      eyes: () => logos.filter((l) => l.eye).map((l) => ({ kind: l.eye!.kind, hp: Math.round(l.eye!.hp), max: l.eye!.max, w: Math.round(l.w), ...toView(l.body.position.x, l.body.position.y) })),
      shields: () => logos.filter((l) => l.shMax > 0).map((l) => +(l.sh / l.shMax).toFixed(2)),
      hostile: () => hostile.count(),
      music: () => music.playing,
      song: (n: 'shop' | 'boss' | 'mega' | 'main') => { music.play(n); return music.playing; },
      megaboss: (k: BossKind) => { forceMega = k; if (boss) endBoss(true, true); while ((bossCount + 1) % 5) bossCount++; spawnBoss(); },
      mega: () => (boss?.mega ? { kind: boss.kind, hp: boss.hp, max: boss.max, parts: boss.mega.parts().length, core: boss.mega.core(), walls: boss.mega.walls() } : null),
      musicProbe: () => music.probe(),
      shoot: (x: number, y: number, a: number, sp: number, o: Parameters<typeof hostile.shot>[4]) => hostile.shot(x, y, a, sp, o),
      coins: (n = 20) => { coins += n; updateCoins(); },
      zone: (k: ZKind) => spawnZoneFoe(k),
      zones: () => logos.filter((l) => l.zf).map((l) => ({ k: l.zf!.kind, hp: Math.round(l.zf!.hp), x: Math.round(l.zf!.x), y: Math.round(l.zf!.y), st: l.zf!.st })),
      shop: () => openShop(),
      dropCoins: (n = 6) => dropCoins(anchorX + 120, anchorY, n),
      turretZone: (z: 'base' | Biome) => setTurretZone(z),
      zap: (o: Parameters<typeof hostile.laser>[0]) => hostile.laser(o),
      bomb: (x: number, y: number, r: number) => hostile.bomb(x, y, r, 0.6),
      abyss: () => (abyss ? { t: Math.round(gt - abyss.fightAt), fighting: gt >= abyss.fightAt, off: [Math.round(abyss.offX), Math.round(abyss.offY)], anchor: [Math.round(anchorX), Math.round(anchorY)] } : null),
      finale: () => abyss ? { on: !!abyss.finale, age: abyss.finale ? Math.round(gt - abyss.finale) : 0 } : null,
      abyssHearts: () => (abyss ? abyss.hearts.map((h) => ({ x: Math.round(h.x + Math.sin(h.sway) * 30), y: Math.round(h.y) })) : []),
      abyssSkip: (sec: number) => { if (abyss) { abyss.fightAt -= sec * 1000; abyss.nextSwap -= abyss.minionKind ? sec * 1000 : 0; } },
      minions: () => (abyss ? abyss.minions.map((m) => ({ kind: m.kind, side: m.side, scale: +m.scale.toFixed(2), x: Math.round(m.x), y: Math.round(m.y) })) : []),
      hurtState: () => ({ lives, graceLeft: Math.max(0, hurtUntil - gt) }),
      bossAtk: () => ({ ...bossAtk }),
      hand: (ids: UpgradeId[]) => { picks.push('level'); if (!choosing) { holdAnchor(); choosing = true; cancelAnimationFrame(raf); raf = 0; el.levelup.hidden = false; root.classList.add('is-choosing'); } cards = ids.map((id) => ({ kind: 'upgrade' as const, id, next: lv(levels, id) + 1 })); renderCards(); },
      boss: () => { if (!boss) spawnBoss(); },
      killBoss: () => { if (boss) endBoss(true); },
      portal: (kind?: ChKind) => { if (plvl < RULES.LATE_LEVEL) plvl = RULES.LATE_LEVEL; nextPortalAt = gt; if (kind) lastPortalKind = CH_KINDS.find((k) => k !== kind && k !== kind) ?? null; spawnPortal(); if (kind && portal) portal.kind = kind; },
      portalState: () => ({ portal: portal ? { kind: portal.kind, x: portal.x, y: portal.y, hold: portal.hold, age: gt - portal.born } : null, mode: pmode ? { phase: pmode.phase, kind: pmode.kind, won: pmode.won, t: pmode.t, ch: pmode.ch ? { state: pmode.ch.state, hud: pmode.ch.hud() } : null } : null, boonOpen, boons: [...boons], gt }),
      enter: () => { if (portal) enterPortal(); },
      chStart: () => { if (pmode?.phase === 'intro') startChallenge(); },
      chWin: () => { const P = pmode; if (!P?.ch) return; P.ch.state = 'won'; P.won = true; P.phase = 'end'; P.endAt = P.t + 300; },
      chLose: () => { const P = pmode; if (!P?.ch) return; P.ch.state = 'lost'; P.won = false; P.phase = 'end'; P.endAt = P.t + 300; },
      boon: (id: BoonId) => { if (!boons.includes(id)) { boons.push(id); if (id === 'ricochet') for (let k = 0; k < 3; k++) bfx.seers.push({ x: anchorX, y: anchorY, vx: 380 * Math.cos(k * 2), vy: 380 * Math.sin(k * 2), hit: new Map() }); updateBoonBar(); } },
      pickBoon: (i: number) => chooseBoon(i),
      bolts: () => bolts.length,
      fingerprint: () => ({ gt: Math.round(gt), score, lives, plvl, xp, logos: logos.map((l) => [Math.round(l.body.position.x), Math.round(l.body.position.y), +l.hp.toFixed(3)]).slice(0, 8), n: logos.length, shots: hostile.count(), boss: boss ? boss.hp : null }),
      sweeps: () => (boss ? hostile.sweeping(boss) : -1),
      superBoss: () => { if (!boss) { bossCount = 4; spawnBoss(); } },
      hole: () => blackHole(width / 2, height / 2),
      score: (n: number) => { score += n; },
      spawn: (n = 10) => { for (let i = 0; i < n; i++) spawnOne(); },
      state: () => ({ gt, score, lives, plvl, logos: logos.length, boss: boss ? { hp: boss.hp, max: boss.max } : null, pu: pu ? { kind: pu.kind, fill: pu.fill } : null, paused, over, anchor: { x: Math.round(anchorX), y: Math.round(anchorY) } }),
    };
  }
  if (JUMP !== null) {
    const go = () => setTimeout(() => openGame(), 400);
    if (document.readyState === 'complete') go(); else window.addEventListener('load', go, { once: true });
  }
}
