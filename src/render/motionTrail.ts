/**
 * Motion streak behind the marble during slow motion ('next' look): one pooled, camera-facing
 * ribbon (a single draw call while visible, none otherwise) that tapers to nothing and fades out
 * along its length. Preallocated buffers; nothing is created while playing.
 */
import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Mesh, MeshBasicMaterial } from 'three';

/** Ribbon points, including the live head at the marble. */
const N = 40;
/** Distance between stored samples (world units): N * SPACING is the streak length. */
export const TRAIL_SPACING = 0.05;
/** Half-width of the ribbon at the marble (world units); the marble radius is 0.16. */
const HALF_W = 0.11;
const PEAK_ALPHA = 0.78;

export class MotionTrail {
  readonly mesh: Mesh;
  private readonly geo = new BufferGeometry();
  private readonly mat: MeshBasicMaterial;
  private readonly pos = new Float32Array(N * 2 * 3);
  private readonly col = new Float32Array(N * 2 * 4);
  /** Stored samples, newest first (xyz triples). */
  private readonly s = new Float32Array(N * 3);
  private count = 0;
  private fade = 0;
  private sideX = 0;
  private sideY = 1;
  private sideZ = 0;

  constructor() {
    const idx: number[] = [];
    for (let i = 0; i < N - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.geo.setIndex(idx);
    this.geo.setAttribute('position', new BufferAttribute(this.pos, 3).setUsage(DynamicDrawUsage));
    this.geo.setAttribute('color', new BufferAttribute(this.col, 4).setUsage(DynamicDrawUsage));
    this.geo.setDrawRange(0, 0);
    this.mat = new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, side: DoubleSide, forceSinglePass: true });
    this.mesh = new Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    this.mesh.visible = false;
    this.mesh.name = 'motion-trail';
    // Palette: white-hot at the marble, fading to a clear sky blue so it still reads on pale tiles.
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1);
      for (const j of [i * 2, i * 2 + 1]) {
        this.col[j * 4] = 0.95 - 0.6 * u;
        this.col[j * 4 + 1] = 0.99 - 0.25 * u;
        this.col[j * 4 + 2] = 1;
      }
    }
  }

  get visible(): boolean {
    return this.mesh.visible;
  }

  /** Forget the streak at once (a run was stopped or restarted). */
  clear(): void {
    this.count = 0;
    this.fade = 0;
    this.geo.setDrawRange(0, 0);
    this.mesh.visible = false;
  }

  /**
   * Advance by `dtS` real seconds. The marble is at (x, y, z); `active` while slow motion is on;
   * `view` is the unit vector from the scene toward the (orthographic) camera.
   */
  update(dtS: number, x: number, y: number, z: number, active: boolean, view: { x: number; y: number; z: number }): void {
    if (active) {
      this.fade = Math.min(1, this.fade + dtS * 9);
      if (this.count === 0) {
        this.push(x, y, z);
      } else {
        const dx = x - this.s[0]!;
        const dy = y - this.s[1]!;
        const dz = z - this.s[2]!;
        if (dx * dx + dy * dy + dz * dz >= TRAIL_SPACING * TRAIL_SPACING) this.push(x, y, z);
      }
    } else if (this.fade > 0) {
      this.fade = Math.max(0, this.fade - dtS * 3.2);
      if (this.fade === 0) this.clear();
    }
    if (this.fade <= 0 || this.count === 0) {
      if (this.mesh.visible) this.clear();
      return;
    }
    this.build(x, y, z, view);
  }

  private readonly head = new Float32Array(3);
  /** Point j of the ribbon: 0 is the live head at the marble, then the stored samples. */
  private at(j: number, k: number): number {
    return j === 0 ? this.head[k]! : this.s[(j - 1) * 3 + k]!;
  }

  private push(x: number, y: number, z: number): void {
    const s = this.s;
    s.copyWithin(3, 0, (N - 2) * 3);
    s[0] = x;
    s[1] = y;
    s[2] = z;
    if (this.count < N - 1) this.count++;
  }

  /** Lay the ribbon along head + samples, facing the camera. */
  private build(hx: number, hy: number, hz: number, view: { x: number; y: number; z: number }): void {
    const m = this.count + 1;
    this.head[0] = hx;
    this.head[1] = hy;
    this.head[2] = hz;
    for (let i = 0; i < m; i++) {
      const px = this.at(i, 0);
      const py = this.at(i, 1);
      const pz = this.at(i, 2);
      // Tangent from the neighbours, then the side vector across the view.
      const j0 = i > 0 ? i - 1 : 0;
      const j1 = i < m - 1 ? i + 1 : m - 1;
      const tx = this.at(j0, 0) - this.at(j1, 0);
      const ty = this.at(j0, 1) - this.at(j1, 1);
      const tz = this.at(j0, 2) - this.at(j1, 2);
      let sx = ty * view.z - tz * view.y;
      let sy = tz * view.x - tx * view.z;
      let sz = tx * view.y - ty * view.x;
      const l = Math.hypot(sx, sy, sz);
      if (l > 1e-6) {
        this.sideX = sx = sx / l;
        this.sideY = sy = sy / l;
        this.sideZ = sz = sz / l;
      } else {
        sx = this.sideX;
        sy = this.sideY;
        sz = this.sideZ;
      }
      const u = m > 1 ? i / (m - 1) : 0;
      const w = HALF_W * Math.pow(1 - u, 0.9);
      const o = i * 6;
      this.pos[o] = px - sx * w;
      this.pos[o + 1] = py - sy * w;
      this.pos[o + 2] = pz - sz * w;
      this.pos[o + 3] = px + sx * w;
      this.pos[o + 4] = py + sy * w;
      this.pos[o + 5] = pz + sz * w;
      const al = PEAK_ALPHA * this.fade * Math.pow(1 - u, 1.5);
      this.col[i * 8 + 3] = al;
      this.col[i * 8 + 7] = al;
    }
    this.geo.setDrawRange(0, (m - 1) * 6);
    (this.geo.getAttribute('position') as BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('color') as BufferAttribute).needsUpdate = true;
    this.mesh.visible = true;
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}
