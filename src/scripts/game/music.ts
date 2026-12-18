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
  /* ---- chip-dubstep extras (boss themes) ---- */
  /** per-bar drums (overrides drums/drumsB): k kick, K big kick, s snare, S big snare, h hat, x kick+hat, c crash, r riser (a bar long) */
  drumBars?: string[];
  /** per-bar wobble bass, lead notation ('-' rest, '.' hold); null = none that bar */
  wob?: (string | null)[];
  /** per-bar wobble speed: 16ths per filter cycle (4 quarter, 2 eighth, 1.333 triplet, 1 sixteenth) */
  wobRate?: number[];
  /** per-bar arpeggio on/off ('1'/'0'), when arp is on */
  arpMask?: string;
  /** per-bar lead on/off ('1'/'0') */
  leadMask?: string;
  /** per-bar plain bass on/off ('1'/'0') */
  bassMask?: string;
  /** jazz: the arpeggio plays seventh chords (minor 7th on minor bars, the bar's `sev` on major ones) */
  jazz?: boolean;
  /** per-bar seventh for major chords (10 dominant, 11 major 7th) */
  sev?: number[];
  /** swing: the off-beat 8th is late by this fraction of a 16th (0…0.6) */
  swing?: number;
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
/* Chip-dubstep (boss themes): a half-time beat with a huge snare on 3, a growling pulse-wave bass
   whose filter wobbles in time (quarters, eighths, triplets, sixteenths), builds with snare rolls and
   a noise riser, then the drop. Still 8-bit: pulse waves, a triangle sub, noise drums, a bit crusher. */
