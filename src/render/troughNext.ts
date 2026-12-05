/**
 * Rounded trough for the 'next' look: the same path-following channel as trough.ts (floor on the
 * path, same inner width, so the marble rides exactly where it did), but with a smooth U profile,
 * a rounded lip on both rims and a softened foot. Vertex colours carry a little baked shading
 * (darker in the channel, lighter on the lip) so the channel reads as a groove.
 */
import { BufferGeometry, Float32BufferAttribute, ShapeUtils, Vector2 } from 'three';
import type { Vec3 } from '../core/types';
import { TROUGH } from './trough';

/** Lip: half-height of the rounded rim top above the channel wall (world units). */
const LIP_RISE = 0.014;
const FOOT = 0.03;

interface PP {
  u: number;
  v: number;
  /** v is -depth + v when set (the solid underside follows the plate). */
  bottom: boolean;
  shade: number;
}

/** Profile from the left foot over the top to the right foot (one smooth strip). */
export function troughProfile(fine = true): PP[] {
  const { innerHalf, outerHalf, floorRadius: R } = TROUGH;
  const thetaMax = Math.asin(innerHalf / R);
  const Nh = fine ? 5 : 3;
  const half: PP[] = [];
  for (let k = 0; k <= Nh; k++) {
    const th = (thetaMax * k) / Nh;
    half.push({ u: R * Math.sin(th), v: R * (1 - Math.cos(th)), bottom: false, shade: 0.84 + 0.12 * (k / Nh) });
  }
  const vi = half[Nh]!.v;
  const cu = (innerHalf + outerHalf) / 2;
  const cr = (outerHalf - innerHalf) / 2;
  const cv = vi + LIP_RISE;
  // Rounded lip: a half circle from the inner wall over the top to the outer wall.
  const CAP = fine ? 5 : 3;
  for (let k = 0; k <= CAP; k++) {
    const a = Math.PI - (Math.PI * k) / CAP;
    half.push({ u: cu + cr * Math.cos(a), v: cv + cr * Math.sin(a), bottom: false, shade: 1.04 });
  }
  half.push({ u: outerHalf, v: FOOT, bottom: true, shade: 0.9 });
  half.push({ u: outerHalf - FOOT, v: 0, bottom: true, shade: 0.8 });
  const left = half
    .slice(1)
    .reverse()
    .map((p) => ({ ...p, u: -p.u }));
  return [...left, ...half];
}

/** Douglas-Peucker: drop points within `tol` of the line between kept neighbours; ends always stay. */
export function simplifyPath(pts: readonly Vec3[], tol: number): Vec3[] {
  const keep = new Array<boolean>(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const dist = (p: Vec3, a: Vec3, c: Vec3): number => {
    const ux = c.x - a.x, uy = c.y - a.y, uz = c.z - a.z;
    const vx = p.x - a.x, vy = p.y - a.y, vz = p.z - a.z;
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    return Math.hypot(cx, cy, cz) / (Math.hypot(ux, uy, uz) || 1);
  };
  const rec = (i0: number, i1: number): void => {
    let worst = -1;
    let at = -1;
    for (let i = i0 + 1; i < i1; i++) {
      const d = dist(pts[i]!, pts[i0]!, pts[i1]!);
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (at >= 0 && worst > tol) {
      keep[at] = true;
      rec(i0, at);
      rec(at, i1);
    }
  };
  if (pts.length > 2) rec(0, pts.length - 1);
  return pts.filter((_, i) => keep[i]);
}

export function roundTroughGeometry(allPoints: readonly Vec3[], plateTop: number, fine = true): BufferGeometry {
  // Coarser on the lower tiers: curved paths carry many samples and the trough is the biggest mesh of a piece.
  const points = simplifyPath(allPoints, fine ? 0.006 : 0.02);
  const prof = troughProfile(fine);
  const depth = points.map((p) => Math.max(TROUGH.minDepth, p.y - plateTop));
  const lx: number[] = [];
  const lz: number[] = [];
  const tx: number[] = [];
  const tz: number[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[Math.max(i - 1, 0)]!;
    const b = points[Math.min(i + 1, points.length - 1)]!;
    let dx = b.x - a.x;
    let dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    tx.push(dx);
    tz.push(dz);
    lx.push(dz);
    lz.push(-dx);
  }
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const vertex = (pp: PP, i: number): void => {
    const p = points[i]!;
    const v = pp.bottom ? -depth[i]! + pp.v : pp.v;
    pos.push(p.x + lx[i]! * pp.u, p.y + v, p.z + lz[i]! * pp.u);
    col.push(pp.shade, pp.shade, pp.shade);
  };

  // Top strip (smooth around the U and along the path).
  const n = prof.length;
  for (let i = 0; i < points.length; i++) for (const pp of prof) vertex(pp, i);
  for (let i = 0; i < points.length - 1; i++) {
    for (let k = 0; k < n - 1; k++) {
      const a = i * n + k;
      const b = (i + 1) * n + k;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  // Flat underside.
  const under = (u: number): PP => ({ u, v: 0, bottom: true, shade: 0.7 });
  const ub = pos.length / 3;
  for (let i = 0; i < points.length; i++) {
    vertex(under(TROUGH.outerHalf - FOOT), i);
    vertex(under(-(TROUGH.outerHalf - FOOT)), i);
  }
  for (let i = 0; i < points.length - 1; i++) {
    const a = ub + i * 2;
    const b = ub + (i + 1) * 2;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }

  // End caps, wound to face away from the channel.
  const cap = (i: number, dir: 1 | -1): void => {
    const contour = prof.map((pp) => new Vector2(pp.u, pp.bottom ? -depth[i]! + pp.v : pp.v));
    const tris = ShapeUtils.triangulateShape(contour, []);
    const base = pos.length / 3;
    for (const pp of prof) vertex(pp, i);
    for (const t of tris) {
      const [a, b, c] = [base + t[0]!, base + t[1]!, base + t[2]!];
      // Cross product of the first two edges, projected on the path tangent.
      const ax = pos[a * 3]!, ay = pos[a * 3 + 1]!, az = pos[a * 3 + 2]!;
      const ux = pos[b * 3]! - ax, uy = pos[b * 3 + 1]! - ay, uz = pos[b * 3 + 2]! - az;
      const vx = pos[c * 3]! - ax, vy = pos[c * 3 + 1]! - ay, vz = pos[c * 3 + 2]! - az;
      const nx = uy * vz - uz * vy;
      const nz = ux * vy - uy * vx;
      const facing = (nx * tx[i]! + nz * tz[i]!) * dir;
      if (facing >= 0) idx.push(a, b, c);
      else idx.push(a, c, b);
    }
  };
  cap(0, -1);
  cap(points.length - 1, 1);

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}
