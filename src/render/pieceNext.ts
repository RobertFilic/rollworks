/**
 * Piece meshes for the 'next' look: crisp plates, rounded troughs, satin ceramic materials and
 * restrained machines (cannon, lift, catcher, trampoline, start tower, goal cup).
 *
 * Same local frame and the same PathDef-following troughs as the classic builder, so the marble
 * rides exactly where the simulation says. Geometry and materials are cached per type for the
 * current quality tier and shared by every piece; `dispose()` frees them (the factory rebuilds a
 * NextPieces when the tier changes).
 */
import {
  BufferGeometry,
  Float32BufferAttribute,
  type Object3D,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Material,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  type Texture,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LEVEL_HEIGHT, MARBLE_RADIUS } from '../core/constants';
import { sideAngle } from '../core/hex';
import type { PathDef, PieceType } from '../core/types';
import { CANNON_MUZZLE, CATCHER_MOUTH, CATCHER_RADIUS, GOAL_CUP_DEPTH, LIFT_RISE, TRAMPOLINE_PAD, TRAMPOLINE_RADIUS, pieceDef } from '../track/pieces';
import { COLORS, PIECE_COLORS } from './palette';
import { PLATE_BOTTOM, PLATE_DEPTH, PLATE_RADIUS, PLATE_TOP, type PieceParts, type PieceVariant, type PieceView } from './pieceCommon';
import { bevelPlate, lathe, pillarCollar, pillarFoot, pillarShaft, tintLathe } from './shapesNext';
import type { Quality } from './settings';
import { roundTroughGeometry } from './troughNext';

const GOAL_HOLE = 0.46;
const GOAL_BOTTOM = -0.34;
const PILLAR_R = 0.13;
/** Pieces tall enough to be worth a shadow on the lower tiers. */
const TALL: ReadonlySet<PieceType> = new Set<PieceType>(['start', 'lift']);

type Finish = 'toy' | 'gold' | 'wood' | 'glass' | 'fabric' | 'glow' | 'dark';
type AddFn = (geo: BufferGeometry, m: Material, x?: number, y?: number, z?: number) => Mesh;
type MatFn = (finish: Finish, color: number, opts?: { vc?: boolean; front?: boolean }) => Material;

const lighten = (hex: number, t: number): number => new Color(hex).lerp(new Color(0xffffff), t).getHex();
const darken = (hex: number, t: number): number => new Color(hex).lerp(new Color(0x101018), t).getHex();

export class NextPieces {
  private readonly geos = new Map<string, BufferGeometry>();
  private readonly mats = new Map<string, Material>();
  private readonly rich: boolean;
  /** Fine bevels and trough profiles on high only. */
  private readonly fine: boolean;

  constructor(
    readonly quality: Quality,
    private readonly env: Texture | null,
  ) {
    this.rich = quality !== 'low';
    this.fine = quality === 'high';
  }

  /** Parts of the piece being built (create() hands them to the view). */
  private parts: PieceParts = {};

