/**
 * Per-world atmosphere for the 'next' look: sky gradient, light colours, cloud tint and
 * the island's grass / soil / rock colours. Pure data; the scene applies it.
 */
/** Moods the board and scenery know (their palettes). */
export type Mood = 'meadow' | 'valley';
/** Every atmosphere: the board and scenery palettes plus the World 3 music dusk (see `paletteMood`). */
export type WorldMood = Mood | 'music';

/** The board / scenery palette a world mood uses (the music dusk reuses the meadow's). */
export function paletteMood(m: WorldMood): Mood {
  return m === 'music' ? 'meadow' : m;
}

export interface MoodDef {
  /** Sky gradient, top of the screen to the bottom (warm horizon last). */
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
  cloud: number;
  cloudShade: number;
  /** Colour of the drifting music notes among the clouds; absent = no notes. */
  notes?: number;
  island: {
    grassTop: number;
    grassSide: number;
    soil: number;
    soilDark: number;
    rockA: number;
    rockB: number;
    rockC: number;
  };
}

export const MOODS: Readonly<Record<WorldMood, MoodDef>> = {
  // World 1: bright morning.
  meadow: {
    skyTop: 0x62b0f0,
    skyMid: 0xb4ddf9,
    skyBottom: 0xfde9c4,
    fog: 0xd2e8f6,
    sunColor: 0xfff0d4,
    sunIntensity: 2.7,
    sunPos: [-8, 14, 6],
    hemiSky: 0xe2f1ff,
    hemiGround: 0xf4e4c6,
    hemiIntensity: 0.95,
    envIntensity: 0.18,
    cloud: 0xffffff,
    cloudShade: 0xd3e2f3,
    island: {
      grassTop: 0x8fdc72,
      grassSide: 0x62b84f,
      soil: 0xa97449,
      soilDark: 0x6e4630,
      rockA: 0xd2b080,
      rockB: 0xa39aa4,
      rockC: 0x78748f,
    },
  },
  // World 2: warm late afternoon.
  valley: {
    skyTop: 0x7e9fdc,
    skyMid: 0xf6c3a0,
    skyBottom: 0xffd98f,
    fog: 0xf4cfa9,
    sunColor: 0xffdcae,
    sunIntensity: 2.8,
    sunPos: [-11, 10, 7],
    hemiSky: 0xfff0e0,
    hemiGround: 0xf0d2bc,
    hemiIntensity: 0.9,
    envIntensity: 0.18,
    cloud: 0xfff6ec,
    cloudShade: 0xf6cdb8,
    island: {
      grassTop: 0xb4d062,
      grassSide: 0x8aab48,
      soil: 0xb06a40,
      soilDark: 0x7a4630,
      rockA: 0xdaa47c,
      rockB: 0xb27f7a,
      rockC: 0x86627c,
    },
  },
  // World 3: music dusk. Lavender-to-pink sky, warm gold key light, cooler lavender fill, drifting notes.
  music: {
    skyTop: 0x8f86dc,
    skyMid: 0xe7a6dc,
    skyBottom: 0xffd9c2,
    fog: 0xe8c6e6,
    sunColor: 0xffe4ac,
    sunIntensity: 2.7,
    sunPos: [-9, 12, 6],
    hemiSky: 0xcfe0ff,
    hemiGround: 0xf2dcea,
    hemiIntensity: 0.95,
    envIntensity: 0.18,
    cloud: 0xfff2fa,
    cloudShade: 0xe2b4e0,
    notes: 0xfff0b8,
    island: {
      grassTop: 0x8fdc88,
      grassSide: 0x62b86a,
      soil: 0x9a6a5e,
      soilDark: 0x68424c,
      rockA: 0xd8b6c0,
      rockB: 0xa59ab4,
      rockC: 0x7a72a0,
    },
  },
};

/** World 1 and free build are Meadow; world 2 is the Wild Valley; world 3 is the music dusk. */
export function moodForWorld(world: number | null | undefined): WorldMood {
  return world === 2 ? 'valley' : world === 3 ? 'music' : 'meadow';
}
