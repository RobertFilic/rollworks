/** The marble mesh, its dotted ghost trail, and confetti. All buffers preallocated. */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DynamicDrawUsage,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Points,
  PointsMaterial,
  Quaternion,
  SphereGeometry,
  SRGBColorSpace,
  Texture,
  Vector3,
  type Camera,
} from 'three';
import { MARBLE_RADIUS, SIM_MAX_TICKS } from '../core/constants';
import { COLORS } from './palette';
import { buildSkin } from './marbleSkins';
import type { NextMarble } from './marbleNext';
import { DEFAULT_WOBBLE, marbleById, type MarbleDef, type MarbleId } from '../marbles/catalogue';
import { MarbleEyes, type Expression } from './marbleEyes';
import type { Particles } from './particles';
import type { Look, Quality } from './settings';

const css = (hex: number): string => `#${hex.toString(16).padStart(6, '0')}`;

/** Classic look: stripes and a dot in the marble's colours (the cherry's are the original ones). */
function stripedTexture(base: number, stripe: number, dot: number): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = css(base);
  g.fillRect(0, 0, 128, 64);
  g.fillStyle = css(stripe);
  for (let i = 0; i < 4; i++) g.fillRect(i * 32 + 4, 0, 10, 64);
  g.fillStyle = css(dot);
  g.beginPath();
  g.arc(64, 32, 9, 0, Math.PI * 2);
  g.fill();
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

function blobTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  const r = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.5, 'rgba(255,255,255,0.55)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}

function dotTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#fff';
  g.beginPath();
  g.arc(16, 16, 14, 0, Math.PI * 2);
  g.fill();
  return new CanvasTexture(c);
}

/** 'next' look: the visual marble is a bit bigger than the sim marble (sim radius unchanged). */
export const VISUAL_SCALE = 1.25;
const TRAIL_MAX = Math.ceil(SIM_MAX_TICKS / 3) + 2;
const CONFETTI = 140;
const GRAVITY = 7;

export class MarbleView {
  readonly group = new Group();
  readonly marble: Mesh;
  /** Holds the marble: world position and the landing squash (the marble inside it rolls). */
  private readonly rig = new Group();
  private eyes: MarbleEyes | null = null;
  private particles: Particles | null = null;
  private camera: Camera | null = null;
  private squashAmp = 0;
  private squashT = 99;
  private baseY = 0;
  /** Happy hop at the goal: the marble pops up out of the cup so its face shows. */
  private lift = 0;
  private liftT = -1;
  private liftTo = 0;
  private sparkleDist = 0;
  private sparkleEvery = 0.28;
  private velX = 0;
  private velY = 0;
  private velZ = 0;
  private posX = 0;
  private posZ = 0;
  private readonly marbleMat: MeshStandardMaterial;
  private skin: MarbleDef = marbleById('cherry');
  private env: Texture | null = null;
  private wobble = DEFAULT_WOBBLE;
  private readonly classicGeo: SphereGeometry;
  private nextMarble: NextMarble | null = null;
  private nextQuality: Quality | null = null;
  private readonly blob: Mesh;
  private readonly blobMat: MeshBasicMaterial;
  private readonly blobTex: CanvasTexture | null;
  private tex: Texture | null;
  private readonly dot: Texture | null;

  private readonly trailGeo = new BufferGeometry();
  private readonly trail: Points;
  private readonly trailMat: PointsMaterial;

  private readonly confGeo = new BufferGeometry();
  private readonly confPos = new Float32Array(CONFETTI * 3);
  private readonly confCol = new Float32Array(CONFETTI * 3);
  private readonly confVel = new Float32Array(CONFETTI * 3);
  private readonly confLife = new Float32Array(CONFETTI);
  private readonly confMat: PointsMaterial;
  private readonly confetti: Points;
  private confActive = false;
  private seed = 12345;

  private readonly last = new Vector3();
  private hasLast = false;
  private readonly axis = new Vector3();
  private readonly dq = new Quaternion();

