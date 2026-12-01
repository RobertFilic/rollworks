/**
 * The marble collection: six marbles unlocked by total stars. Pure data and logic (no three.js, no
 * DOM), so it is testable in node and reusable by the renderer, the shelf and the audio.
 */
import type { SoundSetId } from '../audio/soundSets';

export type MarbleId = 'cherry' | 'glass' | 'wood' | 'planet' | 'jelly' | 'gold';
export type Pattern = 'swirl' | 'stripes' | 'glass' | 'grain' | 'planet' | 'jelly' | 'gold';

/** Colours and material numbers for one look of one marble (colours are 0xRRGGBB). */
export interface LookSpec {
  pattern: Pattern;
  base: number;
  accent: number;
  /** Third colour: planet land, wood dark grain, classic dot. */
  extra: number;
  metalness: number;
  roughness: number;
  envIntensity: number;
}

/** Landing squash of the next look: strength multiplier, decay rate and wobble speed. */
export interface Wobble {
  gain: number;
  decay: number;
  freq: number;
}

export interface MarbleDef {
  id: MarbleId;
  name: { en: string; sl: string };
  /** A short line a child can understand. */
  blurb: { en: string; sl: string };
  /** Total stars needed. */
  stars: number;
  classic: LookSpec;
  next: LookSpec;
  sound: SoundSetId;
  /** Next look only: how it squashes on landing (default is the cherry's). */
  wobble?: Wobble;
  /** Seconds between sparkle puffs while rolling (smaller = more). */
  sparkleEvery?: number;
}

const look = (pattern: Pattern, base: number, accent: number, extra: number, metalness: number, roughness: number, envIntensity: number): LookSpec => ({
  pattern, base, accent, extra, metalness, roughness, envIntensity,
});

export const DEFAULT_WOBBLE: Wobble = { gain: 1, decay: 11, freq: 26 };

export const MARBLES: readonly MarbleDef[] = [
  {
    id: 'cherry',
    name: { en: 'Cherry', sl: 'Češnja' },
    blurb: { en: 'Your first marble, red as a cherry.', sl: 'Tvoja prva frnikola, rdeča kot češnja.' },
    stars: 0,
    classic: look('stripes', 0xff4d4d, 0xffffff, 0xffd23f, 0.45, 0.12, 1.1),
    next: look('swirl', 0xe20828, 0xffffff, 0xb00024, 0, 0.45, 0.9),
    sound: 'marimba',
  },
  {
    id: 'glass',
    name: { en: 'Glass', sl: 'Steklena' },
    blurb: { en: 'Clear and sparkly. Sings like tiny chimes.', sl: 'Bistra in lesketava. Poje kot zvončki.' },
    stars: 6,
    classic: look('stripes', 0x7cc4ff, 0xffffff, 0xbfe6ff, 0.3, 0.08, 1.4),
    next: look('glass', 0x2f9bff, 0xffffff, 0x9fe0ff, 0, 0.3, 2.2),
    sound: 'glass',
    sparkleEvery: 0.22,
  },
  {
    id: 'wood',
    name: { en: 'Wooden', sl: 'Lesena' },
    blurb: { en: 'Warm and knocky. Plays woodblocks.', sl: 'Topla in lesena. Zveni kot leseni bobenčki.' },
    stars: 12,
    classic: look('stripes', 0xc98a4b, 0x8f5a2b, 0xe8b878, 0, 0.6, 0.4),
    next: look('grain', 0xc98f55, 0x6e3f1c, 0xd9a366, 0, 0.42, 0.55),
    sound: 'woodblock',
  },
  {
    id: 'planet',
    name: { en: 'Planet', sl: 'Planet' },
    blurb: { en: 'A tiny world with a ring. Dreamy sounds.', sl: 'Majhen svet z obročem. Sanjavi zvoki.' },
    stars: 20,
    classic: look('stripes', 0x2f6fe0, 0x55c46a, 0xffffff, 0.1, 0.35, 0.8),
    next: look('planet', 0x1b4fbd, 0xffffff, 0x4fc16b, 0, 0.5, 0.7),
    sound: 'synth',
  },
  {
    id: 'jelly',
    name: { en: 'Jelly', sl: 'Žele' },
    blurb: { en: 'Wobbly and bouncy. Boing-boing!', sl: 'Cofotava in poskočna. Bojng-bojng!' },
    stars: 30,
    classic: look('stripes', 0x45d57f, 0xbdf7d2, 0xffffff, 0, 0.2, 1.2),
    next: look('jelly', 0x3fe07f, 0xc4ffd9, 0x1fa85a, 0, 0.12, 1.5),
    sound: 'bouncy',
    wobble: { gain: 2.1, decay: 5.5, freq: 19 },
  },
  {
    id: 'gold',
    name: { en: 'Gold', sl: 'Zlata' },
    blurb: { en: 'Shiny gold. Rings like bells.', sl: 'Sijoča zlata. Zvoni kot zvonci.' },
    stars: 45,
    classic: look('stripes', 0xffc22e, 0xfff1a6, 0xffffff, 0.9, 0.22, 1.5),
    next: look('gold', 0xffd21f, 0xfff7b0, 0xffffff, 0.92, 0.2, 1.7),
    sound: 'bells',
    sparkleEvery: 0.13,
  },
];

export const DEFAULT_MARBLE: MarbleId = 'cherry';

export function marbleById(id: string | null | undefined): MarbleDef {
  return MARBLES.find((m) => m.id === id) ?? MARBLES[0]!;
}

export function isMarbleId(v: unknown): v is MarbleId {
  return MARBLES.some((m) => m.id === v);
}

export function isUnlocked(def: MarbleDef, totalStars: number): boolean {
  return totalStars >= def.stars;
}

/** The marbles a player with `totalStars` owns, in catalogue order. */
export function unlocked(totalStars: number): MarbleDef[] {
  return MARBLES.filter((m) => isUnlocked(m, totalStars));
}

/** Marbles whose threshold was crossed going from `before` to `after` stars. */
export function newlyUnlocked(before: number, after: number): MarbleDef[] {
  return MARBLES.filter((m) => before < m.stars && after >= m.stars);
}

/** The next marble still locked (null when all are owned). */
export function nextLocked(totalStars: number): MarbleDef | null {
  return MARBLES.find((m) => !isUnlocked(m, totalStars)) ?? null;
}

// ---- selection, remembered per device ------------------------------------------------------

const KEY = 'rollworks.marble';

export interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** The remembered marble id, or null (nothing stored, unknown id, or storage blocked). */
export function loadSelected(storage: StorageLike | null = defaultStorage()): MarbleId | null {
  try {
    const v = storage?.getItem(KEY);
    return isMarbleId(v) ? v : null;
  } catch {
    return null;
  }
}

export function saveSelected(id: MarbleId, storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.setItem(KEY, id);
  } catch {
    /* ignore: the choice just won't survive a reload */
  }
}

/** The marble to play with: the remembered one if it is owned, else the cherry. */
export function resolveSelected(stored: string | null, totalStars: number): MarbleId {
  return isMarbleId(stored) && isUnlocked(marbleById(stored), totalStars) ? stored : DEFAULT_MARBLE;
}
