/**
 * Survival-mode upgrade catalogue: every upgrade the level-up screen can offer, their rarities,
 * level caps, exclusions and evolutions, and `computeStats()` which turns the owned levels
 * into the numbers the weapons use.
 *
 * Damage is in HP: a basic logo at the start of a run has 100 HP.
 */
import { type ItemInst, sumItem, hasItem } from './items';
import { synergyTiers, SYNERGIES, partTier, type SynId } from './synergies';

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary' | 'evolution' | 'ultimate';
/** weapon = a new attack (max 5 at once); mod = a stat / behaviour upgrade (max 7 at once);
 *  legendary, evolution and ultimate cards take no slot. Only ONE ultimate per run. */
export type Kind = 'weapon' | 'mod' | 'legendary' | 'evolution' | 'ultimate';

export type UpgradeId =
  | 'dmg' | 'rapid' | 'multi' | 'pierce' | 'bounce' | 'crit' | 'magnet' | 'orbit' | 'homing' | 'chain' | 'explosive' | 'drone' | 'bang'
  | 'velocity' | 'heavy' | 'back' | 'spiral' | 'split' | 'laser' | 'mines' | 'saw' | 'frost'
  | 'shield' | 'buffer' | 'secondwind' | 'scholar' | 'fortune' | 'bounty' | 'bosshunter'
  | 'overcharge' | 'glass' | 'fortress'
  | 'thunder' | 'cluster' | 'halo' | 'gunship' | 'gravity'
  // second wave: new attacks, projectile mods, damage, speed, crits, area, defence, movement, XP, survival, passives
  | 'boomerang' | 'scatter' | 'aura' | 'meteor' | 'seeker' | 'venom' | 'executioner' | 'berserk' | 'haste' | 'adrenaline'
  | 'deadeye' | 'shrapnel' | 'bigblast' | 'aftershock' | 'repulse' | 'thorns' | 'slipstream' | 'afterburner'
  | 'vacuum' | 'study' | 'vitality' | 'regen' | 'timewarp' | 'reaper' | 'treasure'
  // ultimates (one per run)
  | 'horizon' | 'rage' | 'sentinel';
export type UltId = 'horizon' | 'rage' | 'sentinel';
export const ULTS: UltId[] = ['horizon', 'rage', 'sentinel'];

