/** Best stars per level id, kept in localStorage when it is available (works without it). */
const KEY = 'rollworks.stars';

const memory = new Map<string, number>();
let loaded = false;

function load(): void {
  if (loaded) return;
  loaded = true;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const data: unknown = JSON.parse(raw);
    if (typeof data !== 'object' || data === null) return;
    for (const [id, v] of Object.entries(data)) {
      if (typeof v === 'number' && v >= 0 && v <= 3) memory.set(id, Math.floor(v));
    }
  } catch {
    /* storage blocked or corrupt: start fresh */
  }
}

/** Best stars earned on a level, 0 if never solved. */
export function bestStars(id: string): number {
  load();
  return memory.get(id) ?? 0;
}

/** Remember `stars` if it beats the best so far. Returns the best afterwards. */
export function recordStars(id: string, stars: number): number {
  load();
  const best = Math.max(memory.get(id) ?? 0, stars);
  if (best !== memory.get(id)) {
    memory.set(id, best);
    try {
      localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(memory)));
    } catch {
      /* ignore: progress just won't survive a reload */
    }
  }
  return best;
}

/** Sum of the best stars over the given levels (the number that unlocks marbles). */
export function totalStars(ids: readonly string[]): number {
  load();
  let sum = 0;
  for (const id of ids) sum += memory.get(id) ?? 0;
  return sum;
}
