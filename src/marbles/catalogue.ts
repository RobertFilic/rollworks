/**
 * The marble collection: six materials unlocked at shares of the stars available (10%, 25%, 40%, 60%, 80%). Pure data and logic (no three.js, no
 * DOM), so it is testable in node and reusable by the renderer, the shelf and the audio.
 */
import type { SoundSetId } from '../audio/soundSets';

export type MarbleId = 'glass' | 'steel' | 'obsidian' | 'porcelain' | 'brass' | 'aurora';
export type Pattern = 'stripes' | 'glass' | 'steel' | 'obsidian' | 'porcelain' | 'brass' | 'aurora';

/** Colours and material numbers for one look of one marble (colours are 0xRRGGBB). */
export interface LookSpec {
  pattern: Pattern;
  base: number;
  accent: number;
  /** Third colour (a core, a line, a tint). */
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
  /** One quiet line about the material. */
  blurb: { en: string; sl: string };
  /** Share of all available stars that unlocks it (0..1); see `marbleThreshold`. */
  share: number;
  classic: LookSpec;
  next: LookSpec;
  sound: SoundSetId;
  /** Next look only: how it squashes on landing (default is the glass's). */
  wobble?: Wobble;
  /** Seconds between sparkle puffs while rolling (smaller = more); absent = none. */
  sparkleEvery?: number;
}

const look = (pattern: Pattern, base: number, accent: number, extra: number, metalness: number, roughness: number, envIntensity: number): LookSpec => ({
  pattern, base, accent, extra, metalness, roughness, envIntensity,
});

/** Subtle: a marble barely squashes. */
export const DEFAULT_WOBBLE: Wobble = { gain: 0.7, decay: 12, freq: 26 };

export const MARBLES: readonly MarbleDef[] = [
  {
    id: 'glass',
    name: { en: 'Glass', sl: 'Steklo' },
    blurb: { en: 'Clear, with a thin core of colour.', sl: 'Prozorno, s tankim barvnim jedrom.' },
    share: 0,
    classic: look('stripes', 0x8fb6cf, 0xffffff, 0xbfd8e6, 0.3, 0.1, 1.2),
    next: look('glass', 0x4f93b8, 0xffffff, 0x9fd0e6, 0, 0.04, 1.6),
    sound: 'felt',
  },
  {
    id: 'steel',
    name: { en: 'Steel', sl: 'Jeklo' },
    blurb: { en: 'Brushed metal. Dry and exact.', sl: 'Brušena kovina. Suho in natančno.' },
    share: 0.1,
    classic: look('stripes', 0xaab3bc, 0xdfe5ea, 0x7f8993, 0.9, 0.3, 1.3),
    next: look('steel', 0xb7bec6, 0xe4e8ec, 0x7d8791, 1, 0.34, 1.5),
    sound: 'steel',
    wobble: { gain: 0.45, decay: 15, freq: 30 },
  },
  {
    id: 'obsidian',
    name: { en: 'Obsidian', sl: 'Obsidian' },
    blurb: { en: 'Black glass with a deep sheen.', sl: 'Črno steklo z globokim sijajem.' },
    share: 0.25,
    classic: look('stripes', 0x23262e, 0x4a5060, 0x15171c, 0.4, 0.12, 1.4),
    next: look('obsidian', 0x12141a, 0x6f7a92, 0x07080c, 0.1, 0.1, 1.0),
    sound: 'obsidian',
    wobble: { gain: 0.5, decay: 14, freq: 28 },
  },
  {
    id: 'porcelain',
    name: { en: 'Porcelain', sl: 'Porcelan' },
    blurb: { en: 'Glazed white with one blue line.', sl: 'Glazirana belina z eno modro črto.' },
    share: 0.4,
    classic: look('stripes', 0xf0eee8, 0x3f66aa, 0xffffff, 0.05, 0.25, 0.8),
    next: look('porcelain', 0xf1efe8, 0x3a62a8, 0xffffff, 0, 0.16, 0.9),
    sound: 'porcelain',
  },
  {
    id: 'brass',
    name: { en: 'Brass', sl: 'Medenina' },
    blurb: { en: 'Warm metal, softly polished.', sl: 'Topla kovina, narahlo spolirana.' },
    share: 0.6,
    classic: look('stripes', 0xc9a24f, 0xe9d089, 0x8f6a2a, 0.95, 0.26, 1.4),
    next: look('brass', 0xc79b4b, 0xeed59a, 0x8a6228, 0.96, 0.27, 1.6),
    sound: 'brass',
    wobble: { gain: 0.45, decay: 15, freq: 30 },
  },
  {
    id: 'aurora',
    name: { en: 'Aurora', sl: 'Aurora' },
    blurb: { en: 'Iridescent: it shifts with the light.', sl: 'Mavrično prelivanje, ki sledi svetlobi.' },
    share: 0.8,
    classic: look('stripes', 0xb7d3dc, 0xd7b7e3, 0xffffff, 0.5, 0.15, 1.5),
    next: look('aurora', 0x78bfd6, 0xb48ce0, 0x7fdcc0, 0.15, 0.16, 1.2),
    sound: 'aurora',
    sparkleEvery: 0.2,
  },
];

export const DEFAULT_MARBLE: MarbleId = 'glass';

export function marbleById(id: string | null | undefined): MarbleDef {
  return MARBLES.find((m) => m.id === id) ?? MARBLES[0]!;
}

export function isMarbleId(v: unknown): v is MarbleId {
  return MARBLES.some((m) => m.id === v);
}

/** Total stars a marble needs, from the stars available in all levels (never below 1 unless it is free). */
export function marbleThreshold(def: MarbleDef, maxStars: number): number {
  return def.share <= 0 ? 0 : Math.max(1, Math.round(def.share * maxStars));
}

export function isUnlocked(def: MarbleDef, totalStars: number, maxStars: number): boolean {
  return totalStars >= marbleThreshold(def, maxStars);
}

/** The marbles a player with `totalStars` owns, in catalogue order. */
export function unlocked(totalStars: number, maxStars: number): MarbleDef[] {
  return MARBLES.filter((m) => isUnlocked(m, totalStars, maxStars));
}

/** Marbles whose threshold was crossed going from `before` to `after` stars. */
export function newlyUnlocked(before: number, after: number, maxStars: number): MarbleDef[] {
  return MARBLES.filter((m) => {
    const need = marbleThreshold(m, maxStars);
    return before < need && after >= need;
  });
}

/** The next marble still locked (null when all are owned). */
export function nextLocked(totalStars: number, maxStars: number): MarbleDef | null {
  return MARBLES.find((m) => !isUnlocked(m, totalStars, maxStars)) ?? null;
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

/** The marble to play with: the remembered one if it is owned, else the glass. */
export function resolveSelected(stored: string | null, totalStars: number, maxStars: number): MarbleId {
  return isMarbleId(stored) && isUnlocked(marbleById(stored), totalStars, maxStars) ? stored : DEFAULT_MARBLE;
}
