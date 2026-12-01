/**
 * Sky and clouds for the 'next' look. The sky is a screen-space gradient triangle (one draw call,
 * tone-mapped like the scene so it matches with and without post-processing); the clouds are one
 * instanced low-poly mesh orbiting slowly around and below the island.
 */
import {
  Group,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  IcosahedronGeometry,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  ExtrudeGeometry,
  Shape,
  ShaderMaterial,
  MeshBasicMaterial,
  DoubleSide,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MoodDef } from './mood';

const SKY_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.9999, 1.0);
  }
`;
const SKY_FRAG = /* glsl */ `
  uniform vec3 top;
  uniform vec3 mid;
  uniform vec3 bottom;
  varying vec2 vUv;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    float t = 1.0 - vUv.y; // 0 at the top of the screen
    vec3 c = t < 0.5 ? mix(top, mid, smoothstep(0.0, 0.5, t)) : mix(mid, bottom, smoothstep(0.45, 1.0, t));
    c += (hash(gl_FragCoord.xy) - 0.5) / 255.0; // dither: no banding
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

interface CloudSpec {
  angle: number;
  radius: number;
  y: number;
  scale: number;
  /** rad/s */
  speed: number;
  /** Squash of x vs z so clouds are not all round. */
  stretch: number;
}

/** Overall cloud size: small enough to frame the island, never to compete with the tiles. */
const CLOUD_SIZE = 0.72;

/** Hand-placed so the composition is stable: a ring of clouds, most below the board plane. */
const CLOUDS: readonly CloudSpec[] = [
  { angle: 0.3, radius: 13, y: -5.2, scale: 2.2, speed: 0.012, stretch: 1.4 },
  { angle: 1.1, radius: 16, y: -3.2, scale: 1.7, speed: 0.009, stretch: 1.2 },
  { angle: 1.9, radius: 12, y: -6.8, scale: 2.6, speed: 0.011, stretch: 1.5 },
  { angle: 2.7, radius: 17, y: -2.0, scale: 2.0, speed: 0.008, stretch: 1.3 },
  { angle: 3.4, radius: 14, y: -5.6, scale: 2.4, speed: 0.013, stretch: 1.4 },
  { angle: 4.1, radius: 18, y: -1.0, scale: 2.8, speed: 0.007, stretch: 1.6 },
  { angle: 4.8, radius: 12.5, y: -7.4, scale: 2.0, speed: 0.01, stretch: 1.2 },
  { angle: 5.5, radius: 16, y: -4.2, scale: 2.5, speed: 0.009, stretch: 1.5 },
  { angle: 0.8, radius: 22, y: 1.5, scale: 3.0, speed: 0.006, stretch: 1.7 },
  { angle: 3.9, radius: 22, y: 2.5, scale: 3.4, speed: 0.005, stretch: 1.7 },
];

const BLOBS: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 0, 0, 1.0],
  [1.0, -0.12, 0.15, 0.74],
  [-0.95, -0.16, -0.1, 0.7],
  [0.35, 0.34, 0.05, 0.72],
  [-0.4, 0.28, -0.25, 0.55],
];

