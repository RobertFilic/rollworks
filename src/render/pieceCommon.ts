/** Constants and types shared by the classic and the 'next' piece builders. */
import type { Group, Object3D } from 'three';
import { HEX_SIZE } from '../core/constants';

/** How a piece view is drawn. */
export type PieceVariant = 'solid' | 'ghost' | 'bad';

/** Top of the base plate, local y. Plate occupies [PLATE_TOP - PLATE_DEPTH, PLATE_TOP]. */
export const PLATE_TOP = -0.04;
export const PLATE_DEPTH = 0.06;
export const PLATE_BOTTOM = PLATE_TOP - PLATE_DEPTH;
export const PLATE_RADIUS = 0.92 * HEX_SIZE;

/** Moving parts of a machine ('next' look), so events can animate them. */
export interface PieceParts {
  /** Cannon barrel group (tilted to the launch angle; recoils along its own axis). */
  barrel?: Object3D;
  /** Trampoline pad, its arrow and outline: moved together. */
  pad?: Object3D[];
  /** Lift spirals (turn around y). */
  spirals?: Object3D[];
  /** Catcher rim (pulses on a catch). */
  rim?: Object3D;
}

/** A built piece: add `group` to the scene, call `setSupport` for pieces above ground. */
export interface PieceView {
  readonly group: Group;
  /** Make a pillar reach down `length` world units under the base plate (0 hides it). */
  setSupport(length: number): void;
  /** Animatable parts ('next' look machines only). */
  readonly parts?: PieceParts;
}
