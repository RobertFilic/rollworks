import { ExtrudeGeometry, Path, Shape } from 'three';
import { corner } from '../core/hex';

/**
 * A flat-top hex prism in the xz-plane: circumradius `radius`, spanning y in
 * [y0, y0 + depth]. Optional round hole of `hole` radius straight through.
 */
export function hexPrism(radius: number, y0: number, depth: number, hole = 0): ExtrudeGeometry {
  const shape = new Shape();
  for (let i = 0; i < 6; i++) {
    const c = corner(i);
    // Shape y maps to -z after rotateX(-90°); hexes are symmetric so sign is irrelevant.
    const x = c.x * radius;
    const y = c.z * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  if (hole > 0) {
    const p = new Path();
    p.absarc(0, 0, hole, 0, Math.PI * 2, true);
    shape.holes.push(p);
  }
  const geo = new ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 20 });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, y0, 0);
  return geo;
}
