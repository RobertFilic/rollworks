/** Friendly, bright colours. Numeric for three.js; the UI reads the same table as CSS strings. */
import type { PieceType } from '../core/types';

export const PIECE_COLORS: Readonly<Record<PieceType, number>> = {
  start: 0x3ccf6e,
  goal: 0xff5a7a,
  straight: 0x3aa0ff,
  curve: 0xffa31a,
  drop: 0xa86bff,
  lift: 0x16c4b2,
  cannon: 0xf2634f,
  catcher: 0x9bd62e,
  trampoline: 0xff4fc8,
};

export const COLORS = {
  tiles: [0xcdeedd, 0xd8e8fb, 0xf5e6c8] as const,
  tileEdge: 0x9cc5b0,
  trough: 0xfff4e0,
  pillar: 0xc9b8e8,
  ring: 0xffd23f,
  cupInside: 0x6b2740,
  flag: 0xffd23f,
  pole: 0xffffff,
  marble: 0xff4d4d,
  ghostOk: 0xffffff,
  ghostBad: 0xff3b3b,
  highlight: 0xffffff,
  trail: 0xffffff,
  barrel: 0x3a3f6b,
  trampolinePad: 0x2a3a9a,
  trampolineArrow: 0xffe14a,
  spring: 0xe8eefc,
  glass: 0xcdf3ff,
  water: 0x3fa7ff,
  waterBed: 0xf1dca0,
  voidTop: 0x6a5a9e,
  voidBottom: 0x120d24,
  rockStone: [0xa89a8a, 0x9b8c7c] as const,
  rockEarth: [0xb08a62, 0x9f7a54] as const,
  rockGrass: 0x8fdc7a,
  wallBrick: [0xd9a38c, 0xc98f78] as const,
  wallTop: 0xe9dcd0,
  confetti: [0xff5a7a, 0xffd23f, 0x3aa0ff, 0x3ccf6e, 0xa86bff, 0xffa31a] as const,
} as const;

export function cssColor(c: number): string {
  return `#${c.toString(16).padStart(6, '0')}`;
}
