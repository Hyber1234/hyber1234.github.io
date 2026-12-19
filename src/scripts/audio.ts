/**
 * Tiny synthesized sound effects (no audio files).
 * Browsers only allow audio after a user gesture, so the context is unlocked
 * on the first click / tap / key press anywhere on the page.
 */
// overall ceiling for every sound effect (site + game): a quarter of the earlier 0.175, so even at
// full system volume nothing is loud or startling (music has its own bus)
const MASTER = 0.175 * 0.25;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;

function ensure() {
  if (ctx) return ctx;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = MASTER;
  // loudness control, so piles of overlapping sounds never get loud:
  // 1) master gain ducks with the number of sounds playing (voice())
  // 2) a compressor evens out the mix
  // 3) a fast brick-wall limiter catches any peak that still gets through
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -24;
  comp.knee.value = 12;
  comp.ratio.value = 6;
  comp.attack.value = 0.003;
  comp.release.value = 0.25;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.1;
  master.connect(comp).connect(limiter).connect(ctx.destination);
  noise = ctx.createBuffer(1, ctx.sampleRate * 0.1, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return ctx;
}

const unlock = () => {
  const c = ensure();
  if (c && c.state === 'suspended') c.resume();
};
['pointerdown', 'keydown', 'touchstart'].forEach((t) => window.addEventListener(t, unlock, { passive: true, capture: true }));

/* ---------- Voice ducking: more sounds at once → each one quieter ---------- */
let voices = 0;
const duck = () => {
  if (!ctx || !master) return;
  // equal-power-ish: n sounds together are about as loud as ~1.5 sounds
  const g = MASTER / Math.sqrt(Math.max(1, voices));
  master.gain.setTargetAtTime(g, ctx.currentTime, 0.015);
};
/** Count a sound as playing for `dur` seconds (from `delay`). */
function voice(dur: number, delay = 0) {
  setTimeout(() => {
    voices++;
    duck();
    setTimeout(() => { voices = Math.max(0, voices - 1); duck(); }, dur * 1000);
  }, delay * 1000);
}

const ready = () => (ctx && ctx.state === 'running' && master ? ctx : null);

/* ---------- Mini-game mute (remembered between visits) ---------- */
const MUTE_KEY = 'playground-muted';
let gameMuted = (() => { try { const v = localStorage.getItem(MUTE_KEY); return v === null ? document.documentElement.dataset.sounds === '0' : v === '1'; } catch { return false; } })();
const muteListeners = new Set<(m: boolean) => void>();
export const isGameMuted = () => gameMuted;
// the mini-game is silent on phones / touch screens (no mute button or score there either)
const MOBILE = window.matchMedia('(max-width: 639px), (pointer: coarse)');
const gameSilent = () => gameMuted || MOBILE.matches;
export function setGameMuted(m: boolean) {
  gameMuted = m;
  try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch { /* private mode */ }
  muteListeners.forEach((fn) => fn(m));
}
export const onGameMuteChange = (fn: (m: boolean) => void) => { muteListeners.add(fn); };

/**
 * Prize-wheel peg click: a crisp flapper snap on top of a short wooden "tock".
 * Constant loudness — one click per image passing, independent of speed.
 */
export function playTick(delay = 0) {
  const c = ready();
  if (!c || !master || !noise) return;
  voice(0.08, delay);
  const t = c.currentTime + delay;
  const detune = 0.96 + Math.random() * 0.08; // tiny variation so repeats don't sound robotic

  // 1) snap — a very short, bright transient (the flapper hitting the peg)
  const snap = c.createBufferSource();
  snap.buffer = noise;
  const hp = c.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 2500;
  const sg = c.createGain();
  sg.gain.setValueAtTime(0.35, t);
  sg.gain.exponentialRampToValueAtTime(0.001, t + 0.008);
  snap.connect(hp).connect(sg).connect(master);
  snap.start(t, Math.random() * 0.05, 0.012);

  // 2) tock — resonant wooden body, quick pitch drop
  const o = c.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(1250 * detune, t);
  o.frequency.exponentialRampToValueAtTime(820 * detune, t + 0.03);
  const og = c.createGain();
  og.gain.setValueAtTime(0.0001, t);
  og.gain.linearRampToValueAtTime(0.45, t + 0.002);
  og.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
  o.connect(og).connect(master);
  o.start(t);
  o.stop(t + 0.08);

  // 3) thump — a little low end so it feels physical
  const l = c.createOscillator();
  l.type = 'sine';
  l.frequency.setValueAtTime(220 * detune, t);
  l.frequency.exponentialRampToValueAtTime(120, t + 0.04);
  const lg = c.createGain();
  lg.gain.setValueAtTime(0.3, t);
  lg.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
  l.connect(lg).connect(master);
  l.start(t);
  l.stop(t + 0.06);
}

/** Soft knock for logos hitting each other or the walls. strength 0..1, size 0..1 (bigger = lower). */
export function playHit(strength: number, size = 0.5) {
  if (gameSilent()) return;
  const c = ready();
  if (!c || !master || !noise) return;
  voice(0.25);
  const s = Math.max(0, Math.min(1, strength));
  if (s < 0.02) return;
  const t = c.currentTime;
  const vol = 0.04 + s * 0.5;

  const o = c.createOscillator();
  o.type = 'sine';
  const f = (520 - size * 220) * (0.92 + Math.random() * 0.16);
  o.frequency.setValueAtTime(f * 1.6, t);
  o.frequency.exponentialRampToValueAtTime(f, t + 0.02);
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.09 + s * 0.05);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + 0.16);

  const src = c.createBufferSource();
  src.buffer = noise;
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 1800 + s * 2500;
  const ng = c.createGain();
  ng.gain.setValueAtTime(vol * 0.6, t);
  ng.gain.exponentialRampToValueAtTime(0.001, t + 0.025);
  src.connect(lp).connect(ng).connect(master);
  src.start(t, Math.random() * 0.05, 0.03);
}