  create(type: PieceType, variant: PieceVariant = 'solid'): PieceView {
    const group = new Group();
    const parts: PieceParts = (this.parts = {});
    const solid = variant === 'solid';
    const add: AddFn = (geo, m, x = 0, y = 0, z = 0) => {
      const mesh = new Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = solid;
      mesh.receiveShadow = solid;
      group.add(mesh);
      return mesh;
    };
    const mat: MatFn = (finish, color, opts) => this.material(finish, color, variant, opts);
    const body = PIECE_COLORS[type];
    const troughColor = lighten(body, 0.42);
    const plateMat = mat('toy', body, { front: true });
    const troughMat = mat('toy', troughColor, { vc: true, front: true });
    const def = pieceDef(type);

    if (type === 'goal') {
      add(this.geo('goal-plate', () => goalPlate()), plateMat);
      add(this.geo('goal-cup', () => goalCup(this.seg(32))), mat('toy', 0xffffff, { vc: true }));
      add(this.geo('goal-rim', () => this.torus(GOAL_HOLE + 0.045, 0.05, 10, this.seg(40)).rotateX(Math.PI / 2)), mat('gold', COLORS.ring), 0, PLATE_TOP + 0.015, 0);
    } else {
      add(this.geo('plate', () => bevelPlate(PLATE_RADIUS, PLATE_BOTTOM, PLATE_DEPTH, 0, this.fine)), plateMat);
      if (type === 'trampoline') this.addTrampoline(add, mat, body);
      else if (type === 'lift') this.addLift(add, mat, def.paths[0]!, troughMat, body);
      else {
        def.paths.forEach((path, i) => {
          add(this.geo(`${type}-trough-${i}`, () => roundTroughGeometry(path.points, PLATE_TOP, this.fine)), troughMat);
        });
      }
      if (type === 'start') this.addTower(add, mat, body);
      if (type === 'cannon') this.addCannon(group, mat, solid);
      if (type === 'catcher') this.addCatcher(add, mat, body, troughMat);
    }

    const keep = new Set<Object3D>();
    if (parts.barrel) keep.add(parts.barrel);
    for (const o of [...(parts.pad ?? []), ...(parts.spirals ?? []), ...(parts.rim ? [parts.rim] : [])]) keep.add(o);
    // Animated decorations are small and thin: they never cast (every caster is a second draw in the shadow pass).
    for (const o of keep) if (o !== parts.barrel) o.castShadow = false;
    this.bake(group, 'root', type, variant, keep);
    // The barrel turns as one: its own parts merge in its frame.
    if (parts.barrel) this.bake(parts.barrel, 'barrel', type, variant, new Set());

    // Pillar: shaft + rounded collar under the plate + a little foot on the ground.
    const pillar = new Group();
    pillar.position.y = PLATE_BOTTOM;
    pillar.visible = false;
    const pm = mat('toy', COLORS.pillar);
    const shaft = new Mesh(this.geo('pillar-shaft', () => pillarShaft(PILLAR_R)), pm);
    const collar = new Mesh(this.geo('pillar-collar', () => pillarCollar(PILLAR_R)), pm);
    const foot = new Mesh(this.geo('pillar-foot', () => pillarFoot(PILLAR_R)), pm);
    shaft.castShadow = solid;
    for (const m of [shaft, collar, foot]) pillar.add(m);
    group.add(pillar);

    return {
      group,
      parts,
      setSupport(length: number) {
        pillar.visible = length > 0.02;
        shaft.scale.y = Math.max(length, 0.001);
        foot.position.y = -length;
      },
    };
  }

