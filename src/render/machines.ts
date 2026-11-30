/**
 * Machine animation ('next' look): turns a piece's `parts` into little springy motions driven by
 * simulation events (cannon recoil, trampoline rebound, lift spin, catcher pulse) plus a subtle
 * idle life (cannon bob, trampoline breathing, lift slowly turning). Allocation-free per frame.
 */
import type { Object3D } from 'three';
import type { PieceType } from '../core/types';
import type { PieceParts } from './pieceCommon';

export type MachinePulse = 'launch' | 'bounce' | 'catch';

const OFF = 99;

export class MachineRig {
  private t = OFF;
  private spin = 0;
  private spinTarget = 0;
  private angle = 0;
  /** Resting transforms of the parts, captured at creation. */
  private readonly barrelPos: [number, number, number] | null;
  private readonly barrelRotZ: number;
  private readonly spiralRot: number[];
  private readonly padY: number[];
  private readonly idleSpin: number;

  constructor(
    readonly type: PieceType,
    private readonly parts: PieceParts,
    private readonly phase: number,
  ) {
    const b = parts.barrel;
    this.barrelPos = b ? [b.position.x, b.position.y, b.position.z] : null;
    this.barrelRotZ = b ? b.rotation.z : 0;
    this.spiralRot = (parts.spirals ?? []).map((o) => o.rotation.y);
    this.padY = (parts.pad ?? []).map((o) => o.position.y);
    this.idleSpin = 0.5;
    this.spin = this.idleSpin;
    this.spinTarget = this.idleSpin;
  }

  /** True when this piece has parts worth animating. */
  get animated(): boolean {
    return !!(this.parts.barrel || this.parts.pad || this.parts.spirals || this.parts.rim);
  }

  pulse(kind: MachinePulse): void {
    const mine = (kind === 'launch' && this.type === 'cannon') || (kind === 'bounce' && this.type === 'trampoline') || (kind === 'catch' && this.type === 'catcher');
    if (mine) this.t = 0;
  }

  /** Lift only: spin fast while the marble rides it, idle slowly otherwise. */
  setBusy(on: boolean): void {
    this.spinTarget = on ? 7 : this.idleSpin;
  }

  /** `calm` = reduced motion: no pulses or idle motion, but the lift still turns while busy. */
  update(dt: number, time: number, calm: boolean): void {
    if (this.t < OFF) this.t += dt;
    if (this.t > 1.5) this.t = OFF;
    const t = this.t;
    const p = this.parts;

    if (p.barrel && this.barrelPos) {
      const b = p.barrel;
      // Recoil: shoved back along the barrel axis, then eased forward. Idle: a gentle nod.
      let back = 0;
      if (!calm && t < OFF) back = 0.34 * (t < 0.04 ? t / 0.04 : Math.exp(-(t - 0.04) * 6.5)) * (1 + 0.15 * Math.sin(t * 30));
      const nod = calm ? 0 : 0.03 * Math.sin(time * 1.7 + this.phase);
      const e = this.barrelRotZ + nod;
      b.rotation.z = e;
      b.position.set(this.barrelPos[0] - Math.cos(e) * back, this.barrelPos[1] - Math.sin(e) * back, this.barrelPos[2]);
    }

    if (p.pad && p.pad.length) {
      let dy = 0;
      if (!calm) {
        dy += 0.008 * Math.sin(time * 2.1 + this.phase);
        if (t < OFF) dy += -0.075 * Math.exp(-t * 6) * Math.cos(t * 24);
      }
      for (let i = 0; i < p.pad.length; i++) p.pad[i]!.position.y = this.padY[i]! + dy;
    }

    if (p.spirals) {
      const k = 1 - Math.exp(-5 * dt);
      this.spin += (this.spinTarget - this.spin) * k;
      this.angle += this.spin * dt;
      for (let i = 0; i < p.spirals.length; i++) p.spirals[i]!.rotation.y = this.spiralRot[i]! + this.angle;
    }

    if (p.rim) {
      const s = !calm && t < 0.45 ? 1 + 0.14 * Math.sin((t / 0.45) * Math.PI) : 1;
      (p.rim as Object3D).scale.set(s, 1, s);
    }
  }
}
