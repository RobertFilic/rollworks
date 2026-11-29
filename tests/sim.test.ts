import { describe, expect, it } from 'vitest';
import type { Layout, Placement, PieceType, Rot } from '../src/core/types';
import { MARBLE_RADIUS } from '../src/core/constants';
import { Simulation, simulate, TUNING } from '../src/track/sim';

let n = 0;
const P = (type: PieceType, q: number, r: number, level = 0, rot: Rot = 0): Placement => ({
  id: `${type}${n++}`,
  type,
  q,
  r,
  level,
  rot,
});
const L = (...pieces: Placement[]): Layout => ({ pieces });

/** A line of pieces along side 0 (q+1, r-1), from hex (q0, r0). */
const line = (type: PieceType, q0: number, r0: number, count: number, level = 0): Placement[] =>
  Array.from({ length: count }, (_, i) => P(type, q0 + i, r0 - i, level));

describe('simulation', () => {
  it('straight run start -> straight -> goal reaches the goal', () => {
    const r = simulate(L(P('start', -1, 1), P('straight', 0, 0), P('goal', 1, -1)));
    expect(r.outcome).toBe('goal');
    expect(r.missReason).toBeNull();
    expect(r.final.mode).toBe('done');
  });

  it('missing piece falls off, trail ends near the ground', () => {
    const r = simulate(L(P('start', -1, 1), P('goal', 1, -1)));
    expect(r.outcome).toBe('miss');
    expect(r.missReason).toBe('fell-off');
    const end = r.trail[r.trail.length - 1]!;
    expect(end.y).toBeLessThan(MARBLE_RADIUS + 0.05);
  });

  it('no start is an immediate miss', () => {
    const r = simulate(L(P('straight', 0, 0)));
    expect(r.outcome).toBe('miss');
    expect(r.missReason).toBe('no-start');
  });

  it('is deterministic bit for bit', () => {
    const layout = L(P('start', -2, 2, 1), P('drop', -1, 1, 0, 3), P('straight', 0, 0), P('goal', 1, -1));
    const first = simulate(layout);
    let last = first;
    for (let i = 0; i < 99; i++) {
      last = simulate(layout);
      expect(last.ticks).toBe(first.ticks);
      expect(last.final.pos.x === first.final.pos.x).toBe(true);
      expect(last.final.pos.y === first.final.pos.y).toBe(true);
      expect(last.final.pos.z === first.final.pos.z).toBe(true);
    }
    expect(last.trail).toEqual(first.trail);
    expect(first.trail.length).toBe(first.ticks + 1);
  });

  it('speed carries across a straight -> straight seam', () => {
    // Slow start: spawn is flat so the marble is at cruise speed on the start ramp's end.
    const sim = new Simulation(L(P('start', -3, 3), ...line('straight', -2, 2, 4), P('goal', 2, -2)));
    // Seam between straight 1 (-2,2) and straight 2 (-1,1) lies at world x = 1.5 * -1.5.
    const seamX = 1.5 * -1.5;
    let before = NaN;
    let after = NaN;
    while (sim.outcome === 'running') {
      const prev = sim.state;
      sim.step();
      const cur = sim.state;
      if (prev.pos.x < seamX && cur.pos.x >= seamX) {
        before = Math.hypot(prev.vel.x, prev.vel.y, prev.vel.z);
        after = Math.hypot(cur.vel.x, cur.vel.y, cur.vel.z);
      }
    }
    expect(sim.outcome).toBe('goal');
    expect(before).toBeGreaterThan(0.5);
    expect(Math.abs(after - before) / before).toBeLessThan(0.01);
  });

  it('never stalls on a long flat chain', () => {
    const sim = new Simulation(L(P('start', -3, 3), ...line('straight', -2, 2, 5), P('goal', 3, -3)));
    let slowest = Infinity;
    while (sim.outcome === 'running') {
      sim.step();
      // The start ramp and goal cup are sloped; the rule is about flat track.
      if (sim.state.mode === 'track' && sim.state.pieceId?.startsWith('straight')) {
        const v = sim.state.vel;
        slowest = Math.min(slowest, Math.hypot(v.x, v.y, v.z));
      }
    }
    expect(sim.outcome).toBe('goal');
    expect(slowest).toBeGreaterThan(TUNING.CRUISE_SPEED * 0.9);
  });

  it('a drop speeds the marble up', () => {
    const sim = new Simulation(L(P('start', -2, 2, 1), P('drop', -1, 1, 0, 3), P('straight', 0, 0), P('goal', 1, -1)));
    let peak = 0;
    while (sim.outcome === 'running') {
      sim.step();
      const v = sim.state.vel;
      peak = Math.max(peak, Math.hypot(v.x, v.y, v.z));
    }
    expect(sim.outcome).toBe('goal');
    expect(peak).toBeGreaterThan(TUNING.CRUISE_SPEED * 1.4);
  });

  it('a marble flung off a high track lands on a lower one', () => {
    // Start at level 2 exits into thin air; a straight one level below catches it.
    const layout = L(P('start', -2, 2, 2), P('straight', -1, 1, 1), P('goal', 0, 0, 1));
    const sim = new Simulation(layout);
    let sawAir = false;
    let caughtOn: string | null = null;
    while (sim.outcome === 'running') {
      sim.step();
      const s = sim.state;
      if (s.mode === 'air') sawAir = true;
      if (sawAir && s.mode === 'track' && caughtOn === null) caughtOn = s.pieceId;
    }
    expect(sawAir).toBe(true);
    expect(caughtOn).toBe(layout.pieces[1]!.id);
    expect(sim.outcome).toBe('goal');
  });

  it('flying far off the board is out-of-bounds or fell-off, never a hang', () => {
    const r = simulate(L(P('start', 0, 0, 6)), { radius: 3 });
    expect(r.outcome).toBe('miss');
  });

  it('times out at maxTicks', () => {
    const r = simulate(L(P('start', -1, 1), P('straight', 0, 0), P('goal', 1, -1)), { maxTicks: 5 });
    expect(r.outcome).toBe('timeout');
    expect(r.ticks).toBe(5);
  });

  it('simulates a 30-piece layout in under 50 ms', () => {
    // Snake: 28 straights through the board centre line is too long for radius, so use no radius limit.
    const layout = L(P('start', -15, 15), ...line('straight', -14, 14, 28), P('goal', 14, -14));
    expect(layout.pieces.length).toBe(30);
    simulate(layout); // warm up
    const t0 = performance.now();
    const r = simulate(layout);
    const ms = performance.now() - t0;
    expect(r.outcome).toBe('goal');
    expect(ms).toBeLessThan(50);
  });
});

describe('stuck detection', () => {
  it('ends a marble rocking in a valley as rolled-back, well before the timeout', () => {
    // Start (spawn at level 2) -> drop down to 0 -> straight -> two drops climbing back to level 2.
    // Friction means the marble can't regain the full height, so it rocks forever.
    const layout = {
      pieces: [
        { id: 'start', type: 'start', q: -1, r: 1, level: 1, rot: 0 },
        { id: 'd1', type: 'drop', q: 0, r: 0, level: 0, rot: 3 },
        { id: 's', type: 'straight', q: 1, r: -1, level: 0, rot: 0 },
        { id: 'u1', type: 'drop', q: 2, r: -2, level: 0, rot: 0 },
        { id: 'u2', type: 'drop', q: 3, r: -3, level: 1, rot: 0 },
      ],
    } as const;
    const res = simulate({ pieces: layout.pieces.map((p) => ({ ...p })) }, { radius: 4 });
    expect(res.outcome).toBe('miss');
    expect(res.missReason).toBe('rolled-back');
    expect(res.ticks).toBeLessThan(15 * 120);
  });
});
