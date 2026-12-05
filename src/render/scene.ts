/**
 * The three.js scene: renderer, lights, board, piece views, ghost, marble.
 * Owns every GPU resource it creates and frees them in dispose().
 */
import {
  NeutralToneMapping,
  Color,
  DirectionalLight,
  Fog,
  NoToneMapping,
  HemisphereLight,
  type Object3D,
  PCFShadowMap,
  PMREMGenerator,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  Path,
  Raycaster,
  Shape,
  ShapeGeometry,
  Scene,
  Texture,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { LEVEL_HEIGHT } from '../core/constants';
import { corner, hexDistance, hexKey, hexToWorld, rotToYaw } from '../core/hex';
import type { Bell, Hex, Placement, TerrainTile, Vec3 } from '../core/types';
import type { Preview } from '../build/buildState';
import { pieceDef } from '../track/pieces';
import { IsoCamera, type Insets } from '../camera/isoCamera';
import { DROP_MS, dropPose, POP_MS, popScale, ripplePose, RIPPLE_DELAY_MS, RIPPLE_MS, springTurn, type Pose } from '../build/buildFx';
import { reducedMotion } from '../build/motion';
import { AimView } from './aimView';
import { BellsView, type BellPlacement } from './bells';
import { MachineRig, type MachinePulse } from './machines';
import { Particles } from './particles';
import { MotionTrail } from './motionTrail';
import { SolveRipple } from './ripple';
import { aimFor, type Aim } from '../build/aimPreview';
import { BoardMesh, rockTop, TILE_TOP } from './boardMesh';
import { type BoardView, NextBoardMesh } from './boardNext';
import { Island } from './island';
import { buildScenery } from './scenery';
import { MOODS, type WorldMood } from './mood';
import { PostChain } from './post';
import { Sky } from './sky';
import { MarbleView } from './marbleView';
import { COLORS } from './palette';
import { qualitySettings, usesPost, type Look, type Quality } from './settings';
import { PieceMeshFactory, PLATE_BOTTOM, PLATE_TOP, type PieceView, type PieceVariant } from './pieceMesh';

/** Duration of the in-place turn animation of a piece. */
export const TURN_MS = 150;
/** 'next' look: a springy turn that overshoots a little. */
export const TURN_NEXT_MS = 260;
const TAU = Math.PI * 2;

interface Entry {
  /** Everything but rotation: when it changes the view is rebuilt. */
  key: string;
  rot: Placement['rot'];
  /** Displayed yaw, animated toward `toYaw`. */
  yaw: number;
  fromYaw: number;
  toYaw: number;
  turnT: number;
  goalHex?: Hex;
  view: PieceView;
  hex: Hex;
  /** Resting world y of the group (build animations move it and put it back). */
  baseY: number;
  /** Length of the current turn animation. */
  turnDur: number;
  /** Build effect: 0 none, 1 drop-in, 2 neighbour ripple. */
  fxKind: 0 | 1 | 2;
  fxT: number;
  fxPuffed: boolean;
  rig: MachineRig | null;
}

interface Dying {
  group: Object3D;
  t: number;
}

/** Support length under a piece: from its plate down to the ground or the piece below. */
function supportLength(p: Placement, all: readonly Placement[], groundLevel: number): number {
  if (p.level <= groundLevel) return 0;
  let topLevel = groundLevel;
  for (const o of all) {
    if (o === p || o.q !== p.q || o.r !== p.r) continue;
    const top = o.level + pieceDef(o.type).height;
    if (top <= p.level && top > topLevel) topLevel = top;
  }
  const bottomY = topLevel === groundLevel ? (groundLevel === 0 ? TILE_TOP : rockTop(groundLevel)) : (topLevel - 1) * LEVEL_HEIGHT + 0.14;
  return p.level * LEVEL_HEIGHT + PLATE_BOTTOM - bottomY;
}

/** Edge darkening at the deepest point of slow motion (0..1; 0.3 = clearly there, still gentle). */
const VIGNETTE_MAX = 0.32;

export class GameScene {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly iso: IsoCamera;
  readonly marble: MarbleView;
  private readonly factory = new PieceMeshFactory();
  private boardMesh: BoardView;
  private readonly hemi: HemisphereLight;
  private island: Island | null = null;
  private scenery: ReturnType<typeof buildScenery> | null = null;
  private sky: Sky | null = null;
  private post: PostChain | null = null;
  private mood: WorldMood = 'fog';
  private boardRadius: number;
  private terrain: readonly TerrainTile[] = [];
  private readonly pieces = new Group();
  private readonly entries = new Map<string, Entry>();
  /** Same entries as an array (rebuilt when the pieces change) for allocation-free frame loops. */
  private list: Entry[] = [];
  private readonly dying: Dying[] = [];
  /** True until the first sync after a board / style change: those pieces appear without animation. */
  private quiet = true;
  private readonly pose: Pose = { dy: 0, sx: 1, sy: 1 };
  readonly particles = new Particles();
  /** Streak behind the marble in slow motion ('next' look). */
  readonly motionTrail = new MotionTrail();
  /** The wave of light across the tiles when a level is solved ('next' look). */
  private readonly ripple = new SolveRipple();
  /** Melody bells (World 3). Empty unless setBells was called for this board. */
  private readonly bellsView = new BellsView();
  private vignette = 0;
  private vignetteEl: HTMLDivElement | null = null;
  private readonly aim = new AimView();
  private readonly sizeTmp = new Vector2();
  private readonly screen = { x: 0, y: 0 };
  private readonly swayObjs: Object3D[] = [];
  private swayScan = 0;
  private readonly collectSway = (o: Object3D): void => {
    // Only numeric sway (an amplitude in radians) is swayed here by rotating the object. Scenery
    // flags `sway: true` and bends its tops in the vertex shader; rotating its instanced meshes
    // (which sit at the board origin) made whole trees bob up and down across the island.
    if (typeof o.userData.sway === 'number') this.swayObjs.push(o);
  };
  private readonly ghosts = new Map<string, PieceView>();
  private activeGhost: PieceView | null = null;
  private hintGhost: PieceView | null = null;
  private readonly activeRing: Mesh;
  private readonly activeRingGeo: ShapeGeometry;
  private readonly activeRingMat: MeshBasicMaterial;
  private activeId: string | null = null;
  private readonly projected = new Vector3();
  private readonly env: Texture;
  private readonly pmrem: PMREMGenerator;
  private readonly sun: DirectionalLight;
  private readonly rockHeights = new Map<string, number>();
  private lastAll: readonly Placement[] = [];
  private timeS = 0;
  private look: Look = 'classic';
  private quality: Quality = 'medium';
  private shadowSize = 1024;
  private readonly raycaster = new Raycaster();
  private readonly ndc = new Vector2();

  constructor(
    readonly canvas: HTMLCanvasElement,
    boardRadius: number,
    private readonly getInsets: () => Insets,
  ) {
    this.boardRadius = boardRadius;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.setClearColor(0x000000, 0);

    this.pmrem = new PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.env = this.pmrem.fromScene(room, 0.04).texture;
    room.dispose();

    this.hemi = new HemisphereLight(0xffffff, 0xcfd8ff, 1.5);
    this.scene.add(this.hemi);
    this.sun = new DirectionalLight(0xffffff, 2.2);
    this.sun.position.set(-8, 14, 6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    Object.assign(this.sun.shadow.camera, { near: 1, far: 50 });
    this.fitShadow(boardRadius);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target);

    this.boardMesh = new BoardMesh(boardRadius);
    this.marble = new MarbleView(this.env);
    this.boardMesh.group.name = 'board';
    this.pieces.name = 'pieces';
    this.marble.group.name = 'marble';
    this.particles.points.name = 'particles';
    this.aim.group.name = 'aim';
    this.scene.add(this.boardMesh.group, this.pieces, this.marble.group, this.particles.points, this.aim.group, this.motionTrail.mesh, this.bellsView.group, this.ripple.mesh);

    // Soft glowing outline marking the active piece (shared geometry + material).
    const outer = new Shape();
    const inner = new Path();
    for (let i = 0; i < 6; i++) {
      const c = corner(i);
      if (i === 0) {
        outer.moveTo(c.x * 1.0, c.z * 1.0);
        inner.moveTo(c.x * 0.88, c.z * 0.88);
      } else {
        outer.lineTo(c.x * 1.0, c.z * 1.0);
        inner.lineTo(c.x * 0.88, c.z * 0.88);
      }
    }
    outer.closePath();
    inner.closePath();
    outer.holes.push(inner);
    this.activeRingGeo = new ShapeGeometry(outer);
    this.activeRingGeo.rotateX(-Math.PI / 2);
    this.activeRingMat = new MeshBasicMaterial({
      color: COLORS.ring,
      transparent: true,
      opacity: 0.85,
      depthTest: false,
      depthWrite: false,
      side: DoubleSide,
      forceSinglePass: true,
    });
    this.activeRing = new Mesh(this.activeRingGeo, this.activeRingMat);
    this.activeRing.name = 'ring';
    this.activeRing.renderOrder = 4;
    this.activeRing.visible = false;
    this.scene.add(this.activeRing);

    this.iso = new IsoCamera(boardRadius * Math.sqrt(3));
    this.marble.attach(this.particles, this.iso.camera);
    this.resize();
  }

  /** Switch look. 'classic' is the original rendering; 'next' is the diorama look. Rebuilds cleanly. */
  setLook(look: Look): void {
    if (look === this.look) return;
    this.look = look;
    this.applyLook();
    this.applyQuality();
  }

  /** Set the quality tier (only affects the 'next' look). */
  setQuality(q: Quality): void {
    if (q === this.quality) return;
    this.quality = q;
    // Ground materials (water, hills) and piece materials depend on the tier in the next look.
    if (this.next) {
      this.rebuildBoard();
      this.rebuildIsland(); // scenery density follows the tier
    }
    this.applyQuality();
  }

  /** Pick the atmosphere: 'fog' (intro, ground, free build), 'dusk' (flight) or 'night' (resonance). Visible in 'next' only. */
  setMood(m: WorldMood): void {
    if (m === this.mood) return;
    this.mood = m;
    if (this.look === 'next') {
      this.applyMood();
      this.rebuildBoard(); // the ground palette follows the mood (the Valley's pale blue tile)
    }
  }

  private get next(): boolean {
    return this.look === 'next';
  }

  /** Everything that differs between the looks and needs a recompile or rebuild. */
  private applyLook(): void {
    const next = this.next;
    this.renderer.toneMapping = next ? NeutralToneMapping : NoToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.scene.environment = next ? this.env : null;
    if (next) {
      if (!this.sky) {
        this.sky = new Sky();
        this.sky.skyMesh.name = 'sky';
        this.scene.add(this.sky.skyMesh, this.sky.motes);
      }
      this.sky.skyMesh.visible = true;
      this.applyMood();
    } else {
      if (this.sky) {
        this.sky.skyMesh.visible = false;
        this.sky.motes.visible = false;
      }
      this.disposeIsland();
      this.scene.fog = null;
      this.scene.environmentIntensity = 1;
      this.hemi.color.setHex(0xffffff);
      this.hemi.groundColor.setHex(0xcfd8ff);
      this.hemi.intensity = 1.5;
      this.sun.color.setHex(0xffffff);
      this.sun.intensity = 2.2;
      this.sun.position.set(-8, 14, 6);
      this.sun.shadow.bias = -0.0005;
      this.sun.shadow.normalBias = 0.02;
    }
    this.fitShadow(this.boardRadius);
    this.iso.setTight(next ? this.boardRadius : null);
    this.rebuildBoard();
    this.invalidateMaterials();
    this.particles.clear();
    if (next) this.aim.setPlacements(this.lastAll, this.terrain);
    else this.aim.clear();
  }

  /** Pieces and the marble are drawn differently per look and tier; rebuild their views when that changes. */
  private refreshStyle(): void {
    this.bellsView.setStyle(this.look, this.quality);
    this.marble.setStyle(this.look, this.quality, this.env);
    if (!this.factory.setStyle(this.look, this.quality, this.env)) return;
    for (const e of this.entries.values()) this.pieces.remove(e.view.group);
    this.entries.clear();
    this.flushDying();
    for (const g of this.ghosts.values()) this.scene.remove(g.group);
    this.ghosts.clear();
    this.activeGhost = null;
    this.hintGhost = null;
    this.quiet = true;
    this.syncPieces(this.lastAll);
  }

  private applyMood(): void {
    const m = MOODS[this.mood];
    this.sky?.setMood(m);
    this.ripple.setColor(new Color(m.accent).lerp(new Color(0xffffff), 0.1).getHex());
    this.scene.fog = new Fog(new Color(m.fog), 62, 130);
    this.scene.environmentIntensity = m.envIntensity;
    this.hemi.color.setHex(m.hemiSky);
    this.hemi.groundColor.setHex(m.hemiGround);
    this.hemi.intensity = m.hemiIntensity;
    this.sun.color.setHex(m.sunColor);
    this.sun.intensity = m.sunIntensity;
    this.sun.position.set(m.sunPos[0], m.sunPos[1], m.sunPos[2]);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.rebuildIsland();
  }

  private rebuildIsland(): void {
    this.disposeIsland();
    if (!this.next) return;
    this.island = new Island(this.boardRadius, MOODS[this.mood]);
    this.island.group.name = 'island';
    this.scene.add(this.island.group);
    // Scenery on the island rim. Seeded by the board itself, so a level always gets the same props.
    this.scenery = buildScenery({
      radius: this.boardRadius,
      terrain: this.terrain,
      mood: this.mood,
      quality: this.quality,
      seed: `${this.boardRadius}|${JSON.stringify(this.terrain)}`,
    });
    this.scenery.group.name = 'scenery';
    this.scene.add(this.scenery.group);
  }

  private disposeIsland(): void {
    if (this.scenery) {
      this.scene.remove(this.scenery.group);
      this.scenery.dispose();
      this.scenery = null;
    }
    if (!this.island) return;
    this.scene.remove(this.island.group);
    this.island.dispose();
    this.island = null;
  }

  /** Shader programs depend on tone mapping, environment and the look; ask for fresh ones. */
  private invalidateMaterials(): void {
    this.scene.traverse((o) => {
      const mat = (o as Mesh).material;
      if (!mat) return;
      for (const m of Array.isArray(mat) ? mat : [mat]) m.needsUpdate = true;
    });
  }

  private applyQuality(): void {
    const s = qualitySettings(this.look, this.quality);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, s.maxPixelRatio));
    this.particles.setQuality(this.quality);
    this.sky?.setQuality(this.quality);
    this.sun.castShadow = s.shadowSize > 0;
    if (s.shadowSize > 0 && s.shadowSize !== this.shadowSize) {
      this.shadowSize = s.shadowSize;
      this.sun.shadow.mapSize.set(s.shadowSize, s.shadowSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    if (usesPost(this.look, this.quality)) {
      this.post ??= new PostChain(this.renderer, this.scene, this.iso.camera);
      this.post.configure(this.quality);
    } else if (this.post) {
      this.post.dispose();
      this.post = null;
      this.renderer.info.autoReset = true;
    }
    this.refreshStyle();
    this.resize();
    this.applyVignette();
  }

  private fitShadow(boardRadius: number): void {
    // 'next' wraps the shadow camera tightly around the board (hex outline radius + a little).
    const s = this.next ? boardRadius * Math.sqrt(3) + 1.8 : boardRadius * 1.9 + 2;
    const cam = this.sun.shadow.camera;
    Object.assign(cam, { left: -s, right: s, top: s, bottom: -s });
    cam.updateProjectionMatrix();
  }

  /**
   * Switch to a board of another size: frees the old ground, drops every piece
   * view and re-fits the camera. The shared piece factory and marble are kept.
   */
  setBoard(boardRadius: number, terrain: readonly TerrainTile[] = []): void {
    this.boardRadius = boardRadius;
    this.terrain = terrain;
    this.rockHeights.clear();
    for (const t of terrain) if (t.kind === 'rock') this.rockHeights.set(hexKey(t), Math.max(1, t.height ?? 1));
    for (const e of this.entries.values()) this.pieces.remove(e.view.group);
    this.entries.clear();
    this.list = [];
    this.flushDying();
    this.quiet = true;
    this.rebuildBoard();
    this.activeId = null;
    this.activeRing.visible = false;
    if (this.activeGhost) this.activeGhost.group.visible = false;
    this.activeGhost = null;
    this.marble.hideMarble();
    this.marble.hideTrail();
    this.marble.clearConfetti();
    this.particles.clear();
    this.aim.clear();
    this.bellsView.clear();
    this.fitShadow(boardRadius);
    this.iso.setBoardRadius(boardRadius * Math.sqrt(3));
    if (this.next) this.iso.setTight(boardRadius);
    this.rebuildIsland();
  }

  /** (Re)create the ground for the current look; goal tiles stay hidden under their cups. */
  private rebuildBoard(): void {
    this.scene.remove(this.boardMesh.group);
    this.boardMesh.dispose();
    this.boardMesh = this.next ? new NextBoardMesh(this.boardRadius, this.terrain, this.mood, this.quality) : new BoardMesh(this.boardRadius, this.terrain);
    this.boardMesh.group.name = 'board';
    this.scene.add(this.boardMesh.group);
    for (const e of this.entries.values()) if (e.goalHex) this.boardMesh.setTileHidden(e.goalHex, true);
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    const insets = this.getInsets();
    this.iso.resize(w, h, insets);
    this.sky?.setAspect(w / h);
    if (this.post) {
      this.post.setSize(w, h, this.renderer.getPixelRatio());
      const freeH = Math.max(h - insets.top - insets.bottom, 1);
      this.post.setBand({ centre: 1 - (insets.top + freeH / 2) / h, height: freeH / h });
    }
  }

  /** Make the 3D pieces match `all`. Reuses unchanged views; removed ones are detached. */
  syncPieces(all: readonly Placement[]): void {
    this.lastAll = all;
    const animate = this.next && !this.quiet;
    const calm = reducedMotion();
    const fresh: Entry[] = [];
    const seen = new Set<string>();
    for (const p of all) {
      seen.add(p.id);
      const support = supportLength(p, all, this.groundOf(p));
      const key = `${p.type}|${p.q}|${p.r}|${p.level}|${support.toFixed(3)}`;
      const existing = this.entries.get(p.id);
      if (existing?.key === key) {
        // Only the rotation changed: ease the existing mesh around instead of rebuilding.
        if (existing.rot !== p.rot) {
          const target = rotToYaw(p.rot);
          let d = (target - existing.yaw) % TAU;
          if (d > Math.PI) d -= TAU;
          if (d < -Math.PI) d += TAU;
          existing.rot = p.rot;
          existing.fromYaw = existing.yaw;
          existing.toYaw = existing.yaw + d;
          existing.turnT = 0;
          existing.turnDur = this.next && !calm ? TURN_NEXT_MS : TURN_MS;
        }
        continue;
      }
      if (existing) this.pieces.remove(existing.view.group);
      const view = this.factory.create(p.type);
      this.place(view.group, p);
      view.setSupport(support);
      this.pieces.add(view.group);
      const yaw = rotToYaw(p.rot);
      const rig = this.next && view.parts ? new MachineRig(p.type, view.parts, this.entries.size * 1.7) : null;
      const base: Entry = {
        key, rot: p.rot, yaw, fromYaw: yaw, toYaw: yaw, turnT: TURN_MS, turnDur: TURN_MS, view,
        hex: { q: p.q, r: p.r }, baseY: view.group.position.y, fxKind: 0, fxT: 0, fxPuffed: false, rig,
      };
      if (p.type === 'goal') base.goalHex = { q: p.q, r: p.r };
      this.entries.set(p.id, base);
      if (p.type === 'goal') this.boardMesh.setTileHidden(p, true);
      if (animate && !existing && p.type !== 'goal' && p.type !== 'start') fresh.push(base);
    }
    for (const [id, e] of this.entries) {
      if (!seen.has(id)) {
        this.entries.delete(id);
        if (e.goalHex) this.boardMesh.setTileHidden(e.goalHex, false);
        if (animate && !calm) {
          this.dying.push({ group: e.view.group, t: 0 });
          this.particles.dust(e.view.group.position.x, e.baseY + 0.02, e.view.group.position.z, 0.8);
        } else {
          this.pieces.remove(e.view.group);
        }
      }
    }
    this.quiet = false;
    this.list = [...this.entries.values()];
    if (this.next) this.aim.setPlacements(all, this.terrain);
    // New pieces drop in; their neighbours ripple; reduced motion just puffs.
    for (const f of fresh) {
      if (calm) continue;
      f.fxKind = 1;
      f.fxT = 0;
      for (const o of this.list) {
        if (o === f || o.fxKind === 1 || hexDistance(o.hex, f.hex) !== 1) continue;
        o.fxKind = 2;
        o.fxT = 0;
      }
    }
  }

  /** Detach pop-out views that are still shrinking (used when the board or style is replaced). */
  private flushDying(): void {
    for (const d of this.dying) this.pieces.remove(d.group);
    this.dying.length = 0;
  }

  private groundOf(h: Hex): number {
    return this.rockHeights.get(hexKey(h)) ?? 0;
  }

  /** The solve moment: a wave of light runs across the tiles from a ground point (the goal). */
  solveRipple(x: number, z: number): void {
    if (!this.next) return;
    this.ripple.start(x, TILE_TOP + 0.03, z, (this.boardRadius + 1.4) * Math.sqrt(3) * 1.15);
  }

  clearRipple(): void {
    this.ripple.clear();
  }

  /** World y of the ground surface of a hex (tile top, or a hill's top). */
  groundY(h: Hex): number {
    const r = this.rockHeights.get(hexKey(h));
    return r === undefined ? TILE_TOP : rockTop(r);
  }

  private place(obj: Object3D, p: { q: number; r: number; level: number; rot: Placement['rot'] }): void {
    const w = hexToWorld(p, p.level);
    obj.position.set(w.x, w.y, w.z);
    obj.rotation.y = rotToYaw(p.rot);
  }

  /** Mark the active piece with the glowing ring (null = none). Call after syncPieces. */
  setActive(p: Placement | null): void {
    this.activeId = p ? p.id : null;
    if (!p) {
      this.activeRing.visible = false;
      return;
    }
    const w = hexToWorld(p, p.level);
    this.activeRing.position.set(w.x, w.y + PLATE_TOP + 0.03, w.z);
    this.activeRing.visible = true;
  }

  /** True while any piece is mid-turn (the floating button waits for it). */
  get turning(): boolean {
    for (const e of this.list) if (e.turnT < e.turnDur) return true;
    return false;
  }

  /** Advance piece animations (turns, drop-ins, machines, particles). Cheap when nothing moves. */
  update(dtMs: number, fxScale = 1): void {
    const dtS = dtMs / 1000;
    this.timeS += dtS;
    if (this.next) {
      this.sky?.update(dtS);
      this.scenery?.update(this.timeS);
    }
    this.boardMesh.update(this.timeS);
    this.bellsView.update(dtS * fxScale);
    this.ripple.update(dtS);
    const next = this.next;
    const calm = reducedMotion();
    const list = this.list;
    for (let i = 0; i < list.length; i++) {
      const e = list[i]!;
      if (e.turnT < e.turnDur) {
        e.turnT = Math.min(e.turnT + dtMs, e.turnDur);
        const k = e.turnT / e.turnDur;
        const eased = next && !calm ? springTurn(k) : k * k * (3 - 2 * k);
        e.yaw = e.fromYaw + (e.toYaw - e.fromYaw) * eased;
        e.view.group.rotation.y = e.yaw;
      }
      if (e.fxKind !== 0) this.stepBuildFx(e, dtMs);
      if (e.rig) e.rig.update(dtS * fxScale, this.timeS, calm);
    }
    if (this.dying.length > 0) {
      for (let i = this.dying.length - 1; i >= 0; i--) {
        const d = this.dying[i]!;
        d.t += dtMs;
        if (d.t >= POP_MS) {
          this.pieces.remove(d.group);
          this.dying.splice(i, 1);
        } else d.group.scale.setScalar(popScale(d.t));
      }
    }
    if (next) {
      this.aim.update(dtS);
      this.updateSway(calm);
      // The ghost breathes a little so it reads as "not placed yet".
      if (this.activeGhost && !calm) this.activeGhost.group.scale.setScalar(1 + 0.02 * Math.sin(this.timeS * 6));
      this.renderer.getDrawingBufferSize(this.sizeTmp);
      const cam = this.iso.camera;
      // Particles (smoke included) and machines keep time with the marble, so slow motion slows them too.
      this.particles.update(dtS * fxScale, this.sizeTmp.y / ((cam.top - cam.bottom) / cam.zoom));
    }
    if (this.activeRing.visible) this.activeRingMat.opacity = 0.7 + 0.15 * Math.sin(performance.now() / 300);
  }

  private stepBuildFx(e: Entry, dtMs: number): void {
    e.fxT += dtMs;
    const g = e.view.group;
    if (e.fxKind === 1) {
      dropPose(e.fxT, this.pose);
      if (!e.fxPuffed && e.fxT >= 150) {
        e.fxPuffed = true;
        this.particles.dust(g.position.x, e.baseY + 0.02, g.position.z, 1);
      }
      if (e.fxT >= DROP_MS) this.endBuildFx(e);
    } else {
      ripplePose(e.fxT, this.pose);
      if (e.fxT >= RIPPLE_DELAY_MS + RIPPLE_MS) this.endBuildFx(e);
    }
    if (e.fxKind === 0) return;
    g.position.y = e.baseY + this.pose.dy;
    g.scale.set(this.pose.sx, this.pose.sy, this.pose.sx);
  }

  private endBuildFx(e: Entry): void {
    e.fxKind = 0;
    e.fxPuffed = false;
    e.view.group.position.y = e.baseY;
    e.view.group.scale.set(1, 1, 1);
  }

  /** Sway anything the scenery flagged with `userData.sway` (a number = amplitude in radians). */
  private updateSway(calm: boolean): void {
    this.swayScan -= 1;
    if (this.swayScan <= 0) {
      // Scenery may be added at any time: look again about once a second.
      this.swayScan = 60;
      this.swayObjs.length = 0;
      this.scene.traverse(this.collectSway);
    }
    if (calm) return;
    const t = this.timeS;
    for (let i = 0; i < this.swayObjs.length; i++) {
      const o = this.swayObjs[i]!;
      const ud = o.userData;
      if (ud.swayBase === undefined) {
        ud.swayBase = o.rotation.z;
        ud.swayPhase = (o.position.x * 1.7 + o.position.z * 2.3) % 6.283;
      }
      const amp = typeof ud.sway === 'number' ? ud.sway : 0.06;
      o.rotation.z = (ud.swayBase as number) + amp * Math.sin(t * 1.6 + (ud.swayPhase as number));
    }
  }

  /** A machine piece reacts to an event (cannon recoil, trampoline rebound, catcher pulse). */
  pulseMachine(pieceId: string | null, kind: MachinePulse): void {
    if (pieceId !== null) this.entries.get(pieceId)?.rig?.pulse(kind);
  }

  /** The lift with this id is carrying the marble (spirals spin fast) or not (idle). */
  setLiftBusy(pieceId: string | null, busy: boolean): void {
    if (pieceId !== null) this.entries.get(pieceId)?.rig?.setBusy(busy);
  }

  /**
   * Hang melody bells over their hexes (call after setBoard, when a level opens). `melody` = bell
   * indices of the tune (numbers 1, 2, 3 ... are drawn on them). `rimY` = world height of each bell's
   * rim (see `bellRimHeights` in src/levels); left out, each bell hangs above what stands there now.
   * `setBells(undefined)` removes them. Switching boards clears them too.
   */
  setBells(bells: readonly Bell[] | undefined, melody?: readonly number[], rimY?: readonly number[]): void {
    const placements: BellPlacement[] = (bells ?? []).map((b, i) => {
      const groundY = this.groundY(b);
      let top = groundY;
      for (const p of this.lastAll) if (p.q === b.q && p.r === b.r) top = Math.max(top, (p.level + pieceDef(p.type).height) * LEVEL_HEIGHT);
      return { groundY, rimY: rimY?.[i] ?? top + 0.55 };
    });
    this.bellsView.set(bells, melody, placements);
  }

  /** A 'bell' SimEvent played: swing and flash bell `index` (and tick it if it is the next note of the tune). */
  ringBell(index: number): void {
    this.bellsView.ring(index);
  }

  /** Run stopped or restarted: bells still, ticks cleared. */
  resetBells(): void {
    this.bellsView.reset();
  }

  /** Calm every machine (lifts stop spinning fast). Call when a run ends or is cancelled. */
  resetMachines(): void {
    for (const e of this.list) e.rig?.setBusy(false);
  }

  /** The placement with this id as last synced (cannon direction for smoke, etc.). */
  placementOf(id: string | null): Placement | undefined {
    return id === null ? undefined : this.lastAll.find((p) => p.id === id);
  }

  /** The predicted shot of a cannon or trampoline (landing spot, flight time), or null. */
  aimOf(pieceId: string | null): Aim | null {
    const p = this.placementOf(pieceId);
    return p ? aimFor(p, this.lastAll, 14, this.terrain) : null;
  }

  /**
   * Slow-motion vignette, 0..1 of its full strength. Medium/high darken the screen edges inside the
   * existing tilt-shift pass (a uniform); low uses a CSS radial gradient laid over the canvas.
   */
  setVignette(v: number): void {
    const q = Math.round(Math.min(Math.max(v, 0), 1) * 100) / 100;
    if (q === this.vignette) return;
    this.vignette = q;
    this.applyVignette();
  }

  private applyVignette(): void {
    const strength = this.vignette * VIGNETTE_MAX;
    if (this.post) {
      this.post.setVignette(strength);
      if (this.vignetteEl) this.vignetteEl.style.opacity = '0';
      return;
    }
    if (strength <= 0 && !this.vignetteEl) return;
    if (!this.vignetteEl) {
      const el = document.createElement('div');
      el.className = 'slowmo-vignette';
      el.style.cssText =
        'position:absolute;inset:0;pointer-events:none;z-index:1;opacity:0;background:radial-gradient(ellipse at 50% 50%,rgba(10,22,48,0) 52%,rgba(10,22,48,0.9) 118%);';
      this.canvas.insertAdjacentElement('afterend', el);
      this.vignetteEl = el;
    }
    this.vignetteEl.style.opacity = String(Math.min(1, strength * 1.6));
  }

  /** Aim previews are for building: hide them while the marble runs. */
  setAimVisible(on: boolean): void {
    this.aim.setVisible(on);
  }

  private readonly towardCam = { x: 0, y: 0, z: 0 };
  /** Unit vector from the scene toward the camera (valid until the next call). */
  towardCamera(): { x: number; y: number; z: number } {
    const e = this.iso.camera.matrixWorld.elements;
    this.towardCam.x = e[8]!;
    this.towardCam.y = e[9]!;
    this.towardCam.z = e[10]!;
    return this.towardCam;
  }

  /** Is the 'next' look active? */
  get isNext(): boolean {
    return this.next;
  }

  /** Client-pixel position of a world point (valid until the next call). */
  worldToScreen(x: number, y: number, z: number): { x: number; y: number } {
    this.projected.set(x, y, z).project(this.iso.camera);
    const r = this.canvas.getBoundingClientRect();
    this.screen.x = r.left + ((this.projected.x + 1) / 2) * r.width;
    this.screen.y = r.top + ((1 - this.projected.y) / 2) * r.height;
    return this.screen;
  }

  /**
   * Client-pixel centre and half-size of a hex on screen (ground top, raised by `level`),
   * for overlays that point at a tile. Follows camera turns because it projects
   * every call. Returns a fresh object.
   */
  screenBoxOfHex(q: number, r: number, level = 0): { x: number; y: number; rx: number; ry: number } {
    const h = { q, r };
    const y = this.groundY(h) + Math.max(level, 0) * 0.5;
    const c = hexToWorld(h, 0);
    const rect = this.canvas.getBoundingClientRect();
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < 6; i++) {
      const k = corner(i);
      this.projected.set(c.x + k.x, y, c.z + k.z).project(this.iso.camera);
      const sx = rect.left + ((this.projected.x + 1) / 2) * rect.width;
      const sy = rect.top + ((1 - this.projected.y) / 2) * rect.height;
      minX = Math.min(minX, sx);
      maxX = Math.max(maxX, sx);
      minY = Math.min(minY, sy);
      maxY = Math.max(maxY, sy);
    }
    return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, rx: (maxX - minX) / 2, ry: (maxY - minY) / 2 };
  }

  /** Client-pixel position of a point above the active piece, or null when none. */
  activeScreenPos(lift = 0.4): { x: number; y: number } | null {
    if (this.activeId === null || !this.activeRing.visible) return null;
    const pos = this.activeRing.position;
    this.projected.set(pos.x, pos.y + lift, pos.z).project(this.iso.camera);
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + ((this.projected.x + 1) / 2) * r.width, y: r.top + ((1 - this.projected.y) / 2) * r.height };
  }

  /** Show the ghost for a preview (or hide it with null). */
  setGhost(pv: Preview | null, all: readonly Placement[]): void {
    if (this.activeGhost) this.activeGhost.group.visible = false;
    this.activeGhost = null;
    if (!pv) return;
    const variant: PieceVariant = pv.problem ? 'bad' : 'ghost';
    const key = `${pv.placement.type}|${variant}`;
    let view = this.ghosts.get(key);
    if (!view) {
      view = this.factory.create(pv.placement.type, variant);
      this.ghosts.set(key, view);
      view.group.name = 'ghost';
      this.scene.add(view.group);
    }
    this.place(view.group, pv.placement);
    view.setSupport(supportLength(pv.placement, all, this.groundOf(pv.placement)));
    view.group.visible = true;
    this.activeGhost = view;
  }

  /** The Hint: one solution piece shown as a translucent placement, apart from the cursor's ghost. null hides it. */
  setHintGhost(p: Placement | null, all: readonly Placement[]): void {
    if (this.hintGhost) this.hintGhost.group.visible = false;
    this.hintGhost = null;
    if (!p) return;
    const key = `hint|${p.type}`;
    let view = this.ghosts.get(key);
    if (!view) {
      view = this.factory.create(p.type, 'ghost');
      this.ghosts.set(key, view);
      view.group.name = 'hint-ghost';
      this.scene.add(view.group);
    }
    this.place(view.group, p);
    view.setSupport(supportLength(p, all, this.groundOf(p)));
    view.group.visible = true;
    this.hintGhost = view;
  }

  /** Highlight the hovered hex on the ground. */
  setHighlight(h: Hex | null, bad = false): void {
    this.boardMesh.setHighlight(h, h ? this.groundY(h) + 0.005 : 0, bad);
  }

  /** World-space ray under a pointer, from client pixel coordinates. */
  rayAt(clientX: number, clientY: number): { origin: Vec3; dir: Vec3 } {
    const r = this.canvas.getBoundingClientRect();
    this.ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.iso.camera);
    const { origin, direction } = this.raycaster.ray;
    return { origin: { x: origin.x, y: origin.y, z: origin.z }, dir: { x: direction.x, y: direction.y, z: direction.z } };
  }

  render(): void {
    if (this.post?.active) this.post.render();
    else this.renderer.render(this.scene, this.iso.camera);
  }

  dispose(): void {
    this.factory.dispose();
    this.boardMesh.dispose();
    this.activeRingGeo.dispose();
    this.activeRingMat.dispose();
    this.marble.dispose();
    this.particles.dispose();
    this.motionTrail.dispose();
    this.ripple.dispose();
    this.vignetteEl?.remove();
    this.aim.dispose();
    this.bellsView.dispose();
    this.post?.dispose();
    this.disposeIsland();
    this.sky?.dispose();
    this.env.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
  }
}
