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
  Group,
  Raycaster,
  Scene,
  Texture,
  Vector2,
  WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { LEVEL_HEIGHT } from '../core/constants';
import { hexToWorld, rotToYaw } from '../core/hex';
import type { Hex, Placement, Vec3 } from '../core/types';
import type { Preview } from '../build/buildState';
import { pieceDef } from '../track/pieces';
import { IsoCamera, type Insets } from '../camera/isoCamera';
import { BoardMesh, TILE_TOP } from './boardMesh';
import { MarbleView } from './marbleView';
import { PieceMeshFactory, PLATE_BOTTOM, type PieceView, type PieceVariant } from './pieceMesh';

interface Entry {
  key: string;
  goalHex?: Hex;
  view: PieceView;
}

/** Support length under a piece: from its plate down to the ground or the piece below. */
function supportLength(p: Placement, all: readonly Placement[]): number {
  if (p.level === 0) return 0;
  let topLevel = 0;
  for (const o of all) {
    if (o === p || o.q !== p.q || o.r !== p.r) continue;
    const top = o.level + pieceDef(o.type).height;
    if (top <= p.level && top > topLevel) topLevel = top;
  }
  const bottomY = topLevel === 0 ? TILE_TOP : (topLevel - 1) * LEVEL_HEIGHT + 0.14;
  return p.level * LEVEL_HEIGHT + PLATE_BOTTOM - bottomY;
}

export class GameScene {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly iso: IsoCamera;
  readonly marble: MarbleView;
  private readonly factory = new PieceMeshFactory();
  private readonly boardMesh: BoardMesh;
  private readonly pieces = new Group();
  private readonly entries = new Map<string, Entry>();
  private readonly ghosts = new Map<string, PieceView>();
  private activeGhost: PieceView | null = null;
  private readonly env: Texture;
  private readonly pmrem: PMREMGenerator;
  private readonly sun: DirectionalLight;
  private readonly raycaster = new Raycaster();
  private readonly ndc = new Vector2();

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly boardRadius: number,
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
    const s = boardRadius * 1.9 + 2;
    Object.assign(this.sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 50 });
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target);

    this.boardMesh = new BoardMesh(boardRadius);
    this.marble = new MarbleView(this.env);
    this.scene.add(this.boardMesh.group, this.pieces, this.marble.group);

    this.iso = new IsoCamera(boardRadius * Math.sqrt(3));
    this.resize();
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
      const support = supportLength(p, all);
      const key = `${p.type}|${p.q}|${p.r}|${p.level}|${p.rot}|${support.toFixed(3)}`;
      const existing = this.entries.get(p.id);
      if (existing?.key === key) continue;
      if (existing) this.pieces.remove(existing.view.group);
      const view = this.factory.create(p.type);
      this.place(view.group, p);
      view.setSupport(support);
      this.pieces.add(view.group);
      this.entries.set(p.id, p.type === 'goal' ? { key, view, goalHex: { q: p.q, r: p.r } } : { key, view });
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

  private place(obj: Object3D, p: { q: number; r: number; level: number; rot: Placement['rot'] }): void {
    const w = hexToWorld(p, p.level);
    obj.position.set(w.x, w.y, w.z);
    obj.rotation.y = rotToYaw(p.rot);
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
    view.setSupport(supportLength(pv.placement, all));
    view.group.visible = true;
    this.activeGhost = view;
  }

  /** Highlight the hovered hex on the ground. */
  setHighlight(h: Hex | null, bad = false): void {
    this.boardMesh.setHighlight(h, TILE_TOP + 0.005, bad);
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
    this.marble.dispose();
    this.env.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
  }
}