/* ---------- Charge-up blast sounds ---------- */

let longNoise: AudioBuffer | null = null;
/** Like ready(), but also wakes the context — used by sounds started from the same press that unlocks audio. */
const wake = () => {
  const c = ensure();
  if (!c || !master) return null;
  if (c.state === 'suspended') c.resume();
  if (!longNoise) {
    longNoise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = longNoise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return c;
};

const softClip = (c: AudioContext, amount: number) => {
  const ws = c.createWaveShaper();
  const n = 1024, curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
  }
  ws.curve = curve;
  return ws;
};

/**
 * Shaky charging hum: a low buzzing tone with tremolo. As the charge grows it
 * gets louder, higher, brighter and wobbles faster and more irregularly.
 */
export function startChargeHum() {
  const silent = { update: (_p: number, _full: boolean) => {}, stop: () => {} };
  if (gameSilent()) return silent;
  const c = wake();
  if (!c || !master || !longNoise) return silent;
  const t = c.currentTime;

  const out = c.createGain();
  out.gain.setValueAtTime(0, t);
  out.gain.linearRampToValueAtTime(0.06, t + 0.08);

  const trem = c.createGain(); // tremolo stage, modulated by the LFO
  trem.gain.value = 0.7;
  const lfo = c.createOscillator();
  lfo.frequency.value = 5;
  const depth = c.createGain();
  depth.gain.value = 0.3;
  lfo.connect(depth).connect(trem.gain);

  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 400;
  lp.Q.value = 6;

  const o1 = c.createOscillator();
  o1.type = 'sawtooth';
  o1.frequency.value = 70;
  const o2 = c.createOscillator();
  o2.type = 'square';
  o2.frequency.value = 70 * 1.505; // slightly sour fifth → tension
  const o2g = c.createGain();
  o2g.gain.value = 0.25;

  const n = c.createBufferSource();
  n.buffer = longNoise;
  n.loop = true;
  const nbp = c.createBiquadFilter();
  nbp.type = 'bandpass';
  nbp.frequency.value = 900;
  nbp.Q.value = 1.2;
  const ng = c.createGain();
  ng.gain.value = 0.05;

  o1.connect(lp);
  o2.connect(o2g).connect(lp);
  n.connect(nbp).connect(ng).connect(lp);
  lp.connect(trem).connect(out).connect(master);
  [o1, o2, n, lfo].forEach((s) => s.start(t));

  let stopped = false;
  return {
    update(p: number, full: boolean) {
      if (stopped) return;
      if (gameSilent()) { this.stop(); return; }
      const now = c.currentTime;
      const shake = 1 + (Math.random() - 0.5) * 0.06 * (0.3 + p * 2); // pitch jitter grows with charge
      const f = (70 + p * 110) * shake * (full ? 1.08 : 1);
      o1.frequency.setTargetAtTime(f, now, 0.03);
      o2.frequency.setTargetAtTime(f * 1.505, now, 0.03);
      lp.frequency.setTargetAtTime(400 + p * 2600 + (full ? 1200 : 0), now, 0.05);
      lfo.frequency.setTargetAtTime(5 + p * 22 + Math.random() * p * 6, now, 0.05);
      depth.gain.setTargetAtTime(0.25 + p * 0.45, now, 0.05);
      ng.gain.setTargetAtTime(0.05 + p * 0.25, now, 0.05);
      out.gain.setTargetAtTime(0.06 + p * 0.22, now, 0.08);
    },
    stop() {
      if (stopped) return;
      stopped = true;
      const now = c.currentTime;
      out.gain.cancelScheduledValues(now);
      out.gain.setTargetAtTime(0, now, 0.02);
      [o1, o2, n, lfo].forEach((s) => s.stop(now + 0.15));
    },
  };
}

