/**
 * Survival-mode items: random boosts found in chests. The player carries at most five; each has
 * a rarity that sets its strength. Items feed into computeStats() next to the upgrades, and some
 * of them complete synergies with upgrades (game/synergies.ts).
 */
export type ItemRarity = 'common' | 'rare' | 'epic' | 'legendary';
export type ItemId =
  | 'whetstone' | 'hourglass' | 'coin' | 'scope' | 'battery' | 'lodestone' | 'tome' | 'powder'
  | 'charm' | 'crown' | 'rod' | 'locket' | 'vial' | 'sparedrone' | 'clover';

export interface Item {
  id: ItemId;
  name: string;
  /** strength per rarity: common, rare, epic, legendary */
  v: [number, number, number, number];
  desc: (v: number) => string;
}
export interface ItemInst { id: ItemId; rarity: ItemRarity; uid: number }

export const ITEM_RARITIES: ItemRarity[] = ['common', 'rare', 'epic', 'legendary'];
export const ITEM_RARITY: Record<ItemRarity, { weight: number; label: string; color: string }> = {
  common: { weight: 55, label: 'COMMON', color: '#c8d0d8' },
  rare: { weight: 30, label: 'RARE', color: '#4fb4ff' },
  epic: { weight: 12, label: 'EPIC', color: '#c472ff' },
  legendary: { weight: 3, label: 'LEGENDARY', color: '#ffb22e' },
};
export const INV_MAX = 5;

const p = (v: number) => `${Math.round(v)}%`;
export const ITEMS: Item[] = [
  { id: 'whetstone', name: 'Whetstone', v: [8, 14, 22, 35], desc: (v) => `+${p(v)} damage for every weapon` },
  { id: 'hourglass', name: 'Hourglass', v: [6, 10, 15, 22], desc: (v) => `Weapon cooldowns −${p(v)}` },
  { id: 'coin', name: 'Lucky Coin', v: [4, 7, 11, 16], desc: (v) => `+${p(v)} critical hit chance` },
  { id: 'scope', name: 'Scope', v: [10, 18, 28, 40], desc: (v) => `+${p(v)} bullet speed and range` },
  { id: 'battery', name: 'Battery', v: [7, 12, 18, 26], desc: (v) => `Blaster fires ${p(v)} faster` },
  { id: 'lodestone', name: 'Lodestone', v: [25, 45, 70, 100], desc: (v) => `+${p(v)} XP pickup radius` },
  { id: 'tome', name: 'Old Tome', v: [8, 14, 22, 32], desc: (v) => `+${p(v)} XP` },
  { id: 'powder', name: 'Gunpowder', v: [10, 18, 28, 40], desc: (v) => `Explosions +${p(v)} radius and damage` },
  { id: 'charm', name: 'Frost Charm', v: [4, 7, 11, 16], desc: (v) => `Enemies move ${p(v)} slower` },
  { id: 'crown', name: 'Crown', v: [10, 18, 28, 40], desc: (v) => `+${p(v)} score and damage to bosses` },
  { id: 'rod', name: 'Lightning Rod', v: [6, 4.5, 3.5, 2.5], desc: (v) => `A free lightning chain every ${v}s` },
  { id: 'locket', name: 'Heart Locket', v: [0, 1, 1, 2], desc: (v) => (v ? `+${v} max ${v > 1 ? 'lives' : 'life'}, heals 1 when found` : 'Heals 1 life when found') },
  { id: 'vial', name: 'Venom Vial', v: [10, 16, 24, 35], desc: (v) => `Hits poison for ${p(v)} of their damage over 3s` },
  { id: 'sparedrone', name: 'Spare Drone', v: [12, 16, 22, 30], desc: (v) => `An extra drone that shoots (${v} damage)` },
  { id: 'clover', name: 'Four-Leaf Clover', v: [1, 1, 2, 2], desc: (v) => `+${v} reroll${v > 1 ? 's' : ''}, better odds of rare cards` },
];
export const ITEM_BY_ID = Object.fromEntries(ITEMS.map((i) => [i.id, i])) as Record<ItemId, Item>;
export const itemValue = (it: ItemInst) => ITEM_BY_ID[it.id].v[ITEM_RARITIES.indexOf(it.rarity)];
export const itemDesc = (it: ItemInst) => ITEM_BY_ID[it.id].desc(itemValue(it));

let uid = 1;
/** a random item; `luck` shifts weight to the rarer tiers, `min` sets the lowest rarity */
export function rollItem(luck = 0, min: ItemRarity = 'common', rand = Math.random): ItemInst {
  const it = ITEMS[Math.floor(rand() * ITEMS.length)];
  const from = ITEM_RARITIES.indexOf(min);
  const tiers = ITEM_RARITIES.slice(from);
  const w = tiers.map((r, i) => ITEM_RARITY[r].weight * (i === 0 ? Math.max(0.3, 1 - 0.3 * luck) : 1 + luck * i * 0.6));
  let x = rand() * w.reduce((a, b) => a + b, 0);
  let rarity = tiers[tiers.length - 1];
  for (let i = 0; i < tiers.length; i++) { x -= w[i]; if (x <= 0) { rarity = tiers[i]; break; } }
  return { id: it.id, rarity, uid: uid++ };
}
/** total of one item's values across the inventory (duplicates stack) */
export const sumItem = (inv: ItemInst[], id: ItemId) => inv.reduce((s, it) => s + (it.id === id ? itemValue(it) : 0), 0);
export const hasItem = (inv: ItemInst[], id: ItemId) => inv.some((it) => it.id === id);
/** strength of an item for synergy tiers: its best rarity, 1–4 */
export const itemTier = (inv: ItemInst[], id: ItemId) => inv.reduce((m, it) => (it.id === id ? Math.max(m, ITEM_RARITIES.indexOf(it.rarity) + 1) : m), 0);
