/**
 * Scenery for the 'next' look: low-poly, vertex-coloured props scattered on the island's grassy
 * rim (outside the playable hexes) and tiny tufts on hilltops. Everything is built in code, no
 * external assets. One InstancedMesh per prop kind (<= 10 draw calls), deterministic from a seed,
 * swaying grass / flowers / reeds / tree tops through a tiny vertex shader patch (no per-frame
 * CPU work per instance). Respects prefers-reduced-motion.
 *
 * Rules (see docs/plans/new-look.md, scope 4):
 *  - Never on a playable grass / water / void tile. Props sit on the rim, ~0.2 outside the hex
 *    outline. Hills (not walls) get only tiny tufts / flowers in an outer ring, leaving the middle
 *    of the hilltop clear and everything under 0.12 tall.
 *  - Tall props (trees) only at the back of the island as seen from the default camera; the front
 *    stays low so the board remains readable.
 */
import {
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  OctahedronGeometry,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import { hexDistance, hexKey, hexToWorld, worldToHex } from '../core/hex';
import type { TerrainTile } from '../core/types';
import { boardOutline, offsetRing } from './island';
import type { Mood } from './mood';
import { PIECE_COLORS } from './palette';
import type { Quality } from './settings';

export interface SceneryOptions {
  radius: number;
  terrain: readonly TerrainTile[];
  mood: Mood;
  quality: Quality;
  /** e.g. the level id: same seed, same scenery. */
  seed: string;
  /** Default camera azimuth (the "back" of the island is opposite). Default matches IsoCamera. */
  azimuth?: number;
}

export type PropKind = 'tree' | 'pine' | 'bush' | 'rock' | 'flower' | 'tuft' | 'reed' | 'special';

/** One placed prop, kept in `group.userData.placements` (tests, debugging). */
export interface Placement {
  kind: PropKind;
  x: number;
  y: number;
  z: number;
  scale: number;
  /** Height of the prop in world units (geometry height x scale). */
  height: number;
  /** Set for hilltop tufts: the hex they sit on. */
  hill?: { q: number; r: number };
}

export interface Scenery {
  group: Group;
  update(timeSec: number): void;
  dispose(): void;
  stats: { drawCalls: number; triangles: number; props: number };
}

/** Fraction of the props each tier keeps. */
export const TIER_FRACTION: Readonly<Record<Quality, number>> = { low: 0.4, medium: 0.7, high: 1 };

// ---------------------------------------------------------------------------------------------
// Seeded randomness
// ---------------------------------------------------------------------------------------------

function seedFrom(s: string): number {
  let h = 1779033703 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

/** mulberry32 */
function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hash3 = (x: number, y: number, z: number): number => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
};

// ---------------------------------------------------------------------------------------------
// Geometry kit: merge coloured parts into one flat-shaded, vertex-coloured BufferGeometry
// ---------------------------------------------------------------------------------------------

/** Pure white vertex colour = "take the instance colour here" (see patchMaterial). */
const TINT = new Color(1, 1, 1);
const col = (hex: number): Color => new Color(hex);

interface Part {
  geo: BufferGeometry;
  color: Color;
  /** Darken toward the bottom of the part by this much (0..1), a baked ground-occlusion look. */
  shade?: number;
  matrix?: Matrix4;
  /** Wobble the vertices by this much so shapes look hand-made. */
  jitter?: number;
}

const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): Matrix4 =>
  new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), new Vector3(sx, sy, sz));

function mergeParts(parts: readonly Part[]): BufferGeometry {
  const pos: number[] = [];
  const colr: number[] = [];
  const v = new Vector3();
  const c = new Color();
  for (const p of parts) {
    let g = p.geo;
    if (g.index) g = g.toNonIndexed();
    if (p.matrix) g = g.clone().applyMatrix4(p.matrix);
    const a = g.getAttribute('position');
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < a.count; i++) {
      minY = Math.min(minY, a.getY(i));
      maxY = Math.max(maxY, a.getY(i));
    }
    for (let i = 0; i < a.count; i++) {
      v.fromBufferAttribute(a, i);
      if (p.jitter) {
        const j = p.jitter;
        const kx = Math.round(v.x * 500);
        const ky = Math.round(v.y * 500);
        const kz = Math.round(v.z * 500);
        v.x += (hash3(kx, ky, kz) - 0.5) * 2 * j;
        v.y += (hash3(ky, kz, kx + 3) - 0.5) * 2 * j;
        v.z += (hash3(kz, kx, ky + 7) - 0.5) * 2 * j;
      }
      pos.push(v.x, v.y, v.z);
      c.copy(p.color);
      if (p.shade && maxY > minY && p.color !== TINT) c.multiplyScalar(1 - p.shade * (1 - (a.getY(i) - minY) / (maxY - minY)));
      colr.push(c.r, c.g, c.b);
    }
    if (g !== p.geo) g.dispose();
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new Float32BufferAttribute(pos, 3));
  out.setAttribute('color', new Float32BufferAttribute(colr, 3));
  out.computeVertexNormals();
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

