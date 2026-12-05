/**
 * Design tokens for the 3D world ("minimal premium"). Numeric for three.js; the UI reads the same
 * values as CSS strings (see `cssTokens()` and the :root block in src/ui/ui.css, which mirrors them).
 *
 * Direction: fog / bone base, slate and sage neutrals, ink text, and one accent per chapter
 * (Intro + Ground: clay ochre, Flight: dusk blue, Resonance: deep violet-teal). No pure white, no
 * saturated primaries; tiles keep clearly different values because players read them.
 */
import type { PieceType } from '../core/types';

/** Neutrals shared by the UI and the world. */
export const NEUTRAL = {
  bone: 0xece8df,
  fog: 0xdfe3e2,
  mist: 0xc9d1d4,
  sage: 0xb4c0b4,
  slate: 0x6b7683,
  slateDeep: 0x3d4652,
  ink: 0x1f262e,
} as const;

/** One accent per chapter (index = world id; 0 and 1 share the clay). */
export const CHAPTER_ACCENT = [0xb98a4e, 0xb98a4e, 0x5f7fae, 0x7b6aa8] as const;

/** Piece body colours: muted, each a different hue family so a piece reads by colour and by shape. */
export const PIECE_COLORS: Readonly<Record<PieceType, number>> = {
  start: 0x6f9a84,
  goal: 0xc99a3e,
  straight: 0x6a8aac,
  curve: 0xb98568,
  drop: 0x8c7cae,
  lift: 0x5c9a98,
  cannon: 0x9a5a56,
  catcher: 0x92a15c,
  trampoline: 0xb97592,
};

export const COLORS = {
  tiles: [0xe9e5da, 0xd3dce3, 0xc9d6c8] as const,
  tileEdge: 0x8f9aa0,
  trough: 0xf1eee6,
  pillar: 0xb9bec2,
  ring: 0xc8a25c,
  cupInside: 0x2a2030,
  flag: 0xc8a25c,
  pole: 0xe9e5da,
  marble: 0x9fb7c8,
  ghostOk: 0xffffff,
  ghostBad: 0xc4605a,
  highlight: 0xf4f1ea,
  trail: 0xe9e5da,
  barrel: 0x3d4652,
  trampolinePad: 0x364a78,
  trampolineArrow: 0xe6c978,
  spring: 0xd5dae0,
  glass: 0xd7e6ee,
  water: 0x4f8fb8,
  waterBed: 0xcfc6ad,
  voidTop: 0x6c6686,
  voidBottom: 0x14121e,
  rockStone: [0xa5a29a, 0x98958d] as const,
  rockEarth: [0x9a9486, 0x8d887b] as const,
  rockGrass: 0xa3b49a,
  wallBrick: [0xb7b2a6, 0xaaa599] as const,
  wallTop: 0xd9d5cb,
  /** Soft tones for the few particles that still drift (no confetti in 'next'; classic keeps its burst). */
  confetti: [0xc99a3e, 0x6a8aac, 0x92a15c, 0xb97592, 0x8c7cae, 0xe9e5da] as const,
} as const;

/** Light / glow accents used by effects. */
export const FX = {
  dustWarm: 0xf2ece0,
  dustCool: 0xc6ccd6,
  flash: 0xf6e3b4,
  glow: 0xf0d79a,
  ripple: 0xfaf3df,
  spark: 0xf4efe2,
} as const;

export function cssColor(c: number): string {
  return `#${c.toString(16).padStart(6, '0')}`;
}

/** The tokens the UI stylesheet needs, as CSS custom properties (kept in sync by a test). */
export function cssTokens(): Record<string, string> {
  return {
    '--bone': cssColor(NEUTRAL.bone),
    '--fog': cssColor(NEUTRAL.fog),
    '--mist': cssColor(NEUTRAL.mist),
    '--sage': cssColor(NEUTRAL.sage),
    '--slate': cssColor(NEUTRAL.slate),
    '--ink': cssColor(NEUTRAL.ink),
    '--accent-0': cssColor(CHAPTER_ACCENT[0]),
    '--accent-2': cssColor(CHAPTER_ACCENT[2]),
    '--accent-3': cssColor(CHAPTER_ACCENT[3]),
  };
}
