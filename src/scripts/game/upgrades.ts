/**
 * Survival-mode upgrade catalogue: every upgrade the level-up screen can offer, their rarities,
 * level caps, exclusions and evolutions, and `computeStats()` which turns the owned levels
 * into the numbers the weapons use.
 *
 * Damage is in HP: a basic logo at the start of a run has 100 HP.
 */
export type Rarity = 'common' | 'rare' | 'epic' | 'legendary' | 'evolution';
/** weapon = a new attack (max 4 at once); mod = a stat / behaviour upgrade (max 6 at once);
 *  legendary and evolution cards take no slot */
export type Kind = 'weapon' | 'mod' | 'legendary' | 'evolution';

export type UpgradeId =
  | 'dmg' | 'rapid' | 'multi' | 'pierce' | 'bounce' | 'crit' | 'magnet' | 'orbit' | 'homing' | 'chain' | 'explosive' | 'drone' | 'bang'
  | 'velocity' | 'heavy' | 'back' | 'spiral' | 'split' | 'laser' | 'mines' | 'saw' | 'frost'
  | 'shield' | 'buffer' | 'secondwind' | 'scholar' | 'fortune' | 'bounty' | 'bosshunter'
  | 'overcharge' | 'glass' | 'fortress'
  | 'thunder' | 'cluster' | 'halo' | 'gunship' | 'gravity';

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
  { id: 'frost', name: 'Frost Nova', rarity: 'rare', kind: 'weapon', max: 3, desc: (l) => (l === 1 ? 'Every 6s, slows enemies within 160px by 40% for 2s' : '+20% radius, +0.5s slow') },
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
];
export const BY_ID = Object.fromEntries(UPGRADES.map((u) => [u.id, u])) as Record<UpgradeId, Upgrade>;

export const RARITY: Record<Rarity, { weight: number; label: string; color: string }> = {
  common: { weight: 60, label: 'COMMON', color: '#c8d0d8' },
  rare: { weight: 28, label: 'RARE', color: '#4fb4ff' },
  epic: { weight: 10, label: 'EPIC', color: '#c472ff' },
  legendary: { weight: 2, label: 'LEGENDARY', color: '#ffb22e' },
  evolution: { weight: 0, label: 'EVOLUTION', color: '#ffe066' },
};
export const SLOTS = { weapon: 4, mod: 6 };

export type Levels = Partial<Record<UpgradeId, number>>;
export const lv = (L: Levels, id: UpgradeId) => L[id] ?? 0;

/** the most a given upgrade can reach right now (Heavy Rounds caps Rapid Fire at 3) */
const capOf = (L: Levels, u: Upgrade) => (u.id === 'rapid' && lv(L, 'heavy') > 0 ? 3 : u.max);

