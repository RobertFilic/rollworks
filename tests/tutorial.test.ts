import { beforeEach, describe, expect, it } from 'vitest';
import type { Placement, TrayPieceType } from '../src/core/types';
import { hintFor, LEVELS } from '../src/levels';
import type { Tool } from '../src/build/buildState';
import {
  hasTutorial,
  isCorrect,
  markTutorialSeen,
  MissTracker,
  describeHint,
  planFor,
  resetTutorialMemory,
  rotMatches,
  tutorialSeen,
  TutorialMachine,
  type BuildView,
  type GuideLevel,
  type TutorialStorage,
} from '../src/ui/tutorialLogic';

const put = (id: string, type: TrayPieceType, q: number, r: number, rot: Placement['rot']): Placement => ({ id, type, q, r, level: 0, rot });

/** Synthetic introduction levels (the real chapter-0 data is owned by the levels agent and may change). */
const intro1: GuideLevel = { id: 'w0-01', world: 0, order: 1, solution: [put('s1', 'straight', 1, 0, 1)] };
const intro2: GuideLevel = { id: 'w0-02', world: 0, order: 2, solution: [put('c1', 'curve', 1, 0, 2), put('s2', 'straight', 2, -1, 0)] };
const intro3: GuideLevel = { id: 'w0-03', world: 0, order: 3, solution: [put('c2', 'curve', 0, 1, 4), put('s3', 'straight', 1, 1, 1), put('c3', 'curve', 2, 1, 5)] };
const ground: GuideLevel = { id: 'w1-04', world: 1, order: 4, solution: [put('g1', 'straight', 1, 0, 0)] };
function view(p: Partial<BuildView> & { tool: Tool }): BuildView {
  return { placed: [], activeId: null, remaining: () => 5, played: false, ...p };
}

function memStore(): TutorialStorage {
  const data: Record<string, string> = {};
  return { getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v) };
}
const blocked: TutorialStorage = {
  getItem() {
    throw new Error('blocked');
  },
  setItem() {
    throw new Error('blocked');
  },
};

beforeEach(() => resetTutorialMemory());

describe('guide plans', () => {
  it('exist for the introduction chapter only (looked up by chapter, not by id)', () => {
    expect([intro1, intro2, intro3].every(hasTutorial)).toBe(true);
    expect(hasTutorial(ground)).toBe(false);
    expect(hasTutorial({ world: 2 })).toBe(false);
    expect(hasTutorial({ world: 3 })).toBe(false);
    for (const l of [intro1, intro2, intro3]) expect(planFor(l)).not.toBeNull();
    expect(planFor(ground)).toBeNull();
    // Whatever the ids become, a level in chapter 0 is guided and a real level from another chapter is not.
    const real = LEVELS.filter((l) => l.world === 0);
    for (const l of real) expect(planFor(l)).not.toBeNull();
    for (const l of LEVELS.filter((x) => x.world !== 0)) expect(planFor(l)).toBeNull();
  });

  it('guides every piece of the first level and only the first piece of the next ones', () => {
    expect(planFor(intro1)!.guided).toHaveLength(intro1.solution.length);
    expect(planFor(intro2)!.guided).toEqual([intro2.solution[0]]);
    expect(planFor(intro3)!.guided).toHaveLength(1);
  });

  it('a straight is the same turned half way round, a curve is not', () => {
    expect(rotMatches('straight', 0, 3)).toBe(true);
    expect(rotMatches('straight', 0, 2)).toBe(false);
    expect(rotMatches('curve', 0, 3)).toBe(false);
  });
});

describe('step machine, first introduction level', () => {
  const sol = intro1.solution; // one straight
  const target = sol[0]!;

  it('tool -> place -> play, following what the child does', () => {
    const m = new TutorialMachine(planFor(intro1)!);
    // Another tool is selected: point at the tray button.
    expect(m.update(view({ tool: 'erase' })).kind).toBe('tool');
    // Wrong things don't advance it.
    expect(m.update(view({ tool: 'erase' })).kind).toBe('tool');
    expect(m.update(view({ tool: 'straight' })).kind).toBe('place');
    // Placed on the wrong tile: it waits and points at the right tile again.
    const wrong = put('p1', 'straight', 2, 0, 0);
    const s = m.update(view({ tool: 'straight', placed: [wrong] }));
    expect(s.kind).toBe('place');
    // Placed on the target with the right rotation: Play.
    const right = put('p2', 'straight', target.q, target.r, target.rot);
    expect(m.update(view({ tool: 'straight', placed: [wrong, right], activeId: 'p2' })).kind).toBe('play');
    // Play pressed: finished, and stays finished.
    expect(m.update(view({ tool: 'straight', placed: [wrong, right], played: true })).kind).toBe('done');
    expect(m.finished).toBe(true);
    expect(m.update(view({ tool: 'erase' })).kind).toBe('done');
  });

  it('asks to turn a piece that sits right but points wrong, until it matches', () => {
    const m = new TutorialMachine(planFor(intro1)!);
    const turned = put('p1', 'straight', target.q, target.r, ((target.rot + 1) % 6) as Placement['rot']);
    const step = m.update(view({ tool: 'straight', placed: [turned], activeId: 'p1' }));
    expect(step).toMatchObject({ kind: 'turn', taps: 2, active: true });
    const again = put('p1', 'straight', target.q, target.r, ((target.rot + 2) % 6) as Placement['rot']);
    expect(m.update(view({ tool: 'straight', placed: [again], activeId: 'p1' }))).toMatchObject({ kind: 'turn', taps: 1 });
    const done = put('p1', 'straight', target.q, target.r, target.rot);
    expect(m.update(view({ tool: 'straight', placed: [done], activeId: 'p1' })).kind).toBe('play');
  });

  it('points at Reset when the tray has none left to place', () => {
    const m = new TutorialMachine(planFor(intro1)!);
    const wrong = [put('a', 'straight', 2, 0, 0), put('b', 'straight', -2, 0, 0)];
    expect(m.update(view({ tool: 'straight', placed: wrong, remaining: () => 0 })).kind).toBe('reset');
  });

  it('can be skipped', () => {
    const m = new TutorialMachine(planFor(intro1)!);
    m.skip();
    expect(m.update(view({ tool: 'erase' })).kind).toBe('done');
  });
});

