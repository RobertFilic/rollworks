/**
 * Piece definitions, built in code (see docs/piece-spec.md).
 *
 * Every path is a dense polyline in the piece's local frame: origin at the hex
 * centre, y = 0 on the piece's base level. Ends that meet a port are horizontal
 * and point straight out through the edge midpoint, so a marble keeps its speed
 * across the seam between two pieces.
 */
import { GRAVITY, HEX_SIZE, LEVEL_HEIGHT, MARBLE_RADIUS } from '../core/constants';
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

/** Join polylines end to start, dropping the duplicated joint points (no zero-length segments). */
function join(...parts: Vec3[][]): Vec3[] {
  const out: Vec3[] = [];
  for (const part of parts) {
    for (const p of part) {
      const last = out[out.length - 1];
      if (last && Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z) < 1e-9) continue;
      out.push(p);
    }
  }
  return out;
}

/** Lift speed, world units / s. Slow enough to watch, fast enough not to bore. */
export const LIFT_SPEED = 1.4;

/** How many levels a lift raises the marble. */
export const LIFT_RISE = 2;

/**
 * Lift: the marble rolls in on side 3 at the base, is carried straight up the
 * centre at a steady speed, and rolls out on side 0, LIFT_RISE levels higher.
 * Powered: gravity doesn't apply inside it.
 */
function lift(): PieceDef {
  const top = LIFT_RISE * LEVEL_HEIGHT;
  const up: Vec3[] = [];
  for (let i = 0; i <= SAMPLES; i++) up.push({ x: 0, y: (top * i) / SAMPLES, z: 0 });
  return {
    type: 'lift',
    height: LIFT_RISE + 1,
    ports: [
      { side: 3, level: 0 },
      { side: 0, level: LIFT_RISE },
    ],
    paths: [
      {
        a: port(0),
        b: port(1),
        points: join(line(sideMidpoint(3), ORIGIN, 0, 0), up, line(ORIGIN, sideMidpoint(0), top, top)),
        powered: LIFT_SPEED,
      },
    ],
  };
}

/** Cannon muzzle height above the piece base (local y of the launch point). */
export const CANNON_MUZZLE = 0.15;

/** Hexes the cannon throws: it lands on the 3rd hex ahead, clearing the 2 in between. */
export const CANNON_RANGE_HEXES = 3;

/**
 * Flight time from muzzle to catcher mouth, seconds. Sets the arc height:
 * with 1.25 s the marble clears walls up to 2 levels above the cannon's base
 * over BOTH hexes it flies across (including their near and far edges), and
 * crashes into walls 3 or more levels tall. Peak ≈ 1.9 above the muzzle.
 * Tests in tests/sim.test.ts pin this rule.
 */
const CANNON_FLIGHT_TIME = 1.25;

/** Speed of the cannon's powered feed ramp: any marble, however slow, reaches the muzzle. */
export const CANNON_FEED_SPEED = 1.8;

/** Catcher mouth height above its base (local y). */
export const CATCHER_MOUTH = 0.35;

/**
 * Horizontal speed so that a marble fired from the muzzle comes down through a
 * catcher's mouth on the same base level, CANNON_RANGE_HEXES hexes ahead.
 */
function cannonLaunch(): Vec3 {
  const range = CANNON_RANGE_HEXES * Math.sqrt(3) * HEX_SIZE;
  // Marble centre rises from muzzle+R and must come down to mouth+R: dy = mouth - muzzle.
  const dy = CATCHER_MOUTH - CANNON_MUZZLE;
  const t = CANNON_FLIGHT_TIME;
  // dy = vy t - g t² / 2  =>  vy = (dy + g t² / 2) / t.
  const vy = (dy + (GRAVITY * t * t) / 2) / t;
  const vh = range / t;
  const a = -Math.PI / 6; // side 0 direction
  return { x: vh * Math.cos(a), y: vy, z: vh * Math.sin(a) };
}

/**
 * Cannon: the marble rolls in on side 3, is fed up a short powered ramp to the
 * muzzle at the centre, and is fired out over side 0 in a fixed arc (see cannonLaunch).
 */
