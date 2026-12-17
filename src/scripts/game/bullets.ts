/**
 * Pixel-art enemy bullets: a handful of animated sprites (orb, star, dart, shuriken, ring, gem) so
 * each kind of shooter reads differently. Sprites are tiny grids tinted from the shot's colour
 * (dark outline · base · light · hot core), pre-rendered once per colour/size/frame and blitted.
 */
type RGB = [number, number, number];
export type BulletKind = 'orb' | 'star' | 'dart' | 'shuriken' | 'ring' | 'gem';

// o = outline, m = base colour, l = light, w = hot core, . = empty
const SPR: Record<BulletKind, string[][]> = {
  orb: [[
    '...ooo...', '..ommmo..', '.ommllmo.', 'omllwwlmo', 'omlwwwlmo', 'omllwlmmo', '.ommlmmo.', '..ommmo..', '...ooo...',
  ], [
    '...ooo...', '..ommmo..', '.omlllmo.', 'omllwllmo', 'omlwwwlmo', 'omllwllmo', '.omlllmo.', '..ommmo..', '...ooo...',
  ], [
    '.........', '...ooo...', '..ommmo..', '.omlwlmo.', '.omwwwmo.', '.omlwlmo.', '..ommmo..', '...ooo...', '.........',
  ]],
  star: [[
    '....o....', '....l....', '....m....', '...olo...', 'olmlwlmlo', '...olo...', '....m....', '....l....', '....o....',
  ], [
    '.........', '....o....', '..o.l.o..', '...owo...', '.olwwwlo.', '...owo...', '..o.l.o..', '....o....', '.........',
  ], [
    '.........', '.........', '....o....', '...olo...', '..olwlo..', '...olo...', '....o....', '.........', '.........',
  ]],
  dart: [[
    '.......oo..', '..ooommllo.', 'ommmllwwwlo', '..ooommllo.', '.......oo..',
  ], [
    '.......oo..', '....oomllo.', '.ommmllwwlo', '....oomllo.', '.......oo..',
  ], [
    '.......oo..', '...ooommlo.', 'o.ommlwwwlo', '...ooommlo.', '.......oo..',
  ]],
  shuriken: [[
    'ol.....lo', 'lmo...oml', '.omo.omo.', '..owlwo..', '...lwl...', '..owlwo..', '.omo.omo.', 'lmo...oml', 'ol.....lo',
  ]],
  ring: [[
    '..ooooo..', '.ommmmmo.', 'omll.llmo', 'oml...lwo', 'oml...lmo', 'oml...lmo', 'omll.llmo', '.ommmmmo.', '..ooooo..',
  ], [
    '..ooooo..', '.ommmmmo.', 'omll.llmo', 'oml...lmo', 'oml...lmo', 'oml...lmo', 'omll.llmo', '.ommmwmo.', '..ooooo..',
  ], [
    '..ooooo..', '.ommmmmo.', 'omll.llmo', 'oml...lmo', 'oml...lmo', 'owl...lmo', 'omll.llmo', '.ommmmmo.', '..ooooo..',
  ], [
    '..ooooo..', '.omwmmmo.', 'omll.llmo', 'oml...lmo', 'oml...lmo', 'oml...lmo', 'omll.llmo', '.ommmmmo.', '..ooooo..',
  ]],
  gem: [[
    '...o...', '..olo..', '.olwlo.', 'olwwwmo', '.omwmo.', '..omo..', '...o...',
  ], [
    '...o...', '..omo..', '.omllo.', 'omlwlmo', '.ollmo.', '..omo..', '...o...',
  ], [
    '...o...', '..omo..', '.ommlo.', 'ommlwlo', '.omlwo.', '..olo..', '...o...',
  ]],
};
/** frames per second of each animation, and whether the sprite turns with its flight / spins */
const FPS: Record<BulletKind, number> = { orb: 7, star: 9, dart: 14, shuriken: 0, ring: 10, gem: 8 };
const TURN: Partial<Record<BulletKind, 'aim' | 'spin'>> = { dart: 'aim', shuriken: 'spin' };

const mix = (c: RGB, t: RGB, k: number) => `rgb(${Math.round(c[0] + (t[0] - c[0]) * k)},${Math.round(c[1] + (t[1] - c[1]) * k)},${Math.round(c[2] + (t[2] - c[2]) * k)})`;
const cache = new Map<string, HTMLCanvasElement>();
const sprite = (kind: BulletKind, c: RGB, cs: number, f: number) => {
  const key = `${kind}|${c[0]},${c[1]},${c[2]}|${cs}|${f}`;
  let cv = cache.get(key);
  if (cv) return cv;
  const rows = SPR[kind][f];
  cv = document.createElement('canvas');
  cv.width = rows[0].length * cs; cv.height = rows.length * cs;
  const g = cv.getContext('2d')!;
  const pal: Record<string, string> = { o: mix(c, [20, 6, 24], 0.62), m: mix(c, c, 0), l: mix(c, [255, 255, 255], 0.5), w: mix(c, [255, 255, 255], 0.88) };
  rows.forEach((row, y) => { for (let x = 0; x < row.length; x++) { const p = pal[row[x]]; if (p) { g.fillStyle = p; g.fillRect(x * cs, y * cs, cs, cs); } } });
  cache.set(key, cv);
  return cv;
};

export function drawBullet(g: CanvasRenderingContext2D, kind: BulletKind, x: number, y: number, r: number, c: RGB, vx: number, vy: number, t: number, ph: number) {
  const fr = SPR[kind], cs = r >= 7 ? 3 : 2;
  const f = fr.length > 1 ? Math.floor(t * FPS[kind] + ph * 7) % fr.length : 0;
  const img = sprite(kind, c, cs, f), w = img.width, h = img.height;
  const turn = TURN[kind];
  if (!turn) { g.drawImage(img, Math.round(x - w / 2), Math.round(y - h / 2)); return; }
  // turning sprites snap to 16 directions, so the pixels stay crisp-ish
  const a = turn === 'aim' ? Math.atan2(vy, vx) : t * 9 + ph * 6;
  const sa = Math.round(a / (Math.PI / 8)) * (Math.PI / 8);
  g.save();
  g.translate(Math.round(x), Math.round(y)); g.rotate(sa);
  g.drawImage(img, -Math.round(w / 2), -Math.round(h / 2));
  g.restore();
}
