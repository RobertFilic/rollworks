/**
 * One pooled particle system for every puff, mote and glow of the 'next' look. A single
 * THREE.Points with preallocated typed arrays: nothing is allocated while playing. Sizes are in
 * world units (scaled to pixels from the camera each frame), so the effects read the same at any zoom.
 */
import { BufferAttribute, BufferGeometry, CanvasTexture, Color, DynamicDrawUsage, LinearFilter, NormalBlending, Points, ShaderMaterial, SRGBColorSpace, type Texture } from 'three';
import { FX } from './palette';
import type { Quality } from './settings';

const POOL = 360;
const ATTRS = ['position', 'aColor', 'aSize', 'aShape', 'aRot'] as const;

const SHAPE_PUFF = 0;
const SHAPE_DISC = 2;
const SHAPE_RING = 5;
/** Shaded smoke puffs from the 2x2 atlas: shapes SHAPE_SMOKE .. SHAPE_SMOKE + 3. */
const SHAPE_SMOKE = 10;
const SMOKE_CELLS = 4;

/** Warm bone fresh from the barrel, drifting to a cool slate-grey as it thins out. */
const SMOKE_WARM = new Color(FX.dustWarm);
const SMOKE_GREY = new Color(FX.dustCool);
/** Overall opacity of the vapour: soft and see-through, never a solid cartoon cloud. */
const SMOKE_ALPHA = 0.72;
/** A light breeze (world units / s) that carries smoke away as it grows. */
const WIND_X = 0.32;
const WIND_Z = -0.16;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/**
 * One 128 px canvas, 2x2 cells of 64 px, each a soft "volumetric" puff: a cluster of round
 * lobes, lit from the top left (warm bone), shaded underneath (cool slate) with soft creases
 * where lobes overlap. Drawn once; tinted per particle in the shader.
 */
