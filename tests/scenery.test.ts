import { describe, expect, it } from 'vitest';
import { Mesh, InstancedMesh, type Object3D } from 'three';
import { buildScenery, TIER_FRACTION, type Placement } from '../src/render/scenery';
import { hexDistance, hexToWorld, worldToHex } from '../src/core/hex';
import type { TerrainTile } from '../src/core/types';
import type { Quality } from '../src/render/settings';

const terrain: TerrainTile[] = [
  { q: 1, r: 0, kind: 'water' },
  { q: 2, r: -1, kind: 'water' },
  { q: -2, r: 1, kind: 'rock', height: 1, style: 'hill' },
  { q: 0, r: 2, kind: 'rock', height: 2, style: 'hill' },
  { q: 1, r: 1, kind: 'rock', height: 2, style: 'wall' },
  { q: -1, r: -1, kind: 'void' },
];

const build = (quality: Quality, seed = 'w1-l3', mood: 'fog' | 'dusk' | 'night' = 'fog', radius = 3) =>
  buildScenery({ radius, terrain, mood, quality, seed });

const meshes = (g: Object3D): InstancedMesh[] => {
  const out: InstancedMesh[] = [];
  g.traverse((o) => {
    if ((o as InstancedMesh).isInstancedMesh) out.push(o as InstancedMesh);
  });
  return out;
};

const matrices = (g: Object3D): number[][] => meshes(g).map((m) => Array.from(m.instanceMatrix.array.slice(0, m.count * 16)));

