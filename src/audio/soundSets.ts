/**
 * Sound sets: which instrument family plays the tune. Pure (no Web Audio). The tune itself (notes
 * from music.ts) never changes; a set only re-voices the melodic instruments. Effects (boom,
 * splash, bonk, aww, fanfare, ...) are shared by every set.
 */
import type { Inst } from './music';

export type SoundSetId = 'marimba' | 'glass' | 'woodblock' | 'synth' | 'bouncy' | 'bells';

export const SOUND_SET_IDS: readonly SoundSetId[] = ['marimba', 'glass', 'woodblock', 'synth', 'bouncy', 'bells'];

/** Timbre ids of the non-default sets (each is a function in instruments.ts). */
export type TimbreId = 'glassChime' | 'woodBlock' | 'padPluck' | 'jellyPluck' | 'goldBell';

const TIMBRE: Record<Exclude<SoundSetId, 'marimba'>, TimbreId> = {
  glass: 'glassChime',
  woodblock: 'woodBlock',
  synth: 'padPluck',
  bouncy: 'jellyPluck',
  bells: 'goldBell',
};

/** The instruments of the tune that a set re-voices. Everything else stays shared. */
export const TUNE_INSTS: readonly Inst[] = ['marimba', 'glide', 'fall2', 'arp', 'pluck', 'chime', 'start'];

/** Instrument id used for `inst` in a set: the shared id for effects, a timbre id for the tune. */
export function voiceFor(set: SoundSetId, inst: Inst): string {
  if (set === 'marimba' || !TUNE_INSTS.includes(inst)) return inst;
  return TIMBRE[set];
}

export function asSoundSet(v: unknown): SoundSetId | null {
  return SOUND_SET_IDS.includes(v as SoundSetId) ? (v as SoundSetId) : null;
}

/** The 3-note preview played when a marble is tapped on the shelf (C major pentatonic). */
export const PREVIEW_MIDI: readonly number[] = [72, 76, 79];
/** The little jingle of the unlock card. */
export const JINGLE_MIDI: readonly number[] = [72, 76, 79, 84];
