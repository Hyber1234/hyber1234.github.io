/**
 * The game's 8-bit sound bank. Every effect is an sfxr patch (jsfxr, the classic free 8-bit
 * effect synth), rendered once into an AudioBuffer on first use, peak-normalised, then played
 * through the game's master bus with a little pitch variation so repeats never sound identical.
 * The mini-game and survival mode both play through here; site UI sounds stay in audio.ts.
 */
import { sfxr } from 'jsfxr';
import { gameOut } from '../audio';

type Patch = Partial<Record<string, number | boolean>>;
const SQUARE = 0, SAW = 1, SINE = 2, NOISE = 3;
const BASE: Record<string, number | boolean> = {
  oldParams: true, wave_type: SQUARE, p_env_attack: 0, p_env_sustain: 0.1, p_env_punch: 0, p_env_decay: 0.2,
  p_base_freq: 0.3, p_freq_limit: 0, p_freq_ramp: 0, p_freq_dramp: 0, p_vib_strength: 0, p_vib_speed: 0,
  p_arp_mod: 0, p_arp_speed: 0, p_duty: 0.5, p_duty_ramp: 0, p_repeat_speed: 0, p_pha_offset: 0, p_pha_ramp: 0,
  p_lpf_freq: 1, p_lpf_ramp: 0, p_lpf_resonance: 0, p_hpf_freq: 0, p_hpf_ramp: 0, sound_vol: 0.5, sample_rate: 44100, sample_size: 16,
};

