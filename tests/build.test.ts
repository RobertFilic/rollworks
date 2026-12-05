import { describe, expect, it } from 'vitest';
import { BuildState } from '../src/build/buildState';
import { Playback, MAX_STEPS_PER_FRAME, type SimLike } from '../src/build/playback';
import { pickHex, stackTopY } from '../src/build/pick';
import { levelSetup, SANDBOX } from '../src/build/sandbox';
import { LEVELS, starsFor } from '../src/levels';
import { bestStars, recordStars } from '../src/ui/progress';
import { formatHash, parseHash, parseParams, settingsSuffix } from '../src/ui/route';
import { AdaptiveTier, ADAPT_SETTLE_MS, ADAPT_WINDOW_MS, phoneDefault, pickTier, qualitySettings, resolveLook, resolveQuality, SAMPLE_SKIP_FRAMES, TierSampler, tierFromSamples, usesPost } from '../src/render/settings';
import { ELEVATION, fitTight, fitView, MAX_TIGHT_ELEVATION } from '../src/camera/isoCamera';
import { MOODS, moodForWorld } from '../src/render/mood';
import { boardOutline, buildIslandGeometry } from '../src/render/island';
import { hexToWorld, neighbor } from '../src/core/hex';
import { aimFor } from '../src/build/aimPreview';
import { DROP_MS, dropPose, POP_MS, popScale, springTurn } from '../src/build/buildFx';
import { EventFx, fxFor } from '../src/build/eventFx';
import { FOLLOW_ZOOM, PUSH_ZOOM, RunCamera, Shake, SLOW_IN_S, SLOW_OUT_S, SLOW_PROFILE, SlowMo, slowHoldSim } from '../src/camera/runCamera';
import { simulate } from '../src/track/sim';
import { CATCHER_MOUTH } from '../src/track/pieces';
import { SIM_DT } from '../src/core/constants';
import type { MarbleState, Placement, SimEvent, TrayPieceType } from '../src/core/types';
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

describe('tray limits', () => {
  const setup = (tray?: { straight?: number; curve?: number }) =>
    new BuildState({ ...SANDBOX, tray });

  it('is unlimited when the tray is undefined', () => {
    const s = fresh();
    expect(s.remaining('straight')).toBe(Infinity);
    expect(s.inTray('drop')).toBe(true);
    for (let i = 0; i < 5; i++) expect(s.place({ q: i - 2, r: 0 })).not.toBeNull();
  });

  it('placing uses one, erasing gives it back, turning changes nothing', () => {
    const s = setup({ straight: 2, curve: 1 });
    expect(s.remaining('straight')).toBe(2);
    s.place({ q: 0, r: 0 });
    expect(s.remaining('straight')).toBe(1);
    expect(s.remaining('curve')).toBe(1);
    s.rotate();
    s.rotate();
    expect(s.remaining('straight')).toBe(1);
    s.eraseAt({ q: 0, r: 0 });
    expect(s.remaining('straight')).toBe(2);
    s.place({ q: 0, r: 0 });
    s.clear();
    expect(s.remaining('straight')).toBe(2);
  });

  it('cannot place more than the tray holds, and the preview says why', () => {
    const s = setup({ straight: 1 });
    expect(s.place({ q: 0, r: 0 })).not.toBeNull();
    expect(s.preview({ q: 1, r: 0 })!.problem).toBe('no-tray');
    expect(s.place({ q: 1, r: 0 })).toBeNull();
    expect(s.placed).toHaveLength(1);
    s.eraseAt({ q: 0, r: 0 });
    expect(s.place({ q: 1, r: 0 })).not.toBeNull();
  });

  it('hides types that are not in the tray and starts on one that is', () => {
    const s = new BuildState({ ...SANDBOX, tray: { curve: 2 } });
    expect(s.inTray('straight')).toBe(false);
    expect(s.inTray('curve')).toBe(true);
    expect(s.tool).toBe('curve');
    s.setTool('straight');
    expect(s.place({ q: 0, r: 0 })).toBeNull();
  });

  it('counts placed pieces for stars', () => {
    const s = setup({ straight: 3 });
    s.place({ q: 0, r: 0 });
    s.place({ q: 1, r: 0 });
    expect(s.placedCount()).toBe(2);
    expect(s.placedCount('straight')).toBe(2);
    expect(s.placedCount('curve')).toBe(0);
  });

  it('levelSetup carries the level tray; every level can be built from its own tray', () => {
    for (const level of LEVELS) {
      const s = new BuildState(levelSetup(level));
      expect(s.trayLimit).toEqual(level.tray);
      for (const p of level.solution) {
        s.setTool(p.type as TrayPieceType);
        while (s.rotation !== p.rot) s.rotate();
        s.deactivate();
        const placed = s.place(p);
        expect(placed, `${level.id} ${p.id}`).not.toBeNull();
        expect(placed).toMatchObject({ type: p.type, q: p.q, r: p.r, level: p.level, rot: p.rot });
      }
      expect(starsFor(level, true, s.placedCount())).toBe(3);
    }
  });
});

describe('fixed pieces', () => {
  const fixedStraight: Placement = { id: 'fs', type: 'straight', q: 0, r: 0, level: 0, rot: 0 };
  const lvl = () =>
    new BuildState({ radius: 3, fixed: [...SANDBOX.fixed, fixedStraight], tray: { straight: 2, curve: 1 } });

  it('cannot be erased', () => {
    const s = lvl();
    expect(s.eraseAt({ q: 0, r: 0 })).toBeNull();
    expect(s.eraseAt(SANDBOX.fixed[0]!)).toBeNull();
    expect(s.fixed).toHaveLength(3);
    s.setTool('erase');
    expect(s.tap({ q: 0, r: 0 })).toBe(false);
  });

  it('cannot be turned: turning only affects placed pieces', () => {
    const s = lvl();
    s.deactivate();
    s.rotate();
    expect(s.fixed.find((p) => p.id === 'fs')!.rot).toBe(0);
    s.setTool('straight');
    expect(s.tap({ q: 0, r: 0 })).toBe(true); // stacks instead of turning the fixed piece
    expect(s.fixed.find((p) => p.id === 'fs')!.rot).toBe(0);
  });

  it('allows stacking on a fixed track piece, but not on start or goal', () => {
    const s = lvl();
    const up = s.place({ q: 0, r: 0 });
    expect(up).toMatchObject({ level: 1, q: 0, r: 0 });
    expect(s.placedCount()).toBe(1);
    // erasing the stacked piece leaves the fixed one in place
    expect(s.eraseAt({ q: 0, r: 0 })!.id).toBe(up!.id);
    expect(s.all.some((p) => p.id === 'fs')).toBe(true);
    expect(s.preview({ q: -3, r: 1 })!.problem).toBe('fixed');
    expect(s.preview({ q: 3, r: -1 })!.problem).toBe('fixed');
  });
});

