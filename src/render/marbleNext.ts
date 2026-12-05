/**
 * Shared pieces of the six marble materials of the 'next' look, and the Glass marble itself:
 * a clear shell (no transmission pass) around a small opaque core of colour; on low, one
 * env-reflective sphere. No faces, no cartoon: materials carry the personality.
 */
import {
  BackSide,
  Color,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  type Material,
  type Texture,
} from 'three';
import { MARBLE_RADIUS } from '../core/constants';
import type { Quality } from './settings';

export interface NextMarble {
  /** The outer sphere: put this on the marble Mesh. */
  readonly geometry: SphereGeometry;
  readonly material: Material;
  /** Inner mesh (a colour core, an extra ring); a child of the marble mesh. */
  readonly core: Mesh | null;
  /** Thin back-face hull a little larger than the marble, so it separates from pale ground. */
  readonly outline: Mesh;
  dispose(): void;
}

/** Add a soft fresnel rim to a standard material (cheap: one pow in the fragment shader). */
export function addRim(m: MeshStandardMaterial, power = 2.6, strength = 0.55, tint: readonly [number, number, number] = [0.85, 0.92, 1.0]): void {
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
       float rim = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), ${power.toFixed(2)});
       totalEmissiveRadiance += vec3(${tint[0].toFixed(2)}, ${tint[1].toFixed(2)}, ${tint[2].toFixed(2)}) * rim * ${strength.toFixed(2)};`,
    );
  };
  m.customProgramCacheKey = () => `marble-rim-${power}-${strength}-${tint.join(',')}`;
}

/** Thin back-face hull around the marble (shared by every skin): a quiet ink line, not a cartoon outline. */
export function buildOutline(color = 0x1f2733, opacity = 0.5): { outline: Mesh; dispose(): void } {
  const geo = new SphereGeometry(MARBLE_RADIUS * 1.075, 16, 12);
  const mat = new MeshBasicMaterial({ color: new Color(color), side: BackSide, transparent: true, opacity, depthWrite: false });
  return {
    outline: new Mesh(geo, mat),
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

/** The Glass marble (the default). */
export function buildNextMarble(quality: Quality, env: Texture | null, base = 0x3f9fd2, tint = 0xcfeaf8): NextMarble {
  // A deep blue-teal line, not neutral ink: the marble reads as coloured glass on bone tiles and on night.
  const hull = buildOutline(0x17405e, 0.62);
  const geometry = new SphereGeometry(MARBLE_RADIUS, 24, 16);
  if (quality === 'low') {
    const material = new MeshStandardMaterial({ color: base, roughness: 0.06, metalness: 0.15, envMap: env, envMapIntensity: 1.6 });
    addRim(material, 3, 0.45);
    return {
      geometry,
      material,
      core: null,
      outline: hull.outline,
      dispose() {
        hull.dispose();
        geometry.dispose();
        material.dispose();
      },
    };
  }
  // Glass shell without transmission (a transmissive material makes three draw the whole opaque scene
  // a second time: ~2x calls on phones). At marble size the look is the same: a clear shell with bright
  // reflections over a small core of colour.
  const material = new MeshStandardMaterial({
    color: tint,
    transparent: true,
    opacity: 0.26,
    roughness: 0.02,
    metalness: 0,
    envMap: env,
    envMapIntensity: 2.2,
    depthWrite: false,
  });
  addRim(material, 3.2, 0.7);
  const coreGeo = new SphereGeometry(MARBLE_RADIUS * 0.6, 20, 14);
  const coreMat = new MeshStandardMaterial({ color: base, emissive: base, emissiveIntensity: 0.4, roughness: 0.22, metalness: 0 });
  return {
    geometry,
    material,
    core: new Mesh(coreGeo, coreMat),
    outline: hull.outline,
    dispose() {
      hull.dispose();
      geometry.dispose();
      material.dispose();
      coreGeo.dispose();
      coreMat.dispose();
    },
  };
}
