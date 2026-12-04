/**
 * Sky for the 'next' look: a calm screen-space gradient (one draw call, tone-mapped like the scene so
 * it matches with and without post-processing) with slow, soft light shafts fanning out from a point
 * above the frame. Night adds a few slow motes of light. No clouds.
 */
import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  OctahedronGeometry,
  ShaderMaterial,
  Vector2,
} from 'three';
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
  uniform vec3 shaftColor;
  uniform vec2 origin;
  uniform float shafts;
  uniform float time;
  uniform float aspect;
  varying vec2 vUv;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    float t = 1.0 - vUv.y; // 0 at the top of the screen
    vec3 c = t < 0.5 ? mix(top, mid, smoothstep(0.0, 0.5, t)) : mix(mid, bottom, smoothstep(0.45, 1.0, t));
    // Light shafts: angular bands around a point above the frame, drifting very slowly, fading with distance.
    vec2 d = (vUv - origin) * vec2(aspect, 1.0);
    float dist = length(d);
    float ang = atan(d.x, -d.y);
    float bands = sin(ang * 9.0 + time * 0.05) * 0.5 + sin(ang * 17.0 - time * 0.035 + 1.7) * 0.3 + sin(ang * 4.0 + time * 0.02) * 0.2;
    float ray = smoothstep(0.1, 0.9, bands * 0.5 + 0.5);
    float fall = exp(-dist * 1.7);
    c += shaftColor * shafts * ray * fall * 0.16;
    // A faint glow around the light itself.
    c += shaftColor * shafts * exp(-dist * 3.2) * 0.08;
    c += (hash(gl_FragCoord.xy) - 0.5) / 255.0; // dither: no banding
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

interface MoteSpec {
  angle: number;
  radius: number;
  y: number;
  scale: number;
  /** rad/s */
  speed: number;
  phase: number;
}

/** A handful of slow, tiny lights drifting round the plinth (night only). */
const MOTES: readonly MoteSpec[] = Array.from({ length: 14 }, (_, i) => ({
  angle: (i * 2.399) % (Math.PI * 2),
  radius: 7.5 + ((i * 37) % 9) * 0.7,
  y: -2.5 + ((i * 53) % 11) * 0.55,
  scale: 0.05 + ((i * 17) % 5) * 0.012,
  speed: 0.008 + ((i * 7) % 5) * 0.002,
  phase: i * 1.7,
}));

export class Sky {
  private readonly skyMat: ShaderMaterial;
  readonly skyMesh: Mesh;
  private readonly dummy = new Object3D();
  private t = 0;
  /** Motes of light (night only); hidden for other moods. */
  readonly motes: Group;
  private readonly moteGeo = new OctahedronGeometry(1, 0);
  private readonly moteMat = new MeshBasicMaterial({ color: 0xd7ddff, side: DoubleSide, transparent: true, opacity: 0.8, fog: false });
  private readonly moteMesh: InstancedMesh;
  private quality: 'low' | 'medium' | 'high' = 'medium';

  constructor() {
    this.skyMat = new ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: {
        top: { value: new Color() },
        mid: { value: new Color() },
        bottom: { value: new Color() },
        shaftColor: { value: new Color() },
        origin: { value: new Vector2(0.12, 1.1) },
        shafts: { value: 0 },
        time: { value: 0 },
        aspect: { value: 1 },
      },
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

    this.moteMesh = new InstancedMesh(this.moteGeo, this.moteMat, MOTES.length);
    this.moteMesh.frustumCulled = false;
    this.motes = new Group();
    this.motes.name = 'motes';
    this.motes.add(this.moteMesh);
    this.motes.visible = false;
    this.layout();
  }

  /** The shafts are one extra gradient term (cheap); low drops them, the motes thin out. */
  setQuality(q: 'low' | 'medium' | 'high'): void {
    this.quality = q;
    this.moteMesh.count = q === 'high' ? MOTES.length : q === 'medium' ? 9 : 0;
  }

  /** Viewport aspect (width / height) so the shafts keep their angle on any screen. */
  setAspect(a: number): void {
    (this.skyMat.uniforms as { aspect: { value: number } }).aspect.value = a;
  }

  setMood(m: MoodDef): void {
    const u = this.skyMat.uniforms as {
      top: { value: Color };
      mid: { value: Color };
      bottom: { value: Color };
      shaftColor: { value: Color };
      origin: { value: Vector2 };
      shafts: { value: number };
    };
    u.top.value.setHex(m.skyTop);
    u.mid.value.setHex(m.skyMid);
    u.bottom.value.setHex(m.skyBottom);
    u.shaftColor.value.setHex(m.shaftColor);
    u.origin.value.set(m.shaftOrigin[0], m.shaftOrigin[1]);
    u.shafts.value = m.shafts;
    this.motes.visible = m.motes !== undefined && this.quality !== 'low';
    if (m.motes !== undefined) this.moteMat.color.setHex(m.motes);
  }

  /** Advance the shafts and the motes. Allocation-free. */
  update(dtS: number): void {
    this.t += dtS;
    (this.skyMat.uniforms as { time: { value: number } }).time.value = this.t;
    this.layout();
  }

  private layout(): void {
    if (!this.motes.visible) return;
    const d = this.dummy;
    for (let i = 0; i < MOTES.length; i++) {
      const n = MOTES[i]!;
      const a = n.angle + n.speed * this.t;
      const bob = Math.sin(this.t * 0.4 + n.phase) * 0.3;
      d.position.set(Math.cos(a) * n.radius, n.y + bob, Math.sin(a) * n.radius);
      d.rotation.set(this.t * 0.2 + n.phase, this.t * 0.15, 0);
      d.scale.setScalar(n.scale * (0.8 + 0.2 * Math.sin(this.t * 0.9 + n.phase)));
      d.updateMatrix();
      this.moteMesh.setMatrixAt(i, d.matrix);
    }
    this.moteMesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.skyMesh.geometry.dispose();
    this.skyMat.dispose();
    this.moteGeo.dispose();
    this.moteMat.dispose();
    this.moteMesh.dispose();
  }
}
