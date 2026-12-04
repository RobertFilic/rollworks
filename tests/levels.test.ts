import { describe, expect, it } from 'vitest';
import { LEVELS, WORLDS, bellTopLevels, hintFor, levelLayout, starsFor } from '../src/levels';
import { simulate } from '../src/track/sim';
import { Board } from '../src/track/board';
import { pieceDef } from '../src/track/pieces';
import { hexDistance, hexesInRadius, worldToHex } from '../src/core/hex';
import type { Layout, LevelFile, Placement, Rot, TrayPieceType } from '../src/core/types';

type Run = ReturnType<typeof simulate>;

const run = (level: LevelFile, placed: readonly Placement[]): Run => simulate(levelLayout(level, placed), { radius: level.radius });
const byId = (id: string) => LEVELS.find((l) => l.id === id)!;
const P = (id: string, type: Placement['type'], q: number, r: number, level: number, rot: Rot): Placement => ({ id, type, q, r, level, rot });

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

// ---------------------------------------------------------------------------
// Short-layout search: "is there a layout of at most k tray pieces that wins?"
//
// Exhaustive, but pruned by one sound fact: the marble only reacts to a piece it touches, so in
// any winning layout some piece changes the run of the layout without it. We add pieces one at a
// time, each of which must change the run so far, and only where the marble can reach: within one
// hex of its path after it first leaves a connected track (or, if it never does, of its whole
// path). A run that is unchanged by a piece is never recursed into. This is the same search the
// level designers used offline (scratch scripts, depth up to par - 1) to prove pars minimal.
// ---------------------------------------------------------------------------

