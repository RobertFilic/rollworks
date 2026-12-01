/** Marble pictures for the shelf and the unlock card: inline SVG (no extra WebGL contexts). */
import type { MarbleDef } from '../marbles/catalogue';

let uid = 0;

const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;

/** Mix a colour towards white (k > 0) or black (k < 0). */
function shade(n: number, k: number): string {
  const t = k < 0 ? 0 : 255;
  const a = Math.abs(k);
  const ch = (v: number): number => Math.round(v + (t - v) * a);
  return `rgb(${ch((n >> 16) & 255)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}

const EYES = `<g><ellipse cx="42" cy="56" rx="7.5" ry="9" fill="#fff"/><ellipse cx="58" cy="56" rx="7.5" ry="9" fill="#fff"/><circle cx="43.5" cy="58" r="4.2" fill="#1d2140"/><circle cx="59.5" cy="58" r="4.2" fill="#1d2140"/><circle cx="45" cy="56" r="1.4" fill="#fff"/><circle cx="61" cy="56" r="1.4" fill="#fff"/></g>`;

const sparkle = (x: number, y: number, r: number): string =>
  `<path d="M${x} ${y - r} Q${x} ${y} ${x + r} ${y} Q${x} ${y} ${x} ${y + r} Q${x} ${y} ${x - r} ${y} Q${x} ${y} ${x} ${y - r}Z" fill="#fff"/>`;

/** The marble's next-look colours as a round picture, viewBox 100x100. */
export function marbleSvg(def: MarbleDef, eyes = true): string {
  const id = `mp${uid++}`;
  const n = def.next;
  const ring = def.id === 'planet';
  let body = '';
  let overlay = '';
  let defs = '';
  switch (n.pattern) {
    case 'swirl':
      defs = `<radialGradient id="${id}g" cx=".36" cy=".3" r=".85"><stop offset="0" stop-color="${hex(0xff4a5c)}"/><stop offset=".6" stop-color="${hex(n.base)}"/><stop offset="1" stop-color="${hex(n.extra)}"/></radialGradient>`;
      body = `<circle cx="50" cy="50" r="44" fill="url(#${id}g)"/>`;
      overlay = `<path d="M10 60 Q35 28 62 46 T92 38" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".85"/><path d="M14 74 Q40 50 66 64 T90 58" fill="none" stroke="${hex(0xffd0d6)}" stroke-width="3" stroke-linecap="round" opacity=".6"/>`;
      break;
    case 'glass':
      defs = `<radialGradient id="${id}g" cx=".4" cy=".35" r=".8"><stop offset="0" stop-color="#e8f3ff"/><stop offset=".55" stop-color="${hex(n.base)}"/><stop offset="1" stop-color="#1f4fd0"/></radialGradient>`;
      body = `<circle cx="50" cy="50" r="44" fill="url(#${id}g)"/>`;
      overlay = `<path d="M8 56 Q34 24 62 44 T94 36" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" opacity=".9"/><path d="M12 76 Q40 52 66 66 T92 60" fill="none" stroke="#bcd9ff" stroke-width="4" stroke-linecap="round" opacity=".8"/>`;
      break;
    case 'grain':
      defs = `<radialGradient id="${id}g" cx=".36" cy=".3" r=".85"><stop offset="0" stop-color="${shade(n.extra, 0.2)}"/><stop offset=".6" stop-color="${hex(n.base)}"/><stop offset="1" stop-color="${shade(n.accent, -0.1)}"/></radialGradient>`;
      body = `<circle cx="50" cy="50" r="44" fill="url(#${id}g)"/>`;
      overlay = [18, 30, 42, 54, 66, 78]
        .map((y, i) => `<path d="M${6 + i} ${y} Q50 ${y - 10 + (i % 2) * 8} ${94 - i} ${y + 2}" fill="none" stroke="${hex(n.accent)}" stroke-width="${2 + (i % 2)}" opacity=".5" stroke-linecap="round"/>`)
        .join('');
      break;
    case 'planet':
      defs = `<radialGradient id="${id}g" cx=".36" cy=".3" r=".9"><stop offset="0" stop-color="${shade(n.base, 0.35)}"/><stop offset=".6" stop-color="${hex(n.base)}"/><stop offset="1" stop-color="#0c2a78"/></radialGradient>`;
      body = `<circle cx="50" cy="50" r="38" fill="url(#${id}g)"/>`;
      overlay = `<path d="M30 40 Q38 28 50 36 Q56 44 46 52 Q36 54 30 40Z" fill="${hex(n.extra)}"/><path d="M58 58 Q70 52 74 64 Q68 76 58 70Z" fill="${hex(n.extra)}"/><path d="M26 66 Q38 60 42 68 Q34 76 26 66Z" fill="${hex(n.extra)}" opacity=".9"/><path d="M34 30 Q50 24 66 32" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".75"/><path d="M56 48 Q68 44 76 50" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".6"/>`;
      break;
    case 'jelly':
      defs = `<radialGradient id="${id}g" cx=".4" cy=".35" r=".8"><stop offset="0" stop-color="${shade(n.accent, 0.1)}"/><stop offset=".6" stop-color="${hex(n.base)}"/><stop offset="1" stop-color="${hex(n.extra)}"/></radialGradient>`;
      body = `<ellipse cx="50" cy="54" rx="45" ry="41" fill="url(#${id}g)" opacity=".92"/>`;
      overlay = `<circle cx="64" cy="68" r="11" fill="${hex(n.accent)}" opacity=".55"/><circle cx="78" cy="56" r="3" fill="#fff" opacity=".5"/>`;
      break;
    case 'gold':
      defs = `<radialGradient id="${id}g" cx=".36" cy=".3" r=".9"><stop offset="0" stop-color="#fff3b0"/><stop offset=".4" stop-color="${hex(n.base)}"/><stop offset="1" stop-color="#b8740a"/></radialGradient>`;
      body = `<circle cx="50" cy="50" r="44" fill="url(#${id}g)"/>`;
      overlay = `${sparkle(78, 24, 8)}${sparkle(24, 76, 5)}${sparkle(80, 74, 4)}`;
      break;
    default:
      defs = `<radialGradient id="${id}g" cx=".4" cy=".35" r=".8"><stop offset="0" stop-color="${shade(n.base, 0.3)}"/><stop offset="1" stop-color="${hex(n.base)}"/></radialGradient>`;
      body = `<circle cx="50" cy="50" r="44" fill="url(#${id}g)"/>`;
  }
  const clipR = n.pattern === 'planet' ? 38 : 44;
  const clipY = n.pattern === 'jelly' ? 54 : 50;
  const clip = n.pattern === 'jelly' ? `<ellipse cx="50" cy="54" rx="45" ry="41"/>` : `<circle cx="50" cy="50" r="${clipR}"/>`;
  const shine = `<ellipse cx="33" cy="${clipY - 20}" rx="11" ry="6.5" transform="rotate(-35 33 ${clipY - 20})" fill="#fff" opacity=".7"/>`;
  // Tilted ring: the far half hides behind the planet, the near half crosses in front of it.
  const half = (sweep: 0 | 1, col: string): string => `<path d="M2 52 A48 12 0 0 ${sweep} 98 52" fill="none" stroke="${col}" stroke-width="5" stroke-linecap="round"/>`;
  const ringBackHalf = ring ? `<g transform="rotate(-18 50 52)">${half(1, '#c9b27c')}</g>` : '';
  const ringArc = ring ? `<g transform="rotate(-18 50 52)">${half(0, '#f6dfa4')}</g>` : '';
  return `<svg class="marble-svg" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><defs>${defs}<clipPath id="${id}c">${clip}</clipPath></defs>${ringBackHalf}<ellipse cx="50" cy="94" rx="30" ry="4.5" fill="#2b2d52" opacity=".14"/>${body}<g clip-path="url(#${id}c)">${overlay}</g>${shine}${ringArc}${eyes ? EYES : ''}</svg>`;
}

/** A locked marble: a flat dark silhouette (the ring of the planet still shows its shape). */
export function silhouetteSvg(def: MarbleDef): string {
  const ring = def.id === 'planet' ? `<g transform="rotate(-18 50 52)"><ellipse cx="50" cy="52" rx="48" ry="12" fill="none" stroke="#8d92b0" stroke-width="5"/></g>` : '';
  const shape = def.id === 'jelly' ? `<ellipse cx="50" cy="54" rx="45" ry="41" fill="#8d92b0"/>` : `<circle cx="50" cy="50" r="${def.id === 'planet' ? 38 : 44}" fill="#8d92b0"/>`;
  return `<svg class="marble-svg" viewBox="0 0 100 100" aria-hidden="true" focusable="false">${shape}${ring}<text x="50" y="62" text-anchor="middle" font-size="40" font-weight="800" fill="#fff" opacity=".85" font-family="inherit">?</text></svg>`;
}
