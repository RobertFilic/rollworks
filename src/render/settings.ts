/**
 * Look and quality settings: types, resolution order (hash > remembered > default),
 * per-tier numbers and the frame-time tier picker. Pure apart from load/save.
 */
export type Look = 'classic' | 'next';
export type Quality = 'low' | 'medium' | 'high';

/** The new look is the default since Gate B (2026-11-30); 'classic' stays as a fallback via #look=classic or the home toggle. */
export const DEFAULT_LOOK: Look = 'next';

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

/** What we know about the device without measuring it. */
export interface DeviceInfo {
  /** Primary pointer is a finger (`(pointer: coarse)`). */
  coarsePointer: boolean;
  /** Shorter side of the viewport in CSS px. */
  shortSide: number;
}

/**
 * Phones (finger + small screen) start at medium: sampling a calm home screen picked 'high' on an
 * iPhone that then ran at 38 fps. Tablets and desktops return null (= measure them).
 */
export function phoneDefault(d: DeviceInfo): Quality | null {
  return d.coarsePointer && d.shortSide <= 600 ? 'medium' : null;
}

export function deviceInfo(): DeviceInfo {
  let coarse = false;
  try {
    coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  } catch {
    coarse = false;
  }
  return { coarsePointer: coarse, shortSide: Math.min(window.innerWidth, window.innerHeight) };
}

export const ADAPT_SLOW_MS = 22;
export const ADAPT_WINDOW_MS = 2000;
/** Frames ignored after a tier change (the rebuild itself hitches). */
export const ADAPT_SETTLE_MS = 1000;
/** A frame longer than this is a tab switch or a rebuild, not the device being slow. */
export const ADAPT_IGNORE_MS = 250;

const DOWN: Record<Quality, Quality> = { high: 'medium', medium: 'low', low: 'low' };

/**
 * Adaptive quality: feed it every frame time. When a 2 s window averages above 22 ms it drops one
 * tier (high -> medium -> low) and returns the new tier; otherwise null. It never goes up.
 */
export class AdaptiveTier {
  private elapsed = 0;
  private sum = 0;
  private frames = 0;
  private settle = ADAPT_SETTLE_MS;
  /** How many times it has dropped. */
  drops = 0;

  constructor(public tier: Quality) {}

  push(dtMs: number): Quality | null {
    if (dtMs > ADAPT_IGNORE_MS || this.tier === 'low') return null;
    if (this.settle > 0) {
      this.settle -= dtMs;
      return null;
    }
    this.sum += dtMs;
    this.elapsed += dtMs;
    this.frames++;
    if (this.elapsed < ADAPT_WINDOW_MS) return null;
    const avg = this.sum / this.frames;
    this.elapsed = this.sum = this.frames = 0;
    if (avg <= ADAPT_SLOW_MS) return null;
    this.tier = DOWN[this.tier];
    this.drops++;
    this.settle = ADAPT_SETTLE_MS;
    return this.tier;
  }
}

export interface QualitySettings {
  /** Cap on devicePixelRatio. */
  maxPixelRatio: number;
  /** Shadow map edge in px; 0 = shadows off. */
  shadowSize: number;
}

const NEXT_TIERS: Record<Quality, QualitySettings> = {
  low: { maxPixelRatio: 1.25, shadowSize: 0 },
  medium: { maxPixelRatio: 1.75, shadowSize: 1024 },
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
// v2: older values came from the calm-screen sampler and put phones on 'high'.
const QUALITY_KEY = 'rollworks.quality.v2';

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
const PINNED_KEY = 'rollworks.quality.pinned';
/** A tier the player chose in Settings ('auto' = none). It beats measured tiers and switches adaptation off. */
export const loadPinnedQuality = (): string | null => read(PINNED_KEY);
export const savePinnedQuality = (q: Quality | 'auto'): void => write(PINNED_KEY, q);
