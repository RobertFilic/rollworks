import { describe, expect, it } from 'vitest';
import { BuildState } from '../src/build/buildState';
import { Playback, MAX_STEPS_PER_FRAME, type SimLike } from '../src/build/playback';
import { pickHex, stackTopY } from '../src/build/pick';
import { SANDBOX } from '../src/build/sandbox';
import { fitView } from '../src/camera/isoCamera';
import { hexToWorld } from '../src/core/hex';
import { SIM_DT } from '../src/core/constants';
import type { MarbleState } from '../src/core/types';
import { Board } from '../src/track/board';

const fresh = () => new BuildState(SANDBOX);

describe('active piece and turning', () => {
  it('placing makes the piece active', () => {
    const s = fresh();
    const a = s.place({ q: 0, r: 0 })!;
    expect(s.activeId).toBe(a.id);
    const b = s.place({ q: 1, r: 0 })!;
    expect(s.activeId).toBe(b.id);
  });

  it('rotate() turns the active piece in place and updates rotation', () => {
    const s = fresh();
    s.setTool('curve');
    s.place({ q: 0, r: 0 });
    const a = s.place({ q: 1, r: 0 })!;
    const before = s.placed;
    expect(s.rotate()).toBe(1);
    expect(s.rotation).toBe(1);
    expect(s.placed).not.toBe(before);
    expect(s.placed).toHaveLength(2);
    expect(s.active).toMatchObject({ id: a.id, type: 'curve', q: 1, r: 0, level: a.level, rot: 1 });
    expect(before.find((p) => p.id === a.id)!.rot).toBe(0);
    s.rotate(-1);
    expect(s.active!.rot).toBe(0);
  });

  it('rotate with no active piece only changes rotation', () => {
    const s = fresh();
    const a = s.place({ q: 0, r: 0 })!;
    s.deactivate();
    s.rotate();
    expect(s.rotation).toBe(1);
    expect(s.placed.find((p) => p.id === a.id)!.rot).toBe(0);
  });

  it('tapping the active piece turns it; tapping a non-active piece stacks', () => {
    const s = fresh();
    s.place({ q: 0, r: 0 });
    const b = s.place({ q: 1, r: 0 })!;
    expect(s.tap({ q: 1, r: 0 })).toBe(true);
    expect(s.placed).toHaveLength(2);
    expect(s.active).toMatchObject({ id: b.id, rot: 1, level: 0 });
    // (0,0) holds a non-active piece: tapping stacks a new one on top.
    expect(s.tap({ q: 0, r: 0 })).toBe(true);
    expect(s.placed).toHaveLength(3);
    expect(s.active).toMatchObject({ q: 0, r: 0, level: 1 });
    // The new top piece is active; its own tap turns it.
    s.tap({ q: 0, r: 0 });
    expect(s.placed).toHaveLength(3);
  });

  it('erasing the active piece, clear() and the eraser tool clear activeId', () => {
    const s = fresh();
    s.place({ q: 0, r: 0 });
    s.eraseAt({ q: 0, r: 0 });
    expect(s.activeId).toBeNull();
    s.place({ q: 0, r: 0 });
    s.clear();
    expect(s.activeId).toBeNull();
    s.place({ q: 0, r: 0 });
    s.setTool('erase');
    expect(s.activeId).toBeNull();
  });

  it('erasing a non-active piece keeps the active one', () => {
    const s = fresh();
    const a = s.place({ q: 0, r: 0 })!;
    const b = s.place({ q: 1, r: 0 })!;
    s.eraseAt({ q: 0, r: 0 });
    expect(s.activeId).toBe(b.id);
    expect(a.id).not.toBe(b.id);
  });
});

