import { describe, expect, it } from 'vitest';
import { LEVELS, levelLayout, starsFor } from '../src/levels';
import { simulate } from '../src/track/sim';
import { Board } from '../src/track/board';
import { pieceDef } from '../src/track/pieces';
import { hexesInRadius } from '../src/core/hex';
import type { LevelFile, Placement, Rot, TrayPieceType } from '../src/core/types';

/** Every single tray-piece placement (all hexes x 6 rotations x tray types, stacked at the first free level). */
function singlePlacements(level: LevelFile): Placement[] {
  const board = new Board(levelLayout(level, []), level.radius);
  const out: Placement[] = [];
  for (const h of hexesInRadius(level.radius)) {
    for (const type of Object.keys(level.tray) as TrayPieceType[]) {
      const lvl = board.firstFreeLevel(h, type === 'drop' ? 2 : 1);
      if (lvl < 0) continue;
      for (let rot = 0; rot < 6; rot++) {
        const p: Placement = { id: 'probe', type, q: h.q, r: h.r, level: lvl, rot: rot as Rot };
        if (board.canPlace(p) === null) out.push(p);
      }
    }
  }
  return out;
}

describe('levels', () => {
  it('has the world 1 levels in order', () => {
    expect(LEVELS.map((l) => l.id)).toEqual(['w1-01', 'w1-02', 'w1-03', 'w1-04', 'w1-05', 'w1-06', 'w1-07', 'w1-08']);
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

      it('uses unique ids, only tray pieces, and at most 3 piece types', () => {
        const ids = [...level.fixed, ...level.solution].map((p) => p.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(level.fixed.find((p) => p.type === 'start')!.id).toBe('start');
        expect(level.fixed.find((p) => p.type === 'goal')!.id).toBe('goal');
        expect(Object.keys(level.tray).length).toBeLessThanOrEqual(3);
      });

      it('has no one-piece shortcut', () => {
        if (level.par < 2) return;
        const winners = singlePlacements(level).filter(
          (p) => simulate(levelLayout(level, [p]), { radius: level.radius }).outcome === 'goal',
        );
        expect(winners).toEqual([]);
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

describe('every level can be built by tapping', () => {
  // A tap always places a piece at the lowest free level on that hex, so every
  // solution piece must sit exactly there given the fixed pieces and the ones before it.
  for (const level of LEVELS) {
    it(`${level.id}: each solution piece lands where a tap would put it`, () => {
      const pieces: Placement[] = [...level.fixed];
      for (const p of level.solution) {
        const board = new Board({ pieces });
        const height = pieceDef(p.type).height;
        expect(board.firstFreeLevel(p, height), `${p.id} at (${p.q},${p.r})`).toBe(p.level);
        pieces.push(p);
      }
    });
  }
});