  /** Lift: in-trough, glass tube with a bright spiral, a cap, and a shelf out at the top. */
  private addLift(add: AddFn, mat: MatFn, path: PathDef, troughMat: Material, body: number): void {
    const pts = path.points;
    const centred = (i: number): boolean => Math.abs(pts[i]!.x) < 1e-6 && Math.abs(pts[i]!.z) < 1e-6;
    let i0 = 0;
    while (!centred(i0)) i0++;
    let i1 = pts.length - 1;
    while (centred(i1 - 1)) i1--;
    const top = LIFT_RISE * LEVEL_HEIGHT;
    const tubeH = top + 0.45;
    add(this.geo('lift-in', () => roundTroughGeometry(pts.slice(0, i0 + 1), PLATE_TOP, this.fine)), troughMat);
    add(this.geo('lift-out', () => roundTroughGeometry(pts.slice(i1), top - 0.3, this.fine)), troughMat);
    add(
      this.geo('lift-hub', () =>
        lathe(
          [
            [0, 0],
            [0.5, 0],
            [0.53, 0.03],
            [0.51, 0.1],
            [0.45, 0.14],
            [0, 0.14],
          ],
          this.seg(32),
        ).translate(0, PLATE_TOP, 0),
      ),
      mat('toy', body),
    );
    add(this.geo('lift-glass', () => new CylinderGeometry(0.4, 0.4, tubeH, this.seg(32), 1, true).translate(0, tubeH / 2 - 0.02, 0)), mat('glass', COLORS.glass));
    const spiral = this.geo('lift-spiral', () => {
      const turns = 3;
      const n = 48;
      const c: Vector3[] = [];
      for (let k = 0; k <= n; k++) {
        const a = (k / n) * turns * Math.PI * 2;
        c.push(new Vector3(Math.cos(a) * 0.29, 0.1 + (top + 0.1) * (k / n), Math.sin(a) * 0.29));
      }
      return new TubeGeometry(new CatmullRomCurve3(c), this.quality === 'high' ? 64 : this.quality === 'medium' ? 36 : 28, 0.05, this.quality === 'high' ? 6 : 5, false);
    });
    const s1 = add(spiral, mat('glow', 0xd9a35a));
    // One glowing strand: a second would be one more draw call per lift.
    this.parts.spirals = [s1];
    add(
      this.geo('lift-cap', () =>
        lathe(
          [
            [0.44, 0],
            [0.46, 0.03],
            [0.44, 0.07],
            [0.34, 0.12],
            [0.18, 0.17],
            [0, 0.19],
          ],
          this.seg(32),
        ).translate(0, tubeH - 0.04, 0),
      ),
      mat('toy', body),
    );
    add(this.geo('lift-capring', () => this.torus(0.42, 0.04, 10, 32).rotateX(Math.PI / 2).translate(0, tubeH - 0.03, 0)), mat('gold', COLORS.ring));
    add(this.geo('lift-knob', () => new SphereGeometry(0.07, 14, 10).translate(0, tubeH + 0.17, 0)), mat('gold', COLORS.ring));
  }

