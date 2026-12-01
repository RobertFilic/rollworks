import { beforeEach, describe, expect, it } from 'vitest';
import type { Placement, TrayPieceType } from '../src/core/types';
import { LEVELS } from '../src/levels';
import type { Tool } from '../src/build/buildState';
import {
  hasTutorial,
  isCorrect,
  markTutorialSeen,
  MissTracker,
  pickHint,
  planFor,
  resetTutorialMemory,
  rotMatches,
  tutorialSeen,
  TutorialMachine,
  type BuildView,
  type TutorialStorage,
} from '../src/ui/tutorialLogic';

const level = (id: string) => LEVELS.find((l) => l.id === id)!;
const put = (id: string, type: TrayPieceType, q: number, r: number, rot: Placement['rot']): Placement => ({ id, type, q, r, level: 0, rot });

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

describe('tutorial plans', () => {
  it('exists for w1-01..03 only', () => {
    expect(['w1-01', 'w1-02', 'w1-03'].every(hasTutorial)).toBe(true);
    expect(hasTutorial('w1-04')).toBe(false);
    expect(hasTutorial('w2-02')).toBe(false);
    for (const id of ['w1-01', 'w1-02', 'w1-03']) expect(planFor(id, level(id).solution)).not.toBeNull();
    expect(planFor('w2-02', level('w2-02').solution)).toBeNull();
  });

  it('guides every piece in w1-01 and only the first in w1-02 and w1-03', () => {
    expect(planFor('w1-01', level('w1-01').solution)!.guided).toHaveLength(level('w1-01').solution.length);
    expect(planFor('w1-02', level('w1-02').solution)!.guided).toEqual([level('w1-02').solution[0]]);
    expect(planFor('w1-03', level('w1-03').solution)!.guided).toHaveLength(1);
  });

  it('a straight is the same turned half way round, a curve is not', () => {
    expect(rotMatches('straight', 0, 3)).toBe(true);
    expect(rotMatches('straight', 0, 2)).toBe(false);
    expect(rotMatches('curve', 0, 3)).toBe(false);
  });
});

describe('step machine, w1-01', () => {
  const sol = level('w1-01').solution; // one straight
  const target = sol[0]!;

  it('tool -> place -> play, following what the child does', () => {
    const m = new TutorialMachine(planFor('w1-01', sol)!);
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
    const m = new TutorialMachine(planFor('w1-01', sol)!);
    const turned = put('p1', 'straight', target.q, target.r, ((target.rot + 1) % 6) as Placement['rot']);
    const step = m.update(view({ tool: 'straight', placed: [turned], activeId: 'p1' }));
    expect(step).toMatchObject({ kind: 'turn', taps: 2, active: true });
    const again = put('p1', 'straight', target.q, target.r, ((target.rot + 2) % 6) as Placement['rot']);
    expect(m.update(view({ tool: 'straight', placed: [again], activeId: 'p1' }))).toMatchObject({ kind: 'turn', taps: 1 });
    const done = put('p1', 'straight', target.q, target.r, target.rot);
    expect(m.update(view({ tool: 'straight', placed: [done], activeId: 'p1' })).kind).toBe('play');
  });

  it('points at Reset when the tray has none left to place', () => {
    const m = new TutorialMachine(planFor('w1-01', sol)!);
    const wrong = [put('a', 'straight', 2, 0, 0), put('b', 'straight', -2, 0, 0)];
    expect(m.update(view({ tool: 'straight', placed: wrong, remaining: () => 0 })).kind).toBe('reset');
  });

  it('can be skipped', () => {
    const m = new TutorialMachine(planFor('w1-01', sol)!);
    m.skip();
    expect(m.update(view({ tool: 'erase' })).kind).toBe('done');
  });
});

