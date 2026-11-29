/**
 * Flat-top axial hex math. The only place that knows how hexes map to world space.
 *
 * World frame: y is up, the board lies in the xz-plane. Side i of a hex points at
 * angle -30° + 60°·i measured as atan2(z, x). Rotating a piece by k steps adds
 * 60°·k to that angle. In three.js terms that is `object.rotation.y = rotToYaw(k)`.
 */
import { HEX_APOTHEM, HEX_SIZE, LEVEL_HEIGHT } from './constants';
import type { Hex, Rot, Side, Vec3 } from './types';

const SQRT3 = Math.sqrt(3);
const STEP = Math.PI / 3;

/** Axial offset to the neighbour across each side. */
const DIRS: readonly Hex[] = [
  { q: 1, r: -1 }, // side 0: -30°
  { q: 1, r: 0 }, //  side 1:  30°
  { q: 0, r: 1 }, //  side 2:  90°
  { q: -1, r: 1 }, // side 3: 150°
  { q: -1, r: 0 }, // side 4: 210°
  { q: 0, r: -1 }, // side 5: 270°
];

export const SIDES: readonly Side[] = [0, 1, 2, 3, 4, 5];

export function toSide(n: number): Side {
  return (((n % 6) + 6) % 6) as Side;
}

export function toRot(n: number): Rot {
  return toSide(n) as Rot;
}

export function opposite(side: Side): Side {
  return toSide(side + 3);
}

/** World side of a local side after rotating the piece by `rot`. */
export function rotateSide(side: Side, rot: Rot): Side {
  return toSide(side + rot);
}

export function neighbor(h: Hex, side: Side): Hex {
  const d = DIRS[side]!;
  return { q: h.q + d.q, r: h.r + d.r };
}

export function hexKey(h: Hex): string {
  return `${h.q},${h.r}`;
}

export function hexDistance(a: Hex, b: Hex): number {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}

/** All hexes within `radius` of the origin, in a stable order. */
export function hexesInRadius(radius: number): Hex[] {
  const out: Hex[] = [];
  for (let q = -radius; q <= radius; q++) {
    const rMin = Math.max(-radius, -q - radius);
    const rMax = Math.min(radius, -q + radius);
    for (let r = rMin; r <= rMax; r++) out.push({ q, r });
  }
  return out;
}

/** World position of a hex centre at a given level (y = top of that level's floor). */
export function hexToWorld(h: Hex, level = 0): Vec3 {
  return {
    x: HEX_SIZE * 1.5 * h.q,
    y: level * LEVEL_HEIGHT,
    z: HEX_SIZE * SQRT3 * (h.r + h.q / 2),
  };
}

/** Nearest hex to a world xz point. */
export function worldToHex(x: number, z: number): Hex {
  const qf = ((2 / 3) * x) / HEX_SIZE;
  const rf = (z / SQRT3 - x / 3) / HEX_SIZE;
  return hexRound(qf, rf);
}

function hexRound(qf: number, rf: number): Hex {
  const sf = -qf - rf;
  let q = Math.round(qf);
  let r = Math.round(rf);
  const s = Math.round(sf);
  const dq = Math.abs(q - qf);
  const dr = Math.abs(r - rf);
  const ds = Math.abs(s - sf);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  // Normalise -0 so keys and equality behave.
  return { q: q + 0, r: r + 0 };
}

/** Angle (atan2(z, x)) a side faces. */
export function sideAngle(side: Side): number {
  return -Math.PI / 6 + STEP * side;
}

/** Local offset from hex centre to the midpoint of a side's edge (y = 0). */
export function sideMidpoint(side: Side): Vec3 {
  const a = sideAngle(side);
  return { x: HEX_APOTHEM * Math.cos(a), y: 0, z: HEX_APOTHEM * Math.sin(a) };
}

/** Local offset from hex centre to corner i (corner i sits at angle 60°·i). */
export function corner(i: number): Vec3 {
  const a = STEP * i;
  return { x: HEX_SIZE * Math.cos(a), y: 0, z: HEX_SIZE * Math.sin(a) };
}

/** Rotate a local vector by `rot` steps (adds 60°·rot to its xz angle). */
export function rotateVec(v: Vec3, rot: Rot): Vec3 {
  if (rot === 0) return { x: v.x, y: v.y, z: v.z };
  const a = STEP * rot;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: v.x * c - v.z * s, y: v.y, z: v.x * s + v.z * c };
}

/** three.js Object3D.rotation.y that matches rotateVec(…, rot). */
export function rotToYaw(rot: Rot): number {
  return -STEP * rot;
}

/** Local piece point to world point for a piece at hex h, base level, rotation. */
export function localToWorld(p: Vec3, h: Hex, level: number, rot: Rot): Vec3 {
  const c = hexToWorld(h, level);
  const v = rotateVec(p, rot);
  return { x: c.x + v.x, y: c.y + v.y, z: c.z + v.z };
}
