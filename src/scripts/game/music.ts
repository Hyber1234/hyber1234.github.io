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
  /** optional voicing: the lead's wave, an octave shift, how loud; the arpeggio's octave and loudness */
  wave?: 'pulse' | 'triangle' | 'sine';
  leadOct?: number; leadVol?: number; arpOct?: number; arpVol?: number;
  /** a second drum pattern for the busier sections (every other 8-bar section uses it) */
  drumsB?: string;
  /** echo (0…0.5): a feedback delay on the lead and arpeggio, for space */
  echo?: number;
  /** the kick: 'tight' (default), 'deep' (long boom), 'soft' */
  kick?: 'tight' | 'deep' | 'soft';
};

/* ---------------------------------------------------------------- composing helpers */
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const nameOf = (m: number) => `${NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;
/**
 * New bars from a motif: a rhythm (16 steps, 'x' a note, '.' hold, '-' rest) and scale-step
 * offsets from each bar's chord root, so the same figure follows the harmony like a real phrase.
 */
function phrase(chords: [number, boolean][], rhythm: string[], steps: number[][], scale: number[], base = 12) {
  return chords.map(([root], b) => {
    const rh = rhythm[b % rhythm.length], st = steps[b % steps.length];
    let k = 0;
    return [...rh].map((c) => {
      if (c !== 'x') return c;
      const deg = st[k++ % st.length], oct = Math.floor(deg / scale.length), m = root + base + scale[((deg % scale.length) + scale.length) % scale.length] + 12 * oct;
      return nameOf(m);
    }).join(' ');
  });
}
/** a bar's notes an octave up (for a lifted restatement) */
const up = (bars: string[], n = 12) => bars.map((b) => b.split(' ').map((t) => { const m = /^([A-G]#?)(\d)$/.exec(t); return m ? nameOf(NAMES.indexOf(m[1]) + 12 * (+m[2] + 1) + n) : t; }).join(' '));
const MINOR = [0, 2, 3, 5, 7, 8, 10], DORIAN = [0, 2, 3, 5, 7, 9, 10], LYDIAN = [0, 2, 4, 6, 7, 9, 11], PHRYG = [0, 1, 3, 5, 7, 8, 10], MAJOR = [0, 2, 4, 5, 7, 9, 11];

/* ---------------------------------------------------------------- the songs */
/** levels 0–25: laid-back and chill: a soft sine lead with echo, a gentle arpeggio, brushed drums */
const MAIN: Song = {
  bpm: 100, duty: 0.25, arp: true, wave: 'sine', leadOct: 0, leadVol: 0.55, arpOct: 1, arpVol: 0.09, echo: 0.32, kick: 'soft',
  chords: [[57, true], [53, false], [48, false], [55, false], [57, true], [53, false], [50, true], [52, false]],
  lead: [
    'E5 . . . C5 . . . A4 . . . G4 . A4 .',
    'A4 . . . . . . . - - - - C5 . D5 .',
    'E5 . . . G5 . . . E5 . D5 . C5 . . .',
    'D5 . . . . . . . - - - - B4 . C5 .',
    'E5 . . . C5 . . . A4 . . . C5 . E5 .',
    'F5 . . . E5 . . . C5 . . . A4 . . .',
    'D5 . . . F5 . . . E5 . D5 . C5 . . .',
    'B4 . . . . . . . G#4 . . . - - - -',
  ],
  bass: 'R.....R...F.....',
  drums: 'k...h.s.h.k.h.s.',
  drumsB: 'k.h.h.s.h.k.h.sh',
};
{ // 20 bars (~48 s): the theme, a dreamy answer, the opening again
  const A = MAIN.lead, ch = MAIN.chords;
  const B = phrase(ch, ['x.....x.x.......', 'x.......x...x...'], [[4, 2, 0], [2, 4, 5]], MINOR);
  MAIN.lead = [...A, ...B, ...A.slice(0, 4)]; MAIN.chords = [...ch, ...ch, ...ch.slice(0, 4)];
}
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
  drumsB: 'xhxhshxhxhxhsxss',
};
{ // 28 bars (~41 s): theme, a driving answer, the theme again, a 4-bar build
  const A = BOSS.lead, ch = BOSS.chords;
  const B = phrase(ch, ['x.x.x.x.x.x.x.x.', 'x.xxx.x.x.xxx.x.'], [[0, 2, 3, 2, 0, -1, 0, 4], [4, 3, 2, 3, 4, 5, 4, 2]], PHRYG);
  const C = phrase(ch.slice(0, 4), ['xxxxxxxxxxxxxxxx'], [[0, 2, 4, 7, 4, 2, 0, 2]], MINOR);
  BOSS.lead = [...A, ...B, ...A, ...C]; BOSS.chords = [...ch, ...ch, ...ch, ...ch.slice(0, 4)];
}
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
  drumsB: 'xxxsxxxsxxxsxsxs',
  kick: 'deep',
};
{ // 32 bars (~42 s): theme, a screaming answer, the theme an octave up, a relentless finish
  const A = MEGA.lead, ch = MEGA.chords;
  const B = phrase(ch, ['x.x.x.x.x.x.x.x.'], [[7, 6, 5, 4, 3, 2, 1, 0], [0, 1, 0, 3, 4, 3, 7, 4]], PHRYG, 24);
  const C = phrase(ch, ['xxxxxxxxxxxxxxxx'], [[0, 4, 7, 4, 1, 4, 7, 9], [0, 3, 5, 7, 8, 7, 5, 3]], PHRYG);
  MEGA.lead = [...A, ...B, ...up(A), ...C]; MEGA.chords = [...ch, ...ch, ...ch, ...ch];
}

/* ---------------------------------------------------------------- the environments */
/** level 25 · the overgrowth: bouncy, warm, a marimba-like triangle lead over a skipping bass, shakers */
const JUNGLE: Song = {
  bpm: 124, duty: 0.25, arp: true, wave: 'triangle', leadOct: 0, leadVol: 0.75, arpOct: 1, arpVol: 0.14, echo: 0.22, kick: 'soft',
  chords: [[50, true], [55, false], [57, true], [53, false], [50, true], [55, false], [52, true], [57, false]],
  lead: [], bass: 'R..RO.R.F..RO.R.', drums: 'k.hhs.hhk.hks.hh', drumsB: 'khhhs.hhkhhks.hh',
};
{
  const ch = JUNGLE.chords;
  const A = phrase(ch, ['x.x.-x.x..x.x...', 'x..x..x.x.x.-...'], [[0, 2, 4, 2, 4, 5, 4], [4, 2, 0, 2, -1, 0]], DORIAN);
  const B = phrase(ch, ['x.xxx...x.xxx...', '..x.x.x.x...x...'], [[4, 5, 4, 2, 4, 5, 4, 7], [7, 6, 4, 2, 0]], DORIAN);
  const C = phrase(ch, ['x...x...x.x.x...'], [[7, 4, 2, 0, 2], [5, 4, 2, 4, 0]], DORIAN, 24);
  JUNGLE.lead = [...A, ...B, ...C, ...A]; JUNGLE.chords = [...ch, ...ch, ...ch, ...ch];
}
/** level 50 · the frozen waste: slow, glassy and echoing: high thin bells, a sustained bass, hushed drums */
const ICE: Song = {
  bpm: 96, duty: 0.125, arp: true, wave: 'sine', leadOct: 1, leadVol: 0.6, arpOct: 2, arpVol: 0.12, echo: 0.42, kick: 'soft',
  chords: [[52, true], [48, false], [55, false], [50, false], [52, true], [48, false], [45, true], [47, false]],
  lead: [], bass: 'R.......F.......', drums: 'k...h...s...h..h', drumsB: 'k.h.h.h.s.h.h.hh',
};
{
  const ch = ICE.chords;
  const A = phrase(ch, ['x.......x...x...', 'x...x.......-...'], [[4, 3, 0], [7, 4]], LYDIAN);
  const B = phrase(ch, ['x...x...x...x...', 'x.x.x.......x...'], [[0, 2, 4, 7], [7, 6, 4, 2]], MINOR);
  ICE.lead = [...A, ...B, ...A]; ICE.chords = [...ch, ...ch, ...ch];
}
/** level 75 · the molten depths: heavy and menacing: a chugging low riff, phrygian bends, double kicks */
const HELL: Song = {
  bpm: 150, duty: 0.5, arp: false, leadOct: 0, leadVol: 0.55, echo: 0.12, kick: 'deep',
  chords: [[45, true], [45, true], [46, false], [45, true], [41, false], [43, false], [46, false], [44, false]],
  lead: [], bass: 'RRR.RR.RRRR.ROFR', drums: 'xkhsxkhsxkhsxkss', drumsB: 'xkxsxkxsxkxsxsss',
};
{
  const ch = HELL.chords;
  const A = phrase(ch, ['x.x.x.x...x.x...', 'x..x..x.x.x.x.x.'], [[0, 1, 0, 3, 4, 3, 1], [4, 3, 1, 0, -1, 0, 1, 0]], PHRYG);
  const B = phrase(ch, ['x.xxx.xxx.xxx.x.'], [[7, 8, 7, 4, 3, 4, 1, 0, 1, 3]], PHRYG);
  const C = phrase(ch, ['xxxxxxxxxxxxxxxx'], [[0, 1, 3, 4, 7, 4, 3, 1]], PHRYG, 24);
  HELL.lead = [...A, ...B, ...A, ...C]; HELL.chords = [...ch, ...ch, ...ch, ...ch];
}
/** the abyss: slow and dreadful: a heartbeat kick, a low pulsing drone, a wailing lead that slides through tritones */
const ABYSS: Song = {
  bpm: 84, duty: 0.5, arp: true, wave: 'triangle', leadOct: 0, leadVol: 0.7, arpOct: 0, arpVol: 0.07, echo: 0.45, kick: 'deep',
  chords: [[40, true], [40, true], [46, false], [40, true], [41, false], [40, true], [46, false], [39, false]],
  lead: [], bass: 'R.R.....R.R.....', drums: 'k..k............', drumsB: 'k..k......h...h.',
};
{
  const ch = ABYSS.chords, LOCRIAN = [0, 1, 3, 5, 6, 8, 10];
  const A = phrase(ch, ['x.......x.......', 'x...........-...'], [[4, 6], [7, 6, 4]], LOCRIAN, 24);
  const B = phrase(ch, ['x...x...x...x...', 'x.......x...x...'], [[0, 1, 0, 4], [7, 8, 7, 4]], LOCRIAN, 24);
  ABYSS.lead = [...A, ...B]; ABYSS.chords = [...ch, ...ch];
}
export const SONGS = { main: MAIN, boss: BOSS, mega: MEGA, jungle: JUNGLE, ice: ICE, hell: HELL, abyss: ABYSS };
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
  let step = 0, nextAt = 0, timer = 0, level = 1, ducked = 1, kick: 'tight' | 'deep' | 'soft' = 'tight';
  /** the current song's echo send (lead + arpeggio go through it) */
  let fx: AudioNode | null = null;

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
    if (kind === 'k') { if (kick === 'deep') tone(out, at, 0.28, 120, 'triangle', 1, 0.25); else if (kick === 'soft') tone(out, at, 0.1, 110, 'sine', 0.7, 0.45); else tone(out, at, 0.12, 150, 'triangle', 0.9, 0.3); return; }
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
    const toks = s.lead[bar].split(/\s+/), tok = toks[st], lw = s.wave ?? 'pulse';
    if (tok && tok !== '.' && tok !== '-') {
      let len = 1; while (st + len < 16 && toks[st + len] === '.') len++;
      const n = midi(tok) + 12 * (s.leadOct ?? 0);
      // a triangle lead plays short and plucky (marimba); the others sustain
      if (n > 0) tone(fx ?? out, at, sp * (lw === 'triangle' ? Math.min(len, 2) : len) * 0.92, hz(n), lw === 'pulse' ? pulse(s.duty) : lw, s.leadVol ?? 0.5);
    }
    // bass (triangle, two octaves down)
    const b = s.bass[st];
    if (b && b !== '.') { const n = root - 12 + (b === 'O' ? 12 : b === 'F' ? 7 : 0); tone(out, at, sp * 0.9, hz(n), 'triangle', 0.75); }
    // arpeggio: chord tones cycling in 16ths, quiet and thin
    if (s.arp) { const tri = [0, minor ? 3 : 4, 7, 12], n = root + 12 * (s.arpOct ?? 1) + tri[st % 4]; tone(fx ?? out, at, sp * 0.7, hz(n), pulse(0.125), s.arpVol ?? 0.16); }
    // drums (every other 8-bar section plays the busier pattern)
    const d = (s.drumsB && Math.floor(bar / 8) % 2 ? s.drumsB : s.drums)[st];
    kick = s.kick ?? 'tight';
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
    // echo: dry + a feedback delay a dotted eighth long
    fx = null;
    if (s.echo) {
      const dry = c.createGain(), dl = c.createDelay(1), fb = c.createGain(), wet = c.createGain();
      dl.delayTime.value = (60 / s.bpm) * 0.75; fb.gain.value = s.echo; wet.gain.value = 0.55;
      dry.connect(songGain); dry.connect(dl); dl.connect(fb).connect(dl); dl.connect(wet).connect(songGain);
      fx = dry;
    }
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
    get playing() { return song ? ((Object.keys(SONGS) as SongName[]).find((k) => SONGS[k] === song) ?? null) : null; },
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
