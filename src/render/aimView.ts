/**
 * Dotted aim previews ('next' look, while building): for every cannon and trampoline, a dotted arc
 * from the muzzle / pad to the landing spot plus a dotted landing ring that turns green when a
 * catcher or the goal is there. One InstancedMesh, preallocated; the dots gently march.
 */
import { Color, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedMesh, Matrix4, MeshBasicMaterial, OctahedronGeometry } from 'three';
import { aimsFor, type Aim } from '../build/aimPreview';
import type { Placement, TerrainTile } from '../core/types';
import { CATCHER_RADIUS } from '../track/pieces';

const MAX_AIMS = 10;
const ARC_DOTS = 14;
const RING_DOTS = 16;
const PER_AIM = ARC_DOTS + RING_DOTS;
const RING_R = CATCHER_RADIUS * 0.78;
const GREEN = new Color(0x7fb59a);
const WHITE = new Color(0xffffff);
const AIM_WHITE = new Color(0xf0dca4);
const RED = new Color(0xc4605a);
/** Half-length of the red cross (world units); 6 dots per diagonal + the centre = 13 <= RING_DOTS. */
const X_SIZE = 0.42;
const HALO = 1.55;

export class AimView {
  readonly group = new Group();
  private readonly mesh: InstancedMesh;
  /** Dark soft halo behind every dot so they read on pale tiles and bright water. */
  private readonly halo: InstancedMesh;
  private readonly haloMat = new MeshBasicMaterial({ color: 0x1f262e, transparent: true, opacity: 0.4, depthWrite: false, toneMapped: false, fog: false });
  /** 20 triangles per dot: the dots are a few pixels wide, a UV sphere (80) would cost 4x for nothing. */
  private readonly geo = new IcosahedronGeometry(1, 0);
  /** The halo is a soft dark smudge behind the dot: 8 triangles are plenty. */
  private readonly haloGeo = new OctahedronGeometry(1, 0);
  private readonly mat = new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, depthWrite: false, toneMapped: false, fog: false });
  private aims: Aim[] = [];
  private readonly m = new Matrix4();
  private readonly colour = new Color();
  private visible = true;
  private time = 0;

  constructor() {
    this.mesh = new InstancedMesh(this.geo, this.mat, MAX_AIMS * PER_AIM);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.count = 0;
    this.halo = new InstancedMesh(this.haloGeo, this.haloMat, MAX_AIMS * PER_AIM);
    this.halo.instanceMatrix.setUsage(DynamicDrawUsage);
    this.halo.frustumCulled = false;
    this.halo.renderOrder = 3;
    this.halo.count = 0;
    // Instance colours need a buffer before the first setColorAt.
    this.mesh.setColorAt(0, WHITE);
    this.group.add(this.halo, this.mesh);
    this.group.visible = false;
  }

  /** Recompute for the current pieces (cheap; call when they change). */
  setPlacements(all: readonly Placement[], terrain: readonly TerrainTile[] = []): void {
    this.aims = aimsFor(all, terrain).slice(0, MAX_AIMS);
    this.refresh(0);
  }

  clear(): void {
    this.aims = [];
    this.mesh.count = 0;
    this.halo.count = 0;
    this.group.visible = false;
  }

  /** Hidden while the marble runs. */
  setVisible(on: boolean): void {
    this.visible = on;
    this.group.visible = on && this.aims.length > 0;
  }

  update(dt: number): void {
    if (!this.visible || this.aims.length === 0) return;
    this.time += dt;
    this.refresh(this.time);
  }

  private refresh(time: number): void {
    let n = 0;
    for (const a of this.aims) {
      // Arc dots: a soft travelling pulse runs from the muzzle to the landing.
      for (let i = 0; i < a.points.length; i++) {
        const p = a.points[i]!;
        const wave = 0.5 + 0.5 * Math.sin(time * 5 - i * 0.6);
        const s = 0.058 + 0.026 * wave;
        this.m.makeScale(s, s, s).setPosition(p.x, p.y, p.z);
        this.mesh.setMatrixAt(n, this.m);
        this.m.makeScale(s * HALO, s * HALO, s * HALO).setPosition(p.x, p.y, p.z);
        this.halo.setMatrixAt(n, this.m);
        this.mesh.setColorAt(n, i >= a.blockedFrom ? RED : AIM_WHITE);
        n++;
      }
      if (a.blockedAt) {
        // Blocked: a red cross (a flat X, a little above the hit point) instead of the landing ring.
        const b = a.blockedAt;
        const grow = 1 + 0.08 * Math.sin(time * 6);
        for (let i = 0; i < RING_DOTS; i++) {
          if (i >= 13) {
            // Unused slots of this aim: collapse them away.
            this.m.makeScale(0, 0, 0);
            this.mesh.setMatrixAt(n, this.m);
            this.halo.setMatrixAt(n, this.m);
            this.mesh.setColorAt(n, RED);
            n++;
            continue;
          }
          const k = ((i % 6) / 5) * 2 - 1; // -1..1 along a diagonal; slot 12 is the centre
          const diag = i < 6 ? 1 : -1;
          const s = 0.095;
          const ox = i === 12 ? 0 : k * X_SIZE * grow;
          const oz = i === 12 ? 0 : k * diag * X_SIZE * grow;
          this.m.makeScale(s, s, s).setPosition(b.x + ox, b.y + 0.12, b.z + oz);
          this.mesh.setMatrixAt(n, this.m);
          this.m.makeScale(s * HALO, s * HALO, s * HALO).setPosition(b.x + ox, b.y + 0.12, b.z + oz);
          this.halo.setMatrixAt(n, this.m);
          this.mesh.setColorAt(n, RED);
          n++;
        }
        continue;
      }
      // Landing ring: dots around the mouth, slowly turning, green when something catches there.
      const ringColour = a.hit ? GREEN : WHITE;
      const pulse = 1 + 0.05 * Math.sin(time * 4);
      for (let i = 0; i < RING_DOTS; i++) {
        const ang = (i / RING_DOTS) * Math.PI * 2 + time * 0.8;
        const s = a.hit ? 0.085 : 0.072;
        const rx = a.landing.x + Math.cos(ang) * RING_R * pulse;
        const rz = a.landing.z + Math.sin(ang) * RING_R * pulse;
        this.m.makeScale(s, s, s).setPosition(rx, a.landing.y + 0.03, rz);
        this.mesh.setMatrixAt(n, this.m);
        this.m.makeScale(s * HALO, s * HALO, s * HALO).setPosition(rx, a.landing.y + 0.03, rz);
        this.halo.setMatrixAt(n, this.m);
        this.colour.copy(ringColour);
        this.mesh.setColorAt(n, this.colour);
        n++;
      }
    }
    this.mesh.count = n;
    this.halo.count = n;
    this.halo.instanceMatrix.needsUpdate = true;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.group.visible = this.visible && n > 0;
  }

  dispose(): void {
    this.geo.dispose();
    this.haloGeo.dispose();
    this.mat.dispose();
    this.mesh.dispose();
    this.halo.dispose();
    this.haloMat.dispose();
  }
}