/* the patches: [sfxr params, output volume]. Names say what they're for. */
const BANK: Record<string, [Patch, number]> = {
  shoot: [{ wave_type: SQUARE, p_base_freq: 0.62, p_freq_ramp: -0.32, p_env_sustain: 0.08, p_env_decay: 0.25, p_duty: 0.3, p_duty_ramp: 0.2, p_hpf_freq: 0.12 }, 0.1],
  zap: [{ wave_type: SAW, p_base_freq: 0.78, p_freq_limit: 0.2, p_freq_ramp: -0.42, p_env_sustain: 0.12, p_env_decay: 0.3, p_vib_strength: 0.2, p_vib_speed: 0.6, p_hpf_freq: 0.15 }, 0.12],
  hit: [{ wave_type: NOISE, p_base_freq: 0.55, p_freq_ramp: -0.42, p_env_sustain: 0.1, p_env_decay: 0.22, p_env_punch: 0.4 }, 0.22],
  hitTone: [{ wave_type: SQUARE, p_base_freq: 0.32, p_freq_ramp: -0.45, p_env_sustain: 0.06, p_env_decay: 0.2, p_duty: 0.7 }, 0.08],
  pop: [{ wave_type: NOISE, p_base_freq: 0.36, p_freq_ramp: -0.24, p_env_sustain: 0.15, p_env_punch: 0.55, p_env_decay: 0.35 }, 0.26],
  popTone: [{ wave_type: SQUARE, p_base_freq: 0.5, p_freq_ramp: 0.28, p_env_sustain: 0.08, p_env_decay: 0.25, p_duty: 0.25, p_arp_mod: 0.45, p_arp_speed: 0.55 }, 0.07],
  boom0: [{ wave_type: NOISE, p_base_freq: 0.24, p_freq_ramp: -0.18, p_env_sustain: 0.12, p_env_punch: 0.6, p_env_decay: 0.38 }, 0.3],
  boom1: [{ wave_type: NOISE, p_base_freq: 0.17, p_freq_ramp: -0.15, p_env_sustain: 0.18, p_env_punch: 0.65, p_env_decay: 0.5, p_pha_offset: 0.15, p_pha_ramp: -0.1 }, 0.36],
  boom2: [{ wave_type: NOISE, p_base_freq: 0.12, p_freq_ramp: -0.12, p_env_sustain: 0.26, p_env_punch: 0.7, p_env_decay: 0.62, p_repeat_speed: 0.55, p_pha_offset: 0.2, p_pha_ramp: -0.12 }, 0.42],
  boom3: [{ wave_type: NOISE, p_base_freq: 0.08, p_freq_ramp: -0.08, p_env_sustain: 0.34, p_env_punch: 0.8, p_env_decay: 0.8, p_repeat_speed: 0.45, p_pha_offset: 0.3, p_pha_ramp: -0.15, p_lpf_freq: 0.8, p_lpf_ramp: -0.1 }, 0.48],
  nuke: [{ wave_type: NOISE, p_base_freq: 0.06, p_freq_ramp: -0.05, p_env_attack: 0.05, p_env_sustain: 0.45, p_env_punch: 0.9, p_env_decay: 0.95, p_vib_strength: 0.3, p_vib_speed: 0.2, p_pha_offset: 0.35, p_pha_ramp: -0.2, p_lpf_freq: 0.7, p_lpf_ramp: -0.15 }, 0.55],
  charged: [{ wave_type: SQUARE, p_base_freq: 0.38, p_freq_ramp: 0.22, p_env_sustain: 0.25, p_env_decay: 0.35, p_duty: 0.25, p_arp_mod: 0.5, p_arp_speed: 0.62 }, 0.14],
  bossSpawn: [{ wave_type: SAW, p_base_freq: 0.15, p_freq_ramp: -0.08, p_env_attack: 0.08, p_env_sustain: 0.5, p_env_decay: 0.6, p_vib_strength: 0.35, p_vib_speed: 0.28, p_pha_offset: 0.25, p_pha_ramp: 0.05, p_lpf_freq: 0.6, p_lpf_resonance: 0.5 }, 0.3],
  bossRoar: [{ wave_type: NOISE, p_base_freq: 0.09, p_freq_ramp: 0.02, p_env_attack: 0.12, p_env_sustain: 0.4, p_env_decay: 0.5, p_lpf_freq: 0.5, p_lpf_resonance: 0.6, p_lpf_ramp: 0.05 }, 0.22],
  bossHit: [{ wave_type: SQUARE, p_base_freq: 0.22, p_freq_ramp: -0.35, p_env_sustain: 0.08, p_env_decay: 0.22, p_duty: 0.6, p_env_punch: 0.3 }, 0.12],
  bossDown: [{ wave_type: SQUARE, p_base_freq: 0.3, p_freq_ramp: 0.18, p_env_sustain: 0.35, p_env_decay: 0.45, p_duty: 0.3, p_arp_mod: 0.35, p_arp_speed: 0.5, p_repeat_speed: 0.55 }, 0.2],
  lifeLost: [{ wave_type: SAW, p_base_freq: 0.42, p_freq_ramp: -0.33, p_freq_dramp: -0.05, p_env_sustain: 0.22, p_env_decay: 0.42, p_vib_strength: 0.25, p_vib_speed: 0.55 }, 0.24],
  lifeGain: [{ wave_type: SQUARE, p_base_freq: 0.42, p_freq_ramp: 0.12, p_env_sustain: 0.3, p_env_decay: 0.4, p_duty: 0.2, p_arp_mod: 0.38, p_arp_speed: 0.58 }, 0.18],
  powerSpawn: [{ wave_type: SQUARE, p_base_freq: 0.5, p_env_sustain: 0.2, p_env_decay: 0.35, p_duty: 0.35, p_arp_mod: 0.45, p_arp_speed: 0.6 }, 0.16],
  powerFail: [{ wave_type: SQUARE, p_base_freq: 0.36, p_freq_ramp: -0.24, p_env_sustain: 0.3, p_env_decay: 0.4, p_duty: 0.5, p_duty_ramp: -0.3 }, 0.16],
  alarm: [{ wave_type: SQUARE, p_base_freq: 0.66, p_env_sustain: 0.12, p_env_decay: 0.15, p_duty: 0.5 }, 0.09],
  gameOver: [{ wave_type: SAW, p_base_freq: 0.32, p_freq_ramp: -0.18, p_freq_dramp: -0.04, p_env_sustain: 0.55, p_env_decay: 0.8, p_vib_strength: 0.3, p_vib_speed: 0.4, p_lpf_freq: 0.7, p_lpf_ramp: -0.08 }, 0.3],
  pickup: [{ wave_type: SQUARE, p_base_freq: 0.52, p_env_sustain: 0.06, p_env_decay: 0.2, p_duty: 0.5, p_arp_mod: 0.3, p_arp_speed: 0.45 }, 0.07],
  levelUp: [{ wave_type: SQUARE, p_base_freq: 0.3, p_freq_ramp: 0.26, p_env_sustain: 0.28, p_env_decay: 0.38, p_duty: 0.25, p_repeat_speed: 0.42, p_arp_mod: 0.3, p_arp_speed: 0.4 }, 0.18],
  pick: [{ wave_type: SQUARE, p_base_freq: 0.48, p_env_sustain: 0.1, p_env_decay: 0.25, p_duty: 0.25, p_arp_mod: 0.32, p_arp_speed: 0.5, p_hpf_freq: 0.1 }, 0.14],
  hover: [{ wave_type: SQUARE, p_base_freq: 0.72, p_env_sustain: 0.05, p_env_decay: 0.1, p_duty: 0.15, p_hpf_freq: 0.25 }, 0.05],
  crack: [{ wave_type: NOISE, p_base_freq: 0.45, p_freq_ramp: -0.3, p_env_sustain: 0.1, p_env_punch: 0.7, p_env_decay: 0.3, p_pha_offset: 0.1 }, 0.3],
  portalOpen: [{ wave_type: SINE, p_base_freq: 0.24, p_freq_ramp: 0.12, p_env_attack: 0.1, p_env_sustain: 0.45, p_env_decay: 0.5, p_vib_strength: 0.45, p_vib_speed: 0.6, p_pha_offset: 0.2, p_pha_ramp: 0.1 }, 0.24],
  portalEnter: [{ wave_type: SAW, p_base_freq: 0.6, p_freq_ramp: -0.22, p_env_sustain: 0.42, p_env_decay: 0.6, p_vib_strength: 0.4, p_vib_speed: 0.5, p_pha_offset: 0.3, p_pha_ramp: -0.2, p_lpf_freq: 0.75 }, 0.24],
  victory: [{ wave_type: SQUARE, p_base_freq: 0.34, p_freq_ramp: 0.14, p_env_sustain: 0.45, p_env_decay: 0.55, p_duty: 0.3, p_arp_mod: 0.42, p_arp_speed: 0.42, p_repeat_speed: 0.5 }, 0.2],
  fail: [{ wave_type: SAW, p_base_freq: 0.3, p_freq_ramp: -0.28, p_env_sustain: 0.38, p_env_decay: 0.5, p_vib_strength: 0.2, p_vib_speed: 0.5 }, 0.24],
  // enemy fire: one voice per bullet style, so every shooter sounds different
  eOrb: [{ wave_type: SQUARE, p_base_freq: 0.28, p_freq_ramp: -0.2, p_env_sustain: 0.08, p_env_decay: 0.22, p_duty: 0.5 }, 0.09],
  eStar: [{ wave_type: SQUARE, p_base_freq: 0.56, p_env_sustain: 0.06, p_env_decay: 0.18, p_duty: 0.125, p_arp_mod: 0.3, p_arp_speed: 0.62 }, 0.07],
  eDart: [{ wave_type: SAW, p_base_freq: 0.6, p_freq_ramp: -0.38, p_env_sustain: 0.07, p_env_decay: 0.16, p_hpf_freq: 0.1 }, 0.08],
  eShuriken: [{ wave_type: SQUARE, p_base_freq: 0.45, p_freq_ramp: 0.12, p_env_sustain: 0.07, p_env_decay: 0.18, p_duty: 0.25, p_vib_strength: 0.5, p_vib_speed: 0.75 }, 0.08],
  eRing: [{ wave_type: SINE, p_base_freq: 0.32, p_freq_ramp: -0.12, p_env_sustain: 0.1, p_env_decay: 0.24, p_vib_strength: 0.3, p_vib_speed: 0.5 }, 0.12],
  eGem: [{ wave_type: SQUARE, p_base_freq: 0.7, p_freq_ramp: -0.15, p_env_sustain: 0.05, p_env_decay: 0.14, p_duty: 0.35, p_hpf_freq: 0.2 }, 0.07],
  // enemy lasers: a crisp zap when the beam fires, then a buzzing hum for as long as it is live
  laserFire: [{ wave_type: SAW, p_base_freq: 0.52, p_freq_ramp: -0.26, p_env_sustain: 0.09, p_env_punch: 0.45, p_env_decay: 0.3, p_hpf_freq: 0.08 }, 0.14],
  laserHum: [{ wave_type: SQUARE, p_base_freq: 0.19, p_env_sustain: 0.55, p_env_decay: 0, p_duty: 0.5, p_vib_strength: 0.55, p_vib_speed: 0.8, p_lpf_freq: 0.55, p_lpf_resonance: 0.3 }, 0.06],
  laserWarn: [{ wave_type: SQUARE, p_base_freq: 0.42, p_freq_ramp: 0.2, p_env_sustain: 0.12, p_env_decay: 0.1, p_duty: 0.125, p_repeat_speed: 0.7 }, 0.05],
  thud: [{ wave_type: NOISE, p_base_freq: 0.12, p_freq_ramp: -0.2, p_env_sustain: 0.06, p_env_punch: 0.5, p_env_decay: 0.2, p_lpf_freq: 0.45 }, 0.14],
  comboUp: [{ wave_type: SQUARE, p_base_freq: 0.4, p_freq_ramp: 0.2, p_env_sustain: 0.12, p_env_decay: 0.2, p_duty: 0.2, p_arp_mod: 0.5, p_arp_speed: 0.7 }, 0.15],
  comboLost: [{ wave_type: SQUARE, p_base_freq: 0.42, p_freq_ramp: -0.3, p_env_sustain: 0.15, p_env_decay: 0.25, p_duty: 0.4, p_duty_ramp: -0.4, p_lpf_freq: 0.7 }, 0.15],
  jump: [{ wave_type: SQUARE, p_base_freq: 0.3, p_freq_ramp: 0.24, p_env_sustain: 0.15, p_env_decay: 0.2, p_duty: 0.3 }, 0.1],
};

