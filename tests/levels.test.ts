import { describe, expect, it } from 'vitest';
import { LEVELS, levelLayout, starsFor } from '../src/levels';
import { simulate } from '../src/track/sim';
import { Board } from '../src/track/board';

describe('levels', () => {
  it('has the tutorial levels in order', () => {
    expect(LEVELS.map((l) => l.id)).toEqual(['w1-01', 'w1-02', 'w1-03']);
  });

  for (const level of LEVELS) {
    describe(level.id, () => {
      it('fixed + solution reaches the goal', () => {
        const r = simulate(levelLayout(level, level.solution), { radius: level.radius });
        expect(r.outcome).toBe('goal');
      });

      it('solution fits the tray and par equals its length', () => {
        const used: Record<string, number> = {};
        for (const p of level.solution) used[p.type] = (used[p.type] ?? 0) + 1;
        for (const [type, n] of Object.entries(used)) {
          expect(n).toBeLessThanOrEqual((level.tray as Record<string, number>)[type] ?? 0);
        }
        expect(level.solution.length).toBe(level.par);
      });

      it('has no board problems', () => {
        const board = new Board(levelLayout(level, level.solution), level.radius);
        expect([...board.problems()]).toEqual([]);
      });

      it('fixed has exactly one start and one goal', () => {
        expect(level.fixed.filter((p) => p.type === 'start')).toHaveLength(1);
        expect(level.fixed.filter((p) => p.type === 'goal')).toHaveLength(1);
        expect(level.name.en.length).toBeGreaterThan(0);
        expect(level.name.sl.length).toBeGreaterThan(0);
      });

      it('is not solved by the fixed pieces alone', () => {
        const r = simulate(levelLayout(level, []), { radius: level.radius });
        expect(r.outcome).not.toBe('goal');
      });
    });
  }

  it('starsFor follows par', () => {
    const l = LEVELS[0]!;
    expect(starsFor(l, false, 0)).toBe(0);
    expect(starsFor(l, true, l.par)).toBe(3);
    expect(starsFor(l, true, l.par + 1)).toBe(2);
    expect(starsFor(l, true, l.par + 2)).toBe(1);
  });
});
