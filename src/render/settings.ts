/**
 * Look and quality settings: types, resolution order (hash > remembered > default),
 * per-tier numbers and the frame-time tier picker. Pure apart from load/save.
 */
export type Look = 'classic' | 'next';
export type Quality = 'low' | 'medium' | 'high';

export const DEFAULT_LOOK: Look = 'classic';

export function asLook(v: unknown): Look | null {
  return v === 'classic' || v === 'next' ? v : null;
}
export function asQuality(v: unknown): Quality | null {
  return v === 'low' || v === 'medium' || v === 'high' ? v : null;
}

/** hash value wins, then the remembered one, then classic. Invalid values are skipped. */
export function resolveLook(hash: string | null, stored: string | null): Look {
  return asLook(hash) ?? asLook(stored) ?? DEFAULT_LOOK;
}

/**
 * hash value wins, then the remembered tier. null = nothing known yet, measure it.
 */
export function resolveQuality(hash: string | null, stored: string | null): Quality | null {
  return asQuality(hash) ?? asQuality(stored);
}

/**
 * Tier from the average frame time in ms: high <= 18, medium <= 26, else low.
 * Frame time is measured with requestAnimationFrame, which is capped by the screen
 * (16.7 ms on a 60 Hz phone), so a device keeping up with a 60 Hz screen gets 'high'.
 * Scope 5 retunes this on real devices.
 */
export function pickTier(avgMs: number): Quality {
  if (avgMs <= 18) return 'high';
  if (avgMs <= 26) return 'medium';
  return 'low';
}

/** Average of frame-time samples, then the tier. No samples -> medium. */
export function tierFromSamples(samples: ArrayLike<number>): Quality {
  if (samples.length === 0) return 'medium';
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i]!;
  return pickTier(sum / samples.length);
}

export const SAMPLE_SKIP_FRAMES = 10;
export const SAMPLE_WINDOW_MS = 2000;

/** Collects frame times: skips the first frames, then samples for ~2 s and reports a tier. */
export class TierSampler {
  private skipped = 0;
  private elapsed = 0;
  private sum = 0;
  private count = 0;
  /** Set once the window is full. */
  result: Quality | null = null;

  /** Feed one frame time in ms. Returns the tier when done (also kept in `result`). */
  push(dtMs: number): Quality | null {
    if (this.result) return this.result;
    if (this.skipped < SAMPLE_SKIP_FRAMES) {
      this.skipped++;
      return null;
    }
    this.sum += dtMs;
    this.count++;
    this.elapsed += dtMs;
    if (this.elapsed >= SAMPLE_WINDOW_MS) this.result = pickTier(this.sum / this.count);
    return this.result;
  }
}

export interface QualitySettings {
  /** Cap on devicePixelRatio. */
  maxPixelRatio: number;
  /** Shadow map edge in px; 0 = shadows off. */
  shadowSize: number;
}

const NEXT_TIERS: Record<Quality, QualitySettings> = {
  low: { maxPixelRatio: 1, shadowSize: 0 },
  medium: { maxPixelRatio: 1.5, shadowSize: 1024 },
  high: { maxPixelRatio: 2, shadowSize: 2048 },
};
/** Today's settings, whatever the tier. */
const CLASSIC: QualitySettings = { maxPixelRatio: 2, shadowSize: 1024 };

export function qualitySettings(look: Look, q: Quality): QualitySettings {
  return look === 'classic' ? CLASSIC : NEXT_TIERS[q];
}

/** Post-processing (tilt-shift, bloom, AA) runs only in the 'next' look and never on 'low'. */
export function usesPost(look: Look, q: Quality): boolean {
  return look === 'next' && q !== 'low';
}

const LOOK_KEY = 'rollworks.look';
const QUALITY_KEY = 'rollworks.quality';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, v: string): void {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* storage blocked: the setting just isn't remembered */
  }
}
export const loadLook = (): string | null => read(LOOK_KEY);
export const saveLook = (l: Look): void => write(LOOK_KEY, l);
export const loadQuality = (): string | null => read(QUALITY_KEY);
export const saveQuality = (q: Quality): void => write(QUALITY_KEY, q);
