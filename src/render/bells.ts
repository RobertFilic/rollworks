/**
 * Bells over hexes (melody levels, M2). Golden toy bells hanging from a little curved dark-brown post,
 * one InstancedMesh each for bells, posts and arms, plus one billboard InstancedMesh for the
 * numbered badges (1, 2, 3 ... = the order of the tune; a green tick once that note has been
 * played). ~4 draw calls however many bells there are. 'classic' look: a plain gold ball, no arch.
 *
 * Owned by the scene: `GameScene.setBells / ringBell / resetBells` forward here.
 * `ring(index)` is called when a 'bell' SimEvent plays; `reset()` when the run stops or restarts.
 */
import {
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  DoubleSide,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hexToWorld } from '../core/hex';
import type { Bell } from '../core/types';
import { reducedMotion } from '../build/motion';
import type { Look, Quality } from './settings';

/** Bell size on screen: a hex is 2 wide, a phone shows ~14 of them across. */
const BELL_SCALE = 2.04; // 1.4x the first version (1.45)
/** Local bell height (top at y = 0, rim at y = -BELL_H), before BELL_SCALE. */
const BELL_H = 0.36;
/** Distance from the hex centre to the post, along the chosen side. */
const POST_DIST = 0.84;
const BADGE_SIZE = 0.56;
/** Badge centre above the hang point. */
const BADGE_LIFT = 0.62;
const SWING_SECONDS = 1.6;
const FLASH_SECONDS = 0.55;
/** Frames in the badge atlas: digits 1..8 then the tick. */
const DIGITS = 8;
const FRAMES = DIGITS + 1;
const TICK = DIGITS;

/** Brass for the slim bells. */
const GOLD = 0xc9a45e;
/** Slate posts: read against the pale tiles. */
const POST = 0x4d5662;
const INK = '#1f262e';
const BONE = '#f1eee6';

const UP = new Vector3(0, 1, 0);

/** How a bell is placed: its hex, the world height of its rim, and the ground its post stands on. */
export interface BellPlacement {
  /** Rim (bottom) of the bell, world y. */
  rimY: number;
  /** World y of the ground under the bell's hex. */
  groundY: number;
}

/** Local geometry of one bell: a lathe shell with a lip and a small clapper, hung from (0, 0, 0). */
export function bellGeometry(segments: number): BufferGeometry {
  const profile: Vector2[] = [
    [0.0, 0.0], [0.04, 0.0], [0.055, -0.03], [0.075, -0.05], [0.11, -0.1], [0.14, -0.17], [0.16, -0.24],
    [0.2, -0.31], [0.245, -BELL_H], [0.23, -BELL_H - 0.01], [0.2, -0.34], [0.15, -0.26], [0.0, -0.2],
  ].map(([x, y]) => new Vector2(x, y));
  const shell = new LatheGeometry(profile, segments);
  const clapper = new SphereGeometry(0.055, Math.max(6, segments >> 1), 6);
  clapper.translate(0, -BELL_H - 0.02, 0);
  const merged = mergeGeometries([shell.toNonIndexed(), clapper.toNonIndexed()], false) ?? shell;
  shell.dispose();
  clapper.dispose();
  return merged;
}

/** The post's side: the side that points away from the middle of the board (side 5 for the centre). */
export function postAngle(x: number, z: number): number {
  const out = Math.hypot(x, z) < 0.01 ? -Math.PI / 2 : Math.atan2(z, x);
  // Sides point at -30° + 60°·i: snap to the nearest.
  const i = Math.round((out + Math.PI / 6) / (Math.PI / 3));
  return -Math.PI / 6 + (i * Math.PI) / 3;
}

