# Rollworks — agent operating manual

3D hex marble-run puzzle game for **young adults (about 16–30)**, minimal premium style. TypeScript + Vite + three.js, web first.
(Until 2026-12-04 it targeted kids 6–9; see docs/plans/young-adults.md for the pivot.)
Living plan: "3D marble run game — build plan" (Claude Doc, owned by the creative director).

## Read before every task
1. `docs/brain.md` — the creative director's learned preferences. Follow them; they override your taste.
2. `docs/decisions.md` — settled decisions. Don't relitigate; propose changes via the queue.
3. `docs/team.md` — who owns which folder.
4. `docs/queue.md` — what's waiting for review and what's next.

## How work flows (see docs/team.md)
Chief of Staff → Leads → Sub-agents → Prioritized queue → Creative director reviews in batches
→ human review & security checks → merge. Every piece of feedback is distilled into `docs/brain.md`.

## Rules
- **Contracts first.** `src/core/types.ts` and the formats in `/docs` belong to the lead. Code against them; never change them on your own.
- **Stay in your folder.** Need a change elsewhere? Add an item to `docs/queue.md` under "Requests".
- **Small changes.** One feature per branch. `npm run typecheck && npm test` must pass.
- **Determinism.** Simulation code is pure TS: no `Math.random`, no `Date`, no frame-time dependence. Fixed timestep `SIM_DT`.
- **Every level must be solvable.** Level files store a solution; tests replay it.
- **Humans judge the fun.** Agents test correctness; playtests decide everything else.
- **Player-facing text** comes in English and Slovenian (`en`, `sl`).
- **Max 3 tray piece types** until the phase 2 playtest gate passes.

## Commands
- `npm run dev` — dev server
- `npm test` — unit + determinism + level-solve tests
- `npm run typecheck`
- `npm run build`
