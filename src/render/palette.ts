/** Friendly, bright colours. Numeric for three.js; the UI reads the same table as CSS strings. */
import type { PieceType } from '../core/types';

export const PIECE_COLORS: Readonly<Record<PieceType, number>> = {
  start: 0x3ccf6e,
  goal: 0xff5a7a,
  straight: 0x3aa0ff,
  curve: 0xffa31a,
  drop: 0xa86bff,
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
  confetti: [0xff5a7a, 0xffd23f, 0x3aa0ff, 0x3ccf6e, 0xa86bff, 0xffa31a] as const,
} as const;

export function cssColor(c: number): string {
  return `#${c.toString(16).padStart(6, '0')}`;
}
