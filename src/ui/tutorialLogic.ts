/**
 * Pure logic for "play without reading": which levels have a ghost-hand tutorial, the step
 * machine that follows what the child does, the miss counter, the hint picker and the
 * remembered-per-device flags. No DOM, no three.js: testable in node.
 */
import type { Placement, Rot, TrayPieceType } from '../core/types';
import type { Tool } from '../build/buildState';

/** Levels that teach with the ghost hand, and how many solution pieces it walks through (Infinity = all). */
const GUIDED: Readonly<Record<string, number>> = {
  'w1-01': Infinity,
  'w1-02': 1,
  'w1-03': 1,
};

export function hasTutorial(levelId: string): boolean {
  return levelId in GUIDED;
}

/** Turns of 60° after which a piece looks and behaves the same (a straight is the same upside down). */
export function rotPeriod(type: Placement['type']): number {
  return type === 'straight' ? 3 : 6;
}

export function rotMatches(type: Placement['type'], a: Rot, b: Rot): boolean {
  const n = rotPeriod(type);
  return (((a - b) % n) + n) % n === 0;
}

/** Taps on Turn needed to go from rotation `from` to rotation `to`. */
export function turnsNeeded(type: Placement['type'], from: Rot, to: Rot): number {
  const n = rotPeriod(type);
  return (((to - from) % n) + n) % n;
}

/** A placed piece that sits where the solution piece does (same kind and hex, any level). */
function sameSpot(a: Placement, b: Placement): boolean {
  return a.type === b.type && a.q === b.q && a.r === b.r;
}

/** True when `placed` has this solution piece right: kind, hex and rotation. */
export function isCorrect(target: Placement, placed: readonly Placement[]): boolean {
  return placed.some((p) => sameSpot(p, target) && rotMatches(p.type, p.rot, target.rot));
}

/** What the tutorial reads from the board. */
export interface BuildView {
  tool: Tool;
  placed: readonly Placement[];
  activeId: string | null;
  /** Pieces of a type still in the tray (Infinity when unlimited). */
  remaining(type: TrayPieceType): number;
  /** The child pressed Play. */
  played: boolean;
}

export type TutorialStep =
  /** Tap this tray button. */
  | { kind: 'tool'; type: TrayPieceType; target: Placement }
  /** Tap this tile (the right tool is selected). */
  | { kind: 'place'; type: TrayPieceType; target: Placement }
  /** The piece is there but turned wrong: press Turn `taps` times (or tap the piece when it isn't the active one). */
  | { kind: 'turn'; target: Placement; placed: Placement; taps: number; active: boolean }
  /** The tray has none left of the needed type: press Reset. */
  | { kind: 'reset'; type: TrayPieceType; target: Placement }
  | { kind: 'play' }
  | { kind: 'done' };

export interface TutorialPlan {
  levelId: string;
  /** The solution pieces the hand walks through, in order. */
  guided: readonly Placement[];
  /** The whole solution (Play is pointed at once all of it is right). */
  solution: readonly Placement[];
}

/** The plan for a level, or null when it has no tutorial. */
export function planFor(levelId: string, solution: readonly Placement[]): TutorialPlan | null {
  const n = GUIDED[levelId];
  if (n === undefined || solution.length === 0) return null;
  return { levelId, guided: solution.slice(0, Math.min(n, solution.length)), solution };
}

/** The step the child is on, derived from the board alone. */
export function computeStep(plan: TutorialPlan, view: BuildView): TutorialStep {
  if (view.played) return { kind: 'done' };
  for (const target of plan.guided) {
    const type = target.type as TrayPieceType;
    const here = view.placed.find((p) => sameSpot(p, target));
    if (!here) {
      if (view.remaining(type) <= 0) return { kind: 'reset', type, target };
      return view.tool === type ? { kind: 'place', type, target } : { kind: 'tool', type, target };
    }
    if (!rotMatches(type, here.rot, target.rot)) {
      return { kind: 'turn', target, placed: here, taps: turnsNeeded(type, here.rot, target.rot), active: view.activeId === here.id };
    }
  }
  // The guided part is done. If the whole level is built, press Play; otherwise they're on their own.
  return plan.solution.every((s) => isCorrect(s, view.placed)) ? { kind: 'play' } : { kind: 'done' };
}

/** Follows the child through a plan. Once finished (or skipped) it stays finished. */
export class TutorialMachine {
  private over = false;

  constructor(readonly plan: TutorialPlan) {}

  get finished(): boolean {
    return this.over;
  }

  skip(): void {
    this.over = true;
  }

  /** Feed the current board; returns the step to show. */
  update(view: BuildView): TutorialStep {
    if (this.over) return { kind: 'done' };
    const step = computeStep(this.plan, view);
    if (step.kind === 'done') this.over = true;
    return step;
  }
}

// ---- hints after repeated misses ----

export interface Hint {
  /** The solution piece to get right next. */
  target: Placement;
  /** 'place' = nothing there yet (or the wrong kind); 'turn' = right kind, wrong way round. */
  need: 'place' | 'turn';
  taps: number;
}

/**
 * ONE solution piece the child hasn't got right yet. Prefers a piece that only needs turning,
 * then an empty hex, then one whose hex holds something else. Null when everything is right,
 * or in Free build (no solution).
 */
export function pickHint(solution: readonly Placement[] | null | undefined, placed: readonly Placement[]): Hint | null {
  if (!solution) return null;
  let best: { rank: number; hint: Hint } | null = null;
  for (const target of solution) {
    if (isCorrect(target, placed)) continue;
    const same = placed.find((p) => sameSpot(p, target));
    const occupied = placed.some((p) => p.q === target.q && p.r === target.r);
    const rank = same ? 0 : occupied ? 2 : 1;
    if (best && best.rank <= rank) continue;
    best = {
      rank,
      hint: same ? { target, need: 'turn', taps: turnsNeeded(target.type, same.rot, target.rot) } : { target, need: 'place', taps: 0 },
    };
  }
  return best ? best.hint : null;
}

/** Counts misses in a row on one level; two in a row bring the 💡 button. */
export class MissTracker {
  static readonly THRESHOLD = 2;
  private n = 0;

  get misses(): number {
    return this.n;
  }

  get needsHelp(): boolean {
    return this.n >= MissTracker.THRESHOLD;
  }

  miss(): void {
    this.n++;
  }

  /** A win, or a new level. */
  reset(): void {
    this.n = 0;
  }
}

// ---- remembered per device ----

export interface TutorialStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const KEY = 'rollworks.tutorial';
/** Used when storage is blocked: remembered for this visit only. */
const memory = new Set<string>();

function defaultStorage(): TutorialStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function readSet(storage: TutorialStorage | null): Set<string> {
  const out = new Set<string>(memory);
  try {
    const raw = storage?.getItem(KEY);
    const data: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(data)) for (const v of data) if (typeof v === 'string') out.add(v);
  } catch {
    /* blocked or corrupt: only this visit's memory counts */
  }
  return out;
}

/** Has the child seen (or skipped) this level's tutorial on this device? */
export function tutorialSeen(levelId: string, storage: TutorialStorage | null = defaultStorage()): boolean {
  return readSet(storage).has(levelId);
}

export function markTutorialSeen(levelId: string, storage: TutorialStorage | null = defaultStorage()): void {
  memory.add(levelId);
  try {
    storage?.setItem(KEY, JSON.stringify([...readSet(storage)]));
  } catch {
    /* blocked: the in-memory flag still holds for this visit */
  }
}

/** Test hook: forget the in-memory flags. */
export function resetTutorialMemory(): void {
  memory.clear();
}
