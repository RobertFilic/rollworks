import { describe, expect, it } from 'vitest';
import { hexToWorld, worldToHex, neighbor, opposite, rotateVec, sideMidpoint, hexesInRadius, SIDES } from '../src/core/hex';
import { HEX_APOTHEM } from '../src/core/constants';
import { PIECES } from '../src/track/pieces';
import { Board } from '../src/track/board';
import type { Placement } from '../src/core/types';

const close = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-9);

describe('hex math', () => {
  it('round-trips hex <-> world', () => {
    for (const h of hexesInRadius(4)) {
      const w = hexToWorld(h);
      expect(worldToHex(w.x, w.z)).toEqual(h);
    }
  });

  it('side midpoint points at the neighbour across that side', () => {
    for (const s of SIDES) {
      const n = hexToWorld(neighbor({ q: 0, r: 0 }, s));
      const m = sideMidpoint(s);
      close(n.x / 2, m.x);
      close(n.z / 2, m.z);
      close(Math.hypot(m.x, m.z), HEX_APOTHEM);
      expect(neighbor(neighbor({ q: 2, r: -1 }, s), opposite(s))).toEqual({ q: 2, r: -1 });
    }
  });

  it('rotating by one step maps side s to side s+1', () => {
    for (const s of SIDES) {
      const v = rotateVec(sideMidpoint(s), 1);
      const m = sideMidpoint(((s + 1) % 6) as typeof s);
      close(v.x, m.x);
      close(v.z, m.z);
    }
  });

  it('radius counts match 3r(r+1)+1', () => {
    for (let r = 0; r < 5; r++) expect(hexesInRadius(r).length).toBe(3 * r * (r + 1) + 1);
  });
});

describe('piece definitions', () => {
  it('path ends sit on their port midpoints and are horizontal there', () => {
    for (const def of Object.values(PIECES)) {
      for (const path of def.paths) {
        for (const [end, idx, next] of [
          [path.a, 0, 1],
          [path.b, path.points.length - 1, path.points.length - 2],
        ] as const) {
          if (end.kind !== 'port') continue;
          const port = def.ports[end.port]!;
          const p = path.points[idx]!;
          const q = path.points[next]!;
          const m = sideMidpoint(port.side);
          close(p.x, m.x);
          close(p.z, m.z);
          // Tangent at the seam: flat and radial.
          expect(Math.abs(p.y - q.y)).toBeLessThan(2e-3);
          const cross = p.x * (p.z - q.z) - p.z * (p.x - q.x);
          expect(Math.abs(cross)).toBeLessThan(2e-3);
        }
      }
    }
  });
});

describe('board', () => {
  const pl = (id: string, type: Placement['type'], q: number, r: number, level = 0, rot: Placement['rot'] = 0): Placement => ({ id, type, q, r, level, rot });

  it('connects two straights in a row', () => {
    // straight at rot 0 has ports on sides 0 and 3; side 0 neighbour is (1,-1).
    const b = new Board({ pieces: [pl('a', 'straight', 0, 0), pl('b', 'straight', 1, -1)] });
    const c = b.connection('a', 0);
    expect(c?.pieceId).toBe('b');
    expect(c?.portIndex).toBe(1);
    expect(b.connection('a', 1)).toBeNull();
  });

  it('connects a drop high end to a straight one level up', () => {
    // drop port 0 (side 0) is at level +1; its neighbour straight must sit at level 1.
    const b = new Board({ pieces: [pl('d', 'drop', 0, 0), pl('s', 'straight', 1, -1, 1)] });
    expect(b.connection('d', 0)?.pieceId).toBe('s');
    const low = new Board({ pieces: [pl('d', 'drop', 0, 0), pl('s', 'straight', 1, -1, 0)] });
    expect(low.connection('d', 0)).toBeNull();
  });

  it('reports overlaps and finds free levels', () => {
    const b = new Board({ pieces: [pl('a', 'drop', 0, 0), pl('b', 'straight', 0, 0, 1)] }, 3);
    expect(b.problems().get('b')).toBe('overlap');
    expect(b.firstFreeLevel({ q: 0, r: 0 }, 1)).toBe(2);
    expect(b.canPlace(pl('c', 'straight', 9, 0))).toBe('out-of-bounds');
  });

  it('world ports of connected pieces coincide', () => {
    const b = new Board({ pieces: [pl('a', 'curve', 0, 0, 0, 3), pl('b', 'straight', -1, 1, 0, 0)] });
    let linked = 0;
    for (const wp of b.worldPorts('a')) {
      const c = b.connection('a', wp.portIndex);
      if (!c) continue;
      linked++;
      close(c.pos.x, wp.pos.x);
      close(c.pos.y, wp.pos.y);
      close(c.pos.z, wp.pos.z);
    }
    expect(linked).toBe(1);
  });
});

describe('terrain', () => {
  const pl = (id: string, type: Placement['type'], q: number, r: number, level = 0): Placement => ({ id, type, q, r, level, rot: 0 });
  const terrain = [
    { q: 1, r: 0, kind: 'water' as const },
    { q: 2, r: 0, kind: 'void' as const },
    { q: 0, r: 1, kind: 'rock' as const, height: 2 },
  ];

  it('blocks water and gaps, and lifts pieces onto hills', () => {
    const b = new Board({ pieces: [], terrain }, 4);
    expect(b.canPlace(pl('a', 'straight', 1, 0))).toBe('terrain');
    expect(b.canPlace(pl('a', 'straight', 2, 0))).toBe('terrain');
    expect(b.firstFreeLevel({ q: 1, r: 0 }, 1)).toBe(-1);
    expect(b.firstFreeLevel({ q: 0, r: 1 }, 1)).toBe(2);
    expect(b.canPlace(pl('a', 'straight', 0, 1, 1))).toBe('terrain');
    expect(b.canPlace(pl('a', 'straight', 0, 1, 2))).toBeNull();
    expect(new Board({ pieces: [pl('a', 'straight', 1, 0)], terrain }).problems().get('a')).toBe('terrain');
  });
});

describe('machines', () => {
  it('cannon lands its marble at the catcher mouth three hexes ahead', async () => {
    const { PIECES, CATCHER_MOUTH, CANNON_MUZZLE } = await import('../src/track/pieces');
    const { GRAVITY } = await import('../src/core/constants');
    const path = PIECES.cannon.paths[0]!;
    const v = path.launch!;
    // Solve the flight to the catcher mouth height and check the horizontal distance.
    const dy = CATCHER_MOUTH - CANNON_MUZZLE;
    const t = (v.y + Math.sqrt(v.y * v.y - 2 * GRAVITY * dy)) / GRAVITY;
    const target = hexToWorld(neighbor(neighbor(neighbor({ q: 0, r: 0 }, 0), 0), 0));
    close(v.x * t, target.x);
    close(v.z * t, target.z);
  });

  it('lift rises two levels and has no zero-length segments', () => {
    const pts = PIECES.lift.paths[0]!.points;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      expect(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)).toBeGreaterThan(1e-6);
    }
    expect(pts[pts.length - 1]!.y - pts[0]!.y).toBeCloseTo(1.0, 9);
  });
});