describe('BuildState', () => {
  it('starts with only the fixed start and goal', () => {
    const s = fresh();
    expect(s.placed).toHaveLength(0);
    expect(s.toLayout().pieces.map((p) => p.type)).toEqual(['start', 'goal']);
  });

  it('places a straight at ground level with the current rotation and unique ids', () => {
    const s = fresh();
    s.setTool('straight');
    s.rotate();
    const a = s.place({ q: 0, r: 0 })!;
    const b = s.place({ q: 1, r: 0 })!;
    expect(a).toMatchObject({ type: 'straight', q: 0, r: 0, level: 0, rot: 1 });
    expect(a.id).not.toBe(b.id);
    expect(s.toLayout().pieces).toHaveLength(4);
  });

  it('stacks on an occupied hex at the next free level', () => {
    const s = fresh();
    s.place({ q: 0, r: 0 });
    const top = s.place({ q: 0, r: 0 })!;
    expect(top.level).toBe(1);
  });

  it('a drop takes two levels, so the next piece stacks at level 2', () => {
    const s = fresh();
    s.setTool('drop');
    s.place({ q: 0, r: 0 });
    s.setTool('straight');
    expect(s.place({ q: 0, r: 0 })!.level).toBe(2);
  });

  it('refuses hexes with fixed pieces and hexes off the board', () => {
    const s = fresh();
    expect(s.place({ q: -3, r: 1 })).toBeNull();
    expect(s.place({ q: 3, r: -1 })).toBeNull();
    expect(s.place({ q: 5, r: 0 })).toBeNull();
    expect(s.preview({ q: 5, r: 0 })!.problem).toBe('out-of-bounds');
    expect(s.preview({ q: 3, r: -1 })!.problem).toBe('fixed');
    expect(s.preview({ q: 0, r: 0 })!.problem).toBeNull();
  });

  it('rotates through all six steps and wraps both ways', () => {
    const s = fresh();
    for (let i = 1; i <= 6; i++) expect(s.rotate()).toBe(i % 6);
    expect(s.rotate(-1)).toBe(5);
  });

  it('erases the topmost placed piece and never fixed ones', () => {
    const s = fresh();
    s.place({ q: 0, r: 0 });
    const upper = s.place({ q: 0, r: 0 })!;
    expect(s.eraseAt({ q: 0, r: 0 })).toEqual(upper);
    expect(s.placed).toHaveLength(1);
    s.eraseAt({ q: 0, r: 0 });
    expect(s.eraseAt({ q: 0, r: 0 })).toBeNull();
    expect(s.eraseAt({ q: -3, r: 1 })).toBeNull();
    expect(s.toLayout().pieces).toHaveLength(2);
  });

  it('tap places or erases depending on the tool, and notifies listeners', () => {
    const s = fresh();
    let n = 0;
    s.onChange(() => n++);
    expect(s.tap({ q: 0, r: 0 })).toBe(true);
    s.setTool('erase');
    expect(s.preview({ q: 0, r: 0 })).toBeNull();
    expect(s.tap({ q: 0, r: 0 })).toBe(true);
    expect(s.tap({ q: 0, r: 0 })).toBe(false);
    expect(n).toBe(3);
  });

  it('reuses ids safely after erasing', () => {
    const s = fresh();
    s.place({ q: 0, r: 0 });
    s.place({ q: 1, r: 0 });
    s.eraseAt({ q: 0, r: 0 });
    s.place({ q: 2, r: 0 });
    const ids = s.all.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('produces a layout the Board accepts without problems', () => {
    const s = fresh();
    s.place({ q: 0, r: 0 });
    s.place({ q: 1, r: -1 });
    expect(new Board(s.toLayout(), s.radius).problems().size).toBe(0);
  });

  it('sandbox start exits toward the centre and the goal is opposite at ground level', () => {
    const [start, goal] = SANDBOX.fixed;
    expect(start).toMatchObject({ type: 'start', q: -3, r: 1, level: 1, rot: 0 });
    expect(goal).toMatchObject({ type: 'goal', q: 3, r: -1, level: 0 });
  });
});

describe('pickHex', () => {
  const dir = { x: 0.3, y: -0.8, z: 0.4 };
  const rayTo = (x: number, y: number, z: number) => ({
    origin: { x: x - dir.x * 20, y: y - dir.y * 20, z: z - dir.z * 20 },
  });

  it('finds the hex on the ground', () => {
    const s = fresh();
    const w = hexToWorld({ q: 1, r: 1 });
    const { origin } = rayTo(w.x, 0, w.z);
    expect(pickHex(origin, dir, s.board(), s.radius)).toEqual({ q: 1, r: 1 });
  });

  it('misses outside the board', () => {
    const s = fresh();
    const w = hexToWorld({ q: 6, r: 0 });
    const { origin } = rayTo(w.x, 0, w.z);
    expect(pickHex(origin, dir, s.board(), s.radius)).toBeNull();
  });

  it('prefers the raised top surface of a stack over the ground behind it', () => {
    const s = fresh();
    s.setTool('drop');
    s.place({ q: 0, r: 0 });
    s.place({ q: 0, r: 0 }); // stacks a second drop at level 2
    const y = stackTopY(2, 2);
    const w = hexToWorld({ q: 0, r: 0 });
    const { origin } = rayTo(w.x, y, w.z);
    expect(pickHex(origin, dir, s.board(), s.radius)).toEqual({ q: 0, r: 0 });
  });
});

describe('fitView', () => {
  const base = { boardRadius: 8, extraHeight: 1.5 };
  it('fits the board width on a portrait phone', () => {
    const f = fitView({ ...base, width: 390, height: 844, insets: { top: 80, bottom: 200 } });
    expect(f.halfW * 2).toBeGreaterThanOrEqual(16 - 1e-9);
  });
  it('fits the board height on a wide screen', () => {
    const f = fitView({ ...base, width: 1600, height: 700, insets: { top: 60, bottom: 100 } });
    const freeWorldH = (700 - 160) * f.unitsPerPx;
    expect(freeWorldH).toBeGreaterThanOrEqual(2 * 8 * Math.sin((35 * Math.PI) / 180) - 1e-9);
  });
  it('shifts the frustum so the board centres between the insets', () => {
    expect(fitView({ ...base, width: 400, height: 800, insets: { top: 100, bottom: 100 } }).shiftY).toBe(0);
    expect(fitView({ ...base, width: 400, height: 800, insets: { top: 0, bottom: 200 } }).shiftY).toBeLessThan(0);
  });
});

class FakeSim implements SimLike {
  steps = 0;
  state: MarbleState = { tick: 0, mode: 'track', pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, pieceId: null, pathIndex: null };
  missReason = null;
  outcome: SimLike['outcome'] = 'running';
  constructor(private readonly endAt: number) {}
  step(): void {
    this.steps++;
    this.state = { ...this.state, tick: this.steps, pos: { x: this.steps, y: 0, z: 0 } };
    if (this.steps >= this.endAt) this.outcome = 'goal';
  }
}

describe('Playback', () => {
  const layout = { pieces: [] };
  it('steps at the fixed rate', () => {
    const sim = new FakeSim(1000);
    const pb = new Playback(layout, 4, () => sim);
    pb.advance(SIM_DT * 3.5);
    expect(sim.steps).toBe(3);
    expect(pb.alpha).toBeCloseTo(0.5, 5);
    expect(pb.cur.x).toBe(3);
    expect(pb.prev.x).toBe(2);
  });
  it('caps steps per frame', () => {
    const sim = new FakeSim(100000);
    const pb = new Playback(layout, 4, () => sim);
    pb.advance(5);
    expect(sim.steps).toBe(MAX_STEPS_PER_FRAME);
  });
  it('stops stepping after the outcome and keeps the trail', () => {
    const sim = new FakeSim(6);
    const pb = new Playback(layout, 4, () => sim);
    pb.advance(1);
    expect(pb.running).toBe(false);
    expect(pb.outcome).toBe('goal');
    expect(pb.advance(1)).toBe(0);
    expect(pb.alpha).toBe(1);
    expect(pb.trailCount).toBeGreaterThan(1);
  });
});