/** Bright rising "ready" chime when the charge is full. */
export function playChargeFull() {
  if (gameSilent()) return;
  const c = wake();
  if (!c || !master) return;
  voice(0.6);
  const t = c.currentTime;
  [880, 1320, 1760].forEach((f, i) => {
    const o = c.createOscillator();
    o.type = i === 0 ? 'triangle' : 'sine';
    o.frequency.setValueAtTime(f * 0.75, t + i * 0.045);
    o.frequency.exponentialRampToValueAtTime(f, t + i * 0.045 + 0.08);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t + i * 0.045);
    g.gain.exponentialRampToValueAtTime(0.28, t + i * 0.045 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.045 + 0.45);
    o.connect(g).connect(master!);
    o.start(t + i * 0.045);
    o.stop(t + i * 0.045 + 0.5);
  });
}

/**
 * Explosion. tier 0: quick pop (<1s), 1: thump (1–2s), 2: heavy boom with grit (2–3s),
 * 3: full charge — deep boom + energetic electric zap and sparkle tail.
 */
export function playBoom(tier: 0 | 1 | 2 | 3 | number) {
  if (gameSilent()) return;
  const c = wake();
  if (!c || !master || !longNoise) return;
  voice(1.4);
  const t = c.currentTime;
  const T = Math.max(0, Math.min(3, Math.round(tier)));
  const bus = c.createGain();
  bus.gain.value = 1;
  const clip = softClip(c, 1.5 + T * 1.2); // more saturation = more punch at higher tiers
  bus.connect(clip).connect(master);

  // body thump: pitch-dropping sine
  const o = c.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(180 - T * 25, t);
  o.frequency.exponentialRampToValueAtTime(38 + (3 - T) * 8, t + 0.18 + T * 0.12);
  const og = c.createGain();
  og.gain.setValueAtTime(0.55 + T * 0.12, t);
  og.gain.exponentialRampToValueAtTime(0.001, t + 0.25 + T * 0.25);
  o.connect(og).connect(bus);
  o.start(t);
  o.stop(t + 0.3 + T * 0.3);

  // blast noise
  const n = c.createBufferSource();
  n.buffer = longNoise;
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(1400 + T * 1600, t);
  lp.frequency.exponentialRampToValueAtTime(200, t + 0.3 + T * 0.35);
  const ngain = c.createGain();
  ngain.gain.setValueAtTime(0.45 + T * 0.1, t);
  ngain.gain.exponentialRampToValueAtTime(0.001, t + 0.22 + T * 0.32);
  n.connect(lp).connect(ngain).connect(bus);
  n.start(t, Math.random() * 1);
  n.stop(t + 0.3 + T * 0.4);

  if (T >= 1) {
    // crackle: short bright bursts right after the hit
    for (let i = 0; i < 2 + T * 2; i++) {
      const s = c.createBufferSource();
      s.buffer = longNoise;
      const hp = c.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 2500 + Math.random() * 2500;
      const g = c.createGain();
      const at = t + 0.03 + Math.random() * (0.12 + T * 0.1);
      g.gain.setValueAtTime(0.15, at);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.03);
      s.connect(hp).connect(g).connect(bus);
      s.start(at, Math.random() * 1.5, 0.04);
    }
  }
  if (T >= 2) {
    // sub drop for weight
    const sub = c.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(70, t);
    sub.frequency.exponentialRampToValueAtTime(30, t + 0.8);
    const sg = c.createGain();
    sg.gain.setValueAtTime(0.5, t);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    sub.connect(sg).connect(bus);
    sub.start(t);
    sub.stop(t + 1);
  }
  if (T >= 3) {
    // energetic electric zap sweeping down + shimmering sparkle tail
    const z = c.createOscillator();
    z.type = 'sawtooth';
    z.frequency.setValueAtTime(2400, t);
    z.frequency.exponentialRampToValueAtTime(120, t + 0.45);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3000, t);
    bp.frequency.exponentialRampToValueAtTime(300, t + 0.45);
    bp.Q.value = 3;
    const zg = c.createGain();
    zg.gain.setValueAtTime(0.35, t);
    zg.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    z.connect(bp).connect(zg).connect(bus);
    z.start(t);
    z.stop(t + 0.55);
    for (let i = 0; i < 6; i++) {
      const s = c.createOscillator();
      s.type = 'sine';
      const at = t + 0.08 + i * 0.07 + Math.random() * 0.03;
      s.frequency.value = 1800 + Math.random() * 2200;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.12 * (1 - i / 7), at + 0.005);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.12);
      s.connect(g).connect(master);
      s.start(at);
      s.stop(at + 0.15);
    }
  }
}