const cache = new Map<string, AudioBuffer>();
const render = (c: AudioContext, name: string) => {
  let b = cache.get(name);
  if (b) return b;
  const node = sfxr.toWebAudio({ ...BASE, ...BANK[name][0] } as Record<string, number | boolean>, c) as AudioBufferSourceNode;
  b = node.buffer!;
  // peak-normalise, so the bank's volumes are the only loudness control
  const d = b.getChannelData(0); let peak = 0;
  for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  if (peak > 0) for (let i = 0; i < d.length; i++) d[i] /= peak;
  cache.set(name, b);
  return b;
};
/** prepare sounds in idle time: working one out takes ~10–20 ms, a visible hitch if it happens the
    first time it's needed (mid-explosion, mid-boss) */
let warming = false;
export function warmSounds(names: string[] = Object.keys(BANK)) {
  const idle = (cb: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(cb, { timeout: 1500 }) : setTimeout(cb, 60));
  if (warming) return;
  const list = names.filter((n) => !cache.has(n));
  if (!list.length) return;
  warming = true;
  const next = () => {
    const c = gameOut(0)?.c, n = list.shift();
    if (!c || !n) { warming = false; return; }
    render(c, n);
    idle(next);
  };
  idle(next);
}
export const CARD_SOUNDS = ['hit', 'hitTone', 'pop', 'popTone', 'boom0', 'boom1', 'boom2', 'boom3', 'bossHit', 'charged', 'nuke'];
const play = (name: string, o: { vol?: number; rate?: number; delay?: number; vary?: number } = {}) => {
  const out = gameOut(0);
  if (!out) return;
  const { c } = out, b = render(c, name);
  const src = c.createBufferSource(); src.buffer = b;
  const vary = o.vary ?? 0.06;
  src.playbackRate.value = (o.rate ?? 1) * (1 + (Math.random() * 2 - 1) * vary);
  const g = c.createGain(); g.gain.value = BANK[name][1] * (o.vol ?? 1);
  src.connect(g).connect(out.out);
  const at = c.currentTime + (o.delay ?? 0);
  src.start(at);
  gameOut(b.duration / src.playbackRate.value); // count it as a voice (ducking)
};
const limit = (ms: number) => { let last = 0; return () => { const n = performance.now(); if (n - last < ms) return false; last = n; return true; }; };