const triCount = (g: BufferGeometry): number => g.getAttribute('position').count / 3;
const geoHeight = (g: BufferGeometry): number => (g.boundingBox ? g.boundingBox.max.y : 0);

/** A blade-like tapered 3-sided spike, bent a little. Base at y=0. */
const spike = (r: number, h: number): BufferGeometry => new ConeGeometry(r, h, 3, 1, true).translate(0, h / 2, 0);
const cyl = (rTop: number, rBot: number, h: number, seg: number, open = false): BufferGeometry =>
  new CylinderGeometry(rTop, rBot, h, seg, 1, open).translate(0, h / 2, 0);

interface Look {
  canopy: number[];
  pine: number[];
  bush: number[];
  rock: number[];
  flower: number[];
  grassBase: number;
  grassTip: number;
  reed: number;
  trunk: number;
  special: number[];
}

function lookFor(mood: Mood): Look {
  const mix = (hex: number, w = 0.45): number => new Color(hex).lerp(new Color(0xffffff), w).getHex();
  const flowers = [PIECE_COLORS.curve, PIECE_COLORS.trampoline, PIECE_COLORS.drop, PIECE_COLORS.straight, 0xffd23f, 0xffffff].map((c) =>
    mix(c, 0.5),
  );
  if (mood === 'valley') {
    return {
      canopy: [0xb9c85a, 0xd6b857, 0xe8a455, 0xa4bf5a],
      pine: [0x78a35c, 0x6a9a58, 0x88ad5c],
      bush: [0xbcc45c, 0xaebb58, 0xd9a85a],
      rock: [0xdbb592, 0xc79a86, 0xbfa7a8, 0xd9a47c],
      flower: [mix(0xff9a4a, 0.3), mix(0xff6f91, 0.35), mix(0xffd23f, 0.3), mix(PIECE_COLORS.drop, 0.5), 0xfff0d4],
      grassBase: 0x8f9a3c,
      grassTip: 0xe6d56c,
      reed: 0xc8b86c,
      trunk: 0x8a5a3c,
      special: [0x8cb85a, 0x7aae58],
    };
  }
  return {
    canopy: [0x7fd16a, 0x66c25a, 0x92dc72, 0x5dbb6b],
    pine: [0x3f9f64, 0x4aa86a, 0x358f5c],
    bush: [0x72cf64, 0x5db85a, 0x86d96c],
    rock: [0xcfc8c0, 0xb9b3b8, 0xd8cdb8],
    flower: flowers,
    grassBase: 0x4fa83e,
    grassTip: 0xa6e87a,
    reed: 0x6fb85a,
    trunk: 0x9c6a44,
    special: [0xff6b6b, 0xfff0e0, 0xff9ec8],
  };
}

interface KindDef {
  geo: BufferGeometry;
  /** Footprint radius at scale 1. */
  foot: number;
  tints: number[];
  /** Sway amplitude in local units (0 = no sway). */
  sway: number;
  swaySpeed: number;
  /** Only vertices coloured pure white take the instance colour (else the whole mesh does). */
  tintWhiteOnly: boolean;
  shadow: boolean;
}

