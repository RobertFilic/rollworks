/**
 * The six marble materials of the 'next' look: Glass, Steel, Obsidian, Porcelain, Brass, Aurora.
 * Each skin builds an outer sphere, at most one extra mesh and the thin outline hull, so a marble
 * never costs more draw calls than the glass. Textures are procedural canvases; without a DOM
 * (tests) the materials fall back to flat colours.
 */
import {
  CanvasTexture,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
  type Material,
  type Texture,
} from 'three';
import { MARBLE_RADIUS } from '../core/constants';
import { marbleById, type MarbleDef, type MarbleId } from '../marbles/catalogue';
import { addRim, buildNextMarble, buildOutline, type NextMarble } from './marbleNext';
import type { Quality } from './settings';

// ---- tiny deterministic noise --------------------------------------------------------------

function hash3(x: number, y: number, z: number, seed: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(z | 0, 1274126177) + Math.imul(seed, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Value noise in 3D, 0..1. */
export function noise3(x: number, y: number, z: number, seed = 1): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const fx = smooth(x - xi);
  const fy = smooth(y - yi);
  const fz = smooth(z - zi);
  const l = (a: number, b: number, k: number): number => a + (b - a) * k;
  const c = (dx: number, dy: number, dz: number): number => hash3(xi + dx, yi + dy, zi + dz, seed);
  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), fx), l(c(0, 1, 0), c(1, 1, 0), fx), fy),
    l(l(c(0, 0, 1), c(1, 0, 1), fx), l(c(0, 1, 1), c(1, 1, 1), fx), fy),
    fz,
  );
}

function fbm(x: number, y: number, z: number, seed: number): number {
  return noise3(x, y, z, seed) * 0.55 + noise3(x * 2.1, y * 2.1, z * 2.1, seed + 7) * 0.3 + noise3(x * 4.3, y * 4.3, z * 4.3, seed + 13) * 0.15;
}

type RGB = readonly [number, number, number];
const rgb = (hex: number): RGB => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

const W = 256;
const H = 128;

/** Paint an equirectangular texture from a per-pixel function of (u, v, point on the unit sphere). */
function paint(fn: (u: number, v: number, px: number, py: number, pz: number) => RGB): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return null;
  const img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const v = y / (H - 1);
    const lat = (0.5 - v) * Math.PI;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const lon = u * Math.PI * 2;
      const cl = Math.cos(lat);
      const col = fn(u, v, cl * Math.cos(lon), Math.sin(lat), cl * Math.sin(lon));
      const i = (y * W + x) * 4;
      img.data[i] = col[0];
      img.data[i + 1] = col[1];
      img.data[i + 2] = col[2];
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = RepeatWrapping;
  return t;
}

/** Brushed metal: fine streaks round the axis in two values of the base, so the highlight looks combed. */
export function brushedTexture(light: number, dark: number, seed = 5): CanvasTexture | null {
  const a = rgb(light);
  const b = rgb(dark);
  return paint((_u, _v, x, y, z) => {
    // Streaks follow lines of latitude: noise varies strongly with y, weakly around.
    const n = noise3(x * 3, y * 90, z * 3, seed) * 0.6 + noise3(x * 7, y * 30, z * 7, seed + 3) * 0.4;
    const col = mix(b, a, 0.25 + n * 0.75);
    return col;
  });
}

/** Porcelain: glazed white with a single blue line on a tilted great circle that wavers a hair. */
export function porcelainTexture(white: number, blue: number): CanvasTexture | null {
  const w = rgb(white);
  const c = rgb(blue);
  const n = [0.34, 0.9, 0.28];
  const nl = Math.hypot(n[0]!, n[1]!, n[2]!);
  return paint((_u, _v, x, y, z) => {
    const d = (x * n[0]! + y * n[1]! + z * n[2]!) / nl + (noise3(x * 6, y * 6, z * 6, 31) - 0.5) * 0.012;
    const line = 1 - smooth(Math.min(1, Math.max(0, (Math.abs(d) - 0.022) / 0.012)));
    const gl = 0.96 + 0.04 * noise3(x * 5, y * 5, z * 5, 9);
    const base = mix(w, [w[0] * gl, w[1] * gl, w[2] * gl], 1);
    return mix(base, c, line);
  });
}

/** Aurora: slow drifting bands of teal, violet, rose and pale gold. */
export function auroraTexture(a: number, b: number, c: number): CanvasTexture | null {
  const A = rgb(a);
  const B = rgb(b);
  const C = rgb(c);
  const gold: RGB = [242, 222, 178];
  return paint((_u, _v, x, y, z) => {
    const n = fbm(x * 1.6 + 2, y * 1.6, z * 1.6, 71) * 3 + y * 1.2;
    const t = n - Math.floor(n);
    const k = t * 4;
    const i = Math.floor(k);
    const f = smooth(k - i);
    const stops = [A, B, C, gold, A];
    return mix(stops[i]!, stops[i + 1]!, f);
  });
}

