/**
 * Marble skins of the 'next' look (and the classic colour variants). Each skin builds the same
 * parts as the cherry marble (an outer sphere, at most one extra mesh, the dark outline hull), so
 * a marble never costs more draw calls than today's. Textures are procedural canvases; without a
 * DOM (tests) the materials fall back to flat colours.
 */
import {
  CanvasTexture,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  RingGeometry,
  SphereGeometry,
  SRGBColorSpace,
  type Material,
  type Texture,
} from 'three';
import { MARBLE_RADIUS } from '../core/constants';
import { marbleById, type MarbleDef, type MarbleId } from '../marbles/catalogue';
import { addRim, buildNextMarble, buildOutline, swirlTexture, type NextMarble } from './marbleNext';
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

/** Wood: growth rings round the axis, warped by noise, with fine pores. */
export function woodTexture(light: number, dark: number): CanvasTexture | null {
  const a = rgb(light);
  const b = rgb(dark);
  return paint((_u, _v, x, y, z) => {
    const warp = fbm(x * 2.2, y * 2.2, z * 2.2, 3) * 2.4;
    const ring = Math.sin((y * 5.5 + warp) * Math.PI * 2);
    const k = 0.5 + 0.5 * ring;
    const pores = noise3(x * 38, y * 6, z * 38, 9);
    const m = Math.min(1, Math.max(0, k * k * 0.85 + (pores > 0.82 ? 0.25 : 0)));
    const col = mix(a, b, m);
    const sh = 0.94 + 0.12 * noise3(x * 9, y * 9, z * 9, 5);
    return [col[0] * sh, col[1] * sh, col[2] * sh];
  });
}

/** Planet: ocean, continents with a sandy shore, polar caps and soft clouds. Seamless round the sphere. */
export function planetTexture(ocean: number, land: number): CanvasTexture | null {
  const sea = rgb(ocean);
  const deep = mix(sea, [8, 24, 90], 0.45);
  const grass = rgb(land);
  const hill = mix(grass, [40, 110, 60], 0.5);
  const sand: RGB = [236, 214, 150];
  return paint((_u, _v, x, y, z) => {
    const n = fbm(x * 1.7 + 3, y * 1.7, z * 1.7, 21);
    let col: RGB = mix(deep, sea, Math.min(1, n * 1.6));
    if (n > 0.52) {
      const e = Math.min(1, (n - 0.52) / 0.12);
      col = mix(sand, mix(grass, hill, Math.min(1, (n - 0.6) / 0.15)), e);
    }
    if (Math.abs(y) > 0.86) col = mix(col, [245, 250, 255], Math.min(1, (Math.abs(y) - 0.86) / 0.07));
    const cl = fbm(x * 2.6 + 11, y * 3.2, z * 2.6, 44);
    const c = Math.min(1, Math.max(0, (cl - 0.56) / 0.12)) * 0.85;
    return mix(col, [255, 255, 255], c);
  });
}

/** Gold: warm brushed variation with a scatter of bright glints. */
export function goldTexture(base: number, hi: number): CanvasTexture | null {
  const a = rgb(base);
  const b = rgb(hi);
  const dark = mix(a, [200, 140, 0], 0.45);
  return paint((_u, _v, x, y, z) => {
    const n = fbm(x * 3, y * 3, z * 3, 61);
    let col = mix(dark, a, Math.min(1, n * 1.5));
    col = mix(col, b, Math.max(0, n - 0.62) * 2.4);
    const g = hash3(Math.floor(x * 60), Math.floor(y * 60), Math.floor(z * 60), 77);
    if (g > 0.965) col = mix(col, [255, 255, 255], 0.9);
    return col;
  });
}

const GLASS_BANDS: ReadonlyArray<RGB> = [
  [30, 150, 255], // blue
  [255, 255, 255], // white swirl
  [110, 220, 255], // aqua
  [10, 90, 225], // deep blue
];

/** The cherry marble keeps its dedicated builder; every other skin is built here. */
export function buildSkin(id: MarbleId, quality: Quality, env: Texture | null): NextMarble {
  const def = marbleById(id);
  if (def.id === 'cherry') return buildNextMarble(quality, env);
  switch (def.id) {
    case 'glass':
      return buildGlass(def, quality, env);
    case 'wood':
      return buildWood(def, quality, env);
    case 'planet':
      return buildPlanet(def, quality, env);
    case 'jelly':
      return buildJelly(def, quality, env);
    default:
      return buildGold(def, quality, env);
  }
}

interface Parts {
  geometry: SphereGeometry;
  material: Material;
  core: Mesh | null;
  disposables: Array<{ dispose(): void } | null>;
}

