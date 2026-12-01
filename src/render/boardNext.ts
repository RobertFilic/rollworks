/**
 * Ground for the 'next' look. Same layout and picking surface as BoardMesh, but built for polish
 * and few draw calls: every tile (pillowy top, soft bevel) and every edge slab is merged into one
 * vertex-coloured mesh with ambient occlusion baked in, and all hills/walls/water/pits are merged
 * too. AO costs nothing at runtime, so it is on in every quality tier.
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
  Shape,
  ShapeGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { corner, hexesInRadius, hexKey, hexToWorld, neighbor } from '../core/hex';
import type { Hex, Side, TerrainTile } from '../core/types';
import { COLORS } from './palette';
import { hexPrism } from './hexShape';
import { MOODS, type Mood } from './mood';
import type { Quality } from './settings';
import { hillGeometry, pitGeometry, wallGeometry } from './terrainNext';
import { lowWaterMaterial, richWaterMaterial, waterGeometry, waveLinesTexture, type RichWater, type WaterHex } from './waterNext';
import { TILE_TOP } from './boardMesh';

/** What the scene needs from a ground mesh (classic BoardMesh and this one both fit). */
export interface BoardView {
  readonly group: Group;
  update(timeS: number): void;
  setTileHidden(h: Hex, hidden: boolean): void;
  setHighlight(h: Hex | null, y: number, bad?: boolean): void;
  dispose(): void;
}

const TILE_RADIUS = 0.95;
/** Surface of the water: just under the tile tops so pools read as sunken, with the waves around it. */
const WATER_Y = TILE_TOP - 0.01;

/**
 * Ground tile colours per mood. The Valley's warm light turns the pale blue tile grey-lavender
 * (it kills the blue channel), so that world gets a clearly bluer, more saturated blue.
 */
export function tilePalette(mood: Mood): readonly number[] {
  return mood === 'valley' ? [COLORS.tiles[0], 0x9fcbff, COLORS.tiles[2]] : COLORS.tiles;
}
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
  private rich: RichWater | null = null;
  private readonly unitPrism = hexPrism(1, 0, 1);

  constructor(radius: number, terrain: readonly TerrainTile[] = [], mood: Mood = 'meadow', quality: Quality = 'medium') {
    const tiles = tilePalette(mood);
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
        tileCol.setHex(tiles[(((h.q - h.r) % 3) + 3) % 3]!);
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

    // --- terrain: hills + walls (one mesh), water beds (one mesh), water surface and pits ---
    const beds: BufferGeometry[] = [];
    const shapes: BufferGeometry[] = [];
    const waterHexes: WaterHex[] = [];
    const pits: BufferGeometry[] = [];
    const hillCache = new Map<number, BufferGeometry>();
    const wallCache = new Map<number, BufferGeometry>();
    let pitProto: BufferGeometry | null = null;
    const placed = (g: BufferGeometry, x: number, z: number): void => {
      const c = g.clone();
      c.translate(x, 0, z);
      shapes.push(c);
    };
    for (const t of terrain) {
      if (!this.ranges.has(hexKey(t))) continue;
      const p = hexToWorld(t);
      if (t.kind === 'water') {
        beds.push(this.bakedSlab(p.x, p.z, TILE_TOP - 0.4, 0.12, 1.0, COLORS.waterBed));
        const land: boolean[] = [];
        for (let i = 0; i < 6; i++) land.push(kinds.get(hexKey(neighbor(t, i as Side)))?.kind !== 'water');
        waterHexes.push({ x: p.x, z: p.z, land });
      } else if (t.kind === 'void') {
        pitProto ??= pitGeometry();
        const g = pitProto.clone();
        g.translate(p.x, 0, p.z);
        pits.push(g);
      } else {
        const hgt = Math.max(1, t.height ?? 1);
        if (t.style === 'wall') {
          let g = wallCache.get(hgt);
          if (!g) wallCache.set(hgt, (g = wallGeometry(hgt)));
          placed(g, p.x, p.z);
        } else {
          let g = hillCache.get(hgt);
          if (!g) hillCache.set(hgt, (g = hillGeometry(hgt, quality === 'low' ? 22 : quality === 'medium' ? 28 : 34).toNonIndexed()));
          placed(g, p.x, p.z);
        }
      }
    }
    pitProto?.dispose();
    for (const g of hillCache.values()) g.dispose();
    for (const g of wallCache.values()) g.dispose();
    if (shapes.length) {
      const g = mergeGeometries(shapes, false);
      shapes.forEach((q) => q.dispose());
      const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.82, envMapIntensity: 0.6 });
      const mesh = new Mesh(g, m);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.geos.push(g);
      this.mats.push(m);
    }
    if (beds.length) {
      const g = mergeGeometries(beds, false);
      beds.forEach((q) => q.dispose());
      const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
      this.group.add(new Mesh(g, m));
      this.geos.push(g);
      this.mats.push(m);
    }
    this.waterMap = waterHexes.length && quality === 'low' ? waveLinesTexture() : null;
    if (waterHexes.length) {
      const g = waterGeometry(waterHexes, WATER_Y, quality === 'low' ? 3 : 5);
      if (quality === 'low') {
        this.waterMat = lowWaterMaterial(this.waterMap);
      } else {
        this.rich = richWaterMaterial({ sky: 0xc4e8ff, sun: MOODS[mood].sunPos });
        this.waterMat = this.rich.material;
      }
      const mesh = new Mesh(g, this.waterMat);
      mesh.renderOrder = 1;
      this.group.add(mesh);
      this.geos.push(g);
      this.mats.push(this.waterMat);
    }
    if (pits.length) {
      const g = mergeGeometries(pits, false);
      pits.forEach((q) => q.dispose());
      const m = new MeshBasicMaterial({ vertexColors: true });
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

  update(timeS: number): void {
    if (this.rich) {
      this.rich.time.value = timeS;
      return;
    }
    const m = this.waterMap;
    if (!m) return;
    m.offset.set(timeS * 0.05, timeS * 0.03);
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