/* ---------- the same names the game always used ---------- */
const hitGate = limit(30), deathGate = limit(25);
export function playHit(strength: number, size = 0.5) {
  const s = Math.max(0, Math.min(1, strength));
  if (s < 0.02 || !hitGate()) return;
  play('hit', { vol: 0.35 + s * 0.65, rate: 1.25 - size * 0.4 });
  if (s > 0.4) play('hitTone', { vol: s, rate: 1.2 - size * 0.4 });
}
export function playDeath(size = 0.5, delay = 0) {
  if (!deathGate()) return;
  const s = Math.max(0, Math.min(1, size));
  play('pop', { rate: 1.45 - s * 0.6, delay });
  play('popTone', { rate: 1.3 - s * 0.4, delay, vol: 0.8 });
}
export function playBoom(tier: number) { const T = Math.max(0, Math.min(3, Math.round(tier))); play(`boom${T}`); if (T >= 2) play('bossHit', { rate: 0.6, vol: 0.8 }); }
export const playNuke = () => { play('nuke', { vary: 0 }); play('boom3', { delay: 0.12, rate: 0.8 }); };
export const playChargeFull = () => play('charged', { vary: 0 });
export const playBossSpawn = () => { play('bossSpawn', { vary: 0 }); play('bossRoar', { delay: 0.25, vary: 0 }); };
export const playBossDown = () => { play('bossDown', { vary: 0 }); play('boom2', { rate: 0.9 }); };
const bossHitGate = limit(80);
export const playBossHit = () => { if (bossHitGate()) play('bossHit'); };
export const playLifeLost = () => play('lifeLost', { vary: 0 });
export const playLifeGain = () => play('lifeGain', { vary: 0 });
export const playPowerSpawn = () => play('powerSpawn', { vary: 0 });
export const playPowerFail = () => play('powerFail', { vary: 0 });
export const playAlarm = () => play('alarm', { vary: 0 });
export const playGameOver = () => { play('gameOver', { vary: 0 }); play('lifeLost', { delay: 0.5, rate: 0.6, vary: 0 }); };
const shotGate = limit(70), zapGate = limit(90), pickGate = limit(35);
export const playShoot = () => { if (shotGate()) play('shoot', { vary: 0.1 }); };
export const playZap = () => { if (zapGate()) play('zap', { vary: 0.08 }); };
let pickStep = 0, lastPick = 0;
/** XP orbs: the pitch climbs a semitone per quick pickup */
export const playPickup = () => {
  if (!pickGate()) return;
  const n = performance.now(); pickStep = n - lastPick < 400 ? Math.min(pickStep + 1, 12) : 0; lastPick = n;
  play('pickup', { rate: 2 ** (pickStep / 12), vary: 0 });
};
export const playLevelUp = () => play('levelUp', { vary: 0 });
export const playPick = () => play('pick', { vary: 0 });
const hoverGate = limit(40);
export const playCardHover = () => { if (hoverGate()) play('hover', { vary: 0.03 }); };
export const playPortalCrack = () => play('crack');
export const playPortalOpen = () => { play('crack', { rate: 0.7 }); play('portalOpen', { vary: 0 }); };
export const playPortalEnter = () => play('portalEnter', { vary: 0 });
export const playVictory = () => play('victory', { vary: 0 });
export const playChallengeFail = () => play('fail', { vary: 0 });
export const playJump = () => play('jump', { vary: 0.05 });

