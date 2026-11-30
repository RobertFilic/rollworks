/**
 * Per-world atmosphere for the 'next' look: sky gradient, light colours, cloud tint and
 * the island's grass / soil / rock colours. Pure data; the scene applies it.
 */
export type Mood = 'meadow' | 'valley';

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

export const MOODS: Readonly<Record<Mood, MoodDef>> = {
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
};

/** World 1 and free build are Meadow; world 2 is the Wild Valley. */
export function moodForWorld(world: number | null | undefined): Mood {
  return world === 2 ? 'valley' : 'meadow';
}
