/**
 * Music mapping: simulation events -> notes. Pure (no Web Audio, no DOM, no randomness), so the
 * same event list always gives the identical note list and tests can check melodies headless.
 */
import { LEVEL_HEIGHT, SIM_HZ } from '../core/constants';
import type { SimEvent, SimEventKind } from '../core/types';

/** Every sound the synth can make. */
export type Inst =
  | 'start'
  | 'marimba'
  | 'glide'
  | 'fall2'
  | 'arp'
  | 'boom'
  | 'pluck'
  | 'boing'
  | 'chime'
  | 'chord'
  | 'bell'
  | 'splash'
  | 'bonk'
  | 'thud'
  | 'whistle'
  | 'aww'
  | 'fanfare';

export interface Note {
  /** Simulation tick the note belongs to (event tick plus a small musical offset). */
  tick: number;
  inst: Inst;
  /** MIDI pitch, or null for unpitched effects (splash). */
  midi: number | null;
  /** Second pitch (fall2, aww). */
  midi2?: number;
  /** Several pitches (chord, fanfare). */
  midis?: number[];
  /** Loudness 0..1. */
  vel: number;
  /** The event kind that caused it. */
  src: SimEventKind;
}

export interface Scale {
  /** MIDI note of degree 0. */
  root: number;
  /** Semitones above the root for the five degrees of one octave. */
  steps: readonly number[];
  /** Degrees of the tonic triad (the "home" chord) in this scale. */
  chord: readonly number[];
}

export const SCALES: Record<number, Scale> = {
  1: { root: 60, steps: [0, 2, 4, 7, 9], chord: [0, 2, 3] }, //  C major pentatonic: C E G
  2: { root: 62, steps: [0, 3, 5, 7, 10], chord: [0, 1, 3] }, // D minor-ish pentatonic: D F A
  3: { root: 55, steps: [0, 2, 4, 7, 9], chord: [0, 2, 3] }, //  G major pentatonic: G B D
};

export function scaleFor(world: number): Scale {
  return SCALES[world] ?? SCALES[1]!;
}

