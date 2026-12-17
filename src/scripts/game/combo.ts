/**
 * Combo (the ultimate formerly called Rage Engine): its colour ramp, shared by the HUD counter,
 * the ring round the cursor and the cursor itself, so the combo reads the same everywhere.
 *  1–4 white · 5–9 cyan · 10–19 gold → orange · 20–34 magenta → violet · 35–49 rainbow · 50 full rainbow
 */
export const COMBO_MAX = 50;
type RGB = [number, number, number];
const hsl = (h: number, s: number, l: number): RGB => {
  const a = s * Math.min(l, 1 - l), f = (n: number) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
};
const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k].map(Math.round) as RGB;
/** 0 calm · 1 lively · 2 hot · 3 blazing · 4 rainbow · 5 max */
export const comboTier = (n: number) => (n >= COMBO_MAX ? 5 : n >= 35 ? 4 : n >= 20 ? 3 : n >= 10 ? 2 : n >= 5 ? 1 : 0);
/** the combo's colour at time t (s): rainbow tiers cycle */
export function comboColor(n: number, t: number): RGB {
  if (n >= 35) return hsl(((t * (n >= COMBO_MAX ? 240 : 140)) % 360 + 360) % 360, 1, 0.62);
  if (n >= 20) return mix([255, 95, 210], [176, 102, 255], (n - 20) / 15);
  if (n >= 10) return mix([255, 216, 74], [255, 138, 42], (n - 10) / 10);
  if (n >= 5) return [80, 236, 255];
  return [255, 255, 255];
}
export const comboCss = (c: RGB) => `rgb(${c[0]} ${c[1]} ${c[2]})`;
