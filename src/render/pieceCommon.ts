/** Constants and types shared by the classic and the 'next' piece builders. */
import type { Group } from 'three';
import { HEX_SIZE } from '../core/constants';

/** How a piece view is drawn. */
export type PieceVariant = 'solid' | 'ghost' | 'bad';

/** Top of the base plate, local y. Plate occupies [PLATE_TOP - PLATE_DEPTH, PLATE_TOP]. */
export const PLATE_TOP = -0.04;
export const PLATE_DEPTH = 0.06;
export const PLATE_BOTTOM = PLATE_TOP - PLATE_DEPTH;
export const PLATE_RADIUS = 0.92 * HEX_SIZE;

/** A built piece: add `group` to the scene, call `setSupport` for pieces above ground. */
export interface PieceView {
  readonly group: Group;
  /** Make a pillar reach down `length` world units under the base plate (0 hides it). */
  setSupport(length: number): void;
}
