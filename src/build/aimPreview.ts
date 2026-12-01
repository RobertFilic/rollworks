/**
 * Aim preview: where a cannon or trampoline will throw the marble. Pure. It samples the same
 * ballistic arc the simulation integrates (launch vectors from PieceDef, GRAVITY), so the dotted
 * path and the landing ring are exact up to the sim's integration step.
 */
import { GRAVITY, LEVEL_HEIGHT, MARBLE_RADIUS } from '../core/constants';
import { hexToWorld, localToWorld, rotateVec, worldToHex } from '../core/hex';
import type { Hex, Placement, TerrainTile, Vec3 } from '../core/types';
import { CANNON_MUZZLE, CATCHER_MOUTH, TRAMPOLINE_PAD, TRAMPOLINE_RISE, pieceDef } from '../track/pieces';

export interface Aim {
  id: string;
  type: 'cannon' | 'trampoline';
  /** Dots along the arc (marble centre), evenly spaced by length, excluding the start. */
  points: Vec3[];
  /** Centre of the landing ring: the catcher mouth plane above the landing hex. */
  landing: Vec3;
  landHex: Hex;
  /** Level a catcher must sit on to receive the marble. */
  landLevel: number;
  /** Predicted flight time (s) from the launch to the landing plane. Slow motion and the camera use it. */
  flightS: number;
  /** True when a catcher (same level) or a goal (same level or lower) is on the landing hex. */
  hit: boolean;
  /**
   * Where the arc runs into a hill or wall before it lands (marble centre), or null when the shot is
   * clear. Same rule as the simulation: inside a rock hex with the centre lower than its top + the
   * marble radius.
   */
  blockedAt: Vec3 | null;
  /** The hex that blocks the shot, or null. */
  blockedHex: Hex | null;
  /** Dots from this index on lie past the hit point (points.length when clear). */
  blockedFrom: number;
}

export const isAimable = (type: Placement['type']): type is 'cannon' | 'trampoline' => type === 'cannon' || type === 'trampoline';

/** Launch point (marble centre, local frame), launch velocity (local frame), and the landing plane height. */
function shot(type: 'cannon' | 'trampoline'): { start: Vec3; vel: Vec3; landY: number; rise: number } {
  const def = pieceDef(type);
  if (type === 'cannon') {
    return {
      start: { x: 0, y: CANNON_MUZZLE + MARBLE_RADIUS, z: 0 },
      vel: def.paths[0]!.launch!,
      landY: CATCHER_MOUTH + MARBLE_RADIUS,
      rise: 0,
    };
  }
  return {
    start: { x: 0, y: TRAMPOLINE_PAD + MARBLE_RADIUS, z: 0 },
    vel: def.bounceZone!.launch,
    landY: TRAMPOLINE_RISE * LEVEL_HEIGHT + CATCHER_MOUTH + MARBLE_RADIUS,
    rise: TRAMPOLINE_RISE,
  };
}

export function aimFor(p: Placement, all: readonly Placement[], dots = 14, terrain: readonly TerrainTile[] = []): Aim | null {
  if (!isAimable(p.type)) return null;
  const s = shot(p.type);
  const v = rotateVec(s.vel, p.rot);
  const o = localToWorld(s.start, p, p.level, p.rot);
  const baseY = hexToWorld(p, p.level).y;
  const targetY = baseY + s.landY;
  // y(t) = o.y + vy t - g t^2 / 2 = targetY, the later (descending) root.
  const disc = v.y * v.y - 2 * GRAVITY * (targetY - o.y);
  const tLand = disc < 0 ? v.y / GRAVITY : (v.y + Math.sqrt(disc)) / GRAVITY;
  const at = (t: number): Vec3 => ({ x: o.x + v.x * t, y: o.y + v.y * t - 0.5 * GRAVITY * t * t, z: o.z + v.z * t });
  const end = at(tLand);

  // Resample by arc length so the dots are evenly spaced.
  const fine = 96;
  const pts: Vec3[] = [];
  const cum: number[] = [0];
  for (let i = 0; i <= fine; i++) {
    pts.push(at((tLand * i) / fine));
    if (i > 0) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      cum.push(cum[i - 1]! + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
    }
  }
  const total = cum[fine]!;

  // First sample that is inside a rock (hill or wall) lower than its top plus the marble radius.
  let blockedAt: Vec3 | null = null;
  let blockedHex: Hex | null = null;
  let blockedCum = Infinity;
  if (terrain.length > 0) {
    const rocks = new Map<string, number>();
    for (const t of terrain) if (t.kind === 'rock') rocks.set(`${t.q},${t.r}`, Math.max(1, t.height ?? 1) * LEVEL_HEIGHT);
    for (let i = 1; i <= fine && !blockedAt; i++) {
      const pt = pts[i]!;
      const h = worldToHex(pt.x, pt.z);
      const top = rocks.get(`${h.q},${h.r}`);
      if (top !== undefined && pt.y < top + MARBLE_RADIUS) {
        blockedAt = pt;
        blockedHex = h;
        blockedCum = cum[i]!;
      }
    }
  }
  const points: Vec3[] = [];
  let blockedFrom = dots;
  let j = 0;
  for (let k = 1; k <= dots; k++) {
    // Stop short of the landing ring so dots and ring do not pile up.
    const d = (total * (k - 0.35)) / (dots + 0.15);
    while (j < fine - 1 && cum[j + 1]! < d) j++;
    const seg = cum[j + 1]! - cum[j]!;
    const f = seg > 1e-9 ? (d - cum[j]!) / seg : 0;
    const a = pts[j]!;
    const b = pts[j + 1]!;
    if (blockedFrom === dots && d >= blockedCum) blockedFrom = k - 1;
    points.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f });
  }

  const landHex = worldToHex(end.x, end.z);
  const landLevel = p.level + s.rise;
  const hit = all.some((o2) => o2.q === landHex.q && o2.r === landHex.r && ((o2.type === 'catcher' && o2.level === landLevel) || (o2.type === 'goal' && o2.level <= landLevel)));
  return { id: p.id, type: p.type, points, landing: { x: end.x, y: targetY - MARBLE_RADIUS, z: end.z }, landHex, landLevel, flightS: tLand, hit, blockedAt, blockedHex, blockedFrom };
}

/** Aim previews for every cannon and trampoline in `all`. */
export function aimsFor(all: readonly Placement[], terrain: readonly TerrainTile[] = []): Aim[] {
  const out: Aim[] = [];
  for (const p of all) {
    const a = aimFor(p, all, 14, terrain);
    if (a) out.push(a);
  }
  return out;
}
