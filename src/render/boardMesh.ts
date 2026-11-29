/** Ground: a base slab, instanced pastel hex tiles (the gaps are the outlines) and a hover highlight. */
import {
  BufferGeometry,
  Color,
  DoubleSide,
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
import type { Hex } from '../core/types';
import { COLORS } from './palette';
import { hexPrism } from './hexShape';

export const TILE_TOP = -0.1;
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

  constructor(radius: number) {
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
    this.geos.push(tileGeo, baseGeo, hlGeo);
    this.mats.push(tileMat, baseMat, this.highlightMat);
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
  }
}
