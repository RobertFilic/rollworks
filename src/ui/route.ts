/**
 * URL hash routes: '' = home, '#level=w1-03' = a level, '#free' = Free build.
 * The hash is a list of `&`-separated params, so routes combine with settings:
 * `#level=w1-03&look=next&fps`. Pure, testable.
 */
export type Route = { kind: 'home' } | { kind: 'free' } | { kind: 'level'; id: string };

/** Settings carried in the hash next to the route. */
export interface HashParams {
  look: string | null;
  quality: string | null;
  fps: boolean;
}

type Pairs = Array<[string, string]>;

function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function pairs(hash: string): Pairs {
  const out: Pairs = [];
  for (const seg of hash.replace(/^#/, '').split('&')) {
    if (!seg) continue;
    const i = seg.indexOf('=');
    out.push(i < 0 ? [decode(seg), ''] : [decode(seg.slice(0, i)), decode(seg.slice(i + 1))]);
  }
  return out;
}

/** Parse a location hash. Unknown level ids fall back to home. */
export function parseHash(hash: string, levelIds: readonly string[]): Route {
  for (const [k, v] of pairs(hash)) {
    if (k === 'free') return { kind: 'free' };
    if (k === 'level' && levelIds.includes(v)) return { kind: 'level', id: v };
  }
  return { kind: 'home' };
}

/** The setting params of a hash (raw values; validate with the resolve functions). */
export function parseParams(hash: string): HashParams {
  const p: HashParams = { look: null, quality: null, fps: false };
  for (const [k, v] of pairs(hash)) {
    if (k === 'look') p.look = v;
    else if (k === 'quality') p.quality = v;
    else if (k === 'fps') p.fps = v !== '0' && v !== 'false';
  }
  return p;
}

/** The setting params of `hash` re-serialised, e.g. 'look=next&fps' (no leading '&'). */
export function settingsSuffix(hash: string): string {
  const parts: string[] = [];
  for (const [k, v] of pairs(hash)) {
    if (k === 'look' || k === 'quality') parts.push(`${k}=${encodeURIComponent(v)}`);
    else if (k === 'fps') parts.push(v ? `fps=${encodeURIComponent(v)}` : 'fps');
  }
  return parts.join('&');
}

/** Hash for a route, optionally followed by settings params (from settingsSuffix). */
export function formatHash(r: Route, suffix = ''): string {
  let main = '';
  if (r.kind === 'free') main = 'free';
  else if (r.kind === 'level') main = `level=${encodeURIComponent(r.id)}`;
  const all = [main, suffix].filter(Boolean).join('&');
  return all ? `#${all}` : '';
}

export function sameRoute(a: Route, b: Route): boolean {
  return formatHash(a) === formatHash(b);
}
