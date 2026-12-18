/**
 * Environments for survival mode. At level 25 the arena turns into a jungle (green, palm trees),
 * at 50 an ice field (blue, crystals), at 75 a hellscape (red, glowing cracks). Each one is painted
 * once as low-resolution pixel art and shown under the game, revealed by a wave from the cursor.
 */
export type Biome = 'jungle' | 'ice' | 'hell';
export const biomeFor = (lvl: number): Biome | null => (lvl >= 75 ? 'hell' : lvl >= 50 ? 'ice' : lvl >= 25 ? 'jungle' : null);
export const BIOME_COLOR: Record<Biome, [number, number, number]> = { jungle: [90, 220, 120], ice: [150, 230, 255], hell: [255, 90, 40] };
export const BIOME_NAME: Record<Biome, string> = { jungle: 'THE OVERGROWTH', ice: 'THE FROZEN WASTE', hell: 'THE MOLTEN DEPTHS' };

const P = 4; // screen pixels per art pixel
let seed = 1;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

/** paints the environment for a W × H screen; returns a data URL to use as a background */
export function paintBiome(kind: Biome, W: number, H: number): string {
  const w = Math.ceil(W / P), h = Math.ceil(H / P);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const g = cv.getContext('2d')!;
  seed = kind === 'jungle' ? 11 : kind === 'ice' ? 23 : 37;
  const px = (x: number, y: number, c: string) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), 1, 1); };
  if (kind === 'jungle') {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#04120a'); gr.addColorStop(1, '#0a2414'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    // grass tufts
    for (let k = 0; k < (w * h) / 220; k++) { const x = rnd() * w, y = rnd() * h; px(x, y, 'rgba(70,160,90,0.35)'); px(x + 1, y - 1, 'rgba(70,160,90,0.3)'); px(x - 1, y - 1, 'rgba(70,160,90,0.25)'); }
    // palm trees: a leaning trunk and a crown of drooping fronds (kept faint: it's scenery)
    const n = Math.max(5, Math.round((w * h) / 9000));
    for (let k = 0; k < n; k++) {
      const bx = rnd() * w, by = h * 0.25 + rnd() * h * 0.75, tall = 14 + rnd() * 12, lean = (rnd() - 0.5) * 0.6;
      let tx = bx, ty = by;
      for (let i = 0; i < tall; i++) { tx += lean + Math.sin(i * 0.3) * 0.15; ty -= 1; px(tx, ty, i % 3 ? 'rgba(120,80,40,0.5)' : 'rgba(90,60,30,0.5)'); px(tx + 1, ty, 'rgba(70,45,22,0.45)'); }
      for (let f = 0; f < 6; f++) {
        const a = -Math.PI / 2 + (f - 2.5) * 0.62, len = 7 + rnd() * 4;
        for (let j = 0; j < len; j++) { const d = j / len, x = tx + Math.cos(a) * j, y = ty + Math.sin(a) * j + d * d * 5; px(x, y, 'rgba(60,170,80,0.55)'); if (j % 2) px(x, y + 1, 'rgba(40,120,60,0.45)'); }
      }
      px(tx, ty + 1, 'rgba(150,110,50,0.6)'); px(tx + 1, ty + 1, 'rgba(150,110,50,0.6)');
    }
  } else if (kind === 'ice') {
    const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#06141f'); gr.addColorStop(1, '#0b2232'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    for (let k = 0; k < (w * h) / 60; k++) px(rnd() * w, rnd() * h, `rgba(170,220,255,${(0.04 + rnd() * 0.08).toFixed(2)})`);
    // ice crystals: hexagonal six-armed flakes and tall shards
    const n = Math.max(6, Math.round((w * h) / 6000));
    for (let k = 0; k < n; k++) {
      const x = rnd() * w, y = rnd() * h, r = 3 + rnd() * 5;
      if (rnd() < 0.55) {
        for (let a = 0; a < 6; a++) { const an = (a * Math.PI) / 3; for (let j = 1; j <= r; j++) px(x + Math.cos(an) * j, y + Math.sin(an) * j, 'rgba(180,235,255,0.45)'); px(x + Math.cos(an) * r * 0.6 + Math.cos(an + 1) * 1.5, y + Math.sin(an) * r * 0.6 + Math.sin(an + 1) * 1.5, 'rgba(180,235,255,0.35)'); }
        px(x, y, 'rgba(230,250,255,0.7)');
      } else {
        const hgt = 6 + rnd() * 10;
        for (let j = 0; j < hgt; j++) { const half = Math.max(0, Math.round((1 - j / hgt) * 2)); for (let q = -half; q <= half; q++) px(x + q, y - j, q === -half ? 'rgba(220,245,255,0.5)' : 'rgba(120,190,230,0.35)'); }
      }
    }
  } else {
    const gr = g.createRadialGradient(w / 2, h, 0, w / 2, h / 2, Math.max(w, h)); gr.addColorStop(0, '#2a0806'); gr.addColorStop(1, '#120303'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    // cracks: jagged random walks glowing from within
    const n = Math.max(7, Math.round((w * h) / 5000));
    for (let k = 0; k < n; k++) {
      let x = rnd() * w, y = rnd() * h, a = rnd() * Math.PI * 2;
      const len = 14 + rnd() * 26;
      for (let j = 0; j < len; j++) {
        a += (rnd() - 0.5) * 0.9; x += Math.cos(a); y += Math.sin(a);
        px(x + 1, y, 'rgba(255,60,20,0.18)'); px(x, y + 1, 'rgba(255,60,20,0.18)');
        px(x, y, j % 4 ? 'rgba(255,120,40,0.55)' : 'rgba(255,200,90,0.7)');
        if (rnd() < 0.08) { let bx = x, by = y, ba = a + (rnd() < 0.5 ? 1 : -1); for (let q = 0; q < 6; q++) { ba += (rnd() - 0.5) * 0.8; bx += Math.cos(ba); by += Math.sin(ba); px(bx, by, 'rgba(255,110,40,0.4)'); } }
      }
    }
    for (let k = 0; k < (w * h) / 300; k++) px(rnd() * w, rnd() * h, 'rgba(255,140,60,0.18)');
  }
  // jungle and ice sit 30 % darker, so logos and shots stand out against them
  if (kind !== 'hell') { g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(0, 0, w, h); }
  return cv.toDataURL();
}
