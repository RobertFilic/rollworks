/** Level catalogue and helpers. Level files follow docs/level-format.md. */
import type { Layout, LevelFile, Placement } from '../core/types';
import w101 from './data/w1-01.json';
import w102 from './data/w1-02.json';
import w103 from './data/w1-03.json';
import w104 from './data/w1-04.json';
import w105 from './data/w1-05.json';
import w106 from './data/w1-06.json';
import w107 from './data/w1-07.json';
import w108 from './data/w1-08.json';

/** All levels, sorted by world then order. */
export const LEVELS: LevelFile[] = (
  [w101, w102, w103, w104, w105, w106, w107, w108] as unknown as LevelFile[]
).sort((a, b) => a.world - b.world || a.order - b.order);

/** The layout the simulation runs: the level's fixed pieces plus what the player placed. */
export function levelLayout(level: LevelFile, placed: readonly Placement[]): Layout {
  return { pieces: [...level.fixed, ...placed] };
}

/** 0 if the marble did not reach the goal; else 3 for ≤ par pieces, 2 for ≤ par + 1, otherwise 1. */
export function starsFor(level: LevelFile, reachedGoal: boolean, trayPiecesUsed: number): 0 | 1 | 2 | 3 {
  if (!reachedGoal) return 0;
  if (trayPiecesUsed <= level.par) return 3;
  if (trayPiecesUsed <= level.par + 1) return 2;
  return 1;
}