/**
 * Logo death: a retro 8-bit "pop-crunch" — a square-wave pitch dive plus a short
 * gritty noise burst. Smaller logos sound higher. `delay` (s) staggers mass kills.
 */
export function playDeath(size = 0.5, delay = 0) {
  if (gameSilent()) return;
  const c = wake();
  if (!c || !master || !longNoise) return;
  voice(0.7, delay);
  const t = c.currentTime + delay;
  const s = Math.max(0, Math.min(1, size));
  const pitch = (1 + (1 - s) * 0.6) * (0.94 + Math.random() * 0.12);

  // square-wave dive, stepped like old sound chips
  const o = c.createOscillator();
  o.type = 'square';
  const steps = 6;
  for (let i = 0; i < steps; i++) {
    o.frequency.setValueAtTime((900 - i * 130) * pitch, t + i * 0.025);
  }
  const og = c.createGain();
  og.gain.setValueAtTime(0.0001, t);
  og.gain.exponentialRampToValueAtTime(0.12, t + 0.005);
  og.gain.setValueAtTime(0.12, t + 0.1);
  og.gain.exponentialRampToValueAtTime(0.001, t + steps * 0.025 + 0.04);
  o.connect(og).connect(master);
  o.start(t);
  o.stop(t + steps * 0.025 + 0.06);

  // crunch: band-limited noise burst
  const n = c.createBufferSource();
  n.buffer = longNoise;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1800 * pitch;
  bp.Q.value = 0.8;
  const ng = c.createGain();
  ng.gain.setValueAtTime(0.28, t);
  ng.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
  n.connect(bp).connect(ng).connect(master);
  n.start(t, Math.random() * 1.5, 0.14);
}

