/**
 * Water for the 'next' look.
 *  - medium/high: each water hex is a small subdivided disc; a shader (onBeforeCompile on a standard
 *    material, so lights, shadows and tone mapping still apply) sums four Gerstner waves in WORLD
 *    space (so neighbouring tiles agree on every shared vertex and pixel) to move the vertices and to
 *    light the surface with analytic normals. Colour runs from turquoise at the shore to deep blue in
 *    the middle of a pond (a per-vertex distance to the nearest shore, computed once at build time),
 *    with a fresnel sky sheen, twinkling sun glints and soft foam that drifts in toward land.
 *  - low: the same discs at low density with vertex colours (deep centre, turquoise shore, foam on
 *    land-facing edges) and one scrolling wave-line texture. No per-pixel waves.
 */
import { BufferGeometry, CanvasTexture, Color, Float32BufferAttribute, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, Vector2, Vector3, type Texture } from 'three';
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

const DEEP = 0x35708f;
const SHALLOW = 0x93c0bd;
const FOAM = 0xf0f3ef;
const SKY = 0xcdd9e2;

// --- Gerstner waves (world space) --------------------------------------------------------------

export interface GerstnerWave {
  /** Unit travel direction in the xz plane. */
  dx: number;
  dz: number;
  /** Wave number 2 pi / wavelength. */
  k: number;
  /** Amplitude in world units (tiny: tiles must still read flat). */
  a: number;
  /** Horizontal push relative to the amplitude (1 = the crest leans by its own height). */
  q: number;
  /** Angular speed, from the deep-water dispersion w = c sqrt(k). */
  w: number;
}

const wave = (deg: number, wavelength: number, a: number, q: number): GerstnerWave => {
  const r = (deg * Math.PI) / 180;
  const k = (2 * Math.PI) / wavelength;
  return { dx: Math.cos(r), dz: Math.sin(r), k, a, q, w: 1.25 * Math.sqrt(k) };
};

/** Four waves from different directions: a long swell, two mid chops, one short ripple. */
export const GERSTNER: readonly GerstnerWave[] = [wave(20, 2.6, 0.016, 1), wave(82, 1.7, 0.011, 1), wave(-38, 1.05, 0.007, 1), wave(143, 0.62, 0.004, 1)];

/** How strongly the visual normal leans compared with the true (tiny) slope: stylised, toy-like. */
export const NORMAL_GAIN = 1.4;

/** Waves calm down toward the shore so they never poke through the tile rims. */
export const shoreCalm = (shore: number): number => 0.22 + 0.78 * smooth01((shore - 0.05) / 0.45);

function smooth01(t: number): number {
  const c = Math.min(Math.max(t, 0), 1);
  return c * c * (3 - 2 * c);
}

export interface WaterSample {
  /** Vertical and horizontal displacement of the surface point that sits at (x, z) at rest. */
  dx: number;
  dy: number;
  dz: number;
  /** Visual surface normal (unit). */
  nx: number;
  ny: number;
  nz: number;
}

/**
 * The CPU twin of the shader's wave sum. A pure function of WORLD position and time, never of the
 * tile it is evaluated from, which is what keeps seams between water hexes invisible.
 * `calm` (0-1) scales every amplitude (see shoreCalm).
 */
export function waterSample(x: number, z: number, t: number, calm = 1, out: WaterSample = { dx: 0, dy: 0, dz: 0, nx: 0, ny: 1, nz: 0 }): WaterSample {
  let dx = 0, dy = 0, dz = 0, sx = 0, sz = 0;
  for (const g of GERSTNER) {
    const ph = g.k * (g.dx * x + g.dz * z) - g.w * t;
    const s = Math.sin(ph);
    const c = Math.cos(ph);
    const A = g.a * calm;
    dx += g.dx * g.q * A * c;
    dz += g.dz * g.q * A * c;
    dy += A * s;
    sx += g.dx * g.k * A * c;
    sz += g.dz * g.k * A * c;
  }
  const nx = -sx * NORMAL_GAIN;
  const nz = -sz * NORMAL_GAIN;
  const len = Math.hypot(nx, 1, nz);
  out.dx = dx;
  out.dy = dy;
  out.dz = dz;
  out.nx = nx / len;
  out.ny = 1 / len;
  out.nz = nz / len;
  return out;
}

