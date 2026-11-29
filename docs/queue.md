# Prioritized queue

What's waiting for the creative director. Review in batches; reply with item ids, e.g.
"Q1 ok, Q3 no — make the curve wider". The Chief of Staff applies decisions, logs them in
`docs/decisions.md`, and distills feedback into `docs/brain.md`.

Priority: 🔴 blocks the next step · 🟡 needed this phase · 🟢 nice to have / idea

## Awaiting review

| Id | Pri | Item | Lead | What to look at |
|---|---|---|---|---|
| Q1 | 🔴 | Phase 0 gate: approve the design contracts | Chief of Staff | `src/core/types.ts`, `docs/piece-spec.md`, `docs/level-format.md`, `docs/decisions.md` |
| Q2 | 🔴 | Phase 1 vertical slice is ready: sandbox board, straight/curve/drop, ghost preview, marble run, confetti, ghost trail on a miss, iso camera in 60° steps, EN/SL | Engineering | `npm install && npm run dev`. One solution: drop at the tile next to the start, then a curve, then three straights to the cup |
| Q4 | 🟡 | On phones the board uses only ~half the screen height; zoom-to-fit could be bigger in portrait | Design | Phone screenshot in the session |
| Q5 | 🟡 | Frame rate not measured on a real tablet yet (only software GL here) | Operations | Try it on your tablet; say if it stutters |
| Q7 | 🔴 | Kids playtest the 8 levels. Note for each level: solved alone? how long? where stuck? | You | Home screen, or a direct link such as `…/rollworks/#level=w1-05` |
| Q8 | 🟡 | Level 5 "Stairs": the first drop only works when it's stacked on the fixed "step" straight. Kids may not see that. Add a pointing hint, or keep it as the puzzle? | Product | Watch whether the kids find it |
| Q9 | 🟡 | Levels 7 and 8 contain decoy pieces (extra pieces you don't need). Fun choice, or confusing at 6? | Product | Playtest |
| Q10 | 🟢 | The floating ↻ button can cover part of the track on small boards. Could sit beside the piece instead | Design | Level 8 on a phone |
| Q3 | 🟡 | Phase 1 playtest with the kids: can they build a working run without help? | You | Note where they get stuck; that note is the gate |

## Ideas (things you may not have considered)

| Id | Pri | Idea | From |
|---|---|---|---|
| I1 | 🟢 | "Replay my run" button that slow-motions the last run with the camera following the marble — kids love watching their machine work. | Product |
| I2 | 🟢 | Marble skins unlocked by stars (glass, wood, planet) — cheap motivation without fail states. | Design |
| I3 | 🟢 | A parent "share my machine" link: the layout encoded in the URL, no accounts needed. | Product |
| I4 | 🟢 | Sound: each piece type gets its own tone so a run plays a little melody. | Design |
| I5 | 🟢 | Tutorial without text: a ghost hand shows the first placement, so 6-year-olds who can't read yet manage it. | Design |

## Requests between leads

*(none)*

## Done

- 2026-11-29 — Level mode: home screen, 8 world-1 levels, tray counts, stars, win card, saved progress, `#level=` links. Lead review caught an unbuildable Grand Tour solution (a piece floating with nothing under it); fixed, and a "can a kid build it" test was added for every level.
- 2026-11-29 — Turning placed pieces on the board, with a touch preview and tray icons that show direction.
- 2026-11-29 — Phase 1 slice: deterministic simulation (58 tests), code-built pieces, building, camera, UI. Lead review fixed valley-rocking stuck detection.
- 2026-11-29 — Phase 0 foundations: repo, CI, contracts, hex math, piece definitions, board/connection index, docs, team framework.
