/**
 * Water for the 'next' look.
 *  - medium/high: each water hex is a small subdivided disc; a shader (onBeforeCompile on a standard
 *    material, so lights, shadows and tone mapping still apply) animates gentle vertex waves and a
 *    wave normal, tints from deep to shallow, and draws a soft wobbling foam band only where the
 *    water meets land (not between two water tiles).
 *  - low: the same discs at low density with vertex colours (deep centre, pale shore, foam on
 *    land-facing edges) and the old scrolling texture. No per-pixel waves.
 */
import { BufferGeometry, CanvasTexture, Color, Float32BufferAttribute, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, Vector2, type Texture } from 'three';
import { sideAngle } from '../core/hex';
import type { Side } from '../core/types';

export interface WaterHex {
  x: number;
  z: number;
  /** For each side 0-5: true when the neighbour is not water (land, hill, pit or off the board). */
  land: readonly boolean[];
}

/** Hex radius of the water discs: reaches the shared tile border so there is no gap. */
export const WATER_R = 1.0;

const DEEP = 0x1f7ae6;
const SHALLOW = 0x6fd9ea;
const FOAM = 0xf2fbff;

/**
 * A flat hex disc subdivided in `n` rings. Ring k has 6k vertices; vertex m on it lies on sector
 * floor(m / k), a fraction of the way from corner s to corner s+1. Returns local xz and indices
 * (counter-clockwise seen from above).
 */
export function hexDisc(R: number, n: number): { xz: number[]; idx: number[]; ringOf: number[]; sectorOf: number[]; tOf: number[] } {
  const xz: number[] = [0, 0];
  const ringOf: number[] = [0];
  const sectorOf: number[] = [0];
  const tOf: number[] = [0];
  const off = (k: number): number => (k === 0 ? 0 : 3 * k * (k - 1) + 1);
  const corner = (s: number): [number, number] => [Math.cos((s * Math.PI) / 3), Math.sin((s * Math.PI) / 3)];
  for (let k = 1; k <= n; k++) {
    for (let m = 0; m < 6 * k; m++) {
      const s = Math.floor(m / k);
      const t = (m % k) / k;
      const a = corner(s);
      const b = corner((s + 1) % 6);
      xz.push((a[0] + (b[0] - a[0]) * t) * R * (k / n), (a[1] + (b[1] - a[1]) * t) * R * (k / n));
      ringOf.push(k);
      sectorOf.push(s);
      tOf.push(t);
    }
  }
  const idx: number[] = [];
  const at = (k: number, i: number): number => (k === 0 ? 0 : off(k) + (((i % (6 * k)) + 6 * k) % (6 * k)));
  for (let k = 1; k <= n; k++) {
    for (let s = 0; s < 6; s++) {
      for (let j = 0; j < k; j++) {
        const o0 = at(k, s * k + j);
        const o1 = at(k, s * k + j + 1);
        const i0 = at(k - 1, s * (k - 1) + Math.min(j, k - 1));
        tri(idx, xz, o0, o1, i0);
        if (j < k - 1) {
          const i1 = at(k - 1, s * (k - 1) + j + 1);
          tri(idx, xz, i0, o1, i1);
        }
      }
    }
  }
  return { xz, idx, ringOf, sectorOf, tOf };
}

/** Push a triangle wound so its normal points up (+y), for xz positions. */
function tri(idx: number[], xz: number[], a: number, b: number, c: number): void {
  const ax = xz[a * 2]!, az = xz[a * 2 + 1]!;
  const cross = (xz[b * 2]! - ax) * (xz[c * 2 + 1]! - az) - (xz[b * 2 + 1]! - az) * (xz[c * 2]! - ax);
  // For a triangle in xz, +y normal needs (b - a) x (c - a) pointing to -z-ish: cross < 0.
  if (cross < 0) idx.push(a, b, c);
  else idx.push(a, c, b);
}

