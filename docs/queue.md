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
| Q4 | 🔴 | On phones the board uses only ~half the screen height. With the dense world-2 levels this is now a real problem: zoom-to-fit should fill the space between the header and the tray | Design | Grand Valley on a phone |
| Q5 | 🟡 | Frame rate not measured on a real tablet yet (only software GL here) | Operations | Try it on your tablet; say if it stutters |
| Q7 | 🔴 | Kids playtest the 8 levels. Note for each level: solved alone? how long? where stuck? | You | Home screen, or a direct link such as `…/rollworks/#level=w1-05` |
| Q8 | 🟡 | Level 5 "Stairs": the first drop only works when it's stacked on the fixed "step" straight. Kids may not see that. Add a pointing hint, or keep it as the puzzle? | Product | Watch whether the kids find it |
| Q9 | 🟡 | Levels 7 and 8 contain decoy pieces (extra pieces you don't need). Fun choice, or confusing at 6? | Product | Playtest |
| Q10 | 🟡 | The floating ↻ button covers part of the board, which matters on the dense world-2 levels. Move it beside the piece or into the tray | Design | Grand Valley on a phone |
| Q11 | 🔴 | Playtest world 2 "Wild Valley" (10 hard levels). For each: solved? with help? where stuck? | You | Home screen → Wild Valley |
| Q12 | 🟡 | Hardest-to-read spots: "Low Wall, High Wall" (the jumpable lane is one hex off the straight line) and "The Wall" (drops need the stepped wall). Hints needed? | Product | Watch the kids |
| Q13 | 🟢 | The cannon reads as a dark blob from the default camera. Make it clearer, and add a muzzle puff on launch | Design | Any cannon level |
| Q3 | 🟡 | Phase 1 playtest with the kids: can they build a working run without help? | You | Note where they get stuck; that note is the gate |

| Q14 | 🟡 | Level editor: review the clickable mockup (Land → Build → Puzzle → Test → Share, link + QR sharing, aim preview for cannons/trampolines) | You | https://claude.ai/artifact/Y9GhGnhmDtcYRSggaB3YLF |



| Q18 | 🟢 | Ideas from scope 3: aim preview for the ghost before placing; red arc when a wall blocks the shot; bigger marble eyes | Design | After device check |



| Q23 | 🔴 | **M2 gate: listen!** Play with sound on (iPhone side switch off silent mode). Do kids replay a run just to hear it? Is anything too loud, harsh or annoying? Try World 3 "Music Hills" | You | Home → Music Hills |


| Q27 | 🔴 | **Pivot gate:** does it feel like a game a 20-year-old would pay for? Play Intro → Ground → Flight → Resonance | You | After the pivot PR is merged |
| Q28 | 🟡 | Level set follow-ups: Flight has 9 levels (plan ≈10); hardest par is 10 (plan 11–12); 4 Resonance levels reuse earlier geometry where the tune doesn't change the route (only Two Bells does) | Product | Next level pass |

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

- 2026-12-04 — Pivot to young adults: minimal premium look and UI, ambient sound, faceless marble materials; 30 levels in 4 chapters (25 proven minimal), three marks = optimal, hint caps at two.
- 2026-12-01 — M3: six collectible marbles with their own looks and sound sets; bigger bells, World 3 sky, red blocked-shot warning; ghost-hand tutorial, picture hints and a 💡 hint after 2 misses.
- 2026-11-30 — M2: procedural sound engine (a tune per machine), sound design, mute button; bells and melody goal; World 3 "Music Hills" (5 levels). All 5 played to the goal in the browser with every bell sounding.
- 2026-11-30 — Gate B passed: the new look is the default for everyone (classic via `#look=classic` or the home toggle). M1 done; M2 "every machine plays a song" started (docs/plans/m2-music.md).
- 2026-11-30 — Director iPhone feedback: trees no longer float (sway bug), realistic Gerstner water with depth tint and glints, cartoon volumetric smoke, cinematic slow motion with push-in, streak and vignette. Budget unchanged (+1 draw during slow-mo).
- 2026-11-30 — Scope 5 device check: director's iPhone holds a constant ~69 fps on the new look after tuning.
- 2026-11-30 — New look scopes 3 and 4: building animations, aim preview, marble eyes and expressions, machine reactions, follow-cam with slow-mo, win orbit, scenery on the island rim.
- 2026-11-30 — Gate A passed: director approved the new look (scopes 0–2) and started scopes 3 and 4.
- 2026-11-30 — Director approved the roadmap (M1–M7) and the New Look plan. M1 scope 0 started.
- 2026-11-29 — World 2 "Wild Valley": lift, cannon, catcher, trampoline; water, gaps, hills, walls of mixed heights; 10 hard levels (par 3–9). Lead review retuned the cannon arc (walls ≤ 2 jumpable, ≥ 3 crash) and replaced a hidden sim rule with a powered cannon feed. All 18 levels played to the goal in a phone browser.
- 2026-11-29 — Level mode: home screen, 8 world-1 levels, tray counts, stars, win card, saved progress, `#level=` links. Lead review caught an unbuildable Grand Tour solution (a piece floating with nothing under it); fixed, and a "can a kid build it" test was added for every level.
- 2026-11-29 — Turning placed pieces on the board, with a touch preview and tray icons that show direction.
- 2026-11-29 — Phase 1 slice: deterministic simulation (58 tests), code-built pieces, building, camera, UI. Lead review fixed valley-rocking stuck detection.
- 2026-11-29 — Phase 0 foundations: repo, CI, contracts, hex math, piece definitions, board/connection index, docs, team framework.