export interface Upgrade {
  id: UpgradeId;
  name: string;
  rarity: Rarity;
  kind: Kind;
  max: number;
  /** what taking level `lv` (1-based) does */
  desc: (lv: number) => string;
  /** evolution: both parts at max level (`own` = just owned) */
  needs?: { max: UpgradeId[]; own?: UpgradeId[] };
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

export const UPGRADES: Upgrade[] = [
  // ---------------------------------------------------------------- essential (A)
  { id: 'dmg', name: 'Damage Up', rarity: 'common', kind: 'mod', max: 8, desc: () => '+15% damage for every weapon' },
  { id: 'rapid', name: 'Rapid Fire', rarity: 'common', kind: 'mod', max: 8, desc: () => 'Blaster fires 10% faster' },
  { id: 'multi', name: 'Multishot', rarity: 'rare', kind: 'mod', max: 4, desc: (l) => `Blaster fires ${l + 1} bullets per shot, fanned out` },
  { id: 'pierce', name: 'Piercing Rounds', rarity: 'common', kind: 'mod', max: 4, desc: (l) => `Bullets pass through ${l} enem${l > 1 ? 'ies' : 'y'} (−15% damage each)` },
  { id: 'bounce', name: 'Bouncing Rounds', rarity: 'rare', kind: 'mod', max: 3, desc: (l) => `Bullets ricochet to ${l} more enem${l > 1 ? 'ies' : 'y'} nearby` },
  { id: 'crit', name: 'Critical Hit', rarity: 'common', kind: 'mod', max: 5, desc: (l) => `${l * 6}% crit chance, crits deal ${(2 + l * 0.1).toFixed(1)}×` },
  { id: 'magnet', name: 'Magnet', rarity: 'common', kind: 'mod', max: 4, desc: (l) => `XP pickup radius +${l * 40}%` },
  { id: 'orbit', name: 'Orbit Shards', rarity: 'rare', kind: 'weapon', max: 5, desc: (l) => (l === 1 ? '2 shards circle you, 20 damage each' : `${l + 1} shards, +10% damage`) },
  { id: 'homing', name: 'Homing Missile', rarity: 'rare', kind: 'weapon', max: 5, desc: (l) => (l === 1 ? 'A seeking missile every 2.5s, 60 damage blast' : l === 3 || l === 5 ? '+1 missile per volley' : '+15% damage, −0.2s reload') },
  { id: 'chain', name: 'Chain Lightning', rarity: 'epic', kind: 'weapon', max: 5, desc: (l) => (l === 1 ? 'Every 3s a bolt jumps between 3 enemies, 40 damage' : `Jumps between ${l + 2} enemies`) },
  { id: 'explosive', name: 'Explosive Rounds', rarity: 'epic', kind: 'mod', max: 3, desc: (l) => `${pct(l * 0.25)} of bullets explode (35% damage, ${50 + l * 10}px)` },
  { id: 'drone', name: 'Drone', rarity: 'rare', kind: 'weapon', max: 5, desc: (l) => ['A drone orbits you and shoots (15 dmg/s)', '+1 drone', 'Drones fire 50% faster', 'Drone damage 15 → 25', '+1 drone'][l - 1] },
  { id: 'bang', name: 'Bigger Bang', rarity: 'common', kind: 'mod', max: 5, desc: () => 'Click explosion: +15% radius, −0.3s cooldown' },
  // ---------------------------------------------------------------- extras (B)
  { id: 'velocity', name: 'Velocity', rarity: 'common', kind: 'mod', max: 3, desc: () => '+25% bullet speed and range' },
  { id: 'heavy', name: 'Heavy Rounds', rarity: 'rare', kind: 'mod', max: 3, desc: () => '+35% damage, +25% bullet size, −10% fire rate' },
  { id: 'back', name: 'Back Shot', rarity: 'rare', kind: 'mod', max: 2, desc: (l) => `Also fires ${l} bullet${l > 1 ? 's' : ''} backwards` },
  { id: 'spiral', name: 'Spiral Burst', rarity: 'epic', kind: 'weapon', max: 3, desc: (l) => `Every 4s, a ring of ${4 + l * 4} bullets` },
  { id: 'split', name: 'Splitter', rarity: 'epic', kind: 'mod', max: 1, desc: () => 'Bullets split into 2 (40% damage) on their first hit' },
  { id: 'laser', name: 'Laser Beam', rarity: 'epic', kind: 'weapon', max: 4, desc: (l) => (l === 1 ? 'A beam through everything in a line every 3s, 80 damage' : '+25% damage, −0.4s cooldown') },
  { id: 'mines', name: 'Mines', rarity: 'rare', kind: 'weapon', max: 4, desc: (l) => (l === 1 ? 'Drops a mine every 3s: 90 damage in 100px' : '+20% damage and radius, −0.3s') },
  { id: 'saw', name: 'Saw Ring', rarity: 'rare', kind: 'weapon', max: 4, desc: (l) => (l === 1 ? 'A spinning blade circles you at 150px, 30 damage' : l <= 3 ? '+1 blade' : '+40% blade damage') },
  { id: 'shield', name: 'Shield', rarity: 'rare', kind: 'mod', max: 3, desc: (l) => `Blocks one lost life, recharges in ${[90, 70, 50][l - 1]}s` },
  { id: 'buffer', name: 'Overflow Buffer', rarity: 'common', kind: 'mod', max: 3, desc: () => '+10 to the overflow limit, +1s countdown' },
  { id: 'secondwind', name: 'Second Wind', rarity: 'legendary', kind: 'legendary', max: 1, desc: () => 'Once per run, losing your last life instead heals 1 life and clears the screen' },
  { id: 'scholar', name: 'Scholar', rarity: 'common', kind: 'mod', max: 3, desc: () => '+12% XP' },
  { id: 'fortune', name: 'Fortune', rarity: 'rare', kind: 'mod', max: 2, desc: () => '+1 reroll, better odds of Rare+ cards' },
  { id: 'bounty', name: 'Bounty', rarity: 'common', kind: 'mod', max: 3, desc: () => '+10% score' },
  { id: 'bosshunter', name: 'Boss Hunter', rarity: 'rare', kind: 'mod', max: 3, desc: () => '+25% damage to bosses and Wardens' },
  { id: 'overcharge', name: 'Overcharge', rarity: 'legendary', kind: 'legendary', max: 1, desc: () => 'Every 10th Blaster shot is a giant piercing explosive bullet' },
  { id: 'glass', name: 'Glass Cannon', rarity: 'legendary', kind: 'legendary', max: 1, desc: () => '+60% damage, but only 2 lives this run' },
  { id: 'fortress', name: 'Fortress', rarity: 'legendary', kind: 'legendary', max: 1, desc: () => '+1 max life, +20 overflow limit, −15% damage' },
  // ---------------------------------------------------------------- evolutions
  { id: 'thunder', name: 'Thunder Strike', rarity: 'evolution', kind: 'evolution', max: 1, needs: { max: ['chain', 'crit'] }, desc: () => 'Critical hits fire a free lightning chain' },
  { id: 'cluster', name: 'Cluster Rounds', rarity: 'evolution', kind: 'evolution', max: 1, needs: { max: ['explosive', 'multi'] }, desc: () => 'Every bullet blast throws 3 mini-blasts' },
  { id: 'halo', name: 'Blade Halo', rarity: 'evolution', kind: 'evolution', max: 1, needs: { max: ['orbit'], own: ['saw'] }, desc: () => 'A bigger, faster ring of 10 shards, +50% damage' },
  { id: 'gunship', name: 'Gunship', rarity: 'evolution', kind: 'evolution', max: 1, needs: { max: ['drone', 'homing'] }, desc: () => 'Drones fire homing missiles' },
  { id: 'gravity', name: 'Gravity Well', rarity: 'evolution', kind: 'evolution', max: 1, needs: { max: ['magnet', 'scholar'] }, desc: () => 'XP flies to you from anywhere, +1 XP per orb' },
  // ---------------------------------------------------------------- new attacks
  { id: 'boomerang', name: 'Boomerang', rarity: 'rare', kind: 'weapon', max: 5, desc: (l) => (l === 1 ? 'Every 2s a boomerang flies out and back, 45 damage on both passes' : l === 3 || l === 5 ? '+1 boomerang' : '+20% damage, flies further') },
  { id: 'scatter', name: 'Scatter Cannon', rarity: 'rare', kind: 'weapon', max: 5, desc: (l) => (l === 1 ? 'Every 1.8s a short-range cone of 6 pellets, 22 damage each' : '+2 pellets, −0.15s') },
  { id: 'aura', name: 'Static Aura', rarity: 'rare', kind: 'weapon', max: 5, desc: (l) => (l === 1 ? 'Shocks everything within 100px for 12 damage, twice a second' : '+15% radius, +20% damage') },
  { id: 'meteor', name: 'Meteor Shower', rarity: 'epic', kind: 'weapon', max: 4, desc: (l) => (l === 1 ? 'Every 4s, 2 meteors crash onto enemies: 110 damage in 90px' : '+1 meteor, +15% damage') },
  // ---------------------------------------------------------------- projectile, damage, speed, crit, area
  { id: 'seeker', name: 'Seeker Rounds', rarity: 'rare', kind: 'mod', max: 2, desc: (l) => (l === 1 ? 'Blaster bullets curve towards enemies' : 'Bullets steer much harder') },
  { id: 'venom', name: 'Venom', rarity: 'rare', kind: 'mod', max: 4, desc: (l) => `Hits poison for ${15 + 10 * l}% of their damage over 3s` },
  { id: 'executioner', name: 'Executioner', rarity: 'rare', kind: 'mod', max: 3, desc: () => '+25% damage to enemies below half health' },
  { id: 'berserk', name: 'Berserk', rarity: 'epic', kind: 'mod', max: 2, desc: (l) => `+${l * 20}% damage for every life you've lost` },
  { id: 'haste', name: 'Haste', rarity: 'common', kind: 'mod', max: 5, desc: () => 'Every weapon cooldown −7%' },
  { id: 'adrenaline', name: 'Adrenaline', rarity: 'rare', kind: 'mod', max: 3, desc: (l) => `+${l * 4}% fire rate for every 10 logos on screen (up to +${l * 20}%)` },
  { id: 'deadeye', name: 'Deadeye', rarity: 'common', kind: 'mod', max: 4, desc: () => '+4% crit chance, crits +0.25× damage' },
  { id: 'shrapnel', name: 'Shrapnel', rarity: 'rare', kind: 'mod', max: 3, desc: (l) => `Crits burst for 30% damage in ${30 + l * 15}px` },
  { id: 'bigblast', name: 'Big Blasts', rarity: 'common', kind: 'mod', max: 4, desc: () => 'Every explosion +15% radius' },
  { id: 'aftershock', name: 'Aftershock', rarity: 'epic', kind: 'mod', max: 2, desc: (l) => `Explosions go off again 0.35s later at ${l === 1 ? 45 : 70}% damage` },
  // ---------------------------------------------------------------- defence, movement
  { id: 'repulse', name: 'Repulse Field', rarity: 'rare', kind: 'weapon', max: 4, desc: (l) => (l === 1 ? 'Every 6s, shoves logos within 200px away, 25 damage' : '+15% radius, −0.8s') },
  { id: 'thorns', name: 'Thorns', rarity: 'common', kind: 'mod', max: 4, desc: (l) => `Logos touching the cursor take ${l * 35} damage per second` },
  { id: 'slipstream', name: 'Slipstream', rarity: 'rare', kind: 'mod', max: 3, desc: (l) => `While you move fast, weapons fire ${l * 15}% faster` },
  { id: 'afterburner', name: 'Afterburner', rarity: 'rare', kind: 'weapon', max: 4, desc: (l) => (l === 1 ? 'Moving leaves a burning trail, 30 damage per second' : '+30% trail damage, lasts longer') },
  // ---------------------------------------------------------------- XP, survival, passives
  { id: 'vacuum', name: 'Vacuum Pulse', rarity: 'common', kind: 'mod', max: 3, desc: (l) => `Every ${[14, 11, 8][l - 1]}s all XP on screen flies to you` },
  { id: 'study', name: 'Study Notes', rarity: 'common', kind: 'mod', max: 3, desc: () => '+15% chance an XP orb is worth double' },
  { id: 'vitality', name: 'Vitality', rarity: 'rare', kind: 'mod', max: 2, desc: () => '+1 max life and heal 1' },
  { id: 'regen', name: 'Regeneration', rarity: 'epic', kind: 'mod', max: 2, desc: (l) => `Regain a lost life every ${l === 1 ? 120 : 85}s` },
  { id: 'reaper', name: 'Reaper', rarity: 'epic', kind: 'mod', max: 3, desc: (l) => `Every ${[30, 24, 18][l - 1]} kills, a death wave hits everything for 150 damage` },
  { id: 'treasure', name: 'Treasure Hunter', rarity: 'rare', kind: 'mod', max: 2, desc: () => 'Chests come 25% sooner and hold rarer items' },
  // ---------------------------------------------------------------- ultimates (pick one per run, then upgrade it)
  { id: 'horizon', name: 'Event Horizon', rarity: 'ultimate', kind: 'ultimate', max: 5, desc: (l) => (l === 1 ? 'A black hole follows your cursor, crushing logos and swallowing XP orbs. Clicking drops a gravity well that drags enemies into it. Damage grows with the level' : '+15% radius, +35% damage, stronger pull, longer and wider wells') },
  { id: 'rage', name: 'Combo', rarity: 'ultimate', kind: 'ultimate', max: 5, desc: (l) => (l === 1 ? 'Every kill adds to your combo (up to 50): each point +3% damage. Go 2.5s without a kill and the whole combo is lost' : '+1.5% damage per combo point, +0.5s to keep it') },
  { id: 'sentinel', name: 'Sentinel', rarity: 'ultimate', kind: 'ultimate', max: 5, desc: (l) => (l === 1 ? 'Hold still: a laser locks on the strongest enemy and grows the longer you stay — thicker, then kills explode, then it pierces to the edge. Moving or getting hit resets it' : '+30% damage, faster charge, every stage comes sooner') },
];
export const BY_ID = Object.fromEntries(UPGRADES.map((u) => [u.id, u])) as Record<UpgradeId, Upgrade>;

export const RARITY: Record<Rarity, { weight: number; label: string; color: string }> = {
  common: { weight: 60, label: 'COMMON', color: '#c8d0d8' },
  rare: { weight: 28, label: 'RARE', color: '#4fb4ff' },
  epic: { weight: 10, label: 'EPIC', color: '#c472ff' },
  legendary: { weight: 2, label: 'LEGENDARY', color: '#ffb22e' },
  evolution: { weight: 0, label: 'EVOLUTION', color: '#ffe066' },
  ultimate: { weight: 0, label: 'ULTIMATE', color: '#ff3df0' },
};
export const SLOTS = { weapon: 5, mod: 7 };
export const ULT_LEVEL = 6; // ultimates can be offered from this player level

export type Levels = Partial<Record<UpgradeId, number>>;
export const lv = (L: Levels, id: UpgradeId) => L[id] ?? 0;

/** the most a given upgrade can reach right now (Heavy Rounds caps Rapid Fire at 3) */
const capOf = (L: Levels, u: Upgrade) => (u.id === 'rapid' && lv(L, 'heavy') > 0 ? 3 : u.max);

/** the ultimate this run has, if any */
export const ultOf = (L: Levels): UltId | null => ULTS.find((u) => lv(L, u) > 0) ?? null;

export function eligible(L: Levels, u: Upgrade, plvl = 99): boolean {
  const cur = lv(L, u.id);
  if (cur >= capOf(L, u)) return false;
  if (u.kind === 'ultimate') {
    // one per run: once chosen, only that one keeps coming (to upgrade it)
    const owned = ultOf(L);
    return owned ? owned === u.id : plvl >= ULT_LEVEL;
  }
  if (u.kind === 'evolution') {
    const n = u.needs!;
    return n.max.every((id) => lv(L, id) >= BY_ID[id].max) && (n.own ?? []).every((id) => lv(L, id) > 0);
  }
  // mutually exclusive picks
  if (u.id === 'glass' && lv(L, 'fortress')) return false;
  if (u.id === 'fortress' && lv(L, 'glass')) return false;
  if (u.id === 'heavy' && lv(L, 'rapid') > 3) return false;
  // a new upgrade needs a free slot of its kind
  if (cur === 0 && (u.kind === 'weapon' || u.kind === 'mod')) {
    const used = UPGRADES.filter((o) => o.kind === u.kind && lv(L, o.id) > 0).length;
    if (used >= SLOTS[u.kind]) return false;
  }
  return true;
}

export type Card = { kind: 'upgrade'; id: UpgradeId; next: number } | { kind: 'fallback'; id: 'score' | 'heal' };

export interface RollCtx {
  plvl: number;
  inv: ItemInst[];
  /** how often each upgrade was offered lately (fades over the run): keeps the choices varied */
  recent: Map<string, number>;
  /** no ultimate offered since this many level-ups (forces one in eventually) */
  ultDrought: number;
}

/** three different cards; an evolution that just became available always takes one slot;
 *  at most one ultimate per roll (two different ones could never both be kept anyway) */
export function rollCards(L: Levels, luck: number, ctx: RollCtx, rand = Math.random): Card[] {
  const pool = UPGRADES.filter((u) => eligible(L, u, ctx.plvl));
  const cards: Card[] = [];
  const evo = pool.filter((u) => u.kind === 'evolution');
  if (evo.length) { const u = evo[Math.floor(rand() * evo.length)]; cards.push({ kind: 'upgrade', id: u.id, next: 1 }); }
  // the ultimate slot: before one is chosen, sometimes (and surely after a long drought) one of the three;
  // once chosen, its next level turns up regularly
  const ults = pool.filter((u) => u.kind === 'ultimate');
  const owned = ultOf(L);
  if (ults.length) {
    const chance = owned ? 0.3 : ctx.ultDrought >= 4 ? 1 : 0.22;
    if (rand() < chance) { const u = ults[Math.floor(rand() * ults.length)]; cards.push({ kind: 'upgrade', id: u.id, next: lv(L, u.id) + 1 }); }
  }
  // synergy pull: a part of a synergy you've half-built comes up more often
  const partBoost = new Map<string, number>();
  for (const syn of SYNERGIES) {
    const have = syn.parts.filter((p) => partTier(L, ctx.inv, p) > 0).length;
    if (!have || have === syn.parts.length) continue;
    for (const p of syn.parts) if (!p.startsWith('item:') && !lv(L, p as UpgradeId)) partBoost.set(p, Math.max(partBoost.get(p) ?? 1, 1 + 0.6 * have));
  }
  const rest = pool.filter((u) => u.kind !== 'evolution' && u.kind !== 'ultimate');
  const w = (u: Upgrade) => {
    const base = RARITY[u.rarity].weight;
    // luck moves weight from common towards the rarer tiers
    const k = u.rarity === 'common' ? 1 - 0.25 * luck : 1 + luck * (u.rarity === 'rare' ? 0.5 : 1);
    // owned upgrades come up a little more often (builds can finish), recently seen ones less
    const seen = Math.pow(0.55, ctx.recent.get(u.id) ?? 0);
    return base * Math.max(0.1, k) * (lv(L, u.id) > 0 ? 1.35 : 1) * (partBoost.get(u.id) ?? 1) * seen;
  };
  while (cards.length < 3 && rest.length) {
    const total = rest.reduce((sum, u) => sum + w(u), 0);
    let r = rand() * total;
    let pick = rest[rest.length - 1];
    for (const u of rest) { r -= w(u); if (r <= 0) { pick = u; break; } }
    rest.splice(rest.indexOf(pick), 1);
    cards.push({ kind: 'upgrade', id: pick.id, next: lv(L, pick.id) + 1 });
  }
  // nothing left to offer: score or a life instead
  if (cards.length < 3) cards.push({ kind: 'fallback', id: 'heal' });
  while (cards.length < 3) cards.push({ kind: 'fallback', id: 'score' });
  return cards;
}

/** XP needed to go from level n to n + 1 */
// steeper than the enemy flow: early levels come quickly (build up), later ones have to be earned:
// 8, 11, 15 … 23 at level 5, 46 at 10, 75 at 15, 109 at 20, 149 at 25
export const xpNeed = (n: number) => Math.round(5 + 3 * n + 0.11 * n * n);

export interface Stats {
  dmgMul: number; // all weapons
  fireInterval: number; // s between Blaster volleys
  cdMul: number; // every other weapon's cooldown
  bulletDmg: number;
  bullets: number;
  spread: number; // rad between bullets
  pierce: number;
  pierceFalloff: number;
  bounces: number;
  crit: number;
  critMult: number;
  magnet: number; // px
  gravity: boolean;
  xpBonus: number; // flat XP per orb (Gravity Well)
  bulletSpeed: number; // px/s
  range: number; // px
  bulletSize: number; // px
  explosiveChance: number;
  explosiveR: number;
  blastMul: number; // radius of every explosion
  blastDmgMul: number;
  aftershock: number; // 0 = none, else damage fraction of the repeat
  cluster: boolean;
  back: number;
  split: boolean;
  overcharge: boolean;
  thunder: boolean;
  seeker: number; // rad/s bullets turn towards targets
  venom: number; // fraction of hit damage dealt again as poison over 3 s
  poisonMul: number;
  executioner: number; // bonus vs targets under half health
  berserk: number; // bonus per lost life
  adrenaline: number; // fire-rate bonus per 10 logos
  shrapnel: { r: number } | null;
  slipstream: number; // fire / cooldown bonus while moving fast
  thorns: { dps: number; r: number } | null;
  repulse: { every: number; r: number; dmg: number } | null;
  afterburner: { dps: number; life: number } | null;
  vacuum: { every: number } | null;
  study: number; // chance an orb counts double
  regen: number; // s per regained life, 0 = none
  enemySpeed: number; // multiplier on logo speed
  reaper: { every: number; dmg: number } | null;
  chestMul: number; // time between chests
  itemLuck: number;
  bangR: number;
  bangCd: number; // s
  bangDmg: number;
  xpMul: number;
  scoreMul: number;
  bossMul: number;
  rerolls: number;
  luck: number;
  overflowPlus: number;
  overflowTimePlus: number; // ms
  maxLives: number;
  shieldCd: number; // s, 0 = no shield
  secondWind: boolean;
  orbit: { n: number; r: number; speed: number; dmg: number; every: number; chill: boolean } | null;
  homing: { n: number; every: number; dmg: number; r: number } | null;
  chain: { jumps: number; every: number; dmg: number } | null;
  drone: { n: number; every: number; dmg: number; missiles: boolean } | null;
  spiral: { n: number; every: number } | null;
  laser: { every: number; dmg: number } | null;
  mines: { every: number; dmg: number; r: number; minis: number } | null;
  saw: { n: number; dmg: number } | null;
  frost: { every: number; r: number; slow: number; dur: number } | null;
  boomerang: { n: number; every: number; dmg: number; range: number; size: number } | null;
  scatter: { n: number; every: number; dmg: number } | null;
  aura: { every: number; r: number; dmg: number; poison: boolean; slow: number } | null;
  meteor: { n: number; every: number; dmg: number; r: number } | null;
  rod: { every: number } | null; // Lightning Rod item
  /** the one ultimate of the run */
  ult: UltId | null;
  horizon: { r: number; dps: number; pull: number; lv: number } | null;
  rage: { max: number; per: number; keep: number } | null;
  sentinel: { charge: number; dps: number; width: number; stageTimes: [number, number, number] } | null;
  /** active synergies → tier */
  syn: Partial<Record<SynId, number>>;
}

export function computeStats(L: Levels, inv: ItemInst[] = []): Stats {
  const g = (id: UpgradeId) => lv(L, id);
  const it = (id: Parameters<typeof sumItem>[1]) => sumItem(inv, id) / 100;
  const syn = synergyTiers(L, inv);
  const sy = (id: SynId) => syn[id] ?? 0;
  const dmgMul = (1 + 0.15 * g('dmg')) * (1 + 0.35 * g('heavy')) * (g('glass') ? 1.6 : 1) * (g('fortress') ? 0.85 : 1) * (1 + it('whetstone'));
  const cdMul = Math.pow(0.93, g('haste')) * (1 - Math.min(0.6, it('hourglass')));
  const crit = g('crit');
  const blastMul = (1 + 0.15 * g('bigblast')) * (1 + it('powder')) * (sy('firestorm') ? 1.1 + 0.05 * sy('firestorm') : 1);
  const venom = (g('venom') ? 0.15 + 0.1 * g('venom') : 0) + it('vial');
  const ult = ultOf(L);
  const u = ult ? g(ult) : 0;
  const droneLv = g('drone');
  const spare = sumItem(inv, 'sparedrone');
  const drone = droneLv || spare ? {
    n: (droneLv ? 1 + (droneLv >= 2 ? 1 : 0) + (droneLv >= 5 ? 1 : 0) : 0) + inv.filter((x) => x.id === 'sparedrone').length,
    every: (droneLv >= 3 ? 1 / 1.5 : 1) * (sy('orbital') ? 1 / (1.3 + 0.1 * sy('orbital')) : 1),
    dmg: (droneLv ? (droneLv >= 4 ? 25 : 15) : spare / Math.max(1, inv.filter((x) => x.id === 'sparedrone').length)) * dmgMul,
    missiles: !!g('gunship'),
  } : null;
  return {
    dmgMul,
    fireInterval: (0.45 * Math.pow(0.9, g('rapid'))) / Math.pow(0.9, g('heavy')) / (1 + it('battery')),
    cdMul,
    bulletDmg: 34 * dmgMul,
    bullets: 1 + g('multi'),
    spread: (10 * Math.PI) / 180,
    pierce: g('pierce'),
    pierceFalloff: 0.85,
    bounces: g('bounce'),
    crit: crit * 0.06 + g('deadeye') * 0.04 + it('coin'),
    critMult: 2 + crit * 0.1 + g('deadeye') * 0.25 + (sy('sharpshooter') ? 0.2 + 0.05 * sy('sharpshooter') : 0),
    magnet: 80 * (1 + 0.4 * g('magnet')) * (1 + it('lodestone')),
    gravity: !!g('gravity'),
    xpBonus: g('gravity') ? 1 : 0,
    bulletSpeed: 900 * (1 + 0.25 * g('velocity')) * (1 + it('scope')),
    range: 600 * (1 + 0.25 * g('velocity')) * (1 + it('scope')),
    bulletSize: 4 * (1 + 0.25 * g('heavy')),
    explosiveChance: g('explosive') * 0.25 + (sy('powderkeg') ? 0.1 + 0.05 * sy('powderkeg') : 0),
    explosiveR: g('explosive') ? 50 + g('explosive') * 10 : 0,
    blastMul,
    blastDmgMul: 1 + it('powder'),
    aftershock: g('aftershock') ? (g('aftershock') === 1 ? 0.45 : 0.7) : 0,
    cluster: !!g('cluster') || !!sy('powderkeg'),
    back: g('back'),
    split: !!g('split'),
    overcharge: !!g('overcharge'),
    thunder: !!g('thunder'),
    seeker: g('seeker') ? (g('seeker') === 1 ? 2.2 : 4.5) * (sy('hunter') ? 1.6 : 1) : 0,
    venom,
    poisonMul: sy('neurotoxin') ? 1.4 + 0.1 * sy('neurotoxin') : 1,
    executioner: 0.25 * g('executioner'),
    berserk: 0.2 * g('berserk'),
    adrenaline: 0.04 * g('adrenaline'),
    shrapnel: g('shrapnel') ? { r: 30 + 15 * g('shrapnel') } : null,
    slipstream: 0.15 * g('slipstream'),
    thorns: g('thorns') ? { dps: 35 * g('thorns') * dmgMul, r: 34 * (sy('iron') ? 1.3 + 0.1 * sy('iron') : 1) } : null,
    repulse: g('repulse') ? { every: (6 - 0.8 * (g('repulse') - 1)) * cdMul, r: 200 * (1 + 0.15 * (g('repulse') - 1)), dmg: 25 * dmgMul * (sy('iron') ? 2 + sy('iron') : 1) } : null,
    afterburner: g('afterburner') ? {
      dps: 30 * (1 + 0.3 * (g('afterburner') - 1)) * dmgMul * (sy('afterimage') ? 1.5 + 0.25 * sy('afterimage') : 1),
      life: (1 + 0.15 * (g('afterburner') - 1)) * (sy('afterimage') ? 1.6 : 1),
    } : null,
    vacuum: g('vacuum') ? { every: [14, 11, 8][g('vacuum') - 1] } : null,
    study: 0.15 * g('study'),
    regen: g('regen') ? (g('regen') === 1 ? 120 : 85) : 0,
    enemySpeed: Math.max(0.5, Math.pow(0.92, g('timewarp')) * (1 - it('charm'))),
    reaper: g('reaper') ? { every: [30, 24, 18][g('reaper') - 1], dmg: 150 * dmgMul } : null,
    chestMul: Math.pow(0.75, g('treasure')),
    itemLuck: g('treasure') * 0.8,
    bangR: 120 * (1 + 0.15 * g('bang')) * blastMul,
    bangCd: 2.5 - 0.3 * g('bang'),
    bangDmg: 60 * dmgMul,
    xpMul: (1 + 0.12 * g('scholar')) * (1 + it('tome')),
    scoreMul: (1 + 0.1 * g('bounty')) * (1 + it('crown')),
    bossMul: (1 + 0.25 * g('bosshunter')) * (1 + it('crown')),
    rerolls: 1 + g('fortune') + sumItem(inv, 'clover'),
    luck: g('fortune') * 0.5 + inv.filter((x) => x.id === 'clover').length * 0.35,
    overflowPlus: 10 * g('buffer') + (g('fortress') ? 20 : 0),
    overflowTimePlus: 1000 * g('buffer'),
    maxLives: (g('glass') ? 2 : g('fortress') ? 4 : 3) + g('vitality') + sumItem(inv, 'locket'),
    shieldCd: g('shield') ? [90, 70, 50][g('shield') - 1] : 0,
    secondWind: !!g('secondwind'),
    orbit: g('orbit') ? (g('halo')
      ? { n: 10, r: 110, speed: 4.8, dmg: 20 * (1 + 0.1 * (g('orbit') - 1)) * 1.5 * dmgMul, every: 0.3, chill: false }
      : { n: g('orbit') + 1, r: 90, speed: 3, dmg: 20 * (1 + 0.1 * (g('orbit') - 1)) * dmgMul, every: 0.5, chill: false }) : null,
    homing: g('homing') ? {
      n: 1 + (g('homing') >= 3 ? 1 : 0) + (g('homing') >= 5 ? 1 : 0) + (sy('hunter') ? 1 : 0),
      every: (2.5 - 0.2 * [0, 1, 1, 2, 2][g('homing') - 1]) * cdMul,
      dmg: 60 * (1 + 0.15 * [0, 1, 1, 2, 2][g('homing') - 1]) * dmgMul * (sy('hunter') ? 1.2 + 0.1 * sy('hunter') : 1),
      r: 50,
    } : null,
    chain: g('chain') ? { jumps: g('chain') + 2 + (sy('conductor') ? 1 + sy('conductor') : 0), every: 3 * cdMul, dmg: 40 * dmgMul } : null,
    drone,
    spiral: g('spiral') ? { n: 4 + g('spiral') * 4, every: 4 * cdMul } : null,
    laser: g('laser') ? { every: (3 - 0.4 * (g('laser') - 1)) * cdMul, dmg: 80 * (1 + 0.25 * (g('laser') - 1)) * dmgMul } : null,
    mines: g('mines') ? { every: (3 - 0.3 * (g('mines') - 1)) * cdMul, dmg: 90 * (1 + 0.2 * (g('mines') - 1)) * dmgMul, r: 100 * (1 + 0.2 * (g('mines') - 1)), minis: sy('firestorm') ? 1 + sy('firestorm') : 0 } : null,
    saw: g('saw') ? { n: Math.min(3, g('saw')), dmg: 30 * (g('saw') >= 4 ? 1.4 : 1) * dmgMul } : null,
    frost: g('frost') ? { every: 6 * cdMul, r: 160 * (1 + 0.2 * (g('frost') - 1)), slow: 0.4, dur: 2 + 0.5 * (g('frost') - 1) } : null,
    boomerang: g('boomerang') ? {
      n: 1 + (g('boomerang') >= 3 ? 1 : 0) + (g('boomerang') >= 5 ? 1 : 0) + (sy('rang') ? 1 : 0),
      every: 2 * cdMul,
      dmg: 45 * (1 + 0.2 * [0, 1, 1, 2, 2][g('boomerang') - 1]) * dmgMul * (1 + 0.2 * sy('rang')),
      range: 260 * (1 + 0.1 * [0, 1, 1, 2, 2][g('boomerang') - 1]),
      size: sy('rang') ? 1.35 : 1,
    } : null,
    scatter: g('scatter') ? { n: 4 + 2 * g('scatter'), every: (1.8 - 0.15 * (g('scatter') - 1)) * cdMul, dmg: 22 * dmgMul } : null,
    aura: g('aura') ? { every: 0.5, r: 100 * (1 + 0.15 * (g('aura') - 1)), dmg: 12 * (1 + 0.2 * (g('aura') - 1)) * dmgMul, poison: !!sy('toxic'), slow: 0 } : null,
    meteor: g('meteor') ? { n: 1 + g('meteor') + sy('meteorstorm'), every: 4 * cdMul, dmg: 110 * (1 + 0.15 * (g('meteor') - 1)) * dmgMul, r: 90 * (sy('meteorstorm') ? 1.25 : 1) } : null,
    rod: hasItem(inv, 'rod') ? { every: Math.min(...inv.filter((x) => x.id === 'rod').map((x) => sumItem([x], 'rod'))) * (sy('conductor') ? 0.7 : 1) } : null,
    ult,
    horizon: ult === 'horizon' ? { r: 90 * (1 + 0.15 * (u - 1)), dps: 110 * (1 + 0.35 * (u - 1)) * dmgMul, pull: 1 + 0.3 * (u - 1), lv: u } : null,
    // Combo: up to 50 points, each worth `per` extra damage (×2.5 at level 1 full combo, ×4 at level 5)
    rage: ult === 'rage' ? { max: 50, per: 0.03 + 0.015 * (u - 1), keep: 2.5 + 0.5 * (u - 1) } : null,
    // stage 2 / 3 / 4 after holding still this long past the charge (upgrades shorten the wait)
    sentinel: ult === 'sentinel' ? { charge: Math.max(0.4, 1 - 0.12 * (u - 1)), dps: 240 * (1 + 0.3 * (u - 1)) * dmgMul, width: 10 + 2 * (u - 1), stageTimes: [2.5, 5, 8].map((v) => v * (1 - 0.1 * (u - 1))) as [number, number, number] } : null,
    syn,
  };
}
