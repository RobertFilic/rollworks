import { describe, expect, it } from 'vitest';
import type { Layout, Placement, PieceType, Rot, TerrainTile } from '../src/core/types';
import { LEVEL_HEIGHT, MARBLE_RADIUS, VOID_DEPTH } from '../src/core/constants';
import { neighbor } from '../src/core/hex';
import { LIFT_SPEED } from '../src/track/pieces';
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
const LT = (terrain: TerrainTile[], ...pieces: Placement[]): Layout => ({ pieces, terrain });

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

// ---------------------------------------------------------------------------
// World 2: machines and terrain
// ---------------------------------------------------------------------------

/** start -> straight -> cannon (fires over 2 hexes) -> catcher (rot k) -> straight -> goal. */
function cannonLayout(catcherRot: Rot, withCatcher = true, terrain: TerrainTile[] = []): Layout {
  const out = neighbor({ q: 2, r: -2 }, catcherRot);
  const end = neighbor(out, catcherRot);
  const pieces = [
    P('start', -3, 3),
    P('straight', -2, 2),
    P('cannon', -1, 1),
    ...(withCatcher ? [P('catcher', 2, -2, 0, catcherRot)] : []),
    P('straight', out.q, out.r, 0, catcherRot),
    P('goal', end.q, end.r),
  ];
  return { pieces, terrain };
}
const WATER: TerrainTile[] = [
  { q: 0, r: 0, kind: 'water' },
  { q: 1, r: -1, kind: 'water' },
  { q: 2, r: -2, kind: 'water' },
];

describe('lift', () => {
  it('carries the marble up 2 levels at constant speed and on to a goal at level 2', () => {
    const lay = L(
      P('start', -3, 3),
      P('straight', -2, 2),
      P('lift', -1, 1),
      P('straight', 0, 0, 2),
      P('goal', 1, -1, 2),
    );
    const lift = lay.pieces[2]!;
    const sim = new Simulation(lay);
    const ys: number[] = [];
    const speeds: number[] = [];
    while (sim.outcome === 'running') {
      sim.step();
      const s = sim.state;
      if (s.mode === 'track' && s.pieceId === lift.id) {
        ys.push(s.pos.y);
        speeds.push(Math.hypot(s.vel.x, s.vel.y, s.vel.z));
      }
    }
    expect(sim.outcome).toBe('goal');
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(2 * LEVEL_HEIGHT - 0.05);
    for (const v of speeds.slice(2, -2)) expect(Math.abs(v - LIFT_SPEED)).toBeLessThan(1e-6);
  });
});

describe('cannon and catcher', () => {
  for (const k of [0, 1, 2, 3, 4, 5] as Rot[]) {
    it(`reaches the goal through a catcher with rot ${k}`, () => {
      const r = simulate(cannonLayout(k, true, WATER));
      expect(r.outcome).toBe('goal');
    });
  }

  it('without the catcher the marble splashes in water', () => {
    const r = simulate(cannonLayout(0, false, WATER));
    expect(r.outcome).toBe('miss');
    expect(r.missReason).toBe('splash');
  });

  it('without the catcher or water it falls off', () => {
    const r = simulate(cannonLayout(0, false));
    expect(r.missReason).toBe('fell-off');
  });

  it('hits the side of a 3-level rock in its path', () => {
    const r = simulate(cannonLayout(0, true, [{ q: 0, r: 0, kind: 'rock', height: 3 }]));
    expect(r.outcome).toBe('miss');
    expect(r.missReason).toBe('hit-wall');
  });

  it('clears a 1-level hill', () => {
    const r = simulate(cannonLayout(0, true, [{ q: 0, r: 0, kind: 'rock', height: 1 }, ...WATER.slice(1)]));
    expect(r.outcome).toBe('goal');
  });

  it('rolling backwards into a catch end bounces without NaN', () => {
    // start (rot 3) -> straight -> catcher (rot 0): the marble enters the catcher's out port.
    const lay = L(P('start', 2, -2, 0, 3), P('straight', 1, -1), P('catcher', 0, 0));
    const r = simulate(lay);
    expect(r.outcome).toBe('miss');
    expect(r.missReason).toBe('rolled-back');
    for (const p of r.trail) expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
  });
});

describe('terrain', () => {
  it('falling off a track end over water splashes', () => {
    const r = simulate(LT([{ q: 1, r: -1, kind: 'water' }], P('start', -1, 1), P('straight', 0, 0)));
    expect(r.missReason).toBe('splash');
  });

  it('falling off a track end over a gap falls below VOID_DEPTH', () => {
    const r = simulate(LT([{ q: 1, r: -1, kind: 'void' }, { q: 2, r: -2, kind: 'void' }], P('start', -1, 1), P('straight', 0, 0)));
    expect(r.missReason).toBe('fell-off');
    expect(r.final.pos.y).toBeLessThan(VOID_DEPTH);
  });

  it('landing on a hilltop is fell-off', () => {
    const r = simulate(LT([{ q: 1, r: -1, kind: 'rock', height: 1 }], P('start', 0, 0, 3)));
    // Start at level 3 flies off its end onto the hill beside it.
    expect(r.missReason).toBe('fell-off');
  });
});

