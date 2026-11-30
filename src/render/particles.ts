/**
 * One pooled particle system for every puff, spark and confetti of the 'next' look. A single
 * THREE.Points with preallocated typed arrays: nothing is allocated while playing. Sizes are in
 * world units (scaled to pixels from the camera each frame), so the effects read the same at any zoom.
 */
import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, NormalBlending, Points, ShaderMaterial } from 'three';
import { COLORS } from './palette';
import type { Quality } from './settings';

const POOL = 360;
const ATTRS = ['position', 'aColor', 'aSize', 'aShape'] as const;

const SHAPE_PUFF = 0;
const SHAPE_STAR = 1;
const SHAPE_DISC = 2;
const SHAPE_SPARK = 3;

const VERT = /* glsl */ `
attribute vec4 aColor;
attribute float aSize;
attribute float aShape;
uniform float uPx;
varying vec4 vColor;
varying float vShape;
void main() {
  vColor = aColor;
  vShape = aShape;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(aSize * uPx, 0.0);
}`;

const FRAG = /* glsl */ `
varying vec4 vColor;
varying float vShape;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = length(p);
  float a;
  if (vShape < 0.5) {
    a = smoothstep(1.0, 0.25, r);
  } else if (vShape < 1.5) {
    // five-point star, from a polar radius that wobbles with the angle
    float ang = atan(p.x, -p.y);
    float k = cos(5.0 * ang) * 0.5 + 0.5;
    float edge = mix(0.42, 0.98, pow(k, 1.6));
    a = smoothstep(edge + 0.06, edge - 0.06, r);
  } else if (vShape < 2.5) {
    a = smoothstep(1.0, 0.82, max(abs(p.x), abs(p.y)));
  } else {
    // four-point sparkle
    float d = min(abs(p.x), abs(p.y));
    float len = max(abs(p.x), abs(p.y));
    a = smoothstep(0.2, 0.0, d + len * 0.18) * smoothstep(1.0, 0.7, len);
    a = max(a, smoothstep(0.35, 0.0, r));
  }
  if (a * vColor.a < 0.01) discard;
  gl_FragColor = vec4(vColor.rgb, vColor.a * a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Particles {
  readonly points: Points;
  private readonly geo = new BufferGeometry();
  private readonly mat: ShaderMaterial;
  private readonly pos = new Float32Array(POOL * 3);
  private readonly col = new Float32Array(POOL * 4);
  private readonly size = new Float32Array(POOL);
  private readonly shape = new Float32Array(POOL);
  private readonly vel = new Float32Array(POOL * 3);
  private readonly life = new Float32Array(POOL);
  private readonly maxLife = new Float32Array(POOL);
  private readonly s0 = new Float32Array(POOL);
  private readonly s1 = new Float32Array(POOL);
  private readonly a0 = new Float32Array(POOL);
  private readonly grav = new Float32Array(POOL);
  private readonly drag = new Float32Array(POOL);
  private readonly swirl = new Float32Array(POOL);
  private readonly flutter = new Float32Array(POOL);
  private readonly seedArr = new Float32Array(POOL);
  private cursor = 0;
  private seed = 987654321;
  private alive = 0;
  private dirty = false;
  /** Share of effects spawned (low tier spawns fewer). */
  density = 1;
  private readonly tmpColor = new Color();

  constructor() {
    const dyn = (a: Float32Array, n: number): BufferAttribute => new BufferAttribute(a, n).setUsage(DynamicDrawUsage);
    this.geo.setAttribute('position', dyn(this.pos, 3));
    this.geo.setAttribute('aColor', dyn(this.col, 4));
    this.geo.setAttribute('aSize', dyn(this.size, 1));
    this.geo.setAttribute('aShape', dyn(this.shape, 1));
    this.mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uPx: { value: 40 } },
      transparent: true,
      depthWrite: false,
      blending: NormalBlending,
    });
    this.points = new Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    this.points.visible = false;
  }

  setQuality(q: Quality): void {
    this.density = q === 'low' ? 0.5 : q === 'medium' ? 0.8 : 1;
  }

  private rnd(): number {
    // Cosmetic randomness only, but reproducible.
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private count(n: number): number {
    return Math.max(1, Math.round(n * this.density));
  }

  private spawn(
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    life: number, s0: number, s1: number, hex: number, alpha: number,
    grav: number, drag: number, shape: number, swirl = 0, flutter = 0,
  ): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % POOL;
    if (this.life[i]! <= 0) this.alive++;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.life[i] = this.maxLife[i] = life;
    this.s0[i] = s0;
    this.s1[i] = s1;
    this.a0[i] = alpha;
    this.grav[i] = grav;
    this.drag[i] = drag;
    this.swirl[i] = swirl;
    this.flutter[i] = flutter;
    this.seedArr[i] = this.rnd() * 6.283;
    this.shape[i] = shape;
    this.tmpColor.setHex(hex);
    this.col[i * 4] = this.tmpColor.r;
    this.col[i * 4 + 1] = this.tmpColor.g;
    this.col[i * 4 + 2] = this.tmpColor.b;
    this.col[i * 4 + 3] = alpha;
    this.size[i] = s0;
    this.dirty = true;
    this.points.visible = true;
  }

  // --- effects -------------------------------------------------------------------------------

  /** Soft dust ring at ground level: piece landing, marble landing, falling over. */
  dust(x: number, y: number, z: number, strength = 1): void {
    const n = this.count(7 * strength);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 6.283 + this.rnd() * 0.8;
      const sp = 0.5 + this.rnd() * 0.6;
      this.spawn(x + Math.cos(a) * 0.1, y, z + Math.sin(a) * 0.1, Math.cos(a) * sp * strength, 0.25 + this.rnd() * 0.3, Math.sin(a) * sp * strength, 0.5 + this.rnd() * 0.2, 0.16, 0.42 * (0.7 + strength * 0.3), 0xf3ead8, 0.7, 0, 3.2, SHAPE_PUFF);
    }
  }

  /** Cannon smoke: a puff shoved out along (dx, dz) with some rising grey puffs. */
  smoke(x: number, y: number, z: number, dx: number, dz: number): void {
    const n = this.count(8);
    for (let k = 0; k < n; k++) {
      const sp = 0.6 + this.rnd() * 1.1;
      const side = (this.rnd() - 0.5) * 0.9;
      this.spawn(x, y, z, dx * sp - dz * side, 0.45 + this.rnd() * 0.5, dz * sp + dx * side, 0.8 + this.rnd() * 0.35, 0.26, 0.95, k % 3 === 0 ? 0xffffff : 0xdfe2ea, 0.95, -0.2, 2.0, SHAPE_PUFF);
    }
    for (let k = 0; k < this.count(4); k++) {
      this.spawn(x, y, z, dx * (1.6 + this.rnd()) + (this.rnd() - 0.5) * 0.5, 0.5 + this.rnd() * 0.5, dz * (1.6 + this.rnd()) + (this.rnd() - 0.5) * 0.5, 0.35, 0.09, 0.02, 0xffd36a, 1, 0, 1.5, SHAPE_SPARK);
    }
  }

  /** Water splash: blue droplets thrown up, a pale ring puff. */
  splash(x: number, y: number, z: number): void {
    const n = this.count(22);
    for (let k = 0; k < n; k++) {
      const a = this.rnd() * 6.283;
      const sp = 0.3 + this.rnd() * 0.9;
      this.spawn(x, y, z, Math.cos(a) * sp, 2.2 + this.rnd() * 2.2, Math.sin(a) * sp, 0.75 + this.rnd() * 0.3, 0.08 + this.rnd() * 0.05, 0.05, k % 4 === 0 ? 0xffffff : 0x66c4ff, 0.95, 9, 0.4, SHAPE_DISC);
    }
    for (let k = 0; k < this.count(6); k++) {
      const a = (k / 6) * 6.283;
      this.spawn(x, y + 0.02, z, Math.cos(a) * 0.9, 0.2, Math.sin(a) * 0.9, 0.55, 0.16, 0.5, 0xe6f6ff, 0.65, 0, 3, SHAPE_PUFF);
    }
  }

  /** Cartoon "bonk": yellow stars flying out around a point. */
  bonk(x: number, y: number, z: number): void {
    const n = this.count(6);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 6.283 + this.rnd() * 0.4;
      const sp = 0.9 + this.rnd() * 0.5;
      this.spawn(x, y + 0.1, z, Math.cos(a) * sp, 1.8 + this.rnd() * 0.8, Math.sin(a) * sp, 0.8, 0.26, 0.14, k % 2 ? 0xffe14a : 0xffffff, 1, 6, 0.6, SHAPE_STAR);
    }
    this.dust(x, y - 0.1, z, 0.6);
  }

  /** Tiny trail sparkle, left behind a rolling marble. */
  sparkle(x: number, y: number, z: number): void {
    this.spawn(x + (this.rnd() - 0.5) * 0.1, y + (this.rnd() - 0.2) * 0.1, z + (this.rnd() - 0.5) * 0.1, (this.rnd() - 0.5) * 0.2, 0.15 + this.rnd() * 0.2, (this.rnd() - 0.5) * 0.2, 0.55, 0.15, 0.02, this.rnd() < 0.5 ? 0xffffff : 0xffe9a8, 0.95, 0, 1.2, SHAPE_SPARK);
  }

  /** Catcher swirl: sparkles spiralling in around the funnel mouth. */
  catchSwirl(x: number, y: number, z: number): void {
    const n = this.count(12);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 6.283;
      const r = 0.55;
      const sp = 1.6;
      // Start on the rim moving tangentially; the velocity keeps turning, so the path spirals inward.
      this.spawn(x + Math.cos(a) * r, y + 0.05, z + Math.sin(a) * r, -Math.sin(a) * sp, 0.4, Math.cos(a) * sp, 0.7, 0.14, 0.03, k % 2 ? 0xd5f27a : 0xffffff, 1, -0.5, 1.6, SHAPE_SPARK, 5.5);
    }
  }

  /** Gravity confetti bursting up from the goal. */
  confetti(x: number, y: number, z: number): void {
    const n = this.count(110);
    for (let k = 0; k < n; k++) {
      const a = this.rnd() * 6.283;
      const sp = 0.8 + this.rnd() * 2.4;
      const hex = COLORS.confetti[k % COLORS.confetti.length]!;
      this.spawn(x, y, z, Math.cos(a) * sp, 3.6 + this.rnd() * 3.4, Math.sin(a) * sp, 1.8 + this.rnd() * 1.2, 0.1 + this.rnd() * 0.07, 0.1, hex, 1, 8, 0.45, SHAPE_DISC, 0, 1);
    }
    for (let k = 0; k < this.count(8); k++) {
      const a = (k / 8) * 6.283;
      this.spawn(x, y, z, Math.cos(a) * 1.4, 2.5 + this.rnd(), Math.sin(a) * 1.4, 1.1, 0.3, 0.12, k % 2 ? 0xffe14a : 0xffffff, 1, 5, 0.8, SHAPE_STAR);
    }
  }

  clear(): void {
    this.life.fill(0);
    this.size.fill(0);
    this.alive = 0;
    this.dirty = true;
  }

  /** Advance every live particle. `pxPerUnit`: screen pixels per world unit at the current zoom. */
  update(dt: number, pxPerUnit: number): void {
    this.mat.uniforms.uPx!.value = pxPerUnit;
    if (this.alive === 0) {
      if (this.dirty) {
        this.mark();
        this.dirty = false;
        this.points.visible = false;
      }
      return;
    }
    let alive = 0;
    for (let i = 0; i < POOL; i++) {
      let life = this.life[i]!;
      if (life <= 0) continue;
      life -= dt;
      if (life <= 0) {
        this.life[i] = 0;
        this.size[i] = 0;
        this.col[i * 4 + 3] = 0;
        continue;
      }
      this.life[i] = life;
      alive++;
      const k = 1 - life / this.maxLife[i]!;
      const drag = Math.exp(-this.drag[i]! * dt);
      let vx = this.vel[i * 3]! * drag;
      let vy = this.vel[i * 3 + 1]! * drag - this.grav[i]! * dt;
      let vz = this.vel[i * 3 + 2]! * drag;
      const sw = this.swirl[i]!;
      if (sw !== 0) {
        const c = Math.cos(sw * dt);
        const s = Math.sin(sw * dt);
        const nx = vx * c - vz * s;
        vz = vx * s + vz * c;
        vx = nx;
      }
      this.vel[i * 3] = vx;
      this.vel[i * 3 + 1] = vy;
      this.vel[i * 3 + 2] = vz;
      this.pos[i * 3] = this.pos[i * 3]! + vx * dt;
      this.pos[i * 3 + 1] = this.pos[i * 3 + 1]! + vy * dt;
      this.pos[i * 3 + 2] = this.pos[i * 3 + 2]! + vz * dt;
      let size = this.s0[i]! + (this.s1[i]! - this.s0[i]!) * k;
      if (this.flutter[i]! > 0) size *= 0.35 + 0.65 * Math.abs(Math.cos(life * 11 + this.seedArr[i]!));
      this.size[i] = size;
      // Fade out over the last 45% of life.
      this.col[i * 4 + 3] = this.a0[i]! * Math.min(1, (1 - k) / 0.45);
    }
    this.alive = alive;
    this.mark();
    if (alive === 0) this.dirty = true;
  }

  private mark(): void {
    for (const n of ATTRS) (this.geo.getAttribute(n) as BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}

