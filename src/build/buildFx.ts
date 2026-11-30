/**
 * Pure animation curves for building feel ('next' look). No three.js: the scene applies the numbers.
 * Times are in milliseconds since the effect started.
 */

export interface Pose {
  /** Vertical offset from the resting position, world units. */
  dy: number;
  /** Horizontal scale (x and z). */
  sx: number;
  /** Vertical scale. */
  sy: number;
}

/** A piece dropping in: falls DROP_HEIGHT, squashes on impact, settles. */
export const DROP_HEIGHT = 0.6;
export const DROP_MS = 250;
const FALL_MS = 150;

export function dropPose(tMs: number, out: Pose): Pose {
  if (tMs >= DROP_MS) {
    out.dy = 0;
    out.sx = out.sy = 1;
    return out;
  }
  if (tMs < FALL_MS) {
    const k = Math.max(tMs, 0) / FALL_MS;
    out.dy = DROP_HEIGHT * (1 - k * k);
    // A little stretch while it falls.
    out.sy = 1 + 0.08 * k;
    out.sx = 1 / Math.sqrt(out.sy);
    return out;
  }
  const u = (tMs - FALL_MS) / (DROP_MS - FALL_MS);
  out.dy = 0;
  // 0.8 at touchdown, back through 1 to a small stretch, then rest (squash and stretch).
  out.sy = 1 - 0.2 * (1 - u) * Math.cos(u * Math.PI * 1.5);
  out.sx = 1 / Math.sqrt(out.sy);
  return out;
}

/** A neighbour tile's tiny bounce when a piece lands next to it. */
export const RIPPLE_DELAY_MS = 110;
export const RIPPLE_MS = 320;

export function ripplePose(tMs: number, out: Pose): Pose {
  const t = tMs - RIPPLE_DELAY_MS;
  if (t <= 0 || t >= RIPPLE_MS) {
    out.dy = 0;
    out.sx = out.sy = 1;
    return out;
  }
  const k = t / RIPPLE_MS;
  out.dy = 0.035 * Math.sin(k * Math.PI * 2) * (1 - k);
  out.sx = out.sy = 1;
  return out;
}

/** Erased piece: swells a touch, then shrinks away. */
export const POP_MS = 170;

export function popScale(tMs: number): number {
  if (tMs >= POP_MS) return 0;
  const k = Math.max(tMs, 0) / POP_MS;
  if (k < 0.3) return 1 + 0.14 * (k / 0.3);
  const j = (k - 0.3) / 0.7;
  return 1.14 * (1 - j * j);
}

/** Turning a piece: springy ease with ~10% overshoot. k in 0..1. */
export function springTurn(k: number): number {
  if (k <= 0) return 0;
  if (k >= 1) return 1;
  const c1 = 1.9;
  const c3 = c1 + 1;
  const x = k - 1;
  return 1 + c3 * x * x * x + c1 * x * x;
}
