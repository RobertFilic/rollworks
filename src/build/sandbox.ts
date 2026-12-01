/**
 * Phase-1 sandbox: a radius-4 board with a fixed start and goal on opposite
 * sides. Phase 2 swaps this for `levelSetup(level)`.
 *
 * The start sits one level up at (-3, 1) and exits through side 0 toward the
 * centre, so a drop (or a ramp of drops) is the natural first piece. The goal
 * is its mirror image at ground level.
 */
import type { LevelFile, Placement, TerrainTile } from '../core/types';
import type { BoardSetup } from './buildState';

export const SANDBOX_RADIUS = 4;

const START: Placement = { id: 'start', type: 'start', q: -3, r: 1, level: 1, rot: 0 };
const GOAL: Placement = { id: 'goal', type: 'goal', q: 3, r: -1, level: 0, rot: 0 };

/**
 * A little scenery so kids can try the machines: a pond, a gap and a hill, all
 * off the straight line between start and goal.
 */
const SANDBOX_TERRAIN: readonly TerrainTile[] = [
  { q: 1, r: 1, kind: 'water' },
  { q: 0, r: 2, kind: 'water' },
  { q: 2, r: -3, kind: 'void' },
  { q: -1, r: -1, kind: 'rock', height: 2 },
  { q: -2, r: 3, kind: 'rock', height: 1, style: 'wall' },
  { q: -1, r: 3, kind: 'rock', height: 2, style: 'wall' },
  { q: 0, r: 3, kind: 'rock', height: 3, style: 'wall' },
  { q: 1, r: 3, kind: 'rock', height: 4, style: 'wall' },
];

export const SANDBOX: BoardSetup = { radius: SANDBOX_RADIUS, fixed: [START, GOAL], terrain: SANDBOX_TERRAIN };

/** Board setup for a level file (phase 2). */
export function levelSetup(level: LevelFile): BoardSetup {
  return {
    radius: level.radius,
    fixed: level.fixed,
    tray: level.tray,
    terrain: level.terrain,
    bells: level.bells,
    melody: level.melody,
  };
}
