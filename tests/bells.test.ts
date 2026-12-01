import { describe, expect, it } from 'vitest';
import { BELL_H, BELL_SCALE, BellsView, bellGeometry, postAngle } from '../src/render/bells';
import { MOODS, moodForWorld, paletteMood } from '../src/render/mood';

describe('bells', () => {
  it('are at least 1.4x the first size (1.45)', () => {
    expect(BELL_SCALE).toBeGreaterThanOrEqual(1.45 * 1.4 - 0.01);
  });

  it('the bell hangs with its rim BELL_H * scale below the hang point', () => {
    const g = bellGeometry(12);
    g.computeBoundingBox();
    expect(g.boundingBox!.max.y).toBeGreaterThan(-0.01);
    expect(g.boundingBox!.min.y).toBeLessThan(-BELL_H);
    g.dispose();
  });

  it('posts point away from the middle, on a hex side', () => {
    const a = postAngle(3, 0);
    expect(Math.cos(a)).toBeGreaterThan(0.8);
  });

  it('view with no bells is hidden; with bells it has one slot per bell', () => {
    const v = new BellsView();
    v.set([{ q: 0, r: 0, note: 0 }, { q: 1, r: 0, note: 2 }], [1, 0], [{ rimY: 1, groundY: 0 }, { rimY: 1, groundY: 0 }]);
    expect(v.count).toBe(2);
    expect(v.group.visible).toBe(true);
    v.clear();
    expect(v.group.visible).toBe(false);
    v.dispose();
  });
});

describe('music mood', () => {
  it('world 3 has its own lavender-pink mood with notes; others unchanged', () => {
    expect(moodForWorld(3)).toBe('music');
    expect(moodForWorld(1)).toBe('meadow');
    expect(moodForWorld(2)).toBe('valley');
    expect(MOODS.music.skyTop).not.toBe(MOODS.meadow.skyTop);
    expect(MOODS.music.notes).toBeDefined();
    expect(MOODS.meadow.notes).toBeUndefined();
    expect(paletteMood('music')).toBe('meadow');
  });
});