describe('machines are deterministic and fast', () => {
  it('100 runs of a lift + cannon + catcher + terrain layout are identical', () => {
    const lay: Layout = {
      pieces: [
        P('start', -5, 5),
        P('straight', -4, 4),
        P('lift', -3, 3),
        P('straight', -2, 2, 2),
        P('cannon', -1, 1, 2),
        P('catcher', 2, -2, 2),
        P('straight', 3, -3, 2),
        P('goal', 4, -4, 2),
      ],
      terrain: [...WATER, { q: 3, r: -3, kind: 'rock', height: 1 }],
    };
    const first = simulate(lay);
    for (let i = 0; i < 99; i++) {
      const r = simulate(lay);
      expect(r.ticks).toBe(first.ticks);
      expect(r.outcome).toBe(first.outcome);
      expect(r.trail).toEqual(first.trail);
    }
    expect(first.outcome).toBe('goal');
  });

  it('a 40-piece layout with machines simulates in under 50 ms', () => {
    const pieces: Placement[] = [P('start', -15, 15), ...line('straight', -14, 14, 6)];
    // lift, then straights at level 2, then a cannon/catcher hop, then filler straights.
    pieces.push(P('lift', -8, 8));
    pieces.push(...line('straight', -7, 7, 3, 2));
    pieces.push(P('cannon', -4, 4, 2));
    pieces.push(P('catcher', -1, 1, 2));
    pieces.push(...line('straight', 0, 0, 26, 2));
    pieces.push(P('goal', 26, -26, 2));
    expect(pieces.length).toBe(40);
    const lay: Layout = { pieces, terrain: [{ q: -3, r: 3, kind: 'water' }, { q: -2, r: 2, kind: 'water' }] };
    simulate(lay);
    const t0 = performance.now();
    const r = simulate(lay);
    const ms = performance.now() - t0;
    expect(r.outcome).toBe('goal');
    expect(ms).toBeLessThan(50);
  });
});

describe('cannon vs walls (the rule kids learn)', () => {
  // Cannon at (-1,1) facing side 0 fires toward (0,0), (1,-1), landing in a catcher at (2,-2).
  const base = (): Placement[] => [
    { id: 'start', type: 'start', q: -3, r: 3, level: 0, rot: 0 },
    { id: 's1', type: 'straight', q: -2, r: 2, level: 0, rot: 0 },
    { id: 'c', type: 'cannon', q: -1, r: 1, level: 0, rot: 0 },
    { id: 'k', type: 'catcher', q: 2, r: -2, level: 0, rot: 0 },
    { id: 'g', type: 'goal', q: 3, r: -3, level: 0, rot: 0 },
  ];
  for (const at of [{ q: 0, r: 0 }, { q: 1, r: -1 }]) {
    for (const height of [1, 2]) {
      it(`clears a ${height}-level wall at (${at.q},${at.r})`, () => {
        const res = simulate({ pieces: base(), terrain: [{ ...at, kind: 'rock', height, style: 'wall' }] }, { radius: 4 });
        expect(res.outcome).toBe('goal');
      });
    }
    it(`crashes into a 3-level wall at (${at.q},${at.r})`, () => {
      const res = simulate({ pieces: base(), terrain: [{ ...at, kind: 'rock', height: 3, style: 'wall' }] }, { radius: 4 });
      expect(res.outcome).toBe('miss');
    });
  }
  it('a slow marble straight off a lift still reaches the muzzle and fires', () => {
    // start -> lift up 2 levels -> cannon on a 2-level hill -> catcher and goal on hills.
    const pieces: Placement[] = [
      { id: 'start', type: 'start', q: -3, r: 3, level: 0, rot: 0 },
      { id: 'l', type: 'lift', q: -2, r: 2, level: 0, rot: 0 },
      { id: 'c', type: 'cannon', q: -1, r: 1, level: 2, rot: 0 },
      { id: 'k', type: 'catcher', q: 2, r: -2, level: 2, rot: 0 },
      { id: 'g', type: 'goal', q: 3, r: -3, level: 2, rot: 0 },
    ];
    const terrain = [
      { q: -1, r: 1, kind: 'rock' as const, height: 2 },
      { q: 2, r: -2, kind: 'rock' as const, height: 2 },
      { q: 3, r: -3, kind: 'rock' as const, height: 2 },
      { q: 0, r: 0, kind: 'water' as const },
      { q: 1, r: -1, kind: 'water' as const },
    ];
    const res = simulate({ pieces, terrain }, { radius: 4 });
    expect(res.outcome).toBe('goal');
  });
});