  constructor(envMap: Texture | null) {
    this.env = envMap;
    this.tex = stripedTexture(this.skin.classic.base, this.skin.classic.accent, this.skin.classic.extra);
    this.dot = dotTexture();
    this.marbleMat = new MeshStandardMaterial({
      color: this.tex ? 0xffffff : COLORS.marble,
      map: this.tex,
      metalness: 0.45,
      roughness: 0.12,
      envMap,
      envMapIntensity: 1.1,
    });
    this.classicGeo = new SphereGeometry(MARBLE_RADIUS, 24, 16);
    this.marble = new Mesh(this.classicGeo, this.marbleMat);
    this.marble.castShadow = true;
    this.marble.visible = false;

    this.trailGeo.setAttribute('position', new BufferAttribute(new Float32Array(TRAIL_MAX * 3), 3).setUsage(DynamicDrawUsage));
    this.trailGeo.setDrawRange(0, 0);
    this.trailMat = new PointsMaterial({
      color: COLORS.trail,
      size: 6,
      sizeAttenuation: false,
      map: this.dot,
      transparent: true,
      opacity: 0.55,
      alphaTest: 0.1,
      depthWrite: false,
    });
    this.trail = new Points(this.trailGeo, this.trailMat);
    this.trail.frustumCulled = false;
    this.trail.visible = false;

    this.confGeo.setAttribute('position', new BufferAttribute(this.confPos, 3).setUsage(DynamicDrawUsage));
    this.confGeo.setAttribute('color', new BufferAttribute(this.confCol, 3).setUsage(DynamicDrawUsage));
    this.confMat = new PointsMaterial({
      size: 9,
      sizeAttenuation: false,
      vertexColors: true,
      map: this.dot,
      transparent: true,
      alphaTest: 0.1,
      depthWrite: false,
    });
    this.confetti = new Points(this.confGeo, this.confMat);
    this.confetti.frustumCulled = false;
    this.confetti.visible = false;

    this.blobTex = blobTexture();
    this.blobMat = new MeshBasicMaterial({ map: this.blobTex, transparent: true, opacity: 0.55, depthWrite: false, color: 0x0b1840 });
    this.blob = new Mesh(new PlaneGeometry(MARBLE_RADIUS * 3.4, MARBLE_RADIUS * 3.4).rotateX(-Math.PI / 2), this.blobMat);
    this.blob.visible = false;
    this.blob.renderOrder = 2;
    this.rig.add(this.marble);
    this.group.add(this.rig, this.blob, this.trail, this.confetti);
  }

  /** Classic keeps the striped marble in the chosen colours; 'next' swaps in the skin's marble (per tier). */
  setStyle(look: Look, quality: Quality, env: Texture | null): void {
    this.env = env;
    const want = look === 'next' ? quality : null;
    if (want === this.nextQuality) return;
    this.nextQuality = want;
    this.restyle();
  }

  /** Choose which marble of the collection is drawn (both looks). */
  setSkin(id: MarbleId): void {
    if (id === this.skin.id) return;
    this.skin = marbleById(id);
    this.restyle();
  }

  private restyle(): void {
    const want = this.nextQuality;
    const skin = this.skin;
    this.blob.visible = false;
    this.marble.scale.setScalar(1);
    if (this.nextMarble) {
      this.marble.remove(this.nextMarble.outline);
      if (this.nextMarble.core) this.marble.remove(this.nextMarble.core);
      this.nextMarble.dispose();
      this.nextMarble = null;
    }
    this.wobble = skin.wobble ?? DEFAULT_WOBBLE;
    // 'next': the soft blob under the marble is its shadow (one draw less in the shadow pass).
    this.marble.castShadow = !want;
    if (want && !this.eyes) {
      this.eyes = new MarbleEyes();
      this.group.add(this.eyes.group);
    } else if (!want && this.eyes) {
      this.group.remove(this.eyes.group);
      this.eyes.dispose();
      this.eyes = null;
    }
    this.sparkleEvery = want === 'low' ? 0.5 : (skin.sparkleEvery ?? 0.28);
    if (!want) {
      const c = skin.classic;
      this.tex?.dispose();
      this.tex = stripedTexture(c.base, c.accent, c.extra);
      this.marbleMat.map = this.tex;
      this.marbleMat.color.setHex(this.tex ? 0xffffff : c.base);
      this.marbleMat.metalness = c.metalness;
      this.marbleMat.roughness = c.roughness;
      this.marbleMat.envMapIntensity = c.envIntensity;
      this.marbleMat.needsUpdate = true;
      this.marble.geometry = this.classicGeo;
      this.marble.material = this.marbleMat;
      return;
    }
    this.nextMarble = buildSkin(skin.id, want, this.env);
    this.marble.geometry = this.nextMarble.geometry;
    this.marble.material = this.nextMarble.material;
    if (this.nextMarble.core) this.marble.add(this.nextMarble.core);
    this.marble.add(this.nextMarble.outline);
    this.marble.scale.setScalar(VISUAL_SCALE);
  }

