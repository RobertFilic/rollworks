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
  catch: ['catcher-swirl', 'squash', 'eyes-normal'],
  land: ['dust', 'squash', 'eyes-normal'],
  goal: ['confetti', 'squash', 'orbit', 'eyes-happy'],
  splash: ['splash', 'eyes-grumpy'],
  'hit-wall': ['bonk', 'shake', 'eyes-grumpy'],
  fell: ['dust', 'eyes-grumpy'],
  stuck: ['eyes-grumpy'],
  timeout: ['eyes-grumpy'],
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

export class EventFx {
  private liftId: string | null = null;
  private liftEvent: SimEvent | null = null;

  constructor(private readonly sink: FxSink) {}

  /** Forget run state (call when a run starts or is cancelled). */
  reset(): void {
    this.liftId = null;
    this.liftEvent = null;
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
    for (const fx of fxFor(ev)) this.sink(fx, ev);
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