describe('routes', () => {
  const ids = ['w1-01', 'w1-02'];
  it('parses and formats hashes', () => {
    expect(parseHash('', ids)).toEqual({ kind: 'home' });
    expect(parseHash('#free', ids)).toEqual({ kind: 'free' });
    expect(parseHash('#level=w1-02', ids)).toEqual({ kind: 'level', id: 'w1-02' });
    expect(parseHash('#level=nope', ids)).toEqual({ kind: 'home' });
    expect(parseHash('#whatever', ids)).toEqual({ kind: 'home' });
    expect(formatHash({ kind: 'level', id: 'w1-01' })).toBe('#level=w1-01');
    expect(formatHash({ kind: 'home' })).toBe('');
    expect(formatHash({ kind: 'free' })).toBe('#free');
  });
});

describe('progress', () => {
  it('keeps the best stars per level without storage', () => {
    expect(bestStars('x-1')).toBe(0);
    expect(recordStars('x-1', 2)).toBe(2);
    expect(recordStars('x-1', 1)).toBe(2);
    expect(recordStars('x-1', 3)).toBe(3);
    expect(bestStars('x-1')).toBe(3);
  });
});

describe('terrain in the builder', () => {
  const setup = {
    radius: 3,
    fixed: [] as Placement[],
    terrain: [
      { q: 1, r: 0, kind: 'water' as const },
      { q: 0, r: 1, kind: 'void' as const },
      { q: -1, r: 0, kind: 'rock' as const, height: 2 },
      { q: -2, r: 1, kind: 'rock' as const, height: 3, style: 'wall' as const },
    ],
  };

  it('refuses water and gaps', () => {
    const s = new BuildState(setup);
    expect(s.preview({ q: 1, r: 0 })!.problem).not.toBeNull();
    expect(s.place({ q: 1, r: 0 })).toBeNull();
    expect(s.place({ q: 0, r: 1 })).toBeNull();
    expect(s.placed).toHaveLength(0);
  });

  it('lands on top of a hill or wall', () => {
    const s = new BuildState(setup);
    expect(s.place({ q: -1, r: 0 })).toMatchObject({ level: 2 });
    expect(s.place({ q: -2, r: 1 })).toMatchObject({ level: 3 });
    // A second piece stacks above the first.
    s.deactivate();
    expect(s.place({ q: -1, r: 0 })).toMatchObject({ level: 3 });
  });

  it('turning a piece on a hill keeps it there, and toLayout carries terrain', () => {
    const s = new BuildState(setup);
    s.place({ q: -1, r: 0 });
    s.rotate(1);
    expect(s.active).toMatchObject({ level: 2, rot: 1 });
    expect(s.toLayout().terrain).toEqual(setup.terrain);
    expect(s.board().groundLevel({ q: -1, r: 0 })).toBe(2);
  });

  it('picking hits hilltops', () => {
    const s = new BuildState(setup);
    const top = 2 * 0.5 - 0.1;
    // Straight down onto the hill's top surface from a slanted ray.
    const c = hexToWorld({ q: -1, r: 0 });
    const dir = { x: 0.5, y: -0.7, z: 0.5 };
    const t = 10;
    const origin = { x: c.x - dir.x * t, y: top - dir.y * t, z: c.z - dir.z * t };
    expect(pickHex(origin, dir, s.board(), s.radius)).toEqual({ q: -1, r: 0 });
  });

  it('level setups copy terrain', () => {
    const lv = { ...LEVELS[0]!, terrain: setup.terrain };
    expect(levelSetup(lv).terrain).toEqual(setup.terrain);
  });
});

describe('hash routes with params', () => {
  const ids = ['w1-01', 'w1-03'];
  it('parses a level with settings params', () => {
    expect(parseHash('#level=w1-03&look=next&fps', ids)).toEqual({ kind: 'level', id: 'w1-03' });
    expect(parseParams('#level=w1-03&look=next&fps')).toEqual({ look: 'next', quality: null, fps: true });
  });
  it('parses free with quality, and params before the route', () => {
    expect(parseHash('#free&quality=low', ids)).toEqual({ kind: 'free' });
    expect(parseParams('#free&quality=low')).toEqual({ look: null, quality: 'low', fps: false });
    expect(parseHash('#look=next&level=w1-01', ids)).toEqual({ kind: 'level', id: 'w1-01' });
  });
  it('keeps legacy links working', () => {
    expect(parseHash('#level=w1-03', ids)).toEqual({ kind: 'level', id: 'w1-03' });
    expect(parseHash('#free', ids)).toEqual({ kind: 'free' });
    expect(parseHash('', ids)).toEqual({ kind: 'home' });
    expect(parseHash('#level=nope&look=next', ids)).toEqual({ kind: 'home' });
    expect(parseHash('#look=next', ids)).toEqual({ kind: 'home' });
    expect(parseParams('')).toEqual({ look: null, quality: null, fps: false });
  });
  it('formats routes and carries settings along', () => {
    expect(formatHash({ kind: 'level', id: 'w1-03' })).toBe('#level=w1-03');
    expect(formatHash({ kind: 'home' })).toBe('');
    const suffix = settingsSuffix('#level=w1-01&look=next&fps&junk=1');
    expect(suffix).toBe('look=next&fps');
    expect(formatHash({ kind: 'free' }, suffix)).toBe('#free&look=next&fps');
    expect(formatHash({ kind: 'home' }, suffix)).toBe('#look=next&fps');
  });
});

describe('look and quality settings', () => {
  it('look: hash > stored > classic, ignoring junk', () => {
    expect(resolveLook('next', 'classic')).toBe('next');
    expect(resolveLook('classic', 'next')).toBe('classic');
    expect(resolveLook(null, 'next')).toBe('next');
    expect(resolveLook('bogus', 'next')).toBe('next');
    expect(resolveLook(null, null)).toBe('next');
    expect(resolveLook('bogus', 'bogus')).toBe('next');
  });
  it('quality: hash > stored, null when unknown', () => {
    expect(resolveQuality('low', 'high')).toBe('low');
    expect(resolveQuality(null, 'medium')).toBe('medium');
    expect(resolveQuality('x', 'high')).toBe('high');
    expect(resolveQuality(null, null)).toBeNull();
    expect(resolveQuality('x', 'y')).toBeNull();
  });
  it('picks a tier from frame time', () => {
    expect(pickTier(8)).toBe('high');
    expect(pickTier(18)).toBe('high');
    expect(pickTier(18.1)).toBe('medium');
    expect(pickTier(26)).toBe('medium');
    expect(pickTier(26.1)).toBe('low');
    expect(tierFromSamples([10, 10, 14])).toBe('high');
    // A phone keeping up with its 60 Hz screen gets high quality.
    expect(tierFromSamples([16.7, 16.7])).toBe('high');
    expect(tierFromSamples([22, 24])).toBe('medium');
    expect(tierFromSamples([40, 30])).toBe('low');
    expect(tierFromSamples([])).toBe('medium');
  });
  it('sampler skips warm-up frames and finishes after ~2 s', () => {
    const s = new TierSampler();
    for (let i = 0; i < SAMPLE_SKIP_FRAMES; i++) expect(s.push(500)).toBeNull(); // slow warm-up is ignored
    let tier = null;
    let n = 0;
    while (!tier && n < 1000) {
      tier = s.push(10);
      n++;
    }
    expect(tier).toBe('high');
    expect(n).toBe(200);
  });
  it('classic keeps today settings in every tier', () => {
    for (const q of ['low', 'medium', 'high'] as const) expect(qualitySettings('classic', q)).toEqual({ maxPixelRatio: 2, shadowSize: 1024 });
    expect(qualitySettings('next', 'low')).toEqual({ maxPixelRatio: 1.25, shadowSize: 0 });
    expect(qualitySettings('next', 'medium')).toEqual({ maxPixelRatio: 1.75, shadowSize: 1024 });
    expect(qualitySettings('next', 'high')).toEqual({ maxPixelRatio: 2, shadowSize: 2048 });
  });
});

