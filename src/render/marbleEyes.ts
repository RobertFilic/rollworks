/**
 * The marble's face ('next' look): two big cartoon eyes that always sit on the camera-facing side
 * (they do not roll with the glass), look where the marble is heading, blink now and then, and
 * change expression: normal, wide, dizzy (spiral), happy (squint arcs), grumpy (heavy lids).
 * Drawn as camera-facing quads with small canvas textures, all batched into ONE mesh (one draw
 * call) that reads from a single atlas; no per-frame allocation.
 */
import { BufferAttribute, BufferGeometry, CanvasTexture, DynamicDrawUsage, Group, Mesh, MeshBasicMaterial, Object3D, SRGBColorSpace, Vector3, type Camera } from 'three';
import { MARBLE_RADIUS } from '../core/constants';

export type Expression = 'normal' | 'wide' | 'dizzy' | 'happy' | 'grumpy';

const INK = '#2b1a3a';
const R = MARBLE_RADIUS * 1.25; // the visual marble radius

function drawWhite(g: CanvasRenderingContext2D, s: number): void {
  {
    g.fillStyle = INK;
    g.beginPath();
    g.arc(s / 2, s / 2, s * 0.49, 0, 6.2832);
    g.fill();
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(s / 2, s / 2, s * 0.43, 0, 6.2832);
    g.fill();
  }
}

function drawPupil(g: CanvasRenderingContext2D, s: number): void {
  {
    g.fillStyle = INK;
    g.beginPath();
    g.arc(s / 2, s / 2, s * 0.48, 0, 6.2832);
    g.fill();
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(s * 0.62, s * 0.36, s * 0.16, 0, 6.2832);
    g.fill();
  }
}

