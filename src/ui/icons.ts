/**
 * Small inline SVG icons, 48x48 viewBox, thin and quiet. Colours come from CSS (currentColor / --piece).
 * The piece glyphs keep their drawing direction (see ICON_OFFSET_DEG in ui.ts): they are turned to
 * match the piece as it appears on screen.
 */
const HEX = `<polygon points="24,4 42,14 42,34 24,44 6,34 6,14" fill="currentColor" fill-opacity=".1" stroke="currentColor" stroke-opacity=".55" stroke-width="1.6" stroke-linejoin="round"/>`;
const G = (inner: string): string => `<svg viewBox="0 0 48 48" aria-hidden="true">${inner}</svg>`;

export const ICONS = {
  straight: G(`${HEX}<line x1="9" y1="24" x2="39" y2="24" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>`),
  curve: G(`${HEX}<path d="M9 24 Q24 24 33 37" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>`),
  drop: G(`${HEX}<line x1="9" y1="24" x2="39" y2="24" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><path d="M29 16 L38 24 L29 32" fill="none" stroke="var(--bone, #fff)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`),
  lift: G(`${HEX}<line x1="8" y1="24" x2="19" y2="24" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><line x1="29" y1="24" x2="40" y2="24" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><circle cx="24" cy="24" r="8.5" fill="none" stroke="currentColor" stroke-width="2.6"/><path d="M24 29 V19 M20 23 L24 19 L28 23" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`),
  cannon: G(`${HEX}<line x1="7" y1="24" x2="14" y2="24" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><rect x="13" y="16" width="22" height="16" rx="5" fill="currentColor"/><line x1="36" y1="14" x2="36" y2="34" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><circle cx="42" cy="24" r="2.4" fill="currentColor"/>`),
  catcher: G(`${HEX}<line x1="24" y1="24" x2="40" y2="24" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><circle cx="20" cy="24" r="12" fill="none" stroke="currentColor" stroke-width="2.6"/><circle cx="20" cy="24" r="4.5" fill="currentColor"/>`),
  trampoline: G(`${HEX}<ellipse cx="24" cy="25" rx="14" ry="8" fill="none" stroke="currentColor" stroke-width="2.6"/><path d="M13 25 H33 M27 20 L34 25 L27 30" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`),
  erase: G(`<path d="M10 29 L25 12 L40 25 L28 38 H18 Z" fill="currentColor" fill-opacity=".14" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/><path d="M17 20 L32 33" stroke="currentColor" stroke-width="2.4"/>`),
  turnPiece: G(`<polygon points="24,16 31,20 31,28 24,32 17,28 17,20" fill="currentColor" fill-opacity=".25"/><path d="M37 24 A13 13 0 1 1 30 12.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M25 5 L33 12.5 L24 17" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`),
  camLeft: G(`<path d="M11 24 A13 13 0 1 0 18 12.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M23 5 L15 12.5 L24 17" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`),
  camRight: G(`<path d="M37 24 A13 13 0 1 1 30 12.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M25 5 L33 12.5 L24 17" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`),
  play: G(`<path d="M16 10 L38 24 L16 38 Z" fill="currentColor" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>`),
  stop: G(`<rect x="12" y="12" width="24" height="24" rx="4" fill="currentColor"/>`),
  reset: G(`<path d="M11 26 A13 13 0 1 0 15 14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M9 7 L15 14 L7 18" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`),
  clear: G(`<path d="M13 15 H35 M19 15 V11 H29 V15 M16 15 L17.5 37 H30.5 L32 15" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`),
  back: G(`<path d="M30 8 L14 24 L30 40" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`),
  home: G(`<rect x="8" y="8" width="13" height="13" rx="3" fill="none" stroke="currentColor" stroke-width="2.8"/><rect x="27" y="8" width="13" height="13" rx="3" fill="none" stroke="currentColor" stroke-width="2.8"/><rect x="8" y="27" width="13" height="13" rx="3" fill="none" stroke="currentColor" stroke-width="2.8"/><rect x="27" y="27" width="13" height="13" rx="3" fill="none" stroke="currentColor" stroke-width="2.8"/>`),
  settings: G(`<path d="M9 14 H39 M9 24 H39 M9 34 H39" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><circle cx="18" cy="14" r="4.2" fill="var(--bone, #fff)" stroke="currentColor" stroke-width="2.8"/><circle cx="31" cy="24" r="4.2" fill="var(--bone, #fff)" stroke="currentColor" stroke-width="2.8"/><circle cx="16" cy="34" r="4.2" fill="var(--bone, #fff)" stroke="currentColor" stroke-width="2.8"/>`),
  close: G(`<path d="M12 12 L36 36 M36 12 L12 36" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>`),
  hint: G(`<path d="M24 7 C16 7 11 13 11 20 C11 25 14 28 16.5 31 C17.5 32.2 18 33.5 18 35 H30 C30 33.5 30.5 32.2 31.5 31 C34 28 37 25 37 20 C37 13 32 7 24 7 Z" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/><path d="M19 40 H29" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>`),
  soundOn: G(`<path d="M8 19 H15 L24 11 V37 L15 29 H8 Z" fill="currentColor" fill-opacity=".2" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/><path d="M30 18 Q34 24 30 30 M35 13 Q42 24 35 35" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>`),
  soundOff: G(`<path d="M8 19 H15 L24 11 V37 L15 29 H8 Z" fill="currentColor" fill-opacity=".2" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/><path d="M31 19 L41 29 M41 19 L31 29" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>`),
  hexes: G(`<polygon points="16,6 27,12 27,24 16,30 5,24 5,12" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/><polygon points="32,18 43,24 43,36 32,42 21,36 21,24" fill="currentColor" fill-opacity=".3" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/>`),
  tap: G(`<circle cx="24" cy="24" r="6" fill="currentColor"/><circle cx="24" cy="24" r="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-opacity=".5"/>`),
  check: G(`<path d="M10 25 L20 35 L39 14" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`),
  lock: G(`<rect x="12" y="21" width="24" height="18" rx="4" fill="none" stroke="currentColor" stroke-width="2.8"/><path d="M17 21 V16 A7 7 0 0 1 31 16 V21" fill="none" stroke="currentColor" stroke-width="2.8"/>`),
} as const;

/** A level mark: a small diamond, filled when earned. (Named `starSvg` for older call sites.) */
export function markSvg(filled: boolean): string {
  return `<svg viewBox="0 0 12 12" aria-hidden="true" class="${filled ? 'mark on' : 'mark off'}"><path d="M6 1 L11 6 L6 11 L1 6 Z" stroke-width="1.3" stroke-linejoin="round"/></svg>`;
}
export const starSvg = markSvg;
