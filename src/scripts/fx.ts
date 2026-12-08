/**
 * Diagnostics switches for measuring each effect's cost on a real device / in the perf lab:
 * window.__fx = { fluid, sim, glass, stripes, heart, game, carousel } — set one to false to
 * pause that effect's per-frame work (nothing changes unless someone sets them).
 */
type Fx = Partial<Record<'fluid' | 'sim' | 'glass' | 'stripes' | 'heart' | 'game' | 'carousel', boolean>>;
const w = window as unknown as { __fx?: Fx };
w.__fx = w.__fx || {};
export const fxOff = (k: keyof Fx) => w.__fx![k] === false;
