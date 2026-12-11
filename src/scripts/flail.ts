/**
 * Flail physics for survival mode: a flexible rope with a heavy ball on the end, hanging off
 * the cursor.
 *
 * The rope is a chain of Verlet points joined by max-length links (a link can go slack but
 * never stretch), solved a few times per sub-step. The first point is pinned to the cursor;
 * the last one is the ball, about eight times heavier than a rope point. Pulling the anchor
 * around therefore drags the rope, the rope drags the ball, and the ball keeps its momentum:
 * it lags, swings out, wraps and flings like the real thing. Nothing clamps it to the
 * screen, so it can fly off an edge and the rope pulls it back.
 *
 * The rope never stretches: after the solver, a last pass walks out from the cursor and puts
 * every point that ended up too far back at exactly one link length, so the ball can never be
 * further than the rope length from the cursor. A light gravity makes it hang and drop.
 * Only the ball collides with anything; the rope passes through everything.
 */
export type Flail = {
  idx: number;
  L: number; // rope length (px)
  n: number; // links
  rest: number; // link length
  x: Float32Array; y: Float32Array; px: Float32Array; py: Float32Array;
  w: Float32Array; // inverse masses (0 = pinned)
  ballR: number; // current radius (grows with power; also the collision radius)
  baseR: number; // radius at rest
  hPrev: number; // previous sub-step length (ms), for time-corrected Verlet
  speed: number; // ball speed in px per 60 Hz frame
  vx: number; vy: number; // ball velocity, px per 60 Hz frame
  power: number; // 0…1, smoothed from the ball speed
  trail: number[]; // recent ball positions [x0, y0, x1, y1, …]
  hits: Map<number, number>; // body id → game time of this flail's last hit on it
  waveUntil: number; // game time its force wave ends (one active wave per flail)
};

const LINKS = 14;
const ITER = 8;
const ROPE_W = 1; // inverse mass of a rope point
const BALL_W = 0.12; // the ball is ~8× heavier
const ROPE_DRAG = 0.985; // per 60 Hz frame
const BALL_DRAG = 0.996;
const FRAME = 1000 / 60;
const GRAVITY = 0.32; // px per 60 Hz frame², pulls the rope and ball down
const GROW = 0.9; // the ball is 1.9× its size at full power

export function makeFlail(idx: number, ax: number, ay: number, L: number, ballR: number): Flail {
  const n = LINKS;
  const f: Flail = {
    idx, L, n, rest: L / n,
    x: new Float32Array(n + 1), y: new Float32Array(n + 1), px: new Float32Array(n + 1), py: new Float32Array(n + 1),
    w: new Float32Array(n + 1), ballR, baseR: ballR, hPrev: FRAME / 2, speed: 0, vx: 0, vy: 0, power: 0, trail: [], hits: new Map(), waveUntil: 0,
  };
  // start at rest straight below the cursor, rope a little slack, so the ball simply drops
  // the last bit under gravity and the rope pulls taut: no spin, no launch, the same every time
  for (let i = 0; i <= n; i++) {
    f.x[i] = f.px[i] = ax;
    f.y[i] = f.py[i] = ay + (i / n) * L * 0.6;
    f.w[i] = i === 0 ? 0 : i === n ? BALL_W : ROPE_W;
  }
  return f;
}

/** move the whole flail rigidly (the cursor jumped rather than moved: no whip from it) */
export function shiftFlail(f: Flail, dx: number, dy: number) {
  for (let i = 0; i <= f.n; i++) { f.x[i] += dx; f.px[i] += dx; f.y[i] += dy; f.py[i] += dy; }
  for (let i = 0; i < f.trail.length; i += 2) { f.trail[i] += dx; f.trail[i + 1] += dy; }
}