  /**
   * Cannon: a chunky brass barrel tilted to the real launch angle with a dark bore and bright
   * muzzle ring, on an axle between two big wooden wheels. Points toward side 0.
   */
  private addCannon(group: Group, mat: MatFn, shadow: boolean): void {
    const path = pieceDef('cannon').paths[0]!;
    const v = path.launch ?? { x: 1, y: 1, z: 0 };
    const elevation = Math.atan2(v.y, Math.hypot(v.x, v.z));
    const yaw = new Group();
    yaw.rotation.y = -sideAngle(0);
    const pitch = new Group();
    pitch.position.set(0, CANNON_MUZZLE + MARBLE_RADIUS, 0);
    pitch.rotation.z = elevation;
    pitch.scale.setScalar(1.45);
    yaw.add(pitch);
    this.parts.barrel = pitch;
    group.add(yaw);
    const put = (parent: Group, geo: BufferGeometry, m: Material, x = 0, y = 0, z = 0): Mesh => {
      const mesh = new Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = shadow;
      parent.add(mesh);
      return mesh;
    };
    const along = (g: BufferGeometry): BufferGeometry => g.rotateZ(-Math.PI / 2);
    put(
      pitch,
      this.geo('cannon-barrel', () =>
        along(
          lathe(
            [
              [0, -0.31],
              [0.13, -0.3],
              [0.25, -0.25],
              [0.31, -0.17],
              [0.32, -0.08],
              [0.315, 0.0],
              [0.3, 0.35],
              [0.275, 0.64],
              [0.31, 0.7],
              [0.335, 0.78],
              [0.305, 0.8],
              [0.21, 0.8],
            ],
            this.seg(32),
          ),
        ),
      ),
      mat('gold', 0xc49a52),
    );
    put(pitch, this.geo('cannon-knob', () => new SphereGeometry(0.1, ...this.sphereSegs(14, 10)).translate(-0.37, 0, 0)), mat('toy', PIECE_COLORS.cannon));
    put(pitch, this.geo('cannon-bore', () => along(lathe([[0, -0.05], [0.205, -0.05], [0.205, 0.79]], this.seg(24)))), mat('dark', 0x1a1c24));
    const ring = (a: number, r: number, t: number): BufferGeometry => this.torus(r, t, 10, 32).rotateY(Math.PI / 2).translate(a, 0, 0);
    put(pitch, this.geo('cannon-muzzle', () => ring(0.8, 0.31, 0.04)), mat('toy', PIECE_COLORS.cannon));
    put(pitch, this.geo('cannon-band', () => ring(0.12, 0.322, 0.035)), mat('toy', PIECE_COLORS.cannon));
    
    // Axle and wheels (in the yaw frame, so they stay level).
    const wy = 0.34;
    put(yaw, this.geo('cannon-axle', () => new CylinderGeometry(0.06, 0.06, 1.3, 10).rotateX(Math.PI / 2)), mat('wood', 0x59616c), 0, wy, 0);
    for (const s of [-1, 1]) {
      put(yaw, this.geo('cannon-wheel', () => new CylinderGeometry(0.38, 0.38, 0.2, this.seg(24)).rotateX(Math.PI / 2)), mat('wood', 0x8e98a2), 0, wy, s * 0.6);
      put(yaw, this.geo('cannon-tyre', () => this.torus(0.38, 0.035, 8, 28)), mat('dark', 0x3a414b), 0, wy, s * 0.6);
      put(yaw, this.geo('cannon-hub', () => new CylinderGeometry(0.13, 0.13, 0.26, 14).rotateX(Math.PI / 2)), mat('gold', COLORS.ring), 0, wy, s * 0.6);
    }
    // A little pile of cannonballs in front of it: says "cannon" even when the barrel is seen end-on.
    const ball = this.geo('cannon-ball', () => new SphereGeometry(0.1, ...this.sphereSegs(16, 12)));
    const ballMat = mat('toy', 0x353b46);
    put(yaw, ball, ballMat, 0.62, PLATE_TOP + 0.1, -0.11);
    put(yaw, ball, ballMat, 0.62, PLATE_TOP + 0.1, 0.11);
    put(yaw, ball, ballMat, 0.62, PLATE_TOP + 0.27, 0);
  }

