/**
 * Chiptune music for survival mode: a tiny 4-channel tracker (two pulse waves, a triangle bass,
 * noise drums), like an NES. Two looping songs: the main theme while you play, a boss theme while a
 * boss is up. Notes are scheduled ahead on the audio clock (never on timers), so the beat stays
 * tight however busy the game gets. Switching songs crossfades on the next bar.
 */
import { musicOut, isGameSilent } from '../audio';

type Song = {
  bpm: number;
  /** one chord per bar: [root midi note, minor?] */
  chords: [number, boolean][];
  /** the lead: 16 tokens per bar: a note (A4, C#5), '.' holds, '-' rests */
  lead: string[];
  /** bass rhythm over 16 steps: 'R' root, 'O' octave up, 'F' fifth, '.' nothing */
  bass: string;
  /** drums over 16 steps: k kick, s snare, h hat, x kick+hat, c crash */
  drums: string;
  /** arpeggio: 16ths over the chord, or none */
  arp: boolean;
  duty: number; // lead pulse width
};

/* ---------------------------------------------------------------- the songs */
const MAIN: Song = {
  bpm: 138, duty: 0.25, arp: true,
  chords: [[57, true], [57, true], [53, false], [53, false], [48, false], [48, false], [55, false], [52, false]],
  lead: [
    'A4 . C5 . E5 . A5 . . . G5 . E5 . . .',
    'D5 . E5 . C5 . . . A4 . . . - - - -',
    'F4 . A4 . C5 . F5 . . . E5 . C5 . . .',
    'D5 . C5 . A4 . . . G4 . A4 . - - - -',
    'E5 . G5 . C6 . . . B5 . G5 . E5 . . .',
    'D5 . E5 . G5 . . . E5 . D5 . C5 . . .',
    'B4 . D5 . G5 . . . F5 . D5 . B4 . . .',
    'G#4 . B4 . E5 . . . D5 . B4 . G#4 . E4 .',
  ],
  bass: 'R.R.O.R.F.R.O.R.',
  drums: 'x.h.s.h.x.hxs.h.',
};
const BOSS: Song = {
  bpm: 164, duty: 0.125, arp: false,
  chords: [[52, true], [52, true], [48, false], [50, false], [52, true], [52, true], [48, false], [47, false]],
  lead: [
    'E5 - E5 - G5 . E5 - F5 . . . E5 - D5 -',
    'E5 . . . B4 . . . C5 . D5 . E5 . . .',
    'G5 - G5 - E5 . G5 - A5 . . . G5 - E5 -',
    'F#5 . . . D5 . . . E5 . F#5 . A5 . . .',
    'B5 . A5 . G5 . F5 . E5 . . . G5 . E5 .',
    'D5 . E5 . F5 . G5 . E5 . . . - - - -',
    'C5 - E5 - G5 - C6 . . . B5 . G5 . . .',
    'B4 . D#5 . F#5 . B5 . . . A5 . F#5 . D#5 .',
  ],
  bass: 'RRORRFRORROROFRO',
  drums: 'xhshxhsxxhshxsss',
};
/** megabosses: faster, chromatic, relentless: a pounding 16th bass, double-time drums, a screaming thin lead */
const MEGA: Song = {
  bpm: 182, duty: 0.125, arp: true,
  chords: [[50, true], [50, true], [51, false], [51, false], [46, false], [48, false], [50, true], [49, false]],
  lead: [
    'D5 D5 F5 . D5 D5 G#5 . A5 . G#5 . F5 . D5 .',
    'C#5 . D5 . F5 . A5 . D6 . . . C6 . A5 .',
    'D#5 D#5 G5 . D#5 D#5 A#5 . G5 . D#5 . D5 . D#5 .',
    'F5 . G5 . A#5 . D6 . D#6 . D6 . A#5 . G5 .',
    'A#4 . D5 . F5 . A#5 . A5 . F5 . D5 . A#4 .',
    'C5 . E5 . G5 . C6 . A#5 . G5 . E5 . C5 .',
    'D6 . A5 . F5 . D5 . F5 . A5 . D6 . F6 .',
    'C#6 . A5 . E5 . C#5 . G5 . E5 . C#5 . A4 .',
  ],
  bass: 'RRRORRFRRRORRFRO',
  drums: 'xhxsxhxsxhxsxsss',
};
export const SONGS = { main: MAIN, boss: BOSS, mega: MEGA };
export type SongName = keyof typeof SONGS;

