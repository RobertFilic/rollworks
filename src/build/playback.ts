/**
 * Drives a Simulation from frame time. Fixed-rate stepping with an accumulator,
 * a cap on steps per frame, and the previous/current marble positions for the
 * renderer to interpolate between. Allocation-free once running.
 */
import { SIM_DT, SIM_MAX_TICKS } from '../core/constants';
import type { Layout, MarbleState, MissReason, SimEvent, SimOutcome } from '../core/types';
import { Simulation } from '../track/sim';

/** The slice of Simulation the playback needs (lets tests inject a fake). */
export interface SimLike {
  readonly state: MarbleState;
  readonly outcome: SimOutcome;
  readonly missReason: MissReason | null;
  /** Every event so far, in order (optional: fakes may omit it). */
  readonly eventsSoFar?: readonly SimEvent[];
  step(): void;
}

export type SimFactory = (layout: Layout, radius: number) => SimLike;

const defaultFactory: SimFactory = (layout, radius) => new Simulation(layout, { radius });

/** Never run more than this many sim steps in one rendered frame. */
export const MAX_STEPS_PER_FRAME = 10;

/** Record every Nth tick in the trail; 120 Hz is far denser than a drawn line needs. */
const TRAIL_EVERY = 3;

export class Playback {
  private readonly sim: SimLike;
  private acc = 0;
  private tick = 0;
  private eventCursor = 0;

  /** Marble position one step ago and now (world units). */
  readonly prev = { x: 0, y: 0, z: 0 };
  readonly cur = { x: 0, y: 0, z: 0 };

  /** Marble path, xyz triples; `trailCount` points are valid. */
  readonly trail = new Float32Array(Math.ceil(SIM_MAX_TICKS / TRAIL_EVERY) * 3 + 6);
  trailCount = 0;

  constructor(layout: Layout, radius: number, factory: SimFactory = defaultFactory) {
    this.sim = factory(layout, radius);
    const p = this.sim.state.pos;
    this.set(this.prev, p);
    this.set(this.cur, p);
    this.pushTrail(p.x, p.y, p.z);
  }

  get outcome(): SimOutcome {
    return this.sim.outcome;
  }

  get missReason(): MissReason | null {
    return this.sim.missReason;
  }

  get running(): boolean {
    return this.sim.outcome === 'running';
  }

  /** The next simulation event nobody has read yet, or null. Allocation-free. */
  nextEvent(): SimEvent | null {
    const list = this.sim.eventsSoFar;
    if (!list || this.eventCursor >= list.length) return null;
    return list[this.eventCursor++]!;
  }

  /** Blend factor between prev and cur for the current frame, 0..1. */
  get alpha(): number {
    return this.running ? Math.min(1, this.acc / SIM_DT) : 1;
  }

  /** Advance by `dt` seconds of frame time. Returns how many sim steps ran. */
  advance(dt: number): number {
    if (!this.running) return 0;
    // Clamp huge gaps (tab in background) so we never spiral.
    this.acc += Math.min(Math.max(dt, 0), MAX_STEPS_PER_FRAME * SIM_DT);
    let steps = 0;
    while (this.acc >= SIM_DT && steps < MAX_STEPS_PER_FRAME && this.running) {
      this.set(this.prev, this.cur);
      this.sim.step();
      this.tick++;
      const p = this.sim.state.pos;
      this.set(this.cur, p);
      if (this.tick % TRAIL_EVERY === 0 || !this.running) this.pushTrail(p.x, p.y, p.z);
      this.acc -= SIM_DT;
      steps++;
    }
    if (steps === MAX_STEPS_PER_FRAME) this.acc = Math.min(this.acc, SIM_DT);
    return steps;
  }

  private set(
    to: { x: number; y: number; z: number },
    from: { x: number; y: number; z: number },
  ): void {
    to.x = from.x;
    to.y = from.y;
    to.z = from.z;
  }

  private pushTrail(x: number, y: number, z: number): void {
    const i = this.trailCount * 3;
    if (i + 3 > this.trail.length) return;
    this.trail[i] = x;
    this.trail[i + 1] = y;
    this.trail[i + 2] = z;
    this.trailCount++;
  }
}
