/**
 * Ground for the 'next' look. Same layout and picking surface as BoardMesh, but built for polish
 * and few draw calls: every tile (pillowy top, soft bevel) and every edge slab is merged into one
 * vertex-coloured mesh with ambient occlusion baked in, and all hills/walls/water/pits are merged
 * too. AO costs nothing at runtime, so it is on in every quality tier.
 */
import {
  BackSide,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Shape,
  ShapeGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { corner, hexesInRadius, hexKey, hexToWorld } from '../core/hex';
import { WATER_LEVEL } from '../core/constants';
import type { Hex, TerrainTile } from '../core/types';
import { COLORS } from './palette';
import { hexPrism } from './hexShape';
import { rockTop, TILE_TOP, waterTexture } from './boardMesh';

/** What the scene needs from a ground mesh (classic BoardMesh and this one both fit). */
export interface BoardView {
  readonly group: Group;
  update(timeS: number): void;
  setTileHidden(h: Hex, hidden: boolean): void;
  setHighlight(h: Hex | null, y: number, bad?: boolean): void;
  dispose(): void;
}

const TILE_RADIUS = 0.95;
const TILE_DEPTH = 0.2;
const INNER = 0.8;
const BEVEL_DROP = 0.04;
const EDGE_TOP = TILE_TOP - 0.045;
const EDGE_BOTTOM = TILE_TOP - 0.35;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

interface Rock {
  x: number;
  z: number;
  h: number;
}

/** Distance from a point to a unit flat-top hex centred at (cx, cz); <= 0 inside. */
function hexDist(px: number, pz: number, cx: number, cz: number): number {
  const dx = px - cx;
  const dz = pz - cz;
  let m = -Infinity;
  for (let k = 0; k < 3; k++) {
    const a = Math.PI / 6 + (k * Math.PI) / 3;
    m = Math.max(m, Math.abs(dx * Math.cos(a) + dz * Math.sin(a)));
  }
  return m - Math.sqrt(3) / 2;
}

/** Baked occlusion at a ground point: 1 = open, lower next to raised terrain. */
function groundAO(x: number, z: number, rocks: readonly Rock[]): number {
  let ao = 1;
  for (const r of rocks) {
    const d = hexDist(x, z, r.x, r.z);
    if (d > 1) continue;
    const strength = Math.min(0.42, 0.22 + 0.07 * r.h);
    ao -= strength * (1 - smooth(0, 0.95, Math.max(0, d)));
  }
  return Math.max(0.5, ao);
}

export class NextBoardMesh implements BoardView {
  readonly group = new Group();
  private readonly geos: BufferGeometry[] = [];
  private readonly mats: Array<MeshStandardMaterial | MeshBasicMaterial> = [];
  private readonly highlight: Mesh;
  private readonly highlightMat: MeshBasicMaterial;
  private readonly groundGeo: BufferGeometry;
  private readonly basePos: Float32Array;
  /** Vertex range of each hex's ground (tile + edge slab) for hiding. */
  private readonly ranges = new Map<string, [number, number]>();
  private readonly waterMap: CanvasTexture | null;
  private readonly waterMat: MeshStandardMaterial | null = null;
  private readonly unitPrism = hexPrism(1, 0, 1);

  constructor(radius: number, terrain: readonly TerrainTile[] = []) {
    const hexes = hexesInRadius(radius);
    const kinds = new Map<string, TerrainTile>();
    const rocks: Rock[] = [];
    for (const t of terrain) {
      kinds.set(hexKey(t), t);
      if (t.kind === 'rock') {
        const p = hexToWorld(t);
        rocks.push({ x: p.x, z: p.z, h: Math.max(1, t.height ?? 1) });
      }
    }

    // --- ground: tiles and edge slabs in one geometry ---
    const pos: number[] = [];
    const col: number[] = [];
    const tint = new Color();
    const vert = (x: number, y: number, z: number, c: Color, f: number): void => {
      pos.push(x, y, z);
      tint.copy(c).multiplyScalar(f);
      col.push(tint.r, tint.g, tint.b);
    };
    /** One triangle, wound so its normal faces `hint`. */
    const tri = (a: number[], b: number[], d: number[], ca: Color, cb: Color, cd: Color, fa: number, fb: number, fd: number, hint: number[]): void => {
      const ux = b[0]! - a[0]!, uy = b[1]! - a[1]!, uz = b[2]! - a[2]!;
      const vx = d[0]! - a[0]!, vy = d[1]! - a[1]!, vz = d[2]! - a[2]!;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (nx * hint[0]! + ny * hint[1]! + nz * hint[2]! >= 0) {
        vert(a[0]!, a[1]!, a[2]!, ca, fa);
        vert(b[0]!, b[1]!, b[2]!, cb, fb);
        vert(d[0]!, d[1]!, d[2]!, cd, fd);
      } else {
        vert(a[0]!, a[1]!, a[2]!, ca, fa);
        vert(d[0]!, d[1]!, d[2]!, cd, fd);
        vert(b[0]!, b[1]!, b[2]!, cb, fb);
      }
    };
    const ring = (cx: number, cz: number, r: number, y: number): number[][] => {
      const out: number[][] = [];
      for (let i = 0; i < 6; i++) {
        const c = corner(i);
        out.push([cx + c.x * r, y, cz + c.z * r]);
      }
      return out;
    };
    const edgeCol = new Color(COLORS.tileEdge);
    const tileCol = new Color();

    for (const h of hexes) {
      const t = kinds.get(hexKey(h));
      const p = hexToWorld(h);
      const start = pos.length / 3;
      const solid = !t || t.kind === 'rock';
      if (!t) {
        tileCol.setHex(COLORS.tiles[(((h.q - h.r) % 3) + 3) % 3]!);
        const inner = ring(p.x, p.z, INNER, TILE_TOP);
        const outer = ring(p.x, p.z, TILE_RADIUS, TILE_TOP - BEVEL_DROP);
        const low = ring(p.x, p.z, TILE_RADIUS, TILE_TOP - TILE_DEPTH);
        const up = [0, 1, 0];
        const centre = [p.x, TILE_TOP + 0.012, p.z];
        const aoC = groundAO(p.x, p.z, rocks);
        for (let i = 0; i < 6; i++) {
          const j = (i + 1) % 6;
          const aoI = groundAO(inner[i]![0]!, inner[i]![2]!, rocks);
          const aoJ = groundAO(inner[j]![0]!, inner[j]![2]!, rocks);
          const aoOi = groundAO(outer[i]![0]!, outer[i]![2]!, rocks);
          const aoOj = groundAO(outer[j]![0]!, outer[j]![2]!, rocks);
          // Pillowy top: centre a touch lighter and higher than the rim of the face.
          tri(centre, inner[i]!, inner[j]!, tileCol, tileCol, tileCol, aoC * 1.02, aoI * 0.99, aoJ * 0.99, up);
          // Bevel: darkens toward the seam between tiles (baked edge occlusion).
          const mid = [p.x + (inner[i]![0]! + inner[j]![0]!) / 2 - p.x, 0, p.z + (inner[i]![2]! + inner[j]![2]!) / 2 - p.z];
          const hint = [mid[0]! - p.x, 0.7, mid[2]! - p.z];
          tri(inner[i]!, outer[i]!, inner[j]!, tileCol, tileCol, tileCol, aoI * 0.99, aoOi * 0.84, aoJ * 0.99, hint);
          tri(inner[j]!, outer[i]!, outer[j]!, tileCol, tileCol, tileCol, aoJ * 0.99, aoOi * 0.84, aoOj * 0.84, hint);
          // Side wall.
          const sh = [mid[0]! - p.x, 0, mid[2]! - p.z];
          tri(outer[i]!, low[i]!, outer[j]!, tileCol, tileCol, tileCol, aoOi * 0.66, aoOi * 0.48, aoOj * 0.66, sh);
          tri(outer[j]!, low[i]!, low[j]!, tileCol, tileCol, tileCol, aoOj * 0.66, aoOi * 0.48, aoOj * 0.48, sh);
        }
      }
      if (solid) {
        // Edge slab: shows through the gaps as the outline between tiles.
        const top = ring(p.x, p.z, 1.0, EDGE_TOP);
        const bot = ring(p.x, p.z, 1.0, EDGE_BOTTOM);
        const centre = [p.x, EDGE_TOP, p.z];
        for (let i = 0; i < 6; i++) {
          const j = (i + 1) % 6;
          const sh = [(top[i]![0]! + top[j]![0]!) / 2 - p.x, 0, (top[i]![2]! + top[j]![2]!) / 2 - p.z];
          tri(centre, top[i]!, top[j]!, edgeCol, edgeCol, edgeCol, 0.7, 0.7, 0.7, [0, 1, 0]);
          tri(top[i]!, bot[i]!, top[j]!, edgeCol, edgeCol, edgeCol, 0.8, 0.55, 0.8, sh);
          tri(top[j]!, bot[i]!, bot[j]!, edgeCol, edgeCol, edgeCol, 0.8, 0.55, 0.55, sh);
        }
      }
      this.ranges.set(hexKey(h), [start, pos.length / 3 - start]);
    }
    this.groundGeo = new BufferGeometry();
    this.groundGeo.setAttribute('position', new Float32BufferAttribute(pos, 3));
    this.groundGeo.setAttribute('color', new Float32BufferAttribute(col, 3));
    this.groundGeo.computeVertexNormals();
    this.groundGeo.computeBoundingSphere();
    this.basePos = new Float32Array(pos);
    const groundMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
    const ground = new Mesh(this.groundGeo, groundMat);
    ground.receiveShadow = true;
    ground.castShadow = false;

    // --- highlight (same as classic) ---
    const hl = new Shape();
    for (let i = 0; i < 6; i++) {
      const k = corner(i);
      if (i === 0) hl.moveTo(k.x * TILE_RADIUS, k.z * TILE_RADIUS);
      else hl.lineTo(k.x * TILE_RADIUS, k.z * TILE_RADIUS);
    }
    const hlGeo = new ShapeGeometry(hl);
    hlGeo.rotateX(-Math.PI / 2);
    this.highlightMat = new MeshBasicMaterial({ color: COLORS.highlight, transparent: true, opacity: 0.45, depthWrite: false, side: DoubleSide });
    this.highlight = new Mesh(hlGeo, this.highlightMat);
    this.highlight.visible = false;
    this.highlight.renderOrder = 1;

    this.group.add(ground, this.highlight);
    this.geos.push(this.groundGeo, hlGeo, this.unitPrism);
    this.mats.push(groundMat, this.highlightMat);

    // --- terrain: hills, walls, water beds merged into one mesh; water and pits one each ---
    const solids: BufferGeometry[] = [];
    const waters: BufferGeometry[] = [];
    const pits: BufferGeometry[] = [];
    const slab = (x: number, z: number, y0: number, h: number, r: number, hex: number): void => {
      solids.push(this.bakedSlab(x, z, y0, h, r, hex));
    };
    let pitProto: BufferGeometry | null = null;
    for (const t of terrain) {
      if (!this.ranges.has(hexKey(t))) continue;
      const p = hexToWorld(t);
      if (t.kind === 'water') {
        slab(p.x, p.z, TILE_TOP - 0.4, 0.12, 0.97, COLORS.waterBed);
        const w = this.unitPrism.clone();
        w.scale(TILE_RADIUS, WATER_LEVEL - (TILE_TOP - 0.28), TILE_RADIUS);
        w.translate(p.x, TILE_TOP - 0.28, p.z);
        waters.push(w);
      } else if (t.kind === 'void') {
        pitProto ??= pitGeometry();
        const g = pitProto.clone();
        g.translate(p.x, 0, p.z);
        g.deleteAttribute('uv');
        pits.push(g);
      } else {
        const hgt = Math.max(1, t.height ?? 1);
        if (t.style === 'wall') this.wall(slab, p.x, p.z, hgt);
        else this.hill(slab, p.x, p.z, hgt);
      }
    }
    pitProto?.dispose();
    if (solids.length) {
      const g = mergeGeometries(solids, false);
      solids.forEach((s) => s.dispose());
      const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
      const mesh = new Mesh(g, m);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.geos.push(g);
      this.mats.push(m);
    }
    this.waterMap = waters.length ? waterTexture() : null;
    if (waters.length) {
      const g = mergeGeometries(waters, false);
      waters.forEach((s) => s.dispose());
      this.waterMat = new MeshStandardMaterial({
        color: 0x2b96ff, // a touch deeper than classic: tone mapping and the warm light pale it
        map: this.waterMap,
        // Rougher than classic: a sharp sun glint on water blows out to white (and blooms) in this look.
        roughness: 0.55,
        metalness: 0,
        envMapIntensity: 0.3,
        transparent: true,
        opacity: 0.86,
        depthWrite: false,
      });
      const mesh = new Mesh(g, this.waterMat);
      mesh.renderOrder = 1;
      this.group.add(mesh);
      this.geos.push(g);
      this.mats.push(this.waterMat);
    }
    if (pits.length) {
      const g = mergeGeometries(pits, false);
      pits.forEach((s) => s.dispose());
      const m = new MeshBasicMaterial({ vertexColors: true, side: BackSide });
      this.group.add(new Mesh(g, m));
      this.geos.push(g);
      this.mats.push(m);
    }
  }

  /** A hex slab with colour and baked occlusion: darker toward the ground and the slab's foot. */
  private bakedSlab(x: number, z: number, y0: number, h: number, r: number, hex: number): BufferGeometry {
    const g = this.unitPrism.clone();
    g.scale(r, h, r);
    g.translate(x, y0, z);
    g.deleteAttribute('uv');
    const pos = g.getAttribute('position');
    const base = new Color(hex);
    const col: number[] = [];
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const ground = 0.62 + 0.38 * smooth(TILE_TOP - 0.3, TILE_TOP + 0.9, y);
      const foot = 0.9 + 0.1 * clamp01((y - y0) / h);
      const f = ground * foot;
      col.push(base.r * f, base.g * f, base.b * f);
    }
    g.setAttribute('color', new Float32BufferAttribute(col, 3));
    return g;
  }

  private hill(slab: (x: number, z: number, y0: number, h: number, r: number, hex: number) => void, x: number, z: number, h: number): void {
    const top = rockTop(h);
    const bottom = TILE_TOP - 0.3;
    const capH = 0.07;
    const body = top - capH - bottom;
    const layers = h + 1;
    for (let k = 0; k < layers; k++) {
      const c = (k % 2 === 0 ? COLORS.rockEarth : COLORS.rockStone)[(k >> 1) % 2]!;
      slab(x, z, bottom + (body * k) / layers, body / layers + 0.001, TILE_RADIUS - 0.01 * (k % 2), c);
    }
    slab(x, z, top - capH, capH, TILE_RADIUS + 0.005, COLORS.rockGrass);
  }

  private wall(slab: (x: number, z: number, y0: number, h: number, r: number, hex: number) => void, x: number, z: number, h: number): void {
    const top = rockTop(h);
    const bottom = TILE_TOP - 0.3;
    slab(x, z, bottom, top - bottom - 0.04, TILE_RADIUS - 0.07, 0x7d6a60);
    for (let k = 0; k < h; k++) {
      const y0 = k === 0 ? bottom : rockTop(k);
      const y1 = k === h - 1 ? top - 0.05 : rockTop(k + 1);
      slab(x, z, y0 + 0.02, y1 - y0 - 0.03, TILE_RADIUS - 0.015, COLORS.wallBrick[k % 2]!);
    }
    slab(x, z, top - 0.05, 0.05, TILE_RADIUS + 0.005, COLORS.wallTop);
  }

  update(timeS: number): void {
    const m = this.waterMap;
    if (!m) return;
    m.offset.set(timeS * 0.05, timeS * 0.03);
    if (this.waterMat) this.waterMat.opacity = 0.84 + 0.04 * Math.sin(timeS * 1.6);
  }

  /** Hide (or restore) the ground under a hex, e.g. so the goal cup can sit in a hole. */
  setTileHidden(h: Hex, hidden: boolean): void {
    const r = this.ranges.get(hexKey(h));
    if (!r) return;
    const attr = this.groundGeo.getAttribute('position');
    const arr = attr.array as Float32Array;
    const a = r[0] * 3;
    const b = (r[0] + r[1]) * 3;
    if (hidden) arr.fill(0, a, b);
    else arr.set(this.basePos.subarray(a, b), a);
    attr.needsUpdate = true;
  }

  setHighlight(h: Hex | null, y: number, bad = false): void {
    if (!h) {
      this.highlight.visible = false;
      return;
    }
    const p = hexToWorld(h);
    this.highlight.position.set(p.x, y, p.z);
    this.highlightMat.color.setHex(bad ? COLORS.ghostBad : COLORS.highlight);
    this.highlight.visible = true;
  }

  dispose(): void {
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    this.waterMap?.dispose();
  }
}

/** A deep hex shaft seen from above: far walls and floor, fading to dark (vertex colours). */
function pitGeometry(): BufferGeometry {
  const g = hexPrism(0.99, -1.3, 1.3 + TILE_TOP);
  const pos = g.getAttribute('position');
  const colors: number[] = [];
  const a = new Color(COLORS.voidTop);
  const b = new Color(COLORS.voidBottom);
  const c = new Color();
  for (let i = 0; i < pos.count; i++) {
    c.copy(a).lerp(b, Math.min(1, Math.max(0, (TILE_TOP - pos.getY(i)) / 1.1)));
    colors.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return g;
}
