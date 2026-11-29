import { describe, expect, it } from 'vitest';
import { LEVELS, WORLDS, levelLayout, starsFor } from '../src/levels';
import { simulate } from '../src/track/sim';
import { Board } from '../src/track/board';
import { pieceDef } from '../src/track/pieces';
import { hexesInRadius } from '../src/core/hex';
import type { Layout, LevelFile, Placement, Rot, TrayPieceType } from '../src/core/types';

/** Every single tray-piece placement (all hexes x 6 rotations x tray types, stacked at the first free level). */
function singlePlacements(level: LevelFile): Placement[] {
  const board = new Board(levelLayout(level, []), level.radius);
  const out: Placement[] = [];
  for (const h of hexesInRadius(level.radius)) {
    for (const type of Object.keys(level.tray) as TrayPieceType[]) {
      const lvl = board.firstFreeLevel(h, pieceDef(type).height);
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
  it('has the world 1 and world 2 levels in order', () => {
    const w1 = ['w1-01', 'w1-02', 'w1-03', 'w1-04', 'w1-05', 'w1-06', 'w1-07', 'w1-08'];
    const w2 = Array.from({ length: 10 }, (_, i) => `w2-${String(i + 1).padStart(2, '0')}`);
    expect(LEVELS.map((l) => l.id)).toEqual([...w1, ...w2]);
    expect(WORLDS.map((w) => w.id)).toEqual([1, 2]);
    for (const l of LEVELS) expect(l.order).toBe(Number(l.id.slice(-2)));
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

      it('uses unique ids, only tray pieces, and a sane number of piece types', () => {
        const ids = [...level.fixed, ...level.solution].map((p) => p.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(level.fixed.find((p) => p.type === 'start')!.id).toBe('start');
        expect(level.fixed.find((p) => p.type === 'goal')!.id).toBe('goal');
        expect(Object.keys(level.tray).length).toBeLessThanOrEqual(level.world === 1 ? 3 : 6);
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
  // solution piece must sit exactly there given the terrain, the fixed pieces and the ones before it.
  for (const level of LEVELS) {
    it(`${level.id}: each solution piece lands where a tap would put it`, () => {
      const pieces: Placement[] = [...level.fixed];
      for (const p of level.solution) {
        const board = new Board({ pieces, terrain: level.terrain });
        const height = pieceDef(p.type).height;
        expect(board.firstFreeLevel(p, height), `${p.id} at (${p.q},${p.r})`).toBe(p.level);
        pieces.push(p);
      }
    });
  }

  // World 2 fixed pieces sit on real ground: a hill's top, grass, or on a fixed piece below.
  for (const level of LEVELS.filter((l) => l.world >= 2)) {
    it(`${level.id}: fixed pieces stand on the ground (no floating piece)`, () => {
      const pieces: Placement[] = [];
      for (const p of level.fixed) {
        const board = new Board({ pieces, terrain: level.terrain });
        expect(board.firstFreeLevel(p, pieceDef(p.type).height), `${p.id} at (${p.q},${p.r})`).toBe(p.level);
        pieces.push(p);
      }
    });
  }
});

describe('world 2', () => {
  const w2 = LEVELS.filter((l) => l.world === 2);

  it('uses every machine and every kind of terrain across the world', () => {
    const types = new Set(w2.flatMap((l) => l.solution.map((p) => p.type)));
    for (const t of ['straight', 'curve', 'drop', 'lift', 'cannon', 'catcher', 'trampoline']) expect(types.has(t as never)).toBe(true);
    const kinds = new Set(w2.flatMap((l) => (l.terrain ?? []).map((t) => t.kind)));
    expect([...kinds].sort()).toEqual(['rock', 'void', 'water']);
    expect(w2.some((l) => l.terrain?.some((t) => t.style === 'wall'))).toBe(true);
    expect(w2.filter((l) => l.solution.some((p) => p.type === 'trampoline')).length).toBeGreaterThanOrEqual(2);
  });

  it('gets harder: the finale has the biggest par and board', () => {
    const last = w2[w2.length - 1]!;
    expect(last.radius).toBe(4);
    expect(last.par).toBeGreaterThanOrEqual(8);
    expect(last.par).toBeLessThanOrEqual(12);
    expect(Math.max(...w2.map((l) => l.par))).toBe(last.par);
  });

  for (const level of w2) {
    it(`${level.id}: every solution piece is needed (taking any one away fails)`, () => {
      for (let i = 0; i < level.solution.length; i++) {
        const rest = level.solution.filter((_, j) => j !== i);
        const r = simulate(levelLayout(level, rest), { radius: level.radius });
        expect(r.outcome, `without ${level.solution[i]!.id}`).not.toBe('goal');
      }
    });

    it(`${level.id}: replaying the solution twice gives the identical run`, () => {
      const a = simulate(levelLayout(level, level.solution), { radius: level.radius });
      const b = simulate(levelLayout(level, level.solution), { radius: level.radius });
      expect(b.ticks).toBe(a.ticks);
      expect(b.trail).toEqual(a.trail);
    });

    it(`${level.id}: nothing is built on water or in a gap`, () => {
      const bad = new Set((level.terrain ?? []).filter((t) => t.kind !== 'rock').map((t) => `${t.q},${t.r}`));
      for (const p of [...level.fixed, ...level.solution]) expect(bad.has(`${p.q},${p.r}`), p.id).toBe(false);
    });
  }
});

describe('world 2 puzzles really need their idea', () => {
  const byId = (id: string) => LEVELS.find((l) => l.id === id)!;
  const P = (id: string, type: Placement['type'], q: number, r: number, level: number, rot: Rot): Placement => ({
    id,
    type,
    q,
    r,
    level,
    rot,
  });

  it('w2-02: without the catcher the marble flies over the pond and lands on the ground', () => {
    const l = byId('w2-02');
    const r = simulate(levelLayout(l, l.solution.filter((p) => p.type !== 'catcher')), { radius: l.radius });
    expect(r.outcome).toBe('miss');
    expect(r.missReason).toBe('fell-off');
  });

  it('w2-04: the wall is too tall to jump — a cannon on the ground crashes into it', () => {
    const l = byId('w2-04');
    // start -> straight -> cannon on the ground, aimed at the wall; the catcher would be on top of it.
    const tryJump = [P('j1', 'straight', -3, 3, 0, 0), P('j2', 'cannon', -2, 2, 0, 0), P('j3', 'catcher', 1, -1, 3, 0)];
    const r = simulate(levelLayout(l, tryJump), { radius: l.radius });
    expect(r.outcome).toBe('miss');
    // It never gets past the wall (which starts at x = -0.75).
    expect(r.final.pos.x).toBeLessThan(0);
  });

  it('w2-05: the straight-ahead lane hits a tall part of the wall, the low lane is clear', () => {
    const l = byId('w2-05');
    const lane = (cq: number, cr: number, kq: number, kr: number, sq: number, sr: number): Layout => ({
      terrain: l.terrain,
      pieces: [
        P('start', 'start', sq, sr, 0, 0),
        ...(sq + 1 === cq ? [] : [P('a', 'straight', sq + 1, sr - 1, 0, 0)]),
        P('d', 'cannon', cq, cr, 0, 0),
        P('e', 'catcher', kq, kr, 0, 0),
        P('goal', 'goal', kq + 1, kr - 1, 0, 0),
      ],
    });
    // Lane one hex down: the cannon at (-1,1) crashes into the 4-high wall tile at (1,-1).
    const wrong = simulate(lane(-1, 1, 2, -2, -3, 3), { radius: l.radius });
    expect(wrong.outcome).toBe('miss');
    expect(wrong.final.pos.x).toBeLessThan(2);
    // The low lane (-1,0) -> (2,-3) is clear.
    const right = simulate(lane(-1, 0, 2, -3, -3, 2), { radius: l.radius });
    expect(right.outcome).toBe('goal');
  });

  it('w2-06: the pad is what carries the marble over the gap', () => {
    const l = byId('w2-06');
    const r = simulate(levelLayout(l, l.solution.filter((p) => p.type !== 'trampoline')), { radius: l.radius });
    expect(r.outcome).toBe('miss');
  });
});