function buildKinds(mood: Mood): Record<PropKind, KindDef> {
  const L = lookFor(mood);
  const trunk = col(L.trunk);
  const ico1 = (r: number): BufferGeometry => new IcosahedronGeometry(r, 1);

  const tree = mergeParts([
    { geo: cyl(0.032, 0.05, 0.26, 5, true), color: trunk, shade: 0.25 },
    { geo: ico1(0.2), color: TINT, matrix: at(0, 0.4, 0, 0, 0.5, 0, 1, 0.92, 1), jitter: 0.012 },
  ]);

  const pineCol = TINT;
  const pine = mergeParts([
    { geo: cyl(0.025, 0.04, 0.14, 5, true), color: trunk, shade: 0.2 },
    { geo: new ConeGeometry(0.19, 0.26, 7, 1, true).translate(0, 0.13, 0), color: pineCol, matrix: at(0, 0.1, 0), jitter: 0.008 },
    { geo: new ConeGeometry(0.15, 0.24, 7, 1, true).translate(0, 0.12, 0), color: pineCol, matrix: at(0, 0.27, 0, 0, 0.4, 0), jitter: 0.008 },
    { geo: new ConeGeometry(0.1, 0.22, 7, 1, true).translate(0, 0.11, 0), color: pineCol, matrix: at(0, 0.43, 0, 0, 0.8, 0), jitter: 0.008 },
  ]);

  const bush = mergeParts([
    { geo: ico1(0.13), color: TINT, matrix: at(0, 0.09, 0, 0, 0, 0, 1, 0.8, 1), jitter: 0.01 },
    { geo: ico1(0.09), color: TINT, matrix: at(0.1, 0.06, 0.04, 0, 1, 0, 1, 0.8, 1), jitter: 0.008 },
  ]);

  const rock = mergeParts([
    { geo: new IcosahedronGeometry(0.09, 1), color: TINT, matrix: at(0, 0.03, 0, 0, 0, 0, 1, 0.62, 0.85), jitter: 0.016, shade: 0.28 },
  ]);

  const flowerCol = TINT;
  const stem = col(0x56b04a);
  const flowerParts: Part[] = [];
  const stems: Array<[number, number, number]> = [
    [0, 0.17, 0],
    [0.055, 0.12, 0.02],
    [-0.04, 0.09, 0.05],
  ];
  for (const [x, h, z] of stems) {
    flowerParts.push({ geo: cyl(0.006, 0.01, h, 3, true), color: stem, matrix: at(x, 0, z), shade: 0.2 });
    flowerParts.push({ geo: new CylinderGeometry(0.048, 0.03, 0.024, 6).translate(0, 0.012, 0), color: flowerCol, matrix: at(x, h, z, 0.1, 0.4, 0) });
    flowerParts.push({ geo: new OctahedronGeometry(0.02, 0), color: col(0xffc42e), matrix: at(x, h + 0.026, z, 0, 0.3, 0, 1, 0.7, 1) });
  }
  const flower = mergeParts(flowerParts);

  const blade = (g: BufferGeometry, x: number, z: number, lean: number, ry: number): Part => ({
    geo: g,
    color: col(L.grassTip),
    matrix: at(x, 0, z, lean, ry, lean * 0.5),
    shade: 0.55,
  });
  const tuft = mergeParts([
    blade(spike(0.02, 0.1), 0, 0, 0.1, 0),
    blade(spike(0.02, 0.13), 0.025, 0.01, 0.25, 1.2),
    blade(spike(0.02, 0.09), -0.025, 0.012, -0.25, 2.2),
    blade(spike(0.018, 0.115), 0.005, -0.03, -0.2, 3.3),
    blade(spike(0.018, 0.085), 0.03, -0.025, 0.3, 4.4),
    blade(spike(0.018, 0.1), -0.03, -0.015, -0.1, 5.4),
  ]);

  const reedCol = col(L.reed);
  const cattail = col(0x7a4a32);
  const reedParts: Part[] = [];
  const stalks: Array<[number, number, number, number]> = [
    [0, 0.36, 0, 0.04],
    [0.04, 0.28, 0.02, -0.12],
    [-0.035, 0.31, 0.03, 0.14],
    [0.01, 0.22, -0.04, -0.05],
  ];
  stalks.forEach(([x, h, z, lean], i) => {
    reedParts.push({ geo: cyl(0.006, 0.012, h, 3, true), color: reedCol, matrix: at(x, 0, z, lean, 0, -lean), shade: 0.3 });
    if (i < 3) reedParts.push({ geo: cyl(0.016, 0.016, 0.06, 5, false), color: cattail, matrix: at(x - lean * h, h - 0.02, z + lean * h * 0, lean, 0, -lean) });
  });
  const reed = mergeParts(reedParts);

  let special: BufferGeometry;
  if (mood === 'valley') {
    const green = TINT;
    special = mergeParts([
      { geo: cyl(0.04, 0.045, 0.2, 6), color: green, shade: 0.25 },
      { geo: new SphereGeometry(0.04, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.2, 0), color: green },
      { geo: cyl(0.022, 0.025, 0.07, 5), color: green, matrix: at(0.09, 0.08, 0, 0, 0, 0) },
      { geo: cyl(0.022, 0.022, 0.1, 5), color: green, matrix: at(0.11, 0.1, 0, 0, 0, 0) },
      { geo: cyl(0.02, 0.022, 0.09, 5), color: green, matrix: at(-0.1, 0.06, 0, 0, 0, 0) },
      { geo: cyl(0.04, 0.04, 0.05, 5), color: green, matrix: at(0.04, 0.1, 0, 0, 0, -Math.PI / 2) },
      { geo: cyl(0.035, 0.035, 0.05, 5), color: green, matrix: at(-0.065, 0.075, 0, 0, 0, Math.PI / 2) },
    ]);
  } else {
    special = mergeParts([
      { geo: cyl(0.016, 0.02, 0.07, 5), color: col(0xfff4e0), shade: 0.1 },
      { geo: new SphereGeometry(0.055, 7, 3, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.065, 0), color: TINT, matrix: at(0, 0, 0, 0, 0, 0, 1, 0.8, 1) },
      { geo: cyl(0.012, 0.015, 0.045, 5), color: col(0xfff4e0), matrix: at(0.075, 0, 0.02) },
      { geo: new SphereGeometry(0.036, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.045, 0), color: TINT, matrix: at(0.075, 0, 0.02, 0, 0, 0, 1, 0.8, 1) },
    ]);
  }

  const dry = mood === 'valley';
  return {
    tree: { geo: tree, foot: 0.16, tints: L.canopy, sway: 0.02, swaySpeed: 1.1, tintWhiteOnly: true, shadow: true },
    pine: { geo: pine, foot: 0.12, tints: L.pine, sway: 0.008, swaySpeed: 1.3, tintWhiteOnly: true, shadow: true },
    bush: { geo: bush, foot: 0.13, tints: L.bush, sway: 0, swaySpeed: 1, tintWhiteOnly: true, shadow: true },
    rock: { geo: rock, foot: 0.08, tints: L.rock, sway: 0, swaySpeed: 1, tintWhiteOnly: false, shadow: true },
    flower: { geo: flower, foot: 0.07, tints: L.flower, sway: 0.035, swaySpeed: 2.0, tintWhiteOnly: true, shadow: false },
    tuft: { geo: tuft, foot: 0.05, tints: dry ? [0xffffff, 0xf3e4b0, 0xe8cf88] : [0xffffff, 0xe8ffd8, 0xd0f0b8], sway: 0.05, swaySpeed: 1.8, tintWhiteOnly: false, shadow: false },
    reed: { geo: reed, foot: 0.06, tints: [0xffffff, 0xf0f0d8], sway: 0.05, swaySpeed: 1.5, tintWhiteOnly: false, shadow: false },
    special: { geo: special, foot: 0.06, tints: L.special, sway: 0, swaySpeed: 1, tintWhiteOnly: mood !== 'valley', shadow: false },
  };
}