/**
 * Golden-logo nuke: the big one. A deep sub drop and saturated boom, a bright
 * major-chord shimmer that rings out, a rising whoosh into the hit, and a long
 * echoing tail. Still routed through the master limiter so it never clips.
 */
export function playNuke() {
  if (gameSilent()) return;
  const c = wake();
  if (!c || !master || !longNoise) return;
  voice(3);
  const t = c.currentTime + 0.02;

  const bus = c.createGain();
  bus.gain.value = 0.9;
  // echo tail
  const delay = c.createDelay(1);
  delay.delayTime.value = 0.16;
  const fb = c.createGain();
  fb.gain.value = 0.38;
  const damp = c.createBiquadFilter();
  damp.type = 'lowpass';
  damp.frequency.value = 2200;
  bus.connect(master);
  bus.connect(delay);
  delay.connect(damp).connect(fb).connect(delay);
  damp.connect(master);

  const hit = c.createGain();
  hit.gain.value = 1;
  hit.connect(softClip(c, 4)).connect(bus);

  // sub drop
  const sub = c.createOscillator();
  sub.type = 'sine';
  sub.frequency.setValueAtTime(110, t);
  sub.frequency.exponentialRampToValueAtTime(28, t + 1.2);
  const sg = c.createGain();
  sg.gain.setValueAtTime(0.9, t);
  sg.gain.exponentialRampToValueAtTime(0.001, t + 1.4);
  sub.connect(sg).connect(hit);
  sub.start(t);
  sub.stop(t + 1.5);

  // punchy body
  const body = c.createOscillator();
  body.type = 'triangle';
  body.frequency.setValueAtTime(220, t);
  body.frequency.exponentialRampToValueAtTime(45, t + 0.35);
  const bg = c.createGain();
  bg.gain.setValueAtTime(0.7, t);
  bg.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
  body.connect(bg).connect(hit);
  body.start(t);
  body.stop(t + 0.55);

  // blast noise, long rumble
  const n = c.createBufferSource();
  n.buffer = longNoise;
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(6000, t);
  lp.frequency.exponentialRampToValueAtTime(120, t + 1.6);
  const ng = c.createGain();
  ng.gain.setValueAtTime(0.75, t);
  ng.gain.exponentialRampToValueAtTime(0.001, t + 1.7);
  n.connect(lp).connect(ng).connect(hit);
  n.start(t, 0);
  n.stop(t + 1.8);

  // rising whoosh just before the hit
  const w = c.createBufferSource();
  w.buffer = longNoise;
  const wbp = c.createBiquadFilter();
  wbp.type = 'bandpass';
  wbp.Q.value = 2;
  wbp.frequency.setValueAtTime(300, t - 0.02);
  wbp.frequency.exponentialRampToValueAtTime(5000, t + 0.08);
  const wg = c.createGain();
  wg.gain.setValueAtTime(0.0001, t - 0.02);
  wg.gain.exponentialRampToValueAtTime(0.25, t + 0.05);
  wg.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
  w.connect(wbp).connect(wg).connect(bus);
  w.start(Math.max(c.currentTime, t - 0.02), 0.5, 0.25);

  // golden shimmer: bright major chord that sparkles and rings out
  [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
    const o = c.createOscillator();
    o.type = i % 2 ? 'sine' : 'triangle';
    o.frequency.setValueAtTime(f, t + 0.04 + i * 0.03);
    o.detune.setValueAtTime((Math.random() - 0.5) * 12, t);
    const g = c.createGain();
    const at = t + 0.04 + i * 0.03;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.14, at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, at + 1.4);
    // gentle vibrato for sparkle
    const lfo = c.createOscillator();
    lfo.frequency.value = 6 + i;
    const lg = c.createGain();
    lg.gain.value = 6;
    lfo.connect(lg).connect(o.detune);
    o.connect(g).connect(bus);
    o.start(at);
    lfo.start(at);
    o.stop(at + 1.5);
    lfo.stop(at + 1.5);
  });
}

