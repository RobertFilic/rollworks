/**
 * Isometric-style orthographic camera. Fixed elevation, rotates around the
 * board centre in 60° steps with a short eased animation. No free orbit.
 */
import { OrthographicCamera } from 'three';

export const ELEVATION = (35 * Math.PI) / 180;
export const ROTATE_MS = 300;
const STEP = Math.PI / 3;
/** Camera distance from the target. Ortho, so only needs to clear the scene. */
const DISTANCE = 60;

/** Pixels of screen taken by UI chrome at the top and bottom. */
export interface Insets {
  top: number;
  bottom: number;
}

export interface FitInput {
  width: number;
  height: number;
  insets: Insets;
  /** Radius of the circle that must stay on screen, in world units (ground plane). */
  boardRadius: number;
  /** Extra world height above the ground to keep visible (tall pieces). */
  extraHeight: number;
}

export interface FitResult {
  /** World units per pixel. */
  unitsPerPx: number;
  halfW: number;
  halfH: number;
  /** World units to shift the frustum up so the board centres in the free area. */
  shiftY: number;
}

/** Pure zoom fit: the board circle fits the free area at any aspect ratio. */
export function fitView(f: FitInput): FitResult {
  const freeH = Math.max(f.height - f.insets.top - f.insets.bottom, 1);
  const needW = 2 * f.boardRadius;
  // A ground circle appears squashed by sin(elevation); tall pieces add on top.
  const needH = 2 * f.boardRadius * Math.sin(ELEVATION) + f.extraHeight * Math.cos(ELEVATION);
  const unitsPerPx = Math.max(needW / Math.max(f.width, 1), needH / freeH);
  return {
    unitsPerPx,
    halfW: (f.width * unitsPerPx) / 2,
    halfH: (f.height * unitsPerPx) / 2,
    shiftY: ((f.insets.top - f.insets.bottom) / 2) * unitsPerPx,
  };
}

const ease = (t: number) => t * t * (3 - 2 * t);

export class IsoCamera {
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  /** Current azimuth in radians (animated). */
  private azimuth: number;
  private from: number;
  private to: number;
  private elapsed = ROTATE_MS;
  private stepIndex = 0;
  private width = 1;
  private height = 1;
  private insets: Insets = { top: 0, bottom: 0 };
  boardRadius: number;

  constructor(boardRadius: number, initialAzimuth = Math.PI / 6 + Math.PI / 2) {
    this.boardRadius = boardRadius + 1;
    this.azimuth = this.from = this.to = initialAzimuth;
    this.place();
  }

  /** Index of the current 60° step, 0..5 (for UI hints). */
  get step(): number {
    return ((this.stepIndex % 6) + 6) % 6;
  }

  /** Turn the view by `dir` 60° steps (+1 = scene turns clockwise as seen from above). */
  rotate(dir: 1 | -1): void {
    // Start from where we are so rapid taps chain smoothly.
    this.from = this.azimuth;
    this.to = this.to + dir * STEP;
    this.stepIndex += dir;
    this.elapsed = 0;
  }

  get animating(): boolean {
    return this.elapsed < ROTATE_MS;
  }

  /** Advance the rotation animation by `dtMs`. */
  update(dtMs: number): void {
    if (this.elapsed >= ROTATE_MS) return;
    this.elapsed = Math.min(this.elapsed + dtMs, ROTATE_MS);
    const t = ease(this.elapsed / ROTATE_MS);
    this.azimuth = this.from + (this.to - this.from) * t;
    this.place();
  }

  /** Re-fit for a different board size (same units as the constructor argument). */
  setBoardRadius(boardRadius: number): void {
    this.boardRadius = boardRadius + 1;
    this.resize(this.width, this.height, this.insets);
  }

  resize(width: number, height: number, insets: Insets): void {
    this.width = width;
    this.height = height;
    this.insets = insets;
    const fit = fitView({ width, height, insets, boardRadius: this.boardRadius, extraHeight: 1.5 });
    const c = this.camera;
    c.left = -fit.halfW;
    c.right = fit.halfW;
    c.top = fit.halfH + fit.shiftY;
    c.bottom = -fit.halfH + fit.shiftY;
    c.updateProjectionMatrix();
  }

  private place(): void {
    const c = this.camera;
    const ce = Math.cos(ELEVATION);
    c.position.set(Math.sin(this.azimuth) * ce * DISTANCE, Math.sin(ELEVATION) * DISTANCE, Math.cos(this.azimuth) * ce * DISTANCE);
    c.lookAt(0, 0, 0);
    c.updateMatrixWorld();
  }

  /** Last size passed to resize (for tests / debugging). */
  get size(): { width: number; height: number; insets: Insets } {
    return { width: this.width, height: this.height, insets: this.insets };
  }
}
