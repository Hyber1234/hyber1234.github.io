import { homeHidden } from './router';
import { getKnobs, isLite, onKnobs, reportCpu } from './perf';
import { fxOff } from './fx';
import Matter from 'matter-js';
import '@fontsource/press-start-2p/latin-400.css'; // the card's title and buttons use the pixel font too
import './record'; // the corner BEST / WR label
import { pixelateLogo } from './game/pixel-logo';
import { startChargeHum } from './audio';
import { playHit, playBoom, playChargeFull, playDeath, playNuke, warmSounds, CARD_SOUNDS } from './game/sfx8';

const { Engine, Bodies, Body, Composite, Mouse, MouseConstraint, Events, Query } = Matter;

const LOGO_RATIO = 49 / 50; // height / width of the logo artwork
const WALL = 400; // thick walls so fast throws can't tunnel through
const MAX_SPEED = 120;
const HEALTH_GRACE = 1200; // ms of invulnerability after spawning

/**
 * The fullscreen game is about half of the site's script, so it arrives on its own: in idle time a
 * little after the page is up, or at once when the visitor heads for the card. A press on PLAY
 * before it's there is kept and replayed as soon as it is.
 */
function loadSurvival(box: HTMLElement, svgMarkup: string) {
  const btn = box.querySelector<HTMLButtonElement>('.playground__full');
  if (!btn) return;
  for (const type of ['pointerdown', 'mousedown', 'touchstart'] as const) btn.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
  let started: Promise<void> | null = null, ready = false, early: MouseEvent | null = null;
  const onEarly = (e: MouseEvent) => { early = e; load(); };
  const load = () => (started ??= import('./survival').then(({ initSurvival }) => {
    btn.removeEventListener('click', onEarly);
    initSurvival(box, svgMarkup);
    ready = true;
    if (early) btn.dispatchEvent(new MouseEvent('click', { clientX: early.clientX, clientY: early.clientY, detail: early.detail, cancelable: true }));
    early = null;
  }).catch((err) => { started = null; if (early) console.error(err); early = null; }));
  btn.addEventListener('click', onEarly);
  box.addEventListener('pointerenter', () => { if (!ready) load(); }, { once: true, passive: true });
  btn.addEventListener('focus', () => { if (!ready) load(); }, { once: true });
  if (import.meta.env.DEV || new URLSearchParams(location.search).has('abyss')) { load(); return; }
  setTimeout(() => ('requestIdleCallback' in window ? requestIdleCallback(() => load(), { timeout: 6000 }) : load()), 3500);
}