/* ---------- enemy fire ---------- */
export type ShotKind = 'orb' | 'star' | 'dart' | 'shuriken' | 'ring' | 'gem';
const SHOT_SFX: Record<ShotKind, string> = { orb: 'eOrb', star: 'eStar', dart: 'eDart', shuriken: 'eShuriken', ring: 'eRing', gem: 'eGem' };
const shotGates: Partial<Record<ShotKind, () => boolean>> = {};
/** an enemy fired (a ring or fan counts once: each style has its own short cooldown) */
export const playEnemyShot = (k: ShotKind) => { const gte = (shotGates[k] ??= limit(70)); if (gte()) play(SHOT_SFX[k], { vary: 0.07 }); };
const warnGate = limit(120), fireGate = limit(60);
/** a laser's warning line appears */
export const playLaserWarn = () => { if (warnGate()) play('laserWarn', { vary: 0.04 }); };
/** a laser fires: a zap, then a buzz that lasts while the beam is live */
export const playLaserFire = (dur: number) => {
  if (!fireGate()) return;
  play('laserFire', { vary: 0.05 });
  const out = gameOut(0);
  if (!out) return;
  const { c } = out, b = render(c, 'laserHum');
  const src = c.createBufferSource(); src.buffer = b; src.loop = true; src.playbackRate.value = 0.95 + Math.random() * 0.1;
  const g = c.createGain(), t = c.currentTime, v = BANK.laserHum[1], d = Math.max(0.15, Math.min(4, dur));
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.04);
  g.gain.setValueAtTime(v, t + d - 0.08); g.gain.linearRampToValueAtTime(0, t + d);
  src.connect(g).connect(out.out); src.start(t); src.stop(t + d + 0.02);
  gameOut(d);
};

