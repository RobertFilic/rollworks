# Roadmap: from prototype to a game that stands out

The goal is one sharp identity, not more features: **a toy-diorama marble puzzle where every
machine plays a song, the marble has a personality, and kids share what they build.**
Each milestone ends with a playtest gate. The measure of success at every gate: kids ask to play
again and show you their machine without being asked.

## Where every idea lives

| Idea (from the "100x" discussion) | Milestone |
|---|---|
| **Bet 1 — Every machine plays a song** (notes per piece, melody levels, bells in order) | M2 |
| **Bet 2 — Watching is the reward**: follow-cam, slow-mo, sparks, haptics | M1 (scope 3) |
| Bet 2 — "Save my machine" video/GIF export with its music | M4 |
| Bet 2 — share links and QR codes | M4 (level editor) |
| **Bet 3 — Marble with a personality** (eyes, reactions) | M1 (scope 3) |
| Bet 3 — marble collection unlocked by stars, each with its own sound set | M3 |
| Feel and polish: art direction, lighting, materials, animation, sound design | M1 + M2 |
| No reading needed: ghost-hand tutorial, spoken hints EN/SL | M3 |
| Play together: parent + kid on one iPad, "build a level for Dad" | M5 |
| New puzzle depth: two marbles with timing, coloured marbles and cups, switches | M5 |
| Daily puzzle and "Machine of the week" | M6 |
| Teacher mode (gravity, energy, trajectories) | Later (after launch) |
| Level editor (mockup: Land → Build → Puzzle → Test → Share) | M4 |
| Board too small on phones (Q4), ↻ button covering the board (Q10), clearer cannon (Q13) | M1 (scopes 1–2) |
| Real-device frame rate (Q5) | M1 (scope 5) |
| Store launch: Steam wishlists, iPad app, Apple feature pitch | M7 |
| Things we decided to skip: more piece types before feel, public gallery, engine switch, ads | — |

## Milestones

### M1 — New Look (art pass) — `docs/plans/new-look.md`
Scopes 0–6: foundations and event stream, diorama and lighting, pieces and materials,
**Gate A: style frame**, motion and juice (follow-cam, slow-mo, marble eyes and reactions),
scenery, device check, **Gate B: ship the look**.
Also fixes Q4, Q10, Q13 and measures Q5.

### M2 — Every machine plays a song (Bet 1)
- Sound engine (Web Audio, no files needed to start): each piece type has an instrument and
  pitch; notes fire from the simulation event stream, so a machine always plays the same tune.
- Sound design for everything else: rolling, launches, splashes, bonks, UI taps, a calm music bed.
- "Melody" goal for levels: bells placed on the board that must ring in order; 3–5 new levels
  that use it (no new physics).
- Gate: kids replay a run just to hear it.

### M3 — Personality and progression (Bet 3)
- Marble collection: 4–6 marbles (glass, wood, planet, jelly…), unlocked by stars, each with
  its own look and sound set for the song.
- Zero-text onboarding: ghost hand for the first placements; spoken hints in EN and SL.
- Gate: a 5-year-old who can't read finishes World 1 level 1–3 alone.

### M4 — Make and share (Bet 2, sharing half)
- Level editor as in the mockup: Land, Build, Puzzle, Test (must solve to share), Share.
- Share by link and real QR code; "My levels" on the device.
- "Save my machine": export a short video/GIF of the run with its music.
- Gate: kids make a level for each other or for you, and you receive one as a link.

### M5 — Deeper puzzles and play together
- Two marbles with timing; coloured marbles and cups; switches that flip after a marble passes.
- World 3 (8–10 levels) built on these.
- Parent + kid mode on one device.
- Gate: parents play with kids, not just watch.

### M6 — Reasons to come back
- Daily puzzle (generated or hand-picked from a backlog).
- "Machine of the week" chosen by you from shared levels.
- Gate: kids open the game on days you don't suggest it.

### M7 — Launch
- iPad / iPhone / Android app (Capacitor), Steam build, store pages, trailer from the
  follow-cam replays and "Save my machine" clips.
- Steam page live early for wishlists (target 5–10k before launch); Apple feature pitch.
- Later: teacher mode, Apple Arcade conversation if the game has a track record.

## How the team works on it
Same framework as before (docs/team.md): Chief of Staff plans each milestone in scopes, Sonnet
leads build, Opus reviews every change, the director approves at each gate, and feedback goes into
`docs/brain.md`. Milestones can overlap only where folders don't (e.g. M2 sound engine can start
while M1 scope 4 scenery runs).
