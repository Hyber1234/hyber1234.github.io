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
  shoot: [{ wave_type: SQUARE, p_base_freq: 0.62, p_freq_ramp: -0.32, p_env_sustain: 0.08, p_env_decay: 0.25, p_duty: 0.3, p_duty_ramp: 0.2, p_hpf_freq: 0.12 }, 0.16],
  zap: [{ wave_type: SAW, p_base_freq: 0.78, p_freq_limit: 0.2, p_freq_ramp: -0.42, p_env_sustain: 0.12, p_env_decay: 0.3, p_vib_strength: 0.2, p_vib_speed: 0.6, p_hpf_freq: 0.15 }, 0.2],
  hit: [{ wave_type: NOISE, p_base_freq: 0.55, p_freq_ramp: -0.42, p_env_sustain: 0.1, p_env_decay: 0.22, p_env_punch: 0.4 }, 0.42],
  hitTone: [{ wave_type: SQUARE, p_base_freq: 0.32, p_freq_ramp: -0.45, p_env_sustain: 0.06, p_env_decay: 0.2, p_duty: 0.7 }, 0.16],
  pop: [{ wave_type: NOISE, p_base_freq: 0.36, p_freq_ramp: -0.24, p_env_sustain: 0.15, p_env_punch: 0.55, p_env_decay: 0.35 }, 0.55],
  popTone: [{ wave_type: SQUARE, p_base_freq: 0.5, p_freq_ramp: 0.28, p_env_sustain: 0.08, p_env_decay: 0.25, p_duty: 0.25, p_arp_mod: 0.45, p_arp_speed: 0.55 }, 0.13],
  boom0: [{ wave_type: NOISE, p_base_freq: 0.24, p_freq_ramp: -0.18, p_env_sustain: 0.12, p_env_punch: 0.6, p_env_decay: 0.38 }, 0.6],
  boom1: [{ wave_type: NOISE, p_base_freq: 0.17, p_freq_ramp: -0.15, p_env_sustain: 0.18, p_env_punch: 0.65, p_env_decay: 0.5, p_pha_offset: 0.15, p_pha_ramp: -0.1 }, 0.7],
  boom2: [{ wave_type: NOISE, p_base_freq: 0.12, p_freq_ramp: -0.12, p_env_sustain: 0.26, p_env_punch: 0.7, p_env_decay: 0.62, p_repeat_speed: 0.55, p_pha_offset: 0.2, p_pha_ramp: -0.12 }, 0.8],
  boom3: [{ wave_type: NOISE, p_base_freq: 0.08, p_freq_ramp: -0.08, p_env_sustain: 0.34, p_env_punch: 0.8, p_env_decay: 0.8, p_repeat_speed: 0.45, p_pha_offset: 0.3, p_pha_ramp: -0.15, p_lpf_freq: 0.8, p_lpf_ramp: -0.1 }, 0.9],
  nuke: [{ wave_type: NOISE, p_base_freq: 0.06, p_freq_ramp: -0.05, p_env_attack: 0.05, p_env_sustain: 0.45, p_env_punch: 0.9, p_env_decay: 0.95, p_vib_strength: 0.3, p_vib_speed: 0.2, p_pha_offset: 0.35, p_pha_ramp: -0.2, p_lpf_freq: 0.7, p_lpf_ramp: -0.15 }, 1],
  charged: [{ wave_type: SQUARE, p_base_freq: 0.38, p_freq_ramp: 0.22, p_env_sustain: 0.25, p_env_decay: 0.35, p_duty: 0.25, p_arp_mod: 0.5, p_arp_speed: 0.62 }, 0.17],
  bossSpawn: [{ wave_type: SAW, p_base_freq: 0.15, p_freq_ramp: -0.08, p_env_attack: 0.08, p_env_sustain: 0.5, p_env_decay: 0.6, p_vib_strength: 0.35, p_vib_speed: 0.28, p_pha_offset: 0.25, p_pha_ramp: 0.05, p_lpf_freq: 0.6, p_lpf_resonance: 0.5 }, 0.42],
  bossRoar: [{ wave_type: NOISE, p_base_freq: 0.09, p_freq_ramp: 0.02, p_env_attack: 0.12, p_env_sustain: 0.4, p_env_decay: 0.5, p_lpf_freq: 0.5, p_lpf_resonance: 0.6, p_lpf_ramp: 0.05 }, 0.35],
  bossHit: [{ wave_type: SQUARE, p_base_freq: 0.22, p_freq_ramp: -0.35, p_env_sustain: 0.08, p_env_decay: 0.22, p_duty: 0.6, p_env_punch: 0.3 }, 0.2],
  bossDown: [{ wave_type: SQUARE, p_base_freq: 0.3, p_freq_ramp: 0.18, p_env_sustain: 0.35, p_env_decay: 0.45, p_duty: 0.3, p_arp_mod: 0.35, p_arp_speed: 0.5, p_repeat_speed: 0.55 }, 0.24],
  lifeLost: [{ wave_type: SAW, p_base_freq: 0.42, p_freq_ramp: -0.33, p_freq_dramp: -0.05, p_env_sustain: 0.22, p_env_decay: 0.42, p_vib_strength: 0.25, p_vib_speed: 0.55 }, 0.3],
  lifeGain: [{ wave_type: SQUARE, p_base_freq: 0.42, p_freq_ramp: 0.12, p_env_sustain: 0.3, p_env_decay: 0.4, p_duty: 0.2, p_arp_mod: 0.38, p_arp_speed: 0.58 }, 0.22],
  powerSpawn: [{ wave_type: SQUARE, p_base_freq: 0.5, p_env_sustain: 0.2, p_env_decay: 0.35, p_duty: 0.35, p_arp_mod: 0.45, p_arp_speed: 0.6 }, 0.2],
  powerFail: [{ wave_type: SQUARE, p_base_freq: 0.36, p_freq_ramp: -0.24, p_env_sustain: 0.3, p_env_decay: 0.4, p_duty: 0.5, p_duty_ramp: -0.3 }, 0.2],
  alarm: [{ wave_type: SQUARE, p_base_freq: 0.66, p_env_sustain: 0.12, p_env_decay: 0.15, p_duty: 0.5 }, 0.12],
  gameOver: [{ wave_type: SAW, p_base_freq: 0.32, p_freq_ramp: -0.18, p_freq_dramp: -0.04, p_env_sustain: 0.55, p_env_decay: 0.8, p_vib_strength: 0.3, p_vib_speed: 0.4, p_lpf_freq: 0.7, p_lpf_ramp: -0.08 }, 0.38],
  pickup: [{ wave_type: SQUARE, p_base_freq: 0.52, p_env_sustain: 0.06, p_env_decay: 0.2, p_duty: 0.5, p_arp_mod: 0.3, p_arp_speed: 0.45 }, 0.1],
  levelUp: [{ wave_type: SQUARE, p_base_freq: 0.3, p_freq_ramp: 0.26, p_env_sustain: 0.28, p_env_decay: 0.38, p_duty: 0.25, p_repeat_speed: 0.42, p_arp_mod: 0.3, p_arp_speed: 0.4 }, 0.22],
  pick: [{ wave_type: SQUARE, p_base_freq: 0.48, p_env_sustain: 0.1, p_env_decay: 0.25, p_duty: 0.25, p_arp_mod: 0.32, p_arp_speed: 0.5, p_hpf_freq: 0.1 }, 0.18],
  hover: [{ wave_type: SQUARE, p_base_freq: 0.72, p_env_sustain: 0.05, p_env_decay: 0.1, p_duty: 0.15, p_hpf_freq: 0.25 }, 0.06],
  crack: [{ wave_type: NOISE, p_base_freq: 0.45, p_freq_ramp: -0.3, p_env_sustain: 0.1, p_env_punch: 0.7, p_env_decay: 0.3, p_pha_offset: 0.1 }, 0.5],
  portalOpen: [{ wave_type: SINE, p_base_freq: 0.24, p_freq_ramp: 0.12, p_env_attack: 0.1, p_env_sustain: 0.45, p_env_decay: 0.5, p_vib_strength: 0.45, p_vib_speed: 0.6, p_pha_offset: 0.2, p_pha_ramp: 0.1 }, 0.32],
  portalEnter: [{ wave_type: SAW, p_base_freq: 0.6, p_freq_ramp: -0.22, p_env_sustain: 0.42, p_env_decay: 0.6, p_vib_strength: 0.4, p_vib_speed: 0.5, p_pha_offset: 0.3, p_pha_ramp: -0.2, p_lpf_freq: 0.75 }, 0.3],
  victory: [{ wave_type: SQUARE, p_base_freq: 0.34, p_freq_ramp: 0.14, p_env_sustain: 0.45, p_env_decay: 0.55, p_duty: 0.3, p_arp_mod: 0.42, p_arp_speed: 0.42, p_repeat_speed: 0.5 }, 0.25],
  fail: [{ wave_type: SAW, p_base_freq: 0.3, p_freq_ramp: -0.28, p_env_sustain: 0.38, p_env_decay: 0.5, p_vib_strength: 0.2, p_vib_speed: 0.5 }, 0.3],
  jump: [{ wave_type: SQUARE, p_base_freq: 0.3, p_freq_ramp: 0.24, p_env_sustain: 0.15, p_env_decay: 0.2, p_duty: 0.3 }, 0.14],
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
