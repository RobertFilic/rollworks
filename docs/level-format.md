# Level format (v1)

Type: `LevelFile` in `src/core/types.ts`. Files: `src/levels/data/<world>-<order>.json`.

```json
{
  "format": 1,
  "id": "w1-01",
  "world": 1,
  "order": 1,
  "name": { "en": "First Roll", "sl": "Prvi kotal" },
  "radius": 3,
  "fixed": [
    { "id": "start", "type": "start", "q": -2, "r": 1, "level": 0, "rot": 0 },
    { "id": "goal",  "type": "goal",  "q": 0,  "r": -1, "level": 0, "rot": 0 }
  ],
  "tray": { "straight": 2 },
  "solution": [ { "id": "s1", "type": "straight", "q": -1, "r": 0, "level": 0, "rot": 0 } ],
  "par": 1
}
```

Levels may add `"terrain": [{"q":1,"r":0,"kind":"water"}, {"q":0,"r":1,"kind":"rock","height":2}, {"q":2,"r":-1,"kind":"void"}]`.

Rules
- Solution pieces must be buildable by tapping: each sits at `Board.firstFreeLevel` given terrain, fixed pieces and the solution pieces before it.
- `fixed` holds exactly one `start` and one `goal`.
- `fixed + solution` must reach the goal in the simulation. QA replays it on every change.
- `solution` must fit inside `tray` counts and on the board.
- Stars: 1 = reached the goal, 2 = used ≤ `par + 1` tray pieces, 3 = used ≤ `par`.

## Bells and melodies (v1)
```json
"bells": [ { "q": -1, "r": 1, "note": 0 }, { "q": 1, "r": -1, "note": 2 } ],
"melody": [0, 1]
```
- A bell hangs over a hex and rings when the marble moves into that hex (any height, on track or
  flying). `note` is a scale degree in the world's pentatonic scale (0 = root).
- `melody` (optional) lists bell indices that must ring in this order before the goal counts;
  other rings in between are fine. Reaching the goal without the tune is a gentle miss
  (`melody`, event `wrong-tune`).

## Chapters (young-adult set, 2026-12-04)
`world` is the chapter: 0 Intro (3 levels, wordless teaching), 1 Ground, 2 Flight, 3 Resonance.
`WORLDS` in `src/levels/index.ts` holds the EN/SL names. Pars never drop within a chapter.
Stars: 1 = solved, 2 = ≤ par + 1, 3 = exactly par (optimal); a used hint caps the level at 2.
Every level with par ≥ 4 must have no 2-piece shortcut (tested); minimal par is proven offline
by exhaustive search where feasible (see the level table in the pivot report).
