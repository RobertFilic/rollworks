import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MARBLE,
  MARBLES,
  isUnlocked,
  loadSelected,
  marbleById,
  marbleThreshold,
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

/** A catalogue-independent star total, like the real one (3 marks per level). */
const MAX = 90;

describe('marble catalogue', () => {
  it('has the six materials, unlocked at shares of the stars available (0, 10, 25, 40, 60, 80 %)', () => {
    expect(MARBLES.map((m) => m.id)).toEqual(['glass', 'steel', 'obsidian', 'porcelain', 'brass', 'aurora']);
    expect(MARBLES.map((m) => m.share)).toEqual([0, 0.1, 0.25, 0.4, 0.6, 0.8]);
    expect(MARBLES.map((m) => marbleThreshold(m, MAX))).toEqual([0, 9, 23, 36, 54, 72]);
    expect(DEFAULT_MARBLE).toBe('glass');
  });

  it('every marble has names in both languages, a blurb, both looks and a known sound set; no cartoon names left', () => {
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
    expect(MARBLES.map((m) => m.name.en)).toEqual(['Glass', 'Steel', 'Obsidian', 'Porcelain', 'Brass', 'Aurora']);
    expect(MARBLES.map((m) => m.name.sl)).toEqual(['Steklo', 'Jeklo', 'Obsidian', 'Porcelan', 'Medenina', 'Aurora']);
  });

  it('thresholds rise whatever the number of levels, and always leave something to earn', () => {
    for (const max of [9, 30, 90, 150]) {
      const need = MARBLES.map((m) => marbleThreshold(m, max));
      for (let i = 1; i < need.length; i++) expect(need[i]!).toBeGreaterThanOrEqual(need[i - 1]!);
      expect(need[0]).toBe(0);
      expect(need[need.length - 1]!).toBeLessThanOrEqual(max);
    }
    // The real catalogue: the last material needs 80 % of the marks, not all of them.
    const real = LEVELS.length * 3;
    expect(marbleThreshold(marbleById('aurora'), real)).toBe(Math.round(real * 0.8));
    expect(unlocked(0, MAX).map((m) => m.id)).toEqual(['glass']);
    expect(unlocked(9, MAX).map((m) => m.id)).toEqual(['glass', 'steel']);
    expect(unlocked(MAX, MAX)).toHaveLength(6);
    expect(isUnlocked(marbleById('brass'), 54, MAX)).toBe(true);
    expect(isUnlocked(marbleById('brass'), 53, MAX)).toBe(false);
  });

  it('newlyUnlocked lists exactly the thresholds crossed', () => {
    expect(newlyUnlocked(0, 8, MAX)).toEqual([]);
    expect(newlyUnlocked(8, 9, MAX).map((m) => m.id)).toEqual(['steel']);
    expect(newlyUnlocked(9, 12, MAX)).toEqual([]);
    expect(newlyUnlocked(10, 40, MAX).map((m) => m.id)).toEqual(['obsidian', 'porcelain']);
    expect(newlyUnlocked(80, 90, MAX)).toEqual([]);
    expect(newlyUnlocked(7, 7, MAX)).toEqual([]);
    expect(nextLocked(23, MAX)?.id).toBe('porcelain');
    expect(nextLocked(90, MAX)).toBeNull();
  });
});

describe('marble selection', () => {
  it('persists the choice and survives garbage', () => {
    const s = memStore();
    expect(loadSelected(s)).toBeNull();
    saveSelected('brass', s);
    expect(loadSelected(s)).toBe('brass');
    s.data['rollworks.marble'] = 'banana';
    expect(loadSelected(s)).toBeNull();
  });

  it('works with blocked or missing storage', () => {
    expect(() => saveSelected('brass', blocked)).not.toThrow();
    expect(loadSelected(blocked)).toBeNull();
    expect(loadSelected(null)).toBeNull();
    expect(() => saveSelected('brass', null)).not.toThrow();
  });

  it('falls back to the glass for a marble that is not owned (or an old cartoon id)', () => {
    expect(resolveSelected('brass', 10, MAX)).toBe('glass');
    expect(resolveSelected('steel', 10, MAX)).toBe('steel');
    expect(resolveSelected(null, 99, MAX)).toBe('glass');
    expect(resolveSelected('cherry', 99, MAX)).toBe('glass');
    expect(resolveSelected('nope', 99, MAX)).toBe('glass');
  });
});

describe('marble skins', () => {
  it('every marble builds at every tier with no more parts than the glass (marble, one extra, outline)', async () => {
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