/** Per-id builder; the glass is the shared one in marbleNext. */
export function buildSkin(id: MarbleId, quality: Quality, env: Texture | null): NextMarble {
  const def = marbleById(id);
  switch (def.id) {
    case 'steel':
      return buildMetal(def, quality, env, 0xe9edf0, 0x8d96a0, 0xb9c1c9);
    case 'brass':
      return buildMetal(def, quality, env, 0xf1d9a0, 0xa97830, 0xe3c98a);
    case 'obsidian':
      return buildObsidian(def, quality, env);
    case 'porcelain':
      return buildPorcelain(def, quality, env);
    case 'aurora':
      return buildAurora(def, quality, env);
    default:
      return buildNextMarble(quality, env, def.next.base, def.next.extra);
  }
}

interface Parts {
  geometry: SphereGeometry;
  material: Material;
  core: Mesh | null;
  disposables: Array<{ dispose(): void } | null>;
  hull?: { outline: Mesh; dispose(): void };
}

function finish(p: Parts): NextMarble {
  const hull = p.hull ?? buildOutline();
  return {
    geometry: p.geometry,
    material: p.material,
    core: p.core,
    outline: hull.outline,
    dispose() {
      hull.dispose();
      p.geometry.dispose();
      p.material.dispose();
      for (const d of p.disposables) d?.dispose();
    },
  };
}

function buildMetal(def: MarbleDef, quality: Quality, env: Texture | null, hi: number, lo: number, tint: number): NextMarble {
  const map = brushedTexture(hi, lo, def.id === 'brass' ? 11 : 5);
  const geometry = new SphereGeometry(MARBLE_RADIUS, quality === 'low' ? 18 : 24, quality === 'low' ? 12 : 16);
  const material = new MeshStandardMaterial({
    color: map ? tint : def.next.base,
    map,
    roughness: def.next.roughness,
    metalness: def.next.metalness,
    envMap: env,
    envMapIntensity: def.next.envIntensity,
  });
  return finish({ geometry, material, core: null, disposables: [map] });
}

function buildObsidian(def: MarbleDef, quality: Quality, env: Texture | null): NextMarble {
  const geometry = new SphereGeometry(MARBLE_RADIUS, 24, 16);
  const common = { color: def.next.base, roughness: def.next.roughness, metalness: def.next.metalness, envMap: env, envMapIntensity: def.next.envIntensity };
  const material =
    quality === 'low'
      ? new MeshStandardMaterial(common)
      : new MeshPhysicalMaterial({ ...common, clearcoat: 1, clearcoatRoughness: 0.04, reflectivity: 0.7 });
  // A cool sheen at the edge keeps the black readable on dark tiles.
  addRim(material as MeshStandardMaterial, 2.4, 0.5, [0.45, 0.55, 0.8]);
  // A paler hull for a black body: the line against the ground stays visible.
  const hull = buildOutline(0x8f9bb4, 0.42);
  return finish({ geometry, material, core: null, disposables: [], hull });
}

function buildPorcelain(def: MarbleDef, quality: Quality, env: Texture | null): NextMarble {
  const map = porcelainTexture(def.next.base, def.next.accent);
  const geometry = new SphereGeometry(MARBLE_RADIUS, 24, 16);
  const common = { color: map ? 0xffffff : def.next.base, map, roughness: def.next.roughness, metalness: 0, envMap: env, envMapIntensity: def.next.envIntensity };
  const material = quality === 'low' ? new MeshStandardMaterial(common) : new MeshPhysicalMaterial({ ...common, clearcoat: 0.8, clearcoatRoughness: 0.08 });
  return finish({ geometry, material, core: null, disposables: [map] });
}

function buildAurora(def: MarbleDef, quality: Quality, env: Texture | null): NextMarble {
  const map = auroraTexture(def.next.base, def.next.accent, def.next.extra);
  const geometry = new SphereGeometry(MARBLE_RADIUS, 24, 16);
  const common = { color: map ? 0xffffff : def.next.base, map, roughness: def.next.roughness, metalness: def.next.metalness, envMap: env, envMapIntensity: def.next.envIntensity };
  const material =
    quality === 'low'
      ? new MeshStandardMaterial({ ...common, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.15 })
      : new MeshPhysicalMaterial({ ...common, iridescence: 1, iridescenceIOR: 1.6, iridescenceThicknessMinimum: 180, iridescenceThicknessMaximum: 520, clearcoat: 0.6, clearcoatRoughness: 0.06 });
  addRim(material as MeshStandardMaterial, 3, 0.35, [0.8, 0.9, 1.0]);
  return finish({ geometry, material, core: null, disposables: [map] });
}