describe('new look: moods, post tiers, island, tight camera fit', () => {
  it('chapters map to moods (0 and 1 calm fog, 2 dusk, 3 night); the sandbox is the fog', () => {
    expect(moodForWorld(0)).toBe('fog');
    expect(moodForWorld(1)).toBe('fog');
    expect(moodForWorld(2)).toBe('dusk');
    expect(moodForWorld(3)).toBe('night');
    expect(moodForWorld(undefined)).toBe('fog');
    expect(moodForWorld(null)).toBe('fog');
    expect(MOODS.fog.skyTop).not.toBe(MOODS.dusk.skyTop);
  });

  it('post-processing is next-only and never on low', () => {
    expect(usesPost('classic', 'high')).toBe(false);
    expect(usesPost('next', 'low')).toBe(false);
    expect(usesPost('next', 'medium')).toBe(true);
    expect(usesPost('next', 'high')).toBe(true);
  });

  it('board outline is one closed loop around the patch (12R+6 unit edges)', () => {
    for (const r of [1, 2, 3, 4]) {
      const o = boardOutline(r);
      expect(o).toHaveLength(12 * r + 6);
      let area = 0;
      for (let i = 0; i < o.length; i++) {
        const a = o[i]!;
        const b = o[(i + 1) % o.length]!;
        area += a[0] * b[1] - b[0] * a[1];
      }
      expect(area).toBeGreaterThan(0);
    }
  });

  it('island faces point outward / down and the mesh is small', () => {
    const g = buildIslandGeometry(3, MOODS.fog);
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    let ok = 0;
    let n = 0;
    for (let i = 0; i < pos.count; i += 3) {
      const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
      const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
      const out = nor.getX(i) * cx + nor.getZ(i) * cz;
      n++;
      // Only faces that look sideways *into* the island would be wrong.
      if (!(out < -0.1 && Math.abs(nor.getY(i)) < 0.5)) ok++;
    }
    expect(ok / n).toBeGreaterThan(0.97);
    expect(pos.count / 3).toBeLessThan(4000);
    g.dispose();
  });

  it('tight fit: the board fits the free area at every size, bigger than the circle fit on phones', () => {
    const az = Math.PI / 6 + Math.PI / 2;
    for (const [w, h, ins] of [
      [390, 844, { top: 150, bottom: 240 }],
      [1024, 768, { top: 80, bottom: 150 }],
      [1600, 700, { top: 60, bottom: 100 }],
    ] as const) {
      const t = fitTight({ width: w, height: h, insets: ins, hexRadius: 4, azimuth: az, extraHeight: 1.5 });
      expect(t.unitsPerPx).toBeGreaterThan(0);
      expect(t.elevation).toBeGreaterThanOrEqual(ELEVATION - 1e-9);
      expect(t.elevation).toBeLessThanOrEqual(MAX_TIGHT_ELEVATION + 1e-9);
      // Never zoomed in further than the circle fit would allow vertically: the board still fits width.
      expect(t.halfW * 2).toBeGreaterThanOrEqual(2 * 4 * Math.sqrt(3) * 0.8);
      const c = fitView({ width: w, height: h, insets: ins, boardRadius: 4 * Math.sqrt(3) + 1, extraHeight: 1.5 });
      if (w < h) expect(t.unitsPerPx).toBeLessThanOrEqual(c.unitsPerPx + 1e-9);
    }
    // Wide screens keep the classic elevation; tall phones tilt up to use the free height.
    expect(fitTight({ width: 1600, height: 700, insets: { top: 60, bottom: 100 }, hexRadius: 4, azimuth: az, extraHeight: 1.5 }).elevation).toBeCloseTo(ELEVATION, 5);
    expect(fitTight({ width: 390, height: 844, insets: { top: 150, bottom: 240 }, hexRadius: 4, azimuth: az, extraHeight: 1.5 }).elevation).toBeGreaterThan(ELEVATION);
  });
});