const f = (n: number): string => n.toFixed(5);
const GLSL_WAVES = /* glsl */ `
  const vec4 WV[4] = vec4[4](${GERSTNER.map((g) => `vec4(${f(g.dx)}, ${f(g.dz)}, ${f(g.k)}, ${f(g.a)})`).join(', ')});
  const vec2 WQ[4] = vec2[4](${GERSTNER.map((g) => `vec2(${f(g.q)}, ${f(g.w)})`).join(', ')});
  // disp = (dx, dy, dz); slope = sum of d * k * A * cos(phase)
  void gerstner(vec2 p, float t, float calm, out vec3 disp, out vec2 slope) {
    disp = vec3(0.0);
    slope = vec2(0.0);
    for (int i = 0; i < 4; i++) {
      vec4 w = WV[i];
      float ph = w.z * dot(w.xy, p) - WQ[i].y * t;
      float s = sin(ph);
      float c = cos(ph);
      float A = w.w * calm;
      disp.xz += w.xy * (WQ[i].x * A * c);
      disp.y += A * s;
      slope += w.xy * (w.z * A * c);
    }
  }
  float shoreCalm(float shore) {
    return 0.22 + 0.78 * smoothstep(0.05, 0.5, shore);
  }
`;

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

/** World-space shore segments: every land-facing side of every water hex. */
export function shoreSegments(hexes: readonly WaterHex[]): Array<[number, number, number, number]> {
  const segs: Array<[number, number, number, number]> = [];
  for (const h of hexes) {
    for (let i = 0; i < 6; i++) {
      if (!h.land[i]) continue;
      // Side i lies between corner i-1 and corner i (corner c at angle 60 degrees * c).
      const a = ((i + 5) % 6) * (Math.PI / 3);
      const b = i * (Math.PI / 3);
      segs.push([h.x + Math.cos(a) * WATER_R, h.z + Math.sin(a) * WATER_R, h.x + Math.cos(b) * WATER_R, h.z + Math.sin(b) * WATER_R]);
    }
  }
  return segs;
}

/** Distance from (x, z) to the nearest shore segment (large when there is no shore). */
export function distanceToShore(x: number, z: number, segs: ReadonlyArray<readonly [number, number, number, number]>): number {
  let best = 99;
  for (const [ax, az, bx, bz] of segs) {
    const ex = bx - ax;
    const ez = bz - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
    best = Math.min(best, Math.hypot(x - (ax + ex * t), z - (az + ez * t)));
  }
  return best;
}

/** Colour of the water for a distance to the shore: turquoise on the beach, deep blue in the middle of a pond. */
export function depthTint(shore: number, out: Color): Color {
  const t = smooth01((shore - 0.03) / 0.69);
  return out.set(SHALLOW).lerp(DEEP_C, t);
}
const DEEP_C = new Color(DEEP);

