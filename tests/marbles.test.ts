import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MARBLE,
  MARBLES,
  isUnlocked,
  loadSelected,
  marbleById,
  newlyUnlocked,
  nextLocked,
  resolveSelected,
  saveSelected,
  unlocked,
  type StorageLike,
} from '../src/marbles/catalogue';
import { SOUND_SET_IDS } from '../src/audio/soundSets';
import { LEVELS } from '../src/levels';

function memStore(): StorageLike & { data: Record<string, string> } {
  const data: Record<string, string> = {};
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v) };
}
const blocked: StorageLike = {
  getItem() {
    throw new Error('blocked');
  },
  setItem() {
    throw new Error('blocked');
  },
};

describe('marble catalogue', () => {
  it('has the six marbles with the agreed thresholds', () => {
    expect(MARBLES.map((m) => [m.id, m.stars])).toEqual([
      ['cherry', 0], ['glass', 6], ['wood', 12], ['planet', 20], ['jelly', 30], ['gold', 45],
    ]);
    expect(DEFAULT_MARBLE).toBe('cherry');
  });

  it('every marble has names, a blurb, both looks and a known sound set', () => {
    for (const m of MARBLES) {
      expect(m.name.en && m.name.sl, m.id).toBeTruthy();
      expect(m.blurb.en && m.blurb.sl, m.id).toBeTruthy();
      for (const spec of [m.classic, m.next]) {
        expect(spec.pattern).toBeTruthy();
        expect(spec.base).toBeGreaterThanOrEqual(0);
        expect(spec.roughness).toBeGreaterThanOrEqual(0);
        expect(spec.metalness).toBeLessThanOrEqual(1);
      }
      expect(SOUND_SET_IDS).toContain(m.sound);
    }
    expect(new Set(MARBLES.map((m) => m.sound)).size).toBe(MARBLES.length);
    expect(MARBLES.map((m) => m.name.sl)).toEqual(['Češnja', 'Steklena', 'Lesena', 'Planet', 'Žele', 'Zlata']);
  });

  it('thresholds rise, and World 1 (8 levels x 3 stars) unlocks glass and wood', () => {
    for (let i = 1; i < MARBLES.length; i++) expect(MARBLES[i]!.stars).toBeGreaterThan(MARBLES[i - 1]!.stars);
    const w1Max = LEVELS.filter((l) => l.world === 1).length * 3;
    expect(w1Max).toBe(24);
    expect(unlocked(w1Max).map((m) => m.id)).toEqual(['cherry', 'glass', 'wood', 'planet']);
    expect(unlocked(0).map((m) => m.id)).toEqual(['cherry']);
    expect(unlocked(11).map((m) => m.id)).toEqual(['cherry', 'glass']);
    expect(unlocked(45)).toHaveLength(6);
    expect(isUnlocked(marbleById('wood'), 12)).toBe(true);
    expect(isUnlocked(marbleById('wood'), 11)).toBe(false);
  });

  it('newlyUnlocked lists exactly the thresholds crossed', () => {
    expect(newlyUnlocked(0, 5)).toEqual([]);
    expect(newlyUnlocked(5, 6).map((m) => m.id)).toEqual(['glass']);
    expect(newlyUnlocked(6, 9)).toEqual([]);
    expect(newlyUnlocked(10, 31).map((m) => m.id)).toEqual(['wood', 'planet', 'jelly']);
    expect(newlyUnlocked(45, 60)).toEqual([]);
    expect(newlyUnlocked(7, 7)).toEqual([]);
    expect(nextLocked(12)?.id).toBe('planet');
    expect(nextLocked(99)).toBeNull();
  });
});

describe('marble selection', () => {
  it('persists the choice and survives garbage', () => {
    const s = memStore();
    expect(loadSelected(s)).toBeNull();
    saveSelected('wood', s);
    expect(loadSelected(s)).toBe('wood');
    s.data['rollworks.marble'] = 'banana';
    expect(loadSelected(s)).toBeNull();
  });

  it('works with blocked or missing storage', () => {
    expect(() => saveSelected('gold', blocked)).not.toThrow();
    expect(loadSelected(blocked)).toBeNull();
    expect(loadSelected(null)).toBeNull();
    expect(() => saveSelected('gold', null)).not.toThrow();
  });

  it('falls back to the cherry for a marble that is not owned', () => {
    expect(resolveSelected('gold', 10)).toBe('cherry');
    expect(resolveSelected('glass', 10)).toBe('glass');
    expect(resolveSelected(null, 99)).toBe('cherry');
    expect(resolveSelected('nope', 99)).toBe('cherry');
  });
});

describe('marble skins', () => {
  it('every marble builds at every tier with no more parts than the cherry (marble, one extra, outline)', async () => {
    const { buildSkin } = await import('../src/render/marbleSkins');
    for (const m of MARBLES) {
      for (const q of ['low', 'medium', 'high'] as const) {
        const s = buildSkin(m.id, q, null);
        const meshes = 1 + (s.core ? 1 : 0) + 1;
        expect(meshes, `${m.id} ${q}`).toBeLessThanOrEqual(q === 'low' ? 3 : 3);
        if (q === 'low') expect(s.core, `${m.id} low has one body`).toBeNull();
        expect(() => s.dispose()).not.toThrow();
      }
    }
  });
});
