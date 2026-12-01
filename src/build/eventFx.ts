/**
 * Maps simulation events to named effects. Pure: no three.js, no DOM. The render side supplies a
 * sink that knows how to play each effect at the event's world position.
 */
import type { SimEvent, SimEventKind } from '../core/types';

export type FxName =
  | 'cannon-recoil'
  | 'smoke'
  | 'shake'
  | 'slowmo'
  | 'slowmo-end'
  | 'tramp-rebound'
  | 'lift-spin'
  | 'lift-idle'
  | 'catcher-swirl'
  | 'splash'
  | 'bonk'
  | 'dust'
  | 'confetti'
  | 'squash'
  | 'orbit'
  | 'eyes-normal'
  | 'eyes-wide'
  | 'eyes-dizzy'
  | 'eyes-happy'
  | 'eyes-grumpy';

const TABLE: Record<SimEventKind, readonly FxName[]> = {
  'enter-piece': ['eyes-normal'],
  'take-off': ['eyes-normal'],
  launch: ['cannon-recoil', 'smoke', 'shake', 'slowmo', 'eyes-wide'],
  bounce: ['tramp-rebound', 'squash', 'slowmo', 'eyes-wide'],
  // Every way a flight can end also ends the slow-motion moment (the camera and clock ease back).
  catch: ['slowmo-end', 'catcher-swirl', 'squash', 'eyes-normal'],
  land: ['slowmo-end', 'dust', 'squash', 'eyes-normal'],
  goal: ['slowmo-end', 'confetti', 'squash', 'orbit', 'eyes-happy'],
  splash: ['slowmo-end', 'splash', 'eyes-grumpy'],
  'hit-wall': ['slowmo-end', 'bonk', 'shake', 'eyes-grumpy'],
  bell: [],
  'wrong-tune': ['slowmo-end', 'eyes-grumpy'],
  fell: ['slowmo-end', 'dust', 'eyes-grumpy'],
  stuck: ['slowmo-end', 'eyes-grumpy'],
  timeout: ['slowmo-end', 'eyes-grumpy'],
};

const LIFT_ENTER: readonly FxName[] = ['lift-spin', 'eyes-dizzy'];

/** The effects one event triggers (the lift's end is handled by EventFx, which remembers state). */
export function fxFor(ev: SimEvent): readonly FxName[] {
  if (ev.kind === 'enter-piece' && ev.pieceType === 'lift') return LIFT_ENTER;
  return TABLE[ev.kind];
}

export type FxSink = (fx: FxName, ev: SimEvent) => void;

/** Something that hands out new events one at a time (Playback does). */
export interface EventSource {
  nextEvent(): SimEvent | null;
}

/**
 * The slow-motion moment as seen from the event stream: it starts with a launch or bounce and ends
 * with whatever ends the flight. This is the hook for sound (M2 can play a "whoosh" on 'start' and
 * its tail on 'end') without knowing anything about the camera or the clock.
 */
export interface SlowMoCue {
  phase: 'start' | 'end';
  kind: 'launch' | 'bounce';
  /** The event that began or ended the moment. */
  ev: SimEvent;
}

export class EventFx {
  private liftId: string | null = null;
  private liftEvent: SimEvent | null = null;
  private slowKind: 'launch' | 'bounce' | null = null;
  private readonly cueListeners: Array<(cue: SlowMoCue) => void> = [];

  constructor(private readonly sink: FxSink) {}

  /** Subscribe to the slow-motion start/end moments. Returns an unsubscribe function. */
  onSlowMo(cb: (cue: SlowMoCue) => void): () => void {
    this.cueListeners.push(cb);
    return () => {
      const i = this.cueListeners.indexOf(cb);
      if (i >= 0) this.cueListeners.splice(i, 1);
    };
  }

  /** Forget run state (call when a run starts or is cancelled). */
  reset(): void {
    this.liftId = null;
    this.liftEvent = null;
    this.slowKind = null;
  }

  dispatch(ev: SimEvent): void {
    // The marble left the lift: the first event on any other piece (or the end of the run).
    if (this.liftId !== null && ev.pieceId !== this.liftId && this.liftEvent) {
      this.sink('lift-idle', this.liftEvent);
      this.liftId = null;
      this.liftEvent = null;
    }
    if (ev.kind === 'enter-piece' && ev.pieceType === 'lift') {
      this.liftId = ev.pieceId;
      this.liftEvent = ev;
    }
    const list = fxFor(ev);
    for (const fx of list) this.sink(fx, ev);
    if (list.includes('slowmo')) {
      this.slowKind = ev.kind === 'bounce' ? 'bounce' : 'launch';
      for (const cb of this.cueListeners) cb({ phase: 'start', kind: this.slowKind, ev });
    } else if (this.slowKind !== null && list.includes('slowmo-end')) {
      const kind = this.slowKind;
      this.slowKind = null;
      for (const cb of this.cueListeners) cb({ phase: 'end', kind, ev });
    }
  }

  /** Dispatch every event the source has not handed out yet. Returns how many. */
  pump(src: EventSource): number {
    let n = 0;
    for (let ev = src.nextEvent(); ev !== null; ev = src.nextEvent()) {
      this.dispatch(ev);
      n++;
    }
    return n;
  }
}