export function initPlayground(box: HTMLElement) {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const els = Array.from(box.querySelectorAll<HTMLElement>('.playground__logo'));
  if (!els.length) return;

  const engine = Engine.create({ gravity: { x: 0, y: 1, scale: 0.0012 } });
  engine.positionIterations = 10;
  engine.velocityIterations = 8;

  let width = box.clientWidth;
  let height = box.clientHeight;

  /* ---------- Walls ---------- */
  let walls: Matter.Body[] = [];
  const buildWalls = () => {
    if (walls.length) Composite.remove(engine.world, walls);
    const opts = { isStatic: true, friction: 0.3, restitution: 0.3 };
    walls = [
      Bodies.rectangle(width / 2, height + WALL / 2, width + WALL * 2, WALL, opts), // floor
      Bodies.rectangle(width / 2, -WALL / 2, width + WALL * 2, WALL, opts), // ceiling
      Bodies.rectangle(-WALL / 2, height / 2, WALL, height + WALL * 2, opts), // left
      Bodies.rectangle(width + WALL / 2, height / 2, WALL, height + WALL * 2, opts), // right
    ];
    Composite.add(engine.world, walls);
  };
  buildWalls();

  /* ---------- Logos ---------- */
  // Each logo has "health" = its scale (1 = full size). Damage shrinks it; at HEALTH.DEATH it shatters.
  type Logo = {
    el: HTMLElement;
    body: Matter.Body;
    base: number; // full-health width
    hp: number; // 1 → HEALTH.DEATH
    w: number;
    h: number;
    born: number; // spawn time (brief invulnerability while dropping in)
    golden: boolean; // rare bonus logo (see GOLDEN)
    goldUntil: number; // golden status (and its nuke) expires at this time
    sparkT: number; // particle emission timer
    trail: { pts: { x: number; y: number }[]; alpha: number };
  };
  const svgMarkup = els[0].innerHTML;
  // the card game draws its logos in pixels too (like survival mode); new logos use it once ready
  let logoMarkup = svgMarkup;
  // Logo size and count follow the box's area, so a small phone box isn't swamped.
  // Reference: the desktop box (~415×260) holds 15 logos of 34–58px.
  const REF_AREA = 415 * 260;
  const areaRatio = () => Math.max(0.15, (width * height) / REF_AREA);
  const scale = () => Math.max(0.5, Math.min(1, Math.sqrt(areaRatio())));
  const CAPACITY = Math.max(5, Math.min(15, Math.round(15 * areaRatio())));
  els.slice(CAPACITY).forEach((el) => el.remove());
  els.length = CAPACITY;
  const randomBase = () => Math.round((34 + Math.floor(Math.random() * 5) * 6) * scale()); // 34–58px
  const logos: Logo[] = [];
  const byBody = new Map<number, Logo>();

  // Rare golden logo: pulses and sheds yellow sparks, has triple health, and if it's
  // killed while still golden it detonates a huge blast that wipes out everything nearby.
  const GOLDEN = {
    CHANCE: 1 / 20, // per spawned logo
    HEALTH_MULT: 3, // takes 1/3 damage → triple health
    WINDOW: 5000, // ms (after spawn-in) to kill it for the nuke; afterwards it turns ordinary
    NUKE_RADIUS: 0.5, // fraction of the card width
    SCORE: 10,
    COLOR: [255, 210, 60] as [number, number, number],
  };
  const makeLogo = (base: number, x: number, y: number, el?: HTMLElement, forceGolden = false) => {
    if (!el) {
      el = document.createElement('span');
      el.className = 'playground__logo';
      el.innerHTML = logoMarkup;
      box.append(el);
    }
    const w = base, h = Math.round(base * LOGO_RATIO);
    el.style.width = `${w}px`;
    el.style.height = `${h}px`;
    const body = Bodies.rectangle(x, y, w, h, {
      chamfer: { radius: w * 0.22 },
      restitution: 0.45,
      friction: 0.08,
      frictionAir: 0.012,
      density: 0.0018,
      angle: (Math.random() - 0.5) * Math.PI,
    });
    const now = performance.now();
    const golden = forceGolden || Math.random() < GOLDEN.CHANCE;
    const logo: Logo = {
      el, body, base, hp: 1, w, h, born: now, trail: { pts: [], alpha: 0 },
      golden, goldUntil: now + HEALTH_GRACE + GOLDEN.WINDOW, sparkT: 0,
    };
    el.classList.toggle('is-golden', golden);
    logos.push(logo);
    byBody.set(body.id, logo);
    Composite.add(engine.world, body);
    return logo;
  };
  els.forEach((el, i) => {
    const base = Math.round((34 + ((i * 7) % 5) * 6) * scale()); // deterministic mix for the first drop
    makeLogo(base, base / 2 + Math.random() * Math.max(1, width - base), base / 2 + Math.random() * Math.max(1, height * 0.5), el);
  });

  /* ---------- Grab & throw ---------- */
  const mouse = Mouse.create(box);
  // Let the page scroll with the wheel over the card.
  const m = mouse as unknown as { mousewheel: EventListener; element: HTMLElement };
  m.element.removeEventListener('wheel', m.mousewheel);
  m.element.removeEventListener('mousewheel', m.mousewheel);
  m.element.removeEventListener('DOMMouseScroll', m.mousewheel);

  const grab = MouseConstraint.create(engine, {
    mouse,
    constraint: { stiffness: 0.2, damping: 0.1, render: { visible: false } },
  });
  Composite.add(engine.world, grab);

  const release = () => {
    if (!grab.body) return;
    (grab as unknown as { body: Matter.Body | null }).body = null;
    grab.constraint.bodyB = null as unknown as Matter.Body;
    mouse.button = -1;
    box.classList.remove('is-grabbing');
  };
  Events.on(grab, 'startdrag', () => box.classList.add('is-grabbing'));
  Events.on(grab, 'enddrag', () => box.classList.remove('is-grabbing'));

  /* ---------- Hover nudge: moving the mouse through the logos pushes them ---------- */
  const NUDGE_RADIUS = 18; // px of reach around each logo
  const NUDGE_FORCE = 0.0009; // per px of mouse movement, scaled by mass
  const MAX_NUDGE = 40; // px of movement counted per event
  let hoverX = -1, hoverY = -1;
  box.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || grab.body) return;
    const r = box.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    if (hoverX >= 0) {
      const dx = Math.max(-MAX_NUDGE, Math.min(MAX_NUDGE, x - hoverX));
      const dy = Math.max(-MAX_NUDGE, Math.min(MAX_NUDGE, y - hoverY));
      for (const { body, w, h } of logos) {
        const reach = Math.max(w, h) / 2 + NUDGE_RADIUS;
        if (Math.hypot(body.position.x - x, body.position.y - y) > reach) continue;
        Body.applyForce(body, { x, y }, {
          x: dx * NUDGE_FORCE * body.mass,
          y: dy * NUDGE_FORCE * body.mass,
        });
      }
    }
    hoverX = x;
    hoverY = y;
  });
  box.addEventListener('pointerleave', () => { hoverX = hoverY = -1; });
  // Keep holding the logo when the pointer leaves the card: follow the pointer
  // anywhere on the page, but pin the grab point to the card's edges so the
  // logo gets pushed into the wall instead of escaping. Drop only on release.
  const follow = (clientX: number, clientY: number) => {
    if (!grab.body) return;
    const r = box.getBoundingClientRect();
    const x = Math.min(Math.max(clientX - r.left, 0), r.width);
    const y = Math.min(Math.max(clientY - r.top, 0), r.height);
    mouse.position.x = mouse.absolute.x = x;
    mouse.position.y = mouse.absolute.y = y;
  };
  window.addEventListener('pointermove', (e) => follow(e.clientX, e.clientY));
  window.addEventListener('touchmove', (e) => {
    const t = e.touches[0];
    if (t) follow(t.clientX, t.clientY);
  }, { passive: true });
  window.addEventListener('mouseup', release);
  window.addEventListener('touchend', release);
  window.addEventListener('pointercancel', release);
  window.addEventListener('blur', release);

  /* ---------- Health, death, score, respawn ---------- */
  const HEALTH = {
    DEATH: 0.2, // a logo dies when it has shrunk to this fraction of its full size
    HIT_MIN: 7, // impact speed (px/step) below which collisions do no damage
    HIT_DMG: 0.009, // size lost per px/step of impact above HIT_MIN
    BLAST_DMG: 0.2, // size lost at the epicentre of a basic blast…
    BLAST_POWER_DMG: 0.25, // …plus this much more for a full charge
    SPAWN_GRACE: HEALTH_GRACE,
    // all relative to how many logos this box holds (15 on desktop)
    RESPAWN_BELOW: Math.max(3, Math.round(CAPACITY * 0.67)), // when fewer logos than this remain…
    RESPAWN_MIN: Math.max(2, Math.round(CAPACITY / 3)), // …drop in at least this many…
    RESPAWN_MAX: Math.max(4, Math.round(CAPACITY * 1.33)), // …up to this many when the card was wiped out
    RESPAWN_SETTLE: 600, // ms to let a blast finish killing before counting survivors
  };
  const pending = new Map<Logo, number>();
  const damage = (l: Logo, amount: number) => {
    if (amount <= 0 || performance.now() - l.born < HEALTH.SPAWN_GRACE) return;
    if (l.golden) amount /= GOLDEN.HEALTH_MULT;
    pending.set(l, (pending.get(l) ?? 0) + amount);
  };

  let score = 0;
  const scoreEl = box.querySelector<HTMLElement>('.playground__score');
  const showScore = () => { if (scoreEl) scoreEl.textContent = String(score).padStart(3, '0'); };
  showScore();
  const plusOne = (x: number, y: number, amount = 1, gold = false) => {
    const t = document.createElement('span');
    t.className = 'playground__plus' + (gold ? ' is-gold' : '');
    t.textContent = `+${amount}`;
    t.style.left = `${x}px`;
    t.style.top = `${y}px`;
    box.append(t);
    t.addEventListener('animationend', () => t.remove());
  };

  let deathQueue = 0;
  const kill = (l: Logo) => {
    const i = logos.indexOf(l);
    if (i < 0) return;
    logos.splice(i, 1);
    byBody.delete(l.body.id);
    if (grab.body === l.body) release();
    Composite.remove(engine.world, l.body);
    l.el.remove();
    shatter(l);
    const now = performance.now();
    deathQueue = Math.max(now, deathQueue) + 45;
    if (deathQueue - now < 600) playDeath((l.base - 24) / 40, (deathQueue - now) / 1000);
    const goldKill = l.golden && performance.now() < l.goldUntil;
    const pts = goldKill ? GOLDEN.SCORE : 1;
    score += pts;
    showScore();
    plusOne(l.body.position.x, l.body.position.y, pts, goldKill);
    if (goldKill) nuke(l.body.position.x, l.body.position.y);
  };

  // golden-logo detonation: everything inside half the card width dies instantly
  const nuke = (x: number, y: number) => {
    const radius = width * GOLDEN.NUKE_RADIUS;
    playNuke();
    goldBlast(x, y, radius);
    explode(x, y, 1, GOLDEN.COLOR); // shove the survivors outside the radius too
    const doomed = logos.filter((o) => Math.hypot(o.body.position.x - x, o.body.position.y - y) <= radius);
    // chain golden logos on the next frame so blasts ripple instead of recursing
    window.setTimeout(() => doomed.forEach((o) => kill(o)), 0);
  };

  // apply the damage collected this step: shrink (keeping physics in sync) or die
  const applyDamage = () => {
    for (const [l, amount] of pending) {
      if (!byBody.has(l.body.id)) continue;
      const hp = l.hp - amount;
      if (hp <= HEALTH.DEATH) { kill(l); continue; }
      const f = hp / l.hp;
      Body.scale(l.body, f, f);
      l.hp = hp;
      l.w = l.base * hp;
      l.h = l.w * LOGO_RATIO;
      l.el.style.width = `${l.w}px`;
      l.el.style.height = `${l.h}px`;
    }
    pending.clear();
  };

  let respawning = false;
  const checkRespawn = () => {
    if (respawning || logos.length >= HEALTH.RESPAWN_BELOW) return;
    respawning = true;
    window.setTimeout(() => {
      // the fewer survivors, the bigger the reinforcement wave (9 left → 5 … 0 left → 20)
      const left = Math.min(logos.length, HEALTH.RESPAWN_BELOW - 1);
      const t = 1 - left / (HEALTH.RESPAWN_BELOW - 1);
      const n = Math.round(HEALTH.RESPAWN_MIN + t * (HEALTH.RESPAWN_MAX - HEALTH.RESPAWN_MIN));
      for (let i = 0; i < n; i++) {
        window.setTimeout(() => {
          const base = randomBase();
          const l = makeLogo(base, base / 2 + Math.random() * Math.max(1, width - base), base / 2 + 2);
          Body.setVelocity(l.body, { x: (Math.random() - 0.5) * 4, y: 2 });
          l.el.classList.add('is-spawning');
          if (i === n - 1) respawning = false;
        }, i * 110);
      }
    }, HEALTH.RESPAWN_SETTLE);
  };

  /* ---------- Collision sounds (logo↔logo and logo↔wall) ---------- */
  const HIT_MIN = 1.2; // impact speed (px/step) below which it's silent — ignores resting jitter
  const HIT_MAX = 22; // impact speed that maps to the (capped) max volume
  const sizeOf = (id: number) => { const l = byBody.get(id); return l ? (l.w - 24) / 40 : 0; };
  const lastHit = new Map<number, number>();
  let hitsThisFrame = 0;
  Events.on(engine, 'beforeUpdate', () => { hitsThisFrame = 0; });
  Events.on(engine, 'collisionStart', (ev) => {
    const now = performance.now();
    for (const pair of ev.pairs) {
      const { bodyA, bodyB, collision } = pair;
      const n = collision.normal;
      const rel = Math.abs(
        (bodyA.velocity.x - bodyB.velocity.x) * n.x + (bodyA.velocity.y - bodyB.velocity.y) * n.y,
      );
      // damage: harder impacts hurt more (walls and other logos alike)
      if (rel > HEALTH.HIT_MIN) {
        const dmg = (rel - HEALTH.HIT_MIN) * HEALTH.HIT_DMG;
        const a = byBody.get(bodyA.id), b = byBody.get(bodyB.id);
        if (a) damage(a, dmg);
        if (b) damage(b, dmg);
      }
      if (rel < HIT_MIN || hitsThisFrame >= 3) continue;
      const mover = bodyA.isStatic ? bodyB : bodyA;
      if (now - (lastHit.get(mover.id) ?? 0) < 60) continue;
      lastHit.set(mover.id, now);
      hitsThisFrame++;
      const strength = (rel - HIT_MIN) / (HIT_MAX - HIT_MIN);
      const size = Math.max(sizeOf(bodyA.id), sizeOf(bodyB.id));
      playHit(Math.min(1, strength), size);
    }
  });

  /* ---------- Keep everything inside the card ---------- */
  const confine = () => {
    for (const { body, w, h } of logos) {
      const r = Math.max(w, h) / 2;
      let { x, y } = body.position;
      let { x: vx, y: vy } = body.velocity;
      const speed = Math.hypot(vx, vy);
      if (speed > MAX_SPEED) {
        vx = (vx / speed) * MAX_SPEED;
        vy = (vy / speed) * MAX_SPEED;
        Body.setVelocity(body, { x: vx, y: vy });
      }
      const cx = Math.min(Math.max(x, r), width - r);
      const cy = Math.min(Math.max(y, r), height - r);
      if (cx !== x || cy !== y) {
        Body.setPosition(body, { x: cx, y: cy });
        Body.setVelocity(body, { x: cx !== x ? -vx * 0.4 : vx, y: cy !== y ? -vy * 0.4 : vy });
      }
    }
  };

  /* ---------- Resize ---------- */
  new ResizeObserver(() => {
    const nw = box.clientWidth;
    const nh = box.clientHeight;
    if (nw === width && nh === height) return;
    width = nw;
    height = nh;
    buildWalls();
    confine();
  }).observe(box);

  /* ---------- Explosions: random ones (silent), taps, and hold-to-charge blasts ---------- */
  const EXPLOSION = {
    MIN_GAP: 5, // seconds between random explosions (random in this range)
    MAX_GAP: 11,
    RADIUS: 240, // px reach of a basic blast
    FORCE: 48, // px/step velocity kick at the centre of a basic blast
    PARTICLES: 34,
  };
  const CHARGE = {
    MAX: 3, // seconds to full charge
    RING: 22, // px radius of the charge ring around the cursor
    TAP: 0.15, // presses shorter than this are a plain tap
  };
  type RGB = [number, number, number];
  // charge colours: white → yellow (1s) → orange (2s) → cyan at full charge (3s)
  const TIER_COLORS: RGB[] = [
    [255, 255, 255],
    [255, 214, 74],
    [255, 140, 56],
    [80, 236, 255],
  ];
  const tierOf = (s: number) => (s >= CHARGE.MAX ? 3 : s >= 2 ? 2 : s >= 1 ? 1 : 0);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const chargeColor = (s: number): RGB => {
    if (s >= CHARGE.MAX) return TIER_COLORS[3];
    if (s >= 2) return TIER_COLORS[2];
    const i = Math.floor(s), t = s - i; // ease between tiers during the first two seconds
    const a = TIER_COLORS[i], b = TIER_COLORS[i + 1];
    return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  };
  const rgba = (c: RGB, a: number) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${Math.max(0, a).toFixed(3)})`;

  const fx = box.querySelector<HTMLCanvasElement>('.playground__fx');
  const ctx2d = fx?.getContext('2d') ?? null;
  type Particle = { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: RGB; glow: boolean };
  type Ring = { x: number; y: number; age: number; radius: number; color: RGB; dur: number; flash: number };
  const particles: Particle[] = [];
  const rings: Ring[] = [];

  // motion trails: recent centre positions per logo, length follows speed
  const TRAIL = {
    MIN_SPEED: 10, // px/step below which trails fade away completely
    FULL_SPEED: 22, // px/step at which a trail is at full strength
    MAX_POINTS: 34, // longest trail (frames of history)
    PER_SPEED: 1.1, // extra history frames per px/step above MIN_SPEED
    WIDTH: 0.16, // trail width as a fraction of the logo width (at the head)
  };
  const drawTrails = () => {
    let drew = false;
    if (!ctx2d || !getKnobs().trails) return drew; // the governor drops trails only where the CPU can't keep up
    ctx2d.lineCap = 'butt';
    ctx2d.lineJoin = 'round';
    logos.forEach(({ body, w, h, trail }) => {
      const tr = trail;
      const t = tr.pts;
      const speed = body.speed;
      t.unshift({ x: body.position.x, y: body.position.y });
      // only fast logos leave a trail; it lags far behind and shrinks back gradually as they slow
      const want = speed > TRAIL.MIN_SPEED
        ? Math.min(TRAIL.MAX_POINTS, Math.round((speed - TRAIL.MIN_SPEED) * TRAIL.PER_SPEED) + 6)
        : 0;
      t.length = Math.min(t.length, Math.max(want, t.length - 2));
      const target = Math.max(0, Math.min(1, (speed - TRAIL.MIN_SPEED) / (TRAIL.FULL_SPEED - TRAIL.MIN_SPEED)));
      tr.alpha += (target - tr.alpha) * (target > tr.alpha ? 0.5 : 0.08);
      if (t.length < 2 || tr.alpha < 0.01) return;

      // start behind the logo, never under it (no dot in the middle)
      const hide = Math.max(w, h) * 0.55;
      const head = t[0];
      for (let j = 1; j < t.length; j++) {
        const a = t[j - 1], b = t[j];
        if (Math.hypot(b.x - head.x, b.y - head.y) < hide) continue;
        const f = 1 - j / t.length; // 1 near the logo → 0 at the tail
        ctx2d.strokeStyle = `rgba(255,255,255,${(0.28 * f * tr.alpha).toFixed(3)})`;
        ctx2d.lineWidth = w * TRAIL.WIDTH * f + 0.4;
        ctx2d.beginPath();
        ctx2d.moveTo(a.x, a.y);
        ctx2d.lineTo(b.x, b.y);
        ctx2d.stroke();
        drew = true;
      }
    });
    return drew;
  };

  let nextBlast = performance.now() + 2500 + Math.random() * 3000;

  /**
   * power 0 = basic blast, 1 = full charge. Bigger power → wider reach, harder push,
   * more debris, bigger shockwave. Colour follows the charge tier.
   */
  const explode = (
    x = 30 + Math.random() * Math.max(1, width - 60),
    y = 30 + Math.random() * Math.max(1, height - 60),
    power = 0,
    color: RGB = TIER_COLORS[0],
  ) => {
    const radius = EXPLOSION.RADIUS * (1 + power * 1.3);
    const force = EXPLOSION.FORCE * (1 + power * 1.6);
    // push the logos away from the blast, harder the closer they are
    for (const L of logos) {
      const body = L.body;
      let dx = body.position.x - x;
      let dy = body.position.y - y;
      if (Math.hypot(dx, dy) < 4) {
        // blast went off right on this logo: launch it up and to a random side
        const ang = -Math.PI / 2 + (Math.random() - 0.5) * 1.6;
        dx = Math.cos(ang) * 4;
        dy = Math.sin(ang) * 4;
      }
      const d = Math.hypot(dx, dy);
      if (d > radius) continue;
      const falloff = Math.pow(1 - d / radius, 1.2);
      const k = falloff * force;
      damage(L, falloff * (HEALTH.BLAST_DMG + power * HEALTH.BLAST_POWER_DMG));
      Body.setVelocity(body, {
        x: body.velocity.x + (dx / d) * k,
        y: body.velocity.y + (dy / d) * k - k * 0.25, // a little lift
      });
      Body.setAngularVelocity(body, body.angularVelocity + (Math.random() - 0.5) * 0.4 * (k / force) * (1 + power));
    }
    // debris thrown out by the same blast
    const count = Math.round(EXPLOSION.PARTICLES * (1 + power * 2.2) * getKnobs().particles);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (2 + Math.random() * 7) * (1 + power * 0.9);
      const max = (0.9 + Math.random() * 1.3) * (1 + power * 0.4);
      particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1.5, life: max, max,
        size: 1 + Math.random() * (1.8 + power),
        color: Math.random() < 0.25 ? TIER_COLORS[0] : color,
        glow: power > 0.3,
      });
    }
    rings.push({ x, y, age: 0, radius: radius * 0.75, color, dur: 0.55 + power * 0.35, flash: 46 * (1 + power * 1.5) });
    if (power > 0.5) rings.push({ x, y, age: -0.08, radius: radius * 0.5, color, dur: 0.5 + power * 0.3, flash: 0 });
  };

  function goldBlast(x: number, y: number, radius: number) {
    rings.push({ x, y, age: 0, radius, color: GOLDEN.COLOR, dur: 0.7, flash: radius * 0.9 });
    rings.push({ x, y, age: -0.06, radius: radius * 0.8, color: [255, 255, 255], dur: 0.55, flash: 0 });
    rings.push({ x, y, age: -0.14, radius: radius * 1.05, color: GOLDEN.COLOR, dur: 0.8, flash: 0 });
    for (let i = 0; i < 90; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 4 + Math.random() * 12;
      const max = 0.8 + Math.random() * 1.2;
      particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2, life: max, max,
        size: 1 + Math.random() * 2.4, color: Math.random() < 0.3 ? [255, 255, 255] : GOLDEN.COLOR, glow: true,
      });
    }
  }
  // golden logos shed little yellow sparks; their status runs out after GOLDEN.WINDOW
  function stepGolden(dt: number) {
    const now = performance.now();
    for (const l of logos) {
      if (!l.golden) continue;
      if (now > l.goldUntil) {
        l.golden = false;
        l.el.classList.remove('is-golden');
        continue;
      }
      l.sparkT += dt;
      while (l.sparkT > 45) {
        l.sparkT -= 45;
        const a = Math.random() * Math.PI * 2;
        const max = 0.4 + Math.random() * 0.5;
        particles.push({
          x: l.body.position.x + Math.cos(a) * l.w * 0.4, y: l.body.position.y + Math.sin(a) * l.h * 0.4,
          vx: Math.cos(a) * (0.5 + Math.random()), vy: -0.6 - Math.random() * 1.2, life: max, max,
          size: 0.7 + Math.random() * 1.2, color: GOLDEN.COLOR, glow: true,
        });
      }
    }
  }

  // a dying logo bursts into tiny white shards that fade out
  function shatter(l: Logo) {
    const { x, y } = l.body.position;
    const vx0 = l.body.velocity.x * 0.4, vy0 = l.body.velocity.y * 0.4;
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 1 + Math.random() * 5;
      const max = 0.5 + Math.random() * 0.8;
      particles.push({
        x: x + (Math.random() - 0.5) * l.w * 0.6, y: y + (Math.random() - 0.5) * l.h * 0.6,
        vx: vx0 + Math.cos(a) * v, vy: vy0 + Math.sin(a) * v - 1, life: max, max,
        size: 0.6 + Math.random() * 1.2, color: TIER_COLORS[0], glow: false,
      });
    }
    // red death pulse: a red flash plus two expanding red rings
    rings.push({ x, y, age: 0, radius: 30 + l.base * 0.4, color: DEATH_RED, dur: 0.45, flash: 26 + l.base * 0.4 });
    rings.push({ x, y, age: -0.12, radius: 22 + l.base * 0.3, color: DEATH_RED, dur: 0.4, flash: 0 });
  }
  const DEATH_RED: RGB = [255, 56, 64];

  /* ---------- Hold-to-charge ---------- */
  type Charge = { x: number; y: number; t0: number; id: number; hum: ReturnType<typeof startChargeHum>; full: boolean };
  let charge: Charge | null = null;
  const heldFor = () => (charge ? (performance.now() - charge.t0) / 1000 : 0);

  const endCharge = () => {
    if (!charge) return null;
    const c = charge;
    c.hum.stop();
    charge = null;
    box.classList.remove('is-charging');
    grab.collisionFilter.mask = 0xffffffff; // logos can be grabbed again
    return c;
  };
  const fireCharge = () => {
    const s = Math.min(heldFor(), CHARGE.MAX);
    const c = endCharge();
    if (!c) return;
    if (s < CHARGE.TAP) {
      explode(c.x, c.y, 0, TIER_COLORS[0]);
      playBoom(0);
      return;
    }
    const tier = tierOf(s);
    explode(c.x, c.y, s / CHARGE.MAX, TIER_COLORS[tier]);
    playBoom(tier);
  };

  const drawCharge = (k: number) => {
    if (!charge || !ctx2d) return;
    const s = Math.min(heldFor(), CHARGE.MAX);
    const p = s / CHARGE.MAX;
    const full = s >= CHARGE.MAX;
    if (full && !charge.full) {
      charge.full = true;
      playChargeFull();
    }
    charge.hum.update(p, full);
    const c = chargeColor(s);
    // centred exactly on the pointer at all times; the build-up shows as a jittering radius instead
    const { x, y } = charge;
    const r = CHARGE.RING + (full ? Math.sin(performance.now() / 40) * 1.5 : (Math.random() - 0.5) * p * p * 2.4);

    ctx2d.save();
    ctx2d.lineCap = 'round';
    // track
    ctx2d.beginPath();
    ctx2d.arc(x, y, r, 0, Math.PI * 2);
    ctx2d.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx2d.lineWidth = 3;
    ctx2d.stroke();
    // progress
    ctx2d.shadowColor = rgba(c, 0.9);
    ctx2d.shadowBlur = 6 + p * 14;
    ctx2d.beginPath();
    ctx2d.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.001, p));
    ctx2d.strokeStyle = rgba(c, 0.95);
    ctx2d.lineWidth = 3 + p * 1.5;
    ctx2d.stroke();
    // core
    ctx2d.beginPath();
    ctx2d.arc(x, y, 2 + p * 3, 0, Math.PI * 2);
    ctx2d.fillStyle = rgba(c, 0.5 + p * 0.5);
    ctx2d.fill();
    ctx2d.restore();

    // full charge: cyan sparks crackle off the ring
    if (full) {
      const n = Math.random() < 0.5 * k ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = 1.5 + Math.random() * 3;
        const max = 0.35 + Math.random() * 0.45;
        particles.push({
          x: x + Math.cos(a) * r, y: y + Math.sin(a) * r,
          vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.5, life: max, max,
          size: 0.8 + Math.random() * 1.4, color: TIER_COLORS[3], glow: true,
        });
      }
    }
  };

  let fxDrawn = true;
  const stepFx = (dt: number) => {
    if (!ctx2d || !fx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (fx.width !== Math.round(width * dpr) || fx.height !== Math.round(height * dpr)) {
      fx.width = Math.round(width * dpr);
      fx.height = Math.round(height * dpr);
    }
    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Only touch the canvas when there is (or was) something on it: clearing an empty
    // canvas every frame still re-commits it to the compositor — a full-size texture
    // upload per frame on phones, for nothing.
    if (fxDrawn) ctx2d.clearRect(0, 0, width, height);
    const k = dt / 16.67;
    const trails = drawTrails();
    const charging = !!charge;
    drawCharge(k);
    fxDrawn = trails || charging || particles.length > 0 || rings.length > 0;
    if (!particles.length && !rings.length) return;

    // shockwave rings + flash
    for (let i = rings.length - 1; i >= 0; i--) {
      const ring = rings[i];
      ring.age += dt / 1000;
      if (ring.age < 0) continue;
      const t = ring.age / ring.dur;
      if (t >= 1) { rings.splice(i, 1); continue; }
      const ease = 1 - Math.pow(1 - t, 3);
      if (ring.flash && t < 0.25) {
        const g = ctx2d.createRadialGradient(ring.x, ring.y, 0, ring.x, ring.y, ring.flash);
        g.addColorStop(0, rgba(ring.color, 0.45 * (1 - t / 0.25)));
        g.addColorStop(1, rgba(ring.color, 0));
        ctx2d.fillStyle = g;
        ctx2d.fillRect(ring.x - ring.flash, ring.y - ring.flash, ring.flash * 2, ring.flash * 2);
      }
      ctx2d.beginPath();
      ctx2d.arc(ring.x, ring.y, 6 + ease * ring.radius, 0, Math.PI * 2);
      ctx2d.strokeStyle = rgba(ring.color, 0.55 * (1 - t));
      ctx2d.lineWidth = 2 * (1 - t) + 0.5;
      ctx2d.stroke();
    }

    // debris: gravity, air drag, bounces off the card walls, fades out
    for (let i = particles.length - 1; i >= 0; i--) {
      const q = particles[i];
      q.life -= dt / 1000;
      if (q.life <= 0) { particles.splice(i, 1); continue; }
      q.vy += 0.28 * k;
      q.vx *= Math.pow(0.985, k);
      q.vy *= Math.pow(0.985, k);
      q.x += q.vx * k;
      q.y += q.vy * k;
      if (q.x < q.size) { q.x = q.size; q.vx = Math.abs(q.vx) * 0.5; }
      if (q.x > width - q.size) { q.x = width - q.size; q.vx = -Math.abs(q.vx) * 0.5; }
      if (q.y < q.size) { q.y = q.size; q.vy = Math.abs(q.vy) * 0.5; }
      if (q.y > height - q.size) { q.y = height - q.size; q.vy = -Math.abs(q.vy) * 0.45; q.vx *= 0.8; }
      const a = Math.min(1, (q.life / q.max) * 1.6) * 0.9;
      ctx2d.shadowBlur = q.glow ? 6 : 0;
      ctx2d.shadowColor = rgba(q.color, a);
      ctx2d.fillStyle = rgba(q.color, a);
      ctx2d.beginPath();
      ctx2d.arc(q.x, q.y, q.size, 0, Math.PI * 2);
      ctx2d.fill();
    }
    ctx2d.shadowBlur = 0;
  };

  /* ---------- Pointer: hold empty space to charge, tap a logo to blow it up ---------- */
  const local = (cx: number, cy: number) => {
    // map viewport coordinates into the card's own (canvas) space: skip the card's border and
    // undo any CSS scale on it or its ancestors, so the ring sits exactly under the cursor
    const rect = box.getBoundingClientRect();
    const sx = box.offsetWidth ? rect.width / box.offsetWidth : 1;
    const sy = box.offsetHeight ? rect.height / box.offsetHeight : 1;
    return {
      x: Math.min(Math.max((cx - rect.left) / (sx || 1) - box.clientLeft, 0), width),
      y: Math.min(Math.max((cy - rect.top) / (sy || 1) - box.clientTop, 0), height),
    };
  };
  // a quick click on a logo (released fast, barely moved) blows it up instead of grabbing
  const TAP_MS = 220;
  const TAP_MOVE = 6;
  let tap: { x: number; y: number; cx: number; cy: number; t: number } | null = null;

  box.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const { x, y } = local(e.clientX, e.clientY);
    const hit = Query.point(logos.map((l) => l.body), { x, y });
    if (!hit.length) {
      endCharge();
      charge = { x, y, t0: performance.now(), id: e.pointerId, hum: startChargeHum(), full: false };
      box.classList.add('is-charging');
      grab.collisionFilter.mask = 0; // don't pick up logos that fly under the cursor while charging
    } else {
      tap = { x, y, cx: e.clientX, cy: e.clientY, t: performance.now() };
    }
  });
  window.addEventListener('pointermove', (e) => {
    if (!charge || e.pointerId !== charge.id) return;
    const p = local(e.clientX, e.clientY); // the ring follows the cursor, kept inside the card
    charge.x = p.x;
    charge.y = p.y;
  });
  window.addEventListener('pointerup', (e) => {
    if (charge && e.pointerId === charge.id) fireCharge();
    if (!tap) return;
    const quick = performance.now() - tap.t < TAP_MS;
    const still = Math.hypot(e.clientX - tap.cx, e.clientY - tap.cy) < TAP_MOVE;
    if (quick && still) {
      release();
      explode(tap.x, tap.y);
      playBoom(0);
    }
    tap = null;
  });
  window.addEventListener('pointercancel', () => { endCharge(); });
  window.addEventListener('blur', () => { endCharge(); });

  /* ---------- Loop (paused when off screen) ---------- */
  let visible = true;
  let raf = 0;
  let last = performance.now();
  // resting logos don't change: skip their style writes (each write restyles the logo and its SVG)
  const lastTf = new WeakMap<HTMLElement, string>();
  const render = () => {
    for (const { el, body, w, h } of logos) {
      const t = `translate(${(body.position.x - w / 2).toFixed(1)}px, ${(body.position.y - h / 2).toFixed(1)}px) rotate(${body.angle.toFixed(3)}rad)`;
      if (lastTf.get(el) !== t) { lastTf.set(el, t); el.style.transform = t; }
    }
  };
  // lite mode: once the pile lies still the game stops until someone reaches for it
  // (a resting pile keeps jittering by fractions of a pixel, so it's judged by distance per second)
  let wokeAt = last, sampledAt = 0;
  const sampled = new Map<Logo, [number, number]>();
  const settledDown = (now: number) => {
    if (now - sampledAt < 1000) return false;
    sampledAt = now;
    let far = 0;
    for (const l of logos) {
      const { x, y } = l.body.position, o = sampled.get(l);
      far = Math.max(far, o ? Math.hypot(x - o[0], y - o[1]) : 1e3);
    }
    sampled.clear();
    for (const l of logos) sampled.set(l, [l.body.position.x, l.body.position.y]);
    return far < 12 && now - wokeAt > 4000 && !respawning && !box.matches('.is-grabbing, .is-charging');
  };
  const wake = () => { wokeAt = performance.now(); if (visible && !homeHidden() && !raf) { last = performance.now(); raf = requestAnimationFrame(tick); } };
  for (const type of ['pointerenter', 'pointermove', 'pointerdown'] as const) box.addEventListener(type, wake, { passive: true });
  const tick = (now: number) => {
    // on a CPU-limited device the governor may run the game at 45 Hz (physics + drawing)
    if (fxOff('game')) { last = now; raf = visible && !homeHidden() ? requestAnimationFrame(tick) : 0; return; }
    const hz = getKnobs().physicsHz;
    if (hz && now - last < 1000 / hz - 2) { raf = visible && !homeHidden() ? requestAnimationFrame(tick) : 0; return; }
    const t0 = performance.now();
    const dt = Math.min(now - last, 1000 / 60);
    last = now;
    if (now >= nextBlast) {
      if (!reduceMotion && !isLite()) explode();
      nextBlast = now + (EXPLOSION.MIN_GAP + Math.random() * (EXPLOSION.MAX_GAP - EXPLOSION.MIN_GAP)) * 1000;
    }
    Engine.update(engine, dt);
    applyDamage();
    stepGolden(dt);
    checkRespawn();
    confine();
    render();
    stepFx(dt);
    reportCpu('playground', performance.now() - t0);
    if (isLite() && settledDown(now)) { raf = 0; return; }
    raf = visible && !homeHidden() ? requestAnimationFrame(tick) : 0;
  };
  onKnobs(() => wake());
  // pause while the home page is hidden behind a view; resume when it's back
  for (const type of ['viewchange', 'homeback']) window.addEventListener(type, () => {
    if (!homeHidden() && visible && !raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
  });
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    cancelAnimationFrame(raf);
    raf = 0;
    if (visible && !homeHidden()) {
      last = performance.now();
      if (nextBlast < last) nextBlast = last + 1500 + Math.random() * 3000; // no backlog after being off screen
      raf = requestAnimationFrame(tick);
    }
  }).observe(box);

  render();
  // show the logos once they're pixelated (they fade in either way after a short wait)
  let shown = false;
  const show = () => { if (!shown) { shown = true; box.classList.add('is-ready'); } };
  pixelateLogo(svgMarkup).then((px) => {
    if (px) { logoMarkup = px; box.querySelectorAll<HTMLElement>('.playground__logo').forEach((e) => { e.innerHTML = px; }); }
    show();
  });
  setTimeout(show, 1500);
  loadSurvival(box, svgMarkup);
  // the first press anywhere unlocks audio: get the card's sounds ready right after it
  const warm = () => setTimeout(() => warmSounds(CARD_SOUNDS), 300);
  for (const type of ['pointerup', 'keyup'] as const) window.addEventListener(type, warm, { once: true, passive: true });

  // dev-only helper for testing: window.__playground.spawnGolden()
  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__playground = {
      spawnGolden: () => makeLogo(randomBase(), width / 2, 40, undefined, true),
      logos: () => logos.map((l) => ({ golden: l.golden, hp: +l.hp.toFixed(2), x: Math.round(l.body.position.x), y: Math.round(l.body.position.y) })),
    };
  }
}
