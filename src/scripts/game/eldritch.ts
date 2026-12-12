/**
 * The level-100 abomination: a pixel-art head built from the H logo — two opposing orange halves
 * with rows of teeth along their inner edges (a vertical maw above and below), a crossbar holding
 * one huge spinning eye, and red tentacles swaying from the top. It is painted into a tiny canvas
 * (GW × GH "pixels") every frame and scaled up without smoothing, so it matches the game's pixels.
 */
export const GW = 96, GH = 76;
const Y0 = 16; // room for the tentacles above the head

// palette (0xAABBGGRR for the Uint32 image buffer)
const rgba = (r: number, g: number, b: number, a = 255) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
const C = {
  line: rgba(46, 14, 6), skin: rgba(242, 150, 46), hi: rgba(255, 196, 98), sh: rgba(184, 92, 26), deep: rgba(130, 56, 18),
  maw: rgba(70, 6, 14), maw2: rgba(120, 14, 26), gum: rgba(214, 60, 74), tooth: rgba(255, 244, 232), toothS: rgba(214, 196, 186),
  scl: rgba(255, 214, 214), scl2: rgba(240, 168, 176), vein: rgba(220, 70, 90), iris: rgba(226, 30, 48), iris2: rgba(150, 10, 30), iris3: rgba(255, 120, 110),
  pupil: rgba(16, 2, 6), glint: rgba(255, 255, 255), ten: rgba(220, 32, 40), ten2: rgba(150, 12, 24), ten3: rgba(255, 96, 80),
};

/** the parts' positions (grid units) — survival.ts maps them to the screen to aim attacks */
export const EYE = { x: 48, y: Y0 + 29, r: 11 };
const BAR_L = { x0: 14, x1: 40 }, BAR_R = { x0: 56, x1: 82 };
const TOP = Y0 + 4, BOT = Y0 + 58;
const CROSS = { y0: Y0 + 19, y1: Y0 + 39 };
/** tentacle roots (x on the head's top edge) and lengths */
const TENT = [{ x: 15, len: 15, ph: 0 }, { x: 22, len: 19, ph: 1.3 }, { x: 30, len: 16, ph: 2.1 }, { x: 37, len: 12, ph: 0.4 }, { x: 59, len: 12, ph: 2.4 }, { x: 66, len: 16, ph: 0.6 }, { x: 74, len: 20, ph: 2.7 }, { x: 81, len: 15, ph: 1.9 }];