describe('new look: pieces, terrain, water, marble (scope 2)', () => {
  const near = (a: number, b: number, e = 1e-4) => Math.abs(a - b) < e;

  it('rounded trough keeps the floor exactly on the path and the same channel width', async () => {
    const { roundTroughGeometry, troughProfile } = await import('../src/render/troughNext');
    const { TROUGH } = await import('../src/render/trough');
    const { pieceDef } = await import('../src/track/pieces');
    const prof = troughProfile();
    // Lowest point of the channel is at the path (u = 0, v = 0); inner wall meets the rim at innerHalf.
    expect(prof.some((p) => near(p.u, 0) && near(p.v, 0) && !p.bottom)).toBe(true);
    expect(Math.max(...prof.filter((p) => !p.bottom).map((p) => Math.abs(p.u)))).toBeCloseTo(TROUGH.outerHalf, 6);
    for (const type of ['straight', 'curve', 'drop', 'start', 'goal'] as const) {
      for (const path of pieceDef(type).paths) {
        const g = roundTroughGeometry(path.points, -0.04);
        const pos = g.getAttribute('position');
        // Collinear points are dropped (fewer triangles), so every path point must lie on the polyline of
        // floor vertices (the profile's lowest point, one per kept path point), and the ends are kept.
        const n = prof.length;
        const k0 = prof.findIndex((q) => near(q.u, 0) && near(q.v, 0) && !q.bottom);
        // vertices = m * n (top strip) + 2m (underside) + 2n (end caps)
        const m = (pos.count - 2 * n) / (n + 2);
        expect(Number.isInteger(m)).toBe(true);
        const floor: number[][] = [];
        for (let i = 0; i < m; i++) floor.push([pos.getX(i * n + k0), pos.getY(i * n + k0), pos.getZ(i * n + k0)]);
        expect(floor.length).toBeGreaterThanOrEqual(2);
        expect(floor.length).toBeLessThanOrEqual(path.points.length);
        const dist = (p: { x: number; y: number; z: number }, a: number[], b: number[]): number => {
          const ux = b[0]! - a[0]!, uy = b[1]! - a[1]!, uz = b[2]! - a[2]!;
          const len2 = ux * ux + uy * uy + uz * uz || 1;
          const t = Math.min(1, Math.max(0, ((p.x - a[0]!) * ux + (p.y - a[1]!) * uy + (p.z - a[2]!) * uz) / len2));
          return Math.hypot(a[0]! + ux * t - p.x, a[1]! + uy * t - p.y, a[2]! + uz * t - p.z);
        };
        for (const p of path.points) {
          let best = Infinity;
          for (let i = 0; i + 1 < floor.length; i++) best = Math.min(best, dist(p, floor[i]!, floor[i + 1]!));
          expect(best, `${type} floor on path`).toBeLessThan(0.008);
        }
        expect(g.getAttribute('color').count).toBe(pos.count);
        g.dispose();
      }
    }
  });

  it('hills are rounded with the grass top at rockTop; walls are blocks with a flat cap at rockTop', async () => {
    const { hillGeometry, wallGeometry } = await import('../src/render/terrainNext');
    const { rockTop, TILE_TOP } = await import('../src/render/boardMesh');
    for (const h of [1, 2, 3]) {
      const hill = hillGeometry(h);
      hill.computeBoundingBox();
      // Pieces sit at rockTop: the dome may rise only a hair above it, and no more than the plate hides.
      expect(hill.boundingBox!.max.y).toBeGreaterThanOrEqual(rockTop(h));
      expect(hill.boundingBox!.max.y).toBeLessThan(rockTop(h) + 0.05);
      expect(hill.boundingBox!.min.y).toBeLessThan(TILE_TOP);
      const wall = wallGeometry(h);
      wall.computeBoundingBox();
      expect(wall.boundingBox!.max.y).toBeCloseTo(rockTop(h), 5);
      // One course per level: more levels, more blocks.
      if (h > 1) expect(wall.getAttribute('position').count).toBeGreaterThan(wallGeometry(h - 1).getAttribute('position').count);
      // A wall is a different object from a hill: flat shaded blocks (not indexed) vs smooth indexed mound.
      expect(wall.getIndex()).toBeNull();
      expect(hill.getIndex()).not.toBeNull();
    }
  });

  it('water discs tile a hex exactly and carry shore data', async () => {
    const { hexDisc, waterGeometry, WATER_R } = await import('../src/render/waterNext');
    for (const n of [2, 5]) {
      const d = hexDisc(WATER_R, n);
      expect(d.idx.length / 3).toBe(6 * n * n);
      let area = 0;
      for (let i = 0; i < d.idx.length; i += 3) {
        const [a, b, c] = [d.idx[i]!, d.idx[i + 1]!, d.idx[i + 2]!];
        const cross = (d.xz[b * 2]! - d.xz[a * 2]!) * (d.xz[c * 2 + 1]! - d.xz[a * 2 + 1]!) - (d.xz[b * 2 + 1]! - d.xz[a * 2 + 1]!) * (d.xz[c * 2]! - d.xz[a * 2]!);
        expect(cross).toBeLessThan(0); // all wound to face up
        area += Math.abs(cross) / 2;
      }
      expect(area).toBeCloseTo(((3 * Math.sqrt(3)) / 2) * WATER_R * WATER_R, 5);
    }
    const g = waterGeometry([{ x: 1, z: 2, land: [true, false, false, false, false, true] }], -0.1, 3);
    for (const name of ['position', 'normal', 'color', 'aLocal', 'aLandA', 'aLandB']) expect(g.getAttribute(name)).toBeDefined();
    expect(g.getAttribute('position').count).toBe(g.getAttribute('aLocal').count);
    g.dispose();
  });

  it('Gerstner waves are a world-space function: a seam between two water hexes is invisible', async () => {
    const { waterGeometry, waterSample, shoreCalm, GERSTNER, WATER_R } = await import('../src/render/waterNext');
    const A = hexToWorld({ q: 0, r: 0 });
    const B = hexToWorld({ q: 1, r: 0 });
    const land = [true, true, true, true, true, true];
    const gA = waterGeometry([{ x: A.x, z: A.z, land: land.map((_, i) => i !== 0 && i !== 3) }, { x: B.x, z: B.z, land: land.map((_, i) => i !== 0 && i !== 3) }], -0.1, 5);
    const pos = gA.getAttribute('position');
    const shore = gA.getAttribute('aShore');
    const n = pos.count / 2;
    // Vertices of tile A and tile B that sit at the same world point.
    let shared = 0;
    for (let i = 0; i < n; i++) {
      for (let j = n; j < 2 * n; j++) {
        if (Math.hypot(pos.getX(i) - pos.getX(j), pos.getZ(i) - pos.getZ(j)) > 1e-5) continue;
        shared++;
        expect(shore.getX(i)).toBeCloseTo(shore.getX(j), 5);
        for (const t of [0, 1.7, 9.3]) {
          const a = waterSample(pos.getX(i), pos.getZ(i), t, shoreCalm(shore.getX(i)));
          const b = waterSample(pos.getX(j), pos.getZ(j), t, shoreCalm(shore.getX(j)));
          for (const k of ['dx', 'dy', 'dz', 'nx', 'ny', 'nz'] as const) expect(a[k]).toBeCloseTo(b[k], 5);
        }
      }
    }
    expect(shared).toBeGreaterThanOrEqual(6); // the whole shared edge: 5 segments, 6 vertices
    // The same world point seen from either tile's local frame gives the same height and normal.
    const w = { x: (A.x + B.x) / 2 + 0.013, z: (A.z + B.z) / 2 - 0.021 };
    for (const t of [0.4, 3.1]) {
      const fromA = waterSample(A.x + (w.x - A.x), A.z + (w.z - A.z), t, 1);
      const fromB = waterSample(B.x + (w.x - B.x), B.z + (w.z - B.z), t, 1);
      expect(fromA.dy).toBeCloseTo(fromB.dy, 9);
      expect(fromA.nx).toBeCloseTo(fromB.nx, 9);
      expect(fromA.nz).toBeCloseTo(fromB.nz, 9);
    }
    gA.dispose();
    expect(WATER_R).toBe(1);
    // Four waves from four different directions; tiny, so tiles still read flat; unit normals.
    expect(GERSTNER.length).toBe(4);
    expect(new Set(GERSTNER.map((g) => g.dx.toFixed(2))).size).toBe(4);
    const amp = GERSTNER.reduce((s2, g) => s2 + g.a, 0);
    expect(amp).toBeLessThan(0.05);
    let maxY = 0;
    let minNy = 1;
    for (let x = -3; x < 3; x += 0.37) {
      for (let z = -3; z < 3; z += 0.41) {
        for (const t of [0, 2.2, 5.5]) {
          const s3 = waterSample(x, z, t);
          maxY = Math.max(maxY, Math.abs(s3.dy));
          minNy = Math.min(minNy, s3.ny);
          expect(Math.hypot(s3.nx, s3.ny, s3.nz)).toBeCloseTo(1, 6);
        }
      }
    }
    expect(maxY).toBeLessThanOrEqual(amp + 1e-9);
    expect(maxY).toBeGreaterThan(amp * 0.5);
    expect(minNy).toBeGreaterThan(0.8);
    // Calm near the shore.
    expect(shoreCalm(0)).toBeLessThan(shoreCalm(0.5));
    expect(shoreCalm(2)).toBe(1);
  });

  it('water is deeper in the middle of a pond than at the shore, measured across hexes', async () => {
    const { waterGeometry, distanceToShore, shoreSegments, depthTint } = await import('../src/render/waterNext');
    const { Color } = await import('three');
    // A row of three water hexes: land only on the two outer ends and the long sides.
    const cells = [-1, 0, 1].map((q) => ({ q, ...hexToWorld({ q, r: 0 }) }));
    const hexes = cells.map((c, i) => ({ x: c.x, z: c.z, land: [false, true, true, i === 0 ? true : false, true, true] }));
    // Side 0 of hex i faces hex i+1 (water), side 3 faces hex i-1.
    hexes[2]!.land[0] = true;
    const segs = shoreSegments(hexes);
    expect(distanceToShore(hexes[1]!.x, hexes[1]!.z, segs)).toBeGreaterThan(0.8);
    expect(distanceToShore(hexes[1]!.x, hexes[1]!.z, segs)).toBeGreaterThan(distanceToShore(hexes[0]!.x, hexes[0]!.z, segs) - 1e-9);
    const g = waterGeometry(hexes, -0.1, 4);
    const sh = g.getAttribute('aShore');
    let max = 0;
    let min = 99;
    for (let i = 0; i < sh.count; i++) {
      max = Math.max(max, sh.getX(i));
      min = Math.min(min, sh.getX(i));
    }
    expect(min).toBeCloseTo(0, 5);
    expect(max).toBeGreaterThan(0.8);
    const near = depthTint(0.02, new Color()).clone();
    const deep = depthTint(0.9, new Color()).clone();
    expect(deep.b - deep.g).toBeGreaterThan(near.b - near.g); // deeper = bluer, shore = greener (turquoise)
    expect(deep.r).toBeLessThan(near.r);
    g.dispose();
  });

  it('every mood has three clearly distinguishable ground tiles (players read them) in muted tones', async () => {
    const { tilePalette } = await import('../src/render/boardNext');
    const { Color } = await import('three');
    for (const mood of ['fog', 'dusk', 'night'] as const) {
      const tiles = tilePalette(mood);
      expect(tiles).toHaveLength(3);
      for (let i = 0; i < 3; i++) {
        for (let j = i + 1; j < 3; j++) {
          const a = new Color(tiles[i]!);
          const b = new Color(tiles[j]!);
          const d = Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
          expect(d, `${mood} ${i}-${j}`).toBeGreaterThan(0.025);
        }
        // Muted: no tile is a saturated primary.
        const hsl = { h: 0, s: 0, l: 0 };
        new Color(tiles[i]!).getHSL(hsl);
        expect(hsl.s, `${mood} ${i} saturation`).toBeLessThan(0.45);
      }
    }
  });

  it('the island is a clean plinth: one flat apron around the tiles, then near-vertical stone', () => {
    const g = buildIslandGeometry(3, MOODS.fog);
    const pos = g.getAttribute('position');
    let minY = 0;
    for (let i = 0; i < pos.count; i++) minY = Math.min(minY, pos.getY(i));
    expect(minY).toBeLessThan(-4);
    expect(minY).toBeGreaterThan(-5);
    g.dispose();
  });

  it('piece materials follow the tier: satin ceramic (light clearcoat) on medium/high, none on low; glass lift tube stays transparent', async () => {
    const { NextPieces } = await import('../src/render/pieceNext');
    const { PieceMeshFactory } = await import('../src/render/pieceMesh');
    const types = ['start', 'goal', 'straight', 'curve', 'drop', 'lift', 'cannon', 'catcher', 'trampoline'] as const;
    for (const q of ['low', 'medium', 'high'] as const) {
      const np = new NextPieces(q, null);
      for (const t of types) {
        const a = np.create(t);
        const b = np.create(t);
        // Geometry and materials are cached and shared between views of the same type.
        const ma = a.group.children.find((c) => (c as { geometry?: unknown }).geometry) as import('three').Mesh;
        const mb = b.group.children.find((c) => (c as { geometry?: unknown }).geometry) as import('three').Mesh;
        expect(ma.geometry).toBe(mb.geometry);
        expect(ma.material).toBe(mb.material);
        a.setSupport(1.2);
        const mats = new Set<unknown>();
        a.group.traverse((o) => {
          const m = (o as import('three').Mesh).material;
          if (m) mats.add(m);
        });
        for (const m of mats as Set<import('three').MeshPhysicalMaterial>) {
          expect(m.transmission ?? 0).toBe(0); // pieces never use transmission
          if (q === 'low') expect(m.isMeshPhysicalMaterial).toBeFalsy();
        }
        if (q !== 'low') expect([...mats].some((m) => (m as import('three').MeshPhysicalMaterial).clearcoat > 0.2)).toBe(true);
      }
      np.dispose();
    }
    const f = new PieceMeshFactory();
    expect(f.setStyle('classic', 'high', null)).toBe(false);
    expect(f.setStyle('next', 'high', null)).toBe(true);
    expect(f.setStyle('next', 'high', null)).toBe(false);
    expect(f.setStyle('next', 'low', null)).toBe(true);
    expect(f.setStyle('classic', 'low', null)).toBe(true);
    f.dispose();
  });

  it('glass marble: clear shell over a small colour core on medium/high, never transmissive (it re-draws the scene); reflective sphere on low', async () => {
    const { buildNextMarble } = await import('../src/render/marbleNext');
    const hi = buildNextMarble('high', null);
    const m = hi.material as import('three').MeshPhysicalMaterial;
    expect(m.transmission ?? 0).toBe(0);
    expect(m.transparent).toBe(true);
    expect(hi.core).not.toBeNull();
    hi.dispose();
    const lo = buildNextMarble('low', null);
    expect((lo.material as import('three').MeshPhysicalMaterial).transmission ?? 0).toBe(0);
    expect((lo.material as import('three').MeshPhysicalMaterial).isMeshPhysicalMaterial).toBeFalsy();
    expect(lo.core).toBeNull();
    lo.dispose();
  });
});

