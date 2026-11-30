/**
 * The glass marble of the 'next' look. Medium/high: a transmissive glass sphere (IOR 1.5) around a
 * smaller opaque core with a twisted colour swirl, like a classic toy marble. Low: one
 * env-map-reflective sphere carrying the swirl, with a fresnel rim, no transmission.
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
import type { Quality } from './settings';

const BANDS: ReadonlyArray<readonly [number, number, number]> = [
  [235, 24, 56], // red
  [255, 248, 224], // cream
  [255, 190, 20], // amber
  [150, 12, 64], // deep red
];

/** Equirectangular swirl: three twisted ribbons that wrap seamlessly. null without a DOM. */
export function swirlTexture(): CanvasTexture | null {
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
      const k = Math.min(3, Math.floor(t * 4));
      const f = t * 4 - k;
      const a = BANDS[k]!;
      const b = BANDS[(k + 1) % 4]!;
      const m = f < 0.78 ? 0 : (f - 0.78) / 0.22; // crisp bands, soft edge
      const i = (y * W + x) * 4;
      img.data[i] = a[0] + (b[0] - a[0]) * m;
      img.data[i + 1] = a[1] + (b[1] - a[1]) * m;
      img.data[i + 2] = a[2] + (b[2] - a[2]) * m;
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
  dispose(): void;
}

/** Add a soft fresnel rim to a standard material (cheap: one pow in the fragment shader). */
function addRim(m: MeshStandardMaterial): void {
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
       float rim = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 2.6);
       totalEmissiveRadiance += vec3(0.75, 0.9, 1.0) * rim * 0.55;`,
    );
  };
  m.customProgramCacheKey = () => 'marble-rim';
}

export function buildNextMarble(quality: Quality, env: Texture | null): NextMarble {
  const swirl = swirlTexture();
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
      dispose() {
        geometry.dispose();
        material.dispose();
        swirl?.dispose();
      },
    };
  }
  const geometry = new SphereGeometry(MARBLE_RADIUS, 32, 20);
  const material = new MeshPhysicalMaterial({
    color: 0xffffff,
    transmission: 1,
    thickness: MARBLE_RADIUS * 1.7,
    ior: 1.5,
    roughness: 0.03,
    metalness: 0,
    specularIntensity: 1,
    attenuationColor: 0xffc4d0,
    attenuationDistance: 0.35,
    envMap: env,
    envMapIntensity: 1.7,
  });
  const coreGeo = new SphereGeometry(MARBLE_RADIUS * 0.78, 24, 16);
  const coreMat = new MeshStandardMaterial({
    color: swirl ? 0xffffff : 0xff4d4d,
    map: swirl,
    emissive: 0xffffff,
    emissiveMap: swirl,
    emissiveIntensity: 0.22,
    roughness: 0.45,
    metalness: 0,
  });
  const core = new Mesh(coreGeo, coreMat);
  return {
    geometry,
    material,
    core,
    dispose() {
      geometry.dispose();
      material.dispose();
      coreGeo.dispose();
      coreMat.dispose();
      swirl?.dispose();
    },
  };
}