/** hard length limit: walk out from the anchor, no link longer than its rest length */
export function enforceLength(f: Flail) {
  const { x, y, n, rest } = f;
  for (let i = 1; i <= n; i++) {
    const dx = x[i] - x[i - 1], dy = y[i] - y[i - 1];
    const d = Math.hypot(dx, dy);
    if (d > rest) { const k = rest / d; x[i] = x[i - 1] + dx * k; y[i] = y[i - 1] + dy * k; }
  }
}

/** one sub-step of h ms with the anchor at (ax, ay) */
export function stepFlail(f: Flail, ax: number, ay: number, h: number) {
  const { x, y, px, py, n } = f;
  const ratio = h / f.hPrev; // time-corrected Verlet: keeps velocity right when h changes
  f.hPrev = h;
  const frames = h / FRAME;
  const dropeRope = Math.pow(ROPE_DRAG, frames), dropBall = Math.pow(BALL_DRAG, frames);
  const g = GRAVITY * frames * frames;
  x[0] = px[0] = ax;
  y[0] = py[0] = ay;
  for (let i = 1; i <= n; i++) {
    const d = i === n ? dropBall : dropeRope;
    const vx = (x[i] - px[i]) * ratio * d, vy = (y[i] - py[i]) * ratio * d;
    px[i] = x[i]; py[i] = y[i];
    x[i] += vx; y[i] += vy + g;
  }
  // links: only pull when stretched (a rope can go slack and bend, but not stretch)
  const rest = f.rest, w = f.w;
  for (let k = 0; k < ITER; k++) {
    for (let i = 0; i < n; i++) {
      const dx = x[i + 1] - x[i], dy = y[i + 1] - y[i];
      const d = Math.hypot(dx, dy);
      if (d <= rest || d === 0) continue;
      const wa = w[i], wb = w[i + 1], ws = wa + wb;
      if (ws === 0) continue;
      const c = (d - rest) / (d * ws);
      x[i] += dx * c * wa; y[i] += dy * c * wa;
      x[i + 1] -= dx * c * wb; y[i + 1] -= dy * c * wb;
    }
  }
  enforceLength(f); // whatever the solver left, the rope is never longer than L
  const b = n;
  f.vx = ((x[b] - px[b]) / h) * FRAME;
  f.vy = ((y[b] - py[b]) / h) * FRAME;
  f.speed = Math.hypot(f.vx, f.vy);
}

/** set the ball's velocity (px per 60 Hz frame) after an impact, keeping its position */
export function setBallVelocity(f: Flail, vx: number, vy: number) {
  const b = f.n, h = f.hPrev;
  f.px[b] = f.x[b] - (vx * h) / FRAME;
  f.py[b] = f.y[b] - (vy * h) / FRAME;
  f.vx = vx; f.vy = vy; f.speed = Math.hypot(vx, vy);
}
/** move the ball without changing its velocity */
export function moveBall(f: Flail, dx: number, dy: number) {
  const b = f.n;
  f.x[b] += dx; f.y[b] += dy; f.px[b] += dx; f.py[b] += dy;
}

/** balls of different flails knock each other apart (equal masses, slightly bouncy) */
export function collideBalls(a: Flail, b: Flail) {
  const ia = a.n, ib = b.n;
  const dx = b.x[ib] - a.x[ia], dy = b.y[ib] - a.y[ia];
  const d = Math.hypot(dx, dy), min = a.ballR + b.ballR;
  if (d >= min || d === 0) return;
  const nx = dx / d, ny = dy / d, push = (min - d) / 2;
  moveBall(a, -nx * push, -ny * push);
  moveBall(b, nx * push, ny * push);
  const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
  if (rel <= 0) return;
  const j = rel * 0.9; // (1 + e) / 2 with e = 0.8
  setBallVelocity(a, a.vx - nx * j, a.vy - ny * j);
  setBallVelocity(b, b.vx + nx * j, b.vy + ny * j);
}