// ---------------------------------------------------------------------------
// Scope 3: motion and juice
// ---------------------------------------------------------------------------

describe('aim preview', () => {
  const rots = [0, 1, 2, 3, 4, 5] as const;
  const ahead = (h: { q: number; r: number }, side: number, n: number) => {
    let cur = h;
    for (let i = 0; i < n; i++) cur = neighbor(cur, side as 0 | 1 | 2 | 3 | 4 | 5);
    return cur;
  };

  for (const rot of rots) {
    it(`cannon at rotation ${rot} lands 3 hexes ahead at the catcher mouth height`, () => {
      const cannon: Placement = { id: 'c', type: 'cannon', q: 1, r: -1, level: 1, rot };
      const aim = aimFor(cannon, [cannon])!;
      expect(aim.landHex).toEqual(ahead({ q: 1, r: -1 }, rot, 3));
      expect(aim.landLevel).toBe(1);
      const base = hexToWorld(aim.landHex, 1);
      expect(aim.landing.x).toBeCloseTo(base.x, 3);
      expect(aim.landing.z).toBeCloseTo(base.z, 3);
      expect(aim.landing.y).toBeCloseTo(base.y + CATCHER_MOUTH, 3);
      expect(aim.hit).toBe(false);
    });

    it(`trampoline at rotation ${rot} lands 2 hexes ahead, 1 level up`, () => {
      const t: Placement = { id: 't', type: 'trampoline', q: 0, r: 0, level: 0, rot };
      const aim = aimFor(t, [t])!;
      expect(aim.landHex).toEqual(ahead({ q: 0, r: 0 }, rot, 2));
      expect(aim.landLevel).toBe(1);
      const base = hexToWorld(aim.landHex, 1);
      expect(aim.landing.y).toBeCloseTo(base.y + CATCHER_MOUTH, 3);
    });
  }

  it('the ring is green only when a catcher at the right level (or the goal) is there', () => {
    const cannon: Placement = { id: 'c', type: 'cannon', q: 0, r: 0, level: 0, rot: 0 };
    const spot = ahead({ q: 0, r: 0 }, 0, 3);
    const catcher = (level: number): Placement => ({ id: 'k', type: 'catcher', q: spot.q, r: spot.r, level, rot: 0 });
    expect(aimFor(cannon, [cannon, catcher(0)])!.hit).toBe(true);
    expect(aimFor(cannon, [cannon, catcher(1)])!.hit).toBe(false);
    expect(aimFor(cannon, [cannon, { id: 'g', type: 'goal', q: spot.q, r: spot.r, level: 0, rot: 0 }])!.hit).toBe(true);
    expect(aimFor(cannon, [cannon, { id: 's', type: 'straight', q: spot.q, r: spot.r, level: 0, rot: 0 }])!.hit).toBe(false);
    expect(aimFor({ id: 's', type: 'straight', q: 0, r: 0, level: 0, rot: 0 }, [])).toBeNull();
  });

  it('dots lie on the real simulated flight (w2-02 solution)', () => {
    const lv = LEVELS.find((l) => l.id === 'w2-02')!;
    const pieces = [...lv.fixed, ...lv.solution];
    const result = simulate({ pieces, terrain: lv.terrain }, { radius: lv.radius });
    expect(result.outcome).toBe('goal');
    const launch = result.events.find((e) => e.kind === 'launch')!;
    const cannon = pieces.find((p) => p.id === launch.pieceId)!;
    const aim = aimFor(cannon, pieces)!;
    expect(aim.hit).toBe(true);
    const air = result.trail.slice(launch.tick);
    for (const d of aim.points) {
      let best = Infinity;
      for (const p of air) best = Math.min(best, Math.hypot(p.x - d.x, p.y - d.y, p.z - d.z));
      expect(best).toBeLessThan(0.07);
    }
    const catchEv = result.events.find((e) => e.kind === 'catch')!;
    expect(Math.hypot(catchEv.pos.x - aim.landing.x, catchEv.pos.z - aim.landing.z)).toBeLessThan(0.12);
  });
});