const fingerprint = (r: Run) =>
  `${r.outcome}/${r.ticks}/` +
  r.trail
    .filter((_, i) => i % 9 === 0)
    .map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`)
    .join(';');

function reachableHexes(level: LevelFile, r: Run): Set<string> {
  const exit = r.events.find((e) => e.kind === 'take-off' || e.kind === 'launch' || e.kind === 'bounce');
  const from = exit ? Math.max(0, exit.tick - 30) : 0;
  const seen = new Map<string, { q: number; r: number }>();
  const note = (x: number, z: number) => {
    const h = worldToHex(x, z);
    seen.set(`${h.q},${h.r}`, h);
  };
  for (let i = from; i < r.trail.length; i += 5) note(r.trail[i]!.x, r.trail[i]!.z);
  const last = r.trail[r.trail.length - 1];
  if (last) note(last.x, last.z);
  const out = new Set<string>();
  for (const c of hexesInRadius(level.radius)) {
    for (const h of seen.values()) if (hexDistance(h, c) <= 1) out.add(`${c.q},${c.r}`);
  }
  return out;
}

function placementsAt(level: LevelFile, placed: readonly Placement[], hexes: Set<string>): Placement[] {
  const board = new Board(levelLayout(level, placed), level.radius);
  const used: Record<string, number> = {};
  for (const p of placed) used[p.type] = (used[p.type] ?? 0) + 1;
  const out: Placement[] = [];
  for (const h of hexesInRadius(level.radius)) {
    if (!hexes.has(`${h.q},${h.r}`)) continue;
    for (const type of Object.keys(level.tray) as TrayPieceType[]) {
      if ((used[type] ?? 0) >= (level.tray[type] ?? 0)) continue;
      const lvl = board.firstFreeLevel(h, pieceDef(type).height);
      if (lvl < 0) continue;
      for (let rot = 0; rot < (type === 'straight' ? 3 : 6); rot++) {
        const p: Placement = { id: `probe${placed.length}`, type, q: h.q, r: h.r, level: lvl, rot: rot as Rot };
        if (board.canPlace(p) === null) out.push(p);
      }
    }
  }
  return out;
}

/** A layout of at most `k` tray pieces that reaches the goal (with the tune), or null. */
function shortLayout(level: LevelFile, k: number, placed: Placement[] = [], base: Run = run(level, [])): Placement[] | null {
  const before = fingerprint(base);
  for (const p of placementsAt(level, placed, reachableHexes(level, base))) {
    const next = [...placed, p];
    const r = run(level, next);
    if (fingerprint(r) === before) continue;
    if (r.outcome === 'goal') return next;
    if (next.length < k) {
      const deeper = shortLayout(level, k, next, r);
      if (deeper) return deeper;
    }
  }
  return null;
}

/** What the player would get by tapping these pieces in this order: each lands on the lowest free level of its hex. */
function retapped(level: LevelFile, pieces: readonly Placement[]): Placement[] {
  const placed: Placement[] = [];
  for (const p of pieces) {
    const board = new Board(levelLayout(level, placed), level.radius);
    placed.push({ ...p, level: board.firstFreeLevel(p, pieceDef(p.type).height) });
  }
  return placed;
}

const CHAPTERS = {
  intro: LEVELS.filter((l) => l.world === 0),
  ground: LEVELS.filter((l) => l.world === 1),
  flight: LEVELS.filter((l) => l.world === 2),
  resonance: LEVELS.filter((l) => l.world === 3),
};

describe('chapters', () => {
  it('has the intro, Ground, Flight and Resonance chapters in order', () => {
    expect(WORLDS.map((w) => w.id)).toEqual([0, 1, 2, 3]);
    expect(WORLDS.map((w) => w.name.en)).toEqual(['Intro', 'Ground', 'Flight', 'Resonance']);
    expect(WORLDS.map((w) => w.name.sl)).toEqual(['Uvod', 'Tla', 'Let', 'Resonanca']);
    expect(CHAPTERS.intro.map((l) => l.id)).toEqual(['w0-01', 'w0-02', 'w0-03']);
    expect(CHAPTERS.ground).toHaveLength(10);
    expect(CHAPTERS.flight).toHaveLength(9);
    expect(CHAPTERS.resonance).toHaveLength(8);
    expect(LEVELS.length).toBe(30);
    // Sorted by chapter, then order; ids spell chapter and order.
    const keys = LEVELS.map((l) => l.world * 100 + l.order);
    expect(keys).toEqual([...keys].sort((a, b) => a - b));
    for (const l of LEVELS) expect(l.id).toBe(`w${l.world}-${String(l.order).padStart(2, '0')}`);
    for (const w of WORLDS) {
      const ids = LEVELS.filter((l) => l.world === w.id).map((l) => l.order);
      expect(ids).toEqual(ids.map((_, i) => i + 1));
    }
  });

  it('names are calm, in English and Slovenian, and unique', () => {
    const seen = new Set<string>();
    for (const l of LEVELS) {
      for (const text of [l.name.en, l.name.sl]) {
        expect(text.length, l.id).toBeGreaterThan(0);
        expect(text, l.id).not.toMatch(/[!?]/);
      }
      expect(seen.has(l.name.en), l.name.en).toBe(false);
      seen.add(l.name.en);
    }
  });

  it('is a real ramp: pars stay in each chapter\'s band and never drop within a chapter', () => {
    for (const l of CHAPTERS.intro) expect(l.par, l.id).toBeLessThanOrEqual(3);
    for (const l of CHAPTERS.ground) {
      expect(l.par, l.id).toBeGreaterThanOrEqual(4);
      expect(l.par, l.id).toBeLessThanOrEqual(9);
    }
    for (const l of CHAPTERS.flight) {
      expect(l.par, l.id).toBeGreaterThanOrEqual(5);
      expect(l.par, l.id).toBeLessThanOrEqual(11);
    }
    for (const l of CHAPTERS.resonance) {
      expect(l.par, l.id).toBeGreaterThanOrEqual(5);
      expect(l.par, l.id).toBeLessThanOrEqual(12);
    }
    for (const chapter of Object.values(CHAPTERS)) {
      const pars = chapter.map((l) => l.par);
      expect(pars, chapter[0]!.id).toEqual([...pars].sort((a, b) => a - b));
    }
    // The last level of the game is the hardest.
    expect(Math.max(...LEVELS.map((l) => l.par))).toBe(CHAPTERS.resonance.at(-1)!.par);
    expect(CHAPTERS.resonance.at(-1)!.par).toBeGreaterThanOrEqual(10);
    expect(CHAPTERS.flight.at(-1)!.par).toBeGreaterThanOrEqual(8);
  });

  it('introduces the machines in order: ground pieces, then cannons, catchers and trampolines, then bells', () => {
    const types = (ls: LevelFile[]) => new Set(ls.flatMap((l) => l.solution.map((p) => p.type)));
    for (const t of ['straight', 'curve', 'drop', 'lift']) expect(types(CHAPTERS.ground).has(t as never), t).toBe(true);
    for (const t of ['cannon', 'catcher', 'trampoline', 'lift']) expect(types(CHAPTERS.flight).has(t as never), t).toBe(true);
    expect(types(CHAPTERS.ground).has('cannon')).toBe(false);
    expect(CHAPTERS.flight.some((l) => l.bells)).toBe(false);
    expect(CHAPTERS.ground.some((l) => l.bells)).toBe(false);
    const kinds = new Set(LEVELS.flatMap((l) => (l.terrain ?? []).map((t) => t.kind)));
    expect([...kinds].sort()).toEqual(['rock', 'void', 'water']);
    expect(LEVELS.some((l) => l.terrain?.some((t) => t.style === 'wall'))).toBe(true);
  });

  it('the intro is wordless and quick: at most two piece types, nothing to decide', () => {
    for (const l of CHAPTERS.intro) {
      expect(Object.keys(l.tray).length, l.id).toBeLessThanOrEqual(2);
      expect(l.par, l.id).toBeLessThanOrEqual(3);
    }
  });
});

describe('levels', () => {
  for (const level of LEVELS) {
    describe(level.id, () => {
      it('fixed + solution reaches the goal (with the tune, when there is one)', () => {
        const r = run(level, level.solution);
        expect(r.outcome).toBe('goal');
        expect(r.missReason).toBeNull();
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
        const max = level.world === 0 ? 2 : level.world === 1 ? 4 : 6;
        expect(Object.keys(level.tray).length).toBeLessThanOrEqual(max);
      });

      it('is not solved by the fixed pieces alone', () => {
        const r = run(level, []);
        expect(r.outcome).not.toBe('goal');
      });

      it('has no one-piece shortcut', () => {
        if (level.par < 2) return;
        const winners = singlePlacements(level).filter((p) => run(level, [p]).outcome === 'goal');
        expect(winners).toEqual([]);
      });

      it('has no two-piece shortcut (par 4 and up)', () => {
        if (level.par < 4) return;
        expect(shortLayout(level, 2)).toBeNull();
      }, 60_000);

      it('needs every solution piece (taking any one away and re-tapping the rest fails)', () => {
        for (let i = 0; i < level.solution.length; i++) {
          const rest = retapped(level, level.solution.filter((_, j) => j !== i));
          expect(run(level, rest).outcome, `without ${level.solution[i]!.id}`).not.toBe('goal');
        }
      });

      it('replaying the solution twice gives the identical run', () => {
        const a = run(level, level.solution);
        const b = run(level, level.solution);
        expect(b.ticks).toBe(a.ticks);
        expect(b.trail).toEqual(a.trail);
      });

      it('builds nothing on water or in a gap', () => {
        const bad = new Set((level.terrain ?? []).filter((t) => t.kind !== 'rock').map((t) => `${t.q},${t.r}`));
        for (const p of [...level.fixed, ...level.solution]) expect(bad.has(`${p.q},${p.r}`), p.id).toBe(false);
      });
    });
  }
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

describe('puzzles really need their idea', () => {
  it('w1-01: the pond blocks the straight line, so the track must wind round it', () => {
    const l = byId('w1-01');
    expect(l.terrain!.every((t) => t.kind === 'water')).toBe(true);
    expect(l.solution.filter((p) => p.type === 'curve').length).toBeGreaterThanOrEqual(3);
  });

  it('w1-02: the ridge is crossed by a lift, and the marble comes down onto track beyond it', () => {
    const l = byId('w1-02');
    expect(l.solution.some((p) => p.type === 'lift')).toBe(true);
    const r = run(l, l.solution);
    expect(r.events.some((e) => e.kind === 'land')).toBe(true);
  });

  it('w1-05: the wall is too tall to jump — a cannon-style shot is not even on offer, two lifts climb it', () => {
    const l = byId('w1-05');
    expect(l.solution.filter((p) => p.type === 'lift')).toHaveLength(2);
    expect(Math.max(...l.terrain!.map((t) => t.height ?? 0))).toBeGreaterThanOrEqual(4);
  });

  it('w1-06: the lift comes out at the second level, so a platform has to be built under the next piece', () => {
    const l = byId('w1-06');
    const stacked = l.solution.filter((p) => p.level > 0 && !l.terrain!.some((t) => t.kind === 'rock' && t.q === p.q && t.r === p.r && (t.height ?? 0) >= p.level));
    expect(stacked.length).toBeGreaterThanOrEqual(1);
  });

  it('w2-01: without the catcher the marble flies over the pond and lands on the ground beyond it', () => {
    const l = byId('w2-01');
    const r = run(l, l.solution.filter((p) => p.type !== 'catcher'));
    expect(r.outcome).toBe('miss');
    expect(r.missReason).toBe('fell-off');
  });

  it('w2-02: the chasm is crossed in the air — without the cannon the marble falls', () => {
    const l = byId('w2-02');
    const r = run(l, l.solution.filter((p) => p.type !== 'cannon'));
    expect(r.outcome).toBe('miss');
  });

  it('w2-03: the pad is what carries the marble over the gap', () => {
    const l = byId('w2-03');
    const r = run(l, l.solution.filter((p) => p.type !== 'trampoline'));
    expect(r.outcome).toBe('miss');
  });

  it('w2-04: the straight-ahead lane hits a tall part of the wall, the low lane is clear', () => {
    const l = byId('w2-04');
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

  it('w2-05: a cannon on the ground cannot clear the tall wall; the lift raises it', () => {
    const l = byId('w2-05');
    expect(l.solution.some((p) => p.type === 'lift')).toBe(true);
    const cannon = l.solution.find((p) => p.type === 'cannon')!;
    expect(cannon.level).toBeGreaterThanOrEqual(2);
    // Without the lift the marble never reaches the cannon.
    expect(run(l, l.solution.filter((p) => p.type !== 'lift')).outcome).not.toBe('goal');
  });

  it('w2-08: a relay of lift, cannon, catcher and trampoline', () => {
    const l = byId('w2-08');
    const kinds = new Set(l.solution.map((p) => p.type));
    for (const t of ['lift', 'cannon', 'catcher', 'trampoline']) expect(kinds.has(t as never), t).toBe(true);
    const events = run(l, l.solution).events.map((e) => e.kind);
    for (const k of ['launch', 'catch', 'bounce'] as const) expect(events.includes(k), k).toBe(true);
  });

  it('w2-09: the finale chains two cannon hops, a lift and a bounce', () => {
    const l = byId('w2-09');
    expect(l.par).toBeGreaterThanOrEqual(8);
    const events = run(l, l.solution).events.map((e) => e.kind);
    expect(events.filter((k) => k === 'launch')).toHaveLength(2);
    expect(events.includes('bounce')).toBe(true);
    expect(l.solution.some((p) => p.type === 'lift')).toBe(true);
  });
});

describe('Resonance', () => {
  const bellRings = (level: LevelFile, placed: readonly Placement[]) => run(level, placed).events.filter((e) => e.kind === 'bell');

  it('every level has bells and a tune, and the notes fit the scale', () => {
    expect(CHAPTERS.resonance).toHaveLength(8);
    for (const l of CHAPTERS.resonance) {
      expect(l.bells!.length, l.id).toBeGreaterThanOrEqual(2);
      expect(l.melody!.length, l.id).toBeGreaterThanOrEqual(2);
      expect(Math.max(...l.bells!.map((b) => b.note)), l.id).toBeLessThanOrEqual(7);
      expect(Math.min(...l.bells!.map((b) => b.note)), l.id).toBeGreaterThanOrEqual(0);
    }
    expect(Math.max(...CHAPTERS.resonance.map((l) => l.bells!.length))).toBeGreaterThanOrEqual(6);
  });

  for (const level of CHAPTERS.resonance) {
    describe(level.id, () => {
      it('bells sit on the board, one per hex, and the tune points at real bells', () => {
        const seen = new Set<string>();
        for (const b of level.bells!) {
          expect(hexesInRadius(level.radius).some((h) => h.q === b.q && h.r === b.r)).toBe(true);
          const k = `${b.q},${b.r}`;
          expect(seen.has(k), k).toBe(false);
          seen.add(k);
        }
        for (const i of level.melody!) expect(level.bells![i]).toBeDefined();
      });

      it("the solution's bell rings, in order, contain the melody", () => {
        const rings = bellRings(level, level.solution).map((e) => e.bell!.index);
        let at = 0;
        for (const i of rings) if (i === level.melody![at]) at++;
        expect(at).toBe(level.melody!.length);
      });

      it('the fixed pieces do not reach the goal with the tune', () => {
        const r = run(level, []);
        expect(r.outcome === 'goal' && r.missReason === null).toBe(false);
      });

      it('bells hang above everything that can stand on their hex', () => {
        const tops = bellTopLevels(level);
        expect(tops).toHaveLength(level.bells!.length);
        level.bells!.forEach((b, i) => {
          for (const p of [...level.fixed, ...level.solution]) {
            if (p.q === b.q && p.r === b.r) expect(tops[i], `${p.id}`).toBeGreaterThanOrEqual(p.level + pieceDef(p.type).height);
          }
        });
      });
    });
  }

  it('w3-01: the short, obvious route rings the bells in the wrong order and ends in a gentle melody miss', () => {
    const l = byId('w3-01');
    expect(l.melody).toEqual([0, 1]);
    // Five curves hugging the bells: past the second bell, then the first. It reaches the goal but not the tune.
    const wrong = [
      P('w1', 'curve', -2, 0, 0, 2),
      P('w2', 'curve', -2, 1, 0, 5),
      P('w3', 'curve', -1, 1, 0, 4),
      P('w4', 'curve', 0, 0, 0, 1),
      P('w5', 'curve', 1, 0, 0, 2),
    ];
    const r = run(l, wrong);
    expect(r.events.filter((e) => e.kind === 'bell').map((e) => e.bell!.index)).toEqual([1, 0]);
    expect(r.outcome).toBe('miss');
    expect(r.missReason).toBe('melody');
    expect(r.events.some((e) => e.kind === 'wrong-tune')).toBe(true);
    // The long way round plays them in the right order.
    const right = run(l, l.solution);
    expect(right.outcome).toBe('goal');
    expect(right.events.filter((e) => e.kind === 'bell').map((e) => e.bell!.index)).toEqual([0, 1]);
  });

  it('w3-02: the bounce rings a bell in mid-air', () => {
    const l = byId('w3-02');
    const r = run(l, l.solution);
    const bounce = r.events.find((e) => e.kind === 'bounce')!;
    const catchEv = r.events.find((e) => e.kind === 'catch')!;
    const rings = r.events.filter((e) => e.kind === 'bell');
    expect(rings.some((e) => e.tick > bounce.tick && e.tick < catchEv.tick)).toBe(true);
  });

  it('w3-03: five bells play the start of "Mary Had a Little Lamb" (E D C D E on a pentatonic scale)', () => {
    const l = byId('w3-03');
    expect(l.bells).toHaveLength(5);
    expect(l.melody).toEqual([0, 1, 2, 3, 4]);
    expect(l.melody!.map((i) => l.bells![i]!.note)).toEqual([2, 1, 0, 1, 2]);
    expect(bellRings(l, l.solution).map((e) => e.bell!.note)).toEqual([2, 1, 0, 1, 2]);
  });

  it('w3-04: climbs with two lifts: the notes rise with the track', () => {
    const l = byId('w3-04');
    const rings = bellRings(l, l.solution);
    expect(rings.map((e) => e.bell!.note)).toEqual([0, 1, 2, 3, 4, 5]);
    const heights = rings.map((e) => e.pos.y);
    for (let i = 1; i < heights.length; i++) expect(heights[i]!).toBeGreaterThanOrEqual(heights[i - 1]!);
    expect(heights[5]! - heights[0]!).toBeGreaterThan(1.5);
    expect(l.solution.filter((p) => p.type === 'lift')).toHaveLength(2);
  });

  it('w3-05: two of the bells ring while the marble is in the air, in each of the two hops', () => {
    const l = byId('w3-05');
    const r = run(l, l.solution);
    const launches = r.events.filter((e) => e.kind === 'launch');
    const catches = r.events.filter((e) => e.kind === 'catch');
    expect(launches).toHaveLength(2);
    const rings = r.events.filter((e) => e.kind === 'bell');
    for (let hop = 0; hop < 2; hop++) {
      const inAir = rings.filter((e) => e.tick > launches[hop]!.tick && e.tick < catches[hop]!.tick);
      expect(inAir.length, `hop ${hop}`).toBeGreaterThanOrEqual(2);
    }
    // Without a cannon the marble never leaves the first island.
    expect(run(l, l.solution.filter((p) => p.type !== 'cannon')).outcome).not.toBe('goal');
  });

  it('w3-07 and w3-08 are the big ones: lifts, cannons, catchers and a trampoline with a tune on top', () => {
    for (const id of ['w3-07', 'w3-08']) {
      const l = byId(id);
      const kinds = new Set(l.solution.map((p) => p.type));
      for (const t of ['lift', 'cannon', 'catcher', 'trampoline']) expect(kinds.has(t as never), `${id} ${t}`).toBe(true);
      expect(l.par).toBeGreaterThanOrEqual(8);
      expect(l.melody!.length).toBeGreaterThanOrEqual(4);
    }
  });
});

describe('stars', () => {
  const l = byId('w1-04');

  it('0 stars when the marble did not reach the goal', () => {
    expect(starsFor(l, false, 0)).toBe(0);
    expect(starsFor(l, false, l.par, true)).toBe(0);
  });

  it('1 star for solving it, 2 within par + 1, 3 for exactly par (the optimal solution)', () => {
    expect(starsFor(l, true, l.par + 2)).toBe(1);
    expect(starsFor(l, true, l.par + 5)).toBe(1);
    expect(starsFor(l, true, l.par + 1)).toBe(2);
    expect(starsFor(l, true, l.par)).toBe(3);
  });

  it('a used hint caps the result at 2 stars and never lowers 1 or 2', () => {
    expect(starsFor(l, true, l.par, true)).toBe(2);
    expect(starsFor(l, true, l.par + 1, true)).toBe(2);
    expect(starsFor(l, true, l.par + 2, true)).toBe(1);
    expect(starsFor(l, true, l.par, false)).toBe(3);
  });

  it('hint is optional (old call sites keep working)', () => {
    for (const lv of LEVELS) expect(starsFor(lv, true, lv.par)).toBe(3);
  });
});

describe('hintFor', () => {
  const l = byId('w1-04');
  const sol = l.solution;

  it('with nothing placed, returns a solution piece (a copy)', () => {
    const h = hintFor(l, [])!;
    expect(h).not.toBeNull();
    expect(sol.some((p) => p.id === h.id && p.type === h.type && p.q === h.q && p.r === h.r && p.level === h.level && p.rot === h.rot)).toBe(true);
    expect(h).not.toBe(sol.find((p) => p.id === h.id));
  });

  it('is null once every solution piece is right, and for any order of placement', () => {
    expect(hintFor(l, sol)).toBeNull();
    expect(hintFor(l, [...sol].reverse())).toBeNull();
    // Extra pieces elsewhere don't matter.
    expect(hintFor(l, [...sol, P('extra', 'curve', 3, -3, 0, 0)])).toBeNull();
  });

  it('never returns a piece that is already right', () => {
    let placed: Placement[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < sol.length; i++) {
      const h = hintFor(l, placed)!;
      expect(h).not.toBeNull();
      expect(seen.has(h.id), `repeated ${h.id}`).toBe(false);
      seen.add(h.id);
      placed = [...placed, h];
    }
    expect(hintFor(l, placed)).toBeNull();
    // The hinted pieces together are the solution: following hints solves the level.
    expect(run(l, placed).outcome).toBe('goal');
  });

  it('prefers a piece that only needs turning, then an empty hex', () => {
    const turned = sol.map((p, i) => (i === 2 ? { ...p, rot: ((p.rot + (p.type === 'straight' ? 1 : 2)) % 6) as Rot } : p));
    // Everything placed, but piece 3 is turned wrong: that is the hint.
    const h = hintFor(l, turned)!;
    expect(h.id).toBe(sol[2]!.id);
    expect(h.rot).toBe(sol[2]!.rot);
    // With the first piece missing and the third turned wrong, the turn comes first.
    const partial = turned.filter((_, i) => i !== 0);
    expect(hintFor(l, partial)!.id).toBe(sol[2]!.id);
    // Without any turned piece, the missing one is the hint.
    expect(hintFor(l, sol.slice(1))!.id).toBe(sol[0]!.id);
  });

  it('a straight turned half a circle counts as right', () => {
    const lv = LEVELS.find((x) => x.solution.some((p) => p.type === 'straight'))!;
    const s = lv.solution.find((p) => p.type === 'straight')!;
    const flipped = lv.solution.map((p) => (p.id === s.id ? { ...p, rot: ((p.rot + 3) % 6) as Rot } : p));
    expect(hintFor(lv, flipped)).toBeNull();
    const quarter = lv.solution.map((p) => (p.id === s.id ? { ...p, rot: ((p.rot + 1) % 6) as Rot } : p));
    expect(hintFor(lv, quarter)!.id).toBe(s.id);
  });

  it('a different piece on a solution hex does not count; a piece on another level does not either', () => {
    const target = sol[0]!;
    const wrongType = P('x', target.type === 'curve' ? 'straight' : 'curve', target.q, target.r, target.level, 0);
    const h = hintFor(l, [wrongType, ...sol.slice(1)])!;
    expect(h.id).toBe(target.id);
    const wrongLevel = { ...target, level: target.level + 1 };
    expect(hintFor(l, [wrongLevel, ...sol.slice(1)])!.id).toBe(target.id);
  });
});