/** One cloud: merged squashed icosahedra, vertex-coloured white on top to a tint underneath. */
function cloudGeometry(): BufferGeometry {
  const parts = BLOBS.map(([x, y, z, s]) => {
    const g = new IcosahedronGeometry(1, 1);
    g.scale(s, s * 0.68, s);
    g.translate(x, y, z);
    const pos = g.getAttribute('position');
    const col: number[] = [];
    for (let i = 0; i < pos.count; i++) {
      const k = Math.min(1, Math.max(0, (pos.getY(i) + 0.55) / 1.1));
      const v = 0.78 + 0.22 * k;
      col.push(v, v, v);
    }
    g.setAttribute('color', new Float32BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    return g;
  });
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

/** Drifting music notes (quarter and eighth), flat shapes with a little depth so they read from any side. */
const NOTES: ReadonlyArray<{ angle: number; radius: number; y: number; scale: number; speed: number; eighth: boolean; phase: number }> = [
  { angle: 0.0, radius: 9.5, y: -1.0, scale: 0.8, speed: 0.016, eighth: false, phase: 0.0 },
  { angle: 0.7, radius: 11, y: 1.6, scale: 0.9, speed: 0.012, eighth: true, phase: 1.3 },
  { angle: 1.5, radius: 9, y: -2.6, scale: 0.7, speed: 0.018, eighth: true, phase: 2.1 },
  { angle: 2.3, radius: 10.5, y: 0.4, scale: 0.85, speed: 0.013, eighth: false, phase: 3.0 },
  { angle: 3.0, radius: 9.5, y: 2.2, scale: 0.8, speed: 0.015, eighth: true, phase: 0.6 },
  { angle: 3.8, radius: 12, y: -1.6, scale: 0.95, speed: 0.011, eighth: false, phase: 4.1 },
  { angle: 4.5, radius: 9, y: 0.9, scale: 0.7, speed: 0.017, eighth: true, phase: 5.2 },
  { angle: 5.3, radius: 11, y: -3.2, scale: 0.9, speed: 0.012, eighth: false, phase: 2.7 },
];

function noteGeometry(eighth: boolean): BufferGeometry {
  const head = new Shape();
  head.absellipse(0, 0, 0.3, 0.22, 0, Math.PI * 2, false, 0.5);
  const stem = new Shape();
  stem.moveTo(0.22, 0.05);
  stem.lineTo(0.34, 0.05);
  stem.lineTo(0.34, 1.35);
  stem.lineTo(0.22, 1.35);
  stem.closePath();
  const shapes = [head, stem];
  if (eighth) {
    const flag = new Shape();
    flag.moveTo(0.34, 1.35);
    flag.bezierCurveTo(0.7, 1.15, 0.85, 0.85, 0.72, 0.5);
    flag.bezierCurveTo(0.66, 0.85, 0.5, 1.0, 0.34, 1.0);
    flag.closePath();
    shapes.push(flag);
  }
  const g = new ExtrudeGeometry(shapes, { depth: 0.16, bevelEnabled: false, curveSegments: 8 });
  g.translate(0, -0.6, -0.08);
  return g;
}

export class Sky {
  private readonly skyMat: ShaderMaterial;
  readonly skyMesh: Mesh;
  private readonly cloudGeo = cloudGeometry();
  private readonly cloudMat = new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, metalness: 0 });
  readonly clouds: InstancedMesh;
  private readonly dummy = new Object3D();
  private t = 0;
  /** Music notes (World 3 only): two instanced meshes, hidden for other moods. */
  readonly notes: Group;
  private readonly noteGeos = [noteGeometry(false), noteGeometry(true)];
  private readonly noteMat = new MeshBasicMaterial({ color: 0xfff0b8, side: DoubleSide, transparent: true, opacity: 0.9, fog: false });
  private readonly noteMeshes: InstancedMesh[];

  constructor() {
    this.skyMat = new ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: { top: { value: new Color() }, mid: { value: new Color() }, bottom: { value: new Color() } },
      depthTest: false,
      depthWrite: false,
      fog: false,
    });
    const tri = new BufferGeometry();
    // One oversized triangle covers the screen.
    tri.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.skyMesh = new Mesh(tri, this.skyMat);
    this.skyMesh.frustumCulled = false;
    this.skyMesh.renderOrder = -1000;

    this.clouds = new InstancedMesh(this.cloudGeo, this.cloudMat, CLOUDS.length);
    this.clouds.frustumCulled = false;
    this.clouds.castShadow = false;
    this.clouds.receiveShadow = false;
    this.noteMeshes = [false, true].map((eighth, k) => {
      const m = new InstancedMesh(this.noteGeos[k]!, this.noteMat, NOTES.filter((n) => n.eighth === eighth).length);
      m.frustumCulled = false;
      return m;
    });
    this.notes = new Group();
    this.notes.name = 'music-notes';
    this.notes.add(...this.noteMeshes);
    this.notes.visible = false;
    this.layout();
  }

  /** Fewer clouds on medium/low (the first ones are the nearest to the frame). */
  setQuality(q: 'low' | 'medium' | 'high'): void {
    this.clouds.count = q === 'high' ? CLOUDS.length : 6;
  }

  setMood(m: MoodDef): void {
    const u = this.skyMat.uniforms as { top: { value: Color }; mid: { value: Color }; bottom: { value: Color } };
    u.top.value.setHex(m.skyTop);
    u.mid.value.setHex(m.skyMid);
    u.bottom.value.setHex(m.skyBottom);
    this.cloudMat.color.setHex(m.cloud);
    // Underside tint rides on the vertex colours; the shade colour lifts it toward the mood.
    this.cloudMat.emissive.setHex(m.cloudShade);
    this.cloudMat.emissiveIntensity = 0.28;
    this.notes.visible = m.notes !== undefined;
    if (m.notes !== undefined) this.noteMat.color.setHex(m.notes);
  }

  /** Drift the clouds around the island. Allocation-free. */
  update(dtS: number): void {
    this.t += dtS;
    this.layout();
  }

  private layout(): void {
    const d = this.dummy;
    for (let i = 0; i < CLOUDS.length; i++) {
      const c = CLOUDS[i]!;
      const a = c.angle + c.speed * this.t;
      d.position.set(Math.cos(a) * c.radius, c.y, Math.sin(a) * c.radius);
      d.rotation.set(0, -a + 0.6, 0);
      d.scale.set(c.scale * c.stretch * CLOUD_SIZE, c.scale * CLOUD_SIZE, c.scale * CLOUD_SIZE);
      d.updateMatrix();
      this.clouds.setMatrixAt(i, d.matrix);
    }
    this.clouds.instanceMatrix.needsUpdate = true;
    if (!this.notes.visible) return;
    const idx = [0, 0];
    for (const n of NOTES) {
      const a = n.angle + n.speed * this.t;
      const bob = Math.sin(this.t * 0.7 + n.phase) * 0.35;
      d.position.set(Math.cos(a) * n.radius, n.y + bob, Math.sin(a) * n.radius);
      d.rotation.set(0, -a + Math.PI / 2 + Math.sin(this.t * 0.4 + n.phase) * 0.5, Math.sin(this.t * 0.6 + n.phase) * 0.12);
      d.scale.setScalar(n.scale * 1.15);
      d.updateMatrix();
      const k = n.eighth ? 1 : 0;
      this.noteMeshes[k]!.setMatrixAt(idx[k]!++, d.matrix);
    }
    for (const m of this.noteMeshes) m.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.skyMesh.geometry.dispose();
    this.skyMat.dispose();
    this.cloudGeo.dispose();
    this.cloudMat.dispose();
    this.clouds.dispose();
    for (const g of this.noteGeos) g.dispose();
    this.noteMat.dispose();
    for (const m of this.noteMeshes) m.dispose();
  }
}

