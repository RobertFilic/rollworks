/** Ground: a base slab, instanced pastel hex tiles (the gaps are the outlines) and a hover highlight. */
import {
  BackSide,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  RepeatWrapping,
  SRGBColorSpace,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Group,
  ShapeGeometry,
  Shape,
} from 'three';
import { corner, hexesInRadius, hexKey, hexToWorld } from '../core/hex';
import { LEVEL_HEIGHT, WATER_LEVEL } from '../core/constants';
import type { Hex, TerrainTile } from '../core/types';
import { COLORS } from './palette';
import { hexPrism } from './hexShape';

export const TILE_TOP = -0.1;
/** Top surface of a rock `height` levels tall: pieces at level `height` sit exactly on it. */
export const rockTop = (height: number): number => height * LEVEL_HEIGHT + TILE_TOP;
const TILE_DEPTH = 0.2;
const TILE_RADIUS = 0.95;

export class BoardMesh {
  readonly group = new Group();
  private readonly geos: BufferGeometry[] = [];
  private readonly mats: Array<MeshStandardMaterial | MeshBasicMaterial> = [];
  private readonly highlight: Mesh;
  private readonly index = new Map<string, number>();
  private readonly tiles: InstancedMesh;
  private readonly edges: InstancedMesh;
  private readonly matrix = new Matrix4();
  private readonly highlightMat: MeshBasicMaterial;

  private readonly waterMap: CanvasTexture | null;
  private readonly waterMat: MeshStandardMaterial | null;
  private readonly matCache = new Map<number, MeshStandardMaterial>();
  private readonly unitPrism: BufferGeometry = hexPrism(1, 0, 1);

  constructor(radius: number, terrain: readonly TerrainTile[] = []) {
    const tileGeo = hexPrism(TILE_RADIUS, TILE_TOP - TILE_DEPTH, TILE_DEPTH);
    const tileMat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
    const hexes = hexesInRadius(radius);
    const tiles = new InstancedMesh(tileGeo, tileMat, hexes.length);
    this.tiles = tiles;
    tiles.receiveShadow = true;
    const m = new Matrix4();
    const c = new Color();
    hexes.forEach((h, i) => {
      this.index.set(hexKey(h), i);
      const p = hexToWorld(h);
      m.makeTranslation(p.x, 0, p.z);
      tiles.setMatrixAt(i, m);
      c.setHex(COLORS.tiles[(((h.q - h.r) % 3) + 3) % 3]!);
      tiles.setColorAt(i, c);
    });
    tiles.instanceMatrix.needsUpdate = true;
    if (tiles.instanceColor) tiles.instanceColor.needsUpdate = true;

    // Slightly larger, slightly lower tiles in the edge colour: they show through the gaps as outlines.
    const baseGeo = hexPrism(1.0, TILE_TOP - 0.35, 0.35 - 0.02);
    const baseMat = new MeshStandardMaterial({ color: COLORS.tileEdge, roughness: 1 });
    const base = new InstancedMesh(baseGeo, baseMat, hexes.length);
    this.edges = base;
    base.receiveShadow = true;
    hexes.forEach((h, i) => {
      const p = hexToWorld(h);
      m.makeTranslation(p.x, 0, p.z);
      base.setMatrixAt(i, m);
    });
    base.instanceMatrix.needsUpdate = true;

    const hl = new Shape();
    for (let i = 0; i < 6; i++) {
      const k = corner(i);
      if (i === 0) hl.moveTo(k.x * TILE_RADIUS, k.z * TILE_RADIUS);
      else hl.lineTo(k.x * TILE_RADIUS, k.z * TILE_RADIUS);
    }
    const hlGeo = new ShapeGeometry(hl);
    hlGeo.rotateX(-Math.PI / 2);
    this.highlightMat = new MeshBasicMaterial({
      color: COLORS.highlight,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      side: DoubleSide,
    });
    this.highlight = new Mesh(hlGeo, this.highlightMat);
    this.highlight.visible = false;
    this.highlight.renderOrder = 1;

    this.group.add(base, tiles, this.highlight);
    this.geos.push(tileGeo, baseGeo, hlGeo, this.unitPrism);
    this.mats.push(tileMat, baseMat, this.highlightMat);

    this.waterMap = terrain.some((t) => t.kind === 'water') ? waterTexture() : null;
    this.waterMat = this.waterMap
      ? new MeshStandardMaterial({
          color: COLORS.water,
          map: this.waterMap,
          roughness: 0.15,
          metalness: 0.1,
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
        })
      : null;
    if (this.waterMat) this.mats.push(this.waterMat);
    for (const t of terrain) this.addTerrain(t);
    tiles.instanceMatrix.needsUpdate = true;
    base.instanceMatrix.needsUpdate = true;
  }

  private stdMat(color: number): MeshStandardMaterial {
    let m = this.matCache.get(color);
    if (!m) {
      m = new MeshStandardMaterial({ color, roughness: 0.9 });
      this.matCache.set(color, m);
      this.mats.push(m);
    }
    return m;
  }