describe('EventFx', () => {
  const ev = (kind: SimEvent['kind'], pieceId: string | null = null, pieceType: SimEvent['pieceType'] = null): SimEvent => ({
    tick: 0,
    kind,
    pieceId,
    pieceType,
    pos: { x: 0, y: 0, z: 0 },
    speed: 1,
  });

  it('maps every event kind to effects', () => {
    expect(fxFor(ev('launch'))).toEqual(expect.arrayContaining(['cannon-recoil', 'smoke', 'shake', 'slowmo']));
    expect(fxFor(ev('bounce'))).toEqual(expect.arrayContaining(['tramp-rebound', 'slowmo']));
    expect(fxFor(ev('catch'))).toContain('catcher-swirl');
    expect(fxFor(ev('land'))).toContain('dust');
    expect(fxFor(ev('goal'))).toEqual(expect.arrayContaining(['solve-ripple', 'orbit']));
    expect(fxFor(ev('splash'))).toEqual(expect.arrayContaining(['splash']));
    expect(fxFor(ev('hit-wall'))).toEqual(expect.arrayContaining(['bonk']));
    expect(fxFor(ev('fell'))).toContain('dust');
    expect(fxFor(ev('enter-piece', 'a', 'straight'))).toEqual([]);
    expect(fxFor(ev('enter-piece', 'a', 'lift'))).toEqual(expect.arrayContaining(['lift-spin']));
  });

  it('has no leftover eyes effects', () => {
    const kinds: SimEvent['kind'][] = ['enter-piece', 'take-off', 'launch', 'bounce', 'catch', 'land', 'goal', 'splash', 'hit-wall', 'bell', 'wrong-tune', 'fell', 'stuck', 'timeout'];
    for (const k of kinds) expect(fxFor(ev(k)).some((f) => f.startsWith('eyes') || f === ('confetti' as string))).toBe(false);
  });

  it('keeps the lift spinning until the marble is on another piece', () => {
    const seen: string[] = [];
    const fx = new EventFx((name, e) => seen.push(`${name}@${e.pieceId}`));
    fx.dispatch(ev('enter-piece', 'lift1', 'lift'));
    expect(seen).toContain('lift-spin@lift1');
    seen.length = 0;
    fx.dispatch(ev('enter-piece', 'lift1', 'lift'));
    expect(seen.some((s) => s.startsWith('lift-idle'))).toBe(false);
    seen.length = 0;
    fx.dispatch(ev('enter-piece', 's2', 'straight'));
    expect(seen[0]).toBe('lift-idle@lift1');
    seen.length = 0;
    fx.dispatch(ev('enter-piece', 's3', 'straight'));
    expect(seen.some((s) => s.startsWith('lift-idle'))).toBe(false);
  });

  it('pumps every new event from a playback exactly once', () => {
    const events = [ev('enter-piece', 'a', 'start'), ev('launch', 'c', 'cannon')];
    const sim = new FakeSim(100);
    (sim as { eventsSoFar?: readonly SimEvent[] }).eventsSoFar = events;
    const pb = new Playback({ pieces: [] }, 4, () => sim);
    const names: string[] = [];
    const fx = new EventFx((n) => names.push(n));
    expect(fx.pump(pb)).toBe(2);
    expect(names).toContain('cannon-recoil');
    expect(fx.pump(pb)).toBe(0);
    events.push(ev('land', 'k', 'catcher'));
    expect(fx.pump(pb)).toBe(1);
  });

  it('events never change the simulation: a run is identical with or without a listener', () => {
    const lv = LEVELS.find((l) => l.id === 'w2-02')!;
    const layout = { pieces: [...lv.fixed, ...lv.solution], terrain: lv.terrain };
    const a = simulate(layout, { radius: lv.radius });
    const pb = new Playback(layout, lv.radius);
    const fx = new EventFx(() => {});
    let guard = 0;
    while (pb.running && guard++ < 5000) {
      pb.advance(1 / 60);
      fx.pump(pb);
    }
    expect(pb.outcome).toBe(a.outcome);
  });
});