const stepGate = limit(90);
/** a megaboss foot lands */
export const playStep = () => { if (stepGate()) play('thud', { vary: 0.1 }); };

/**
 * A megaboss's evil laugh: "MWA-HA-HA-HA-HA". Each syllable is an 8-bit voice (a square wave with
 * vibrato through two vowel formants for "ah", a breathy noise "h" before it), pitched lower and
 * lower, the first one long and rising.
 */
export function playEvilLaugh() {
  const out = gameOut(0);
  if (!out) return;
  const { c } = out, t0 = c.currentTime + 0.02;
  const noise = c.createBuffer(1, c.sampleRate * 0.1, c.sampleRate), nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  const bus = c.createGain(); bus.gain.value = 0.55; bus.connect(out.out);
  const syl = (at: number, f0: number, f1: number, dur: number, vol: number) => {
    // the "h": a short breathy burst
    const n = c.createBufferSource(); n.buffer = noise;
    const nf = c.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 1500; nf.Q.value = 0.8;
    const ng = c.createGain(); ng.gain.setValueAtTime(0, at); ng.gain.linearRampToValueAtTime(vol * 0.5, at + 0.01); ng.gain.linearRampToValueAtTime(0, at + 0.05);
    n.connect(nf).connect(ng).connect(bus); n.start(at); n.stop(at + 0.06);
    // the "ah": a buzzing voice through two formants, with a wobble
    const o = c.createOscillator(); o.type = 'square';
    o.frequency.setValueAtTime(f0, at + 0.03); o.frequency.linearRampToValueAtTime(f1, at + dur);
    const vib = c.createOscillator(), vg = c.createGain(); vib.frequency.value = 7; vg.gain.value = f0 * 0.03; vib.connect(vg).connect(o.frequency);
    const g = c.createGain();
    g.gain.setValueAtTime(0, at + 0.03); g.gain.linearRampToValueAtTime(vol, at + 0.06); g.gain.setValueAtTime(vol, at + dur * 0.6); g.gain.linearRampToValueAtTime(0, at + dur);
    for (const [fq, q, v] of [[750, 6, 1], [1150, 8, 0.6]] as [number, number, number][]) {
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = fq; bp.Q.value = q;
      const bg = c.createGain(); bg.gain.value = v * 2.2;
      o.connect(bp).connect(bg).connect(g);
    }
    g.connect(bus);
    o.start(at + 0.03); o.stop(at + dur + 0.02); vib.start(at + 0.03); vib.stop(at + dur + 0.02);
  };
  syl(t0, 120, 150, 0.42, 0.9); // MWA
  for (let k = 0; k < 5; k++) syl(t0 + 0.5 + k * 0.17, 175 - k * 12, 160 - k * 14, 0.15, 0.8 - k * 0.08); // HA HA HA HA HA
  gameOut(1.5);
}

/**
 * The abyss opens: a sub-bass drone of two detuned saws sinking under a closing filter, a dissonant
 * cluster (root, tritone, minor second) that swells in, a reversed noise rush, and a slow heartbeat.
 */
