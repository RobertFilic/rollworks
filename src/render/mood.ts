/**
 * Per-chapter atmosphere for the 'next' look: sky gradient, light colours, ground tiles and the
 * plinth's stone. Pure data; the scene applies it. Three moods:
 *  - fog   (Intro and Ground): calm bone-and-slate morning, clay ochre accent
 *  - dusk  (Flight): airy blue-to-peach dusk
 *  - night (Resonance): deep violet-teal, drifting motes of light
 */
export type Mood = 'fog' | 'dusk' | 'night';
/** Every atmosphere (kept as a separate name so call sites say what they mean). */
export type WorldMood = Mood;

export interface MoodDef {
  /** Sky gradient, top of the screen to the bottom. */
  skyTop: number;
  skyMid: number;
  skyBottom: number;
  fog: number;
  sunColor: number;
  sunIntensity: number;
  /** Sun position relative to the board centre. */
  sunPos: readonly [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  envIntensity: number;
  /** Strength of the slow light shafts in the sky (0 = none). */
  shafts: number;
  /** Where the shafts come from, in screen space (0..1, y up). */
  shaftOrigin: readonly [number, number];
  shaftColor: number;
  /** Colour of the slow motes of light; absent = none. */
  motes?: number;
  /** The three ground tiles. Different hues at near-equal lightness: players read them. */
  tiles: readonly [number, number, number];
  /** Thin gap between the tiles. */
  tileEdge: number;
  /** The chapter's accent (ring highlights, UI). */
  accent: number;
  /** The plinth: smooth faceted stone. */
  island: {
    top: number;
    side: number;
    low: number;
    groove: number;
    tip: number;
  };
}

export const MOODS: Readonly<Record<WorldMood, MoodDef>> = {
  fog: {
    skyTop: 0xb3c0ca,
    skyMid: 0xdde2e2,
    skyBottom: 0xefe9de,
    fog: 0xdde2e2,
    sunColor: 0xfff3e0,
    sunIntensity: 2.6,
    sunPos: [-8, 14, 6],
    hemiSky: 0xe6edf1,
    hemiGround: 0xdcd5c8,
    hemiIntensity: 0.68,
    envIntensity: 0.2,
    shafts: 0.5,
    shaftOrigin: [0.12, 1.12],
    shaftColor: 0xfff6e4,
    tiles: [0xe6e2d6, 0xcfdae2, 0xc4d3c3],
    tileEdge: 0x8c979e,
    accent: 0xb98a4e,
    island: { top: 0xd2d5d1, side: 0xbcc1be, low: 0x939ca1, groove: 0x7d868c, tip: 0x6e7881 },
  },
  dusk: {
    skyTop: 0x6c80a8,
    skyMid: 0xb2b9cf,
    skyBottom: 0xe9d0bc,
    fog: 0xc7c8d6,
    sunColor: 0xffdcbc,
    sunIntensity: 2.3,
    sunPos: [-11, 9, 7],
    hemiSky: 0xdfe5f3,
    hemiGround: 0xe6d3c4,
    hemiIntensity: 0.8,
    envIntensity: 0.2,
    shafts: 0.7,
    shaftOrigin: [0.1, 1.1],
    shaftColor: 0xffe7cf,
    tiles: [0xe0dadd, 0xc2d0e4, 0xd9cab9],
    tileEdge: 0x8a8ca2,
    accent: 0x5f7fae,
    island: { top: 0xcfcfd8, side: 0xb6b8c6, low: 0x8d92a8, groove: 0x7a7f98, tip: 0x676c86 },
  },
  night: {
    skyTop: 0x1e2343,
    skyMid: 0x3b4274,
    skyBottom: 0x7a7aa6,
    fog: 0x4a4f80,
    sunColor: 0xd2d9f4,
    sunIntensity: 2.0,
    sunPos: [-9, 12, 6],
    hemiSky: 0xaab3d4,
    hemiGround: 0x5a5872,
    hemiIntensity: 0.85,
    envIntensity: 0.22,
    shafts: 0.5,
    shaftOrigin: [0.18, 1.1],
    shaftColor: 0xb7c4ff,
    motes: 0xd7ddff,
    tiles: [0xb3b6c8, 0x93a7b9, 0xaaa3bd],
    tileEdge: 0x4b5078,
    accent: 0x7b6aa8,
    island: { top: 0x757aa0, side: 0x636890, low: 0x4b4f78, groove: 0x3b3f66, tip: 0x34375a },
  },
};

/**
 * Chapters to atmospheres: 0 (Intro), 1 (Ground) and free build are the calm fog; 2 (Flight) is
 * the dusk; 3 (Resonance) is the night.
 */
export function moodForWorld(world: number | null | undefined): WorldMood {
  return world === 2 ? 'dusk' : world === 3 ? 'night' : 'fog';
}

/** The ground tile colours of a mood. */
export function tilePalette(mood: WorldMood): readonly number[] {
  return MOODS[mood].tiles;
}
