/**
 * Makes a canvas draw every circle as pixel art. The game draws rings and discs with the usual
 * `arc()` + `stroke()` / `fill()`; this patches one context so that, whenever the current path is
 * made only of arcs, the stroke becomes a ring of square pixels and a full-circle fill becomes a
 * stepped pixel disc (drawn as horizontal runs, so even huge blasts stay cheap). Anything else
 * (wedges, lines, shapes) is drawn natively, untouched.
 */
type Arc = { x: number; y: number; r: number; a0: number; a1: number; ccw: boolean };
const TAU = Math.PI * 2;
const done = new WeakSet<CanvasRenderingContext2D>();

export function pixelize(g: CanvasRenderingContext2D, P = 4) {
  if (done.has(g)) return;
  done.add(g);
  const nat = {
    beginPath: g.beginPath.bind(g), arc: g.arc.bind(g), moveTo: g.moveTo.bind(g), lineTo: g.lineTo.bind(g),
    closePath: g.closePath.bind(g), stroke: g.stroke.bind(g), fill: g.fill.bind(g), rect: g.rect.bind(g),
    quadraticCurveTo: g.quadraticCurveTo.bind(g), bezierCurveTo: g.bezierCurveTo.bind(g), ellipse: g.ellipse.bind(g), arcTo: g.arcTo.bind(g),
  };
  let arcs: Arc[] = [], other = false;
  const snap = (v: number) => Math.round(v / P) * P;

  g.beginPath = () => { arcs = []; other = false; nat.beginPath(); };
  g.arc = (x, y, r, a0, a1, ccw = false) => { arcs.push({ x, y, r, a0, a1, ccw }); nat.arc(x, y, r, a0, a1, ccw); };
  // a moveTo right before an arc is just positioning; other path pieces make the path "not just arcs"
  g.moveTo = (x, y) => { nat.moveTo(x, y); };
  g.lineTo = (x, y) => { other = true; nat.lineTo(x, y); };
  g.closePath = () => { if (arcs.length && !other) { /* a closed arc is still an arc */ } nat.closePath(); };
  g.rect = (...a: Parameters<typeof g.rect>) => { other = true; nat.rect(...a); };
  g.quadraticCurveTo = (...a: Parameters<typeof g.quadraticCurveTo>) => { other = true; nat.quadraticCurveTo(...a); };
  g.bezierCurveTo = (...a: Parameters<typeof g.bezierCurveTo>) => { other = true; nat.bezierCurveTo(...a); };
  g.ellipse = (...a: Parameters<typeof g.ellipse>) => { other = true; nat.ellipse(...a); };
  g.arcTo = (...a: Parameters<typeof g.arcTo>) => { other = true; nat.arcTo(...a); };

  /** a filled annulus between radii ri…ro, as horizontal pixel runs */
  const annulus = (cx: number, cy: number, ri: number, ro: number) => {
    const x0 = snap(cx), y0 = snap(cy);
    for (let dy = -ro; dy <= ro; dy += P) {
      const yy = dy + P / 2, xo = Math.sqrt(Math.max(0, ro * ro - yy * yy));
      const wo = Math.round(xo / P) * P;
      if (wo <= 0) continue;
      const y = y0 + dy - P / 2;
      if (yy * yy >= ri * ri || ri <= 0) { g.fillRect(x0 - wo, y, wo * 2, P); continue; }
      const wi = Math.round(Math.sqrt(ri * ri - yy * yy) / P) * P;
      if (wo > wi) { g.fillRect(x0 - wo, y, wo - wi, P); g.fillRect(x0 + wi, y, wo - wi, P); }
    }
  };
  /** a partial ring: square pixels stepped along the arc, `th` thick, honouring a dash pattern */
  const arcCells = (a: Arc, th: number, dash: number[]) => {
    let span = a.ccw ? a.a0 - a.a1 : a.a1 - a.a0;
    if (span < 0) span += TAU;
    span = Math.min(span, TAU);
    const dir = a.ccw ? -1 : 1, layers = Math.max(1, Math.round(th / P));
    const dl = dash.reduce((s, v) => s + v, 0);
    for (let L = 0; L < layers; L++) {
      const r = a.r + (L - (layers - 1) / 2) * P;
      if (r <= 0) continue;
      const n = Math.max(4, Math.ceil((r * span) / (P * 0.9)));
      let lx = NaN, ly = NaN;
      for (let k = 0; k <= n; k++) {
        if (dl) { const s = ((r * span * k) / n) % dl; let acc = 0, on = true; for (let i = 0; i < dash.length; i++) { acc += dash[i]; if (s < acc) { on = i % 2 === 0; break; } } if (!on) continue; }
        const t = a.a0 + dir * (span * k) / n, x = snap(a.x + Math.cos(t) * r), y = snap(a.y + Math.sin(t) * r);
        if (x === lx && y === ly) continue;
        lx = x; ly = y;
        g.fillRect(x - P / 2, y - P / 2, P, P);
      }
    }
  };
  const full = (a: Arc) => Math.abs(a.a1 - a.a0) >= TAU - 0.02;

  g.stroke = (...args: unknown[]) => {
    if (args.length || other || !arcs.length) { nat.stroke(...(args as [])); return; }
    const fs = g.fillStyle; g.fillStyle = g.strokeStyle;
    const th = Math.max(P, Math.round(g.lineWidth / P) * P), dash = g.getLineDash();
    for (const a of arcs) {
      if (a.r <= 0) continue;
      if (full(a) && !dash.length) annulus(a.x, a.y, Math.max(0, a.r - th / 2), a.r + th / 2);
      else arcCells(a, th, dash);
    }
    g.fillStyle = fs;
  };
  g.fill = (...args: unknown[]) => {
    if (args.length || other || !arcs.length || !arcs.every(full)) { nat.fill(...(args as [])); return; }
    for (const a of arcs) if (a.r > 0) annulus(a.x, a.y, 0, Math.max(P / 2, a.r));
  };
}
