/**
 * Synergies: owning specific upgrades (and items) together unlocks an extra effect. Each synergy
 * has a tier = the lowest level among its upgrade parts (an item part counts by rarity, 1–4),
 * so it grows as the parts are upgraded. computeStats() reads the tiers; survival.ts announces
 * new ones and shows them in the HUD; the level-up cards hint at the ones a pick would complete.
 */
import type { ItemId, ItemInst } from './items';
import { itemTier } from './items';

export type SynId =
  | 'storm' | 'firestorm' | 'toxic' | 'cryo' | 'iron' | 'bullethell' | 'hunter' | 'rang' | 'afterimage'
  | 'hoard' | 'rite' | 'meteorstorm' | 'orbital'
  | 'conductor' | 'neurotoxin' | 'powderkeg' | 'sharpshooter' | 'clockwork';

/** an upgrade id, or `item:<id>` */
export type Part = string;
export interface Synergy { id: SynId; name: string; parts: Part[]; desc: (tier: number) => string; color: string }

export const SYNERGIES: Synergy[] = [
  { id: 'storm', name: 'Storm Front', parts: ['chain', 'laser'], color: '#50ecff', desc: (t) => `Laser hits arc lightning to ${1 + t} enemies per beam` },
  { id: 'firestorm', name: 'Firestorm', parts: ['explosive', 'mines'], color: '#ff8a2a', desc: (t) => `Mines throw ${1 + t} extra blasts, explosions +${10 + 5 * t}% radius` },
  { id: 'toxic', name: 'Toxic Cloud', parts: ['venom', 'aura'], color: '#46f08c', desc: (t) => `The aura poisons and slows by ${15 + 5 * t}%` },
  { id: 'cryo', name: 'Cryo Shatter', parts: ['frost', 'crit'], color: '#a6e8ff', desc: (t) => `Crits on slowed enemies deal +${30 + 10 * t}% and shatter in a burst` },
  { id: 'iron', name: 'Iron Curtain', parts: ['repulse', 'thorns'], color: '#b8c2cc', desc: (t) => `Repulse hits ${2 + t}× harder, thorns reach ${30 + 10 * t}% further` },
  { id: 'bullethell', name: 'Bullet Hell', parts: ['multi', 'rapid', 'back'], color: '#ffd84a', desc: (t) => `Every 6th volley also fires a ring of ${6 + 2 * t} bullets` },
  { id: 'hunter', name: 'Hunter’s Mark', parts: ['homing', 'seeker'], color: '#ff5fd2', desc: (t) => `+1 missile, missiles +${20 + 10 * t}% damage, bullets steer harder` },
  { id: 'rang', name: 'Return to Sender', parts: ['boomerang', 'bounce'], color: '#ffd84a', desc: (t) => `+1 boomerang, boomerangs +${20 * t}% damage and bigger` },
  { id: 'afterimage', name: 'Afterimage', parts: ['afterburner', 'slipstream'], color: '#ff4048', desc: (t) => `The trail burns ${150 + 25 * t}% as hot and lasts longer` },
  { id: 'hoard', name: 'Scholar’s Hoard', parts: ['vacuum', 'study', 'scholar'], color: '#46f08c', desc: (t) => `Each vacuum pulse grants ${6 + 2 * t}% of a level in XP` },
  { id: 'rite', name: 'Executioner’s Rite', parts: ['executioner', 'crit'], color: '#ff4048', desc: (t) => `Hits on enemies under ${35 + 5 * t}% health always crit` },
  { id: 'meteorstorm', name: 'Meteor Storm', parts: ['meteor', 'bigblast'], color: '#ff8a2a', desc: (t) => `+${t} meteor${t > 1 ? 's' : ''}, meteors +25% radius` },
  { id: 'orbital', name: 'Orbital Command', parts: ['orbit', 'drone'], color: '#50ecff', desc: (t) => `Drones fire ${30 + 10 * t}% faster, shards chill what they cut` },
  // item synergies
  { id: 'conductor', name: 'Conductor', parts: ['chain', 'item:rod'], color: '#50ecff', desc: (t) => `Chains jump ${1 + t} more times, the Rod strikes 30% more often` },
  { id: 'neurotoxin', name: 'Neurotoxin', parts: ['venom', 'item:vial'], color: '#46f08c', desc: (t) => `Poison deals +${40 + 10 * t}% damage` },
  { id: 'powderkeg', name: 'Powder Keg', parts: ['explosive', 'item:powder'], color: '#ff8a2a', desc: (t) => `+${10 + 5 * t}% explosive bullets, every blast throws mini-blasts` },
  { id: 'sharpshooter', name: 'Sharpshooter', parts: ['crit', 'item:scope'], color: '#ffd84a', desc: (t) => `Crits deal +${20 + 5 * t}% and pierce one more enemy` },
  { id: 'clockwork', name: 'Clockwork', parts: ['haste', 'item:hourglass'], color: '#b066ff', desc: (t) => `Every ${Math.max(6, 12 - t)}s all weapon timers reset at once` },
];
export const SYN_BY_ID = Object.fromEntries(SYNERGIES.map((s) => [s.id, s])) as Record<SynId, Synergy>;

/** how strong a part is: an upgrade's level, an item's rarity (1–4), 0 = missing */
export const partTier = (levels: Partial<Record<string, number>>, inv: ItemInst[], part: Part) =>
  part.startsWith('item:') ? itemTier(inv, part.slice(5) as ItemId) : levels[part] ?? 0;

/** active synergies and their tiers */
export function synergyTiers(levels: Partial<Record<string, number>>, inv: ItemInst[]): Partial<Record<SynId, number>> {
  const out: Partial<Record<SynId, number>> = {};
  for (const s of SYNERGIES) {
    let t = Infinity;
    for (const part of s.parts) t = Math.min(t, partTier(levels, inv, part));
    if (t > 0 && t !== Infinity) out[s.id] = Math.min(5, t);
  }
  return out;
}
