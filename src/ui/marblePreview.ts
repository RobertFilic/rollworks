/** Marble pictures for the shelf and the unlock sheet: clean inline SVG spheres (no extra WebGL contexts), no faces. */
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

const HIGHLIGHT = (op = 0.55): string => `<ellipse cx="37" cy="30" rx="15" ry="8" transform="rotate(-32 37 30)" fill="#fff" opacity="${op}"/>`;

/** The marble's material as a round picture, viewBox 100x100. */
export function marbleSvg(def: MarbleDef): string {
  const id = `mp${uid++}`;
  const n = def.next;
  const clip = `<clipPath id="${id}c"><circle cx="50" cy="50" r="42"/></clipPath>`;
  let defs = '';
  let body = '';
  let overlay = '';
  switch (n.pattern) {
    case 'glass':
      defs = `<radialGradient id="${id}g" cx=".4" cy=".35" r=".75"><stop offset="0" stop-color="#f6fbfd"/><stop offset=".6" stop-color="${shade(n.extra, 0.45)}"/><stop offset="1" stop-color="${shade(n.base, -0.05)}"/></radialGradient><radialGradient id="${id}k" cx=".42" cy=".4" r=".7"><stop offset="0" stop-color="${shade(n.extra, 0.2)}"/><stop offset="1" stop-color="${hex(n.base)}"/></radialGradient>`;
      body = `<circle cx="50" cy="50" r="42" fill="url(#${id}g)"/>`;
      overlay = `<circle cx="50" cy="52" r="22" fill="url(#${id}k)" opacity=".92"/>${HIGHLIGHT(0.8)}<path d="M22 64 A32 32 0 0 0 74 76" fill="none" stroke="#fff" stroke-width="2" opacity=".5" stroke-linecap="round"/>`;
      break;
    case 'steel':
      defs = `<radialGradient id="${id}g" cx=".36" cy=".3" r=".9"><stop offset="0" stop-color="${hex(0xf4f6f8)}"/><stop offset=".5" stop-color="${hex(n.base)}"/><stop offset="1" stop-color="${hex(n.extra)}"/></radialGradient>`;
      body = `<circle cx="50" cy="50" r="42" fill="url(#${id}g)"/>`;
      overlay = [20, 28, 36, 44, 52, 60, 68, 76].map((y, i) => `<path d="M8 ${y} H92" stroke="${i % 2 ? '#fff' : '#5d6670'}" stroke-width=".8" opacity=".18"/>`).join('') + HIGHLIGHT(0.5);
      break;
    case 'obsidian':
      defs = `<radialGradient id="${id}g" cx=".36" cy=".3" r=".9"><stop offset="0" stop-color="${hex(0x4a5068)}"/><stop offset=".35" stop-color="${hex(0x1c1f29)}"/><stop offset="1" stop-color="${hex(0x050609)}"/></radialGradient>`;
      body = `<circle cx="50" cy="50" r="42" fill="url(#${id}g)"/>`;
      overlay = `${HIGHLIGHT(0.4)}<path d="M20 66 A34 34 0 0 0 78 76" fill="none" stroke="#9fb0d8" stroke-width="2.2" opacity=".45" stroke-linecap="round"/>`;
      break;
    case 'porcelain':
      defs = `<radialGradient id="${id}g" cx=".38" cy=".32" r=".85"><stop offset="0" stop-color="#ffffff"/><stop offset=".65" stop-color="${hex(n.base)}"/><stop offset="1" stop-color="${hex(0xcfccc2)}"/></radialGradient>`;
      body = `<circle cx="50" cy="50" r="42" fill="url(#${id}g)"/>`;
      overlay = `<ellipse cx="50" cy="52" rx="44" ry="13" transform="rotate(-24 50 50)" fill="none" stroke="${hex(n.accent)}" stroke-width="3.2"/>${HIGHLIGHT(0.7)}`;
      break;
    case 'brass':
      defs = `<radialGradient id="${id}g" cx=".36" cy=".3" r=".9"><stop offset="0" stop-color="#fbeec8"/><stop offset=".4" stop-color="${hex(n.base)}"/><stop offset="1" stop-color="${hex(n.extra)}"/></radialGradient>`;
      body = `<circle cx="50" cy="50" r="42" fill="url(#${id}g)"/>`;
      overlay = [24, 34, 44, 54, 64, 74].map((y) => `<path d="M8 ${y} H92" stroke="#fff" stroke-width=".8" opacity=".14"/>`).join('') + HIGHLIGHT(0.5);
      break;
    case 'aurora':
      defs = `<linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${hex(n.extra)}"/><stop offset=".35" stop-color="${hex(n.base)}"/><stop offset=".7" stop-color="${hex(n.accent)}"/><stop offset="1" stop-color="#f1deb4"/></linearGradient><radialGradient id="${id}s" cx=".4" cy=".35" r=".8"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>`;
      body = `<circle cx="50" cy="50" r="42" fill="url(#${id}g)"/>`;
      overlay = `<circle cx="50" cy="50" r="42" fill="url(#${id}s)"/>${HIGHLIGHT(0.55)}`;
      break;
    default:
      defs = `<radialGradient id="${id}g" cx=".4" cy=".35" r=".8"><stop offset="0" stop-color="${shade(n.base, 0.3)}"/><stop offset="1" stop-color="${hex(n.base)}"/></radialGradient>`;
      body = `<circle cx="50" cy="50" r="42" fill="url(#${id}g)"/>`;
  }
  return `<svg class="marble-svg" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><defs>${defs}${clip}</defs><ellipse cx="50" cy="94" rx="28" ry="3.6" fill="#1f262e" opacity=".12"/>${body}<g clip-path="url(#${id}c)">${overlay}</g><circle cx="50" cy="50" r="41.5" fill="none" stroke="#1f262e" stroke-opacity=".16" stroke-width="1"/></svg>`;
}

/** A locked marble: an empty ring. */
export function silhouetteSvg(_def?: MarbleDef): string {
  return `<svg class="marble-svg" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><circle cx="50" cy="50" r="41" fill="#1f262e" fill-opacity=".05" stroke="#1f262e" stroke-opacity=".22" stroke-width="1.4" stroke-dasharray="3 4"/></svg>`;
}