describe('step machine, second introduction level', () => {
  const sol = intro2.solution; // curve, then straight
  const [curve, straight] = sol as [Placement, Placement];

  it('walks through the first piece only, then lets them try', () => {
    const m = new TutorialMachine(planFor(intro2)!);
    // The tray opens on Straight; the guide wants the Curve first.
    expect(m.update(view({ tool: 'straight' }))).toMatchObject({ kind: 'tool', type: 'curve' });
    expect(m.update(view({ tool: 'curve' }))).toMatchObject({ kind: 'place', type: 'curve' });
    const c = put('c', 'curve', curve.q, curve.r, curve.rot);
    // The curve is right and the level isn't finished: the hand leaves them to it.
    expect(m.update(view({ tool: 'curve', placed: [c], activeId: 'c' })).kind).toBe('done');
    expect(m.finished).toBe(true);
  });

  it('points at Play once the whole level happens to be built, if still going', () => {
    const m = new TutorialMachine(planFor(intro2)!);
    const c = put('c', 'curve', curve.q, curve.r, curve.rot);
    const s = put('s', 'straight', straight.q, straight.r, straight.rot);
    expect(m.update(view({ tool: 'straight', placed: [c, s] })).kind).toBe('play');
  });

  it('treats a rotated curve as not yet right', () => {
    const m = new TutorialMachine(planFor(intro2)!);
    const c = put('c', 'curve', curve.q, curve.r, ((curve.rot + 3) % 6) as Placement['rot']);
    expect(m.update(view({ tool: 'curve', placed: [c], activeId: 'c' }))).toMatchObject({ kind: 'turn', taps: 3 });
  });
});

describe('remembered per device', () => {
  it('remembers a seen tutorial, per level', () => {
    const store = memStore();
    expect(tutorialSeen('w0-01', store)).toBe(false);
    markTutorialSeen('w0-01', store);
    expect(tutorialSeen('w0-01', store)).toBe(true);
    expect(tutorialSeen('w0-02', store)).toBe(false);
    markTutorialSeen('w0-02', store);
    expect(tutorialSeen('w0-01', store)).toBe(true);
  });

  it('survives blocked storage (this visit only) without throwing', () => {
    expect(tutorialSeen('w0-01', blocked)).toBe(false);
    expect(() => markTutorialSeen('w0-01', blocked)).not.toThrow();
    expect(tutorialSeen('w0-01', blocked)).toBe(true);
    expect(tutorialSeen('w0-03', blocked)).toBe(false);
    expect(tutorialSeen('w0-01', null)).toBe(true);
  });

  it('ignores corrupt stored data', () => {
    const store: TutorialStorage = { getItem: () => '{nope', setItem: () => undefined };
    expect(tutorialSeen('w0-01', store)).toBe(false);
  });
});

describe('hints after misses', () => {
  it('the Hint is available from the first miss on, and a win or a new level starts over', () => {
    const t = new MissTracker();
    expect(t.needsHelp).toBe(false);
    t.miss();
    expect(t.needsHelp).toBe(true);
    t.miss();
    expect(t.needsHelp).toBe(true);
    t.reset();
    expect(t.needsHelp).toBe(false);
  });

  const level = LEVELS.find((l) => l.solution.length >= 2)!;
  const pick = (placed: Placement[]) => describeHint(hintFor(level, placed), placed);

  it('on an empty board, returns one solution piece', () => {
    const h = pick([])!;
    expect(level.solution.some((s) => s.id === h.target.id)).toBe(true);
    expect(h.need).toBe('place');
  });

  it('never returns a piece that is already right', () => {
    let placed: Placement[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < level.solution.length; i++) {
      const h = pick(placed)!;
      expect(h).not.toBeNull();
      expect(isCorrect(h.target, placed)).toBe(false);
      expect(seen.has(h.target.id)).toBe(false);
      seen.add(h.target.id);
      placed = [...placed, { ...h.target }];
    }
    expect(pick(placed)).toBeNull();
  });

  it('asks for a turn when the kind and tile are right but the rotation is not, and prefers that', () => {
    const first = level.solution.find((s) => s.type !== 'straight')!;
    const crooked = { ...first, rot: ((first.rot + 1) % 6) as Placement['rot'] };
    expect(rotMatches(first.type, first.rot, crooked.rot)).toBe(false);
    const h = pick([crooked])!;
    expect(h.target.id).toBe(first.id);
    expect(h.need).toBe('turn');
    expect(h.taps).toBeGreaterThan(0);
  });

  it('gives nothing without a target', () => {
    expect(describeHint(null, [])).toBeNull();
    expect(describeHint(undefined, [put('a', 'straight', 0, 0, 0)])).toBeNull();
  });
});