type RGB = [number, number, number];
const HEAT: RGB[] = [[235, 240, 245], [255, 226, 120], [255, 150, 40], [255, 80, 30]];
export const heatColor = (p: number): RGB => {
  const t = Math.max(0, Math.min(1, p)) * (HEAT.length - 1);
  const i = Math.min(HEAT.length - 2, Math.floor(t)), k = t - i, a = HEAT[i], c = HEAT[i + 1];
  return [a[0] + (c[0] - a[0]) * k, a[1] + (c[1] - a[1]) * k, a[2] + (c[2] - a[2]) * k];
};
const rgba = (c: RGB, a: number) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${Math.max(0, Math.min(1, a)).toFixed(3)})`;

/** rope, motion trail and ball; `max` = maximum-power mode (plasma ring around the ball) */
export function drawFlail(g: CanvasRenderingContext2D, f: Flail, max: boolean, now: number) {
  const { x, y, n } = f;
  const p = f.power;
  const hot = heatColor(p);
  // motion trail: a widening streak behind a fast ball
  const tr = f.trail;
  if (p > 0.15 && tr.length >= 6) {
    // a tapering comet tail over the last few frames
    g.lineCap = 'round';
    const from = Math.max(2, tr.length - 8);
    for (let i = from; i < tr.length; i += 2) {
      const t = (i - from + 2) / (tr.length - from + 2);
      g.strokeStyle = rgba(heatColor(p * (0.6 + 0.4 * t)), t * t * p * 0.35);
      g.lineWidth = f.ballR * 1.1 * t * (0.25 + p * 0.6);
      g.beginPath(); g.moveTo(tr[i - 2], tr[i - 1]); g.lineTo(tr[i], tr[i + 1]); g.stroke();
    }
  }
  // rope: a smooth curve through the link midpoints
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(x[0], y[0]);
  for (let i = 1; i < n - 1; i++) g.quadraticCurveTo(x[i], y[i], (x[i] + x[i + 1]) / 2, (y[i] + y[i + 1]) / 2);
  g.quadraticCurveTo(x[n - 1], y[n - 1], x[n], y[n]);
  g.strokeStyle = 'rgba(0,0,0,0.35)';
  g.lineWidth = 4;
  g.stroke();
  g.strokeStyle = rgba(p > 0.5 ? [255, 236, 210] : [230, 236, 240], 0.85);
  g.lineWidth = 2;
  g.stroke();
  // ball: glow grows with power, core heats from steel to white-hot orange
  const bx = x[n], by = y[n], R = f.ballR;
  if (p > 0.05 || max) {
    const halo = R * (1.6 + p * 2.6 + (max ? 1 : 0));
    const gr = g.createRadialGradient(bx, by, R * 0.6, bx, by, halo);
    gr.addColorStop(0, rgba(max ? [120, 240, 255] : hot, 0.55 * Math.max(p, max ? 0.6 : 0)));
    gr.addColorStop(1, rgba(hot, 0));
    g.fillStyle = gr;
    g.beginPath(); g.arc(bx, by, halo, 0, Math.PI * 2); g.fill();
  }
  const core = g.createRadialGradient(bx - R * 0.35, by - R * 0.35, R * 0.1, bx, by, R);
  core.addColorStop(0, p > 0.6 ? 'rgba(255,255,240,1)' : 'rgba(255,255,255,1)');
  core.addColorStop(0.55, rgba(p > 0.1 ? hot : [190, 198, 206], 1));
  core.addColorStop(1, rgba(p > 0.1 ? [hot[0] * 0.7, hot[1] * 0.45, hot[2] * 0.4] : [90, 98, 108], 1));
  g.fillStyle = core;
  g.beginPath(); g.arc(bx, by, R, 0, Math.PI * 2); g.fill();
  if (max) {
    // maximum power: a crackling plasma ring
    g.strokeStyle = rgba([150, 245, 255], 0.75 + Math.sin(now / 40) * 0.2);
    g.lineWidth = 2;
    g.beginPath(); g.arc(bx, by, R + 4 + Math.sin(now / 55) * 1.5, 0, Math.PI * 2); g.stroke();
  }
}
