import Matter from 'matter-js';
import { isLite, onKnobs } from './perf';

/**
 * About panel decoration: faint white logos (3% opacity) drop into the text section and pile
 * up at the bottom, like the logo game but untouchable — no mouse, no touch. They fall each
 * time the panel opens, and the simulation stops as soon as everything has settled.
 */
const OPACITY = 0.03;
const RATIO = 49 / 50; // logo.svg viewBox height / width

export function initAboutLogos() {
  const panel = document.querySelector<HTMLElement>('.about');
  const content = panel?.querySelector<HTMLElement>('.about__content');
  const photo = panel?.querySelector<HTMLElement>('.about__photo');
  const mark = document.querySelector<SVGElement>('.header__logo svg');
  if (!panel || !content || !photo || !mark) return;

  const canvas = document.createElement('canvas');
  canvas.className = 'about__logos';
  canvas.setAttribute('aria-hidden', 'true');
  panel.querySelector('.about__bg')?.after(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // the header mark, recoloured white, as a bitmap source for the canvas
  const svg = mark.cloneNode(true) as SVGElement;
  svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  svg.setAttribute('width', '200');
  svg.setAttribute('height', String(Math.round(200 * RATIO)));
  svg.querySelectorAll('[fill]').forEach((n) => n.setAttribute('fill', '#fff'));
  svg.setAttribute('fill', '#fff');
  svg.style.color = '#fff';
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.outerHTML)}`;

  const { Engine, Bodies, Composite, Body } = Matter;
  let engine: Matter.Engine | null = null;
  let logos: { body: Matter.Body; w: number; h: number }[] = [];
  let raf = 0, spawnTimer = 0, last = 0, started = 0;
  let W = 0, H = 0, dpr = 1;

  /** the text section of the panel: right column on desktop, the lower half on phones */
  const region = () => {
    const p = panel.getBoundingClientRect(), ph = photo.getBoundingClientRect();
    const stacked = ph.bottom < p.bottom - 40 && ph.right > p.right - 40; // photo above the text
    return stacked
      ? { x: 0, y: ph.bottom - p.top, w: p.width, h: p.bottom - ph.bottom }
      : { x: ph.right - p.left, y: 0, w: p.right - ph.right, h: p.height };
  };

  const draw = () => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!img.complete) return;
    ctx.globalAlpha = OPACITY;
    for (const l of logos) {
      ctx.save();
      ctx.translate(l.body.position.x, l.body.position.y);
      ctx.rotate(l.body.angle);
      ctx.drawImage(img, -l.w / 2, -l.h / 2, l.w, l.h);
      ctx.restore();
    }
  };

  const stop = () => { cancelAnimationFrame(raf); raf = 0; clearTimeout(spawnTimer); };
  const tick = (now: number) => {
    if (!engine) return;
    const dt = Math.min(now - last, 33);
    last = now;
    Engine.update(engine, dt);
    draw();
    const settled = logos.length > 0 && logos.every((l) => l.body.isSleeping) && !spawnTimer;
    // stop once the pile is still (or after a while regardless — it's only decoration)
    raf = settled || now - started > 14000 ? 0 : requestAnimationFrame(tick);
  };

  const drop = () => {
    stop();
    if (isLite()) return;
    const r = region();
    if (r.w < 80 || r.h < 80) return;
    W = r.w; H = r.h; dpr = Math.min(devicePixelRatio || 1, 2);
    Object.assign(canvas.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${W}px`, height: `${H}px` });
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);

    engine = Engine.create({ enableSleeping: true });
    engine.gravity.y = 1;
    const T = 200, wall = { isStatic: true };
    Composite.add(engine.world, [
      Bodies.rectangle(W / 2, H + T / 2, W + T * 2, T, wall), // floor
      Bodies.rectangle(-T / 2, H / 2 - H, T, H * 3, wall), // left
      Bodies.rectangle(W + T / 2, H / 2 - H, T, H * 3, wall), // right
    ]);
    // enough logos to make a loose pile along the bottom, not to fill the panel
    const base = Math.max(44, Math.min(96, W / 7));
    const count = Math.round(Math.min(28, Math.max(10, (W / base) * 2.4)));
    logos = [];
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let n = 0;
    const spawnOne = () => {
      const w = base * (0.7 + Math.random() * 0.6), h = w * RATIO;
      const body = Bodies.rectangle(w / 2 + Math.random() * (W - w), -h - Math.random() * 120, w, h, {
        chamfer: { radius: w * 0.22 },
        restitution: 0.2, friction: 0.35, frictionAir: 0.015, density: 0.002,
        angle: (Math.random() - 0.5) * Math.PI,
      });
      Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.08);
      Composite.add(engine!.world, body);
      logos.push({ body, w, h });
    };
    if (reduce) {
      // no falling: build the settled pile off-screen and show it as it lands
      for (; n < count; n++) { spawnOne(); for (let s = 0; s < 40; s++) Engine.update(engine, 16); }
      for (let s = 0; s < 400; s++) Engine.update(engine, 16);
      draw();
      return;
    }
    // a staggered shower, so they tumble onto each other instead of landing as one block
    const next = () => {
      spawnOne();
      spawnTimer = ++n < count ? window.setTimeout(next, 70 + Math.random() * 90) : 0;
    };
    spawnTimer = window.setTimeout(next, 380); // let the text start rising first
    last = started = performance.now();
    raf = requestAnimationFrame(tick);
  };

  const clear = () => { stop(); if (engine) { Composite.clear(engine.world, false); Engine.clear(engine); } engine = null; logos = []; ctx.clearRect(0, 0, canvas.width, canvas.height); };

  onKnobs((k) => { if (k.lite) stop(); });
  let wasOpen = false;
  new MutationObserver(() => {
    const isOpen = panel.classList.contains('is-open');
    if (isOpen === wasOpen) return;
    wasOpen = isOpen;
    if (isOpen) drop();
    else window.setTimeout(() => { if (!panel.classList.contains('is-open')) clear(); }, 600); // after the panel fades out
  }).observe(panel, { attributes: true, attributeFilter: ['class'] });
  if (panel.classList.contains('is-open')) { wasOpen = true; drop(); }

  let rt = 0;
  window.addEventListener('resize', () => {
    if (!wasOpen) return;
    clearTimeout(rt);
    rt = window.setTimeout(drop, 250);
  });
  img.onload = () => { if (engine && !raf) draw(); };
}
