/**
 * Camera director for a run ('next' look): follow-cam, win orbit, shake and slow motion.
 * Pure maths (no three.js): the output numbers feed IsoCamera.setView. Everything is damped
 * exponentially, so it is frame-rate independent and never jumps.
 */
import type { Vec3 } from '../core/types';

export type CamMode = 'build' | 'follow' | 'orbit';

export const FOLLOW_ZOOM = 1.28;
export const ORBIT_ZOOM = 1.4;
/** Win orbit: how long and how far (radians, must stay <= 60 degrees). */
export const ORBIT_MS = 1500;
export const ORBIT_ANGLE = 0.9;

const damp = (k: number, dt: number): number => 1 - Math.exp(-k * dt);
const ease = (t: number): number => t * t * (3 - 2 * t);

export class RunCamera {
  mode: CamMode = 'build';
  /** Current look-at point, zoom and extra azimuth (the view). */
  fx = 0;
  fy = 0;
  fz = 0;
  zoom = 1;
  orbit = 0;
  /** Follow and orbit are off (reduced motion): the camera never leaves the build view. */
  enabled = true;
  private orbitT = 0;
  private gx = 0;
  private gy = 0;
  private gz = 0;

  /** True while the view differs from the build view (so IsoCamera needs updating). */
  get active(): boolean {
    return this.mode !== 'build' || this.fx !== 0 || this.fy !== 0 || this.fz !== 0 || this.zoom !== 1 || this.orbit !== 0;
  }

  /** A run starts: begin following the marble. */
  follow(): void {
    if (this.enabled) this.mode = 'follow';
  }

  /** Back to the build view (Reset, Stop, or a missed run settling). */
  release(): void {
    this.mode = 'build';
  }

  /** The marble reached the goal: orbit around it. */
  startOrbit(goal: Vec3): void {
    if (!this.enabled) return;
    this.mode = 'orbit';
    this.orbitT = 0;
    this.gx = goal.x;
    this.gy = goal.y;
    this.gz = goal.z;
  }

  /** Advance by `dtS` seconds of real time. `marble` may be null (no run). */
  update(dtS: number, marble: Vec3 | null): void {
    let tx = 0;
    let ty = 0;
    let tz = 0;
    let tzoom = 1;
    let tor = 0;
    let kFocus = 7;
    let kZoom = 5;
    if (this.mode === 'follow' && marble) {
      // Partial follow: the board stays mostly in view, the marble stays near the middle.
      tx = marble.x * 0.85;
      ty = marble.y * 0.6;
      tz = marble.z * 0.85;
      tzoom = FOLLOW_ZOOM;
      kFocus = 4.5;
      kZoom = 2.5;
    } else if (this.mode === 'orbit') {
      this.orbitT = Math.min(this.orbitT + dtS * 1000, ORBIT_MS);
      tx = this.gx * 0.85;
      ty = this.gy * 0.6;
      tz = this.gz * 0.85;
      tzoom = ORBIT_ZOOM;
      kFocus = 4;
      kZoom = 3;
      this.orbit = ORBIT_ANGLE * ease(this.orbitT / ORBIT_MS);
    }
    const f = damp(kFocus, dtS);
    const z = damp(kZoom, dtS);
    this.fx += (tx - this.fx) * f;
    this.fy += (ty - this.fy) * f;
    this.fz += (tz - this.fz) * f;
    this.zoom += (tzoom - this.zoom) * z;
    if (this.mode !== 'orbit') this.orbit += (tor - this.orbit) * damp(6, dtS);
    if (this.mode === 'build') {
      // Settle exactly on the build view so an idle board is untouched.
      if (Math.abs(this.fx) + Math.abs(this.fy) + Math.abs(this.fz) + Math.abs(this.zoom - 1) + Math.abs(this.orbit) < 1e-3) {
        this.fx = this.fy = this.fz = this.orbit = 0;
        this.zoom = 1;
      }
    }
  }
}

/** Small decaying camera shake: no randomness, two out-of-phase sines. */
export class Shake {
  x = 0;
  y = 0;
  private amp = 0;
  private t = 0;

  kick(amp: number): void {
    this.amp = Math.max(this.amp, amp);
  }

  get active(): boolean {
    return this.amp > 1e-4 || this.x !== 0 || this.y !== 0;
  }

  update(dtS: number): void {
    if (this.amp <= 1e-4) {
      this.amp = 0;
      this.x = this.y = 0;
      return;
    }
    this.t += dtS;
    this.amp *= Math.exp(-10 * dtS);
    this.x = this.amp * Math.sin(this.t * 58);
    this.y = this.amp * Math.cos(this.t * 47);
  }
}

/** Slow motion: scales playback time, never the simulation. ~0.4x for ~0.6 s of sim time. */
export const SLOW_RATE = 0.4;
export const SLOW_SIM_SECONDS = 0.6;

export class SlowMo {
  enabled = true;
  /** Current playback rate, 1 = normal. */
  rate = 1;
  private remaining = 0;

  trigger(): void {
    if (this.enabled) this.remaining = SLOW_SIM_SECONDS;
  }

  cancel(): void {
    this.remaining = 0;
    this.rate = 1;
  }

  /** Real frame time in, time to feed Playback out. Eases the rate in and out. */
  step(dtS: number): number {
    const target = this.remaining > 0 ? SLOW_RATE : 1;
    this.rate += (target - this.rate) * damp(18, dtS);
    if (Math.abs(this.rate - target) < 0.005) this.rate = target;
    const sim = dtS * this.rate;
    if (this.remaining > 0) this.remaining = Math.max(0, this.remaining - sim);
    return sim;
  }
}