describe('step machine, w1-02', () => {
  const sol = level('w1-02').solution; // curve, then straight
  const [curve, straight] = sol as [Placement, Placement];

  it('walks through the first piece only, then lets them try', () => {
    const m = new TutorialMachine(planFor('w1-02', sol)!);
    // The tray opens on Straight; the guide wants the Curve first.
    expect(m.update(view({ tool: 'straight' }))).toMatchObject({ kind: 'tool', type: 'curve' });
    expect(m.update(view({ tool: 'curve' }))).toMatchObject({ kind: 'place', type: 'curve' });
    const c = put('c', 'curve', curve.q, curve.r, curve.rot);
    // The curve is right and the level isn't finished: the hand leaves them to it.
    expect(m.update(view({ tool: 'curve', placed: [c], activeId: 'c' })).kind).toBe('done');
    expect(m.finished).toBe(true);
  });

  it('points at Play once the whole level happens to be built, if still going', () => {
    const m = new TutorialMachine(planFor('w1-02', sol)!);
    const c = put('c', 'curve', curve.q, curve.r, curve.rot);
    const s = put('s', 'straight', straight.q, straight.r, straight.rot);
    expect(m.update(view({ tool: 'straight', placed: [c, s] })).kind).toBe('play');
  });

  it('treats a rotated curve as not yet right', () => {
    const m = new TutorialMachine(planFor('w1-02', sol)!);
    const c = put('c', 'curve', curve.q, curve.r, ((curve.rot + 3) % 6) as Placement['rot']);
    expect(m.update(view({ tool: 'curve', placed: [c], activeId: 'c' }))).toMatchObject({ kind: 'turn', taps: 3 });
  });
});

describe('remembered per device', () => {
  it('remembers a seen tutorial, per level', () => {
    const store = memStore();
    expect(tutorialSeen('w1-01', store)).toBe(false);
    markTutorialSeen('w1-01', store);
    expect(tutorialSeen('w1-01', store)).toBe(true);
    expect(tutorialSeen('w1-02', store)).toBe(false);
    markTutorialSeen('w1-02', store);
    expect(tutorialSeen('w1-01', store)).toBe(true);
  });

  it('survives blocked storage (this visit only) without throwing', () => {
    expect(tutorialSeen('w1-01', blocked)).toBe(false);
    expect(() => markTutorialSeen('w1-01', blocked)).not.toThrow();
    expect(tutorialSeen('w1-01', blocked)).toBe(true);
    expect(tutorialSeen('w1-03', blocked)).toBe(false);
    expect(tutorialSeen('w1-01', null)).toBe(true);
  });

  it('ignores corrupt stored data', () => {
    const store: TutorialStorage = { getItem: () => '{nope', setItem: () => undefined };
    expect(tutorialSeen('w1-01', store)).toBe(false);
  });
});

describe('hints after misses', () => {
  const sol = level('w2-02').solution;

  it('needs two misses in a row, and a win or a new level starts over', () => {
    const t = new MissTracker();
    expect(t.needsHelp).toBe(false);
    t.miss();
    expect(t.needsHelp).toBe(false);
    t.miss();
    expect(t.needsHelp).toBe(true);
    t.reset();
    expect(t.needsHelp).toBe(false);
  });

  it('on an empty board, returns one solution piece', () => {
    const h = pickHint(sol, [])!;
    expect(sol).toContain(h.target);
    expect(h.need).toBe('place');
  });

  it('never returns a piece that is already right', () => {
    let placed: Placement[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < sol.length; i++) {
      const h = pickHint(sol, placed)!;
      expect(h).not.toBeNull();
      expect(isCorrect(h.target, placed)).toBe(false);
      expect(seen.has(h.target.id)).toBe(false);
      seen.add(h.target.id);
      placed = [...placed, { ...h.target }];
    }
    expect(pickHint(sol, placed)).toBeNull();
  });

  it('asks for a turn when the kind and tile are right but the rotation is not, and prefers that', () => {
    const first = sol[0]!;
    const crooked = { ...first, rot: ((first.rot + 1) % 6) as Placement['rot'] };
    expect(rotMatches(first.type, first.rot, crooked.rot)).toBe(false);
    const h = pickHint(sol, [crooked])!;
    expect(h.target.id).toBe(first.id);
    expect(h.need).toBe('turn');
    expect(h.taps).toBeGreaterThan(0);
  });

  it('gives nothing in Free build (no solution)', () => {
    expect(pickHint(null, [])).toBeNull();
    expect(pickHint(undefined, [put('a', 'straight', 0, 0, 0)])).toBeNull();
  });
});
