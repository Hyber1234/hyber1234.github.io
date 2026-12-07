/**
 * Header logo hover animation, built from the intro clip (public/intro.mp4).
 *
 * The clip is white-on-black, so its frames are turned into transparent sprites here
 * (brightness → alpha); no separate transparent export is needed.
 *
 *  hover  → plays the morph in reverse, back to the front-facing "H" with its eye open
 *         → then keeps blinking (with a pause between blinks)
 *  click / unhover → plays forward through the morph back to the normal logo
 */
const CLIP = {
  FPS: 30, // sampling rate for the sprite frames
  FACE: 1.1, // s: front-facing H, eye open, looking straight
  BLINK: 0.895, // s: eye fully closed
  LOGO: 2.05, // s: full logo (the resting state)
  CROP: [0.12, 0.88] as const, // part of the frame that holds the artwork
  SIZE: 192, // px: sprite resolution
};
const SPEED = {
  MORPH: 1.15, // × real time for the reverse / forward morph
  BLINK: 2.4, // × real time for the eye closing / opening
  HOLD_MIN: 1100, // ms between blinks (random in range)
  HOLD_MAX: 2600,
};

type Mode = 'idle' | 'toFace' | 'hold' | 'close' | 'open' | 'toLogo';

export async function initLogoHover(link: HTMLElement, src = '/intro.mp4') {
  const frames = await extractFrames(src).catch(() => null);
  if (!frames || !frames.length) return;
  const t0 = CLIP.BLINK - 1 / CLIP.FPS; // first sampled time
  const frameAt = (t: number) => frames[Math.max(0, Math.min(frames.length - 1, Math.round((t - t0) * CLIP.FPS)))];

  // place the sprite canvas so the logo inside it sits exactly over the SVG logo
  const canvas = document.createElement('canvas');
  canvas.className = 'header__logo-anim';
  canvas.width = canvas.height = CLIP.SIZE;
  canvas.setAttribute('aria-hidden', 'true');
  link.append(canvas);
  const ctx = canvas.getContext('2d')!;
  const fit = () => {
    const box = bbox(frameAt(CLIP.LOGO));
    const w = link.clientWidth, h = link.clientHeight;
    const cw = w / box.w, ch = h / box.h;
    canvas.style.width = `${cw}px`;
    canvas.style.height = `${ch}px`;
    canvas.style.left = `${-box.x * cw}px`;
    canvas.style.top = `${-box.y * ch}px`;
  };
  fit();
  new ResizeObserver(fit).observe(link);

  let mode: Mode = 'idle';
  let t = CLIP.LOGO;
  let holdUntil = 0;
  let raf = 0;
  let last = 0;
  const draw = () => {
    ctx.clearRect(0, 0, CLIP.SIZE, CLIP.SIZE);
    ctx.drawImage(frameAt(t), 0, 0);
  };
  const step = (now: number) => {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    switch (mode) {
      case 'toFace':
        t -= dt * SPEED.MORPH;
        if (t <= CLIP.FACE) { t = CLIP.FACE; mode = 'hold'; holdUntil = now + 350; }
        break;
      case 'hold':
        if (now >= holdUntil) mode = 'close';
        break;
      case 'close':
        t -= dt * SPEED.BLINK;
        if (t <= CLIP.BLINK) { t = CLIP.BLINK; mode = 'open'; }
        break;
      case 'open':
        t += dt * SPEED.BLINK;
        if (t >= CLIP.FACE) {
          t = CLIP.FACE;
          mode = 'hold';
          holdUntil = now + SPEED.HOLD_MIN + Math.random() * (SPEED.HOLD_MAX - SPEED.HOLD_MIN);
        }
        break;
      case 'toLogo':
        t += dt * SPEED.MORPH;
        if (t >= CLIP.LOGO) { t = CLIP.LOGO; mode = 'idle'; }
        break;
    }
    draw();
    if (mode === 'idle') {
      link.classList.remove('is-animating');
      raf = 0;
      return;
    }
    raf = requestAnimationFrame(step);
  };
  const run = (m: Mode) => {
    mode = m;
    link.classList.add('is-animating');
    if (!raf) { last = performance.now(); draw(); raf = requestAnimationFrame(step); }
  };

  const ready = () => document.documentElement.classList.contains('revealed');
  link.addEventListener('pointerenter', (e) => {
    if (e.pointerType !== 'mouse' || !ready()) return;
    if (mode === 'idle' || mode === 'toLogo') run('toFace');
  });
  const back = () => { if (mode !== 'idle') run('toLogo'); };
  link.addEventListener('pointerleave', back);
  link.addEventListener('click', (e) => {
    // the logo already links to this page — a click morphs it back instead of reloading
    e.preventDefault();
    if (mode === 'idle') return;
    back();
  });
}

/** Seek through the clip and turn each frame into a transparent white sprite. */
async function extractFrames(src: string) {
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  video.playsInline = true;
  video.src = src;
  await new Promise<void>((res, rej) => {
    video.addEventListener('loadeddata', () => res(), { once: true });
    video.addEventListener('error', () => rej(new Error('video')), { once: true });
  });
  const vw = video.videoWidth, vh = video.videoHeight;
  const [c0, c1] = CLIP.CROP;
  const sx = vw * c0, sy = vh * c0, sw = vw * (c1 - c0), sh = vh * (c1 - c0);
  const work = document.createElement('canvas');
  work.width = work.height = CLIP.SIZE;
  const wctx = work.getContext('2d', { willReadFrequently: true })!;
  const out: HTMLCanvasElement[] = [];
  const start = CLIP.BLINK - 1 / CLIP.FPS;
  for (let t = start; t <= CLIP.LOGO + 1 / CLIP.FPS; t += 1 / CLIP.FPS) {
    video.currentTime = Math.min(t, video.duration - 0.01);
    await new Promise<void>((res) => video.addEventListener('seeked', () => res(), { once: true }));
    wctx.clearRect(0, 0, CLIP.SIZE, CLIP.SIZE);
    wctx.drawImage(video, sx, sy, sw, sh, 0, 0, CLIP.SIZE, CLIP.SIZE);
    const img = wctx.getImageData(0, 0, CLIP.SIZE, CLIP.SIZE);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const lum = Math.max(d[i], d[i + 1], d[i + 2]);
      d[i] = d[i + 1] = d[i + 2] = 255;
      d[i + 3] = lum; // black → transparent, white → opaque, soft edges stay soft
    }
    const f = document.createElement('canvas');
    f.width = f.height = CLIP.SIZE;
    f.getContext('2d')!.putImageData(img, 0, 0);
    out.push(f);
  }
  video.removeAttribute('src');
  video.load();
  return out;
}

/** Bounding box of the visible artwork in a sprite, in 0..1 units. */
function bbox(c: HTMLCanvasElement) {
  const S = c.width;
  const d = c.getContext('2d')!.getImageData(0, 0, S, S).data;
  let x0 = S, y0 = S, x1 = -1, y1 = -1;
  for (let i = 3; i < d.length; i += 4) {
    if (d[i] < 128) continue;
    const p = (i - 3) / 4, x = p % S, y = (p / S) | 0;
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return { x: 0, y: 0, w: 1, h: 1 };
  return { x: x0 / S, y: y0 / S, w: (x1 - x0 + 1) / S, h: (y1 - y0 + 1) / S };
}