const ROLL = ['s...............', 's.......s.......', 's...s...s...s...', 's.s.s.s.s.s.s.s.', 'ssssssssssssssss'];
const HALF = 'K.h.h.hkS.h.h.h.', HALF2 = 'K.h.hKh.S.h.hkh.', HALF3 = 'K.hkh.h.S.hKh.Sh', FILL = 'K.h.h.h.S.S.SSSS';
/** bosses: E minor, 140 bpm: build → drop → a chip melody break → a bigger drop */
const BOSS: Song = {
  bpm: 140, duty: 0.125, arp: true, arpOct: 1, arpVol: 0.13, leadVol: 0.42, kick: 'deep', echo: 0.18,
  chords: [], lead: [], bass: 'R.......R.......', drums: HALF,
};
{
  const E = 40, C = 36, G = 43, D = 38, B = 35;
  const intro: [number, boolean][] = [[E, true], [C, false], [G, false], [D, false]];
  const drop: [number, boolean][] = [[E, true], [E, true], [C, false], [D, false], [E, true], [E, true], [C, false], [B, false]];
  const brk: [number, boolean][] = [[C, false], [G, false], [D, false], [E, true]];
  BOSS.chords = [...intro, ...drop, ...brk, ...drop];
  const introLead = ['E5 . . . - - B4 . E5 . G5 . F#5 . E5 .', 'C5 . . . - - G4 . C5 . E5 . D5 . C5 .', 'D5 . . . - - B4 . D5 . G5 . F#5 . D5 .', 'F#5 . . . . . . . A5 . . . B5 . . .'];
  const stabs = ['- - - - - - - - E6 - E6 - - - - -', '- - - - - - - - G5 . F#5 . E5 - - -', '- - - - - - - - E6 - G6 - - - - -', '- - - - - - - - F#6 . E6 . D6 - - -'];
  const melody = phrase(brk, ['x.x.x.xxx.x.x...', 'x...x.x.x.x.xxx.'], [[0, 2, 4, 5, 4, 2, 4, 7], [7, 5, 4, 2, 4, 2, 0, -1]], MINOR, 24);
  const counter = phrase(drop, ['x.x.x.x.x.......', 'x.xxx.x.x.xxx.x.'], [[7, 5, 4, 2, 4], [0, 2, 4, 5, 4, 2, 0, 2]], MINOR, 24);
  BOSS.lead = [...introLead, ...stabs, ...stabs, ...melody, ...counter];
  const wA = ['E2 . . . . . . . . . . . E2 . G2 .', 'E2 . . . . . . . E2 . . . D2 . . .', 'C2 . . . . . . . C2 . C2 . - - C3 .', 'D2 . . . . . . . D2 . . . F#2 . A2 .'];
  const wB = ['E2 . . . E2 . . . E2 . E2 . G2 . E2 .', 'E2 . . . . . . . B1 . . . D2 . E2 .', 'C2 . C2 . C2 . . . C3 . . . C2 . . .', 'B1 . . . . . . . B1 . D#2 . F#2 . B2 .'];
  BOSS.wob = [null, null, null, null, ...wA, ...wB, null, null, null, null, ...wB, ...wA];
  BOSS.wobRate = [4, 4, 4, 4, 4, 2, 4, 1.333, 2, 2, 1.333, 1, 4, 4, 4, 4, 2, 1.333, 2, 1, 2, 1.333, 1, 1];
  BOSS.drumBars = [ROLL[0], ROLL[1], ROLL[2] + '', ROLL[4], 'c' + HALF.slice(1), HALF, HALF2, HALF, HALF, HALF2, HALF3, FILL,
    'k...k...k...k...', 'k...k...k.h.k.h.', 'k.h.k.h.k.h.k.h.', 's.s.s.s.ssssssss', 'c' + HALF2.slice(1), HALF, HALF3, HALF2, HALF, HALF3, HALF2, FILL];
  BOSS.drumBars[2] = 'r' + ROLL[2].slice(1); BOSS.drumBars[14] = 'r' + BOSS.drumBars[14].slice(1);
  BOSS.arpMask = '1111' + '00000000' + '1111' + '00001111';
  BOSS.leadMask = '1111' + '11111111' + '1111' + '11111111';
  BOSS.bassMask = '1111' + '00000000' + '1111' + '00000000';
}
/** megabosses: D phrygian, 150 bpm: heavier and meaner: talking wobbles, sixteenth wobbles, triplet stutters, a screaming lead */
const MEGA: Song = {
  bpm: 150, duty: 0.125, arp: true, arpOct: 1, arpVol: 0.12, leadVol: 0.4, kick: 'deep', echo: 0.15,
  chords: [], lead: [], bass: 'R.R.....R.R.....', drums: HALF,
};
{
  const D = 38, Eb = 39, Bb = 34, C = 36, A = 33, F = 41;
  const intro: [number, boolean][] = [[D, true], [Eb, false], [D, true], [A, false]];
  const drop: [number, boolean][] = [[D, true], [D, true], [Eb, false], [D, true], [Bb, false], [C, false], [D, true], [A, false]];
  const brk: [number, boolean][] = [[Bb, false], [C, false], [F, false], [A, false]];
  MEGA.chords = [...intro, ...drop, ...brk, ...drop];
  const introLead = ['D5 . . . D#5 . . . D5 . . . A4 . . .', 'D#5 . . . G5 . . . A#5 . . . G5 . D#5 .', 'D5 . F5 . A5 . D6 . C6 . A5 . F5 . D5 .', 'C#5 . E5 . G5 . A5 . C#6 . E6 . G6 . A6 .'];
  const stabs = ['D6 - - - - - - - D6 - D#6 - - - - -', '- - - - - - - - A5 . G#5 . G5 . F5 .', 'D#6 - - - - - - - D#6 - D6 - - - - -', '- - - - - - - - A5 . A#5 . C6 . D6 .'];
  const melody = phrase(brk, ['xxx.x.xxx.x.xxx.', 'x.xxx.x.xxx.x.x.'], [[0, 2, 4, 7, 4, 2, 4, 9, 7, 4], [7, 6, 4, 2, 4, 2, 1, 0]], PHRYG, 24);
  const counter = phrase(drop, ['x.x.xxx.x.x.xxx.', 'xxxxx.x.x.xxx.x.'], [[7, 8, 7, 4, 3, 4, 1, 0], [0, 1, 3, 4, 7, 4, 3, 1, 0, 1]], PHRYG, 24);
  MEGA.lead = [...introLead, ...stabs, ...stabs, ...melody, ...up(counter, 0)];
  const wA = ['D2 . . . . . . . D2 . . . D#2 . D2 .', 'D2 . . . D2 . D2 . - - D3 . . . A1 .', 'D#2 . . . . . . . D#2 . D#2 . G2 . D#2 .', 'D2 . . . . . . . A1 . . . C2 . C#2 .'];
  const wB = ['A#1 . . . A#1 . . . A#1 . A#1 . D2 . A#1 .', 'C2 . . . . . . . C2 . C2 . D#2 . C2 .', 'D2 . D2 . D2 . D2 . D3 . . . D2 . . .', 'A1 . . . . . . . A1 . C#2 . E2 . G2 .'];
  MEGA.wob = [null, null, null, null, ...wA, ...wB, null, null, null, null, ...wA, ...wB];
  MEGA.wobRate = [4, 4, 4, 4, 2, 4, 1.333, 1, 2, 1.333, 1, 0.5, 4, 4, 4, 4, 1.333, 1, 2, 0.5, 1.333, 1, 0.5, 0.5];
  const M1 = 'K.h.h.hkS.h.hKh.', M2 = 'K.hkh.h.S.hKhkS.', M3 = 'KkhkhKh.S.hKSkSk';
  MEGA.drumBars = ['r' + ROLL[1].slice(1), ROLL[2], ROLL[3], ROLL[4], 'c' + M1.slice(1), M2, M1, M3, M1, M2, M3, FILL,
    'K.h.K.h.K.h.K.h.', 'K.hhK.hhK.hhK.hh', 'r' + ROLL[3].slice(1), ROLL[4], 'c' + M2.slice(1), M3, M1, M3, M2, M3, M3, FILL];
  MEGA.arpMask = '1111' + '00000000' + '1111' + '00000000';
  MEGA.leadMask = '1111' + '11111111' + '1111' + '11111111';
  MEGA.bassMask = '1111' + '00000000' + '1111' + '00000000';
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
/** the shop: an 8-bit elevator bossa: swung, seventh-chord arpeggios like an electric piano, a walking
    triangle bass, brushed drums and a vibraphone-ish lead that slides through blue notes */
const SHOP: Song = {
  bpm: 112, duty: 0.25, arp: true, jazz: true, swing: 0.45, wave: 'sine', leadOct: 0, leadVol: 0.5, arpOct: 1, arpVol: 0.1, echo: 0.28, kick: 'soft',
  chords: [[43, true], [48, false], [41, false], [38, true], [46, false], [45, false], [38, true], [48, false]],
  sev: [10, 10, 11, 10, 11, 10, 10, 10],
  lead: [
    'D5 . . . F5 . . . A#4 . C5 . D5 . . .',
    'E5 . . . G5 . . . A#5 . . . A5 . G5 .',
    'A5 . . . . . . . E5 . . . F5 . A5 .',
    'C6 . . . A5 . . . F5 . . . - - - -',
    'D5 . . . F5 . A5 . . . . . G5 . F5 .',
    'E5 . . . C#5 . E5 . G5 . . . F5 . E5 .',
    'F5 . . . A5 . . . D6 . . . C6 . A5 .',
    'G5 . . . E5 . . . C5 . D5 . E5 . . .',
  ],
  bass: 'R...T...F...X...',
  drums: 'k.h.hkh.k.h.hkh.',
  drumsB: 'k.hhhkh.k.hhhkhh',
};
{ // 24 bars (~51 s): the tune, a bluesy variation, the tune again
  const A = SHOP.lead, ch = SHOP.chords;
  const B = phrase(ch, ['x..x..x.x.......', 'x.x.x...x..x....', '..x.x.x.x...x...'], [[2, 4, 6, 7], [7, 6, 4, 2, 3], [4, 3, 2, 0, -1]], DORIAN, 24);
  SHOP.lead = [...A, ...B, ...A]; SHOP.chords = [...ch, ...ch, ...ch]; SHOP.sev = [...SHOP.sev!, ...SHOP.sev!, ...SHOP.sev!];
}
export const SONGS = { shop: SHOP, main: MAIN, boss: BOSS, mega: MEGA, jungle: JUNGLE, ice: ICE, hell: HELL, abyss: ABYSS };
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
  // a 4-bit-ish crusher + overdrive for the growl
  let crush: Float32Array | null = null;
  const crushCurve = () => {
    if (crush) return crush;
    const n = 2048; crush = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1, d = Math.tanh(x * 3.2); crush[i] = Math.round(d * 7) / 7; }
    return crush;
  };
  /** the dubstep bass: a pulse-wave growl through a resonant low-pass whose cutoff wobbles in time, over a clean triangle sub */
  const wobble = (out: AudioNode, at: number, dur: number, f: number, cycle: number) => {
    const cx = c!;
    const g = cx.createGain(), sub = cx.createGain(), lpf = cx.createBiquadFilter(), sh = cx.createWaveShaper();
    lpf.type = 'lowpass'; lpf.Q.value = 11; sh.curve = crushCurve() as Float32Array<ArrayBuffer>;
    const o1 = cx.createOscillator(), o2 = cx.createOscillator(), o3 = cx.createOscillator();
    o1.setPeriodicWave(pulse(0.25)); o2.setPeriodicWave(pulse(0.5)); o3.type = 'triangle';
    o1.frequency.value = f * 2; o2.frequency.value = f * 2 * 1.006; o3.frequency.value = f;
    const lo = 140, hi = 2400 + Math.random() * 600;
    lpf.frequency.setValueAtTime(lo, at);
    for (let t = at; t < at + dur - 0.01; t += cycle) {
      lpf.frequency.setValueAtTime(lo, t);
      lpf.frequency.exponentialRampToValueAtTime(hi, t + cycle * 0.45);
      lpf.frequency.exponentialRampToValueAtTime(lo, t + cycle * 0.98);
    }
    const v = 0.27;
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(v, at + 0.01); g.gain.setValueAtTime(v, at + dur - 0.03); g.gain.linearRampToValueAtTime(0, at + dur);
    sub.gain.setValueAtTime(0, at); sub.gain.linearRampToValueAtTime(0.45, at + 0.01); sub.gain.setValueAtTime(0.45, at + dur - 0.03); sub.gain.linearRampToValueAtTime(0, at + dur);
    o1.connect(lpf); o2.connect(lpf); lpf.connect(sh).connect(g).connect(out); o3.connect(sub).connect(out);
    for (const o of [o1, o2, o3]) { o.start(at); o.stop(at + dur + 0.03); }
  };
  /** a bar-long noise riser: a high-pass sweeping up and getting louder */
  const riser = (out: AudioNode, at: number, dur: number) => {
    const src = c!.createBufferSource(); src.buffer = noise; src.loop = true;
    const f = c!.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2;
    f.frequency.setValueAtTime(400, at); f.frequency.exponentialRampToValueAtTime(9000, at + dur);
    const g = c!.createGain(); g.gain.setValueAtTime(0.001, at); g.gain.exponentialRampToValueAtTime(0.4, at + dur * 0.95); g.gain.linearRampToValueAtTime(0, at + dur);
    src.connect(f).connect(g).connect(out); src.start(at); src.stop(at + dur + 0.02);
  };
  const hit = (out: AudioNode, at: number, kind: 'k' | 's' | 'h' | 'c' | 'K' | 'S') => {
    if (kind === 'K') { tone(out, at, 0.32, 160, 'triangle', 1.1, 0.2); tone(out, at, 0.02, 1200, 'square', 0.25, 0.5); return; }
    if (kind === 'S') {
      // the half-time snare: a body tone, a crack and a noisy tail
      tone(out, at, 0.12, 230, 'triangle', 0.7, 0.55);
      const src = c!.createBufferSource(); src.buffer = noise; const f = c!.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2200; f.Q.value = 0.7;
      const g = c!.createGain(); g.gain.setValueAtTime(0.75, at); g.gain.exponentialRampToValueAtTime(0.001, at + 0.32);
      src.connect(f).connect(g).connect(out); src.start(at, Math.random() * 0.5); src.stop(at + 0.34);
      return;
    }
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
    if (s.swing && st % 4 === 2) at += sp * s.swing; // swung off-beats
    const [root, minor] = s.chords[bar];
    const on = (mask: string | undefined) => !mask || mask[bar] !== '0';
    // lead: a note lasts until the next note or rest
    const toks = s.lead[bar].split(/\s+/), tok = toks[st], lw = s.wave ?? 'pulse';
    if (on(s.leadMask) && tok && tok !== '.' && tok !== '-') {
      let len = 1; while (st + len < 16 && toks[st + len] === '.') len++;
      const n = midi(tok) + 12 * (s.leadOct ?? 0);
      // a triangle lead plays short and plucky (marimba); the others sustain
      if (n > 0) tone(fx ?? out, at, sp * (lw === 'triangle' ? Math.min(len, 2) : len) * 0.92, hz(n), lw === 'pulse' ? pulse(s.duty) : lw, s.leadVol ?? 0.5);
    }
    // the wobble bass (chip dubstep)
    const wl = s.wob?.[bar];
    if (wl) {
      const wt = wl.split(/\s+/), w = wt[st];
      if (w && w !== '.' && w !== '-') {
        let len = 1; while (st + len < 16 && wt[st + len] === '.') len++;
        const n = midi(w); if (n > 0) wobble(out, at, sp * len, hz(n), sp * (s.wobRate?.[bar] ?? 2));
      }
    }
    // bass (triangle, two octaves down)
    const b = s.bass[st];
    if (on(s.bassMask) && b && b !== '.') { const n = root - 12 + (b === 'O' ? 12 : b === 'F' ? 7 : b === 'T' ? (minor ? 3 : 4) : b === 'X' ? (minor ? 10 : 9) : 0); tone(out, at, sp * 0.9, hz(n), 'triangle', 0.75); }
    // arpeggio: chord tones cycling in 16ths, quiet and thin
    if (s.arp && on(s.arpMask)) { const tri = s.jazz ? [0, minor ? 3 : 4, 7, minor ? 10 : (s.sev?.[bar] ?? 11)] : [0, minor ? 3 : 4, 7, 12], n = root + 12 * (s.arpOct ?? 1) + tri[st % 4]; tone(fx ?? out, at, sp * 0.7, hz(n), pulse(0.125), s.arpVol ?? 0.16); }
    // drums (every other 8-bar section plays the busier pattern)
    const d = (s.drumBars?.[bar] ?? (s.drumsB && Math.floor(bar / 8) % 2 ? s.drumsB : s.drums))[st];
    kick = s.kick ?? 'tight';
    if (d === 'x') { hit(out, at, 'k'); hit(out, at, 'h'); }
    else if (d === 'c') { hit(out, at, 'c'); hit(out, at, 'K'); }
    else if (d === 'r') riser(out, at, sp * 16);
    else if (d === 'k' || d === 's' || d === 'h' || d === 'K' || d === 'S') hit(out, at, d);
    if (st === 0 && bar === 0 && !s.drumBars) hit(out, at, 'c');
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