  /** A hex slab of `radius` from y0 up by `h`, built from the shared unit prism. */
  private slab(x: number, z: number, y0: number, h: number, radius: number, mat: MeshStandardMaterial): Mesh {
    const mesh = new Mesh(this.unitPrism, mat);
    mesh.position.set(x, y0, z);
    mesh.scale.set(radius, h, radius);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  private addTerrain(t: TerrainTile): void {
    const i = this.index.get(hexKey(t));
    if (i === undefined) return;
    const p = hexToWorld(t);
    // Water and gaps replace the ground; rock keeps the outline base beneath it.
    this.hideInstance(this.tiles, i, p.x, p.z);
    if (t.kind !== 'rock') this.hideInstance(this.edges, i, p.x, p.z);
    if (t.kind === 'water') {
      const bed = this.slab(p.x, p.z, TILE_TOP - 0.4, 0.12, 0.97, this.stdMat(COLORS.waterBed));
      bed.castShadow = false;
      if (this.waterMat) {
        const w = new Mesh(this.unitPrism, this.waterMat);
        w.position.set(p.x, TILE_TOP - 0.28, p.z);
        w.scale.set(TILE_RADIUS, WATER_LEVEL - (TILE_TOP - 0.28), TILE_RADIUS);
        w.renderOrder = 1;
        this.group.add(w);
      }
    } else if (t.kind === 'void') {
      const pit = new Mesh(this.pitGeometry(), this.pitMaterial());
      pit.position.set(p.x, 0, p.z);
      this.group.add(pit);
    } else {
      const h = Math.max(1, t.height ?? 1);
      if (t.style === 'wall') this.addWall(p.x, p.z, h);
      else this.addHill(p.x, p.z, h);
    }
  }

  private hideInstance(mesh: InstancedMesh, i: number, x: number, z: number): void {
    this.matrix.makeScale(0, 0, 0).setPosition(x, 0, z);
    mesh.setMatrixAt(i, this.matrix);
  }

  /** Grassy hill: earth and stone layers, a green cap. */
  private addHill(x: number, z: number, h: number): void {
    const top = rockTop(h);
    const bottom = TILE_TOP - 0.3;
    const capH = 0.07;
    const body = top - capH - bottom;
    const layers = h + 1;
    for (let k = 0; k < layers; k++) {
      const col = (k % 2 === 0 ? COLORS.rockEarth : COLORS.rockStone)[(k >> 1) % 2]!;
      this.slab(x, z, bottom + (body * k) / layers, body / layers + 0.001, TILE_RADIUS - 0.01 * (k % 2), this.stdMat(col));
    }
    this.slab(x, z, top - capH, capH, TILE_RADIUS + 0.005, this.stdMat(COLORS.rockGrass));
  }

  /** Stone wall: a dark core with brick courses (one per level) and a flat stone top. */
  private addWall(x: number, z: number, h: number): void {
    const top = rockTop(h);
    const bottom = TILE_TOP - 0.3;
    this.slab(x, z, bottom, top - bottom - 0.04, TILE_RADIUS - 0.07, this.stdMat(0x7d6a60));
    for (let k = 0; k < h; k++) {
      const y0 = k === 0 ? bottom : rockTop(k);
      const y1 = k === h - 1 ? top - 0.05 : rockTop(k + 1);
      this.slab(x, z, y0 + 0.02, y1 - y0 - 0.03, TILE_RADIUS - 0.015, this.stdMat(COLORS.wallBrick[k % 2]!));
    }
    this.slab(x, z, top - 0.05, 0.05, TILE_RADIUS + 0.005, this.stdMat(COLORS.wallTop));
  }

  private pit: BufferGeometry | null = null;
  private pitMat: MeshBasicMaterial | null = null;

  /** A deep hex shaft seen from above: far walls and floor, fading to dark. */
  private pitGeometry(): BufferGeometry {
    if (this.pit) return this.pit;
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
    this.pit = g;
    this.geos.push(g);
    return g;
  }

  private pitMaterial(): MeshBasicMaterial {
    if (!this.pitMat) {
      this.pitMat = new MeshBasicMaterial({ vertexColors: true, side: BackSide });
      this.mats.push(this.pitMat);
    }
    return this.pitMat;
  }

  /** Animate the water shimmer. Allocation-free. */
  update(timeS: number): void {
    const m = this.waterMap;
    if (!m) return;
    m.offset.set(timeS * 0.05, timeS * 0.03);
    if (this.waterMat) this.waterMat.opacity = 0.7 + 0.05 * Math.sin(timeS * 1.6);
  }

  /** Hide (or restore) the ground under a hex, e.g. so the goal cup can sit in a hole. */
  setTileHidden(h: Hex, hidden: boolean): void {
    const i = this.index.get(hexKey(h));
    if (i === undefined) return;
    const p = hexToWorld(h);
    this.matrix.makeScale(hidden ? 0 : 1, hidden ? 0 : 1, hidden ? 0 : 1).setPosition(p.x, 0, p.z);
    this.tiles.setMatrixAt(i, this.matrix);
    this.edges.setMatrixAt(i, this.matrix);
    this.tiles.instanceMatrix.needsUpdate = true;
    this.edges.instanceMatrix.needsUpdate = true;
  }

  /** Light up a hex (or hide the highlight with null). `bad` tints it red. */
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

/** Soft light ripples that tile; scrolled by BoardMesh.update. */
export function waterTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#cfe4ff';
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = '#ffffff';
  g.lineWidth = 4;
  g.lineCap = 'round';
  for (const [x, y] of [[0, 14], [32, 46], [32, -18], [0, 78]] as const) {
    g.beginPath();
    g.moveTo(x + 2, y);
    g.quadraticCurveTo(x + 16, y - 8, x + 30, y);
    g.stroke();
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  return t;
}
