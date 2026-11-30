/**
 * The marble's face ('next' look): two big cartoon eyes that always sit on the camera-facing side
 * (they do not roll with the glass), look where the marble is heading, blink now and then, and
 * change expression: normal, wide, dizzy (spiral), happy (squint arcs), grumpy (heavy lids).
 * Drawn as camera-facing quads with small canvas textures; no per-frame allocation.
 */
import { CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, Vector3, type Camera, type Texture } from 'three';
import { MARBLE_RADIUS } from '../core/constants';

export type Expression = 'normal' | 'wide' | 'dizzy' | 'happy' | 'grumpy';

const INK = '#2b1a3a';
const R = MARBLE_RADIUS * 1.25; // the visual marble radius

function tex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (!g) return null;
  draw(g, size);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

function whiteTex(): CanvasTexture | null {
  return tex(64, (g, s) => {
    g.fillStyle = INK;
    g.beginPath();
    g.arc(s / 2, s / 2, s * 0.49, 0, 6.2832);
    g.fill();
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(s / 2, s / 2, s * 0.43, 0, 6.2832);
    g.fill();
  });
}

function pupilTex(): CanvasTexture | null {
  return tex(64, (g, s) => {
    g.fillStyle = INK;
    g.beginPath();
    g.arc(s / 2, s / 2, s * 0.48, 0, 6.2832);
    g.fill();
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(s * 0.62, s * 0.36, s * 0.16, 0, 6.2832);
    g.fill();
  });
}

function spiralTex(): CanvasTexture | null {
  return tex(96, (g, s) => {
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
  });
}

/** Happy squint: a thick upward arc (^). */
function arcTex(): CanvasTexture | null {
  return tex(64, (g, s) => {
    g.strokeStyle = INK;
    g.lineWidth = s * 0.17;
    g.lineCap = 'round';
    g.beginPath();
    g.arc(s / 2, s * 0.72, s * 0.3, Math.PI * 1.1, Math.PI * 1.9);
    g.stroke();
  });
}

/** Heavy lid: a flat-bottomed cap that covers the top of the eye, slanted (drawn for the left eye). */
function lidTex(): CanvasTexture | null {
  return tex(64, (g, s) => {
    g.fillStyle = '#c3122f';
    g.strokeStyle = INK;
    g.lineWidth = s * 0.05;
    g.beginPath();
    g.moveTo(s * 0.0, s * 0.18);
    g.lineTo(s * 1.0, s * 0.62);
    g.lineTo(s * 1.0, s * -0.1);
    g.lineTo(s * 0.0, s * -0.1);
    g.closePath();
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
    g.beginPath();
    g.moveTo(0, s * 0.1);
    g.lineTo(s, s * 0.55);
    g.stroke();
    g.restore();
  });
}

class Eye {
  readonly group = new Group();
  readonly white: Mesh;
  readonly pupil: Mesh;
  readonly lid: Mesh;
  readonly arc: Mesh;

  constructor(geo: PlaneGeometry, mats: { white: MeshBasicMaterial; pupil: MeshBasicMaterial; lid: MeshBasicMaterial; arc: MeshBasicMaterial }, mirror: boolean) {
    this.white = new Mesh(geo, mats.white);
    this.pupil = new Mesh(geo, mats.pupil);
    this.lid = new Mesh(geo, mats.lid);
    this.arc = new Mesh(geo, mats.arc);
    this.pupil.position.z = 0.002;
    this.lid.position.z = 0.004;
    this.arc.position.z = 0.003;
    for (const m of [this.white, this.pupil, this.lid, this.arc]) {
      m.renderOrder = 5;
      m.frustumCulled = false;
    }
    // The lid texture is drawn slanting down to the right (left eye); mirror it for the right eye.
    if (mirror) this.lid.scale.x = -1;
    this.group.add(this.white, this.pupil, this.lid, this.arc);
  }
}

const mk = (map: Texture | null): MeshBasicMaterial =>
  new MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, fog: false });

export class MarbleEyes {
  readonly group = new Group();
  private readonly geo = new PlaneGeometry(1, 1);
  private readonly textures: Array<CanvasTexture | null>;
  private readonly mats: { white: MeshBasicMaterial; pupil: MeshBasicMaterial; spiral: MeshBasicMaterial; lid: MeshBasicMaterial; arc: MeshBasicMaterial };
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
    const t = [whiteTex(), pupilTex(), spiralTex(), lidTex(), arcTex()];
    this.textures = t;
    this.mats = { white: mk(t[0]!), pupil: mk(t[1]!), spiral: mk(t[2]!), lid: mk(t[3]!), arc: mk(t[4]!) };
    this.eyes = [new Eye(this.geo, this.mats, false), new Eye(this.geo, this.mats, true)];
    this.group.add(this.eyes[0].group, this.eyes[1].group);
    this.group.visible = false;
    this.setExpression('normal');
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
      eye.white.material = spiral ? this.mats.spiral : this.mats.white;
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
  }

  dispose(): void {
    this.geo.dispose();
    for (const m of Object.values(this.mats)) m.dispose();
    for (const t of this.textures) t?.dispose();
  }
}