export function smokeAtlas(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const S = 128;
  const C = S / 2;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  if (!g) return null;
  // Lobes (x, y, r) in a -1..1 cell, y down. Every shape stays inside a 0.92 radius so a rotated sprite is never clipped.
  const SHAPES: ReadonlyArray<ReadonlyArray<readonly [number, number, number]>> = [
    [[0, 0.12, 0.6], [-0.4, 0.28, 0.4], [0.42, 0.24, 0.42], [-0.16, -0.3, 0.4], [0.26, -0.32, 0.32]],
    [[-0.46, 0.18, 0.38], [0, 0.22, 0.48], [0.46, 0.14, 0.38], [-0.22, -0.2, 0.36], [0.24, -0.26, 0.34]],
    [[0, 0.32, 0.44], [-0.32, 0.02, 0.4], [0.32, -0.04, 0.42], [0.02, -0.38, 0.38]],
    [[-0.22, 0.2, 0.4], [0.28, 0.16, 0.38], [0, -0.2, 0.44], [-0.42, -0.14, 0.26], [0.46, -0.2, 0.25]],
  ];
  const mixc = (a: number[], b: number[], t: number): string => `${Math.round(a[0]! + (b[0]! - a[0]!) * t)},${Math.round(a[1]! + (b[1]! - a[1]!) * t)},${Math.round(a[2]! + (b[2]! - a[2]!) * t)}`;
  const LIGHT = [250, 248, 242];
  const MID = [236, 236, 236];
  const SHADE = [186, 192, 206];
  for (let cell = 0; cell < SMOKE_CELLS; cell++) {
    const ox = (cell % 2) * C;
    const oy = Math.floor(cell / 2) * C;
    g.save();
    g.beginPath();
    g.rect(ox, oy, C, C);
    g.clip();
    const lobes = [...SHAPES[cell]!].sort((a, b) => b[1] - a[1]); // low lobes first, high ones overlap them
    for (const [lx, ly, lr] of lobes) {
      const cx = ox + C / 2 + lx * (C / 2);
      const cy = oy + C / 2 + ly * (C / 2);
      const r = lr * (C / 2);
      const low = Math.min(Math.max((ly + 0.4) / 0.8, 0), 1); // 0 at the top of the puff, 1 at the bottom
      const gr = g.createRadialGradient(cx - r * 0.25, cy - r * 0.32, r * 0.08, cx, cy, r);
      gr.addColorStop(0, `rgba(${mixc(LIGHT, MID, low * 0.7)},1)`);
      gr.addColorStop(0.5, `rgba(${mixc(MID, SHADE, low * 0.55)},1)`);
      gr.addColorStop(0.84, `rgba(${mixc(SHADE, MID, 0.15)},1)`);
      gr.addColorStop(1, `rgba(${mixc(SHADE, MID, 0.15)},0)`);
      g.fillStyle = gr;
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.fill();
    }
    // One soft light from above over the whole puff: warm on top, cool underneath.
    g.globalCompositeOperation = 'source-atop';
    const sh = g.createLinearGradient(0, oy + 4, 0, oy + C - 4);
    sh.addColorStop(0, 'rgba(255,244,226,0.22)');
    sh.addColorStop(0.5, 'rgba(255,255,255,0)');
    sh.addColorStop(1, 'rgba(140,150,176,0.26)');
    g.fillStyle = sh;
    g.fillRect(ox, oy, C, C);
    g.restore();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.flipY = false; // gl_PointCoord has y = 0 at the top, like the canvas
  t.generateMipmaps = false;
  t.minFilter = LinearFilter;
  t.magFilter = LinearFilter;
  return t;
}

const VERT = /* glsl */ `
attribute vec4 aColor;
attribute float aSize;
attribute float aShape;
attribute float aRot;
uniform float uPx;
varying vec4 vColor;
varying float vShape;
varying float vRot;
void main() {
  vColor = aColor;
  vShape = aShape;
  vRot = aRot;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  // Some phone GPUs cap point sprites near 500 px; clamp so a big puff shrinks instead of vanishing.
  gl_PointSize = clamp(aSize * uPx, 0.0, 480.0);
}`;

const FRAG = /* glsl */ `
uniform sampler2D uAtlas;
varying vec4 vColor;
varying float vShape;
varying float vRot;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = length(p);
  float a;
  vec3 rgb = vColor.rgb;
  if (vShape > 9.5) {
    // shaded smoke puff from the atlas, turned by its own angle
    float cs = cos(vRot);
    float sn = sin(vRot);
    vec2 q = vec2(cs * p.x - sn * p.y, sn * p.x + cs * p.y);
    float cell = floor(vShape - 9.5);
    vec2 uv = (vec2(mod(cell, 2.0), floor(cell / 2.0)) + q * 0.5 + 0.5) * 0.5;
    vec4 tx = texture2D(uAtlas, uv);
    // a little sharpening keeps the cartoon edge crisp when the 64 px cell is blown up
    a = smoothstep(0.1, 0.72, tx.a) * step(r, 1.0);
    rgb = tx.rgb * vColor.rgb;
  } else if (vShape < 0.5) {
    a = smoothstep(1.0, 0.25, r);
  } else if (vShape < 1.5) {
    // five-point star, from a polar radius that wobbles with the angle
    float ang = atan(p.x, -p.y);
    float k = cos(5.0 * ang) * 0.5 + 0.5;
    float edge = mix(0.42, 0.98, pow(k, 1.6));
    a = smoothstep(edge + 0.06, edge - 0.06, r);
  } else if (vShape < 2.5) {
    a = smoothstep(1.0, 0.82, max(abs(p.x), abs(p.y)));
  } else if (vShape > 4.5) {
    // thin expanding ring
    a = smoothstep(0.62, 0.8, r) * smoothstep(1.0, 0.9, r);
  } else if (vShape > 3.5) {
    // muzzle flash: hot core plus eight spikes
    float ang = atan(p.x, -p.y);
    float spike = pow(abs(cos(4.0 * ang)), 5.0);
    a = max(smoothstep(0.5, 0.0, r), spike * smoothstep(1.0, 0.1, r));
    rgb = mix(rgb, vec3(1.0), smoothstep(0.45, 0.0, r));
  } else {
    // four-point sparkle
    float d = min(abs(p.x), abs(p.y));
    float len = max(abs(p.x), abs(p.y));
    a = smoothstep(0.2, 0.0, d + len * 0.18) * smoothstep(1.0, 0.7, len);
    a = max(a, smoothstep(0.35, 0.0, r));
  }
  if (a * vColor.a < 0.01) discard;
  gl_FragColor = vec4(rgb, vColor.a * a);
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
  private readonly rot = new Float32Array(POOL);
  private readonly rot0 = new Float32Array(POOL);
  private readonly spin = new Float32Array(POOL);
  private readonly tint = new Float32Array(POOL);
  private readonly atlas: Texture | null;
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
    this.geo.setAttribute('aRot', dyn(this.rot, 1));
    this.atlas = smokeAtlas();
    this.mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uPx: { value: 40 }, uAtlas: { value: this.atlas } },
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
    grav: number, drag: number, shape: number, swirl = 0, flutter = 0, rot0 = 0, spin = 0, tint = 0,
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
    this.rot[i] = this.rot0[i] = rot0;
    this.spin[i] = spin;
    this.tint[i] = tint;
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
      this.spawn(x + Math.cos(a) * 0.1, y, z + Math.sin(a) * 0.1, Math.cos(a) * sp * strength, 0.25 + this.rnd() * 0.3, Math.sin(a) * sp * strength, 0.5 + this.rnd() * 0.2, 0.16, 0.42 * (0.7 + strength * 0.3), FX.dustWarm, 0.5, 0, 3.2, SHAPE_PUFF);
    }
  }

  /** One shaded smoke puff: grows with an ease-out, swirls a little, rises and drifts downwind. */
  private puff(
    x: number, y: number, z: number, vx: number, vy: number, vz: number,
    life: number, s0: number, s1: number, alpha: number, drag: number, rise: number,
  ): void {
    this.spawn(x, y, z, vx, vy, vz, life, s0, s1, 0xffffff, alpha, -rise, drag, SHAPE_SMOKE + Math.floor(this.rnd() * SMOKE_CELLS), 0, 0, (this.rnd() - 0.5) * 1.2, (this.rnd() - 0.5) * 0.9, this.rnd());
  }

  /**
   * Cannon launch: a bright muzzle flash (about 0.12 s) and boom rings, then a dense burst of
   * cartoon smoke that rolls out along (dx, dz): soft shaded puffs from the atlas, each with its own
   * growth, swirl, rise and drift, warm white fading to light grey and dissolving over ~1.2-1.6 s.
   * A few embers fly with it. `wisp` continues the story along the marble's flight.
   */
  smoke(x: number, y: number, z: number, dx: number, dz: number, calm = false, cam?: { x: number; y: number; z: number }): void {
    const hot = calm ? 0.7 : 1;
    // Pull the flash toward the camera so the barrel never hides it (particles are depth-tested).
    const fx = x + (cam ? cam.x * 0.8 : 0);
    const fy = y + (cam ? cam.y * 0.8 : 0);
    const fz = z + (cam ? cam.z * 0.8 : 0);
    // Flash: a soft pool of warm light (no spikes), and one quiet ring.
    this.spawn(fx, fy + 0.04, fz, 0, 0, 0, 0.22, 1.3, 2.6, FX.flash, 0.55 * hot, 0, 0, SHAPE_PUFF);
    this.spawn(fx, fy + 0.04, fz, 0, 0, 0, 0.16, 0.8, 1.6, FX.glow, 0.4 * hot, 0, 0, SHAPE_PUFF);
    this.spawn(fx, fy + 0.04, fz, dx * 0.6, 0.1, dz * 0.6, 0.45, 0.7, 3.2, FX.spark, 0.4, 0, 2.5, SHAPE_RING);

    const ox = cam ? cam.x * 0.3 : 0;
    const oy = cam ? cam.y * 0.3 : 0;
    const oz = cam ? cam.z * 0.3 : 0;
    // Core: three big slow puffs that hang at the muzzle and make the cloud feel heavy.
    const core = this.density < 0.7 ? 2 : 3;
    for (let k = 0; k < core; k++) {
      const s1 = 2.1 + this.rnd() * 0.8;
      this.puff(x + ox + dx * 0.12 * k, y + oy + 0.05, z + oz + dz * 0.12 * k, dx * (0.35 + 0.3 * k) + (this.rnd() - 0.5) * 0.2, 0.25 + this.rnd() * 0.2, dz * (0.35 + 0.3 * k) + (this.rnd() - 0.5) * 0.2, 1.5 + this.rnd() * 0.15, 0.85 + this.rnd() * 0.15, s1, 0.97, 2.0, 0.3);
    }
    // Burst: puffs shoved out in the launch direction, spreading and billowing up.
    const n = Math.max(5, Math.round(12 * this.density));
    for (let k = 0; k < n; k++) {
      const f = (k + this.rnd()) / n; // 0 = first out, 1 = last
      const sp = 1.2 + this.rnd() * 2.6;
      const side = (this.rnd() - 0.5) * (0.8 + 1.4 * f);
      const s1 = 1.3 + this.rnd() * 1.1;
      this.puff(
        x + ox + dx * 0.1 * f, y + oy, z + oz + dz * 0.1 * f,
        dx * sp - dz * side, 0.35 + this.rnd() * 0.75, dz * sp + dx * side,
        1.2 + this.rnd() * 0.4, 0.5 + this.rnd() * 0.25, s1, 0.95, 1.6 + this.rnd() * 0.7, 0.35 + this.rnd() * 0.3,
      );
    }
    for (let k = 0; k < 3; k++) {
      this.spawn(x, y, z, dx * (1.6 + this.rnd() * 1.2) + (this.rnd() - 0.5) * 0.8, 0.5 + this.rnd() * 0.8, dz * (1.6 + this.rnd() * 1.2) + (this.rnd() - 0.5) * 0.8, 0.5, 0.07, 0.015, FX.glow, 0.8, 1.6, 1.4, SHAPE_DISC);
    }
  }

  /** A thin wisp of smoke left in the air behind the marble (call every ~0.05 s of flight). */
  wisp(x: number, y: number, z: number, age = 0): void {
    const s1 = 0.55 + this.rnd() * 0.25 - age * 0.2;
    this.puff(x + (this.rnd() - 0.5) * 0.06, y - 0.02, z + (this.rnd() - 0.5) * 0.06, (this.rnd() - 0.5) * 0.14, 0.04 + this.rnd() * 0.08, (this.rnd() - 0.5) * 0.14, 0.95 + this.rnd() * 0.25, 0.14 + this.rnd() * 0.06, Math.max(0.3, s1), 0.8 - age * 0.25, 1.2, 0.2);
  }

  /** Trampoline "boing": a flash on the pad, two quick rings and a little dust. */
  boing(x: number, y: number, z: number): void {
    this.spawn(x, y + 0.2, z, 0, 0, 0, 0.24, 0.8, 1.7, 0xdfe8f0, 0.5, 0, 0, SHAPE_PUFF);
    this.spawn(x, y + 0.04, z, 0, 0.05, 0, 0.45, 0.5, 2.6, FX.spark, 0.5, 0, 0, SHAPE_RING);
    this.spawn(x, y + 0.04, z, 0, 0.12, 0, 0.6, 0.35, 3.4, 0xaec4d6, 0.4, 0, 0, SHAPE_RING);
    // A small ring of shaded dust puffs thrown out from the pad.
    const n = this.density < 0.7 ? 4 : 6;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 6.283 + this.rnd() * 0.6;
      const sp = 0.6 + this.rnd() * 0.5;
      this.puff(x + Math.cos(a) * 0.25, y + 0.05, z + Math.sin(a) * 0.25, Math.cos(a) * sp, 0.25 + this.rnd() * 0.25, Math.sin(a) * sp, 0.9 + this.rnd() * 0.3, 0.2, 0.7 + this.rnd() * 0.3, 0.7, 2.2, 0.25);
    }
  }

  /** Water splash: pale droplets thrown up, a soft ring puff. */
  splash(x: number, y: number, z: number): void {
    const n = this.count(22);
    for (let k = 0; k < n; k++) {
      const a = this.rnd() * 6.283;
      const sp = 0.3 + this.rnd() * 0.9;
      this.spawn(x, y, z, Math.cos(a) * sp, 2.2 + this.rnd() * 2.2, Math.sin(a) * sp, 0.75 + this.rnd() * 0.3, 0.08 + this.rnd() * 0.05, 0.05, k % 4 === 0 ? 0xf0f3ef : 0x9cc4d6, 0.85, 9, 0.4, SHAPE_DISC);
    }
    for (let k = 0; k < this.count(6); k++) {
      const a = (k / 6) * 6.283;
      this.spawn(x, y + 0.02, z, Math.cos(a) * 0.9, 0.2, Math.sin(a) * 0.9, 0.55, 0.16, 0.5, 0xdfeaee, 0.5, 0, 3, SHAPE_PUFF);
    }
  }

  /** Hitting a wall: a small puff of stone dust and a few chips falling. No stars. */
  bonk(x: number, y: number, z: number): void {
    const n = this.count(5);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 6.283 + this.rnd() * 0.4;
      const sp = 0.6 + this.rnd() * 0.4;
      this.spawn(x, y + 0.1, z, Math.cos(a) * sp, 1.2 + this.rnd() * 0.6, Math.sin(a) * sp, 0.6, 0.06, 0.03, FX.dustCool, 0.8, 6, 0.6, SHAPE_DISC);
    }
    this.dust(x, y - 0.1, z, 0.7);
  }

  /** A faint mote of light left behind a rolling marble (only the shimmering materials). */
  sparkle(x: number, y: number, z: number): void {
    this.spawn(x + (this.rnd() - 0.5) * 0.1, y + (this.rnd() - 0.2) * 0.1, z + (this.rnd() - 0.5) * 0.1, (this.rnd() - 0.5) * 0.12, 0.1 + this.rnd() * 0.12, (this.rnd() - 0.5) * 0.12, 0.8, 0.07, 0.01, FX.spark, 0.55, 0, 1.2, SHAPE_DISC);
  }

  /** Catcher swirl: sparkles spiralling in around the funnel mouth. */
  catchSwirl(x: number, y: number, z: number): void {
    const n = this.count(12);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 6.283;
      const r = 0.55;
      const sp = 1.6;
      // Start on the rim moving tangentially; the velocity keeps turning, so the path spirals inward.
      this.spawn(x + Math.cos(a) * r, y + 0.05, z + Math.sin(a) * r, -Math.sin(a) * sp, 0.4, Math.cos(a) * sp, 0.8, 0.09, 0.02, k % 2 ? FX.glow : FX.spark, 0.8, -0.5, 1.6, SHAPE_DISC, 5.5);
    }
  }

  /** The goal on a solve: a soft glow that blooms over the cup and a few motes of light rising slowly. */
  goalGlow(x: number, y: number, z: number): void {
    this.spawn(x, y + 0.05, z, 0, 0.12, 0, 2.2, 0.8, 3.0, FX.glow, 0.6, 0, 0.6, SHAPE_PUFF);
    this.spawn(x, y + 0.2, z, 0, 0.2, 0, 1.6, 0.4, 1.8, FX.flash, 0.5, 0, 0.8, SHAPE_PUFF);
    const n = this.count(10);
    for (let k = 0; k < n; k++) {
      const a = this.rnd() * 6.283;
      const r = 0.1 + this.rnd() * 0.3;
      this.spawn(x + Math.cos(a) * r, y + 0.05, z + Math.sin(a) * r, Math.cos(a) * 0.1, 0.35 + this.rnd() * 0.35, Math.sin(a) * 0.1, 1.8 + this.rnd() * 1.0, 0.07 + this.rnd() * 0.04, 0.02, FX.spark, 0.9, -0.1, 0.5, SHAPE_DISC);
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
      if (this.shape[i]! > 9.5) {
        // Smoke: ease-out growth that keeps swelling as it thins, a breeze that grows with the puff,
        // its own slow turn, warm-to-grey colour, a short fade-in and a long soft fade-out.
        const e = 1 - Math.pow(1 - k, 2.4);
        this.size[i] = (this.s0[i]! + (this.s1[i]! - this.s0[i]!) * e) * (1 + 0.16 * smooth(0.55, 1, k));
        this.pos[i * 3] = this.pos[i * 3]! + WIND_X * (0.25 + k) * dt;
        this.pos[i * 3 + 2] = this.pos[i * 3 + 2]! + WIND_Z * (0.25 + k) * dt;
        this.rot[i] = this.rot0[i]! + this.spin[i]! * (k * this.maxLife[i]!);
        const g = Math.min(1, this.tint[i]! * 0.4 + k * 0.45);
        const o = i * 4;
        this.col[o] = SMOKE_WARM.r + (SMOKE_GREY.r - SMOKE_WARM.r) * g;
        this.col[o + 1] = SMOKE_WARM.g + (SMOKE_GREY.g - SMOKE_WARM.g) * g;
        this.col[o + 2] = SMOKE_WARM.b + (SMOKE_GREY.b - SMOKE_WARM.b) * g;
        this.col[o + 3] = this.a0[i]! * SMOKE_ALPHA * Math.min(1, k / 0.08) * (1 - smooth(0.3, 1, k));
        continue;
      }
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
    this.atlas?.dispose();
    this.geo.dispose();
    this.mat.dispose();
  }
}