// ---------------------------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------------------------

interface SwayUniforms {
  uTime: { value: number };
  uAmp: { value: number };
  uSpeed: { value: number };
  uHeight: { value: number };
}

function makeMaterial(def: KindDef, name: string, swayUniforms: SwayUniforms[]): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92, metalness: 0 });
  mat.name = `scenery-${name}`;
  const needsPatch = def.sway > 0 || def.tintWhiteOnly;
  if (!needsPatch) return mat;
  const u: SwayUniforms = {
    uTime: { value: 0 },
    uAmp: { value: def.sway },
    uSpeed: { value: def.swaySpeed },
    uHeight: { value: Math.max(0.05, geoHeight(def.geo)) },
  };
  if (def.sway > 0) swayUniforms.push(u);
  mat.onBeforeCompile = (shader) => {
    if (def.tintWhiteOnly) {
      // The instance colour only recolours pure-white vertices (canopy, petals, caps).
      shader.vertexShader = shader.vertexShader.replace(
        'vColor.xyz *= instanceColor.xyz;',
        'vColor.xyz *= mix( vec3( 1.0 ), instanceColor.xyz, step( 2.9, color.r + color.g + color.b ) );',
      );
    }
    if (def.sway > 0) {
      shader.uniforms.uTime = u.uTime;
      shader.uniforms.uAmp = u.uAmp;
      shader.uniforms.uSpeed = u.uSpeed;
      shader.uniforms.uHeight = u.uHeight;
      shader.vertexShader =
        'uniform float uTime;\nuniform float uAmp;\nuniform float uSpeed;\nuniform float uHeight;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
            float swPh = instanceMatrix[3].x * 2.1 + instanceMatrix[3].z * 1.7;
          #else
            float swPh = 0.0;
          #endif
          float swW = clamp( position.y / uHeight, 0.0, 1.0 );
          swW *= swW;
          transformed.x += sin( uTime * uSpeed + swPh ) * uAmp * swW;
          transformed.z += cos( uTime * uSpeed * 0.8 + swPh * 1.3 ) * uAmp * swW * 0.7;`,
        );
    }
  };
  mat.customProgramCacheKey = () => `scenery-${name}-${def.sway}-${def.tintWhiteOnly ? 1 : 0}`;
  return mat;
}

// ---------------------------------------------------------------------------------------------
// Hero props (one per board): windmill (meadow) or signpost (valley)
// ---------------------------------------------------------------------------------------------

function buildHero(mood: Mood): { body: BufferGeometry; blades: BufferGeometry | null; hub: Vector3; height: number } {
  if (mood === 'valley') {
    const wood = col(0xb98350);
    const dark = col(0x8a5a3c);
    const body = mergeParts([
      { geo: new CylinderGeometry(0.02, 0.026, 0.46, 5).translate(0, 0.23, 0), color: dark, shade: 0.2 },
      { geo: new CylinderGeometry(0.1, 0.1, 0.07, 5).translate(0, 0, 0), color: wood, matrix: at(0.04, 0.4, 0.03, 0, 0.1, 0, 1.0, 1, 0.45), jitter: 0.004 },
      { geo: new ConeGeometry(0.05, 0.1, 3).rotateZ(-Math.PI / 2), color: wood, matrix: at(0.15, 0.4, 0.03, 0, 0.1, 0) },
      { geo: new CylinderGeometry(0.085, 0.085, 0.06, 5).translate(0, 0, 0), color: wood, matrix: at(-0.03, 0.3, 0.03, 0, -0.2, 0, 1.0, 1, 0.45), jitter: 0.004 },
      { geo: new ConeGeometry(0.045, 0.09, 3).rotateZ(Math.PI / 2), color: wood, matrix: at(-0.13, 0.3, 0.04, 0, -0.2, 0) },
    ]);
    return { body, blades: null, hub: new Vector3(), height: 0.5 };
  }
  const wall = col(0xfff4e0);
  const roof = col(PIECE_COLORS.cannon);
  const trim = col(0xc9b8e8);
  const body = mergeParts([
    { geo: new CylinderGeometry(0.1, 0.16, 0.5, 8).translate(0, 0.25, 0), color: wall, shade: 0.28, jitter: 0.004 },
    { geo: new ConeGeometry(0.15, 0.2, 8).translate(0, 0.1, 0), color: roof, matrix: at(0, 0.5, 0), jitter: 0.004 },
    { geo: new CylinderGeometry(0.035, 0.035, 0.08, 6).rotateX(Math.PI / 2), color: trim, matrix: at(0, 0.44, 0.1) },
    { geo: new CylinderGeometry(0.04, 0.04, 0.12, 6).translate(0, 0.06, 0), color: col(0x9c6a44), matrix: at(0, 0, 0.142, 0.18, 0, 0, 1, 1, 0.5) },
  ]);
  const bladeParts: Part[] = [{ geo: new CylinderGeometry(0.03, 0.03, 0.05, 6).rotateX(Math.PI / 2), color: trim }];
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    bladeParts.push({
      geo: new CylinderGeometry(0.1, 0.1, 0.012, 3).rotateX(Math.PI / 2).scale(1, 1, 1),
      color: i % 2 === 0 ? col(0xffd23f) : col(0xffffff),
      matrix: at(Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0, 0, 0, a, 1.1, 0.55, 1),
    });
    bladeParts.push({
      geo: new CylinderGeometry(0.008, 0.008, 0.2, 4),
      color: col(0x9c6a44),
      matrix: at(Math.cos(a) * 0.09, Math.sin(a) * 0.09, 0, 0, 0, a - Math.PI / 2),
    });
  }
  return { body, blades: mergeParts(bladeParts), hub: new Vector3(0, 0.44, 0.13), height: 0.7 };
}

// ---------------------------------------------------------------------------------------------
// Placement
// ---------------------------------------------------------------------------------------------

/** Distance (world) of the rim ring from the hex outline where props stand. */
const RIM_OFFSET = 0.2;
/** Island surface height at RIM_OFFSET (see island.ts ROWS: o=0.14 -> -0.085, o=0.32 -> -0.15). */
const RIM_Y = -0.085 + ((RIM_OFFSET - 0.14) / (0.32 - 0.14)) * (-0.15 + 0.085) - 0.018;
/** Hilltop tufts: world radius band from the hex centre (the middle 60% of the top stays clear). */
const HILL_R0 = 0.6;
const HILL_R1 = 0.72;

type Weights = Partial<Record<PropKind, number>>;

/** Mix of rim props per mood. */
const MIX: Record<Mood, Weights> = {
  meadow: { tree: 10, pine: 7, bush: 15, rock: 8, flower: 17, tuft: 30, special: 5 },
  valley: { tree: 6, pine: 5, bush: 11, rock: 24, flower: 8, tuft: 30, special: 7 },
};

/** Minimum "backness" (0 front .. 1 back) a kind needs, and its scale range. */
const BACK_NEEDED: Partial<Record<PropKind, number>> = { tree: 0.5, pine: 0.55, bush: 0.12, special: 0.0 };
const SCALE_RANGE: Record<PropKind, [number, number]> = {
  tree: [0.7, 1.15],
  pine: [0.7, 1.2],
  bush: [0.7, 1.15],
  rock: [0.55, 1.25],
  flower: [0.8, 1.15],
  tuft: [0.8, 1.3],
  reed: [0.85, 1.2],
  special: [0.9, 1.3],
};

/** Props are toy-sized: bigger than life so they read on a phone from the default camera. */
const RIM_MULT: Record<PropKind, number> = { tree: 1.45, pine: 1.4, bush: 1.4, rock: 1.5, flower: 1.6, tuft: 1.6, reed: 1.5, special: 1.5 };

const ORDER: PropKind[] = ['tree', 'pine', 'bush', 'rock', 'flower', 'tuft', 'reed', 'special'];

interface RimPoint {
  x: number;
  z: number;
  nx: number;
  nz: number;
  s: number;
}

function densify(ring: ReadonlyArray<readonly [number, number]>): { pts: RimPoint[]; length: number } {
  const n = ring.length;
  const segs: number[] = [];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % n]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    segs.push(l);
    total += l;
  }
  const pts: RimPoint[] = [];
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % n]!;
    const l = segs[i]!;
    const nx = (b[1] - a[1]) / (l || 1);
    const nz = -(b[0] - a[0]) / (l || 1);
    pts.push({ x: a[0], z: a[1], nx, nz, s: acc });
    acc += l;
  }
  return { pts, length: total };
}

function sampleRing(pts: readonly RimPoint[], length: number, s: number): RimPoint {
  const t = ((s % length) + length) % length;
  let lo = 0;
  let hi = pts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (pts[mid]!.s <= t) lo = mid;
    else hi = mid - 1;
  }
  const a = pts[lo]!;
  const b = pts[(lo + 1) % pts.length]!;
  const segLen = lo === pts.length - 1 ? length - a.s : b.s - a.s;
  const f = segLen > 0 ? (t - a.s) / segLen : 0;
  return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, nx: a.nx, nz: a.nz, s: t };
}

interface Plan {
  placements: Placement[];
  yaw: number[];
  tint: number[];
  hero: { x: number; y: number; z: number; yaw: number };
}

/** Full (high-tier) plan; lower tiers keep a prefix of each kind. */
function planScenery(o: SceneryOptions, foot: Record<PropKind, number>, tints: Record<PropKind, number[]>, heights: Record<PropKind, number>): Plan {
  const rng = makeRng(seedFrom(`${o.seed}|${o.radius}|${o.mood}`));
  const az = o.azimuth ?? Math.PI / 6 + Math.PI / 2;
  // Direction from the board centre to the default camera, in xz. The island's back is opposite.
  const camX = Math.sin(az);
  const camZ = Math.cos(az);

  const terrainByKey = new Map<string, TerrainTile>();
  for (const t of o.terrain) terrainByKey.set(hexKey(t), t);

  const outline = boardOutline(o.radius);
  const ring = offsetRing(outline, RIM_OFFSET, true);
  const { pts, length } = densify(ring);

  const placements: Placement[] = [];
  const yaw: number[] = [];
  const tint: number[] = [];
  const taken: Array<{ x: number; z: number; r: number }> = [];

  const add = (p: Placement, ry: number, tc: number, r: number): void => {
    placements.push(p);
    yaw.push(ry);
    tint.push(tc);
    taken.push({ x: p.x, z: p.z, r });
  };

  const free = (x: number, z: number, r: number): boolean => {
    for (const t of taken) if (Math.hypot(t.x - x, t.z - z) < (t.r + r) * 0.92) return false;
    return true;
  };

  // The hero prop goes first, at the back of the island, a little off-centre.
  const heroAngle = Math.atan2(-camZ, -camX) + 0.35;
  let bestS = 0;
  let bestDot = -2;
  for (let i = 0; i < 200; i++) {
    const p = sampleRing(pts, length, (i / 200) * length);
    const d = (p.nx * Math.cos(heroAngle) + p.nz * Math.sin(heroAngle)) * 1;
    if (d > bestDot) {
      bestDot = d;
      bestS = p.s;
    }
  }
  const hp = sampleRing(pts, length, bestS);
  const hero = { x: hp.x + hp.nx * 0.03, y: RIM_Y, z: hp.z + hp.nz * 0.03, yaw: Math.atan2(camX, camZ) };
  taken.push({ x: hero.x, z: hero.z, r: 0.3 });

  // Rim scatter.
  const weights = MIX[o.mood];
  const attempts = Math.ceil(length * 9);
  for (let i = 0; i < attempts; i++) {
    const p = sampleRing(pts, length, rng() * length);
    const lateral = (rng() - 0.5) * 0.08;
    const x = p.x + p.nx * lateral;
    const z = p.z + p.nz * lateral;
    // Never inside a playable hex (rim ring is outside, this guards concave corners).
    if (hexDistance(worldToHex(x, z), { q: 0, r: 0 }) <= o.radius) continue;
    const len = Math.hypot(x, z) || 1;
    const back = Math.max(0, Math.min(1, ((-x / len) * camX + (-z / len) * camZ) * 0.5 + 0.5));
    // Denser at the back, sparser at the front.
    if (rng() > 0.3 + 0.7 * back) continue;

    // The tile this stretch of rim hugs.
    const inner = worldToHex(p.x - p.nx * 0.5, p.z - p.nz * 0.5);
    const tt = terrainByKey.get(hexKey(inner));
    const atWater = tt?.kind === 'water';

    let total = 0;
    const eligible: Array<[PropKind, number]> = [];
    for (const k of ORDER) {
      let w = weights[k] ?? 0;
      if (k === 'reed') w = atWater ? (o.mood === 'meadow' ? 60 : 28) : 0;
      else if (atWater) w *= 0.5;
      const need = BACK_NEEDED[k];
      if (need !== undefined && back < need) w = 0;
      if (w > 0) {
        eligible.push([k, w]);
        total += w;
      }
    }
    if (total <= 0) continue;
    let pick = rng() * total;
    let kind = eligible[0]![0];
    for (const [k, w] of eligible) {
      pick -= w;
      if (pick <= 0) {
        kind = k;
        break;
      }
    }
    const [s0, s1] = SCALE_RANGE[kind];
    let scale = (s0 + rng() * (s1 - s0)) * RIM_MULT[kind];
    // Front props stay small.
    if (kind === 'bush' || kind === 'rock' || kind === 'special') scale *= 0.65 + 0.35 * back;
    const r = foot[kind] * scale;
    if (!free(x, z, r)) continue;
    // Keep tall things away from the hero.
    if (heights[kind] * scale > 0.3 && Math.hypot(x - hero.x, z - hero.z) < 0.5) continue;

    const tl = tints[kind];
    add(
      { kind, x, y: RIM_Y, z, scale, height: heights[kind] * scale },
      rng() * Math.PI * 2,
      tl.length ? tl[Math.floor(rng() * tl.length)]! : 0xffffff,
      r,
    );
  }

  // Hilltop tufts: only on hills (not walls), outer ring of the top, tiny.
  for (const t of o.terrain) {
    if (t.kind !== 'rock' || t.style === 'wall') continue;
    const c = hexToWorld(t);
    const top = t.height ? Math.max(1, t.height) * 0.5 - 0.1 : 0.4;
    const n = 3 + Math.floor(rng() * 3);
    const a0 = rng() * Math.PI * 2;
    for (let j = 0; j < n; j++) {
      const a = a0 + (j / n) * Math.PI * 2 + (rng() - 0.5) * 0.5;
      const rr = HILL_R0 + rng() * (HILL_R1 - HILL_R0);
      const x = c.x + Math.cos(a) * rr;
      const z = c.z + Math.sin(a) * rr;
      const flowerish = rng() < 0.3;
      const kind: PropKind = flowerish ? 'flower' : 'tuft';
      const scale = flowerish ? 0.4 + rng() * 0.12 : 0.6 + rng() * 0.3;
      const tl = tints[kind];
      add(
        { kind, x, y: top + 0.006, z, scale, height: heights[kind] * scale, hill: { q: t.q, r: t.r } },
        rng() * Math.PI * 2,
        tl[Math.floor(rng() * tl.length)]!,
        0.001,
      );
    }
  }

  return { placements, yaw, tint, hero };
}

// ---------------------------------------------------------------------------------------------
// Public builder
// ---------------------------------------------------------------------------------------------

export function buildScenery(opts: SceneryOptions): Scenery {
  const kinds = buildKinds(opts.mood);
  const foot = {} as Record<PropKind, number>;
  const tints = {} as Record<PropKind, number[]>;
  const heights = {} as Record<PropKind, number>;
  for (const k of ORDER) {
    foot[k] = kinds[k].foot;
    tints[k] = kinds[k].tints;
    heights[k] = geoHeight(kinds[k].geo);
  }

  const plan = planScenery(opts, foot, tints, heights);

  // Tier: keep the first `fraction` of each kind (the plan is in random order).
  const frac = TIER_FRACTION[opts.quality];
  const perKind = new Map<PropKind, number[]>();
  plan.placements.forEach((p, i) => {
    const l = perKind.get(p.kind) ?? [];
    l.push(i);
    perKind.set(p.kind, l);
  });
  const keep: number[] = [];
  for (const k of ORDER) {
    const l = perKind.get(k) ?? [];
    const take = frac >= 1 ? l.length : Math.ceil(l.length * frac);
    // Hilltop tufts are chosen by their own index so thinning does not empty the rim.
    for (let i = 0; i < take; i++) keep.push(l[i]!);
  }
  keep.sort((a, b) => a - b);

  const group = new Group();
  group.name = 'scenery';
  const swayUniforms: SwayUniforms[] = [];
  const geos: BufferGeometry[] = [];
  const mats: Material[] = [];
  const instanced: InstancedMesh[] = [];
  // Props never cast shadows: on a phone every caster is another draw in the shadow pass, and the
  // rim props barely land on anything. (Soft AO is baked into the island instead.)
  const shadows = false;
  const placed: Placement[] = [];
  let triangles = 0;

  const m = new Matrix4();
  const q = new Quaternion();
  const e = new Euler();
  const sv = new Vector3();
  const pv = new Vector3();
  const tc = new Color();

  for (const k of ORDER) {
    const idx = keep.filter((i) => plan.placements[i]!.kind === k);
    if (idx.length === 0) continue;
    const def = kinds[k];
    const mat = makeMaterial(def, k, swayUniforms);
    const mesh = new InstancedMesh(def.geo, mat, idx.length);
    mesh.name = `scenery-${k}`;
    idx.forEach((i, n) => {
      const p = plan.placements[i]!;
      const ry = plan.yaw[i]!;
      e.set(Math.sin(ry * 3) * 0.05, ry, Math.cos(ry * 5) * 0.05);
      q.setFromEuler(e);
      pv.set(p.x, p.y, p.z);
      sv.set(p.scale, p.scale, p.scale);
      m.compose(pv, q, sv);
      mesh.setMatrixAt(n, m);
      tc.setHex(plan.tint[i]!);
      mesh.setColorAt(n, tc);
      placed.push(p);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = shadows && def.shadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.userData.sway = def.sway > 0;
    group.add(mesh);
    instanced.push(mesh);
    geos.push(def.geo);
    mats.push(mat);
    triangles += triCount(def.geo) * idx.length;
  }
  for (const k of ORDER) if (!instanced.some((m2) => m2.name === `scenery-${k}`)) kinds[k].geo.dispose();

  // Hero prop (not instanced).
  const hero = buildHero(opts.mood);
  const heroMat = new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9, metalness: 0 });
  const heroGroup = new Group();
  heroGroup.name = 'scenery-hero';
  heroGroup.position.set(plan.hero.x, plan.hero.y, plan.hero.z);
  heroGroup.rotation.y = plan.hero.yaw;
  heroGroup.scale.setScalar(1.45);
  const heroBody = new Mesh(hero.body, heroMat);
  heroBody.castShadow = shadows;
  heroBody.receiveShadow = true;
  heroGroup.add(heroBody);
  geos.push(hero.body);
  triangles += triCount(hero.body);
  let blades: Mesh | null = null;
  if (hero.blades) {
    blades = new Mesh(hero.blades, heroMat);
    blades.position.copy(hero.hub);
    blades.castShadow = shadows;
    blades.userData.sway = true;
    heroGroup.add(blades);
    geos.push(hero.blades);
    triangles += triCount(hero.blades);
  }
  group.add(heroGroup);
  mats.push(heroMat);
  placed.push({ kind: 'special', x: plan.hero.x, y: plan.hero.y, z: plan.hero.z, scale: 1, height: hero.height });

  group.userData.placements = placed;
  group.userData.hero = { x: plan.hero.x, z: plan.hero.z };

  // Reduced motion: no sway, no spinning.
  let reduced = false;
  let mql: MediaQueryList | null = null;
  const onChange = (ev: MediaQueryListEvent): void => {
    reduced = ev.matches;
    for (const u of swayUniforms) u.uTime.value = 0;
  };
  try {
    if (typeof matchMedia === 'function') {
      mql = matchMedia('(prefers-reduced-motion: reduce)');
      reduced = mql.matches;
      mql.addEventListener?.('change', onChange);
    }
  } catch {
    mql = null;
  }

  return {
    group,
    stats: { drawCalls: instanced.length + 1 + (blades ? 1 : 0), triangles, props: placed.length },
    update(timeSec: number): void {
      if (reduced) {
        if (blades) blades.rotation.z = 0;
        return;
      }
      for (const u of swayUniforms) u.uTime.value = timeSec;
      if (blades) blades.rotation.z = -timeSec * 0.55;
    },
    dispose(): void {
      mql?.removeEventListener?.('change', onChange);
      for (const mesh of instanced) mesh.dispose();
      for (const g of geos) g.dispose();
      for (const mt of mats) mt.dispose();
      group.removeFromParent();
    },
  };
}
