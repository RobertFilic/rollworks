/**
 * Ray -> hex picking, pure math. The camera is orthographic, so the hex under
 * the pointer depends on the height of the surface being pointed at: we test
 * the top surfaces of existing stacks (highest first), then the ground.
 */
import { LEVEL_HEIGHT } from '../core/constants';
import { hexDistance, hexesInRadius, hexKey, worldToHex } from '../core/hex';
import type { Hex, Vec3 } from '../core/types';
import type { Board } from '../track/board';
import { pieceDef } from '../track/pieces';

/** How far a trough rim rises above its piece's top level surface. */
export const RIM_HEIGHT = 0.14;

/** World y of the surface you'd touch on a piece with base `level` and `height`. */
export function stackTopY(level: number, height: number): number {
  return (level + height - 1) * LEVEL_HEIGHT + RIM_HEIGHT;
}

/** Ground tile top (matches the board mesh) and the top surface of a rock `height` levels tall. */
export const GROUND_TOP = -0.1;
export const rockTopY = (height: number): number => height * LEVEL_HEIGHT + GROUND_TOP;

/** Where a ray crosses the horizontal plane y = `y`, or null if parallel/behind. */
export function rayAtHeight(origin: Vec3, dir: Vec3, y: number): Vec3 | null {
  if (Math.abs(dir.y) < 1e-9) return null;
  const t = (y - origin.y) / dir.y;
  if (t < 0) return null;
  return { x: origin.x + dir.x * t, y, z: origin.z + dir.z * t };
}

/** The hex under a pointer ray, or null if it misses the board. */
export function pickHex(origin: Vec3, dir: Vec3, board: Board, radius: number): Hex | null {
  // Top surface height of each occupied hex.
  const tops = new Map<string, number>();
  for (const p of board.pieces) {
    const y = stackTopY(p.level, pieceDef(p.type).height);
    const k = hexKey(p);
    if ((tops.get(k) ?? -Infinity) < y) tops.set(k, y);
  }
  // Hilltops and wall tops are surfaces too.
  for (const h of hexesInRadius(radius)) {
    const t = board.terrainAt(h);
    if (t?.kind !== 'rock') continue;
    const y = rockTopY(Math.max(1, t.height ?? 1));
    const k = hexKey(h);
    if ((tops.get(k) ?? -Infinity) < y) tops.set(k, y);
  }
  const planes = [...new Set(tops.values())].sort((a, b) => b - a);
  for (const y of planes) {
    const p = rayAtHeight(origin, dir, y);
    if (!p) continue;
    const h = worldToHex(p.x, p.z);
    const top = tops.get(hexKey(h));
    if (top !== undefined && Math.abs(top - y) < 1e-6 && hexDistance(h, { q: 0, r: 0 }) <= radius) return h;
  }
  const g = rayAtHeight(origin, dir, 0);
  if (!g) return null;
  const h = worldToHex(g.x, g.z);
  return hexDistance(h, { q: 0, r: 0 }) <= radius ? h : null;
}