export function eligible(L: Levels, u: Upgrade): boolean {
  const cur = lv(L, u.id);
  if (cur >= capOf(L, u)) return false;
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

/** three different cards; an evolution that just became available always takes one slot */
export function rollCards(L: Levels, luck: number, rand = Math.random): Card[] {
  const pool = UPGRADES.filter((u) => eligible(L, u));
  const cards: Card[] = [];
  const evo = pool.filter((u) => u.kind === 'evolution');
  if (evo.length) { const u = evo[Math.floor(rand() * evo.length)]; cards.push({ kind: 'upgrade', id: u.id, next: 1 }); }
  const rest = pool.filter((u) => u.kind !== 'evolution');
  const w = (u: Upgrade) => {
    const base = RARITY[u.rarity].weight;
    // luck moves weight from common towards the rarer tiers
    const k = u.rarity === 'common' ? 1 - 0.25 * luck : 1 + luck * (u.rarity === 'rare' ? 0.5 : 1);
    // upgrades already owned come up a little more often, so builds can finish
    return base * Math.max(0.1, k) * (lv(L, u.id) > 0 ? 1.4 : 1);
  };
  while (cards.length < 3 && rest.length) {
    const total = rest.reduce((s, u) => s + w(u), 0);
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
// grows about as fast as the enemy flow (difficulty follows the level), so levels keep coming at
// a steady pace: 8, 11, 13 … 31 at level 10, 56 at level 20
export const xpNeed = (n: number) => Math.round(6 + 2.5 * n);

export interface Stats {
  dmgMul: number; // all weapons
  fireInterval: number; // s between Blaster volleys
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
  cluster: boolean;
  back: number;
  split: boolean;
  overcharge: boolean;
  thunder: boolean;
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
  orbit: { n: number; r: number; speed: number; dmg: number; every: number } | null;
  homing: { n: number; every: number; dmg: number; r: number } | null;
  chain: { jumps: number; every: number; dmg: number } | null;
  drone: { n: number; every: number; dmg: number; missiles: boolean } | null;
  spiral: { n: number; every: number } | null;
  laser: { every: number; dmg: number } | null;
  mines: { every: number; dmg: number; r: number } | null;
  saw: { n: number; dmg: number } | null;
  frost: { every: number; r: number; slow: number; dur: number } | null;
}

export function computeStats(L: Levels): Stats {
  const g = (id: UpgradeId) => lv(L, id);
  const dmgMul = (1 + 0.15 * g('dmg')) * (1 + 0.35 * g('heavy')) * (g('glass') ? 1.6 : 1) * (g('fortress') ? 0.85 : 1);
  const crit = g('crit');
  return {
    dmgMul,
    fireInterval: (0.45 * Math.pow(0.9, g('rapid'))) / Math.pow(0.9, g('heavy')),
    bulletDmg: 34 * dmgMul,
    bullets: 1 + g('multi'),
    spread: (10 * Math.PI) / 180,
    pierce: g('pierce'),
    pierceFalloff: 0.85,
    bounces: g('bounce'),
    crit: crit * 0.06,
    critMult: 2 + crit * 0.1,
    magnet: 80 * (1 + 0.4 * g('magnet')),
    gravity: !!g('gravity'),
    xpBonus: g('gravity') ? 1 : 0,
    bulletSpeed: 900 * (1 + 0.25 * g('velocity')),
    range: 600 * (1 + 0.25 * g('velocity')),
    bulletSize: 4 * (1 + 0.25 * g('heavy')),
    explosiveChance: g('explosive') * 0.25,
    explosiveR: g('explosive') ? 50 + g('explosive') * 10 : 0,
    cluster: !!g('cluster'),
    back: g('back'),
    split: !!g('split'),
    overcharge: !!g('overcharge'),
    thunder: !!g('thunder'),
    bangR: 120 * (1 + 0.15 * g('bang')),
    bangCd: 2.5 - 0.3 * g('bang'),
    bangDmg: 60 * dmgMul,
    xpMul: 1 + 0.12 * g('scholar'),
    scoreMul: 1 + 0.1 * g('bounty'),
    bossMul: 1 + 0.25 * g('bosshunter'),
    rerolls: 1 + g('fortune'),
    luck: g('fortune') * 0.5,
    overflowPlus: 10 * g('buffer') + (g('fortress') ? 20 : 0),
    overflowTimePlus: 1000 * g('buffer'),
    maxLives: g('glass') ? 2 : g('fortress') ? 4 : 3,
    shieldCd: g('shield') ? [90, 70, 50][g('shield') - 1] : 0,
    secondWind: !!g('secondwind'),
    orbit: g('orbit') ? (g('halo')
      ? { n: 10, r: 110, speed: 4.8, dmg: 20 * (1 + 0.1 * (g('orbit') - 1)) * 1.5 * dmgMul, every: 0.3 }
      : { n: g('orbit') + 1, r: 90, speed: 3, dmg: 20 * (1 + 0.1 * (g('orbit') - 1)) * dmgMul, every: 0.5 }) : null,
    homing: g('homing') ? {
      n: 1 + (g('homing') >= 3 ? 1 : 0) + (g('homing') >= 5 ? 1 : 0),
      every: 2.5 - 0.2 * [0, 1, 1, 2, 2][g('homing') - 1],
      dmg: 60 * (1 + 0.15 * [0, 1, 1, 2, 2][g('homing') - 1]) * dmgMul,
      r: 50,
    } : null,
    chain: g('chain') ? { jumps: g('chain') + 2, every: 3, dmg: 40 * dmgMul } : null,
    drone: g('drone') ? {
      n: 1 + (g('drone') >= 2 ? 1 : 0) + (g('drone') >= 5 ? 1 : 0),
      every: g('drone') >= 3 ? 1 / 1.5 : 1,
      dmg: (g('drone') >= 4 ? 25 : 15) * dmgMul,
      missiles: !!g('gunship'),
    } : null,
    spiral: g('spiral') ? { n: 4 + g('spiral') * 4, every: 4 } : null,
    laser: g('laser') ? { every: 3 - 0.4 * (g('laser') - 1), dmg: 80 * (1 + 0.25 * (g('laser') - 1)) * dmgMul } : null,
    mines: g('mines') ? { every: 3 - 0.3 * (g('mines') - 1), dmg: 90 * (1 + 0.2 * (g('mines') - 1)) * dmgMul, r: 100 * (1 + 0.2 * (g('mines') - 1)) } : null,
    saw: g('saw') ? { n: Math.min(3, g('saw')), dmg: 30 * (g('saw') >= 4 ? 1.4 : 1) * dmgMul } : null,
    frost: g('frost') ? { every: 6, r: 160 * (1 + 0.2 * (g('frost') - 1)), slow: 0.4, dur: 2 + 0.5 * (g('frost') - 1) } : null,
  };
}