export function createEldritch() {
  const cv = document.createElement('canvas');
  cv.width = GW; cv.height = GH;
  const g = cv.getContext('2d')!;
  const img = g.createImageData(GW, GH);
  const buf = new Uint32Array(img.data.buffer);
  const set = (x: number, y: number, c: number) => { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < GW && y < GH) buf[y * GW + x] = c; };

  /** tentacle point k (0 = root) at time t */
  const tentPt = (i: number, k: number, t: number) => {
    const T = TENT[i];
    const sway = Math.sin(t * 1.7 + T.ph + k * 0.32) * (k / T.len) * 6 + Math.sin(t * 0.7 + T.ph * 2) * (k / T.len) * 3;
    const lean = (T.x - 48) / 48 * k * 0.35;
    return { x: T.x + sway + lean, y: TOP - k };
  };

  const noise = Float32Array.from({ length: GW * GH }, (_, i) => { const x = i % GW, y = (i / GW) | 0; const h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return h - Math.floor(h); });
  const LID_DARK = rgba(54, 16, 12);
  const FIRE = [rgba(255, 244, 170), rgba(255, 196, 60), rgba(255, 120, 30), rgba(220, 40, 30)];
  /** paint one frame; `open` 0–1 widens the maw, `rage` 0–1 reddens and shakes the eye,
   *  `burn` 0–1 burns everything but the eye away from the bottom up (same pixel fire as the spheres) */
  // the finale's purple eye: each red / pink eye colour has a violet twin
  const PURPLE = new Map<number, number>([
    [C.iris, rgba(150, 60, 255)], [C.iris2, rgba(70, 16, 160)], [C.iris3, rgba(222, 160, 255)],
    [C.scl, rgba(236, 214, 255)], [C.scl2, rgba(196, 162, 240)], [C.vein, rgba(170, 90, 255)], [C.line, rgba(30, 8, 56)],
  ]);
  /** `lid` 0 open … 1 shut (the intro's eye opening); `shade` 1 = the body is still lost in darkness */
  const paint = (t: number, open: number, rage: number, burn = 0, purple = 0, lid = 0, shade = 0) => {
    buf.fill(0);
    // tentacles (behind the head)
    TENT.forEach((T, i) => {
      for (let k = T.len; k >= 0; k--) {
        const p = tentPt(i, k, t);
        const w = Math.max(1, Math.round(4.2 * (1 - k / (T.len + 3))));
        for (let dx = -w; dx <= w; dx++) {
          const edge = Math.abs(dx) === w;
          set(p.x + dx, p.y, edge ? C.ten2 : k > T.len - 3 ? C.ten2 : (k % 4 === 0 && dx === 0) ? C.ten3 : dx < 0 ? C.ten3 : C.ten);
        }
      }
      const tip = tentPt(i, T.len, t);
      set(tip.x, tip.y - 1, C.ten3);
    });
    // the two halves (rounded blocks) and the crossbar
    const gap = Math.round(open * 3); // the halves pull apart when the maw opens
    const inside = (x: number, y: number) => {
      const inBar = (b: { x0: number; x1: number }, sx: number) => {
        // the halves flare out at the top and bottom (the H's serifs) and pinch in the middle
        const end = Math.min(y - TOP, BOT - y), flare = end < 9 ? Math.round((9 - end) * 0.45) : end > 18 ? -1 : 0;
        const outer = b.x0 < 48 ? flare : 0, outerR = b.x0 > 48 ? flare : 0;
        const x0 = b.x0 + sx - outer, x1 = b.x1 + sx + outerR;
        if (x < x0 || x > x1 || y < TOP || y > BOT) return false;
        const r = 6;
        const cx = x < x0 + r ? x0 + r : x > x1 - r ? x1 - r : x, cy = y < TOP + r ? TOP + r : y > BOT - r ? BOT - r : y;
        return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
      };
      return inBar(BAR_L, -gap) || inBar(BAR_R, gap) || (y >= CROSS.y0 && y <= CROSS.y1 && x > BAR_L.x1 - gap - 2 && x < BAR_R.x0 + gap + 2);
    };
    for (let y = TOP - 1; y <= BOT + 1; y++) {
      for (let x = 0; x < GW; x++) {
        if (!inside(x, y)) { if (inside(x - 1, y) || inside(x + 1, y) || inside(x, y - 1) || inside(x, y + 1)) set(x, y, C.line); continue; }
        // shading: light from the upper left
        const left = !inside(x - 2, y) || !inside(x, y - 2);
        const right = !inside(x + 2, y) || !inside(x, y + 3);
        let c = left ? C.hi : right ? C.sh : C.skin;
        // a few cracks / wrinkles so the skin isn't flat
        // blotches in 3×3 cells, a few pores
        const h = ((x / 3 | 0) * 73856093 ^ (y / 3 | 0) * 19349663) >>> 0;
        if (!left && !right && h % 16 === 0) c = C.sh;
        if (!left && ((x * 7 + y * 13) % 53 === 0)) c = C.deep;
        set(x, y, c);
      }
    }
    // the maw: the vertical slots above and below the crossbar, lined with teeth from both halves
    const mawL = BAR_L.x1 - gap - 3, mawR = BAR_R.x0 + gap + 3;
    for (const [y0, y1] of [[TOP + 2, CROSS.y0 - 1], [CROSS.y1 + 1, BOT - 2]]) {
      for (let y = y0; y <= y1; y++) for (let x = mawL; x <= mawR; x++) set(x, y, (x + y) % 5 === 0 ? C.maw2 : C.maw);
      for (let y = y0; y <= y1; y++) { set(mawL, y, C.gum); set(mawR, y, C.gum); }
      // teeth: big triangles from both halves, interlocking (left ones between the right ones)
      for (let y = y0 + 1; y <= y1 - 3; y += 4) {
        for (const side of [-1, 1]) {
          const base = side < 0 ? mawL + 1 : mawR - 1, yy = y + (side < 0 ? 0 : 2);
          const len = 3 + ((y * 7 + (side + 1) * 3) % 4);
          for (let k = 0; k < len; k++) {
            const half = Math.max(0, Math.round((1 - k / len) * 1.6));
            for (let d = -half; d <= half; d++) set(base - side * k, yy + d, d === half ? C.toothS : C.tooth);
          }
        }
      }
    }
    // the eye: veined sclera, an iris of spokes spinning round, a slit pupil turning with it
    const ex = EYE.x + (rage > 0.5 ? Math.round(Math.sin(t * 40) * rage) : 0), ey = EYE.y, R = EYE.r;
    const spin = t * (1.6 + rage * 3);
    for (let y = -R - 1; y <= R + 1; y++) {
      for (let x = -R - 1; x <= R + 1; x++) {
        const d = Math.hypot(x, y);
        if (d > R + 0.6) { if (d <= R + 1.6) set(ex + x, ey + y, C.line); continue; }
        const a = Math.atan2(y, x);
        let c: number;
        if (d > 7.2) {
          c = d > R - 1.2 ? C.scl2 : C.scl;
          if (Math.sin(a * 5 + d * 0.9) > 0.94) c = C.vein; // veins
        } else if (d > 2.4) {
          // spiral spokes that rotate: the spinning iris
          const s = Math.sin((a - spin) * 7 + d * 0.9);
          c = d > 6.4 ? C.iris2 : s > 0.35 ? C.iris3 : s > -0.4 ? C.iris : C.iris2;
        } else c = C.pupil;
        set(ex + x, ey + y, c);
      }
    }
    // slit pupil turning with the iris
    for (let k = -5; k <= 5; k++) {
      const px = ex + Math.cos(spin * 0.5 + Math.PI / 2) * k, py = ey + Math.sin(spin * 0.5 + Math.PI / 2) * k;
      set(px, py, C.pupil); if (Math.abs(k) < 3) { set(px + 1, py, C.pupil); set(px, py + 1, C.pupil); }
    }
    set(ex - 4, ey - 5, C.glint); set(ex - 3, ey - 5, C.glint); set(ex - 4, ey - 4, C.glint);
    if (lid > 0) {
      // eyelids: an almond opening that widens as `lid` goes 1 → 0, a dark lash line on its rim
      const open = R * (1 - lid);
      for (let y = -R - 1; y <= R + 1; y++) for (let x = -R - 1; x <= R + 1; x++) {
        if (x * x + y * y > (R + 1.6) ** 2) continue;
        const lim = open * (1 - (x / (R + 1)) ** 2);
        if (Math.abs(y) <= lim) continue;
        // lids are still in the dark until the body emerges
        set(ex + x, ey + y, Math.abs(y) <= lim + 1.2 ? C.line : shade > 0.5 ? (y < 0 ? LID_DARK : C.line) : y < 0 ? C.skin : C.sh);
      }
    }
    if (shade > 0) {
      // the body emerging from the dark: unlit pixels drop out (dithered), the rest are dimmed
      for (let i = 0; i < buf.length; i++) {
        const x = i % GW, y = (i / GW) | 0;
        if (!buf[i] || (x - EYE.x) ** 2 + (y - EYE.y) ** 2 <= (EYE.r + 1.6) ** 2) continue;
        if (noise[i] < shade) { buf[i] = 0; continue; }
        const c = buf[i], k = 1 - shade * 0.75;
        buf[i] = ((c >>> 24) << 24 | (((c >>> 16) & 255) * k) << 16 | (((c >>> 8) & 255) * k) << 8 | ((c & 255) * k)) >>> 0;
      }
    }
    if (purple > 0) {
      // the eye turns violet, dithering across as `purple` goes 0 → 1
      for (let y = EYE.y - EYE.r - 2; y <= EYE.y + EYE.r + 2; y++) for (let x = EYE.x - EYE.r - 2; x <= EYE.x + EYE.r + 2; x++) {
        const i = y * GW + x;
        if (i < 0 || i >= buf.length) continue;
        const to = PURPLE.get(buf[i]);
        if (to !== undefined && noise[i] < purple) buf[i] = to;
      }
    }
    if (burn > 0) {
      const front = burn * 1.2, band = 0.08, tick = Math.floor(t * 14);
      for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
        const i = y * GW + x;
        if (!buf[i] || (x - EYE.x) ** 2 + (y - EYE.y) ** 2 <= (EYE.r + 1.6) ** 2) continue; // the eye survives
        const v = ((GH - 1 - y) / GH) * 0.75 + noise[i] * 0.25;
        if (v < front - band) buf[i] = 0;
        else if (v < front) buf[i] = FIRE[Math.min(3, Math.floor(((front - v) / band) * 3 + noise[(i + tick * 7) % (GW * GH)] * 1.5))];
      }
    }
    g.putImageData(img, 0, 0);
  };

  return {
    canvas: cv,
    paint,
    /** grid point of tentacle i's tip (for lasers) */
    tentTip: (i: number, t: number) => tentPt(i, TENT[i].len, t),
    tentCount: TENT.length,
    /** the maw's lower opening and the eye, in grid units */
    mawBottom: { x: 48, y: BOT - 2 },
    eye: EYE,
    bottom: BOT,
  };
}
export type Eldritch = ReturnType<typeof createEldritch>;