function drawSpiral(g: CanvasRenderingContext2D, s: number): void {
  {
    g.fillStyle = INK;
    g.beginPath();
    g.arc(s / 2, s / 2, s * 0.49, 0, 6.2832);
    g.fill();
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(s / 2, s / 2, s * 0.43, 0, 6.2832);
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = s * 0.07;
    g.lineCap = 'round';
    g.beginPath();
    for (let k = 0; k <= 60; k++) {
      const a = k * 0.28;
      const r = (k / 60) * s * 0.34;
      const x = s / 2 + Math.cos(a) * r;
      const y = s / 2 + Math.sin(a) * r;
      if (k === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
}

/** Happy squint: a thick upward arc (^). */
function drawArc(g: CanvasRenderingContext2D, s: number): void {
  {
    g.strokeStyle = INK;
    g.lineWidth = s * 0.17;
    g.lineCap = 'round';
    g.beginPath();
    g.arc(s / 2, s * 0.72, s * 0.3, Math.PI * 1.1, Math.PI * 1.9);
    g.stroke();
  }
}

/** Heavy lid: a flat-bottomed cap that covers the top of the eye, slanted (drawn for the left eye). */
function drawLid(g: CanvasRenderingContext2D, s: number): void {
  {
    g.save();
    g.beginPath();
    g.arc(s / 2, s / 2, s * 0.49, 0, 6.2832);
    g.clip();
    g.beginPath();
    g.moveTo(0, s * 0.1);
    g.lineTo(s, s * 0.55);
    g.lineTo(s, 0);
    g.lineTo(0, 0);
    g.closePath();
    g.fillStyle = '#d4223d';
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = s * 0.06;
    g.beginPath();
    g.moveTo(0, s * 0.1);
    g.lineTo(s, s * 0.55);
    g.stroke();
    g.restore();
  }
}

/** Atlas cells (3 x 2, 128 px each). */
const CELL = { white: 0, pupil: 1, spiral: 2, lid: 3, arc: 4 } as const;
const ATLAS_COLS = 3;
const ATLAS_ROWS = 2;
const CELL_PX = 128;

function atlasTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = CELL_PX * ATLAS_COLS;
  c.height = CELL_PX * ATLAS_ROWS;
  const g = c.getContext('2d');
  if (!g) return null;
  const draws = [drawWhite, drawPupil, drawSpiral, drawLid, drawArc];
  draws.forEach((d, i) => {
    g.save();
    g.translate((i % ATLAS_COLS) * CELL_PX, Math.floor(i / ATLAS_COLS) * CELL_PX);
    g.beginPath();
    g.rect(0, 0, CELL_PX, CELL_PX);
    g.clip();
    d(g, CELL_PX);
    g.restore();
  });
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** One layer of an eye: only its transform, visibility and atlas cell; the batch draws it. */
class Layer extends Object3D {
  cell: number = CELL.white;
}

class Eye {
  readonly group = new Object3D();
  readonly white = new Layer();
  readonly pupil = new Layer();
  readonly lid = new Layer();
  readonly arc = new Layer();

  constructor(mirror: boolean) {
    this.pupil.cell = CELL.pupil;
    this.lid.cell = CELL.lid;
    this.arc.cell = CELL.arc;
    this.pupil.position.z = 0.002;
    this.lid.position.z = 0.004;
    this.arc.position.z = 0.003;
    // The lid texture is drawn slanting down to the right (left eye); mirror it for the right eye.
    if (mirror) this.lid.scale.x = -1;
  }
}

const MAX_QUADS = 8;

export class MarbleEyes {
  readonly group = new Group();
  private readonly geo = new BufferGeometry();
  private readonly posAttr = new BufferAttribute(new Float32Array(MAX_QUADS * 4 * 3), 3).setUsage(DynamicDrawUsage);
  private readonly uvAttr = new BufferAttribute(new Float32Array(MAX_QUADS * 4 * 2), 2).setUsage(DynamicDrawUsage);
  private readonly atlas: CanvasTexture | null;
  private readonly mat: MeshBasicMaterial;
  private readonly mesh: Mesh;
  private readonly eyes: [Eye, Eye];
  private expr: Expression = 'normal';
  private time = 0;
  private nextBlink = 2.2;
  private blinkT = -1;
  private lookX = 0;
  private lookY = 0;
  private tgtX = 0;
  private tgtY = 0;
  private readonly v = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly toCam = new Vector3();

  constructor() {
    this.atlas = atlasTexture();
    this.mat = new MeshBasicMaterial({ map: this.atlas, transparent: true, depthWrite: false, toneMapped: false, fog: false });
    const idx: number[] = [];
    for (let q = 0; q < MAX_QUADS; q++) idx.push(q * 4, q * 4 + 2, q * 4 + 1, q * 4 + 2, q * 4 + 3, q * 4 + 1);
    this.geo.setIndex(idx);
    this.geo.setAttribute('position', this.posAttr);
    this.geo.setAttribute('uv', this.uvAttr);
    this.mesh = new Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.eyes = [new Eye(false), new Eye(true)];
    this.group.add(this.mesh);
    this.group.visible = false;
    this.setExpression('normal');
  }

  /** Write every visible layer of both eyes into the one quad batch. */
  private flush(): void {
    const pos = this.posAttr.array as Float32Array;
    const uv = this.uvAttr.array as Float32Array;
    let n = 0;
    for (const eye of this.eyes) {
      const ex = eye.group.position.x;
      const ey = eye.group.position.y;
      const by = eye.group.scale.y;
      for (const l of [eye.white, eye.pupil, eye.arc, eye.lid]) {
        if (!l.visible) continue;
        const c = Math.cos(l.rotation.z);
        const s = Math.sin(l.rotation.z);
        const sx = l.scale.x;
        const sy = l.scale.y;
        const u0 = (l.cell % ATLAS_COLS) / ATLAS_COLS;
        const v0 = 1 - (Math.floor(l.cell / ATLAS_COLS) + 1) / ATLAS_ROWS;
        for (let k = 0; k < 4; k++) {
          const cx = (k & 1 ? 0.5 : -0.5) * sx;
          const cy = (k & 2 ? -0.5 : 0.5) * sy;
          const o = (n * 4 + k) * 3;
          pos[o] = ex + l.position.x + cx * c - cy * s;
          pos[o + 1] = ey + (l.position.y + cx * s + cy * c) * by;
          pos[o + 2] = l.position.z;
          const o2 = (n * 4 + k) * 2;
          uv[o2] = u0 + (k & 1 ? 1 : 0) / ATLAS_COLS;
          uv[o2 + 1] = v0 + (k & 2 ? 0 : 1) / ATLAS_ROWS;
        }
        n++;
      }
    }
    this.geo.setDrawRange(0, n * 6);
    this.posAttr.needsUpdate = true;
    this.uvAttr.needsUpdate = true;
  }

  get expression(): Expression {
    return this.expr;
  }

  setExpression(e: Expression): void {
    this.expr = e;
    for (const eye of this.eyes) {
      const spiral = e === 'dizzy';
      const happy = e === 'happy';
      eye.white.visible = !happy;
      eye.white.cell = spiral ? CELL.spiral : CELL.white;
      eye.pupil.visible = !happy && !spiral;
      eye.lid.visible = e === 'grumpy';
      eye.arc.visible = happy;
    }
    this.layout();
  }

  /** Sizes and spacing, in world units, relative to the marble radius. */
  private layout(): void {
    const wide = this.expr === 'wide';
    const size = R * (wide ? 0.82 : 0.7);
    const pupil = size * (wide ? 0.38 : 0.55);
    const gap = R * 0.43;
    this.eyes[0].group.position.set(-gap, R * 0.12, 0);
    this.eyes[1].group.position.set(gap, R * 0.12, 0);
    for (const eye of this.eyes) {
      eye.white.scale.set(size, size, 1);
      eye.pupil.scale.set(pupil, pupil, 1);
      eye.lid.scale.y = size;
      eye.lid.scale.x = (eye.lid.scale.x < 0 ? -1 : 1) * size;
      eye.arc.scale.set(size * 1.1, size * 1.1, 1);
    }
    this.flush();
  }

  setVisible(on: boolean): void {
    this.group.visible = on;
  }

  /** Where the marble is heading in world space (velocity); the pupils follow it on screen. */
  look(vx: number, vy: number, vz: number, cam: Camera): void {
    cam.updateMatrixWorld();
    const e = cam.matrixWorld.elements;
    this.right.set(e[0]!, e[1]!, e[2]!);
    this.up.set(e[4]!, e[5]!, e[6]!);
    this.v.set(vx, vy, vz);
    const sx = this.v.dot(this.right);
    const sy = this.v.dot(this.up);
    const len = Math.hypot(sx, sy);
    if (len > 0.15) {
      const k = Math.min(1, len / 1.5);
      this.tgtX = (sx / len) * (0.5 + 0.5 * k);
      this.tgtY = (sy / len) * (0.5 + 0.5 * k);
    } else {
      this.tgtX = 0;
      this.tgtY = 0;
    }
  }

  /** Place on the camera-facing side of a marble at (x, y, z) and animate. */
  update(dt: number, x: number, y: number, z: number, cam: Camera): void {
    if (!this.group.visible) return;
    this.time += dt;
    // Face the camera: copy its orientation, sit R in front of the centre (towards the camera).
    cam.updateMatrixWorld();
    this.group.quaternion.setFromRotationMatrix(cam.matrixWorld);
    const e = cam.matrixWorld.elements;
    this.toCam.set(e[8]!, e[9]!, e[10]!);
    this.group.position.set(x + this.toCam.x * R * 1.02, y + this.toCam.y * R * 1.02, z + this.toCam.z * R * 1.02);

    const f = 1 - Math.exp(-14 * dt);
    this.lookX += (this.tgtX - this.lookX) * f;
    this.lookY += (this.tgtY - this.lookY) * f;
    const wide = this.expr === 'wide';
    const reach = R * (wide ? 0.1 : 0.17);
    for (const eye of this.eyes) {
      eye.pupil.position.x = this.lookX * reach;
      eye.pupil.position.y = this.lookY * reach;
    }
    // Dizzy: the spirals turn.
    if (this.expr === 'dizzy') for (const eye of this.eyes) eye.white.rotation.z = -this.time * 9;
    else for (const eye of this.eyes) eye.white.rotation.z = 0;
    // Blink (normal and grumpy only).
    let blink = 1;
    if (this.expr === 'normal') {
      if (this.blinkT < 0 && this.time >= this.nextBlink) this.blinkT = 0;
      if (this.blinkT >= 0) {
        this.blinkT += dt;
        const k = this.blinkT / 0.14;
        blink = k >= 1 ? 1 : 1 - 0.9 * Math.sin(k * Math.PI);
        if (k >= 1) {
          this.blinkT = -1;
          this.nextBlink = this.time + 2.4 + ((this.time * 7.31) % 1.6);
        }
      }
    }
    for (const eye of this.eyes) eye.group.scale.y = blink;
    this.flush();
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
    this.atlas?.dispose();
  }
}
