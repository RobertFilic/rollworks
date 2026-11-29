/**
 * Deterministic marble simulation. CONTRACT STUB — the track & physics lead implements it.
 * The public API below is fixed by the lead; keep these signatures.
 */
import type { Layout, MarbleState, MissReason, SimOutcome, SimResult } from '../core/types';

export interface SimOptions {
  /** Board radius; leaving the board (plus a margin) is an 'out-of-bounds' miss. Default: Infinity. */
  radius?: number;
  /** Tick cap. Default: SIM_MAX_TICKS. */
  maxTicks?: number;
}

/** Steppable run, for the renderer. One step() = one SIM_DT tick. */
export class Simulation {
  constructor(layout: Layout, options: SimOptions = {}) {
    void layout;
    void options;
    throw new Error('not implemented');
  }
  get state(): MarbleState {
    throw new Error('not implemented');
  }
  get outcome(): SimOutcome {
    throw new Error('not implemented');
  }
  get missReason(): MissReason | null {
    throw new Error('not implemented');
  }
  /** Advance one tick. No-op once the outcome is not 'running'. */
  step(): void {
    throw new Error('not implemented');
  }
}

/** Run to the end, headless. Pure: same layout → same result, bit for bit. */
export function simulate(layout: Layout, options: SimOptions = {}): SimResult {
  void layout;
  void options;
  throw new Error('not implemented');
}