const NOTE: Record<string, number> = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
const midi = (tok: string) => { const m = /^([A-G]#?)(\d)$/.exec(tok); return m ? NOTE[m[1]] + 12 * (+m[2] + 1) : -1; };
const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);

/* ---------------------------------------------------------------- the engine */
export function createMusic() {
  let c: AudioContext | null = null, bus: GainNode | null = null, lp: BiquadFilterNode | null = null, muffled = false;
  const pulses = new Map<number, PeriodicWave>();
  let noise: AudioBuffer | null = null;
  let song: Song | null = null, want: SongName | null = null, songGain: GainNode | null = null;
  let step = 0, nextAt = 0, timer = 0, level = 1, ducked = 1;

  const pulse = (duty: number) => {
    let w = pulses.get(duty);
    if (w || !c) return w!;
    // a pulse wave of the given duty, built from its Fourier series
    const N = 48, re = new Float32Array(N), im = new Float32Array(N);
    for (let k = 1; k < N; k++) im[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty);
    w = c.createPeriodicWave(re, im); pulses.set(duty, w);
    return w;
  };
  const setup = () => {
    const o = musicOut();
    if (!o) return false;
    if (c === o.c && bus) return true;
    c = o.c;
    bus = c.createGain(); bus.gain.value = 0.0001;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 4;
    // the muffle: a low-pass that closes while a menu is up (as if heard through a wall)
    lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.9; lp.frequency.value = muffled ? 650 : 20000;
    bus.connect(lp).connect(comp).connect(o.dest);
    noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return true;
  };
  const vol = () => 0.24 * level * ducked;

  // one tone: an oscillator with a short 8-bit style envelope
  const tone = (out: AudioNode, at: number, dur: number, f: number, wave: PeriodicWave | OscillatorType, v: number, slide = 0) => {
    const o = c!.createOscillator();
    if (wave instanceof PeriodicWave) o.setPeriodicWave(wave); else o.type = wave;
    o.frequency.setValueAtTime(f, at);
    if (slide) o.frequency.exponentialRampToValueAtTime(f * slide, at + dur);
    const g = c!.createGain();
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(v, at + 0.004);
    g.gain.setValueAtTime(v * 0.75, at + Math.min(dur * 0.4, 0.05));
    g.gain.linearRampToValueAtTime(0, at + dur);
    o.connect(g).connect(out); o.start(at); o.stop(at + dur + 0.02);
  };
  const hit = (out: AudioNode, at: number, kind: 'k' | 's' | 'h' | 'c') => {
    if (kind === 'k') { tone(out, at, 0.12, 150, 'triangle', 0.9, 0.3); return; }
    const src = c!.createBufferSource(); src.buffer = noise;
    const f = c!.createBiquadFilter();
    f.type = kind === 'h' ? 'highpass' : kind === 'c' ? 'highpass' : 'bandpass';
    f.frequency.value = kind === 'h' ? 7000 : kind === 'c' ? 4000 : 1800;
    const g = c!.createGain(), d = kind === 'h' ? 0.04 : kind === 'c' ? 0.6 : 0.14, v = kind === 'h' ? 0.22 : kind === 'c' ? 0.35 : 0.5;
    g.gain.setValueAtTime(v, at); g.gain.exponentialRampToValueAtTime(0.001, at + d);
    src.connect(f).connect(g).connect(out); src.start(at, Math.random() * 0.5); src.stop(at + d + 0.02);
  };

  // schedule one 16th step of the current song
  const play = (s: Song, out: AudioNode, i: number, at: number) => {
    const sp = 60 / s.bpm / 4, bars = s.chords.length, bar = Math.floor(i / 16) % bars, st = i % 16;
    const [root, minor] = s.chords[bar];
    // lead: a note lasts until the next note or rest
    const toks = s.lead[bar].split(/\s+/), tok = toks[st];
    if (tok && tok !== '.' && tok !== '-') {
      let len = 1; while (st + len < 16 && toks[st + len] === '.') len++;
      const n = midi(tok); if (n > 0) tone(out, at, sp * len * 0.92, hz(n), pulse(s.duty), 0.5);
    }
    // bass (triangle, two octaves down)
    const b = s.bass[st];
    if (b && b !== '.') { const n = root - 12 + (b === 'O' ? 12 : b === 'F' ? 7 : 0); tone(out, at, sp * 0.9, hz(n), 'triangle', 0.75); }
    // arpeggio: chord tones cycling in 16ths, quiet and thin
    if (s.arp) { const tri = [0, minor ? 3 : 4, 7, 12], n = root + 12 + tri[st % 4]; tone(out, at, sp * 0.7, hz(n), pulse(0.125), 0.16); }
    // drums
    const d = s.drums[st];
    if (d === 'x') { hit(out, at, 'k'); hit(out, at, 'h'); }
    else if (d === 'k' || d === 's' || d === 'h') hit(out, at, d);
    if (st === 0 && bar === 0) hit(out, at, 'c');
  };

  const tick = () => {
    if (!c || !bus || !song || !songGain) return;
    if (isGameSilent()) { api.stop(); return; }
    const sp = 60 / song.bpm / 4;
    while (nextAt < c.currentTime + 0.2) {
      // switch songs on a bar line
      if (want && SONGS[want] !== song && step % 16 === 0) { swap(SONGS[want], nextAt); continue; }
      play(song, songGain, step, nextAt);
      step++; nextAt += sp;
    }
  };
  const swap = (s: Song, at: number) => {
    if (!c || !bus) return;
    if (songGain) { const old = songGain; old.gain.setValueAtTime(old.gain.value, at); old.gain.linearRampToValueAtTime(0, at + 0.4); setTimeout(() => old.disconnect(), 2000); }
    songGain = c.createGain(); songGain.gain.setValueAtTime(0, at); songGain.gain.linearRampToValueAtTime(1, at + 0.25); songGain.connect(bus);
    song = s; step = 0;
  };

  const api = {
    /** start (or switch to) a song; the music keeps looping until stop() */
    play(name: SongName) {
      want = name;
      if (!setup() || !c || !bus) return;
      if (!song) {
        bus.gain.cancelScheduledValues(c.currentTime); bus.gain.setTargetAtTime(vol(), c.currentTime, 0.2);
        nextAt = c.currentTime + 0.08; swap(SONGS[name], nextAt);
        clearInterval(timer); timer = window.setInterval(tick, 50); tick();
      }
    },
    stop(fade = 0.4) {
      clearInterval(timer); timer = 0;
      if (c && bus) { bus.gain.cancelScheduledValues(c.currentTime); bus.gain.setTargetAtTime(0.0001, c.currentTime, fade / 3); }
      const g = songGain; songGain = null; song = null; want = null;
      if (g) setTimeout(() => g.disconnect(), fade * 1000 + 600);
    },
    /** quieter under menus/pause (0…1) */
    duck(k: number) { ducked = k; if (c && bus && song) bus.gain.setTargetAtTime(vol(), c.currentTime, 0.15); },
    /** level-up cards, item and power choices, pause: the music goes muffled and a little quieter */
    muffle(on: boolean) {
      if (on === muffled) return;
      muffled = on;
      if (!c || !lp) return;
      const t = c.currentTime;
      lp.frequency.cancelScheduledValues(t); lp.frequency.setValueAtTime(lp.frequency.value, t);
      lp.frequency.exponentialRampToValueAtTime(on ? 650 : 20000, t + (on ? 0.18 : 0.35));
      api.duck(on ? 0.7 : 1);
    },
    setLevel(k: number) { level = k; if (c && bus && song) bus.gain.setTargetAtTime(vol(), c.currentTime, 0.15); },
    get playing() { return song ? (song === MEGA ? 'mega' : song === BOSS ? 'boss' : 'main') : null; },
    /** dev: how loud the music bus is right now (RMS) and the context state */
    probe() {
      if (!c || !bus) return { state: 'none', rms: 0 };
      const an = c.createAnalyser(); an.fftSize = 2048; bus.connect(an);
      const d = new Float32Array(an.fftSize); let sum = 0, n = 0, peak = 0;
      return new Promise((res) => { const iv = setInterval(() => { an.getFloatTimeDomainData(d); let r = 0; for (const v of d) { r += v * v; peak = Math.max(peak, Math.abs(v)); } sum += r / d.length; n++; if (n >= 30) { clearInterval(iv); bus!.disconnect(an); res({ state: c!.state, gain: bus!.gain.value, rms: Math.sqrt(sum / n), peak }); } }, 50); });
    },
  };
  return api;
}
