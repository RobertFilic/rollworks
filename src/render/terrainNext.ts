/**
 * Terrain geometry for the 'next' look, all with baked vertex colours and ambient occlusion:
 *  - hill: a rounded, organic mound. Wobbly earth strata, a grass lip that overhangs, a domed
 *    green top. Soft and smooth everywhere.
 *  - wall: stacked cut-stone blocks, one course per level, dark mortar between blocks and courses,
 *    a flat stone cap. Crisp and flat-shaded.
 *  - pit: a deep hex shaft with a subtle lip, fading to black.
 * Built at the origin (hex centre x = z = 0); the caller translates. Heights match rockTop().
 */
import { BufferGeometry, Color, Float32BufferAttribute } from 'three';
import { corner } from '../core/hex';
import { rockTop, TILE_TOP } from './boardMesh';

export const TILE_RADIUS = 0.95;
const SQ3_2 = Math.sqrt(3) / 2;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Ground occlusion by height: darker down at the tile level, open higher up. */
const groundAO = (y: number): number => 0.64 + 0.36 * smooth(TILE_TOP - 0.3, TILE_TOP + 0.9, y);
const hash = (n: number): number => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export const HILL = {
  // Smooth terraced stone: banded sage-grey courses, a pale soft shoulder, a matte sage top.
  earth: [0xa9b0a4, 0x9ca497, 0xb3b9ae, 0x939b8e] as const,
  soilShadow: 0x7c8478,
  lipDark: 0x8e9a86,
  lipSide: 0x9fab96,
  grass: 0xb4c0a8,
  grassCentre: 0xbfcab3,
};
export const WALL = {
  stone: [0xc9c6bc, 0xbfbcb1, 0xd1cec4, 0xb6b3a8] as const,
  mortar: 0x7f8084,
  capSide: 0xbab7ad,
  cap: 0xdedbd1,
};

/** Flat-shaded triangle soup with per-vertex colour. */
class Soup {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  private readonly c = new Color();

  vert(p: readonly number[], hex: number, f: number): void {
    this.pos.push(p[0]!, p[1]!, p[2]!);
    this.c.setHex(hex).multiplyScalar(f);
    this.col.push(this.c.r, this.c.g, this.c.b);
  }

  /** One triangle, wound so its normal faces `hint` (a direction). */
  tri(a: number[], b: number[], c: number[], hex: number, fa: number, fb: number, fc: number, hint: readonly number[]): void {
    const ux = b[0]! - a[0]!, uy = b[1]! - a[1]!, uz = b[2]! - a[2]!;
    const vx = c[0]! - a[0]!, vy = c[1]! - a[1]!, vz = c[2]! - a[2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * hint[0]! + ny * hint[1]! + nz * hint[2]! >= 0) {
      this.vert(a, hex, fa);
      this.vert(b, hex, fb);
      this.vert(c, hex, fc);
    } else {
      this.vert(a, hex, fa);
      this.vert(c, hex, fc);
      this.vert(b, hex, fb);
    }
  }

