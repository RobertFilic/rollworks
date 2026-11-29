/**
 * Piece meshes built in code from the PathDef polylines in src/track/pieces.ts.
 *
 * Local frame matches the piece spec: origin at the hex centre, y = 0 at the
 * piece's base level surface. The channel floor sits exactly on the path, so
 * the marble (centre MARBLE_RADIUS above the path) rides inside it.
 *
 * Geometry and materials are cached per piece type and shared by every piece
 * on the board. A piece view only owns cheap Mesh/Group objects.
 */
import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  Material,
  Mesh,
  MeshStandardMaterial,
  Shape,
  ShapeGeometry,
  TorusGeometry,
  Vector2,
} from 'three';
import { HEX_SIZE } from '../core/constants';
import { GOAL_CUP_DEPTH, pieceDef } from '../track/pieces';
import type { PieceType } from '../core/types';
import { sideAngle } from '../core/hex';
import { COLORS, PIECE_COLORS } from './palette';
import { hexPrism } from './hexShape';
import { troughGeometry } from './trough';

/** How a piece view is drawn. */
export type PieceVariant = 'solid' | 'ghost' | 'bad';

/** Top of the base plate, local y. Plate occupies [PLATE_TOP - PLATE_DEPTH, PLATE_TOP]. */
export const PLATE_TOP = -0.04;
const PLATE_DEPTH = 0.06;
export const PLATE_BOTTOM = PLATE_TOP - PLATE_DEPTH;
const PLATE_RADIUS = 0.92 * HEX_SIZE;
const PILLAR_RADIUS = 0.13;
const GOAL_HOLE = 0.46;
/** Goal pedestal reaches down through the ground tile. */
const GOAL_BOTTOM = -0.34;

/** A built piece: add `group` to the scene, call `setSupport` for pieces above ground. */
export interface PieceView {
  readonly group: Group;
  /** Make a pillar reach down `length` world units under the base plate (0 hides it). */
  setSupport(length: number): void;
}

const MAT_KEYS = ['body', 'trough', 'pillar', 'ring', 'cup', 'flag', 'pole'] as const;
type MatKey = (typeof MAT_KEYS)[number];

export class PieceMeshFactory {
  private readonly geos = new Map<string, BufferGeometry>();
  private readonly mats = new Map<string, Material>();
  private readonly pillarGeo = new CylinderGeometry(PILLAR_RADIUS, PILLAR_RADIUS * 1.15, 1, 16);
  private readonly flagGeo: BufferGeometry;
  private readonly poleGeo = new CylinderGeometry(0.025, 0.025, 1, 8);
  private readonly ringGeo = new TorusGeometry(0.5, 0.05, 10, 32);

  constructor() {
    const s = new Shape();
    s.moveTo(0, 0);
    s.lineTo(0.38, 0.14);
    s.lineTo(0, 0.28);
    s.closePath();
    this.flagGeo = new ShapeGeometry(s);
    this.ringGeo.rotateX(Math.PI / 2);
    this.poleGeo.translate(0, 0.5, 0);
    this.pillarGeo.translate(0, -0.5, 0);
  }

