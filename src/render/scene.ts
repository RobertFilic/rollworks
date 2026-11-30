/**
 * The three.js scene: renderer, lights, board, piece views, ghost, marble.
 * Owns every GPU resource it creates and frees them in dispose().
 */
import {
  DirectionalLight,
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
import { corner, hexKey, hexToWorld, rotToYaw } from '../core/hex';
import type { Hex, Placement, TerrainTile, Vec3 } from '../core/types';
import type { Preview } from '../build/buildState';
import { pieceDef } from '../track/pieces';
import { IsoCamera, type Insets } from '../camera/isoCamera';
import { BoardMesh, rockTop, TILE_TOP } from './boardMesh';
import { MarbleView } from './marbleView';
import { COLORS } from './palette';
import { qualitySettings, type Look, type Quality } from './settings';
import { PieceMeshFactory, PLATE_BOTTOM, PLATE_TOP, type PieceView, type PieceVariant } from './pieceMesh';

/** Duration of the in-place turn animation of a piece. */
export const TURN_MS = 150;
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

export class GameScene {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly iso: IsoCamera;
  readonly marble: MarbleView;
  private readonly factory = new PieceMeshFactory();
  private boardMesh: BoardMesh;
  private readonly pieces = new Group();
  private readonly entries = new Map<string, Entry>();
  private readonly ghosts = new Map<string, PieceView>();
  private activeGhost: PieceView | null = null;
  private readonly activeRing: Mesh;
  private readonly activeRingGeo: ShapeGeometry;
  private readonly activeRingMat: MeshBasicMaterial;
  private activeId: string | null = null;
  private readonly projected = new Vector3();
  private readonly env: Texture;
  private readonly pmrem: PMREMGenerator;
  private readonly sun: DirectionalLight;
  private readonly rockHeights = new Map<string, number>();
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
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.setClearColor(0x000000, 0);

    this.pmrem = new PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.env = this.pmrem.fromScene(room, 0.04).texture;
    room.dispose();

    this.scene.add(new HemisphereLight(0xffffff, 0xcfd8ff, 1.5));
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
    this.scene.add(this.boardMesh.group, this.pieces, this.marble.group);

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
    });
    this.activeRing = new Mesh(this.activeRingGeo, this.activeRingMat);
    this.activeRing.renderOrder = 4;
    this.activeRing.visible = false;
    this.scene.add(this.activeRing);

    this.iso = new IsoCamera(boardRadius * Math.sqrt(3));
    this.resize();
  }

  /** Switch look. 'next' currently renders like 'classic'; quality settings follow the look. */
  setLook(look: Look): void {
    if (look === this.look) return;
    this.look = look;
    this.applyQuality();
  }

  /** Set the quality tier (only affects the 'next' look for now). */
  setQuality(q: Quality): void {
    if (q === this.quality) return;
    this.quality = q;
    this.applyQuality();
  }

  private applyQuality(): void {
    const s = qualitySettings(this.look, this.quality);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, s.maxPixelRatio));
    this.sun.castShadow = s.shadowSize > 0;
    if (s.shadowSize > 0 && s.shadowSize !== this.shadowSize) {
      this.shadowSize = s.shadowSize;
      this.sun.shadow.mapSize.set(s.shadowSize, s.shadowSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.resize();
  }

  private fitShadow(boardRadius: number): void {
    const s = boardRadius * 1.9 + 2;
    const cam = this.sun.shadow.camera;
    Object.assign(cam, { left: -s, right: s, top: s, bottom: -s });
    cam.updateProjectionMatrix();
  }

  /**
   * Switch to a board of another size: frees the old ground, drops every piece
   * view and re-fits the camera. The shared piece factory and marble are kept.
   */
  setBoard(boardRadius: number, terrain: readonly TerrainTile[] = []): void {
    this.rockHeights.clear();
    for (const t of terrain) if (t.kind === 'rock') this.rockHeights.set(hexKey(t), Math.max(1, t.height ?? 1));
    for (const e of this.entries.values()) this.pieces.remove(e.view.group);
    this.entries.clear();
    this.scene.remove(this.boardMesh.group);
    this.boardMesh.dispose();
    this.boardMesh = new BoardMesh(boardRadius, terrain);
    this.scene.add(this.boardMesh.group);
    this.activeId = null;
    this.activeRing.visible = false;
    if (this.activeGhost) this.activeGhost.group.visible = false;
    this.activeGhost = null;
    this.marble.hideMarble();
    this.marble.hideTrail();
    this.marble.clearConfetti();
    this.fitShadow(boardRadius);
    this.iso.setBoardRadius(boardRadius * Math.sqrt(3));
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.iso.resize(w, h, this.getInsets());
  }

  /** Make the 3D pieces match `all`. Reuses unchanged views; removed ones are detached. */
  syncPieces(all: readonly Placement[]): void {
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
        }
        continue;
      }
      if (existing) this.pieces.remove(existing.view.group);
      const view = this.factory.create(p.type);
      this.place(view.group, p);
      view.setSupport(support);
      this.pieces.add(view.group);
      const yaw = rotToYaw(p.rot);
      const base = { key, rot: p.rot, yaw, fromYaw: yaw, toYaw: yaw, turnT: TURN_MS, view };
      this.entries.set(p.id, p.type === 'goal' ? { ...base, goalHex: { q: p.q, r: p.r } } : base);
      if (p.type === 'goal') this.boardMesh.setTileHidden(p, true);
    }
    for (const [id, e] of this.entries) {
      if (!seen.has(id)) {
        this.pieces.remove(e.view.group);
        this.entries.delete(id);
        if (e.goalHex) this.boardMesh.setTileHidden(e.goalHex, false);
      }
    }
  }

  private groundOf(h: Hex): number {
    return this.rockHeights.get(hexKey(h)) ?? 0;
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
    for (const e of this.entries.values()) if (e.turnT < TURN_MS) return true;
    return false;
  }

  /** Advance piece turn animations. Cheap: only touches entries that are turning. */
  update(dtMs: number): void {
    this.timeS += dtMs / 1000;
    this.boardMesh.update(this.timeS);
    for (const e of this.entries.values()) {
      if (e.turnT >= TURN_MS) continue;
      e.turnT = Math.min(e.turnT + dtMs, TURN_MS);
      const k = e.turnT / TURN_MS;
      const eased = k * k * (3 - 2 * k);
      e.yaw = e.fromYaw + (e.toYaw - e.fromYaw) * eased;
      e.view.group.rotation.y = e.yaw;
    }
    if (this.activeRing.visible) this.activeRingMat.opacity = 0.7 + 0.15 * Math.sin(performance.now() / 300);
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
      this.scene.add(view.group);
    }
    this.place(view.group, pv.placement);
    view.setSupport(supportLength(pv.placement, all, this.groundOf(pv.placement)));
    view.group.visible = true;
    this.activeGhost = view;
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
    this.renderer.render(this.scene, this.iso.camera);
  }

  dispose(): void {
    this.factory.dispose();
    this.boardMesh.dispose();
    this.activeRingGeo.dispose();
    this.activeRingMat.dispose();
    this.marble.dispose();
    this.env.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
  }
}