function cannon(): PieceDef {
  return {
    type: 'cannon',
    height: 1,
    ports: [{ side: 3, level: 0 }],
    paths: [
      {
        a: port(0),
        b: { kind: 'launch' },
        points: line(sideMidpoint(3), ORIGIN, 0, CANNON_MUZZLE),
        powered: CANNON_FEED_SPEED,
        launch: cannonLaunch(),
      },
    ],
  };
}

/** Catcher funnel mouth radius (horizontal). Generous: kids aim by placement, not precision. */
export const CATCHER_RADIUS = 0.7;

/**
 * Catcher: a funnel that catches a marble coming down through its mouth and
 * rolls it out on side 0. The marble leaves at cruise speed.
 */
function catcher(): PieceDef {
  return {
    type: 'catcher',
    height: 1,
    ports: [{ side: 0, level: 0 }],
    paths: [{ a: { kind: 'catch' }, b: port(0), points: line(ORIGIN, sideMidpoint(0), 0.12, 0) }],
    catchZone: { centre: { x: 0, y: CATCHER_MOUTH, z: 0 }, radius: CATCHER_RADIUS, path: 0 },
  };
}

// Keep the marble radius in view for anyone tuning the catcher: the marble's
// centre crosses the mouth plane at CATCHER_MOUTH + MARBLE_RADIUS.
export const CATCHER_CAPTURE_Y = CATCHER_MOUTH + MARBLE_RADIUS;

/** Trampoline pad height above its base (local y). */
export const TRAMPOLINE_PAD = 0.15;

/** Hexes a trampoline throws the marble: it lands on the 2nd hex ahead. */
export const TRAMPOLINE_RANGE_HEXES = 2;

/** Levels higher than the trampoline's base the marble lands (into a catcher's mouth). */
export const TRAMPOLINE_RISE = 1;

/** Trampoline pad radius (horizontal). As generous as the catcher. */
export const TRAMPOLINE_RADIUS = 0.7;

/** Flight time from pad to the catcher mouth, seconds. Peak ≈ 1.7 above the pad. */
const TRAMPOLINE_FLIGHT_TIME = 1.1;

/**
 * Bounce velocity: from the pad, the marble comes down through the mouth of a
 * catcher TRAMPOLINE_RISE levels higher, TRAMPOLINE_RANGE_HEXES hexes ahead (side 0).
 */
function trampolineLaunch(): Vec3 {
  const range = TRAMPOLINE_RANGE_HEXES * Math.sqrt(3) * HEX_SIZE;
  const dy = TRAMPOLINE_RISE * LEVEL_HEIGHT + CATCHER_MOUTH - TRAMPOLINE_PAD;
  const t = TRAMPOLINE_FLIGHT_TIME;
  const vy = (dy + (GRAVITY * t * t) / 2) / t;
  const vh = range / t;
  const a = -Math.PI / 6; // side 0 direction
  return { x: vh * Math.cos(a), y: vy, z: vh * Math.sin(a) };
}

/**
 * Trampoline: no track. A marble that falls onto the pad is thrown up along the
 * pad's arrow (side 0), landing 2 hexes ahead and 1 level higher. Predictable on
 * purpose: kids aim by placement, the same way as with the cannon.
 */
function trampoline(): PieceDef {
  return {
    type: 'trampoline',
    height: 1,
    ports: [],
    paths: [],
    bounceZone: { centre: { x: 0, y: TRAMPOLINE_PAD, z: 0 }, radius: TRAMPOLINE_RADIUS, launch: trampolineLaunch() },
  };
}

export const PIECES: Readonly<Record<PieceType, PieceDef>> = {
  start: start(),
  goal: goal(),
  straight: straight(),
  curve: curve(),
  drop: drop(),
  lift: lift(),
  cannon: cannon(),
  catcher: catcher(),
  trampoline: trampoline(),
};

/** Tray order, as kids see it. World 1 uses the first three; world 2 adds the machines. */
export const TRAY_PIECES: readonly TrayPieceType[] = [
  'straight',
  'curve',
  'drop',
  'lift',
  'cannon',
  'catcher',
  'trampoline',
];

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
