/**
 * Post-processing for the 'next' look on medium and high only: tilt-shift blur (two passes, masked
 * to the top and bottom of the screen so the board's band stays sharp), a very subtle bloom on
 * high, tone mapping / colour output, and FXAA (medium) or SMAA (high). The low tier never creates
 * any of this.
 */
import { type Camera, type Scene, ShaderMaterial, UniformsUtils, Vector2, type WebGLRenderer } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FXAAPass } from 'three/examples/jsm/postprocessing/FXAAPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import type { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import type { Quality } from './settings';

/** Tuning, in fractions of the free (between header and tray) area height. */
export const TILT = {
  /** Half-height of the fully sharp band around the middle of the free area. */
  focusHalf: 0.46,
  /** Distance over which the blur ramps up to its maximum. */
  falloff: 0.4,
  /** Maximum blur radius in CSS pixels. */
  maxBlurPx: 3.2,
};

const TiltShiftShader = {
  uniforms: {
    tDiffuse: { value: null },
    texel: { value: new Vector2(1, 1) },
    dir: { value: new Vector2(1, 0) },
    focusY: { value: 0.5 },
    focusHalf: { value: TILT.focusHalf },
    falloff: { value: TILT.falloff },
    radius: { value: 2 },
    vig: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 texel;
    uniform vec2 dir;
    uniform float focusY;
    uniform float focusHalf;
    uniform float falloff;
    uniform float radius;
    uniform float vig;
    varying vec2 vUv;
    void main() {
      float m = smoothstep(focusHalf, focusHalf + falloff, abs(vUv.y - focusY));
      vec4 c = texture2D(tDiffuse, vUv);
      vec4 sum = c;
      if (m >= 0.004) {
        vec2 s = dir * texel * radius * m;
        sum = c * 0.2270270270;
        sum += (texture2D(tDiffuse, vUv + s * 1.3846153846) + texture2D(tDiffuse, vUv - s * 1.3846153846)) * 0.3162162162;
        sum += (texture2D(tDiffuse, vUv + s * 3.2307692308) + texture2D(tDiffuse, vUv - s * 3.2307692308)) * 0.0702702703;
      }
      // Slow-motion vignette (0 = off): darkens the screen edges, a little cool.
      if (vig > 0.001) {
        float e = smoothstep(0.24, 0.78, length((vUv - 0.5) * vec2(1.0, 1.1)));
        sum.rgb *= 1.0 - vig * e * vec3(0.85, 0.9, 1.0);
      }
      gl_FragColor = sum;
    }
  `,
};

class TiltShiftPass extends ShaderPass {
  constructor(horizontal: boolean) {
    super(
      new ShaderMaterial({
        uniforms: UniformsUtils.clone(TiltShiftShader.uniforms),
        vertexShader: TiltShiftShader.vertexShader,
        fragmentShader: TiltShiftShader.fragmentShader,
      }),
    );
    (this.uniforms.dir!.value as Vector2).set(horizontal ? 1 : 0, horizontal ? 0 : 1);
  }
  override setSize(width: number, height: number): void {
    (this.uniforms.texel!.value as Vector2).set(1 / width, 1 / height);
  }
}

export interface FocusBand {
  /** Centre of the free area, 0 = bottom of the screen, 1 = top. */
  centre: number;
  /** Free area height as a fraction of the screen height. */
  height: number;
}

export class PostChain {
  private composer: EffectComposer | null = null;
  private passes: Pass[] = [];
  private tilt: TiltShiftPass[] = [];
  private tier: Quality | null = null;
  private w = 1;
  private h = 1;
  private pr = 1;
  private band: FocusBand = { centre: 0.5, height: 1 };
  private vignette = 0;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly scene: Scene,
    private readonly camera: Camera,
  ) {}

  get active(): boolean {
    return this.composer !== null;
  }

  /** Build the chain for a tier (medium: FXAA, high: bloom + SMAA). Rebuilds when the tier changes. */
  configure(tier: Quality): void {
    if (tier === this.tier && this.composer) return;
    this.teardown();
    this.tier = tier;
    const composer = new EffectComposer(this.renderer);
    const add = (p: Pass): void => {
      composer.addPass(p);
      this.passes.push(p);
    };
    add(new RenderPass(this.scene, this.camera));
    this.tilt = [new TiltShiftPass(true), new TiltShiftPass(false)];
    for (const t of this.tilt) add(t);
    if (tier === 'high') add(new UnrealBloomPass(new Vector2(this.w, this.h), 0.16, 0.6, 0.92));
    add(new OutputPass());
    add(tier === 'high' ? new SMAAPass() : new FXAAPass());
    this.composer = composer;
    this.renderer.info.autoReset = false;
    this.setSize(this.w, this.h, this.pr);
    this.setBand(this.band);
    this.setVignette(this.vignette);
  }

  setSize(w: number, h: number, pixelRatio: number): void {
    this.w = w;
    this.h = h;
    this.pr = pixelRatio;
    if (!this.composer) return;
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
    for (const t of this.tilt) (t.uniforms.radius!.value as number) = TILT.maxBlurPx * pixelRatio;
  }

  /** Slow-motion vignette strength, 0 = none (a uniform in the existing tilt-shift pass; no extra pass). */
  setVignette(v: number): void {
    this.vignette = v;
    if (this.tilt[1]) this.tilt[1].uniforms.vig!.value = v;
  }

  /** Tell the blur where the board lives on screen (the area between header and tray). */
  setBand(b: FocusBand): void {
    this.band = b;
    for (const t of this.tilt) {
      t.uniforms.focusY!.value = b.centre;
      t.uniforms.focusHalf!.value = TILT.focusHalf * b.height;
      t.uniforms.falloff!.value = TILT.falloff * b.height;
    }
  }

  render(): void {
    if (!this.composer) return;
    this.renderer.info.reset();
    this.composer.render();
  }

  private teardown(): void {
    for (const p of this.passes) p.dispose();
    this.passes = [];
    this.tilt = [];
    this.composer?.dispose();
    this.composer = null;
    this.renderer.info.autoReset = true;
  }

  dispose(): void {
    this.teardown();
    this.tier = null;
  }
}