/**
 * Electric guitar for the About skill tags: every hover plays the next note of a short original
 * hard-rock riff as a power chord (root + fifth + octave), then loops.
 * The strings are Karplus-Strong plucks rendered into a buffer (exact pitch, a real string's
 * decay), then an overdrive and a speaker-cabinet low-pass make it electric. Kept quiet.
 */
// an original disco-rock riff in E minor (octave bounces, a climb, a turnaround), one note per
// hover, looping (semitones above E3)
const RIFF = [0, 12, 10, 12, 3, 5, 7, 10, 12, 15, 14, 12, 7, 10, 5, 3];
const GTR_VOL = 0.17;
let blipStep = 0;
const strings = new Map<number, AudioBuffer>();
let drive: Float32Array | null = null;
/** a plucked string (Karplus-Strong): a noise burst circling a delay line that softens each pass */
function pluck(c: AudioContext, f: number, dur = 1.4): Float32Array {
  const sr = c.sampleRate, n = Math.floor(sr * dur), N = Math.max(2, Math.round(sr / f));
  const y = new Float32Array(n);
  let prev = 0;
  for (let i = 0; i < N && i < n; i++) { const r = Math.random() * 2 - 1; prev = prev * 0.5 + r * 0.5; y[i] = prev; } // pick: slightly soft attack
  for (let i = N; i < n; i++) y[i] = 0.5 * (y[i - N] + y[i - N - 1 < 0 ? 0 : i - N - 1]) * 0.9965;
  return y;
}
function chord(c: AudioContext, f: number) {
  const key = Math.round(f);
  let b = strings.get(key);
  if (!b) {
    const root = pluck(c, f), fifth = pluck(c, f * 1.4983), oct = pluck(c, f * 2);
    b = c.createBuffer(1, root.length, c.sampleRate);
    const d = b.getChannelData(0), lag = Math.floor(c.sampleRate * 0.008); // a quick downstroke: low string first
    for (let i = 0; i < d.length; i++) d[i] = root[i] * 0.5 + (i >= lag ? fifth[i - lag] : 0) * 0.4 + (i >= lag * 2 ? oct[i - lag * 2] : 0) * 0.3;
    strings.set(key, b);
  }
  return b;
}
export function playBlip() {
  const c = ready();
  if (!c || !master) return;
  voice(1.2);
  const f = 164.81 * Math.pow(2, RIFF[blipStep] / 12); // E3 upwards
  blipStep = (blipStep + 1) % RIFF.length;
  const t = c.currentTime;
  const src = c.createBufferSource(); src.buffer = chord(c, f);
  // overdrive: soft-clipped, a bit asymmetric (warm, like a tube amp)
  if (!drive) { drive = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; drive[i] = Math.tanh(x * 6 + 0.15) - Math.tanh(0.15); } }
  const sh = c.createWaveShaper(); sh.curve = drive as Float32Array<ArrayBuffer>; sh.oversample = '4x';
  const pre = c.createGain(); pre.gain.value = 3.2;
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 90;
  const mid = c.createBiquadFilter(); mid.type = 'peaking'; mid.frequency.value = 900; mid.Q.value = 0.8; mid.gain.value = 6;
  const cab = c.createBiquadFilter(); cab.type = 'lowpass'; cab.frequency.value = 4200; cab.Q.value = 0.9;
  const g = c.createGain();
  g.gain.setValueAtTime(GTR_VOL, t); g.gain.setValueAtTime(GTR_VOL, t + 0.9); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.38);
  src.connect(pre).connect(sh).connect(hp).connect(mid).connect(cab).connect(g).connect(master);
  src.start(t); src.stop(t + 1.4);
}

