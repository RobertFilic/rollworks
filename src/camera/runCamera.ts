/**
 * Camera director for a run ('next' look): follow-cam, win orbit, shake and slow motion.
 * Pure maths (no three.js): the output numbers feed IsoCamera.setView. Everything is damped
 * exponentially, so it is frame-rate independent and never jumps.
 */
import type { Vec3 } from '../core/types';

export type CamMode = 'build' | 'follow' | 'orbit';

export const FOLLOW_ZOOM = 1.2;
/** Zoom during a slow-motion flight: pushed in on the marble. */
export const PUSH_ZOOM = 1.5;
export const ORBIT_ZOOM = 1.25;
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
  /** 0..1: how far the slow-motion push-in has come (damped toward `pushTarget`). */
  push = 0;
  private pushTarget = 0;
  /** The shot being followed: where the flight started and where it will land. */
  private shot: { sx: number; sz: number; lx: number; ly: number; lz: number; inv: number } | null = null;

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
    this.pushTarget = 0;
    this.push = 0;
    this.shot = null;
  }

  /**
   * A cannon or trampoline flight begins: remember where it starts and lands so the push-in can slide
   * from the marble toward the landing spot and keep it in frame at the end. No-op when the camera is off.
   */
  startShot(from: Vec3, landing: Vec3): void {
    if (!this.enabled) return;
    const dx = landing.x - from.x;
    const dz = landing.z - from.z;
    const d2 = dx * dx + dz * dz;
    this.shot = { sx: from.x, sz: from.z, lx: landing.x, ly: landing.y, lz: landing.z, inv: d2 > 1e-6 ? 1 / d2 : 0 };
  }

  /** Forget the shot (a flight with no known landing): no push-in. */
  clearShot(): void {
    this.shot = null;
    this.pushTarget = 0;
  }

  /** How deep the slow-motion moment is (0..1); the push-in follows it, damped. */
  setPush(depth: number): void {
    this.pushTarget = this.enabled && this.shot ? Math.min(Math.max(depth, 0), 1) : 0;
  }

  /** Share of the flight covered so far (0 at the muzzle, 1 over the landing spot). */
  shotProgress(marble: Vec3): number {
    const s = this.shot;
    if (!s) return 0;
    const t = ((marble.x - s.sx) * (s.lx - s.sx) + (marble.z - s.sz) * (s.lz - s.sz)) * s.inv;
    return Math.min(Math.max(t, 0), 1);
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
      tx = marble.x * 0.6;
      ty = marble.y * 0.45;
      tz = marble.z * 0.6;
      tzoom = FOLLOW_ZOOM;
      kFocus = 4.5;
      kZoom = 2.5;
      const sh = this.shot;
      if (sh && this.push > 1e-3) {
        // Slow-motion push-in: lock on the marble, then slide toward the landing spot over the last
        // two thirds of the flight so it is in frame when the marble gets there.
        const w = this.push;
        const p = this.shotProgress(marble);
        const a = Math.min(Math.max((p - 0.3) / 0.7, 0), 1);
        const k = a * a * (3 - 2 * a) * 0.9;
        tx += (marble.x * (1 - k) + sh.lx * k - tx) * w;
        ty += (marble.y * (1 - k) + sh.ly * k - ty) * w;
        tz += (marble.z * (1 - k) + sh.lz * k - tz) * w;
        tzoom = FOLLOW_ZOOM + (PUSH_ZOOM - FOLLOW_ZOOM) * w;
        kFocus = 4.5 + 2 * w;
        kZoom = 2.5 + 2 * w;
      }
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
    this.push += (this.pushTarget - this.push) * damp(this.pushTarget > this.push ? 6 : 3.2, dtS);
    if (this.pushTarget === 0 && this.push < 1e-3) {
      this.push = 0;
      if (this.mode !== 'follow') this.shot = null;
    }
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

/**
 * Slow motion scales PLAYBACK time only; the simulation steps exactly as before, so results never
 * change. A moment has three parts, in real time: ease in (about 150 ms) to a low rate, hold while
 * the marble travels the first part of its flight (up to and just past the apex, i.e. over the gap),
 * then ease out (about 300 ms) so the landing plays at full speed. The hold is measured in
 * simulation seconds and comes from the predicted flight time of the aim preview, never a fixed 0.6 s.
 */
export type SlowKind = 'launch' | 'bounce';
export const SLOW_IN_S = 0.15;
export const SLOW_OUT_S = 0.3;
export const SLOW_PROFILE: Readonly<Record<SlowKind, { rate: number; holdFrac: number }>> = {
  /** Cannon: deep and long, 1.25 s flight. */
  launch: { rate: 0.25, holdFrac: 0.58 },
  /** Trampoline: same treatment, shallower and shorter. */
  bounce: { rate: 0.35, holdFrac: 0.45 },
};
/** Never stay slow longer than this in real seconds, however long the flight. */
export const SLOW_HOLD_MAX_REAL_S = 2.4;

/** Simulation seconds (counted from the launch) after which the ease-out begins. */
export function slowHoldSim(kind: SlowKind, flightS: number): number {
  const p = SLOW_PROFILE[kind];
  return Math.max(0, Math.min(flightS * p.holdFrac, SLOW_HOLD_MAX_REAL_S * p.rate));
}

export type SlowPhase = 'idle' | 'in' | 'hold' | 'out';

export class SlowMo {
  enabled = true;
  /** Current playback rate, 1 = normal. */
  rate = 1;
  phase: SlowPhase = 'idle';
  /** Called when the moment starts ('in') and when it is over ('idle') (for sound, later). */
  onPhase: ((p: SlowPhase) => void) | null = null;
  private target = 1;
  private holdSim = 0;
  private simSince = 0;
  private realInPhase = 0;
  private rateAtPhase = 1;

  /** The marble was launched. `flightS` = predicted flight time (aim preview). */
  trigger(kind: SlowKind = 'launch', flightS = 1.2): void {
    if (!this.enabled) return;
    this.target = SLOW_PROFILE[kind].rate;
    this.holdSim = slowHoldSim(kind, flightS);
    this.simSince = 0;
    this.enter('in');
  }

  /** The flight is over (landed, caught, splashed, hit a wall): start easing back now. */
  release(): void {
    if (this.phase === 'in' || this.phase === 'hold') this.enter('out');
  }

  cancel(): void {
    const was = this.phase;
    this.phase = 'idle';
    this.rate = 1;
    if (was !== 'idle') this.onPhase?.('idle');
  }

  /** 0 (normal speed) .. 1 (fully slowed): drives the push-in, vignette and trail. */
  get depth(): number {
    if (this.phase === 'idle') return 0;
    return Math.min(Math.max((1 - this.rate) / (1 - this.target), 0), 1);
  }

  private enter(p: SlowPhase): void {
    const from = this.phase;
    this.phase = p;
    this.realInPhase = 0;
    this.rateAtPhase = this.rate;
    if (p === 'in' && from === 'idle') this.onPhase?.('in');
    if (p === 'idle') this.onPhase?.('idle');
  }

  /** Real frame time in, time to feed Playback out. */
  step(dtS: number): number {
    if (this.phase === 'idle') return dtS;
    this.realInPhase += dtS;
    const sm = (t: number): number => {
      const c = Math.min(Math.max(t, 0), 1);
      return c * c * (3 - 2 * c);
    };
    if (this.phase === 'in') {
      this.rate = this.rateAtPhase + (this.target - this.rateAtPhase) * sm(this.realInPhase / SLOW_IN_S);
      if (this.realInPhase >= SLOW_IN_S) this.enter('hold');
    } else if (this.phase === 'out') {
      this.rate = this.rateAtPhase + (1 - this.rateAtPhase) * sm(this.realInPhase / SLOW_OUT_S);
      if (this.realInPhase >= SLOW_OUT_S) {
        this.rate = 1;
        this.enter('idle');
      }
    } else {
      this.rate = this.target;
    }
    const sim = dtS * this.rate;
    this.simSince += sim;
    if (this.phase === 'hold' && this.simSince >= this.holdSim) this.enter('out');
    return sim;
  }
}
