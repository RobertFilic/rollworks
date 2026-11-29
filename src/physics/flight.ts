/**
 * Free flight and polyline helpers for the simulation. Pure TS, no Rapier in
 * phase 1 (see docs/decisions.md): a hand-written ballistic integrator plus
 * the geometry needed to land a flying marble back onto a track.
 */
import type { Vec3 } from '../core/types';

// ---------------------------------------------------------------------------
// World-space paths
// ---------------------------------------------------------------------------

/** A path polyline in world space with cumulative arc lengths precomputed. */
export interface WorldPath {
  points: readonly Vec3[];
  /** cum[i] = arc length from points[0] to points[i]. */
  cum: readonly number[];
  length: number;
}

export function buildWorldPath(points: readonly Vec3[]): WorldPath {
  const cum: number[] = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    cum.push(cum[i - 1]! + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
  }
  return { points, cum, length: cum[cum.length - 1] ?? 0 };
}

/** Index of the segment containing arc length s (clamped to a valid segment). */
export function segmentAt(path: WorldPath, s: number): number {
  const last = path.points.length - 2;
  if (last < 0) return 0;
  let lo = 0;
  let hi = last;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (path.cum[mid]! <= s) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** What the marble feels at arc length s. */
export interface PathSample {
  point: Vec3;
  /** Unit tangent in the direction of increasing s. */
  tangent: Vec3;
  /** dy/ds: positive means the path climbs as s increases. */
  slope: number;
}

export function sampleAt(path: WorldPath, s: number): PathSample {
  const i = segmentAt(path, s);
  const a = path.points[i]!;
  const b = path.points[i + 1] ?? a;
  const segLen = (path.cum[i + 1] ?? path.cum[i]!) - path.cum[i]!;
  const t = segLen > 0 ? (s - path.cum[i]!) / segLen : 0;
  const tangent: Vec3 =
    segLen > 0
      ? { x: (b.x - a.x) / segLen, y: (b.y - a.y) / segLen, z: (b.z - a.z) / segLen }
      : { x: 1, y: 0, z: 0 };
  return {
    // s beyond the ends extrapolates along the end segment; callers clamp when needed.
    point: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t },
    tangent,
    slope: tangent.y,
  };
}

// ---------------------------------------------------------------------------
// Ballistics
// ---------------------------------------------------------------------------

/** Semi-implicit Euler: update velocity first, then position with the new velocity. */
export function ballisticStep(pos: Vec3, vel: Vec3, gravity: number, dt: number): void {
  vel.y -= gravity * dt;
  pos.x += vel.x * dt;
  pos.y += vel.y * dt;
  pos.z += vel.z * dt;
}

// ---------------------------------------------------------------------------
// Catching
// ---------------------------------------------------------------------------

export interface NearestHit {
  /** Arc length of the nearest point. */
  s: number;
  /** Distance from the query point to that point. */
  dist: number;
  /** Unit tangent of the segment it lies on. */
  tangent: Vec3;
  /** Height of the nearest point above/below the query: query.y - point.y. */
  dy: number;
}

/**
 * Nearest point on a path to `p`, where the path is lifted by `lift` in y
 * (the marble's centre rides MARBLE_RADIUS above the track surface).
 */
export function nearestOnPath(path: WorldPath, p: Vec3, lift: number): NearestHit {
  let best = Infinity;
  let bestS = 0;
  let bestDy = 0;
  for (let i = 0; i + 1 < path.points.length; i++) {
    const a = path.points[i]!;
    const b = path.points[i + 1]!;
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const ez = b.z - a.z;
    const len2 = ex * ex + ey * ey + ez * ez;
    const px = p.x - a.x;
    const py = p.y - lift - a.y;
    const pz = p.z - a.z;
    let t = len2 > 0 ? (px * ex + py * ey + pz * ez) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = px - ex * t;
    const dy = py - ey * t;
    const dz = pz - ez * t;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < best) {
      best = d2;
      bestS = path.cum[i]! + t * Math.sqrt(len2);
      bestDy = dy;
    }
  }
  return { s: bestS, dist: Math.sqrt(best), tangent: sampleAt(path, bestS).tangent, dy: bestDy };
}

export interface CatchRules {
  /** Maximum distance from the (lifted) path. */
  radius: number;
  /** How far below the path a marble may be and still be caught. */
  below: number;
}

/**
 * Would a flying marble land on this path? It must be close, not coming up
 * from underneath, and not rising (kids should feel it "land").
 */
export function catchOnPath(path: WorldPath, pos: Vec3, vel: Vec3, lift: number, rules: CatchRules): NearestHit | null {
  if (vel.y > 0.5) return null;
  const hit = nearestOnPath(path, pos, lift);
  if (hit.dist > rules.radius || hit.dy < -rules.below) return null;
  return hit;
}

/** Is the marble inside a goal cup? `y0` is the cup's rim height (its base level surface). */
export function inGoalCup(pos: Vec3, centre: Vec3, radius: number, below: number, above: number): boolean {
  const dx = pos.x - centre.x;
  const dz = pos.z - centre.z;
  return dx * dx + dz * dz < radius * radius && pos.y >= centre.y - below && pos.y <= centre.y + above;
}