function finish(p: Parts): NextMarble {
  const hull = buildOutline();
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

function buildGlass(def: MarbleDef, quality: Quality, env: Texture | null): NextMarble {
  const swirl = swirlTexture(GLASS_BANDS);
  const geometry = new SphereGeometry(MARBLE_RADIUS, 24, 16);
  if (quality === 'low') {
    const material = new MeshStandardMaterial({
      color: swirl ? 0xffffff : def.next.base,
      map: swirl,
      emissive: 0xffffff,
      emissiveMap: swirl,
      emissiveIntensity: 0.2,
      roughness: 0.04,
      metalness: 0.1,
      envMap: env,
      envMapIntensity: def.next.envIntensity,
    });
    addRim(material, 3.2, 0.5);
    return finish({ geometry, material, core: null, disposables: [swirl] });
  }
  // Clear shell with a strong highlight over a blue-white swirl core (no transmission pass).
  const material = new MeshStandardMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.16,
    roughness: 0.02,
    metalness: 0,
    envMap: env,
    envMapIntensity: def.next.envIntensity,
    depthWrite: false,
  });
  addRim(material, 3.4, 0.6);
  const coreGeo = new SphereGeometry(MARBLE_RADIUS * 0.94, 20, 14);
  const coreMat = new MeshStandardMaterial({
    color: swirl ? 0xffffff : def.next.base,
    map: swirl,
    emissive: 0xffffff,
    emissiveMap: swirl,
    emissiveIntensity: 0.4,
    roughness: 0.3,
    metalness: 0,
  });
  return finish({ geometry, material, core: new Mesh(coreGeo, coreMat), disposables: [coreGeo, coreMat, swirl] });
}

function buildWood(def: MarbleDef, quality: Quality, env: Texture | null): NextMarble {
  const map = woodTexture(def.next.extra, def.next.accent);
  const geometry = new SphereGeometry(MARBLE_RADIUS, quality === 'low' ? 18 : 24, quality === 'low' ? 12 : 16);
  const material = new MeshStandardMaterial({
    color: map ? 0xffffff : def.next.base,
    map,
    emissive: 0xffffff,
    emissiveMap: map,
    emissiveIntensity: 0.1,
    roughness: def.next.roughness,
    metalness: 0,
    envMap: env,
    envMapIntensity: def.next.envIntensity,
  });
  return finish({ geometry, material, core: null, disposables: [map] });
}

function buildPlanet(def: MarbleDef, quality: Quality, env: Texture | null): NextMarble {
  const map = planetTexture(def.next.base, def.next.extra);
  const geometry = new SphereGeometry(MARBLE_RADIUS, 24, 16);
  const material = new MeshStandardMaterial({
    color: map ? 0xffffff : def.next.base,
    map,
    emissive: 0xffffff,
    emissiveMap: map,
    emissiveIntensity: 0.4,
    roughness: def.next.roughness,
    metalness: 0,
    envMap: env,
    envMapIntensity: def.next.envIntensity,
  });
  addRim(material, 3, 0.35);
  const disposables: Array<{ dispose(): void } | null> = [map];
  let core: Mesh | null = null;
  if (quality !== 'low') {
    // A tiny tilted ring (the extra mesh, in the slot the cherry's core uses).
    const ringGeo = new RingGeometry(MARBLE_RADIUS * 1.32, MARBLE_RADIUS * 1.62, 36);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new MeshBasicMaterial({ color: 0xf6dfa4, side: DoubleSide, transparent: true, opacity: 0.95, depthWrite: false });
    core = new Mesh(ringGeo, ringMat);
    core.rotation.set(0.38, 0, 0.3);
    disposables.push(ringGeo, ringMat);
  }
  return finish({ geometry, material, core, disposables });
}

function buildJelly(def: MarbleDef, quality: Quality, env: Texture | null): NextMarble {
  const geometry = new SphereGeometry(MARBLE_RADIUS, 24, 16);
  const material = new MeshStandardMaterial({
    color: def.next.base,
    emissive: def.next.extra,
    emissiveIntensity: 0.5,
    transparent: true,
    opacity: quality === 'low' ? 0.9 : 0.62,
    roughness: def.next.roughness,
    metalness: 0,
    envMap: env,
    envMapIntensity: def.next.envIntensity,
    depthWrite: false,
  });
  addRim(material, 2.6, 0.45);
  if (quality === 'low') return finish({ geometry, material, core: null, disposables: [] });
  // A brighter heart inside, like a sweet in jelly.
  const coreGeo = new SphereGeometry(MARBLE_RADIUS * 0.58, 16, 12);
  const coreMat = new MeshStandardMaterial({ color: def.next.accent, emissive: def.next.accent, emissiveIntensity: 0.55, roughness: 0.4, metalness: 0 });
  return finish({ geometry, material, core: new Mesh(coreGeo, coreMat), disposables: [coreGeo, coreMat] });
}

function buildGold(def: MarbleDef, quality: Quality, env: Texture | null): NextMarble {
  const map = goldTexture(def.next.base, def.next.accent);
  const geometry = new SphereGeometry(MARBLE_RADIUS, 24, 16);
  const material = new MeshStandardMaterial({
    color: map ? 0xffffff : def.next.base,
    map,
    emissive: 0xffc400,
    emissiveMap: map,
    emissiveIntensity: 0.35,
    roughness: def.next.roughness,
    metalness: def.next.metalness,
    envMap: env,
    envMapIntensity: quality === 'low' ? def.next.envIntensity * 0.8 : def.next.envIntensity,
  });
  return finish({ geometry, material, core: null, disposables: [map] });
}
