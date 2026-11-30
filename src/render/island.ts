/**
 * The floating island under the board ('next' look): a rounded grassy rim hugging the outer hexes,
 * soil and rock strata down the sides, a tapering underside, and a soft blob shadow far below.
 * Built once per board as one flat-shaded vertex-coloured mesh (plus one shadow plane).
 */
import {
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
} from 'three';
import { corner, hexesInRadius, hexToWorld } from '../core/hex';
import type { MoodDef } from './mood';

type P2 = readonly [number, number];

/** Deterministic hash in [0, 1). The island is "random" but identical every time. */
export function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

const key = (x: number, z: number): string => `${Math.round(x * 100)},${Math.round(z * 100)}`;

/**
 * Outline of the hex patch of `radius`: the edges that belong to exactly one tile, chained into a
 * loop. Counter-clockwise in the (x, z) plane. Tiles use the base-slab radius 1.0.
 */
export function boardOutline(radius: number): P2[] {
  const next = new Map<string, { a: P2; b: P2 }>();
  const count = new Map<string, number>();
  const edges: Array<{ a: P2; b: P2; id: string; rid: string }> = [];
  for (const h of hexesInRadius(radius)) {
    const c = hexToWorld(h);
    for (let i = 0; i < 6; i++) {
      const p = corner(i);
      const q = corner((i + 1) % 6);
      const a: P2 = [c.x + p.x, c.z + p.z];
      const b: P2 = [c.x + q.x, c.z + q.z];
      const id = `${key(...a)}>${key(...b)}`;
      const rid = `${key(...b)}>${key(...a)}`;
      edges.push({ a, b, id, rid });
      count.set(id, (count.get(id) ?? 0) + 1);
    }
  }
  for (const e of edges) {
    // An edge shared with a neighbour appears once in each direction.
    if (count.has(e.rid)) continue;
    next.set(key(...e.a), { a: e.a, b: e.b });
  }
  const first = next.values().next().value;
  if (!first) return [];
  const out: P2[] = [];
  let cur = first;
  for (let guard = 0; guard < next.size + 2; guard++) {
    out.push(cur.a);
    const n = next.get(key(...cur.b));
    if (!n || n === first) break;
    cur = n;
  }
  return out;
}

/** Offset a CCW polygon outward by `o` (mitred, clamped) and round it with `iters` Chaikin passes. */
export function offsetRing(poly: readonly P2[], o: number, smooth: boolean): P2[] {
  const n = poly.length;
  const moved: P2[] = [];
  for (let i = 0; i < n; i++) {
    const p = poly[(i + n - 1) % n]!;
    const c = poly[i]!;
    const q = poly[(i + 1) % n]!;
    const n1 = norm(c[1] - p[1], -(c[0] - p[0]));
    const n2 = norm(q[1] - c[1], -(q[0] - c[0]));
    let bx = n1[0] + n2[0];
    let bz = n1[1] + n2[1];
    const bl = Math.hypot(bx, bz) || 1;
    bx /= bl;
    bz /= bl;
    const cos = Math.max(0.55, bx * n1[0] + bz * n1[1]);
    moved.push([c[0] + (bx * o) / cos, c[1] + (bz * o) / cos]);
  }
  const out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const a = moved[i]!;
    const b = moved[(i + 1) % n]!;
    if (smooth) {
      out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
      out.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    } else {
      out.push(a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    }
  }
  return out;
}

function norm(x: number, z: number): P2 {
  const l = Math.hypot(x, z) || 1;
  return [x / l, z / l];
}

interface Row {
  y: number;
  /** Outward offset from the tile outline. */
  o: number;
  /** Scale about the board centre: the taper. */
  s: number;
  /** Irregularity (world units) of the vertex position. */
  j: number;
}

const ROWS: readonly Row[] = [
  { y: -0.125, o: -0.02, s: 1, j: 0 },
  { y: -0.085, o: 0.14, s: 1, j: 0.012 },
  { y: -0.15, o: 0.32, s: 1, j: 0.02 },
  { y: -0.3, o: 0.36, s: 1, j: 0.025 },
  { y: -0.37, o: 0.25, s: 1, j: 0.03 },
  { y: -0.86, o: 0.3, s: 0.99, j: 0.05 },
  { y: -0.92, o: 0.37, s: 0.985, j: 0.06 },
  { y: -1.58, o: 0.3, s: 0.95, j: 0.1 },
  { y: -1.64, o: 0.35, s: 0.945, j: 0.1 },
  { y: -2.34, o: 0.26, s: 0.82, j: 0.16 },
  { y: -2.4, o: 0.29, s: 0.81, j: 0.16 },
  { y: -3.3, o: 0.2, s: 0.5, j: 0.22 },
  { y: -4.05, o: 0.1, s: 0.14, j: 0.18 },
];
const TIP_Y = -4.5;