/* ---------- Survival mode cues (short synthesized blips, routed through the limiter) ---------- */
function seq(notes: { f: number; t: number; d: number; type?: OscillatorType; vol?: number; to?: number }[]) {
  if (gameSilent()) return;
  const c = wake();
  if (!c || !master) return;
  const t0 = c.currentTime + 0.01;
  let end = 0;
  for (const n of notes) {
    const o = c.createOscillator();
    o.type = n.type ?? 'square';
    const at = t0 + n.t;
    o.frequency.setValueAtTime(n.f, at);
    if (n.to) o.frequency.exponentialRampToValueAtTime(n.to, at + n.d);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(n.vol ?? 0.12, at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, at + n.d);
    o.connect(g).connect(master);
    o.start(at);
    o.stop(at + n.d + 0.02);
    end = Math.max(end, n.t + n.d);
  }
  voice(end);
}
/** a boss arrives: low ominous double sweep */
export const playBossSpawn = () => seq([
  { f: 220, to: 55, t: 0, d: 0.6, type: 'sawtooth', vol: 0.16 },
  { f: 233, to: 58, t: 0.02, d: 0.6, type: 'sawtooth', vol: 0.1 },
  { f: 110, t: 0.65, d: 0.18, vol: 0.12 },
  { f: 98, t: 0.85, d: 0.4, vol: 0.12 },
]);
/** boss defeated: rising arpeggio */
export const playBossDown = () => seq([523, 659, 784, 1047, 1319].map((f, i) => ({ f, t: i * 0.07, d: 0.22, type: 'triangle' as OscillatorType, vol: 0.14 })));
/** boss took a hit */
export const playBossHit = () => seq([{ f: 160, to: 90, t: 0, d: 0.09, type: 'square', vol: 0.07 }]);
/** a life is lost */
export const playLifeLost = () => seq([
  { f: 440, to: 220, t: 0, d: 0.25, type: 'square', vol: 0.13 },
  { f: 330, to: 110, t: 0.22, d: 0.4, type: 'square', vol: 0.13 },
]);
/** a life is gained */
export const playLifeGain = () => seq([659, 880, 1319].map((f, i) => ({ f, t: i * 0.09, d: 0.25, type: 'triangle' as OscillatorType, vol: 0.14 })));
/** a power-up target appears */
export const playPowerSpawn = () => seq([{ f: 880, t: 0, d: 0.1, type: 'sine', vol: 0.12 }, { f: 1320, t: 0.1, d: 0.16, type: 'sine', vol: 0.12 }]);
/** a power-up runs out without being charged */
export const playPowerFail = () => seq([{ f: 520, to: 260, t: 0, d: 0.3, type: 'triangle', vol: 0.1 }]);
/** overflow / boss clock warning tick */
export const playAlarm = () => seq([{ f: 1200, t: 0, d: 0.07, type: 'square', vol: 0.07 }]);
/** game over: slow descending phrase */
export const playGameOver = () => seq([
  { f: 392, t: 0, d: 0.3, type: 'square', vol: 0.12 },
  { f: 330, t: 0.3, d: 0.3, type: 'square', vol: 0.12 },
  { f: 262, t: 0.6, d: 0.3, type: 'square', vol: 0.12 },
  { f: 196, to: 98, t: 0.9, d: 0.9, type: 'square', vol: 0.12 },
]);

