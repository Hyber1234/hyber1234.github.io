/**
 * The shop (survival mode): bosses drop coins; at the shop (bottom right, or B) you spend them on
 * exclusive boosts you can't get anywhere else. Each run stocks 6 of the 20, and you may buy three.
 * A bought boost changes the run's stats after everything else (applyShop), so it stacks with cards.
 */
import type { Stats } from './upgrades';

export type ShopId =
  | 'goldfang' | 'overclock' | 'twinbarrel' | 'phasecore' | 'stormheart' | 'aegis' | 'heartcrystal' | 'midas' | 'eagleeye' | 'quicksilver'
  | 'hydra' | 'sawstorm' | 'warlord' | 'nova' | 'timestop' | 'xpcrown' | 'droneswarm' | 'vampire' | 'thornmail' | 'magnetar';
export interface ShopItem { id: ShopId; name: string; price: number; desc: string }

export const SHOP_ITEMS: ShopItem[] = [
  { id: 'goldfang', name: 'Golden Fang', price: 9, desc: '+40% damage for every weapon, ultimates included' },
  { id: 'overclock', name: 'Overclocked Core', price: 7, desc: 'The Blaster fires 35% faster' },
  { id: 'twinbarrel', name: 'Twin Barrel', price: 8, desc: '+2 Blaster bullets with every shot' },
  { id: 'phasecore', name: 'Phase Rounds', price: 7, desc: 'Bullets pass through 3 more enemies and lose no damage doing it' },
  { id: 'stormheart', name: 'Storm Heart', price: 8, desc: 'Lightning chains through 6+ enemies every 2s (adds the weapon if you lack it)' },
  { id: 'aegis', name: 'Aegis Plate', price: 10, desc: 'A shield blocks a lost life, recharging every 30s' },
  { id: 'heartcrystal', name: 'Heart Crystal', price: 9, desc: '+2 max lives' },
  { id: 'midas', name: 'Midas Touch', price: 6, desc: '+50% score, and bosses drop twice the coins' },
  { id: 'eagleeye', name: "Eagle's Eye", price: 8, desc: '+20% crit chance, crits deal 3×' },
  { id: 'quicksilver', name: 'Quicksilver', price: 8, desc: 'Every weapon cooldown −30%, the click blast too' },
  { id: 'hydra', name: 'Hydra Launcher', price: 9, desc: '+2 homing missiles per volley (adds the weapon if you lack it)' },
  { id: 'sawstorm', name: 'Sawstorm', price: 8, desc: '+3 saw blades circling you, 60% more blade damage' },
  { id: 'warlord', name: 'War Banner', price: 7, desc: 'Double damage to bosses, Wardens and megabosses' },
  { id: 'nova', name: 'Nova Bloom', price: 8, desc: 'Every explosion is 50% bigger and hits 50% harder' },
  { id: 'timestop', name: 'Chronoshard', price: 9, desc: 'Every enemy moves 25% slower' },
  { id: 'xpcrown', name: 'Sage Crown', price: 6, desc: '+50% XP, and 30% of orbs count double' },
  { id: 'droneswarm', name: 'Drone Swarm', price: 9, desc: '+2 drones that hit hard (adds the weapon if you lack it)' },
  { id: 'vampire', name: 'Vampire Fang', price: 10, desc: 'Regain a lost life every 60s' },
  { id: 'thornmail', name: 'Thorn Mail', price: 6, desc: 'Logos touching your cursor take 140 damage a second' },
  { id: 'magnetar', name: 'Magnetar', price: 5, desc: 'XP flies to you from three times as far' },
];
export const SHOP_BY_ID = Object.fromEntries(SHOP_ITEMS.map((i) => [i.id, i])) as Record<ShopId, ShopItem>;
export const SHOP_STOCK = 6, SHOP_BUYS = 3;

/** six different boosts for this run */
export function rollStock(): ShopId[] {
  const ids = SHOP_ITEMS.map((i) => i.id);
  for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  return ids.slice(0, SHOP_STOCK);
}

/** apply the bought boosts on top of the run's stats */
export function applyShop(s: Stats, own: Set<ShopId>): Stats {
  if (!own.size) return s;
  const has = (id: ShopId) => own.has(id);
  const d = s.dmgMul;
  if (has('goldfang')) s.extraDmg *= 1.4;
  if (has('overclock')) s.fireInterval /= 1.35;
  if (has('twinbarrel')) s.bullets += 2;
  if (has('phasecore')) { s.pierce += 3; s.pierceFalloff = 1; }
  if (has('stormheart')) s.chain = s.chain ? { ...s.chain, jumps: Math.max(s.chain.jumps, 6), every: Math.min(s.chain.every, 2) } : { jumps: 6, every: 2, dmg: 50 * d };
  if (has('aegis')) s.shieldCd = s.shieldCd ? Math.min(s.shieldCd, 30) : 30;
  if (has('heartcrystal')) s.maxLives += 2;
  if (has('midas')) s.scoreMul *= 1.5;
  if (has('eagleeye')) { s.crit += 0.2; s.critMult = Math.max(s.critMult, 3); }
  if (has('quicksilver')) {
    for (const k of ['homing', 'chain', 'spiral', 'laser', 'mines', 'boomerang', 'scatter', 'meteor', 'frost', 'rod'] as const) {
      const w = s[k] as { every: number } | null;
      if (w) (s as unknown as Record<string, unknown>)[k] = { ...w, every: w.every * 0.7 };
    }
    s.bangCd *= 0.7;
  }
  if (has('hydra')) s.homing = s.homing ? { ...s.homing, n: s.homing.n + 2 } : { n: 2, every: 2.2, dmg: 70 * d, r: 55 };
  if (has('sawstorm')) s.saw = s.saw ? { n: s.saw.n + 3, dmg: s.saw.dmg * 1.6 } : { n: 3, dmg: 48 * d };
  if (has('warlord')) s.bossMul *= 2;
  if (has('nova')) { s.blastMul *= 1.5; s.blastDmgMul *= 1.5; s.bangR *= 1.5; s.explosiveR *= 1.5; if (s.mines) s.mines = { ...s.mines, r: s.mines.r * 1.5 }; if (s.meteor) s.meteor = { ...s.meteor, r: s.meteor.r * 1.5 }; }
  if (has('timestop')) s.enemySpeed *= 0.75;
  if (has('xpcrown')) { s.xpMul *= 1.5; s.study += 0.3; }
  if (has('droneswarm')) s.drone = s.drone ? { ...s.drone, n: s.drone.n + 2 } : { n: 2, every: 1, dmg: 45 * d, missiles: false };
  if (has('vampire')) s.regen = s.regen ? Math.min(s.regen, 60) : 60;
  if (has('thornmail')) s.thorns = { dps: Math.max(s.thorns?.dps ?? 0, 140 * d), r: Math.max(s.thorns?.r ?? 0, 44) };
  if (has('magnetar')) s.magnet *= 3;
  return s;
}