/** Atlas for the badges: small numerals on quiet discs, then a thin tick. */
function badgeAtlas(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const S = 96;
  const c = document.createElement('canvas');
  c.width = S * FRAMES;
  c.height = S;
  const g = c.getContext('2d');
  if (!g) return null;
  for (let i = 0; i < FRAMES; i++) {
    const cx = i * S + S / 2;
    const cy = S / 2;
    // A quiet disc: bone with a thin ink ring and a small numeral (or a thin tick).
    g.fillStyle = 'rgba(31,38,46,0.16)';
    g.beginPath();
    g.arc(cx, cy + 1.5, S * 0.45, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = BONE;
    g.beginPath();
    g.arc(cx, cy, S * 0.44, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = S * 0.025;
    g.beginPath();
    g.arc(cx, cy, S * 0.4, 0, Math.PI * 2);
    g.stroke();
    if (i === TICK) {
      g.strokeStyle = '#4d7f68';
      g.lineWidth = S * 0.07;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(cx - S * 0.18, cy + S * 0.01);
      g.lineTo(cx - S * 0.05, cy + S * 0.14);
      g.lineTo(cx + S * 0.19, cy - S * 0.13);
      g.stroke();
    } else {
      g.fillStyle = INK;
      g.font = `500 ${Math.round(S * 0.46)}px Inter, system-ui, -apple-system, "Segoe UI", Arial, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(i + 1), cx, cy + S * 0.03);
    }
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const BADGE_VERT = /* glsl */ `
  attribute float aFrame;
  attribute float aPop;
  varying vec2 vUv;
  void main() {
    vUv = vec2((uv.x + aFrame) / ${FRAMES}.0, uv.y);
    vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float s = length(instanceMatrix[0].xyz) * aPop;
    c.xy += position.xy * s;
    gl_Position = projectionMatrix * c;
  }
`;
const BADGE_FRAG = /* glsl */ `
  uniform sampler2D uAtlas;
  varying vec2 vUv;
  void main() {
    vec4 t = texture2D(uAtlas, vUv);
    if (t.a < 0.03) discard;
    gl_FragColor = t;
    #include <colorspace_fragment>
  }
`;

interface Slot {
  /** Hex centre, world. */
  x: number;
  z: number;
  /** Where the bell hangs from (its top), world y. */
  hangY: number;
  /** Direction of the post -> centre arm, unit vector in xz. */
  ux: number;
  uz: number;
  /** Position in the tune (0-based), or -1. */
  tunePos: number;
  /** Seconds since it rang, or -1 when still. */
  age: number;
  rung: boolean;
}

export class BellsView {
  readonly group = new Group();
  private look: Look = 'next';
  private quality: Quality = 'medium';
  private slots: Slot[] = [];
  private melody: readonly number[] = [];
  /** Tune progress, like the simulation's: the position of the next note to hear. */
  private tunePos = 0;
  private bells: readonly Bell[] = [];
  private placements: readonly BellPlacement[] = [];

  private bellMesh: InstancedMesh | null = null;
  private postMesh: InstancedMesh | null = null;
  private armMesh: InstancedMesh | null = null;
  private badgeMesh: InstancedMesh | null = null;
  private frameAttr: InstancedBufferAttribute | null = null;
  private popAttr: InstancedBufferAttribute | null = null;
  private owned: { dispose(): void }[] = [];
  private atlas: CanvasTexture | null = null;
  private animating = 0;

  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly q2 = new Quaternion();
  private readonly pos = new Vector3();
  private readonly scl = new Vector3();
  private readonly axis = new Vector3();
  private readonly col = new Color();

  constructor() {
    this.group.name = 'bells';
    this.group.visible = false;
  }

  /** Look or quality changed: rebuild the meshes. */
  setStyle(look: Look, quality: Quality): void {
    if (look === this.look && quality === this.quality) return;
    this.look = look;
    this.quality = quality;
    this.rebuild();
  }

  /**
   * Show these bells. `melody` = indices of the tune (empty / undefined: no numbers). `placements`
   * has one entry per bell: rim height and ground. Pass no bells to clear.
   */
  set(bells: readonly Bell[] | undefined, melody: readonly number[] | undefined, placements: readonly BellPlacement[]): void {
    this.bells = bells ?? [];
    this.melody = melody ?? [];
    this.placements = placements;
    this.rebuild();
  }

  clear(): void {
    this.set(undefined, undefined, []);
  }

  get count(): number {
    return this.slots.length;
  }

  /** The bell with this index rang: it swings, flashes and (if it is the next note of the tune) gets its tick. */
  ring(index: number): void {
    const s = this.slots[index];
    if (!s) return;
    s.age = 0;
    this.animating++;
    if (this.melody[this.tunePos] === index) {
      this.tunePos++;
      s.rung = true;
      this.writeBadge(index);
    }
    this.flush(index);
    this.commit();
  }

  /** Run stopped or restarted: bells still, ticks gone. */
  reset(): void {
    this.tunePos = 0;
    this.animating = 0;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      s.age = -1;
      s.rung = false;
      this.writeBadge(i);
      this.flush(i);
    }
    this.commit();
  }

  /** Advance swings and flashes by `dtS` seconds (playback time: slow motion slows them too). */
  update(dtS: number): void {
    if (this.animating <= 0) return;
    let still = 0;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      if (s.age < 0) continue;
      s.age += dtS;
      if (s.age > SWING_SECONDS) {
        s.age = -1;
        this.flush(i);
        continue;
      }
      still++;
      this.flush(i);
    }
    this.animating = still;
    this.commit();
  }

  dispose(): void {
    this.disposeMeshes();
    this.atlas?.dispose();
    this.atlas = null;
  }

  // ---- building -------------------------------------------------------------

  private disposeMeshes(): void {
    for (const m of [this.bellMesh, this.postMesh, this.armMesh, this.badgeMesh]) {
      if (m) {
        this.group.remove(m);
        m.dispose();
      }
    }
    this.bellMesh = this.postMesh = this.armMesh = this.badgeMesh = null;
    this.frameAttr = this.popAttr = null;
    for (const o of this.owned) o.dispose();
    this.owned = [];
  }

  private rebuild(): void {
    this.disposeMeshes();
    this.animating = 0;
    this.tunePos = 0;
    const n = this.bells.length;
    this.slots = [];
    this.group.visible = n > 0;
    if (n === 0) return;
    const classic = this.look === 'classic';
    const seg = this.quality === 'low' ? 10 : this.quality === 'medium' ? 12 : 14;
    const high = this.quality === 'high';

    for (let i = 0; i < n; i++) {
      const b = this.bells[i]!;
      const w = hexToWorld(b, 0);
      const p = this.placements[i] ?? { rimY: 1, groundY: -0.1 };
      const ang = postAngle(w.x, w.z);
      this.slots.push({
        x: w.x,
        z: w.z,
        hangY: p.rimY + BELL_H * BELL_SCALE,
        ux: -Math.cos(ang),
        uz: -Math.sin(ang),
        tunePos: this.melody.indexOf(i),
        age: -1,
        rung: false,
      });
    }

    // Bells (or plain gold balls in the classic look).
    let bellGeo: BufferGeometry;
    if (classic) {
      bellGeo = new SphereGeometry(0.18, 14, 10);
      bellGeo.translate(0, -0.18, 0);
    } else bellGeo = bellGeometry(seg);
    const bellMat = new MeshStandardMaterial({ color: GOLD, roughness: classic ? 0.5 : 0.34, metalness: classic ? 0.1 : 0.8, envMapIntensity: 0.9, side: DoubleSide, emissive: 0x4a3512, emissiveIntensity: classic ? 0.3 : 0.18 });
    this.bellMesh = new InstancedMesh(bellGeo, bellMat, n);
    this.bellMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.bellMesh.castShadow = false; // bells hang above the board and barely land on anything
    this.bellMesh.frustumCulled = false;
    this.bellMesh.name = 'bell-bodies';
    this.group.add(this.bellMesh);
    this.owned.push(bellGeo, bellMat);

    if (!classic) {
      // Posts: unit cylinders from y = 0 up to 1, scaled to the height of each bell.
      const postGeo = new CylinderGeometry(0.085, 0.115, 1, high ? 10 : 7, 1);
      postGeo.translate(0, 0.5, 0);
      const postMat = new MeshStandardMaterial({ color: POST, roughness: 0.55, metalness: 0.05, envMapIntensity: 0.3 });
      this.postMesh = new InstancedMesh(postGeo, postMat, n);
      this.postMesh.castShadow = false;
      this.postMesh.frustumCulled = false;
      this.postMesh.name = 'bell-posts';
      // Arms: a curve from the post's top toward the hex centre, ending level with it.
      const curve = new CatmullRomCurve3([
        new Vector3(0, -0.02, 0),
        new Vector3(0, 0.1, 0),
        new Vector3(0.1, 0.24, 0),
        new Vector3(0.32, 0.31, 0),
        new Vector3(0.58, 0.26, 0),
        new Vector3(0.76, 0.1, 0),
        new Vector3(POST_DIST - 0.02, 0.0, 0),
      ]);
      const armGeo = new TubeGeometry(curve, high ? 20 : 10, 0.085, high ? 10 : 6, false);
      this.armMesh = new InstancedMesh(armGeo, postMat, n);
      this.armMesh.castShadow = false;
      this.armMesh.frustumCulled = false;
      this.armMesh.name = 'bell-arms';
      this.group.add(this.postMesh, this.armMesh);
      this.owned.push(postGeo, postMat, armGeo);
      for (let i = 0; i < n; i++) {
        const s = this.slots[i]!;
        const p = this.placements[i] ?? { rimY: 1, groundY: -0.1 };
        // The arm's end must be at the hang point: post top = hang point's height; arm local +x points to the centre.
        const postTop = s.hangY;
        const h = Math.max(0.2, postTop - p.groundY);
        // Post base sits POST_DIST from the centre, opposite the arm direction.
        const px = s.x - s.ux * POST_DIST;
        const pz = s.z - s.uz * POST_DIST;
        this.m.makeScale(1, h, 1).setPosition(px, p.groundY, pz);
        this.postMesh.setMatrixAt(i, this.m);
        // Arm: rotate local +x onto u (about y), start at the post top.
        const yaw = Math.atan2(-s.uz, s.ux);
        this.q.setFromAxisAngle(UP, yaw);
        this.m.compose(this.pos.set(px, postTop, pz), this.q, this.scl.set(1, 1, 1));
        this.armMesh.setMatrixAt(i, this.m);
      }
      this.postMesh.instanceMatrix.needsUpdate = true;
      this.armMesh.instanceMatrix.needsUpdate = true;
    }

    // Number badges for the tune.
    const tuneBells = this.slots.filter((s) => s.tunePos >= 0).length;
    if (tuneBells > 0) {
      this.atlas ??= badgeAtlas();
      const geo = new PlaneGeometry(1, 1);
      const mat = new ShaderMaterial({
        vertexShader: BADGE_VERT,
        fragmentShader: BADGE_FRAG,
        uniforms: { uAtlas: { value: this.atlas } },
        transparent: true,
        depthWrite: false,
        depthTest: false,
      });
      this.badgeMesh = new InstancedMesh(geo, mat, n);
      this.badgeMesh.instanceMatrix.setUsage(DynamicDrawUsage);
      this.badgeMesh.frustumCulled = false;
      this.badgeMesh.renderOrder = 8;
      this.badgeMesh.name = 'bell-badges';
      this.frameAttr = new InstancedBufferAttribute(new Float32Array(n), 1).setUsage(DynamicDrawUsage);
      this.popAttr = new InstancedBufferAttribute(new Float32Array(n).fill(1), 1).setUsage(DynamicDrawUsage);
      geo.setAttribute('aFrame', this.frameAttr);
      geo.setAttribute('aPop', this.popAttr);
      this.group.add(this.badgeMesh);
      this.owned.push(geo, mat);
      for (let i = 0; i < n; i++) this.writeBadge(i);
    }
    for (let i = 0; i < n; i++) this.flush(i);
    this.commit();
  }

  // ---- per-bell updates ------------------------------------------------------

  /** Frame of the badge: the digit of the tune position, or the tick once played. */
  private writeBadge(i: number): void {
    const s = this.slots[i]!;
    if (!this.frameAttr || !this.popAttr) return;
    this.frameAttr.setX(i, s.rung ? TICK : Math.min(Math.max(s.tunePos, 0), DIGITS - 1));
  }

  /** Write the matrices and colours for bell `i` from its current age. */
  private flush(i: number): void {
    const s = this.slots[i]!;
    const calm = reducedMotion();
    const t = s.age;
    const ringing = t >= 0;
    // Damped swing about the axis across the arm; none for reduced motion.
    const swing = ringing && !calm ? 0.5 * Math.exp(-t * 2.6) * Math.cos(t * 17) : 0;
    const flash = ringing ? Math.max(0, 1 - t / FLASH_SECONDS) : 0;
    const pop = 1 + flash * 0.22;
    this.axis.set(s.uz, 0, -s.ux);
    this.q.setFromAxisAngle(this.axis, swing);
    // A bell that rang a tune note keeps a faint glow? No: only the flash. Bells in the tune are marked by their badge.
    this.m.compose(this.pos.set(s.x, s.hangY, s.z), this.q, this.scl.setScalar(BELL_SCALE * pop));
    this.bellMesh!.setMatrixAt(i, this.m);
    const v = 1 + flash * 1.1;
    this.bellMesh!.setColorAt(i, this.col.setRGB(v, v * (1 - 0.1 * flash), v * (1 - 0.5 * flash)));
    if (this.badgeMesh && s.tunePos >= 0) {
      const lift = BADGE_LIFT + flash * 0.1;
      this.q2.identity();
      this.m.compose(this.pos.set(s.x, s.hangY + lift, s.z), this.q2, this.scl.setScalar(BADGE_SIZE));
      this.badgeMesh.setMatrixAt(i, this.m);
      this.popAttr?.setX(i, 1 + flash * 0.3);
    } else if (this.badgeMesh) {
      // Bells outside the tune show no badge: collapse the instance.
      this.m.makeScale(0, 0, 0);
      this.badgeMesh.setMatrixAt(i, this.m);
    }
  }

  private commit(): void {
    if (this.bellMesh) {
      this.bellMesh.instanceMatrix.needsUpdate = true;
      if (this.bellMesh.instanceColor) this.bellMesh.instanceColor.needsUpdate = true;
    }
    if (this.badgeMesh) {
      this.badgeMesh.instanceMatrix.needsUpdate = true;
      if (this.frameAttr) this.frameAttr.needsUpdate = true;
      if (this.popAttr) this.popAttr.needsUpdate = true;
    }
  }
}

export { BELL_H, BELL_SCALE };