describe('trampoline', () => {
  // A raised track ends over (0,0); the marble falls onto the pad, bounces two hexes
  // ahead and one level up into a catcher, then rolls into the goal.
  const layout = (withCatcher = true): Placement[] => [
    { id: 'start', type: 'start', q: -2, r: 2, level: 1, rot: 0 },
    { id: 's', type: 'straight', q: -1, r: 1, level: 1, rot: 0 },
    { id: 't', type: 'trampoline', q: 0, r: 0, level: 0, rot: 0 },
    ...(withCatcher ? [{ id: 'k', type: 'catcher' as const, q: 2, r: -2, level: 1, rot: 0 as const }] : []),
    { id: 'g', type: 'goal', q: 3, r: -3, level: 1, rot: 0 },
  ];

  it('bounces a falling marble up into a catcher one level higher, two hexes ahead', () => {
    const res = simulate({ pieces: layout() }, { radius: 4 });
    expect(res.outcome).toBe('goal');
    // It really went up: the trail peaks well above the track it fell from.
    const peak = Math.max(...res.trail.map((p) => p.y));
    expect(peak).toBeGreaterThan(1.5);
  });

  it('works at every rotation of the whole layout', () => {
    for (let k = 1 as Rot; k < 6; k = (k + 1) as Rot) {
      const rotated = layout().map((p) => {
        // Rotate positions about the origin by k sides: axial rotation by 60° steps.
        let q = p.q;
        let r = p.r;
        for (let i = 0; i < k; i++) [q, r] = [-r, q + r];
        return { ...p, q, r, rot: ((p.rot + k) % 6) as Rot };
      });
      expect(simulate({ pieces: rotated }, { radius: 4 }).outcome).toBe('goal');
    }
  });

  it('without a catcher the marble comes down on the ground', () => {
    const res = simulate({ pieces: layout(false) }, { radius: 4 });
    expect(res.outcome).toBe('miss');
  });
});

describe('event stream', () => {
  const kinds = (pieces: Placement[], terrain?: Layout['terrain']) =>
    simulate({ pieces, terrain }, { radius: 4 }).events.map((e) => (e.pieceId ? `${e.kind}:${e.pieceId}` : e.kind));

  it('a plain run: enter each piece in order, then goal', () => {
    const pieces: Placement[] = [
      { id: 'start', type: 'start', q: -3, r: 3, level: 0, rot: 0 },
      { id: 's1', type: 'straight', q: -2, r: 2, level: 0, rot: 0 },
      { id: 's2', type: 'straight', q: -1, r: 1, level: 0, rot: 0 },
      { id: 'g', type: 'goal', q: 0, r: 0, level: 0, rot: 0 },
    ];
    expect(kinds(pieces)).toEqual(['enter-piece:start', 'enter-piece:s1', 'enter-piece:s2', 'enter-piece:g', 'goal:g']);
  });

  it('cannon and catcher: launch, catch, then on to the goal', () => {
    const pieces: Placement[] = [
      { id: 'start', type: 'start', q: -3, r: 3, level: 0, rot: 0 },
      { id: 's1', type: 'straight', q: -2, r: 2, level: 0, rot: 0 },
      { id: 'c', type: 'cannon', q: -1, r: 1, level: 0, rot: 0 },
      { id: 'k', type: 'catcher', q: 2, r: -2, level: 0, rot: 0 },
      { id: 'g', type: 'goal', q: 3, r: -3, level: 0, rot: 0 },
    ];
    expect(kinds(pieces)).toEqual([
      'enter-piece:start',
      'enter-piece:s1',
      'enter-piece:c',
      'launch:c',
      'catch:k',
      'enter-piece:g',
      'goal:g',
    ]);
  });

  it('trampoline: take-off, bounce, catch', () => {
    const pieces: Placement[] = [
      { id: 'start', type: 'start', q: -2, r: 2, level: 1, rot: 0 },
      { id: 's', type: 'straight', q: -1, r: 1, level: 1, rot: 0 },
      { id: 't', type: 'trampoline', q: 0, r: 0, level: 0, rot: 0 },
      { id: 'k', type: 'catcher', q: 2, r: -2, level: 1, rot: 0 },
      { id: 'g', type: 'goal', q: 3, r: -3, level: 1, rot: 0 },
    ];
    const k = kinds(pieces);
    expect(k.slice(0, 5)).toEqual(['enter-piece:start', 'enter-piece:s', 'take-off:s', 'bounce:t', 'catch:k']);
    expect(k[k.length - 1]).toBe('goal:g');
  });

  it('endings: splash, hit-wall and fell each end the stream', () => {
    const base: Placement[] = [
      { id: 'start', type: 'start', q: -3, r: 3, level: 0, rot: 0 },
      { id: 's1', type: 'straight', q: -2, r: 2, level: 0, rot: 0 },
    ];
    expect(kinds(base, [{ q: -1, r: 1, kind: 'water' }]).at(-1)).toBe('splash');
    expect(kinds(base).at(-1)).toBe('fell');
    const cannon: Placement[] = [...base, { id: 'c', type: 'cannon', q: -1, r: 1, level: 0, rot: 0 }];
    expect(kinds(cannon, [{ q: 0, r: 0, kind: 'rock', height: 3, style: 'wall' }]).at(-1)).toBe('hit-wall');
  });

  it('events are in tick order, carry positions and speeds, and are identical across runs', () => {
    const pieces: Placement[] = [
      { id: 'start', type: 'start', q: -3, r: 3, level: 0, rot: 0 },
      { id: 'l', type: 'lift', q: -2, r: 2, level: 0, rot: 0 },
      { id: 'c', type: 'cannon', q: -1, r: 1, level: 2, rot: 0 },
      { id: 'k', type: 'catcher', q: 2, r: -2, level: 2, rot: 0 },
      { id: 'g', type: 'goal', q: 3, r: -3, level: 2, rot: 0 },
    ];
    const terrain: Layout['terrain'] = [
      { q: -1, r: 1, kind: 'rock', height: 2 },
      { q: 2, r: -2, kind: 'rock', height: 2 },
      { q: 3, r: -3, kind: 'rock', height: 2 },
    ];
    const a = simulate({ pieces, terrain }, { radius: 4 });
    const b = simulate({ pieces, terrain }, { radius: 4 });
    expect(a.events).toEqual(b.events);
    for (let i = 1; i < a.events.length; i++) expect(a.events[i]!.tick).toBeGreaterThanOrEqual(a.events[i - 1]!.tick);
    for (const e of a.events) {
      expect(Number.isFinite(e.pos.x + e.pos.y + e.pos.z + e.speed)).toBe(true);
      expect(e.tick).toBeLessThanOrEqual(a.ticks);
    }
    const launch = a.events.find((e) => e.kind === 'launch')!;
    expect(launch.speed).toBeGreaterThan(5);
  });
});