export function playAbyss() {
  const out = gameOut(0);
  if (!out) return;
  const { c } = out, t = c.currentTime + 0.03, D = 5.5;
  const bus = c.createGain(); bus.gain.value = 0.7; bus.connect(out.out);
  const env = (g: GainNode, peak: number, a: number, hold: number, rel: number) => { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.setValueAtTime(peak, t + a + hold); g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + rel); };
  // the drone
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 6; lp.frequency.setValueAtTime(900, t); lp.frequency.exponentialRampToValueAtTime(90, t + D);
  const dg = c.createGain(); env(dg, 0.55, 0.6, 2.8, 2); lp.connect(dg).connect(bus);
  for (const [f, to] of [[55, 36], [55.9, 36.6], [27.5, 18]] as [number, number][]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(to, t + D); o.connect(lp); o.start(t); o.stop(t + D + 0.1); }
  // the cluster: square waves a tritone and a minor second apart, wobbling
  const cg = c.createGain(); env(cg, 0.12, 1.6, 1.4, 1.8); cg.connect(bus);
  for (const f of [220, 311.1, 233.1, 329.6]) {
    const o = c.createOscillator(); o.type = 'square'; o.frequency.value = f;
    const v = c.createOscillator(), vg = c.createGain(); v.frequency.value = 4 + Math.random() * 3; vg.gain.value = f * 0.02; v.connect(vg).connect(o.frequency);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * 2; bp.Q.value = 2;
    o.connect(bp).connect(cg); o.start(t + 0.4); o.stop(t + D); v.start(t + 0.4); v.stop(t + D);
  }
  // a reversed rush of noise that cuts off as the drone lands
  const n = c.createBuffer(1, c.sampleRate * 1.6, c.sampleRate), nd = n.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * (i / nd.length) ** 2;
  const ns = c.createBufferSource(); ns.buffer = n; const nf = c.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 700; nf.Q.value = 0.7;
  const ngain = c.createGain(); ngain.gain.value = 0.5; ns.connect(nf).connect(ngain).connect(bus); ns.start(t); ns.stop(t + 1.6);
  // the heartbeat: two low thumps, twice
  for (const at of [1.7, 1.95, 3.1, 3.35]) {
    const o = c.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(70, t + at); o.frequency.exponentialRampToValueAtTime(30, t + at + 0.18);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t + at); g.gain.exponentialRampToValueAtTime(0.8, t + at + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.22);
    o.connect(g).connect(bus); o.start(t + at); o.stop(t + at + 0.25);
  }
  gameOut(D);
}

/** the combo reaches a new tier (higher tiers pitch up) */
export const playComboUp = (tier: number) => play('comboUp', { rate: 1 + tier * 0.12, vary: 0 });
/** a combo of 5+ runs out */
export const playComboLost = () => play('comboLost', { vary: 0 });

/* ---------- treasure chests ---------- */
/** one music-box note: a triangle with a quick bright square sparkle on top */
const chime = (f: number, at: number, dur: number, vol: number) => {
  const out = gameOut(0);
  if (!out) return;
  const { c } = out;
  for (const [type, mul, v] of [['triangle', 1, vol], ['square', 2, vol * 0.18]] as [OscillatorType, number, number][]) {
    const o = c.createOscillator(); o.type = type; o.frequency.value = f * mul;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(v, at + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(out.out); o.start(at); o.stop(at + dur + 0.02);
  }
};
const PENTA = [0, 2, 4, 7, 9];
let chestStep = 0, chestNext = 0;
/**
 * Standing in a chest: a music box winding up. Twinkling notes climb a major pentatonic scale,
 * faster and higher as the hold fills (`p` 0…1). Call every frame while inside; `p` 0 restarts it.
 */
export function playChestCharge(p: number) {
  const out = gameOut(0);
  if (!out) return;
  const now = out.c.currentTime;
  if (p <= 0.02) { chestStep = 0; chestNext = 0; }
  if (now < chestNext) return;
  chestNext = now + 0.15 - 0.1 * p;
  const deg = chestStep++, f = 523.25 * 2 ** ((PENTA[deg % 5] + 12 * Math.floor(deg / 5)) / 12);
  chime(Math.min(f, 2800), now + 0.005, 0.22, 0.05 + 0.03 * p);
  gameOut(0.2);
}
/** the chest opens: a cascade of coins and a cheerful little fanfare */
export function playChestOpen() {
  const out = gameOut(0);
  if (!out) return;
  const t = out.c.currentTime + 0.01;
  for (let k = 0; k < 9; k++) play('pickup', { rate: 1.6 + Math.random() * 0.8, delay: k * 0.045, vary: 0.05, vol: 0.9 });
  const fan = [523.25, 659.25, 783.99, 1046.5, 1318.5];
  fan.forEach((f, i) => chime(f, t + 0.12 + i * 0.07, 0.35, 0.09));
  chime(1046.5, t + 0.5, 0.7, 0.08); chime(1318.5, t + 0.5, 0.7, 0.06); chime(1567.98, t + 0.5, 0.7, 0.05);
  gameOut(1.2);
}