/* ---------- survival shooter ---------- */
let lastShot = 0, lastPick = 0, lastZap = 0;
/** blaster shot: a short soft pew (rate-limited: fast fire never turns into a drone) */
export const playShoot = () => {
  const now = performance.now();
  if (now - lastShot < 70) return;
  lastShot = now;
  seq([{ f: 1500 + Math.random() * 200, to: 700, t: 0, d: 0.05, type: 'square', vol: 0.022 }]);
};
/** chain lightning / laser */
export const playZap = () => {
  const now = performance.now();
  if (now - lastZap < 90) return;
  lastZap = now;
  seq([{ f: 2400, to: 300, t: 0, d: 0.12, type: 'sawtooth', vol: 0.05 }, { f: 1800, to: 500, t: 0.03, d: 0.1, type: 'square', vol: 0.03 }]);
};
/** XP orb picked up: tiny rising blip, pitch climbs with quick pickups */
let pickStep = 0;
export const playPickup = () => {
  const now = performance.now();
  if (now - lastPick < 35) return;
  pickStep = now - lastPick < 400 ? Math.min(pickStep + 1, 12) : 0;
  lastPick = now;
  const f = 880 * Math.pow(2, pickStep / 12);
  seq([{ f, t: 0, d: 0.06, type: 'triangle', vol: 0.05 }]);
};
/** level up: bright arpeggio */
export const playLevelUp = () => seq([523, 659, 784, 1047, 1319, 1568].map((f, i) => ({ f, t: i * 0.05, d: 0.18, type: 'square' as OscillatorType, vol: 0.07 })));
/** an upgrade card picked */
export const playPick = () => seq([{ f: 784, t: 0, d: 0.08, type: 'square', vol: 0.08 }, { f: 1175, t: 0.07, d: 0.14, type: 'square', vol: 0.08 }]);
/** card hover */
export const playCardHover = () => seq([{ f: 1320, t: 0, d: 0.03, type: 'square', vol: 0.025 }]);

/* ---- portal challenges (survival, level 50+) ---- */
/** a portal materialises: a rising shimmer */
export const playPortalOpen = () => seq([0, 1, 2, 3, 4].map((i) => ({ f: 392 * 2 ** (i / 4), t: i * 0.06, d: 0.3, type: 'sine' as OscillatorType, vol: 0.07 })));
/** stepping through: a deep whoosh down */
export const playPortalEnter = () => seq([{ f: 880, to: 110, t: 0, d: 0.9, type: 'sawtooth', vol: 0.08 }, { f: 440, to: 55, t: 0.05, d: 0.9, type: 'sine', vol: 0.12 }]);
/** a challenge cleared: a bright fanfare */
export const playVictory = () => seq([523, 659, 784, 1047, 784, 1047, 1319, 1568].map((f, i) => ({ f, t: i < 4 ? i * 0.09 : 0.36 + (i - 4) * 0.12, d: i === 7 ? 0.6 : 0.2, type: 'square' as OscillatorType, vol: 0.08 })));
/** a challenge failed: a soft descending buzz (no main-run penalty) */
export const playChallengeFail = () => seq([{ f: 330, to: 110, t: 0, d: 0.6, type: 'triangle', vol: 0.12 }, { f: 220, to: 82, t: 0.12, d: 0.6, type: 'square', vol: 0.05 }]);
export const playJump = () => seq([{ f: 300, to: 620, t: 0, d: 0.1, type: 'square', vol: 0.05 }]);

/* ---------- shared output for the 8-bit sound bank and the music (game/sfx8.ts, game/music.ts) ---------- */
/** the game's audio context + master bus, or null while silent / locked; `count` ducks overlapping sounds */
export function gameOut(dur = 0.3): { c: AudioContext; out: GainNode } | null {
  if (gameSilent()) return null;
  const c = wake();
  if (!c || !master || c.state !== 'running') return null;
  if (dur > 0) voice(dur);
  return { c, out: master };
}
/** the context + destination for music (its own bus: never ducked by effects), or null while silent */
export function musicOut(): { c: AudioContext; dest: AudioNode } | null {
  if (gameSilent()) return null;
  const c = wake();
  if (!c) return null;
  return { c, dest: c.destination };
}
export const isGameSilent = () => gameSilent();
