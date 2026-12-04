# Decisions log

One line each, newest last. Agents read this before every task.

- 2026-11-29 — TypeScript + Vite + three.js + Vitest; PWA first, Capacitor later. *Why:* build plan.
- 2026-11-29 — Flat-top axial hexes; side i faces −30°+60°·i; rotation in 60° steps adds to the side index. *Why:* one convention for all modules; `src/core/hex.ts` is the only place that knows it.
- 2026-11-29 — Hex circumradius 1, level height 0.5, marble radius 0.16 (`src/core/constants.ts`). *Why:* readable numbers; tune via playtest.
- 2026-11-29 — Simulation is pure TS at a fixed 120 Hz, separate from rendering. The renderer replays/interpolates sim states. *Why:* determinism and a headless solver.
- 2026-11-29 — Phase 1 free flight is a hand-written ballistic integrator, not Rapier. Rapier arrives in phase 3 with trampolines/cannons/collisions, behind `src/physics`. *Why:* phase 1 only needs falling; avoids a WASM dependency and keeps determinism trivially testable.
- 2026-11-29 — Pieces above level 0 get automatic support pillars; no support pieces. *Why:* fewer things for a 6-year-old to manage.
- 2026-11-29 — Goal is a cup that accepts the marble from all six sides, and also catches a marble falling into it. *Why:* forgiving finish.
- 2026-11-29 — On flat track the marble never drops below a cruise speed. *Why:* "marble stalls on a seam" risk; no unfair stops.
- 2026-11-29 — Added `src/render` (owned by building & camera) for three.js scene and code-built piece meshes. *Why:* keeps `src/track` headless.
- 2026-11-29 — Board/connection logic lives in `src/track/board.ts`; shared by builder and sim. *Why:* one source of truth for seams.
- 2026-11-29 — All levels unlocked during playtests. *Why:* kids test any level; unlock order is decided after playtests.
- 2026-11-29 — A level solution must be buildable by tapping: each piece sits at the lowest free level on its hex. Enforced by tests. *Why:* the simulator accepts floating pieces, kids can't build them.
- 2026-11-29 — Stacking is allowed on fixed track pieces (not on start or goal). *Why:* levels use fixed "piers" to teach raised track.
- 2026-11-29 — Director asked for a harder world 2 with lifts, terrain (hills, water, gaps) and Incredible-Machine-style mechanics. Overrides "max 3 tray types until the phase 2 gate". *Why:* director's call.
- 2026-11-29 — World 2 machines: lift (powered, +2 levels), cannon (fixed arc, lands 3 hexes ahead), catcher (funnel). Fixed cannon range instead of adjustable power. *Why:* kids aim by placement; one rule to learn.
- 2026-11-29 — Terrain: water, void, rock (height in levels); lives in Layout so Board and sim share it. *Why:* one source of truth for what's buildable and what the marble hits.
- 2026-11-29 — GRAVITY moved to core constants. *Why:* cannon aim is computed from it.
- 2026-11-29 — Rock tiles get an optional `style: 'wall'` (looks only). Walls of different heights are a world-2 puzzle element. *Why:* director asked for walls of varying height.
- 2026-11-29 — Cannon arc: 1.25 s flight; clears walls ≤ 2 levels above its base on both crossed hexes, crashes into ≥ 3. Cannon feed ramp is powered (1.8) instead of a hidden sim rule. *Why:* physics lead found the first arc didn't match the spec and slow marbles rolled back.
- 2026-11-29 — Trampoline: fixed bounce (2 hexes ahead, 1 level up), not physical reflection. *Why:* kids aim by placement; a realistic bounce depends on arrival speed and angle and can't be planned.
- 2026-11-29 — Engine portability: src/core, src/track, src/physics, src/levels and src/build/buildState stay free of three.js and browser APIs. *Why:* keeps a later move to Unity/Godot a translation job (≈50% of the code, verified by the same tests).
- 2026-11-30 — Art pass ("New Look") runs behind a `#look=next` switch with automatic quality tiers; track pieces stay code-built, scenery may be authored (CC0 first, Meshy optional). Plan: docs/plans/new-look.md. *Why:* premium look without risking gameplay or playtests.
- 2026-11-30 — Simulation event stream (SimEvent: enter-piece, take-off, launch, bounce, catch, land, goal, splash, hit-wall, fell, stuck, timeout), in SimResult.events and Simulation.eventsSoFar. *Why:* one deterministic source for animation (M1) and music (M2).
- 2026-11-30 — New look uses Khronos Neutral tone mapping (ACES washed out the pastel tiles, AgX greyed them). Re-check on a real phone in scope 5. *Why:* kids read tile colour.
- 2026-11-30 — Motion layer is event-driven (SimEvent → EventFx → RunFx); slow motion changes the playback rate only, never the simulation. Aim preview is computed from piece launch vectors, so it matches the real flight. *Why:* animation can never change results.
- 2026-11-30 — Reduced motion: no follow-cam, orbit, shake, slow-mo, squash or flying stars; eyes, confetti, splash and bonk stay. *Why:* accessibility without losing feedback.
- 2026-11-30 — Scenery is procedural (CC0 hosts blocked by the network), seeded by the board so a level always looks the same. *Why:* consistent style, no licences, light on tablets.
- 2026-11-30 — Marble glass without transmission on every tier (transmission re-rendered the whole scene: ~2x draw calls on iPhone). Faint shell + edge rim over the cherry core. *Why:* director's iPhone ran 38 fps at 152 calls; now ~55 calls on medium.
- 2026-11-30 — Phones (coarse pointer, short side ≤ 600 px) start at medium; all devices drop one tier automatically when frames average > 22 ms for 2 s, never rise within a session; `#quality=` pins. *Why:* the calm-screen sample picked "high" on the director's iPhone.
- 2026-11-30 — Slow motion is tied to the predicted flight (ease in 150 ms to 0.25x, hold, ease out 300 ms, capped 2.4 s real time) with camera push-in, streak and vignette; playback rate only. *Why:* director asked for a much better spectacle moment.
- 2026-11-30 — Gate B: new look is the default; classic kept as a fallback (#look=classic, home toggle). *Why:* director approved after the iPhone check.
- 2026-11-30 — Bells and melodies: bells over hexes ring when the marble enters the hex; a level's melody must appear in order (as a subsequence) before the goal counts, else a gentle miss 'melody'. *Why:* M2 melody goal with no new physics.
- 2026-12-04 — **Pivot: the game now targets young adults (≈16–30) and replaces the kids' version**; look direction "minimal premium". Supersedes kid-specific decisions (cartoon eyes, ghost-hand tutorial everywhere, "Almost!" wording, star thresholds tuned for children). Plan: docs/plans/young-adults.md. *Why:* director's call.