  /** Give the marble the shared particles and the camera its eyes face (next look only draws them). */
  attach(particles: Particles, camera: Camera): void {
    this.particles = particles;
    this.camera = camera;
  }

  setExpression(e: Expression): void {
    this.eyes?.setExpression(e);
  }

  get expression(): Expression {
    return this.eyes?.expression ?? 'normal';
  }

  /** The marble reached the goal: it hops up out of the cup (statically, with reduced motion). */
  celebrate(animate: boolean): void {
    if (!this.nextQuality) return;
    this.liftTo = 0.36;
    if (animate) this.liftT = 0;
    else this.lift = this.liftTo;
  }

  /** Landing squash: strength 0..1 (squashes the sphere flat, then it wobbles back). */
  squash(strength: number): void {
    if (!this.nextQuality) return;
    this.squashAmp = Math.min(0.5, 0.26 * strength * this.wobble.gain);
    this.squashT = 0;
  }

  private rand(): number {
    // Tiny LCG: cosmetic randomness only, but reproducible.
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  /** Put the marble at a world position and roll it by the distance travelled since last call. */
  setMarble(x: number, y: number, z: number): void {
    this.marble.visible = true;
    if (this.hasLast) {
      this.velX = x - this.last.x;
      this.velY = y - this.last.y;
      this.velZ = z - this.last.z;
      const dx = x - this.last.x;
      const dz = z - this.last.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 1e-6) {
        // Axis = up × travel direction; angle = distance / radius.
        this.axis.set(dz / dist, 0, -dx / dist);
        this.dq.setFromAxisAngle(this.axis, dist / MARBLE_RADIUS);
        this.marble.quaternion.premultiply(this.dq);
      }
    }
    this.last.set(x, y, z);
    this.hasLast = true;
    // The bigger visual marble is lifted so it still rests on the path (no clipping into the floor).
    const lift = this.nextQuality ? MARBLE_RADIUS * (VISUAL_SCALE - 1) : 0;
    this.baseY = y + lift;
    this.posX = x;
    this.posZ = z;
    this.rig.position.set(x, this.baseY + this.lift, z);
    if (this.nextQuality) {
      this.eyes?.setVisible(true);
      this.blob.visible = true;
      this.blob.position.set(x, y - MARBLE_RADIUS + 0.012, z);
    }
  }

  hideMarble(): void {
    this.marble.visible = false;
    this.blob.visible = false;
    this.hasLast = false;
    this.eyes?.setVisible(false);
    this.eyes?.setExpression('normal');
    this.squashT = 99;
    this.rig.scale.setScalar(1);
    this.sparkleDist = 0;
    this.lift = 0;
    this.liftT = -1;
  }

  /** Show the dotted trail from `count` xyz triples in `src`. */
  showTrail(src: Float32Array, count: number): void {
    const attr = this.trailGeo.getAttribute('position') as BufferAttribute;
    const n = Math.min(count, TRAIL_MAX);
    (attr.array as Float32Array).set(src.subarray(0, n * 3));
    attr.needsUpdate = true;
    this.trailGeo.setDrawRange(0, n);
    this.trail.visible = n > 1;
  }

  hideTrail(): void {
    this.trail.visible = false;
  }

  /** Burst of confetti at a world point. */
  burst(x: number, y: number, z: number): void {
    const c = new Color();
    for (let i = 0; i < CONFETTI; i++) {
      const a = this.rand() * Math.PI * 2;
      const sp = 1.2 + this.rand() * 2.6;
      this.confPos[i * 3] = x;
      this.confPos[i * 3 + 1] = y;
      this.confPos[i * 3 + 2] = z;
      this.confVel[i * 3] = Math.cos(a) * sp;
      this.confVel[i * 3 + 1] = 3 + this.rand() * 3.5;
      this.confVel[i * 3 + 2] = Math.sin(a) * sp;
      this.confLife[i] = 1.4 + this.rand() * 1.0;
      c.setHex(COLORS.confetti[i % COLORS.confetti.length]!);
      this.confCol[i * 3] = c.r;
      this.confCol[i * 3 + 1] = c.g;
      this.confCol[i * 3 + 2] = c.b;
    }
    this.confActive = true;
    this.confetti.visible = true;
    (this.confGeo.getAttribute('color') as BufferAttribute).needsUpdate = true;
  }