describe('build and camera curves', () => {
  it('drop-in falls from 0.6, squashes, and ends at rest', () => {
    const p = { dy: 0, sx: 1, sy: 1 };
    expect(dropPose(0, p).dy).toBeCloseTo(0.6, 5);
    expect(dropPose(DROP_MS / 2, p).dy).toBeGreaterThan(0);
    const impact = dropPose(150, { ...p });
    expect(impact.dy).toBeCloseTo(0, 5);
    expect(impact.sy).toBeLessThan(0.85);
    expect(impact.sx).toBeGreaterThan(1);
    const end = dropPose(DROP_MS, p);
    expect([end.dy, end.sx, end.sy]).toEqual([0, 1, 1]);
  });

  it('turn spring overshoots then lands exactly', () => {
    let max = 0;
    for (let k = 0; k <= 1; k += 0.01) max = Math.max(max, springTurn(k));
    expect(max).toBeGreaterThan(1.03);
    expect(max).toBeLessThan(1.2);
    expect(springTurn(0)).toBe(0);
    expect(springTurn(1)).toBe(1);
  });

  it('pop-out shrinks to nothing', () => {
    expect(popScale(0)).toBe(1);
    expect(popScale(POP_MS)).toBe(0);
  });

  /** Run a SlowMo at 60 fps real time until it is idle again; returns the trace. */
  const runSlow = (kind: 'launch' | 'bounce', flightS: number, releaseAtSim?: number) => {
    const s = new SlowMo();
    s.trigger(kind, flightS);
    const trace: Array<{ real: number; sim: number; rate: number; phase: string }> = [];
    let real = 0;
    let sim = 0;
    let released = false;
    while (s.phase !== 'idle' && real < 20) {
      if (!released && releaseAtSim !== undefined && sim >= releaseAtSim) {
        s.release();
        released = true;
      }
      sim += s.step(1 / 60);
      real += 1 / 60;
      trace.push({ real, sim, rate: s.rate, phase: s.phase });
    }
    return { s, trace, real, sim };
  };

  it('slow motion eases in over ~150 ms, holds until the predicted landing, eases out over ~300 ms and returns to 1', () => {
    const { trace, sim, real } = runSlow('launch', 1.25);
    const target = SLOW_PROFILE.launch.rate;
    // Ease in: monotone down, reaching the target within SLOW_IN_S (+ a frame).
    const inPart = trace.filter((t) => t.real <= SLOW_IN_S + 1 / 60);
    for (let i = 1; i < inPart.length; i++) expect(inPart[i]!.rate).toBeLessThanOrEqual(inPart[i - 1]!.rate + 1e-9);
    expect(inPart[inPart.length - 1]!.rate).toBeCloseTo(target, 3);
    // Hold: the rate stays at the target while the marble covers the hold part of the flight.
    const hold = slowHoldSim('launch', 1.25);
    expect(hold).toBeGreaterThan(0.45);
    expect(hold).toBeLessThan(1.25 * 0.7); // ends around the apex, never after most of the flight
    const held = trace.filter((t) => t.phase === 'hold');
    expect(held.length).toBeGreaterThan(60);
    for (const t of held) expect(t.rate).toBeCloseTo(target, 6);
    const holdEnd = held[held.length - 1]!;
    expect(holdEnd.sim).toBeGreaterThanOrEqual(hold - 0.02);
    expect(holdEnd.sim).toBeLessThan(hold + 0.02);
    // Ease out: monotone up over about SLOW_OUT_S, ending at exactly 1 and idle.
    const out = trace.filter((t) => t.phase === 'out' || (t.phase === 'idle' && t.rate === 1));
    for (let i = 1; i < out.length; i++) expect(out[i]!.rate).toBeGreaterThanOrEqual(out[i - 1]!.rate - 1e-9);
    expect(trace[trace.length - 1]!.rate).toBe(1);
    expect(real - holdEnd.real).toBeLessThan(SLOW_OUT_S + 2 / 60);
    expect(real - holdEnd.real).toBeGreaterThan(SLOW_OUT_S - 2 / 60);
    // The moment is over before the marble lands, so the landing plays at full speed.
    expect(sim).toBeLessThan(1.25);
    expect(real).toBeGreaterThan(sim * 1.5); // really slowed
  });

  it('the hold comes from the predicted flight, is shorter for a bounce, and is capped in real time', () => {
    expect(slowHoldSim('launch', 1.25)).toBeGreaterThan(slowHoldSim('launch', 0.8));
    expect(slowHoldSim('launch', 5)).toBeLessThanOrEqual(2.4 * SLOW_PROFILE.launch.rate + 1e-9);
    const cannon = runSlow('launch', 1.25);
    const tramp = runSlow('bounce', 1.1);
    expect(tramp.real).toBeLessThan(cannon.real);
    expect(SLOW_PROFILE.bounce.rate).toBeGreaterThan(SLOW_PROFILE.launch.rate);
  });

  it('release() (the flight ended early) starts the ease-out at once, also during the ease-in', () => {
    const early = runSlow('launch', 1.25, 0.1);
    const full = runSlow('launch', 1.25);
    expect(early.real).toBeLessThan(full.real);
    expect(early.trace[early.trace.length - 1]!.rate).toBe(1);
    const s = new SlowMo();
    s.trigger('launch', 1.25);
    s.step(0.05);
    s.release();
    expect(s.phase).toBe('out');
    const idle = new SlowMo();
    idle.release();
    expect(idle.phase).toBe('idle');
  });

  it('slow motion only scales playback time: disabled it is the identity, and depth tracks the rate', () => {
    const off = new SlowMo();
    off.enabled = false;
    off.trigger('launch', 1.25);
    expect(off.step(0.1)).toBeCloseTo(0.1, 6);
    expect(off.depth).toBe(0);
    const s = new SlowMo();
    expect(s.depth).toBe(0);
    s.trigger('bounce', 1.1);
    for (let i = 0; i < 30; i++) s.step(1 / 60);
    expect(s.depth).toBeCloseTo(1, 3);
    s.cancel();
    expect(s.rate).toBe(1);
    expect(s.depth).toBe(0);
  });

  it('a real w2-02 run slows at the launch, is back to full speed for the landing, and keeps the result', () => {
    const lv = LEVELS.find((l) => l.id === 'w2-02')!;
    const layout = { pieces: [...lv.fixed, ...lv.solution], terrain: lv.terrain };
    const plain = simulate(layout, { radius: lv.radius });
    const slow = new SlowMo();
    const pb = new Playback(layout, lv.radius);
    let phaseAtCatch = '';
    let slowSeen = false;
    const fx = new EventFx((name, e) => {
      if (name === 'slowmo') {
        const cannon = layout.pieces.find((p) => p.id === e.pieceId)!;
        slow.trigger('launch', aimFor(cannon, layout.pieces)!.flightS);
      }
      if (name === 'slowmo-end') slow.release();
      if (e.kind === 'catch' || e.kind === 'goal') phaseAtCatch ||= `${slow.phase}:${slow.rate.toFixed(2)}`;
    });
    let guard = 0;
    while (pb.running && guard++ < 20000) {
      pb.advance(slow.step(1 / 60));
      fx.pump(pb);
      if (slow.rate < 0.3) slowSeen = true;
    }
    expect(slowSeen).toBe(true);
    expect(pb.outcome).toBe(plain.outcome);
    expect(pb.trailCount).toBeGreaterThan(10);
    // By the time the marble is caught the clock has eased back (out or idle, never still held).
    expect(phaseAtCatch).not.toMatch(/^hold|^in/);
    expect(slow.phase).toBe('idle');
  });

  it('the aim preview reports the predicted flight time', () => {
    const c: Placement = { id: 'c', type: 'cannon', q: 0, r: 0, level: 0, rot: 0 };
    const t: Placement = { id: 't', type: 'trampoline', q: 0, r: 0, level: 0, rot: 0 };
    expect(aimFor(c, [c])!.flightS).toBeGreaterThan(1.1);
    expect(aimFor(c, [c])!.flightS).toBeLessThan(1.4);
    expect(aimFor(t, [t])!.flightS).toBeGreaterThan(0.95);
    expect(aimFor(t, [t])!.flightS).toBeLessThan(1.25);
  });

  it('slow-motion cues for sound: start on launch/bounce, end on whatever ends the flight', () => {
    const cues: string[] = [];
    const sunk: string[] = [];
    const fx = new EventFx((name) => sunk.push(name));
    const off = fx.onSlowMo((c) => cues.push(`${c.phase}:${c.kind}:${c.ev.kind}`));
    const mk = (kind: SimEvent['kind']): SimEvent => ({ tick: 1, kind, pieceId: 'c', pieceType: null, pos: { x: 0, y: 0, z: 0 }, speed: 1 });
    fx.dispatch(mk('land')); // no moment running: no cue
    fx.dispatch(mk('launch'));
    fx.dispatch(mk('catch'));
    fx.dispatch(mk('bounce'));
    fx.dispatch(mk('splash'));
    fx.dispatch(mk('land'));
    expect(cues).toEqual(['start:launch:launch', 'end:launch:catch', 'start:bounce:bounce', 'end:bounce:splash']);
    expect(sunk).toContain('slowmo-end');
    off();
    fx.dispatch(mk('launch'));
    expect(cues.length).toBe(4);
  });

  it('push-in: zooms to 1.5, locks on the marble, slides to the landing spot, and settles back', () => {
    const cam = new RunCamera();
    cam.follow();
    const from = { x: 0, y: 1, z: 0 };
    const landing = { x: 5, y: 1, z: 0 };
    cam.startShot(from, landing);
    cam.setPush(1);
    for (let i = 0; i < 120; i++) cam.update(1 / 60, { x: 0.2, y: 1, z: 0 });
    expect(cam.zoom).toBeGreaterThan(PUSH_ZOOM - 0.02);
    expect(cam.zoom).toBeLessThanOrEqual(PUSH_ZOOM + 1e-6);
    expect(cam.fx).toBeCloseTo(0.2, 1); // locked on the marble at the start
    // Late in the flight the focus has moved toward the landing spot, keeping it in frame.
    for (let i = 0; i < 120; i++) cam.update(1 / 60, { x: 4.5, y: 1, z: 0 });
    expect(cam.fx).toBeGreaterThan(4.4);
    expect(cam.shotProgress({ x: 4.5, y: 1, z: 0 })).toBeCloseTo(0.9, 5);
    // Without a camera (reduced motion) nothing moves.
    const calm = new RunCamera();
    calm.enabled = false;
    calm.follow();
    calm.startShot(from, landing);
    calm.setPush(1);
    for (let i = 0; i < 60; i++) calm.update(1 / 60, { x: 1, y: 1, z: 0 });
    expect([calm.zoom, calm.push]).toEqual([1, 0]);
    // Easing out returns to the follow zoom.
    cam.setPush(0);
    for (let i = 0; i < 300; i++) cam.update(1 / 60, { x: 4.5, y: 1, z: 0 });
    expect(cam.zoom).toBeCloseTo(FOLLOW_ZOOM, 2);
    expect(cam.push).toBe(0);
  });

  it('follow cam stays near the board, orbit is at most 60 degrees, and release settles exactly', () => {
    const cam = new RunCamera();
    cam.follow();
    for (let i = 0; i < 300; i++) cam.update(1 / 60, { x: 4, y: 1, z: -3 });
    expect(cam.zoom).toBeCloseTo(FOLLOW_ZOOM, 2);
    expect(Math.hypot(cam.fx, cam.fz)).toBeLessThan(5);
    cam.startOrbit({ x: 1, y: 0, z: 1 });
    for (let i = 0; i < 200; i++) cam.update(1 / 60, null);
    expect(cam.orbit).toBeGreaterThan(0.5);
    expect(cam.orbit).toBeLessThanOrEqual((60 * Math.PI) / 180);
    cam.release();
    for (let i = 0; i < 400; i++) cam.update(1 / 60, null);
    expect([cam.fx, cam.fy, cam.fz, cam.zoom, cam.orbit]).toEqual([0, 0, 0, 1, 0]);
    expect(cam.active).toBe(false);
  });

  it('reduced motion keeps the camera still', () => {
    const cam = new RunCamera();
    cam.enabled = false;
    cam.follow();
    cam.startOrbit({ x: 1, y: 0, z: 1 });
    cam.update(0.5, { x: 3, y: 0, z: 3 });
    expect(cam.active).toBe(false);
  });

  it('shake decays to nothing', () => {
    const sh = new Shake();
    sh.kick(0.05);
    for (let i = 0; i < 120; i++) sh.update(1 / 60);
    expect(sh.active).toBe(false);
    expect([sh.x, sh.y]).toEqual([0, 0]);
  });
});

