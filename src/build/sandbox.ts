/**
 * Phase-1 sandbox: a radius-4 board with a fixed start and goal on opposite
 * sides. Phase 2 swaps this for `levelSetup(level)`.
 *
 * The start sits one level up at (-3, 1) and exits through side 0 toward the
 * centre, so a drop (or a ramp of drops) is the natural first piece. The goal
 * is its mirror image at ground level.
 */
import type { LevelFile, Placement } from '../core/types';
import type { BoardSetup } from './buildState';

export const SANDBOX_RADIUS = 4;

const START: Placement = { id: 'start', type: 'start', q: -3, r: 1, level: 1, rot: 0 };
const GOAL: Placement = { id: 'goal', type: 'goal', q: 3, r: -1, level: 0, rot: 0 };

export const SANDBOX: BoardSetup = { radius: SANDBOX_RADIUS, fixed: [START, GOAL] };

/** Board setup for a level file (phase 2). */
export function levelSetup(level: LevelFile): BoardSetup {
  return { radius: level.radius, fixed: level.fixed, tray: level.tray };
}