  clearConfetti(): void {
    this.confActive = false;
    this.confetti.visible = false;
  }

  /** Advance confetti by `dt` seconds. */
  update(dt: number): void {
    this.updateNext(dt);
    if (!this.confActive) return;
    let alive = 0;
    for (let i = 0; i < CONFETTI; i++) {
      const life = this.confLife[i]!;
      if (life <= 0) {
        this.confPos[i * 3 + 1] = -100;
        continue;
      }
      alive++;
      this.confLife[i] = life - dt;
      this.confVel[i * 3 + 1] = this.confVel[i * 3 + 1]! - GRAVITY * dt;
      this.confPos[i * 3] = this.confPos[i * 3]! + this.confVel[i * 3]! * dt;
      this.confPos[i * 3 + 1] = this.confPos[i * 3 + 1]! + this.confVel[i * 3 + 1]! * dt;
      this.confPos[i * 3 + 2] = this.confPos[i * 3 + 2]! + this.confVel[i * 3 + 2]! * dt;
    }
    (this.confGeo.getAttribute('position') as BufferAttribute).needsUpdate = true;
    if (alive === 0) this.clearConfetti();
  }

  /** Squash, eyes and sparkle trail (next look, while the marble is shown). */
  private updateNext(dt: number): void {
    if (!this.nextQuality || !this.marble.visible) return;
    const r = MARBLE_RADIUS * VISUAL_SCALE;
    if (this.liftT >= 0) {
      this.liftT += dt;
      const k = Math.min(this.liftT / 0.45, 1);
      // Ease out with a little overshoot, then bob gently.
      const x = k - 1;
      this.lift = this.liftTo * (1 + 2.2 * x * x * x + 1.2 * x * x) + (k >= 1 ? 0.025 * Math.sin((this.liftT - 0.45) * 5) : 0);
    }
    if (this.squashT < 1) {
      this.squashT += dt;
      const t = this.squashT;
      const s = this.squashAmp * Math.exp(-t * this.wobble.decay) * Math.cos(t * this.wobble.freq);
      if (t > 5.2 / this.wobble.decay) this.squashT = 99;
      const sy = 1 - s;
      const sxz = 1 + s * 0.55;
      this.rig.scale.set(sxz, sy, sxz);
      // Keep the bottom of the sphere where it was.
      this.rig.position.y = this.baseY + this.lift - (1 - sy) * r;
    } else if (this.rig.scale.y !== 1) {
      this.rig.scale.setScalar(1);
      this.rig.position.y = this.baseY + this.lift;
    } else {
      this.rig.position.y = this.baseY + this.lift;
    }
    const d = Math.hypot(this.velX, this.velY, this.velZ);
    if (this.eyes && this.camera) {
      if (d > 1e-5) this.eyes.look((this.velX / d) * 1.5, (this.velY / d) * 1.5, (this.velZ / d) * 1.5, this.camera);
      this.eyes.update(dt, this.posX, this.baseY + this.lift, this.posZ, this.camera);
    }
    // Sparkle trail: a spark every so often while moving.
    if (this.particles && d > 0) {
      this.sparkleDist += d;
      if (this.sparkleDist >= this.sparkleEvery) {
        this.sparkleDist = 0;
        this.particles.sparkle(this.posX, this.baseY, this.posZ);
      }
    }
    this.velX = this.velY = this.velZ = 0;
  }

  dispose(): void {
    this.eyes?.dispose();
    this.nextMarble?.dispose();
    this.blob.geometry.dispose();
    this.blobMat.dispose();
    this.blobTex?.dispose();
    this.classicGeo.dispose();
    this.marbleMat.dispose();
    this.tex?.dispose();
    this.dot?.dispose();
    this.trailGeo.dispose();
    this.trailMat.dispose();
    this.confGeo.dispose();
    this.confMat.dispose();
  }
}
