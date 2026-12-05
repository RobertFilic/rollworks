/**
 * The solve moment of the 'next' look: a soft wave of light that runs across the tiles from the goal.
 * One flat quad on the ground with a tiny shader (a ring that widens and fades), two waves, nothing
 * allocated while it plays. Hidden when idle, so it costs nothing outside the moment.
 */
import { Color, DoubleSide, Mesh, PlaneGeometry, ShaderMaterial } from 'three';

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uT1;
  uniform float uT2;
  varying vec2 vUv;
  float wave(float r, float t, float width) {
    if (t < 0.0 || t > 1.0) return 0.0;
    float d = (r - t) / width;
    float fade = pow(1.0 - t, 1.4);
    // a bright leading edge with a soft trailing glow
    float lead = exp(-d * d);
    float trail = d < 0.0 ? exp(d * 1.6) * 0.35 : 0.0;
    return (lead + trail) * fade;
  }
  void main() {
    float r = length(vUv - 0.5) * 2.0;
    if (r > 1.0) discard;
    float a = wave(r, uT1, 0.085) + 0.6 * wave(r, uT2, 0.07);
    a *= 1.0 - smoothstep(0.78, 1.0, r);
    if (a < 0.003) discard;
    gl_FragColor = vec4(uColor, min(a * 0.9, 0.8));
    #include <colorspace_fragment>
  }
`;

/** Seconds a wave takes to reach the edge of the board, and the gap before the second wave. */
export const RIPPLE_SECONDS = 1.9;
export const RIPPLE_GAP = 0.4;

export class SolveRipple {
  readonly mesh: Mesh;
  private readonly mat: ShaderMaterial;
  private t = -1;

  constructor() {
    this.mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uColor: { value: new Color(0xf6e6bc) }, uT1: { value: -1 }, uT2: { value: -1 } },
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      fog: false,
    });
    const geo = new PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    this.mesh = new Mesh(geo, this.mat);
    this.mesh.renderOrder = 3;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.name = 'solve-ripple';
  }

  setColor(hex: number): void {
    (this.mat.uniforms.uColor!.value as Color).setHex(hex);
  }

  /** Start from a ground point; `reach` is the world radius the wave covers. */
  start(x: number, y: number, z: number, reach: number): void {
    this.mesh.position.set(x, y, z);
    this.mesh.scale.set(reach * 2, 1, reach * 2);
    this.t = 0;
    this.mesh.visible = true;
    this.apply();
  }

  get active(): boolean {
    return this.t >= 0;
  }

  clear(): void {
    this.t = -1;
    this.mesh.visible = false;
  }

  update(dtS: number): void {
    if (this.t < 0) return;
    this.t += dtS;
    if (this.t > RIPPLE_SECONDS + RIPPLE_GAP) {
      this.clear();
      return;
    }
    this.apply();
  }

  private apply(): void {
    this.mat.uniforms.uT1!.value = this.t / RIPPLE_SECONDS;
    this.mat.uniforms.uT2!.value = (this.t - RIPPLE_GAP) / RIPPLE_SECONDS;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