  /** Trampoline: fabric pad with a sturdy rim, little springs and the bold arrow toward side 0. */
  private addTrampoline(add: AddFn, mat: MatFn, body: number): void {
    const R = TRAMPOLINE_RADIUS;
    const top = TRAMPOLINE_PAD;
    const frameY = top - 0.05;
    add(this.geo('tramp-frame', () => this.torus(R + 0.04, 0.085, 12, this.seg(48)).rotateX(Math.PI / 2).translate(0, frameY, 0)), mat('toy', body));
    const padMesh = add(
      this.geo('tramp-pad', () =>
        lathe(
          [
            [0, top],
            [R - 0.08, top],
            [R - 0.02, top - 0.012],
            [R + 0.0, top - 0.05],
            [R - 0.02, top - 0.1],
            [0, top - 0.1],
          ],
          this.seg(48),
        ),
      ),
      mat('fabric', COLORS.trampolinePad),
    );
    add(this.geo('tramp-hub', () => new CylinderGeometry(0.18, 0.22, 0.1, 16).translate(0, PLATE_TOP + 0.05, 0)), mat('gold', COLORS.ring));
    const springGeo = this.geo('tramp-spring', () => {
      const n = 24;
      const c: Vector3[] = [];
      const h = frameY - 0.06 - PLATE_TOP;
      for (let k = 0; k <= n; k++) {
        const a = (k / n) * 4 * Math.PI * 2;
        c.push(new Vector3(Math.cos(a) * 0.06, (k / n) * h, Math.sin(a) * 0.06));
      }
      return new TubeGeometry(new CatmullRomCurve3(c), this.quality === 'high' ? 32 : 20, 0.024, 4, false);
    });
    const springMat = mat('gold', 0xcdd2d8);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      add(springGeo, springMat, Math.cos(a) * (R - 0.02), PLATE_TOP, Math.sin(a) * (R - 0.02));
    }
    const arrow = (grow: number): Shape => {
      const s = new Shape();
      const g = grow;
      s.moveTo(-0.5 - g, -0.14 - g);
      s.lineTo(0.08, -0.14 - g);
      s.lineTo(0.08, -0.36 - g);
      s.lineTo(0.58 + g * 1.6, 0);
      s.lineTo(0.08, 0.36 + g);
      s.lineTo(0.08, 0.14 + g);
      s.lineTo(-0.5 - g, 0.14 + g);
      s.closePath();
      return s;
    };
    const lay = (s: Shape, y: number): BufferGeometry => new ShapeGeometry(s).rotateX(-Math.PI / 2).rotateY(-sideAngle(0)).translate(0, y, 0);
    const arrowMesh = add(this.geo('tramp-arrow', () => lay(arrow(0), top + 0.014)), mat('glow', COLORS.trampolineArrow));
    // No dark outline under the arrow: it would be one more draw call per trampoline.
    this.parts.pad = [padMesh, arrowMesh];
  }

  /** Catcher: a funnel with a rounded rim lip and a dark throat, plus the out-trough. */
  private addCatcher(add: AddFn, mat: MatFn, body: number, troughMat: Material): void {
    add(this.geo('catcher-troughs', () => roundTroughGeometry(pieceDef('catcher').paths[0]!.points, PLATE_TOP, this.fine)), troughMat);
    add(this.geo('catcher-funnel', () => funnelGeometry(this.seg(40))), mat('toy', 0xffffff, { vc: true }));
    this.parts.rim = add(this.geo('catcher-rim', () => this.torus(CATCHER_RADIUS + 0.03, 0.05, 12, 40).rotateX(Math.PI / 2).translate(0, CATCHER_MOUTH + 0.005, 0)), mat('toy', lighten(body, 0.45)));
  }

  /** Start: a little round tower with a roof and a flag, behind the exit so it never hides the ramp. */
  private addTower(add: AddFn, mat: MatFn, body: number): void {
    const a = sideAngle(0) + Math.PI;
    const px = Math.cos(a) * 0.62;
    const pz = Math.sin(a) * 0.62;
    const y0 = PLATE_TOP;
    add(
      this.geo('tower-body', () =>
        lathe(
          [
            [0, 0],
            [0.27, 0],
            [0.28, 0.03],
            [0.24, 0.09],
            [0.215, 0.16],
            [0.215, 0.72],
            [0.27, 0.78],
            [0.29, 0.84],
            [0.26, 0.88],
            [0, 0.88],
          ],
          this.seg(28),
        ),
      ),
      mat('toy', body),
      px,
      y0,
      pz,
    );
    add(this.geo('tower-band', () => this.torus(0.225, 0.025, 8, 28).rotateX(Math.PI / 2).translate(0, 0.45, 0)), mat('toy', lighten(body, 0.5)), px, y0, pz);
    add(this.geo('tower-door', () => new SphereGeometry(0.075, 12, 10).scale(1, 1.5, 0.5).translate(0.21, 0.14, 0)), mat('dark', 0x2a2d38), px, y0, pz).rotation.y = -a + Math.PI;
    add(this.geo('tower-roof', () => new ConeGeometry(0.33, 0.34, 20).translate(0, 0.17, 0)), mat('toy', 0x6d7886), px, y0 + 0.86, pz);
    add(this.geo('tower-pole', () => new CylinderGeometry(0.018, 0.018, 0.4, 8).translate(0, 0.2, 0)), mat('gold', 0xd7d3c8), px, y0 + 1.16, pz);
    const flag = add(this.geo('tower-flag', () => flagGeometry()), mat('toy', COLORS.flag), px, y0 + 1.3, pz);
    flag.rotation.y = -a + Math.PI / 2;
    // Spawn marker: a little ring where the marble starts.
    add(this.geo('start-ring', () => this.torus(0.225, 0.025, 10, 32).rotateX(Math.PI / 2)), mat('gold', COLORS.ring), 0, LEVEL_HEIGHT + 0.02, 0);
  }

  /** Radial segments: full on medium/high, about two thirds on low. */
  private seg(n: number): number {
    const f = this.quality === 'high' ? 0.55 : this.quality === 'medium' ? 0.55 : 0.5;
    return Math.max(8, Math.round(n * f));
  }

  /** Torus with the tube cross-section thinned on the lower tiers as well. */
  private torus(radius: number, tube: number, radial: number, tubular: number): TorusGeometry {
    return new TorusGeometry(radius, tube, Math.max(5, Math.round(radial * (this.fine ? 0.7 : 0.6))), this.seg(tubular));
  }

  private sphereSegs(w: number, h: number): [number, number] {
    const k = this.quality === 'high' ? 0.8 : 0.65;
    return [Math.max(8, Math.round(w * k)), Math.max(6, Math.round(h * k))];
  }

  /**
   * Merge the static meshes under `parent` (not the ones in `keep`, which animate) so a piece costs
   * a handful of draw calls instead of one per decoration. Meshes are grouped by finish; their
   * colours are baked into vertex colours, so toy plastic of any colour is one mesh. Merged
   * geometry is cached per piece type and shared by every piece (and every variant) of it.
   */
  private bake(parent: Object3D, slot: string, type: PieceType, variant: PieceVariant, keep: ReadonlySet<Object3D>): void {
    const solid = variant === 'solid';
    const buckets = new Map<string, { meshes: Mesh[]; mat: Material; cast: boolean }>();
    for (const child of [...parent.children]) {
      if (keep.has(child)) continue;
      if (child.type === 'Group') {
        this.bake(child, `${slot}/${child.name || buckets.size}`, type, variant, keep);
        continue;
      }
      const mesh = child as Mesh;
      const info = (mesh.material as Material).userData.bake as { finish: Finish; color: number; vc: boolean; front: boolean } | undefined;
      if (!mesh.isMesh || !info) continue;
      const flat = info.finish === 'glow' || info.finish === 'glass';
      // Wood and dark parts and the small gold trims are drawn as toy plastic (their colour is baked into the
      // vertices): fewer draw calls (and shadow casters) per machine. The cannon's brass barrel keeps its metal.
      const lowFold = !flat && (info.finish === 'wood' || info.finish === 'dark' || (info.finish === 'gold' && slot !== 'barrel'));
      // The barrel is one brass mesh: its rings, knob and bore take the brass material.
      const finish: Finish = slot === 'barrel' && !flat ? 'gold' : lowFold ? 'toy' : info.finish;
      const key = flat ? `${info.finish}|${info.color}` : finish;
      let b = buckets.get(key);
      if (!b) {
        const mat = flat ? (mesh.material as Material) : this.material(finish, 0xffffff, variant, { vc: true });
        // Shadow casters are kept few (each is a draw in the shadow pass): the plate and trough, and the
        // barrel. Small decorations (wheels, balls, springs, tower) don't need to throw shadows.
        // The barrel throws one shadow (its brass body); of the rest only the tall machines cast from their base:
        // flat plates and troughs add little shadow and every caster is a second draw call and a second pass over its triangles.
        const cast = solid && (slot === 'barrel' ? finish === 'gold' : (finish === 'toy' || finish === 'wood') && TALL.has(type));
        b = { meshes: [], mat, cast };
        buckets.set(key, b);
      }
      b.meshes.push(mesh);
    }
    for (const [key, b] of buckets) {
      const cacheKey = `merged|${type}|${slot}|${key}|${variant === 'bad' ? 'bad' : 'col'}`;
      let g = this.geos.get(cacheKey);
      if (!g) {
        const parts: BufferGeometry[] = [];
        const tint = new Color();
        for (const mesh of b.meshes) {
          const info = (mesh.material as Material).userData.bake as { finish: Finish; color: number; vc: boolean };
          let pg = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
          mesh.updateMatrix();
          pg.applyMatrix4(mesh.matrix);
          pg.deleteAttribute('uv');
          const n = pg.getAttribute('position').count;
          const col = new Float32Array(n * 3);
          const flat = info.finish === 'glow' || info.finish === 'glass';
          // 'bad' variants are tinted by the material colour instead.
          tint.setHex(flat || variant === 'bad' ? 0xffffff : info.color);
          const src = info.vc ? pg.getAttribute('color') : null;
          for (let i = 0; i < n; i++) {
            col[i * 3] = tint.r * (src ? src.getX(i) : 1);
            col[i * 3 + 1] = tint.g * (src ? src.getY(i) : 1);
            col[i * 3 + 2] = tint.b * (src ? src.getZ(i) : 1);
          }
          pg.setAttribute('color', new Float32BufferAttribute(col, 3));
          if (!pg.getAttribute('normal')) pg.computeVertexNormals();
          parts.push(pg);
        }
        g = mergeGeometries(parts, false) ?? parts[0]!;
        if (g !== parts[0]) parts.forEach((q) => q.dispose());
        this.geos.set(cacheKey, g);
      }
      const merged = new Mesh(g, b.mat);
      merged.castShadow = b.cast;
      merged.receiveShadow = solid;
      for (const m of b.meshes) parent.remove(m);
      parent.add(merged);
    }
  }

  private geo(key: string, make: () => BufferGeometry): BufferGeometry {
    let g = this.geos.get(key);
    if (!g) {
      g = make();
      this.geos.set(key, g);
    }
    return g;
  }

  private material(finish: Finish, color: number, variant: PieceVariant, opts?: { vc?: boolean; front?: boolean }): Material {
    const id = `${finish}|${color}|${variant}|${opts?.vc ? 1 : 0}|${opts?.front ? 1 : 0}`;
    let m = this.mats.get(id);
    if (m) return m;
    const c = variant === 'bad' ? COLORS.ghostBad : color;
    const common = { color: c, vertexColors: opts?.vc ?? false, envMap: this.env, ...(opts?.front && variant === 'solid' ? {} : { side: DoubleSide }) };
    let blend = variant !== 'solid';
    switch (finish) {
      case 'toy':
        m = this.rich
          ? new MeshPhysicalMaterial({ ...common, roughness: 0.52, metalness: 0, clearcoat: 0.28, clearcoatRoughness: 0.38, envMapIntensity: 0.28 })
          : new MeshStandardMaterial({ ...common, roughness: 0.55, metalness: 0, envMapIntensity: 0.22 });
        break;
      case 'gold':
        m = new MeshStandardMaterial({ ...common, roughness: 0.38, metalness: 0.62, envMapIntensity: 0.8 });
        break;
      case 'wood':
        m = new MeshStandardMaterial({ ...common, roughness: 0.78, metalness: 0, envMapIntensity: 0.25 });
        break;
      case 'dark':
        m = new MeshStandardMaterial({ ...common, roughness: 0.9, metalness: 0, envMapIntensity: 0.1 });
        break;
      case 'glow':
        m = new MeshStandardMaterial({ ...common, roughness: 0.5, metalness: 0, emissive: c, emissiveIntensity: 0.38, envMapIntensity: 0.2 });
        break;
      case 'fabric':
        m = this.rich
          ? new MeshPhysicalMaterial({ ...common, roughness: 0.78, metalness: 0, sheen: 1, sheenRoughness: 0.45, sheenColor: new Color(0x9fb0d0), envMapIntensity: 0.25 })
          : new MeshStandardMaterial({ ...common, roughness: 0.75, metalness: 0, envMapIntensity: 0.25 });
        break;
      case 'glass':
        m = this.rich
          ? new MeshPhysicalMaterial({ ...common, roughness: 0.05, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.8 })
          : new MeshStandardMaterial({ ...common, roughness: 0.1, metalness: 0, envMapIntensity: 0.6 });
        m.transparent = true;
        m.opacity = variant === 'solid' ? 0.34 : 0.2;
        m.depthWrite = false;
        // One draw for the two faces of the tube (three would draw back then front: a second call per lift).
        m.forceSinglePass = true;
        blend = false;
        break;
    }
    if (blend) {
      m.transparent = true;
      m.opacity = variant === 'bad' ? 0.55 : 0.6;
      m.depthWrite = false;
    }
    m.userData.bake = { finish, color: c, vc: opts?.vc ?? false, front: !!(opts?.front && variant === 'solid') };
    this.mats.set(id, m);
    return m;
  }

  dispose(): void {
    for (const g of this.geos.values()) g.dispose();
    for (const m of this.mats.values()) m.dispose();
    this.geos.clear();
    this.mats.clear();
  }
}

