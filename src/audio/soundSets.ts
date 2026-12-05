/**
 * Sound sets: which instrument family plays the tune. Pure (no Web Audio). The tune itself (notes
 * from music.ts) never changes; a set only re-voices the melodic instruments. Effects (boom,
 * splash, bonk, the soft miss tone, the resolving chord, ...) are shared by every set.
 */
import type { Inst } from './music';

/** 'felt' is the default felt-piano voice (the shared 'marimba' instrument id); the rest are timbres. */
export type SoundSetId = 'felt' | 'steel' | 'obsidian' | 'porcelain' | 'brass' | 'aurora';

export const SOUND_SET_IDS: readonly SoundSetId[] = ['felt', 'steel', 'obsidian', 'porcelain', 'brass', 'aurora'];

/** Timbre ids of the non-default sets (each is a function in instruments.ts). */
export type TimbreId = 'steelTine' | 'obsidianPad' | 'porcelainBell' | 'brassBell' | 'auroraShimmer';

const TIMBRE: Record<Exclude<SoundSetId, 'felt'>, TimbreId> = {
  steel: 'steelTine',
  obsidian: 'obsidianPad',
  porcelain: 'porcelainBell',
  brass: 'brassBell',
  aurora: 'auroraShimmer',
};

/** The instruments of the tune that a set re-voices. Everything else stays shared. */
export const TUNE_INSTS: readonly Inst[] = ['marimba', 'glide', 'fall2', 'arp', 'pluck', 'chime', 'start'];

/** Instrument id used for `inst` in a set: the shared id for effects, a timbre id for the tune. */
export function voiceFor(set: SoundSetId, inst: Inst): string {
  if (set === 'felt' || !TUNE_INSTS.includes(inst)) return inst;
  return TIMBRE[set];
}

export function asSoundSet(v: unknown): SoundSetId | null {
  return SOUND_SET_IDS.includes(v as SoundSetId) ? (v as SoundSetId) : null;
}

/** The 3-note preview played when a marble is chosen (C major pentatonic). */
export const PREVIEW_MIDI: readonly number[] = [72, 76, 79];
/** The quiet phrase of the unlock card. */
export const JINGLE_MIDI: readonly number[] = [72, 76, 79, 84];
