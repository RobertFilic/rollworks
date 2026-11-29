/**
 * Extrudes a U-shaped channel along a path polyline. The path y is the channel
 * floor (the track surface the marble rolls on); the body below is solid down
 * to `plateTop`, so a sloped path reads as a solid ramp.
 */
import { BufferGeometry, Float32BufferAttribute, ShapeUtils, Vector2 } from 'three';
import type { Vec3 } from '../core/types';

export const TROUGH = {
  /** Half-width of the open channel at rim height. */
  innerHalf: 0.26,
  /** Half-width including walls. */
  outerHalf: 0.33,
  /** Radius of the rounded channel floor. */
  floorRadius: 0.34,
  /** Segments around the rounded floor. */
  floorSegments: 8,
  /** Minimum body depth below the floor. */
  minDepth: 0.05,
} as const;

interface ProfilePoint {
  u: number;
  v: number;
  /** When true, v is replaced by -depth (the solid underside follows the plate). */
  bottom: boolean;
}

function profile(): { groups: ProfilePoint[][]; loop: ProfilePoint[] } {
  const { innerHalf, outerHalf, floorRadius: R, floorSegments: N } = TROUGH;
  const thetaMax = Math.asin(innerHalf / R);
  const inner: ProfilePoint[] = [];
  for (let k = 0; k <= N; k++) {
    const th = -thetaMax + (2 * thetaMax * k) / N;
    inner.push({ u: R * Math.sin(th), v: R * (1 - Math.cos(th)), bottom: false });
  }
  const first = inner[0]!;
  const last = inner[N]!;
  const rimR: ProfilePoint = { u: outerHalf, v: last.v, bottom: false };
  const botR: ProfilePoint = { u: outerHalf, v: 0, bottom: true };
  const botL: ProfilePoint = { u: -outerHalf, v: 0, bottom: true };
  const rimL: ProfilePoint = { u: -outerHalf, v: first.v, bottom: false };
  return {
    groups: [inner, [last, rimR], [rimR, botR], [botR, botL], [botL, rimL], [rimL, first]],
    loop: [...inner, rimR, botR, botL, rimL],
  };
}

/** Horizontal unit lateral vector (to the marble's left) for each point. */
function frames(points: readonly Vec3[]): { lx: number[]; lz: number[] } {
  const lx: number[] = [];
  const lz: number[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[Math.max(i - 1, 0)]!;
    const b = points[Math.min(i + 1, points.length - 1)]!;
    let tx = b.x - a.x;
    let tz = b.z - a.z;
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    // up × tangent, with up = +y.
    lx.push(tz);
    lz.push(-tx);
  }
  return { lx, lz };
}

export function troughGeometry(points: readonly Vec3[], plateTop: number): BufferGeometry {
  const { groups, loop } = profile();
  const { lx, lz } = frames(points);
  const depth = points.map((p) => Math.max(TROUGH.minDepth, p.y - plateTop));
  const pos: number[] = [];
  const idx: number[] = [];

  const vertex = (pp: ProfilePoint, i: number): void => {
    const p = points[i]!;
    const v = pp.bottom ? -depth[i]! : pp.v;
    pos.push(p.x + lx[i]! * pp.u, p.y + v, p.z + lz[i]! * pp.u);
  };

  // Side strips: each group is its own vertex set so only the rounded floor is smooth.
  for (const g of groups) {
    const base = pos.length / 3;
    const n = g.length;
    for (let i = 0; i < points.length; i++) for (const pp of g) vertex(pp, i);
    for (let i = 0; i < points.length - 1; i++) {
      for (let k = 0; k < n - 1; k++) {
        const a = base + i * n + k;
        const b = base + (i + 1) * n + k;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }

  // End caps.
  const capAt = (i: number): void => {
    const contour = loop.map((pp) => new Vector2(pp.u, pp.bottom ? -depth[i]! : pp.v));
    const tris = ShapeUtils.triangulateShape(contour, []);
    const base = pos.length / 3;
    for (const pp of loop) vertex(pp, i);
    for (const t of tris) idx.push(base + t[0]!, base + t[1]!, base + t[2]!);
  };
  capAt(0);
  capAt(points.length - 1);

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}