/** Scale degree (any integer, 5 per octave) to MIDI pitch. */
export function degreeToMidi(scale: Scale, degree: number): number {
  const oct = Math.floor(degree / 5);
  const idx = degree - oct * 5;
  return scale.root + oct * 12 + scale.steps[idx]!;
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** True if the MIDI pitch belongs to the scale (any octave). */
export function inScale(scale: Scale, midi: number): boolean {
  const pc = (((midi - scale.root) % 12) + 12) % 12;
  return scale.steps.includes(pc);
}

/** The melody walks the scale along the run: one small step pattern, repeated. */
export const WALK: readonly number[] = [0, 1, 2, 1, 3, 2, 1, 0];

const MAX_DEGREE = 12;

/** Height level of a marble centre (0 = ground). */
export function levelOf(y: number): number {
  return Math.max(0, Math.round((y - 0.1) / LEVEL_HEIGHT));
}

/** Pitch degree for a piece: two scale steps per level of height, plus the walk. */
export function pitchDegree(level: number, step: number): number {
  const d = 2 + 2 * level + WALK[((step % WALK.length) + WALK.length) % WALK.length]!;
  return Math.min(MAX_DEGREE, d);
}

/** Delay (ticks) before the gentle "aww" after a miss, so the effect is heard first. */
const AWW_DELAY = Math.round(0.45 * SIM_HZ);
/** Fixed arpeggio of the lift: six rising notes spaced 0.17 s apart. */
const ARP_NOTES = 6;
const ARP_GAP = Math.round(0.17 * SIM_HZ);

/**
 * Turns events into notes one at a time (live playback) or all at once. Keeps one counter: how
 * far along the run's melody we are.
 */
export class MelodyBuilder {
  private readonly scale: Scale;
  private step = 0;
  private lastLevel = 0;

  constructor(world: number) {
    this.scale = scaleFor(world);
  }

  private midi(d: number): number {
    return degreeToMidi(this.scale, d);
  }

  /** Notes caused by one event (usually zero or one, a few for chords and arpeggios). */
  push(ev: SimEvent): Note[] {
    const lvl = levelOf(ev.pos.y);
    const t = ev.tick;
    const src = ev.kind;
    const deg = (): number => pitchDegree(lvl, this.step++);
    const out: Note[] = [];
    const add = (n: Omit<Note, 'src'>): void => {
      out.push({ ...n, src });
    };
    const aww = (): void => {
      const d = pitchDegree(this.lastLevel, 0) + 3;
      add({ tick: t + AWW_DELAY, inst: 'aww', midi: this.midi(d), midi2: this.midi(d - 2), vel: 0.6 });
    };
    switch (ev.kind) {
      case 'enter-piece': {
        this.lastLevel = lvl;
        switch (ev.pieceType) {
          case 'start':
            add({ tick: t, inst: 'start', midi: this.midi(pitchDegree(lvl, 0)), vel: 0.5 });
            this.step = 1;
            break;
          case 'goal':
            break; // the goal event plays the chord
          case 'curve':
            add({ tick: t, inst: 'glide', midi: this.midi(deg()), vel: 0.7 });
            break;
          case 'drop': {
            const d = deg();
            add({ tick: t, inst: 'fall2', midi: this.midi(d + 1), midi2: this.midi(d - 1), vel: 0.7 });
            break;
          }
          case 'lift': {
            const d = deg();
            for (let i = 0; i < ARP_NOTES; i++) add({ tick: t + i * ARP_GAP, inst: 'arp', midi: this.midi(d + i), vel: 0.45 + i * 0.03 });
            break;
          }
          case 'cannon':
          case 'catcher':
          case 'trampoline':
            add({ tick: t, inst: 'marimba', midi: this.midi(deg()), vel: 0.5 });
            break;
          default:
            add({ tick: t, inst: 'marimba', midi: this.midi(deg()), vel: 0.7 });
        }
        break;
      }
      case 'take-off':
        add({ tick: t, inst: 'whistle', midi: this.midi(pitchDegree(lvl, 0) + 5), vel: 0.35 });
        break;
      case 'launch':
        add({ tick: t, inst: 'boom', midi: this.midi(-10), vel: 0.9 });
        break;
      case 'bounce':
        add({ tick: t, inst: 'boing', midi: this.midi(pitchDegree(lvl, 0) + 2), vel: 0.8 });
        break;
      case 'catch':
        add({ tick: t, inst: 'chime', midi: this.midi(pitchDegree(lvl, this.step++) + 5), vel: 0.8 });
        break;
      case 'land':
        this.lastLevel = lvl;
        add({ tick: t, inst: 'pluck', midi: this.midi(deg()), vel: 0.8 });
        break;
      case 'bell': {
        // The bell's note is a scale degree set by the level: a clear glockenspiel one octave up.
        const note = ev.bell ? ev.bell.note : pitchDegree(lvl, 0);
        add({ tick: t, inst: 'bell', midi: this.midi(note + 5), vel: 0.9 });
        break;
      }
      case 'goal': {
        const c = this.scale.chord;
        add({ tick: t, inst: 'chord', midi: null, midis: c.map((d) => this.midi(d)), vel: 0.8 });
        add({
          tick: t + Math.round(0.12 * SIM_HZ),
          inst: 'fanfare',
          midi: null,
          midis: [c[0]! + 5, c[1]! + 5, c[2]! + 5, c[0]! + 10].map((d) => this.midi(d)),
          vel: 0.8,
        });
        break;
      }
      case 'splash':
        add({ tick: t, inst: 'splash', midi: null, vel: 0.8 });
        aww();
        break;
      case 'hit-wall':
        add({ tick: t, inst: 'bonk', midi: this.midi(0), vel: 0.8 });
        aww();
        break;
      case 'fell':
        add({ tick: t, inst: 'thud', midi: null, vel: 0.7 });
        aww();
        break;
      case 'stuck':
      case 'timeout':
      case 'wrong-tune':
        aww();
        break;
    }
    return out;
  }
}

/** Every note for a finished event list (same notes the live builder produces). */
export function notesFor(events: readonly SimEvent[], world: number): Note[] {
  const b = new MelodyBuilder(world);
  const out: Note[] = [];
  for (const ev of events) out.push(...b.push(ev));
  return out.sort((a, b2) => a.tick - b2.tick);
}
