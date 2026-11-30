/** Level catalogue and helpers. Level files follow docs/level-format.md. */
import { LEVEL_HEIGHT } from '../core/constants';
import { hexKey, worldToHex } from '../core/hex';
import { pieceDef } from '../track/pieces';
import { simulate } from '../track/sim';
import type { Layout, LevelFile, Placement } from '../core/types';
import w101 from './data/w1-01.json';
import w102 from './data/w1-02.json';
import w103 from './data/w1-03.json';
import w104 from './data/w1-04.json';
import w105 from './data/w1-05.json';
import w106 from './data/w1-06.json';
import w107 from './data/w1-07.json';
import w108 from './data/w1-08.json';
import w201 from './data/w2-01.json';
import w202 from './data/w2-02.json';
import w203 from './data/w2-03.json';
import w204 from './data/w2-04.json';
import w205 from './data/w2-05.json';
import w206 from './data/w2-06.json';
import w207 from './data/w2-07.json';
import w208 from './data/w2-08.json';
import w209 from './data/w2-09.json';
import w210 from './data/w2-10.json';
import w301 from './data/w3-01.json';
import w302 from './data/w3-02.json';
import w303 from './data/w3-03.json';
import w304 from './data/w3-04.json';
import w305 from './data/w3-05.json';

/** All levels, sorted by world then order. */
export const LEVELS: LevelFile[] = (
  [
    w101, w102, w103, w104, w105, w106, w107, w108,
    w201, w202, w203, w204, w205, w206, w207, w208, w209, w210,
    w301, w302, w303, w304, w305,
  ] as unknown as LevelFile[]
).sort((a, b) => a.world - b.world || a.order - b.order);

/** World names, in order. */
export const WORLDS: { id: number; name: { en: string; sl: string } }[] = [
  { id: 1, name: { en: 'Meadow', sl: 'Travnik' } },
  { id: 2, name: { en: 'Wild Valley', sl: 'Divja dolina' } },
  { id: 3, name: { en: 'Music Hills', sl: 'Glasbeni griči' } },
];

/** The layout the simulation runs: the level's fixed pieces plus what the player placed. */
export function levelLayout(level: LevelFile, placed: readonly Placement[]): Layout {
  return { pieces: [...level.fixed, ...placed], terrain: level.terrain, bells: level.bells, melody: level.melody };
}

/** 0 if the marble did not reach the goal; else 3 for ≤ par pieces, 2 for ≤ par + 1, otherwise 1. */
export function starsFor(level: LevelFile, reachedGoal: boolean, trayPiecesUsed: number): 0 | 1 | 2 | 3 {
  if (!reachedGoal) return 0;
  if (trayPiecesUsed <= level.par) return 3;
  if (trayPiecesUsed <= level.par + 1) return 2;
  return 1;
}

/**
 * For each bell of a level, the top of everything that can stand on its hex (hill height or the
 * tallest fixed/solution piece), in levels. The renderer hangs the bell above this.
 */
export function bellTopLevels(level: LevelFile): number[] {
  const top = new Map<string, number>();
  const raise = (q: number, r: number, v: number) => {
    const k = `${q},${r}`;
    if (v > (top.get(k) ?? 0)) top.set(k, v);
  };
  for (const t of level.terrain ?? []) if (t.kind === 'rock') raise(t.q, t.r, t.height ?? 1);
  for (const p of [...level.fixed, ...level.solution]) raise(p.q, p.r, p.level + pieceDef(p.type).height);
  return (level.bells ?? []).map((b) => top.get(`${b.q},${b.r}`) ?? 0);
}

/**
 * World height of each bell's rim (the bottom edge), so it hangs clear of everything that can
 * stand on its hex and clear of the marble when it flies through: the tallest of the hill and the
 * solution's pieces there (+ a margin), or the highest the solution's marble gets inside that hex
 * (+ a margin). Pass to `GameScene.setBells`.
 */
export function bellRimHeights(level: LevelFile): number[] {
  const bells = level.bells ?? [];
  const tops = bellTopLevels(level);
  const rims = tops.map((t) => t * LEVEL_HEIGHT + 0.55);
  if (bells.length === 0) return rims;
  const r = simulate(levelLayout(level, level.solution), { radius: level.radius });
  const index = new Map(bells.map((b, i) => [hexKey(b), i] as const));
  for (const p of r.trail) {
    const i = index.get(hexKey(worldToHex(p.x, p.z)));
    if (i !== undefined) rims[i] = Math.max(rims[i]!, p.y + 0.34);
  }
  return rims;
}