describe('scenery', () => {
  it('is deterministic for a seed and differs between seeds', () => {
    const a = build('high');
    const b = build('high');
    expect(matrices(a.group)).toEqual(matrices(b.group));
    const c = build('high', 'other-level');
    expect(matrices(c.group)).not.toEqual(matrices(a.group));
    [a, b, c].forEach((s) => s.dispose());
  });

  it('never stands on a playable hex, except tiny hilltop tufts on hills', () => {
    for (const mood of ['fog', 'dusk', 'night'] as const) {
      for (const radius of [3, 4]) {
        const s = build('high', 'x' + radius, mood, radius);
        const ps = s.group.userData.placements as Placement[];
        expect(ps.length).toBeGreaterThan(10); // sparse, but never empty
        for (const p of ps) {
          const h = worldToHex(p.x, p.z);
          if (hexDistance(h, { q: 0, r: 0 }) > radius) continue;
          // Inside the board: must be a hill tuft on its own hex.
          expect(p.hill, `${p.kind} at ${p.x},${p.z}`).toBeDefined();
          expect(p.hill).toEqual({ q: h.q, r: h.r });
          const tile = terrain.find((t) => t.q === h.q && t.r === h.r)!;
          expect(tile.kind).toBe('rock');
          expect(tile.style).not.toBe('wall');
          expect(['tuft', 'flower']).toContain(p.kind);
          const c = hexToWorld(h);
          const d = Math.hypot(p.x - c.x, p.z - c.z);
          expect(d).toBeGreaterThanOrEqual(0.95 * 0.6);
          expect(p.height).toBeLessThanOrEqual(0.12);
        }
        // Rim props keep clear of the hexes by a good margin.
        for (const p of ps) {
          if (p.hill) continue;
          const h = worldToHex(p.x, p.z);
          expect(hexDistance(h, { q: 0, r: 0 })).toBeGreaterThan(radius);
        }
        s.dispose();
      }
    }
  });

  it('is sparse and sculptural: no bushes or flowers on the rim, a few tall grasses, stones, at most a handful of trees', () => {
    for (const mood of ['fog', 'dusk', 'night'] as const) {
      const s = build('high', 'sparse-' + mood, mood, 4);
      const ps = (s.group.userData.placements as Placement[]).filter((p) => !p.hill);
      expect(ps.some((p) => p.kind === 'bush' || p.kind === 'flower')).toBe(false);
      expect(ps.filter((p) => p.kind === 'tree' || p.kind === 'pine').length).toBeLessThanOrEqual(8);
      expect(ps.length).toBeLessThan(45);
      s.dispose();
    }
  });

  it('has hilltop tufts on hills only', () => {
    const s = build('high');
    const ps = s.group.userData.placements as Placement[];
    const hills = ps.filter((p) => p.hill);
    expect(hills.length).toBeGreaterThan(0);
    expect(hills.every((p) => (p.hill!.q === -2 && p.hill!.r === 1) || (p.hill!.q === 0 && p.hill!.r === 2))).toBe(true);
    s.dispose();
  });

  it('respects the draw-call and triangle budgets and the tier fractions', () => {
    const counts: Record<string, number> = {};
    for (const mood of ['fog', 'dusk', 'night'] as const) {
      for (const radius of [3, 4]) {
        for (const q of ['low', 'medium', 'high'] as const) {
          const s = build(q, 'budget', mood, radius);
          let calls = 0;
          s.group.traverse((o) => {
            if ((o as Mesh).isMesh) calls++;
          });
          expect(calls).toBeLessThanOrEqual(10);
          expect(s.stats.drawCalls).toBe(calls);
          expect(s.stats.triangles).toBeLessThanOrEqual(15000);
          counts[`${mood}${radius}${q}`] = s.stats.props;
          s.dispose();
        }
        const lo = counts[`${mood}${radius}low`]!;
        const me = counts[`${mood}${radius}medium`]!;
        const hi = counts[`${mood}${radius}high`]!;
        expect(lo).toBeLessThan(me);
        expect(me).toBeLessThan(hi);
        expect(lo / hi).toBeGreaterThan(TIER_FRACTION.low - 0.12);
        expect(lo / hi).toBeLessThan(TIER_FRACTION.low + 0.12);
        expect(me / hi).toBeGreaterThan(TIER_FRACTION.medium - 0.12);
        expect(me / hi).toBeLessThan(TIER_FRACTION.medium + 0.12);
      }
    }
  });

  it('casts no shadows on any tier (shadow pass budget) and flags swaying meshes', () => {
    const lo = build('medium');
    const hi = build('high');
    let loShadow = 0;
    let hiShadow = 0;
    lo.group.traverse((o) => (loShadow += (o as Mesh).castShadow ? 1 : 0));
    hi.group.traverse((o) => (hiShadow += (o as Mesh).castShadow ? 1 : 0));
    expect(loShadow).toBe(0);
    expect(hiShadow).toBe(0);
    const swaying = meshes(hi.group).filter((m) => m.userData.sway).map((m) => m.name);
    expect(swaying).toEqual(expect.arrayContaining(['scenery-tuft']));
    lo.dispose();
    hi.dispose();
  });

  it('update does not throw and dispose frees geometries and materials', () => {
    const s = build('high');
    s.update(1.5);
    const geos = new Set<{ addEventListener: (t: string, f: () => void) => void }>();
    const mats = new Set<{ addEventListener: (t: string, f: () => void) => void }>();
    s.group.traverse((o) => {
      const m = o as Mesh;
      if (m.isMesh) {
        geos.add(m.geometry as never);
        mats.add(m.material as never);
      }
    });
    let disposedG = 0;
    let disposedM = 0;
    geos.forEach((g) => g.addEventListener('dispose', () => disposedG++));
    mats.forEach((m) => m.addEventListener('dispose', () => disposedM++));
    s.dispose();
    expect(disposedG).toBe(geos.size);
    expect(disposedM).toBe(mats.size);
    expect(s.group.parent).toBeNull();
  });
});

describe('scenery sway contract', () => {
  it('flags sway as a boolean (bent in the shader), never a number the scene would rotate', () => {
    // The scene rotates objects whose userData.sway is a number. Instanced scenery sits at the
    // board origin, so rotating it made whole trees bob up and down; it must stay boolean.
    const s = buildScenery({ radius: 3, terrain: [], mood: 'fog', quality: 'high', seed: 'sway' });
    let flagged = 0;
    s.group.traverse((o: Object3D) => {
      if (o.userData.sway !== undefined) {
        expect(typeof o.userData.sway).toBe('boolean');
        if (o.userData.sway) flagged++;
      }
    });
    expect(flagged).toBeGreaterThan(0);
    s.dispose();
  });
});