/** Water surface for many hexes, merged: position, normal, color, aLocal, aLandA, aLandB, aShore. */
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
  const shoreA: number[] = [];
  const idx: number[] = [];
  const foam = new Color(FOAM);
  const c = new Color();
  const segs = shoreSegments(hexes);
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
      // Distance to the nearest shore, measured across the whole pond (not per tile).
      const shore = distanceToShore(h.x + lx, h.z + lz, segs);
      shoreA.push(shore);
      // Low-tier colour: the same depth tint, foam right at land-facing edges.
      depthTint(shore, c);
      const ring = disc.ringOf[v]!;
      if (ring > 0) {
        // Sector s lies on side s+1; a corner vertex (t = 0) also touches side s.
        const s = disc.sectorOf[v]!;
        const t = disc.tOf[v]!;
        const near = Math.max(L(s + 1), t === 0 ? L(s) : 0);
        if (near > 0 && ring === rings) c.lerp(foam, 0.55);
      }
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
  g.setAttribute('aShore', new Float32BufferAttribute(shoreA, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

export interface RichWater {
  material: MeshStandardMaterial;
  time: { value: number };
}

export interface WaterLook {
  /** Colour of the sky the surface reflects at grazing angles. */
  sky: number;
  /** Direction toward the sun (any length). */
  sun: readonly [number, number, number];
}

/** Animated water for medium/high. Drive it by setting `time.value` (seconds). */
export function richWaterMaterial(look: WaterLook = { sky: SKY, sun: [-8, 14, 6] }): RichWater {
  const time = { value: 0 };
  const material = new MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0,
    envMapIntensity: 0.15,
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
    shader.uniforms.uSky = { value: new Color(look.sky) };
    const sl = Math.hypot(look.sun[0], look.sun[1], look.sun[2]) || 1;
    shader.uniforms.uSun = { value: new Vector3(look.sun[0] / sl, look.sun[1] / sl, look.sun[2] / sl) };
    shader.uniforms.uN = { value: [0, 1, 2, 3, 4, 5].map((i) => new Vector2(Math.cos(sideAngle(i as Side)), Math.sin(sideAngle(i as Side)))) };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         attribute vec2 aLocal; attribute vec3 aLandA; attribute vec3 aLandB; attribute float aShore;
         varying vec2 vLocal; varying vec3 vLandA; varying vec3 vLandB; varying vec2 vW; varying float vShore; varying float vH;
         uniform float uTime;
         ${GLSL_WAVES}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vLocal = aLocal; vLandA = aLandA; vLandB = aLandB; vW = position.xz; vShore = aShore;
         vec3 wd; vec2 wsl;
         gerstner(position.xz, uTime, shoreCalm(aShore), wd, wsl);
         vH = wd.y / 0.038;
         transformed += wd;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec2 vLocal; varying vec3 vLandA; varying vec3 vLandB; varying vec2 vW; varying float vShore; varying float vH;
         uniform float uTime; uniform vec2 uN[6];
         uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uFoam; uniform vec3 uSky; uniform vec3 uSun;
         ${GLSL_WAVES}
         // Shared by the colour and normal stages (computed once, in the colour stage).
         vec3 gNormal; vec3 gView; float gDepth; float gFoam;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float t = uTime;
         // --- world-space waves: the visual normal ---
         vec3 wd; vec2 wsl;
         gerstner(vW, t, shoreCalm(vShore), wd, wsl);
         // Tiny ripples on top (fragment only) tilt the facets that catch the sun.
         vec2 rip = vec2(23.0, 14.0) * cos(dot(vW, vec2(23.0, 14.0)) + t * 2.3)
                  + vec2(-17.0, 21.0) * cos(dot(vW, vec2(-17.0, 21.0)) - t * 1.9)
                  + vec2(31.0, -9.0) * cos(dot(vW, vec2(31.0, -9.0)) + t * 3.1);
         gNormal = normalize(vec3(-(wsl.x * ${NORMAL_GAIN.toFixed(2)} + rip.x * 0.0003), 1.0, -(wsl.y * ${NORMAL_GAIN.toFixed(2)} + rip.y * 0.0003)));
         gView = normalize(cameraPosition - vec3(vW.x, 0.0, vW.y));

         // --- shore: foam on land-facing edges, drifting toward the beach ---
         float edge = 9.0;
         float wob = 0.02 * (sin(dot(vW, vec2(13.0, 9.0)) + t * 1.4) + sin(dot(vW, vec2(-8.0, 12.0)) - t * 1.1));
         for (int i = 0; i < 6; i++) {
           float land = i < 3 ? vLandA[i] : vLandB[i - 3];
           float d = 0.866 - dot(vLocal, uN[i]);
           edge = min(edge, land > 0.5 ? d : 9.0);
         }
         float waterline = 1.0 - smoothstep(0.015, 0.10, edge + wob);
         // Loose foam lines that form out in the pond, slide in and dissolve at the beach.
         float lines = 0.5 + 0.5 * sin((edge + wob * 1.5) * 24.0 + t * 0.9);
         float broken = smoothstep(-0.25, 0.45, sin(dot(vW, vec2(9.0, 6.0)) + t * 0.5) * sin(dot(vW, vec2(-5.0, 10.0)) - t * 0.4));
         float gather = (1.0 - smoothstep(0.10, 0.42, edge)) * smoothstep(0.04, 0.16, edge);
         float drift = smoothstep(0.7, 0.95, lines) * broken * gather * 0.8;
         float foam = clamp(max(waterline, drift), 0.0, 1.0);

         // --- colour: turquoise at the shore, deep blue in the middle of the pond ---
         float depthT = smoothstep(0.03, 0.72, vShore);
         vec3 wcol = mix(uShallow, uDeep, depthT);
         // Crests catch light, troughs sink a little; shallow water lets the bed glow through.
         wcol *= 0.94 + 0.13 * vH;
         wcol += vec3(0.05, 0.11, 0.10) * smoothstep(0.1, 0.9, vH) * (1.0 - 0.5 * depthT);
         // Sky sheen: reflections gather where the surface tilts away from the camera.
         float fres = pow(1.0 - clamp(dot(gNormal, gView), 0.0, 1.0), 2.0);
         wcol = mix(wcol, uSky, clamp(fres * 0.4, 0.0, 0.22));
         wcol = mix(wcol, uFoam, foam * 0.94);
         gDepth = depthT;
         gFoam = foam;
         diffuseColor.rgb = wcol;
         diffuseColor.a = max(mix(0.66, 0.95, depthT), foam * 0.95);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
         normal = normalize((viewMatrix * vec4(gNormal, 0.0)).xyz);`,
      )
      .replace(
        '#include <opaque_fragment>',
        `// Sun glitter: small round sparkles (with a faint cross) on cells fixed in the world. Each cell
         // blinks on its own clock, and only the facets that lean toward the sun and the wave crests
         // light up, so the glitter slides across the pond with the waves.
         vec2 gq = vW * 3.4;
         vec2 gid = floor(gq);
         vec2 gf = fract(gq) - 0.5;
         float gh = fract(sin(dot(gid, vec2(127.1, 311.7))) * 43758.5453);
         float gh2 = fract(sin(dot(gid, vec2(269.5, 183.3))) * 43758.5453);
         vec2 gc = gf - (vec2(gh, gh2) - 0.5) * 0.5;
         float gl = dot(gc, gc);
         float blink = smoothstep(0.55, 1.0, 0.5 + 0.5 * sin(t * (2.2 + gh * 2.5) + gh2 * 40.0));
         float star = exp(-gl * 340.0) + 0.45 * exp(-min(abs(gc.x), abs(gc.y)) * 90.0) * exp(-gl * 60.0);
         float lean = smoothstep(-0.02, 0.1, dot(vec2(-(wsl.x), -(wsl.y)) * ${NORMAL_GAIN.toFixed(2)} + rip * 0.0003, normalize(uSun.xz)));
         float crest = smoothstep(-0.1, 0.7, vH);
         float glitter = star * blink * lean * (0.35 + 0.65 * crest) * (0.4 + 0.6 * gDepth) * (1.0 - gFoam);
         outgoingLight += vec3(1.0, 0.97, 0.86) * glitter * 2.4;
         #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => 'water-rich2';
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
  // A few tiny sun glints between the lines (they scroll with the texture, so they drift and twinkle).
  g.fillStyle = 'rgba(255,255,255,0.95)';
  for (const [x, y, r] of [[18, 44, 2.2], [70, 8, 1.8], [104, 70, 2.4], [46, 106, 1.8], [118, 30, 1.6]] as const) {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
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
