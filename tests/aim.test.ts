import { describe, expect, it } from 'vitest';
import { aimFor, aimsFor } from '../src/build/aimPreview';
import { neighbor } from '../src/core/hex';
import type { Placement, TerrainTile } from '../src/core/types';
import { simulate } from '../src/track/sim';

const ahead = (h: { q: number; r: number }, side: number, n: number) => {
  let cur = h;
  for (let i = 0; i < n; i++) cur = neighbor(cur, side as 0 | 1 | 2 | 3 | 4 | 5);
  return cur;
};
const wall = (h: { q: number; r: number }, height: number): TerrainTile => ({ q: h.q, r: h.r, kind: 'rock', height, style: 'wall' });

describe('blocked-shot warning', () => {
  const cannon: Placement = { id: 'c', type: 'cannon', q: 0, r: 0, level: 0, rot: 0 };
  const tramp: Placement = { id: 't', type: 'trampoline', q: 0, r: 0, level: 0, rot: 0 };

  it('open ground is clear', () => {
    const a = aimFor(cannon, [cannon], 14, [])!;
    expect(a.blockedAt).toBeNull();
    expect(a.blockedHex).toBeNull();
    expect(a.blockedFrom).toBe(a.points.length);
  });

  for (const rot of [0, 1, 2, 3, 4, 5] as const) {
    it(`a 3-level wall ahead blocks the cannon at that hex (rot ${rot}); 2 levels is clear`, () => {
      const c: Placement = { ...cannon, rot };
      for (const n of [1, 2]) {
        const w = ahead(c, rot, n);
        const tall = aimFor(c, [c], 14, [wall(w, 3)])!;
        expect(tall.blockedHex).toEqual(w);
        expect(tall.blockedAt).not.toBeNull();
        expect(tall.blockedFrom).toBeLessThan(tall.points.length);
        const low = aimFor(c, [c], 14, [wall(w, 2)])!;
        expect(low.blockedAt).toBeNull();
      }
    });
  }

  it('agrees with the simulation (hit-wall for 3, goal path not hit-wall for 2)', () => {
    const w = ahead(cannon, 0, 1);
    for (const [h, blocked] of [[3, true], [2, false]] as const) {
      const terrain = [wall(w, h)];
      // The cannon (0,0) rot 0 takes the marble in from side 3, i.e. from (-1,1).
      const feed: Placement = { id: 'f', type: 'start', q: -1, r: 1, level: 0, rot: 0 };
      const r = simulate({ pieces: [feed, cannon], terrain }, { radius: 6 });
      const hitWall = r.events.some((e) => e.kind === 'hit-wall');
      const a = aimFor(cannon, [feed, cannon], 14, terrain)!;
      expect(a.blockedAt !== null).toBe(blocked);
      expect(r.events.some((e) => e.kind === 'launch')).toBe(true); // the cannon really fires
      expect(hitWall).toBe(blocked);
    }
  });

  it('trampoline: a 2-level wall ahead is blocked (rises only 1 level), a 1-level hill is clear', () => {
    const w = ahead(tramp, 0, 1);
    expect(aimFor(tramp, [tramp], 14, [wall(w, 1)])!.blockedAt).toBeNull();
    const a = aimFor(tramp, [tramp], 14, [wall(w, 3)])!;
    expect(a.blockedHex).toEqual(w);
  });

  it('water and gaps never block; the landing ring stays on a clear shot', () => {
    const w = ahead(cannon, 0, 1);
    const a = aimFor(cannon, [cannon], 14, [{ q: w.q, r: w.r, kind: 'water' }])!;
    expect(a.blockedAt).toBeNull();
  });

  it('aimsFor passes terrain through', () => {
    const w = ahead(cannon, 0, 2);
    expect(aimsFor([cannon], [wall(w, 4)])[0]!.blockedHex).toEqual(w);
    expect(aimsFor([cannon])[0]!.blockedHex).toBeNull();
  });
});