  create(type: PieceType, variant: PieceVariant = 'solid'): PieceView {
    const group = new Group();
    const mat = (k: MatKey) => this.material(type, k, variant);
    const castShadow = variant === 'solid';

    const add = (geo: BufferGeometry, m: Material, x = 0, y = 0, z = 0): Mesh => {
      const mesh = new Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = castShadow;
      group.add(mesh);
      return mesh;
    };

    if (type === 'goal') {
      add(this.geo('goal-plate', () => hexPrism(PLATE_RADIUS, GOAL_BOTTOM, PLATE_TOP - GOAL_BOTTOM, GOAL_HOLE)), mat('body'));
      add(this.geo('goal-cup', () => cupGeometry()), mat('cup'));
      add(this.ringGeo, mat('ring'), 0, PLATE_TOP + 0.01, 0);
    } else {
      add(this.geo('plate', () => hexPrism(PLATE_RADIUS, PLATE_BOTTOM, PLATE_DEPTH)), mat('body'));
      const def = pieceDef(type);
      def.paths.forEach((path, i) => {
        add(this.geo(`${type}-trough-${i}`, () => troughGeometry(path.points, PLATE_TOP)), mat('trough'));
      });
      if (type === 'start') this.addFlag(add, mat);
    }

    const pillar = new Mesh(this.pillarGeo, mat('pillar'));
    pillar.position.y = PLATE_BOTTOM;
    pillar.castShadow = castShadow;
    pillar.visible = false;
    group.add(pillar);

    return {
      group,
      setSupport(length: number) {
        pillar.visible = length > 0.02;
        pillar.scale.y = Math.max(length, 0.001);
      },
    };
  }

  private addFlag(
    add: (geo: BufferGeometry, m: Material, x?: number, y?: number, z?: number) => Mesh,
    mat: (k: MatKey) => Material,
  ): void {
    // Behind the exit (side 0), so the flag never hides the ramp.
    const a = sideAngle(0) + Math.PI;
    const px = Math.cos(a) * 0.55;
    const pz = Math.sin(a) * 0.55;
    const pole = add(this.poleGeo, mat('pole'), px, PLATE_TOP, pz);
    pole.scale.y = 0.85;
    const flag = add(this.flagGeo, mat('flag'), px, PLATE_TOP + 0.55, pz);
    flag.rotation.y = -a + Math.PI / 2;
    // Spawn marker: a little ring where the marble starts.
    add(this.ringGeo, mat('ring'), 0, 0.5 + 0.02, 0).scale.setScalar(0.45);
  }

  private geo(key: string, make: () => BufferGeometry): BufferGeometry {
    let g = this.geos.get(key);
    if (!g) {
      g = make();
      this.geos.set(key, g);
    }
    return g;
  }

  private material(type: PieceType, key: MatKey, variant: PieceVariant): Material {
    const id = `${type}|${key}|${variant}`;
    let m = this.mats.get(id);
    if (m) return m;
    const base = {
      body: PIECE_COLORS[type],
      trough: new Color(PIECE_COLORS[type]).lerp(new Color(COLORS.trough), 0.4).getHex(),
      pillar: COLORS.pillar,
      ring: COLORS.ring,
      cup: COLORS.cupInside,
      flag: COLORS.flag,
      pole: COLORS.pole,
    }[key];
    const std = new MeshStandardMaterial({
      color: variant === 'bad' ? COLORS.ghostBad : base,
      roughness: key === 'ring' ? 0.35 : 0.65,
      metalness: key === 'ring' ? 0.4 : 0.0,
      side: DoubleSide,
    });
    if (variant !== 'solid') {
      std.transparent = true;
      std.opacity = variant === 'bad' ? 0.55 : 0.6;
      std.depthWrite = false;
    }
    m = std;
    this.mats.set(id, m);
    return m;
  }

  /** Free every cached GPU resource. Call once when tearing the scene down. */
  dispose(): void {
    for (const g of this.geos.values()) g.dispose();
    for (const m of this.mats.values()) m.dispose();
    this.geos.clear();
    this.mats.clear();
    this.pillarGeo.dispose();
    this.flagGeo.dispose();
    this.poleGeo.dispose();
    this.ringGeo.dispose();
  }
}

/** Bowl under the goal's hole, deep enough for the marble to settle in. */
function cupGeometry(): BufferGeometry {
  const d = GOAL_CUP_DEPTH;
  const pts = [
    new Vector2(0, PLATE_TOP - d - 0.04),
    new Vector2(0.18, PLATE_TOP - d - 0.035),
    new Vector2(0.34, PLATE_TOP - d * 0.55),
    new Vector2(GOAL_HOLE + 0.01, PLATE_TOP),
  ];
  return new LatheGeometry(pts, 28);
}