/** Water surface for many hexes, merged: position, normal, color, aLocal, aLandA, aLandB. */
export function waterGeometry(hexes: readonly WaterHex[], y: number, rings: number): BufferGeometry {
  const disc = hexDisc(WATER_R, rings);
  const nv = disc.xz.length / 2;
  const pos: number[] = [];
  const nrm: number[] = [];
  const col: number[] = [];
  const loc: number[] = [];
  const uv: number[] = [];
  const landA: number[] = [];
  const landB: number[] = [];
  const idx: number[] = [];
  const deep = new Color(DEEP);
  const shallow = new Color(SHALLOW);
  const foam = new Color(FOAM);
  const c = new Color();
  for (const h of hexes) {
    const base = pos.length / 3;
    for (let v = 0; v < nv; v++) {
      const lx = disc.xz[v * 2]!;
      const lz = disc.xz[v * 2 + 1]!;
      pos.push(h.x + lx, y, h.z + lz);
      nrm.push(0, 1, 0);
      loc.push(lx / WATER_R, lz / WATER_R);
      uv.push((h.x + lx) * 0.42, (h.z + lz) * 0.42);
      const L = (i: number): number => (h.land[((i % 6) + 6) % 6] ? 1 : 0);
      landA.push(L(0), L(1), L(2));
      landB.push(L(3), L(4), L(5));
      // Low-tier colour: deep in the middle, pale toward land-facing edges, foam right at them.
      const ring = disc.ringOf[v]!;
      const rf = ring / rings;
      let near = 0;
      if (ring > 0) {
        // Sector s lies on side s+1; a corner vertex (t = 0) also touches side s.
        const s = disc.sectorOf[v]!;
        const t = disc.tOf[v]!;
        near = Math.max(L(s + 1) * (t === 0 ? 1 : 1), t === 0 ? L(s) : 0);
      }
      c.copy(deep).lerp(shallow, near * Math.max(0, rf - 0.35) * 0.9);
      if (near > 0 && ring === rings) c.lerp(foam, 0.55);
      col.push(c.r, c.g, c.b);
    }
    for (const i of disc.idx) idx.push(base + i);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('aLocal', new Float32BufferAttribute(loc, 2));
  g.setAttribute('aLandA', new Float32BufferAttribute(landA, 3));
  g.setAttribute('aLandB', new Float32BufferAttribute(landB, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

const WAVES = /* glsl */ `
  float waveH(vec2 p, float t) {
    return 0.5 * sin(dot(p, vec2(4.1, 2.3)) + t * 1.2)
         + 0.35 * sin(dot(p, vec2(-2.7, 5.2)) - t * 1.0)
         + 0.2 * sin(dot(p, vec2(7.1, -3.3)) + t * 1.9);
  }
  vec2 waveGrad(vec2 p, float t) {
    return 0.5 * cos(dot(p, vec2(4.1, 2.3)) + t * 1.2) * vec2(4.1, 2.3)
         + 0.35 * cos(dot(p, vec2(-2.7, 5.2)) - t * 1.0) * vec2(-2.7, 5.2)
         + 0.2 * cos(dot(p, vec2(7.1, -3.3)) + t * 1.9) * vec2(7.1, -3.3);
  }
`;

export interface RichWater {
  material: MeshStandardMaterial;
  time: { value: number };
}

/** Animated water for medium/high. Drive it by setting `time.value` (seconds). */
export function richWaterMaterial(): RichWater {
  const time = { value: 0 };
  const material = new MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0,
    envMapIntensity: 0.25,
    transparent: true,
    opacity: 1,
    depthWrite: false,
  });
  // Wave phases are large numbers: never let a phone fall back to mediump in this shader.
  material.precision = 'highp';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.uniforms.uDeep = { value: new Color(DEEP) };
    shader.uniforms.uShallow = { value: new Color(SHALLOW) };
    shader.uniforms.uFoam = { value: new Color(FOAM) };
    shader.uniforms.uN = { value: [0, 1, 2, 3, 4, 5].map((i) => new Vector2(Math.cos(sideAngle(i as Side)), Math.sin(sideAngle(i as Side)))) };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         attribute vec2 aLocal; attribute vec3 aLandA; attribute vec3 aLandB;
         varying vec2 vLocal; varying vec3 vLandA; varying vec3 vLandB; varying vec2 vW;
         uniform float uTime;
         ${WAVES}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vLocal = aLocal; vLandA = aLandA; vLandB = aLandB; vW = position.xz;
         transformed.y += waveH(position.xz, uTime) * 0.016;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec2 vLocal; varying vec3 vLandA; varying vec3 vLandB; varying vec2 vW;
         uniform float uTime; uniform vec2 uN[6];
         uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uFoam;
         ${WAVES}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float foam = 0.0;
         float shore = 0.0;
         for (int i = 0; i < 6; i++) {
           float land = i < 3 ? vLandA[i] : vLandB[i - 3];
           float d = 0.866 - dot(vLocal, uN[i]);
           d += 0.022 * (sin(dot(vW, vec2(13.0, 9.0)) + uTime * 1.4 + float(i)) + sin(dot(vW, vec2(-8.0, 12.0)) - uTime * 1.1));
           foam = max(foam, land * (1.0 - smoothstep(0.02, 0.12, d)));
           shore = max(shore, land * (1.0 - smoothstep(0.0, 0.5, d)));
         }
         // Gentle wave crests: thin, slightly wavy light lines drifting across the pond (two layers
         // at different angles). Lines, not blobs: they stay readable at phone size, and unlike a
         // product of sines they never form a checkerboard.
         float c1 = sin(dot(vW, vec2(6.4, 3.6)) + 0.7 * sin(dot(vW, vec2(-3.1, 5.2)) + uTime * 0.7) + uTime * 1.2);
         float c2 = sin(dot(vW, vec2(-4.6, 5.8)) + 0.8 * sin(dot(vW, vec2(4.0, 2.4)) - uTime * 0.6) - uTime * 0.9);
         float crest = smoothstep(0.80, 0.97, c1) * 0.8 + smoothstep(0.90, 0.99, c2) * 0.28;
         float wh = waveH(vW * 0.9, uTime) * 0.5 + 0.5;
         vec3 wcol = mix(uDeep, uShallow, shore * 0.85);
         wcol = mix(wcol, uShallow, 0.18 * (1.0 - wh));
         wcol += vec3(0.13, 0.15, 0.15) * crest;
         wcol = mix(wcol, uFoam, foam * 0.92);
         diffuseColor.rgb = wcol;
         diffuseColor.a = max(mix(0.92, 0.66, shore), foam * 0.95);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
         vec2 gr = waveGrad(vW, uTime);
         vec3 nW = normalize(vec3(-gr.x * 0.05, 1.0, -gr.y * 0.05));
         normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);`,
      );
  };
  material.customProgramCacheKey = () => 'water-rich';
  return { material, time };
}

/**
 * Low tier: a seamless 128 px tile of wavy light lines on a soft blue, multiplied with the vertex
 * colours and slowly scrolled. Mipmapped, repeat-wrapped, anisotropic-friendly.
 */
export function waveLinesTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#c2daf7';
  g.fillRect(0, 0, S, S);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const line = (y0: number, amp: number, phase: number, width: number, alpha: number): void => {
    g.strokeStyle = `rgba(255,255,255,${alpha})`;
    g.lineWidth = width;
    // y0 +/- S wraps vertically so the tile repeats without a seam.
    for (const dy of [-S, 0, S]) {
      g.beginPath();
      for (let x = -4; x <= S + 4; x += 4) {
        const y = y0 + dy + amp * Math.sin((x / S) * Math.PI * 2 + phase);
        if (x === -4) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
  };
  line(24, 7, 0, 6, 0.95);
  line(88, 7, 2.2, 6, 0.95);
  line(56, 6, 4.0, 4, 0.55);
  line(120, 6, 1.0, 4, 0.55);
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Water for the low tier: vertex colours plus the old scrolling texture. */
export function lowWaterMaterial(map: Texture | null): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    map,
    roughness: 0.55,
    metalness: 0,
    envMapIntensity: 0.3,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });
}
