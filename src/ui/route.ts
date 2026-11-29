/** URL hash routes: '' = home, '#level=w1-03' = a level, '#free' = Free build. Pure, testable. */
export type Route = { kind: 'home' } | { kind: 'free' } | { kind: 'level'; id: string };

/** Parse a location hash. Unknown level ids fall back to home. */
export function parseHash(hash: string, levelIds: readonly string[]): Route {
  const h = hash.replace(/^#/, '');
  if (h === 'free') return { kind: 'free' };
  if (h.startsWith('level=')) {
    let id = h.slice('level='.length);
    try {
      id = decodeURIComponent(id);
    } catch {
      /* keep raw */
    }
    if (levelIds.includes(id)) return { kind: 'level', id };
  }
  return { kind: 'home' };
}

export function formatHash(r: Route): string {
  if (r.kind === 'free') return '#free';
  if (r.kind === 'level') return `#level=${encodeURIComponent(r.id)}`;
  return '';
}

export function sameRoute(a: Route, b: Route): boolean {
  return formatHash(a) === formatHash(b);
}