/** Goal plate: soft-edged hex with the round opening, reaching down through the ground tile. */
function goalPlate(): BufferGeometry {
  return bevelPlate(PLATE_RADIUS, GOAL_BOTTOM, PLATE_TOP - GOAL_BOTTOM, GOAL_HOLE);
}

/** Cup under the goal's hole: pinkish at the lip, dark in the bottom. */
function goalCup(segs: number): BufferGeometry {
  const d = GOAL_CUP_DEPTH;
  const g = lathe(
    [
      [0, PLATE_TOP - d - 0.04],
      [0.18, PLATE_TOP - d - 0.035],
      [0.34, PLATE_TOP - d * 0.55],
      [GOAL_HOLE + 0.01, PLATE_TOP],
    ],
    segs,
  );
  return tintLathe(g, [0x15131a, 0x221c28, 0x40343f, 0x6a5560]);
}

/** Funnel shell, open as a wedge toward side 0 (lathe angle 120°), with an inner gradient. */
function funnelGeometry(segs: number): BufferGeometry {
  const R = CATCHER_RADIUS;
  const m = CATCHER_MOUTH;
  const pts: Array<[number, number]> = [];
  const cols: number[] = [];
  pts.push([0.0, 0.07]);
  cols.push(0x2c3a22);
  const N = 6;
  for (let k = 0; k <= N; k++) {
    const t = k / N;
    pts.push([0.14 + (R - 0.14) * t, 0.1 + (m - 0.1) * Math.pow(t, 1.6)]);
    cols.push(new Color(0x42562f).lerp(new Color(0xd0d9a2), Math.pow(t, 0.8)).getHex());
  }
  pts.push([R + 0.03, m + 0.02], [R + 0.05, m - 0.015], [R + 0.03, m - 0.06], [0.42, PLATE_TOP + 0.08], [0.3, PLATE_TOP]);
  cols.push(0xe2e8bc, 0xc3cf8c, PIECE_COLORS.catcher, PIECE_COLORS.catcher, darken(PIECE_COLORS.catcher, 0.15));
  const half = (30 * Math.PI) / 180;
  const centre = (2 * Math.PI) / 3;
  return tintLathe(lathe(pts, segs, centre + half, Math.PI * 2 - 2 * half), cols);
}

/** Swallow-tail pennant, standing in the xy plane. */
function flagGeometry(): BufferGeometry {
  const s = new Shape();
  s.moveTo(0, 0);
  s.lineTo(0.42, 0.04);
  s.lineTo(0.34, 0.14);
  s.lineTo(0.42, 0.24);
  s.lineTo(0, 0.28);
  s.closePath();
  return new ShapeGeometry(s);
}