describe('bells and melodies', () => {
  // start -> s1 -> s2 -> goal along side 0: hexes (-3,3) (-2,2) (-1,1) (0,0).
  const pieces: Placement[] = [
    { id: 'start', type: 'start', q: -3, r: 3, level: 0, rot: 0 },
    { id: 's1', type: 'straight', q: -2, r: 2, level: 0, rot: 0 },
    { id: 's2', type: 'straight', q: -1, r: 1, level: 0, rot: 0 },
    { id: 'g', type: 'goal', q: 0, r: 0, level: 0, rot: 0 },
  ];
  const bells = [
    { q: -2, r: 2, note: 0 },
    { q: -1, r: 1, note: 2 },
    { q: 3, r: -3, note: 4 }, // off the route: never rings
  ];
  const run = (melody?: number[]) => simulate({ pieces, bells, ...(melody ? { melody } : {}) }, { radius: 4 });

  it('rings each bell the marble passes, once per visit, with its note', () => {
    const res = run();
    const rung = res.events.filter((e) => e.kind === 'bell').map((e) => e.bell);
    expect(rung).toEqual([
      { index: 0, note: 0 },
      { index: 1, note: 2 },
    ]);
    expect(res.outcome).toBe('goal');
  });

  it('a level tune in the right order lets the goal count', () => {
    expect(run([0, 1]).outcome).toBe('goal');
    expect(run([1]).outcome).toBe('goal'); // extra rings around the tune are fine
  });

  it('a tune in the wrong order, or with a bell never rung, is a gentle miss', () => {
    const wrongOrder = run([1, 0]);
    expect(wrongOrder.outcome).toBe('miss');
    expect(wrongOrder.missReason).toBe('melody');
    expect(wrongOrder.events.at(-1)!.kind).toBe('wrong-tune');
    expect(run([0, 2]).missReason).toBe('melody');
  });

  it('a bell over the goal rings as the marble arrives, in time to count', () => {
    const withGoalBell = simulate({ pieces, bells: [...bells, { q: 0, r: 0, note: 5 }], melody: [0, 1, 3] }, { radius: 4 });
    expect(withGoalBell.outcome).toBe('goal');
  });

  it('bells ring the same way every run', () => {
    expect(run([0, 1]).events).toEqual(run([0, 1]).events);
  });
});
