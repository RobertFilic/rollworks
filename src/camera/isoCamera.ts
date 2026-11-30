/**
 * Isometric-style orthographic camera. Fixed elevation, rotates around the
 * board centre in 60° steps with a short eased animation. No free orbit.
 */
import { OrthographicCamera, Vector3 } from 'three';
import { corner, hexDistance, hexesInRadius, hexToWorld } from '../core/hex';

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

/** Highest camera elevation the tight fit may use on tall (portrait) screens. */
export const MAX_TIGHT_ELEVATION = (48 * Math.PI) / 180;

export interface TightFitInput {
  width: number;
  height: number;
  insets: Insets;
  /** Hex radius of the board (number of rings), not world units. */
  hexRadius: number;
  /** Camera azimuth at rest. */
  azimuth: number;
  /** World height above the ground to keep visible (tall pieces and hills). */
  extraHeight: number;
}

export interface TightFitResult extends FitResult {
  elevation: number;
}

/** Outer corners of the hex patch, ground plane (x, z). */
function outlinePoints(hexRadius: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (const h of hexesInRadius(hexRadius)) {
    if (hexDistance(h, { q: 0, r: 0 }) !== hexRadius) continue;
    const c = hexToWorld(h);
    for (let i = 0; i < 6; i++) {
      const k = corner(i);
      pts.push([c.x + k.x, c.z + k.z]);
    }
  }
  return pts;
}

/**
 * Tight fit for the 'next' look: uses the real hex outline (not its bounding circle), only reserves
 * extra height above the board, and on tall screens raises the camera a little so the board can
 * grow into the free height. Free area = between the header and the tray.
 */
export function fitTight(f: TightFitInput): TightFitResult {
  const pts = outlinePoints(f.hexRadius);
  const sa = Math.sin(f.azimuth);
  const ca = Math.cos(f.azimuth);
  const padX = 8;
  const padY = 6;
  const freeH = Math.max(f.height - f.insets.top - f.insets.bottom - 2 * padY, 1);
  const availW = Math.max(f.width - 2 * padX, 1);
  let sxMax = 0;
  for (const [x, z] of pts) sxMax = Math.max(sxMax, Math.abs(x * ca - z * sa));
  const best = { upp: Infinity, e: ELEVATION, top: 0, bottom: 0 };
  const tries: Array<{ upp: number; e: number; top: number; bottom: number }> = [];
  for (let deg = 35; deg <= 48; deg++) {
    const e = (deg * Math.PI) / 180;
    let syMax = -Infinity;
    let syMin = Infinity;
    for (const [x, z] of pts) {
      const sy = -(x * sa + z * ca) * Math.sin(e);
      syMax = Math.max(syMax, sy);
      syMin = Math.min(syMin, sy);
    }
    const top = syMax + f.extraHeight * Math.cos(e);
    const bottom = -syMin + 0.25;
    const upp = Math.max((2 * (sxMax + 0.1)) / availW, (top + bottom) / freeH);
    tries.push({ upp, e, top, bottom });
    if (upp < best.upp) Object.assign(best, { upp, e, top, bottom });
  }
  // Height-limited (wide screens): the lowest elevation is within a hair of the best, so heights
  // read as in classic. Width-limited (portrait): the board cannot grow, so tilt the camera up as
  // far as the free height allows and the board fills it instead of floating in the middle.
  let pick = best;
  for (const t of tries) if (t.upp <= best.upp * 1.01) pick = t;
  const unitsPerPx = pick.upp;
  const centreY = (pick.top - pick.bottom) / 2;
  return {
    unitsPerPx,
    halfW: (f.width * unitsPerPx) / 2,
    halfH: (f.height * unitsPerPx) / 2,
    shiftY: centreY + ((f.insets.top - f.insets.bottom) / 2) * unitsPerPx,
    elevation: pick.e,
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
  /** Hex radius when the tight fit is on ('next' look), else null. */
  private tightHex: number | null = null;
  private elevation = ELEVATION;
  /** Run view (follow-cam, win orbit, shake). All zero / one = the plain build view. */
  private focus = new Vector3();
  private extraAzimuth = 0;
  private shakeX = 0;
  private shakeY = 0;
  private readonly tmp = new Vector3();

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

  /**
   * Run view: look at (fx, fy, fz) instead of the board centre, zoom in by `zoom`, add `orbit`
   * radians to the azimuth and shift the picture by a screen-space shake. (0, 0, 0, 1, 0, 0, 0) is
   * the build view and leaves the camera exactly as before.
   */
  setView(fx: number, fy: number, fz: number, zoom: number, orbit: number, shakeX: number, shakeY: number): void {
    this.focus.set(fx, fy, fz);
    this.extraAzimuth = orbit;
    this.shakeX = shakeX;
    this.shakeY = shakeY;
    if (this.camera.zoom !== zoom) {
      this.camera.zoom = zoom;
      this.camera.updateProjectionMatrix();
    }
    this.place();
  }

  /** Re-fit for a different board size (same units as the constructor argument). */
  setBoardRadius(boardRadius: number): void {
    this.boardRadius = boardRadius + 1;
    this.resize(this.width, this.height, this.insets);
  }

  /** Switch the tight fit on (hex radius of the board) or off (null = classic circle fit). */
  setTight(hexRadius: number | null): void {
    this.tightHex = hexRadius;
    this.resize(this.width, this.height, this.insets);
  }

  resize(width: number, height: number, insets: Insets): void {
    this.width = width;
    this.height = height;
    this.insets = insets;
    let fit: FitResult;
    if (this.tightHex !== null) {
      const t = fitTight({ width, height, insets, hexRadius: this.tightHex, azimuth: this.to, extraHeight: 1.5 });
      this.elevation = t.elevation;
      fit = t;
      this.place();
    } else {
      if (this.elevation !== ELEVATION) {
        this.elevation = ELEVATION;
        this.place();
      }
      fit = fitView({ width, height, insets, boardRadius: this.boardRadius, extraHeight: 1.5 });
    }
    const c = this.camera;
    c.left = -fit.halfW;
    c.right = fit.halfW;
    c.top = fit.halfH + fit.shiftY;
    c.bottom = -fit.halfH + fit.shiftY;
    c.updateProjectionMatrix();
  }

  private place(): void {
    const c = this.camera;
    const ce = Math.cos(this.elevation);
    const az = this.azimuth + this.extraAzimuth;
    const f = this.focus;
    c.position.set(f.x + Math.sin(az) * ce * DISTANCE, f.y + Math.sin(this.elevation) * DISTANCE, f.z + Math.cos(az) * ce * DISTANCE);
    c.lookAt(f.x, f.y, f.z);
    c.updateMatrixWorld();
    if (this.shakeX !== 0 || this.shakeY !== 0) {
      // Slide the whole camera sideways in screen space (the view direction stays put).
      const e = c.matrixWorld.elements;
      this.tmp.set(e[0]! * this.shakeX + e[4]! * this.shakeY, e[1]! * this.shakeX + e[5]! * this.shakeY, e[2]! * this.shakeX + e[6]! * this.shakeY);
      c.position.add(this.tmp);
      c.updateMatrixWorld();
    }
  }

  /** Last size passed to resize (for tests / debugging). */
  get size(): { width: number; height: number; insets: Insets } {
    return { width: this.width, height: this.height, insets: this.insets };
  }
}
