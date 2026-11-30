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
  CatmullRomCurve3,
  ConeGeometry,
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
  TubeGeometry,
  Vector3,
  Vector2,
  type Texture,
} from 'three';
import { MARBLE_RADIUS } from '../core/constants';
import { CANNON_MUZZLE, CATCHER_MOUTH, CATCHER_RADIUS, GOAL_CUP_DEPTH, LIFT_RISE, TRAMPOLINE_PAD, TRAMPOLINE_RADIUS, pieceDef } from '../track/pieces';
import type { PieceType } from '../core/types';
import { sideAngle } from '../core/hex';
import { LEVEL_HEIGHT } from '../core/constants';
import { COLORS, PIECE_COLORS } from './palette';
import type { PathDef } from '../core/types';
import { hexPrism } from './hexShape';
import { PLATE_BOTTOM, PLATE_DEPTH, PLATE_RADIUS, PLATE_TOP, type PieceVariant, type PieceView } from './pieceCommon';
import { troughGeometry } from './trough';
import { NextPieces } from './pieceNext';
import type { Look, Quality } from './settings';

export { PLATE_BOTTOM, PLATE_TOP, type PieceVariant, type PieceView };
const PILLAR_RADIUS = 0.13;
const GOAL_HOLE = 0.46;
/** Goal pedestal reaches down through the ground tile. */
const GOAL_BOTTOM = -0.34;

type AddFn = (geo: BufferGeometry, m: Material, x?: number, y?: number, z?: number) => Mesh;

