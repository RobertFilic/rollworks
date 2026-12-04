/** Level catalogue and helpers. Level files follow docs/level-format.md. */
import { LEVEL_HEIGHT } from '../core/constants';
import { hexKey, worldToHex } from '../core/hex';
import { pieceDef } from '../track/pieces';
import { simulate } from '../track/sim';
import type { Layout, LevelFile, Placement } from '../core/types';
import lw001 from './data/w0-01.json';
import lw002 from './data/w0-02.json';
import lw003 from './data/w0-03.json';
import lw101 from './data/w1-01.json';
import lw102 from './data/w1-02.json';
import lw103 from './data/w1-03.json';
import lw104 from './data/w1-04.json';
import lw105 from './data/w1-05.json';
import lw106 from './data/w1-06.json';
import lw107 from './data/w1-07.json';
import lw108 from './data/w1-08.json';
import lw109 from './data/w1-09.json';
import lw110 from './data/w1-10.json';
import lw201 from './data/w2-01.json';
import lw202 from './data/w2-02.json';
import lw203 from './data/w2-03.json';
import lw204 from './data/w2-04.json';
import lw205 from './data/w2-05.json';
import lw206 from './data/w2-06.json';
import lw207 from './data/w2-07.json';
import lw208 from './data/w2-08.json';
import lw209 from './data/w2-09.json';
import lw301 from './data/w3-01.json';
import lw302 from './data/w3-02.json';
import lw303 from './data/w3-03.json';
import lw304 from './data/w3-04.json';
import lw305 from './data/w3-05.json';
import lw306 from './data/w3-06.json';
import lw307 from './data/w3-07.json';
import lw308 from './data/w3-08.json';

/** All levels, sorted by world (chapter) then order. */
export const LEVELS: LevelFile[] = (
  [
    lw001, lw002, lw003, lw101, lw102, lw103, lw104, lw105, lw106, lw107, lw108, lw109, lw110, lw201, lw202, lw203, lw204, lw205, lw206, lw207, lw208, lw209, lw301, lw302, lw303, lw304, lw305, lw306, lw307, lw308,
  ] as unknown as LevelFile[]
).sort((a, b) => a.world - b.world || a.order - b.order);

/** Chapters, in order. World 0 is the wordless intro, then Ground, Flight and Resonance. */
export const WORLDS: { id: number; name: { en: string; sl: string } }[] = [
  { id: 0, name: { en: 'Intro', sl: 'Uvod' } },
  { id: 1, name: { en: 'Ground', sl: 'Tla' } },
  { id: 2, name: { en: 'Flight', sl: 'Let' } },
  { id: 3, name: { en: 'Resonance', sl: 'Resonanca' } },
];

/** The layout the simulation runs: the level's fixed pieces plus what the player placed. */
export function levelLayout(level: LevelFile, placed: readonly Placement[]): Layout {
  return { pieces: [...level.fixed, ...placed], terrain: level.terrain, bells: level.bells, melody: level.melody };
}

export type Stars = 0 | 1 | 2 | 3;

/**
 * 0 if the marble did not reach the goal; else 1 star for solving it, 2 for at most par + 1 tray
 * pieces, 3 for exactly par (the optimal solution). Using the hint caps the result at 2 stars.
 */
export function starsFor(level: LevelFile, reachedGoal: boolean, trayPiecesUsed: number, hintUsed = false): Stars {
  if (!reachedGoal) return 0;
  let stars: Stars = 1;
  if (trayPiecesUsed <= level.par + 1) stars = 2;
  if (trayPiecesUsed <= level.par) stars = 3;
  return hintUsed && stars === 3 ? 2 : stars;
}

/** A straight looks and plays the same turned half a circle; every other piece has six distinct turns. */
function sameTurn(type: Placement['type'], a: number, b: number): boolean {
  const n = type === 'straight' ? 3 : 6;
  return (((a - b) % n) + n) % n === 0;
}

/**
 * One solution piece the player doesn't have right yet, for the hint: same type, hex, level and rotation
 * as the returned placement is what "right" means. Prefers a piece that only needs turning, then an empty
 * target hex, then a hex that holds something else. Pure; null when every solution piece is in place.
 */
export function hintFor(level: LevelFile, placed: readonly Placement[]): Placement | null {
  let best: { rank: number; piece: Placement } | null = null;
  for (const target of level.solution) {
    const here = placed.find((p) => p.type === target.type && p.q === target.q && p.r === target.r && p.level === target.level);
    if (here && sameTurn(target.type, here.rot, target.rot)) continue;
    const occupied = placed.some((p) => p.q === target.q && p.r === target.r);
    const rank = here ? 0 : occupied ? 2 : 1;
    if (best && best.rank <= rank) continue;
    best = { rank, piece: target };
  }
  return best ? { ...best.piece } : null;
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