export class Island {
  readonly group = new Group();
  private readonly geo: BufferGeometry;
  private readonly mat = new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, metalness: 0 });
  private readonly shadowGeo = new PlaneGeometry(1, 1);
  private readonly shadowMat: MeshBasicMaterial;
  private readonly shadowTex: CanvasTexture | null;

  constructor(
    radius: number,
    mood: MoodDef,
  ) {
    this.geo = buildIslandGeometry(radius, mood);
    const body = new Mesh(this.geo, this.mat);
    body.receiveShadow = true;
    this.group.add(body);

    this.shadowTex = blobTexture();
    this.shadowMat = new MeshBasicMaterial({
      map: this.shadowTex,
      color: 0x2a3560,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      fog: false,
      side: DoubleSide,
    });
    const blob = new Mesh(this.shadowGeo, this.shadowMat);
    const size = radius * 3.4 + 6;
    blob.rotation.x = -Math.PI / 2;
    blob.scale.set(size, size, 1);
    blob.position.y = -5.6;
    blob.renderOrder = -10;
    this.group.add(blob);
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
    this.shadowGeo.dispose();
    this.shadowMat.dispose();
    this.shadowTex?.dispose();
  }
}

function blobTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}

export function buildIslandGeometry(radius: number, mood: MoodDef): BufferGeometry {
  const outline = boardOutline(radius);
  const rings: Array<Array<[number, number, number]>> = ROWS.map((row, k) => {
    const ring = offsetRing(outline, row.o, k > 0);
    return ring.map(([x, z], i) => {
      const n = hash(i * 3.17 + k * 91.3);
      const m = hash(i * 5.71 + k * 17.9);
      const len = Math.hypot(x, z) || 1;
      const push = (n - 0.5) * 2 * row.j;
      const px = (x + (x / len) * push) * row.s;
      const pz = (z + (z / len) * push) * row.s;
      const py = row.y + (k >= 4 ? (m - 0.5) * 0.1 : 0);
      return [px, py, pz];
    });
  });
  const n = rings[0]!.length;

  const I = mood.island;
  const c = (hex: number, f = 1): Color => new Color(hex).multiplyScalar(f);
  // Colour at the top and bottom of each strip between ring k and k+1.
  const strips: Array<[Color, Color]> = [
    [c(I.grassTop), c(I.grassTop, 0.96)],
    [c(I.grassTop, 0.96), c(I.grassSide)],
    [c(I.grassSide), c(I.grassSide, 0.82)],
    [c(I.soilDark, 0.9), c(I.soilDark, 0.9)],
    [c(I.soil, 0.98), c(I.soil, 0.74)],
    [c(I.rockA, 0.8), c(I.rockA, 0.8)],
    [c(I.rockA), c(I.rockA, 0.74)],
    [c(I.rockB, 0.82), c(I.rockB, 0.82)],
    [c(I.rockB), c(I.rockB, 0.7)],
    [c(I.rockC, 0.8), c(I.rockC, 0.8)],
    [c(I.rockC, 0.95), c(I.rockC, 0.68)],
    [c(I.rockC, 0.68), c(I.rockC, 0.5)],
  ];

  const pos: number[] = [];
  const col: number[] = [];
  const tint = new Color();
  const tri = (a: number[], b: number[], d: number[], ca: Color, cb: Color, cd: Color, f: number): void => {
    for (const [p, cc] of [[a, ca], [b, cb], [d, cd]] as const) {
      pos.push(p[0]!, p[1]!, p[2]!);
      tint.copy(cc).multiplyScalar(f);
      col.push(tint.r, tint.g, tint.b);
    }
  };

  for (let k = 0; k < ROWS.length - 1; k++) {
    const [top, bot] = strips[k]!;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a = rings[k]![i]!;
      const b = rings[k]![j]!;
      const d = rings[k + 1]![i]!;
      const e = rings[k + 1]![j]!;
      const f1 = 0.94 + hash(i * 1.3 + k * 7.1) * 0.12;
      const f2 = 0.94 + hash(i * 2.9 + k * 3.7) * 0.12;
      // Wound so the faces point away from the centre (checked in tests).
      tri(a, b, d, top, top, bot, f1);
      tri(b, e, d, top, bot, bot, f2);
    }
  }
  // Underside: a fan from the last ring to the tip.
  const last = rings[ROWS.length - 1]!;
  const rock = c(I.rockC, 0.5);
  const tip = [0, TIP_Y, 0];
  for (let i = 0; i < n; i++) {
    tri(last[i]!, last[(i + 1) % n]!, tip, rock, rock, rock, 0.94 + hash(i * 4.1) * 0.12);
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}