const MAT_KEYS = ['body', 'trough', 'pillar', 'ring', 'cup', 'flag', 'pole', 'barrel', 'glass', 'pad', 'arrow', 'spring'] as const;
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

  private next: NextPieces | null = null;

  /**
   * Choose how pieces are drawn. Returns true when the style changed, i.e. every existing view
   * is stale and the caller must rebuild them (their geometry and materials are freed here).
   */
  setStyle(look: Look, quality: Quality, env: Texture | null): boolean {
    const want = look === 'next' ? quality : null;
    const have = this.next ? this.next.quality : null;
    if (want === have) return false;
    this.next?.dispose();
    this.next = want ? new NextPieces(want, env) : null;
    return true;
  }

  create(type: PieceType, variant: PieceVariant = 'solid'): PieceView {
    if (this.next) return this.next.create(type, variant);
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
      if (type === 'trampoline') {
        this.addTrampoline(add, mat);
      } else if (type === 'lift') {
        this.addLift(add, mat, def.paths[0]!);
      } else {
        def.paths.forEach((path, i) => {
          add(this.geo(`${type}-trough-${i}`, () => troughGeometry(path.points, PLATE_TOP)), mat('trough'));
        });
      }
      if (type === 'start') this.addFlag(add, mat);
      if (type === 'cannon') this.addCannon(group, mat, castShadow, def.paths[0]!);
      if (type === 'catcher') this.addCatcher(add, mat);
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

  /**
   * Lift: troughs in at the bottom and out at the top, joined by a glass tube
   * with a spiral inside. The vertical part of the path is the tube, not a trough.
   */
  private addLift(add: AddFn, mat: (k: MatKey) => Material, path: PathDef): void {
    const pts = path.points;
    const centred = (i: number): boolean => Math.abs(pts[i]!.x) < 1e-6 && Math.abs(pts[i]!.z) < 1e-6;
    let i0 = 0;
    while (!centred(i0)) i0++;
    let i1 = pts.length - 1;
    while (centred(i1 - 1)) i1--;
    const top = LIFT_RISE * LEVEL_HEIGHT;
    add(this.geo('lift-in', () => troughGeometry(pts.slice(0, i0 + 1), PLATE_TOP)), mat('trough'));
    // The top trough is a chunky shelf so it reads as held up by the tower.
    add(this.geo('lift-out', () => troughGeometry(pts.slice(i1), top - 0.3)), mat('trough'));
    const tubeH = top + 0.45;
    add(this.geo('lift-hub', () => new CylinderGeometry(0.42, 0.46, 0.14, 24).translate(0, PLATE_TOP + 0.07, 0)), mat('body'));
    add(this.geo('lift-glass', () => new CylinderGeometry(0.4, 0.4, tubeH, 24, 1, true).translate(0, tubeH / 2 - 0.02, 0)), mat('glass'));
    add(
      this.geo('lift-spiral', () => {
        const turns = 3;
        const n = 48;
        const c: Vector3[] = [];
        for (let k = 0; k <= n; k++) {
          const a = (k / n) * turns * Math.PI * 2;
          c.push(new Vector3(Math.cos(a) * 0.3, 0.1 + (top + 0.1) * (k / n), Math.sin(a) * 0.3));
        }
        return new TubeGeometry(new CatmullRomCurve3(c), 160, 0.045, 6, false);
      }),
      mat('ring'),
    );
    add(this.geo('lift-cap', () => new TorusGeometry(0.4, 0.05, 8, 24).rotateX(Math.PI / 2).translate(0, tubeH - 0.02, 0)), mat('body'));
    add(this.geo('lift-arrow', () => new ConeGeometry(0.17, 0.3, 4).translate(0, tubeH + 0.2, 0)), mat('ring'));
  }

  /** Cannon: chunky barrel tilted up to the launch angle, on a little cradle with wheels. */
  private addCannon(group: Group, mat: (k: MatKey) => Material, shadow: boolean, path: PathDef): void {
    const v = path.launch ?? { x: 1, y: 1, z: 0 };
    const elevation = Math.atan2(v.y, Math.hypot(v.x, v.z));
    const yaw = new Group();
    yaw.rotation.y = -sideAngle(0);
    const pitch = new Group();
    pitch.position.set(0, CANNON_MUZZLE + MARBLE_RADIUS, 0);
    pitch.rotation.z = elevation;
    pitch.scale.setScalar(1.18);
    yaw.add(pitch);
    group.add(yaw);
    const barrel = new Mesh(this.geo('cannon-barrel', () => barrelGeometry()), mat('barrel'));
    barrel.castShadow = barrel.receiveShadow = shadow;
    pitch.add(barrel);
    const rim = new Mesh(this.geo('cannon-rim', () => new TorusGeometry(0.25, 0.05, 8, 20).rotateY(Math.PI / 2).translate(0.62, 0, 0)), mat('ring'));
    pitch.add(rim);
    for (const side of [-1, 1]) {
      const wheel = new Mesh(this.geo('cannon-wheel', () => new CylinderGeometry(0.2, 0.2, 0.1, 18).rotateX(Math.PI / 2)), mat('body'));
      wheel.position.set(0.02, 0.16, side * 0.3);
      wheel.castShadow = shadow;
      yaw.add(wheel);
    }
  }

  /**
   * Trampoline: frame ring, springs and a round pad whose top sits at TRAMPOLINE_PAD,
   * with a bold arrow painted toward side 0 (the bounce direction).
   */
  private addTrampoline(add: AddFn, mat: (k: MatKey) => Material): void {
    const R = TRAMPOLINE_RADIUS;
    const top = TRAMPOLINE_PAD;
    const frameY = top - 0.05;
    add(this.geo('tramp-frame', () => new TorusGeometry(R + 0.04, 0.075, 10, 40).rotateX(Math.PI / 2).translate(0, frameY, 0)), mat('ring'));
    add(this.geo('tramp-pad', () => new CylinderGeometry(R, R, 0.05, 40).translate(0, top - 0.025, 0)), mat('pad'));
    add(this.geo('tramp-hub', () => new CylinderGeometry(0.18, 0.22, 0.1, 16).translate(0, PLATE_TOP + 0.05, 0)), mat('spring'));
    const springGeo = this.geo('tramp-spring', () => {
      const n = 40;
      const c: Vector3[] = [];
      const h = frameY - 0.06 - PLATE_TOP;
      for (let k = 0; k <= n; k++) {
        const a = (k / n) * 4 * Math.PI * 2;
        c.push(new Vector3(Math.cos(a) * 0.055, (k / n) * h, Math.sin(a) * 0.055));
      }
      return new TubeGeometry(new CatmullRomCurve3(c), 120, 0.02, 5, false);
    });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      add(springGeo, mat('spring'), Math.cos(a) * (R - 0.02), PLATE_TOP, Math.sin(a) * (R - 0.02));
    }
    // Arrow lying on the pad, pointing along side 0.
    add(
      this.geo('tramp-arrow', () => {
        const s = new Shape();
        s.moveTo(-0.5, -0.14);
        s.lineTo(0.08, -0.14);
        s.lineTo(0.08, -0.36);
        s.lineTo(0.58, 0);
        s.lineTo(0.08, 0.36);
        s.lineTo(0.08, 0.14);
        s.lineTo(-0.5, 0.14);
        s.closePath();
        return new ShapeGeometry(s).rotateX(-Math.PI / 2).rotateY(-sideAngle(0)).translate(0, top + 0.012, 0);
      }),
      mat('arrow'),
    );
  }

  /** Catcher: a wide funnel with an opening on side 0 for the out-trough. */
  private addCatcher(add: AddFn, mat: (k: MatKey) => Material): void {
    add(this.geo('catcher-troughs', () => troughGeometry(pieceDef('catcher').paths[0]!.points, PLATE_TOP)), mat('trough'));
    add(this.geo('catcher-funnel', () => funnelGeometry()), mat('body'));
    add(
      this.geo('catcher-rim', () => new TorusGeometry(CATCHER_RADIUS + 0.04, 0.045, 8, 36).rotateX(Math.PI / 2).translate(0, CATCHER_MOUTH, 0)),
      mat('pole'),
    );
  }

  private addFlag(
    add: AddFn,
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
      barrel: COLORS.barrel,
      glass: COLORS.glass,
      pad: COLORS.trampolinePad,
      arrow: COLORS.trampolineArrow,
      spring: COLORS.spring,
    }[key];
    const std = new MeshStandardMaterial({
      color: variant === 'bad' ? COLORS.ghostBad : base,
      roughness: key === 'ring' ? 0.35 : 0.65,
      metalness: key === 'ring' ? 0.4 : 0.0,
      side: DoubleSide,
    });
    if (key === 'glass') {
      std.transparent = true;
      std.opacity = variant === 'solid' ? 0.28 : 0.2;
      std.depthWrite = false;
      std.roughness = 0.1;
    } else if (variant !== 'solid') {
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
    this.next?.dispose();
    this.next = null;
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

/** Hollow barrel along +x: closed at the back, open at the muzzle (x = 0.62). */
function barrelGeometry(): BufferGeometry {
  const pts = [
    new Vector2(0, -0.34),
    new Vector2(0.24, -0.34),
    new Vector2(0.32, -0.2),
    new Vector2(0.28, 0.1),
    new Vector2(0.25, 0.62),
    new Vector2(0.19, 0.62),
    new Vector2(0.19, 0.0),
    new Vector2(0, 0.0),
  ];
  return new LatheGeometry(pts, 24).rotateZ(-Math.PI / 2);
}

/** Funnel shell as a lathe, leaving a wedge open towards side 0 (lathe angle 120°). */
function funnelGeometry(): BufferGeometry {
  const pts = [
    new Vector2(0.14, 0.08),
    new Vector2(CATCHER_RADIUS, CATCHER_MOUTH),
    new Vector2(CATCHER_RADIUS + 0.06, CATCHER_MOUTH),
    new Vector2(CATCHER_RADIUS + 0.06, CATCHER_MOUTH - 0.06),
    new Vector2(0.3, PLATE_TOP),
  ];
  const half = (30 * Math.PI) / 180;
  const centre = (2 * Math.PI) / 3;
  return new LatheGeometry(pts, 36, centre + half, Math.PI * 2 - 2 * half);
}