  /** Quad a-b-c-d (in order around it). */
  quad(a: number[], b: number[], c: number[], d: number[], hex: number, hint: readonly number[], shade?: (p: number[]) => number): void {
    const f = shade ?? (() => 1);
    this.tri(a, b, c, hex, f(a), f(b), f(c), hint);
    this.tri(a, c, d, hex, f(a), f(c), f(d), hint);
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

interface Row {
  /** Radius scale on the hill outline (1 = tile radius). */
  r: number;
  y: number;
  hex: number;
  /** Extra baked shade. */
  f?: number;
}

/** Polar radius of a rounded hex: blend of the exact flat-top hex and a circle. */
function hillOutline(theta: number): number {
  const sector = (((theta % (Math.PI / 3)) + Math.PI / 3) % (Math.PI / 3)) - Math.PI / 6;
  const hex = SQ3_2 / Math.cos(sector);
  return hex + (0.93 - hex) * 0.62;
}

/** A smooth hill whose grass top is at rockTop(height): pieces on it sit exactly on that. */
export function hillGeometry(height: number, segs = 40): BufferGeometry {
  const top = rockTop(height);
  const bottom = TILE_TOP - 0.3;
  const lipY = top - 0.1;
  const rows: Row[] = [];
  const body = lipY - bottom;
  const n = Math.max(2, Math.round(body / 0.3));
  for (let k = 0; k < n; k++) {
    const y0 = bottom + (body * k) / n;
    const y1 = bottom + (body * (k + 1)) / n;
    const hex = HILL.earth[(k * 2 + (k >> 1)) % HILL.earth.length]!;
    const wob = 0.012 * (k % 2 === 0 ? 1 : -1);
    rows.push({ r: 0.9 + 0.012 * k, y: y0 + 0.003, hex });
    rows.push({ r: 0.95 + wob + 0.012 * k, y: (y0 + y1) / 2, hex });
    rows.push({ r: 0.9 + 0.012 * k, y: y1 - 0.003, hex });
  }
  rows.push({ r: 0.93, y: lipY - 0.004, hex: HILL.soilShadow, f: 0.82 });
  rows.push({ r: 0.97, y: lipY, hex: HILL.lipDark });
  rows.push({ r: 1.025, y: lipY + 0.035, hex: HILL.lipSide });
  rows.push({ r: 1.035, y: top - 0.04, hex: HILL.lipSide });
  rows.push({ r: 0.99, y: top - 0.01, hex: HILL.grass });
  rows.push({ r: 0.9, y: top + 0.004, hex: HILL.grass });
  rows.push({ r: 0.55, y: top + 0.02, hex: HILL.grass });
  rows.push({ r: 0.0, y: top + 0.03, hex: HILL.grassCentre });

  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const c = new Color();
  for (const row of rows) {
    for (let a = 0; a < segs; a++) {
      const th = (a / segs) * Math.PI * 2;
      const rr = row.r * TILE_RADIUS * hillOutline(th);
      pos.push(Math.cos(th) * rr, row.y, Math.sin(th) * rr);
      c.setHex(row.hex).multiplyScalar(groundAO(row.y) * (row.f ?? 1));
      col.push(c.r, c.g, c.b);
    }
  }
  for (let j = 0; j < rows.length - 1; j++) {
    for (let a = 0; a < segs; a++) {
      const a1 = (a + 1) % segs;
      const p00 = j * segs + a;
      const p10 = j * segs + a1;
      const p01 = (j + 1) * segs + a;
      const p11 = (j + 1) * segs + a1;
      idx.push(p00, p01, p10, p10, p01, p11);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** Stone wall: `height` courses of cut blocks (one per level) under a flat cap whose top is rockTop(height). */
export function wallGeometry(height: number): BufferGeometry {
  const s = new Soup();
  const top = rockTop(height);
  const ap = TILE_RADIUS * SQ3_2 - 0.02; // block face apothem
  const coreAp = ap - 0.04;
  const rp = ap / SQ3_2;
  const rc = coreAp / SQ3_2;
  const shadeY = (p: number[]): number => groundAO(p[1]!);

  // Mortar core.
  const yBot = TILE_TOP - 0.2;
  const yTop = top - 0.06;
  for (let i = 0; i < 6; i++) {
    const a = corner(i);
    const b = corner((i + 1) % 6);
    const m = [(a.x + b.x) / 2, 0, (a.z + b.z) / 2];
    s.quad([a.x * rc, yBot, a.z * rc], [b.x * rc, yBot, b.z * rc], [b.x * rc, yTop, b.z * rc], [a.x * rc, yTop, a.z * rc], WALL.mortar, m, shadeY);
  }

  // Courses of blocks.
  for (let k = 0; k < height; k++) {
    const y0 = rockTop(k) + 0.022;
    const y1 = Math.min(rockTop(k + 1), top - 0.05) - 0.022;
    const bounds = k % 2 === 0 ? [0, 0.5, 1] : [0, 0.25, 0.75, 1];
    for (let i = 0; i < 6; i++) {
      const a = corner(i);
      const b = corner((i + 1) % 6);
      const A = [a.x * rp, 0, a.z * rp];
      const B = [b.x * rp, 0, b.z * rp];
      const len = Math.hypot(B[0]! - A[0]!, B[2]! - A[2]!);
      const t = [(B[0]! - A[0]!) / len, 0, (B[2]! - A[2]!) / len];
      const nrm = [(a.x + b.x) / 2, 0, (a.z + b.z) / 2];
      const nl = Math.hypot(nrm[0]!, nrm[2]!);
      nrm[0]! /= nl;
      nrm[2]! /= nl;
      for (let j = 0; j < bounds.length - 1; j++) {
        const first = j === 0;
        const last = j === bounds.length - 2;
        const s0 = bounds[j]! * len + (first ? 0.05 : 0.027);
        const s1 = bounds[j + 1]! * len - (last ? 0.05 : 0.027);
        const hex = WALL.stone[Math.floor(hash(k * 41 + i * 7 + j * 3 + height) * WALL.stone.length)]!;
        block(s, A, t, nrm, s0, s1, y0, y1, hex, shadeY);
      }
    }
  }

  // Flat cap: chamfered slab.
  const r1 = rp + 0.035;
  const r2 = r1 - 0.045;
  for (let i = 0; i < 6; i++) {
    const a = corner(i);
    const b = corner((i + 1) % 6);
    const m = [(a.x + b.x) / 2, 0, (a.z + b.z) / 2];
    const P = (r: number, y: number, c: { x: number; z: number }): number[] => [c.x * r, y, c.z * r];
    s.quad(P(r1, top - 0.065, a), P(r1, top - 0.065, b), P(r1, top - 0.02, b), P(r1, top - 0.02, a), WALL.capSide, m, shadeY);
    s.quad(P(r1, top - 0.02, a), P(r1, top - 0.02, b), P(r2, top, b), P(r2, top, a), WALL.capSide, [m[0]!, 1, m[2]!], () => 1.04);
    s.tri([0, top, 0], P(r2, top, a), P(r2, top, b), WALL.cap, 1.02, 1, 1, [0, 1, 0]);
  }
  return s.build();
}

/** One cut block: a flat face with chamfered edges, standing on the mortar core. */
function block(
  s: Soup,
  A: number[],
  t: number[],
  n: number[],
  s0: number,
  s1: number,
  y0: number,
  y1: number,
  hex: number,
  shadeY: (p: number[]) => number,
): void {
  const c = 0.03;
  const at = (u: number, y: number, off: number): number[] => [A[0]! + t[0]! * u + n[0]! * off, y, A[2]! + t[2]! * u + n[2]! * off];
  const B = [at(s0, y0, -0.036), at(s1, y0, -0.036), at(s1, y1, -0.036), at(s0, y1, -0.036)];
  const F = [at(s0 + c, y0 + c, 0), at(s1 - c, y0 + c, 0), at(s1 - c, y1 - c, 0), at(s0 + c, y1 - c, 0)];
  s.quad(F[0]!, F[1]!, F[2]!, F[3]!, hex, n, shadeY);
  for (let e = 0; e < 4; e++) {
    const e1 = (e + 1) % 4;
    // Chamfers catch the light on top and sides, fall dark underneath.
    const f = e === 2 ? 1.1 : e === 0 ? 0.72 : 0.92;
    const mid = [(B[e]![0]! + B[e1]![0]!) / 2, (B[e]![1]! + B[e1]![1]!) / 2, (B[e]![2]! + B[e1]![2]!) / 2];
    const fm = [(F[e]![0]! + F[e1]![0]!) / 2, (F[e]![1]! + F[e1]![1]!) / 2, (F[e]![2]! + F[e1]![2]!) / 2];
    const hint = [mid[0]! - fm[0]! + n[0]! * 0.3, mid[1]! - fm[1]!, mid[2]! - fm[2]! + n[2]! * 0.3];
    s.quad(B[e]!, B[e1]!, F[e1]!, F[e]!, hex, hint, (p) => shadeY(p) * f);
  }
}

/** A deep hex shaft seen from above: a soft lip, then walls that darken to black. Faces point inward. */
export function pitGeometry(): BufferGeometry {
  const s = new Soup();
  const rows: Array<{ r: number; y: number; hex: number }> = [
    { r: 1.0, y: TILE_TOP - 0.045, hex: 0xc9c4d6 },
    { r: 0.95, y: TILE_TOP - 0.1, hex: 0x8e89a8 },
    { r: 0.9, y: TILE_TOP - 0.22, hex: 0x4b4766 },
    { r: 0.86, y: -0.55, hex: 0x262338 },
    { r: 0.78, y: -1.0, hex: 0x121020 },
    { r: 0.7, y: -1.5, hex: 0x07060e },
  ];
  for (let j = 0; j < rows.length - 1; j++) {
    const lo = rows[j + 1]!;
    const hi = rows[j]!;
    for (let i = 0; i < 6; i++) {
      const a = corner(i);
      const b = corner((i + 1) % 6);
      const hint = [-(a.x + b.x) / 2, 0.15, -(a.z + b.z) / 2];
      const colour = (r: { hex: number }): Color => new Color(r.hex);
      // Per-row colours: vertices get their own row's tint.
      const P = (r: { r: number; y: number }, c: { x: number; z: number }): number[] => [c.x * r.r, r.y, c.z * r.r];
      const pa = P(hi, a), pb = P(hi, b), pc = P(lo, b), pd = P(lo, a);
      push(s, pa, pb, pc, hint, colour(hi), colour(hi), colour(lo));
      push(s, pa, pc, pd, hint, colour(hi), colour(lo), colour(lo));
    }
  }
  const last = rows[rows.length - 1]!;
  for (let i = 0; i < 6; i++) {
    const a = corner(i);
    const b = corner((i + 1) % 6);
    s.tri([0, last.y, 0], [a.x * last.r, last.y, a.z * last.r], [b.x * last.r, last.y, b.z * last.r], last.hex, 1, 1, 1, [0, 1, 0]);
  }
  return s.build();
}

/** Triangle with three different vertex colours, wound toward `hint`. */
function push(s: Soup, a: number[], b: number[], c: number[], hint: readonly number[], ca: Color, cb: Color, cc: Color): void {
  const ux = b[0]! - a[0]!, uy = b[1]! - a[1]!, uz = b[2]! - a[2]!;
  const vx = c[0]! - a[0]!, vy = c[1]! - a[1]!, vz = c[2]! - a[2]!;
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const flip = nx * hint[0]! + ny * hint[1]! + nz * hint[2]! < 0;
  const order: Array<[number[], Color]> = flip
    ? [
        [a, ca],
        [c, cc],
        [b, cb],
      ]
    : [
        [a, ca],
        [b, cb],
        [c, cc],
      ];
  for (const [p, col] of order) {
    s.pos.push(p[0]!, p[1]!, p[2]!);
    s.col.push(col.r, col.g, col.b);
  }
}
