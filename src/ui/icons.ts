/** Small inline SVG icons, 48x48 viewBox. Colours come from CSS (currentColor / --piece). */
export const ICONS = {
  straight: `<svg viewBox="0 0 48 48" aria-hidden="true"><polygon points="24,3 43,13.5 43,34.5 24,45 5,34.5 5,13.5" fill="currentColor" opacity=".22"/><line x1="8" y1="24" x2="40" y2="24" stroke="currentColor" stroke-width="9" stroke-linecap="round"/></svg>`,
  curve: `<svg viewBox="0 0 48 48" aria-hidden="true"><polygon points="24,3 43,13.5 43,34.5 24,45 5,34.5 5,13.5" fill="currentColor" opacity=".22"/><path d="M9 24 Q24 24 33 38" fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round"/></svg>`,
  drop: `<svg viewBox="0 0 48 48" aria-hidden="true"><polygon points="24,3 43,13.5 43,34.5 24,45 5,34.5 5,13.5" fill="currentColor" opacity=".22"/><line x1="8" y1="24" x2="40" y2="24" stroke="currentColor" stroke-width="9" stroke-linecap="round" stroke-dasharray="1 0"/><path d="M30 14 L40 24 L30 34" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  erase: `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M8 30 L24 10 L42 24 L28 40 H16 Z" fill="#ff8fa3" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/><path d="M17 20 L33 33" stroke="currentColor" stroke-width="3"/></svg>`,
  turnPiece: `<svg viewBox="0 0 48 48" aria-hidden="true"><polygon points="24,16 31,20 31,28 24,32 17,28 17,20" fill="currentColor" opacity=".35"/><path d="M38 24 A14 14 0 1 1 30 11.5" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><path d="M24 4 L33 11.5 L23 17" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  camLeft: `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M10 24 A14 14 0 1 0 18 11.5" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><path d="M24 4 L15 11.5 L25 17" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  camRight: `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M38 24 A14 14 0 1 1 30 11.5" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><path d="M24 4 L33 11.5 L23 17" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  play: `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M14 8 L40 24 L14 40 Z" fill="currentColor" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/></svg>`,
  stop: `<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="10" y="10" width="28" height="28" rx="6" fill="currentColor"/></svg>`,
  reset: `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M10 26 A14 14 0 1 0 14 14" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><path d="M8 6 L14 14 L5 18" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  home: `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M6 24 L24 7 L42 24" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 22 V40 H20 V29 H28 V40 H36 V22 L24 11 Z" fill="currentColor" opacity=".35"/><path d="M12 22 V40 H36 V22" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/></svg>`,
  hexes: `<svg viewBox="0 0 48 48" aria-hidden="true"><polygon points="16,6 27,12 27,24 16,30 5,24 5,12" fill="currentColor" opacity=".35"/><polygon points="32,18 43,24 43,36 32,42 21,36 21,24" fill="currentColor"/></svg>`,
} as const;

const STAR_PATH = 'M24 4 L29.8 17.2 L44 18.6 L33.3 28.1 L36.5 42 L24 34.8 L11.5 42 L14.7 28.1 L4 18.6 L18.2 17.2 Z';

/** A five-point star; `filled` = earned (gold), otherwise a grey outline. */
export function starSvg(filled: boolean): string {
  return `<svg viewBox="0 0 48 48" aria-hidden="true" class="${filled ? 'star on' : 'star off'}"><path d="${STAR_PATH}" stroke-width="3.5" stroke-linejoin="round"/></svg>`;
}
