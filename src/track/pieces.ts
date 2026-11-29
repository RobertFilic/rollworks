/**
 * Piece definitions, built in code (see docs/piece-spec.md).
 *
 * Every path is a dense polyline in the piece's local frame: origin at the hex
 * centre, y = 0 on the piece's base level. Ends that meet a port are horizontal
 * and point straight out through the edge midpoint, so a marble keeps its speed
 * across the seam between two pieces.
 */
import { LEVEL_HEIGHT } from '../core/constants';
import { sideMidpoint, toSide } from '../core/hex';
import type { PieceDef, PieceType, PortDef, Side, TrayPieceType, Vec3 } from '../core/types';

/** Points per path. Dense enough that the polyline reads as smooth at 120 Hz. */
const SAMPLES = 32;

const smoothstep = (t: number) => t * t * (3 - 2 * t);

const ORIGIN: Vec3 = { x: 0, y: 0, z: 0 };

/** Straight line in xz from a to b, with y eased from ya to yb (flat at both ends). */
function line(a: Vec3, b: Vec3, ya: number, yb: number): Vec3[] {
  const pts: Vec3[] = [];
  for (let i = 0; i <= SAMPLES; i++) {
    const t = i / SAMPLES;
    pts.push({
      x: a.x + (b.x - a.x) * t,
      y: ya + (yb - ya) * smoothstep(t),
      z: a.z + (b.z - a.z) * t,
    });
  }
  return pts;
}

/**
 * Circular arc between the midpoints of two sides two apart (a 60° turn), flat.
 * The arc is tangent to the radial line at each midpoint, so it enters and
 * leaves square to the edge. Its centre is where the two edges' lines meet.
 */
function arc(from: Side, to: Side): Vec3[] {
  const a = sideMidpoint(from);
  const b = sideMidpoint(to);
  // Edge lines meet beyond the side between them, at twice the apothem.
  const mid = toSide(from + 1) === toSide(to - 1) ? toSide(from + 1) : toSide(from - 1);
  const m = sideMidpoint(mid);
  const c = { x: m.x * 2, z: m.z * 2 };
  const a0 = Math.atan2(a.z - c.z, a.x - c.x);
  let a1 = Math.atan2(b.z - c.z, b.x - c.x);
  // Take the short way round.
  while (a1 - a0 > Math.PI) a1 -= 2 * Math.PI;
  while (a1 - a0 < -Math.PI) a1 += 2 * Math.PI;
  const radius = Math.hypot(a.x - c.x, a.z - c.z);
  const pts: Vec3[] = [];
  for (let i = 0; i <= SAMPLES; i++) {
    const ang = a0 + (a1 - a0) * (i / SAMPLES);
    pts.push({ x: c.x + radius * Math.cos(ang), y: 0, z: c.z + radius * Math.sin(ang) });
  }
  // Pin the ends exactly on the midpoints so seams line up to the bit.
  pts[0] = { ...a };
  pts[SAMPLES] = { ...b };
  return pts;
}

const port = (p: number) => ({ kind: 'port', port: p }) as const;

function straight(): PieceDef {
  const ports: PortDef[] = [
    { side: 0, level: 0 },
    { side: 3, level: 0 },
  ];
  return {
    type: 'straight',
    height: 1,
    ports,
    paths: [{ a: port(0), b: port(1), points: line(sideMidpoint(0), sideMidpoint(3), 0, 0) }],
  };
}

function curve(): PieceDef {
  const ports: PortDef[] = [
    { side: 0, level: 0 },
    { side: 2, level: 0 },
  ];
  return {
    type: 'curve',
    height: 1,
    ports,
    paths: [{ a: port(0), b: port(1), points: arc(0, 2) }],
  };
}

/** Enters high on side 0, leaves one level lower on side 3. */
function drop(): PieceDef {
  const ports: PortDef[] = [
    { side: 0, level: 1 },
    { side: 3, level: 0 },
  ];
  return {
    type: 'drop',
    height: 2,
    ports,
    paths: [
      { a: port(0), b: port(1), points: line(sideMidpoint(0), sideMidpoint(3), LEVEL_HEIGHT, 0) },
    ],
  };
}

/** The marble spawns at the centre, one level up, and rolls out through side 0. */
function start(): PieceDef {
  return {
    type: 'start',
    height: 2,
    ports: [{ side: 0, level: 0 }],
    paths: [{ a: { kind: 'spawn' }, b: port(0), points: line(ORIGIN, sideMidpoint(0), LEVEL_HEIGHT, 0) }],
  };
}

/** Depth of the goal cup below its rim. */
export const GOAL_CUP_DEPTH = 0.12;

/** A cup that accepts the marble from any side. */
function goal(): PieceDef {
  const sides: Side[] = [0, 1, 2, 3, 4, 5];
  return {
    type: 'goal',
    height: 1,
    ports: sides.map((side) => ({ side, level: 0 })),
    paths: sides.map((side, i) => ({
      a: port(i),
      b: { kind: 'sink' },
      points: line(sideMidpoint(side), ORIGIN, 0, -GOAL_CUP_DEPTH),
    })),
  };
}

export const PIECES: Readonly<Record<PieceType, PieceDef>> = {
  start: start(),
  goal: goal(),
  straight: straight(),
  curve: curve(),
  drop: drop(),
};

/** Tray order, as kids see it. Max 3 piece types until phase 2 passes. */
export const TRAY_PIECES: readonly TrayPieceType[] = ['straight', 'curve', 'drop'];

export function pieceDef(type: PieceType): PieceDef {
  return PIECES[type];
}

/** Arc length of a polyline. */
export function pathLength(points: readonly Vec3[]): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    len += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  }
  return len;
}