// ---------------------------------------------------------------------------
// Scope 5: adaptive quality and the phone default
// ---------------------------------------------------------------------------

describe('adaptive quality', () => {
  /** Feed `ms` of frames of `dt` each; returns every tier change it reported. */
  const feed = (a: AdaptiveTier, dt: number, ms: number): string[] => {
    const out: string[] = [];
    for (let t = 0; t < ms; t += dt) {
      const r = a.push(dt);
      if (r) out.push(r);
    }
    return out;
  };
  const settleAndWindow = ADAPT_SETTLE_MS + ADAPT_WINDOW_MS + 100;

  it('keeps the tier while frames are fast', () => {
    const a = new AdaptiveTier('high');
    expect(feed(a, 16.7, 20000)).toEqual([]);
    expect(a.tier).toBe('high');
  });

  it('drops one tier after ~2 s of slow frames, then again, and stops at low', () => {
    const a = new AdaptiveTier('high');
    expect(feed(a, 26, settleAndWindow)).toEqual(['medium']);
    expect(a.drops).toBe(1);
    expect(feed(a, 26, settleAndWindow)).toEqual(['low']);
    expect(feed(a, 40, 20000)).toEqual([]);
    expect(a.tier).toBe('low');
    expect(a.drops).toBe(2);
  });

  it('does not drop on a short hitch, and ignores tab-switch gaps', () => {
    const a = new AdaptiveTier('medium');
    feed(a, 16.7, ADAPT_SETTLE_MS + 500);
    feed(a, 60, 300); // a short hiccup
    expect(feed(a, 16.7, 6000)).toEqual([]);
    expect(a.push(5000)).toBeNull(); // tab was hidden for 5 s
    expect(a.tier).toBe('medium');
  });

  it('never goes up, even when frames get fast again', () => {
    const a = new AdaptiveTier('medium');
    expect(feed(a, 30, settleAndWindow)).toEqual(['low']);
    expect(feed(a, 8, 30000)).toEqual([]);
    expect(a.tier).toBe('low');
  });

  it('waits for the rebuild to settle after a drop before judging again', () => {
    const a = new AdaptiveTier('high');
    feed(a, 30, settleAndWindow);
    // Within the settle time slow frames are not counted.
    expect(feed(a, 30, ADAPT_SETTLE_MS - 100)).toEqual([]);
  });

  it('phones (finger + small screen) start at medium; tablets and desktops are measured', () => {
    expect(phoneDefault({ coarsePointer: true, shortSide: 390 })).toBe('medium');
    expect(phoneDefault({ coarsePointer: true, shortSide: 430 })).toBe('medium');
    expect(phoneDefault({ coarsePointer: true, shortSide: 820 })).toBeNull();
    expect(phoneDefault({ coarsePointer: false, shortSide: 390 })).toBeNull();
    expect(phoneDefault({ coarsePointer: false, shortSide: 1080 })).toBeNull();
  });
});
