/**
 * The glass marble of the 'next' look. Medium/high: a clear glass shell (no transmission pass) around a
 * smaller opaque core with a twisted colour swirl, like a classic toy marble. Low: one
 * env-map-reflective sphere carrying the swirl, with a fresnel rim, no transmission.
 */
import {
  BackSide,
  CanvasTexture,
  MeshBasicMaterial,
  Mesh,
  MeshStandardMaterial,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
  type Material,
  type Texture,
} from 'three';
import { MARBLE_RADIUS } from '../core/constants';
import type { Quality } from './settings';

export type Bands = ReadonlyArray<readonly [number, number, number]>;

const BANDS: ReadonlyArray<readonly [number, number, number]> = [
  [226, 8, 40], // vivid red
  [255, 255, 255], // white swirl
  [236, 16, 52], // cherry
  [176, 0, 36], // deep cherry
];

/** Equirectangular swirl: three twisted ribbons that wrap seamlessly. null without a DOM. */
export function swirlTexture(bands: Bands = BANDS): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const W = 256;
  const H = 128;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return null;
  const img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const v = y / (H - 1);
    for (let x = 0; x < W; x++) {
      const u = x / W;
      // Ribbon phase: three turns round the equator, twisted along the meridian.
      const ph = u * 3 + 0.42 * Math.sin(v * Math.PI * 2 + u * Math.PI * 4) + v * 1.5;
      const t = ph - Math.floor(ph);
      // Mostly red (vivid to cherry) with one thin white ribbon.
      const w = Math.max(0, 1 - Math.abs(t - 0.5) / 0.09);
      const shade = 0.5 + 0.5 * Math.sin(t * Math.PI * 2);
      const r0 = bands[0]!;
      const r1 = bands[3]!;
      const wh = bands[1]!;
      const m = w * w * (3 - 2 * w);
      const i = (y * W + x) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const base = r0[ch]! + (r1[ch]! - r0[ch]!) * shade;
        img.data[i + ch] = base + (wh[ch]! - base) * m;
      }
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = RepeatWrapping;
  return t;
}

export interface NextMarble {
  /** The outer sphere: put this on the marble Mesh. */
  readonly geometry: SphereGeometry;
  readonly material: Material;
  /** Inner swirl (medium/high); a child of the marble mesh. */
  readonly core: Mesh | null;
  /** Dark back-face hull a little larger than the marble, so it separates from pale ground. */
  readonly outline: Mesh;
  dispose(): void;
}

/** Add a soft fresnel rim to a standard material (cheap: one pow in the fragment shader). */
export function addRim(m: MeshStandardMaterial, power = 2.6, strength = 0.55): void {
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
       float rim = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), ${power.toFixed(2)});
       totalEmissiveRadiance += vec3(0.75, 0.9, 1.0) * rim * ${strength.toFixed(2)};`,
    );
  };
  m.customProgramCacheKey = () => `marble-rim-${power}-${strength}`;
}

/** Dark back-face hull around the marble (shared by every skin). */
export function buildOutline(): { outline: Mesh; dispose(): void } {
  const geo = new SphereGeometry(MARBLE_RADIUS * 1.16, 16, 12);
  const mat = new MeshBasicMaterial({ color: 0x0b1840, side: BackSide, transparent: true, opacity: 0.8, depthWrite: false });
  return {
    outline: new Mesh(geo, mat),
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

export function buildNextMarble(quality: Quality, env: Texture | null): NextMarble {
  const swirl = swirlTexture();
  const hullGeo = new SphereGeometry(MARBLE_RADIUS * 1.16, 16, 12);
  const hullMat = new MeshBasicMaterial({ color: 0x0b1840, side: BackSide, transparent: true, opacity: 0.8, depthWrite: false });
  const outline = new Mesh(hullGeo, hullMat);
  const disposeHull = (): void => {
    hullGeo.dispose();
    hullMat.dispose();
  };
  if (quality === 'low') {
    const geometry = new SphereGeometry(MARBLE_RADIUS, 24, 16);
    const material = new MeshStandardMaterial({
      color: swirl ? 0xffffff : 0xff4d4d,
      map: swirl,
      roughness: 0.08,
      metalness: 0.1,
      envMap: env,
      envMapIntensity: 1.5,
    });
    addRim(material);
    return {
      geometry,
      material,
      core: null,
      outline,
      dispose() {
        disposeHull();
        geometry.dispose();
        material.dispose();
        swirl?.dispose();
      },
    };
  }
  // Glass shell without transmission: a transmissive material makes three draw the whole opaque
  // scene a second time into an offscreen target (it doubled draw calls and triangles on phones).
  // At marble size the look is the same: a clear shell with bright reflections over the swirl core.
  const geometry = new SphereGeometry(MARBLE_RADIUS, 24, 16);
  const material = new MeshStandardMaterial({
    color: 0xffffff,
    transparent: true,
    // Kept faint so the cherry core shows through: a brighter shell washed the marble out to
    // pale pink at phone size. The rim is confined to the very edge for the same reason.
    opacity: 0.1,
    roughness: 0.04,
    metalness: 0,
    envMap: env,
    envMapIntensity: 0.9,
    depthWrite: false,
  });
  addRim(material, 4.5, 0.4);
  const coreGeo = new SphereGeometry(MARBLE_RADIUS * 0.94, 20, 14);
  const coreMat = new MeshStandardMaterial({
    color: swirl ? 0xffffff : 0xff4d4d,
    map: swirl,
    emissive: 0xffffff,
    emissiveMap: swirl,
    emissiveIntensity: 0.9,
    roughness: 0.45,
    metalness: 0,
  });
  const core = new Mesh(coreGeo, coreMat);
  return {
    geometry,
    material,
    core,
    outline,
    dispose() {
      disposeHull();
      geometry.dispose();
      material.dispose();
      coreGeo.dispose();
      coreMat.dispose();
      swirl?.dispose();
    },
  };
}
