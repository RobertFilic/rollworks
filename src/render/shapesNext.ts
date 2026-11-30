/** Small geometry builders for the 'next' look: soft-edged plates, pillar parts, tinted lathes. */
import {
  BufferGeometry,
  Color,
  ExtrudeGeometry,
  Float32BufferAttribute,
  LatheGeometry,
  Path,
  Shape,
  Vector2,
} from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { corner } from '../core/hex';

/** A flat-top hex outline with rounded corners (corner radius as a fraction of the side length). */
export function roundedHexShape(radius: number, round = 0.12): Shape {
  const c = [0, 1, 2, 3, 4, 5].map((i) => {
    const k = corner(i);
    return new Vector2(k.x * radius, k.z * radius);
  });
  const s = new Shape();
  for (let i = 0; i < 6; i++) {
    const prev = c[(i + 5) % 6]!;
    const cur = c[i]!;
    const next = c[(i + 1) % 6]!;
    const a = cur.clone().lerp(prev, round);
    const b = cur.clone().lerp(next, round);
    if (i === 0) s.moveTo(a.x, a.y);
    else s.lineTo(a.x, a.y);
    s.quadraticCurveTo(cur.x, cur.y, b.x, b.y);
  }
  s.closePath();
  return s;
}

/**
 * A soft-edged hex slab spanning y in [y0, y0 + depth]: rounded corners and a small bevel on
 * the top and bottom edges. Optional round `hole` straight through (also softly bevelled).
 */
export function bevelPlate(radius: number, y0: number, depth: number, hole = 0, fine = true): BufferGeometry {
  const shape = roundedHexShape(radius, 0.1);
  if (hole > 0) {
    const p = new Path();
    p.absarc(0, 0, hole, 0, Math.PI * 2, true);
    shape.holes.push(p);
  }
  const bt = Math.min(0.022, depth * 0.34);
  const g = new ExtrudeGeometry(shape, {
    depth: depth - 2 * bt,
    bevelEnabled: true,
    bevelThickness: bt,
    bevelSize: bt,
    bevelOffset: -bt,
    bevelSegments: fine ? 3 : 1,
    curveSegments: fine ? 5 : 3,
  });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0 + bt, 0);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  const out = toCreasedNormals(g, Math.PI / 4);
  g.dispose();
  return out;
}

/** Lathe from (radius, y) points. */
export function lathe(points: ReadonlyArray<readonly [number, number]>, segments = 28, phiStart = 0, phiLength = Math.PI * 2): LatheGeometry {
  return new LatheGeometry(
    points.map((p) => new Vector2(p[0], p[1])),
    segments,
    phiStart,
    phiLength,
  );
}

/** Tint a lathe per profile point (LatheGeometry vertex order is segment-major, profile-minor). */
export function tintLathe(g: LatheGeometry, colors: readonly number[]): LatheGeometry {
  const n = colors.length;
  const count = g.getAttribute('position').count;
  const out: number[] = [];
  const c = new Color();
  for (let i = 0; i < count; i++) {
    c.setHex(colors[i % n]!);
    out.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new Float32BufferAttribute(out, 3));
  return g;
}

/** Pillar shaft: unit length, hanging down from y = 0 to y = -1. Scale y by the support length. */
export function pillarShaft(r: number): BufferGeometry {
  return lathe(
    [
      [0, 0],
      [r, 0],
      [r, -1],
      [0, -1],
    ],
    16,
  );
}

/** Rounded collar under the plate (a fixed-size cap) and a flared foot (origin at the ground). */
export function pillarCollar(r: number): BufferGeometry {
  const R = r * 1.55;
  return lathe(
    [
      [0, 0.0],
      [R * 0.8, 0.0],
      [R, -0.02],
      [R * 1.0, -0.045],
      [R * 0.8, -0.075],
      [r * 1.05, -0.09],
      [0, -0.09],
    ],
    18,
  );
}
export function pillarFoot(r: number): BufferGeometry {
  const R = r * 2.0;
  return lathe(
    [
      [0, 0],
      [R * 0.92, 0],
      [R, 0.015],
      [R * 0.96, 0.045],
      [r * 1.4, 0.07],
      [r * 1.05, 0.11],
      [0, 0.11],
    ],
    20,
  );
}
