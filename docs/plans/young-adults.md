# Plan: Rollworks for young adults (pivot)

Director's call (2026-12-04): one game, for young adults (≈16–30), in a **minimal premium** style.
It replaces the kids' version. Everything that works stays (hex board, pieces, machines, terrain,
deterministic simulation, music engine, level editor plans); what speaks to children changes.

## What changes

| Area | Kids' version | Young-adult version |
|---|---|---|
| Look | Pastel toy diorama, cartoon clouds, confetti | Muted designer palette, clean geometry, soft directional light, fog and negative space, restrained particles |
| Marble | Cartoon eyes and expressions | No face. Materials carry the personality (glass, brushed steel, obsidian, porcelain, brass, aurora) |
| UI | Big chunky buttons, emoji, "You did it!" | Thin, icon-led, typographic; short calm copy ("Solved", "Retry"); settings sheet |
| Onboarding | Ghost hand on 3 levels, 💡 after 2 misses | 3 short wordless intro levels with subtle highlights; optional hint (one piece) costs the 3rd star |
| Difficulty | Gentle, par 1–9 | Real puzzles: tight par, decoys, multi-machine chains, melodies as advanced constraint, optional "perfect" solutions |
| Sound | Cheerful marimba, fanfare | Ambient, minimal: soft mallets, pads, reverb; no fanfare, a quiet chord on solve |
| Structure | 3 worlds of 8/10/5 | Chapters: Intro (3), I Ground (10), II Flight (10), III Resonance (8) — reuse the best existing levels, retuned, plus new hard ones |
| Progress | Stars unlock cartoon marbles | Stars unlock marble materials and chapters; a per-level "optimal" mark when solved at par |

## Scopes

| # | Scope | Owner | Depends on |
|---|---|---|---|
| 0 | Direction docs (this file, brain, decisions, CLAUDE.md) | Chief of Staff | — |
| 1 | **Visual + UI redesign** (look, marble materials, UI, copy, sound tone) | Render/UI lead (Sonnet) | 0 |
| 2 | **Difficulty + level set** (chapters, retune, new hard levels, hint cost) | Product lead (Sonnet) | 0 (parallel with 1) |
| 3 | Integration, review, device check | Chief of Staff + Director | 1, 2 |
| — | **Gate: does it feel like a game a 20-year-old would pay for?** | Director | 3 |

### Scope 1 — Visual + UI
- New palette tokens (muted, non-cliché — e.g. bone/fog base, slate and sage neutrals, one warm
  accent per chapter); tiles keep distinguishable values for readability.
- Board: thin elegant tile edges, no thick toy bevels; island becomes a clean plinth/monolith;
  sky a calm gradient with fog; scenery sparse and sculptural (stones, grasses), no cartoon trees.
- Pieces: same geometry (must match paths), matte/satin materials, subtle edge highlights.
- Marble: no eyes; six materials; a clean trail.
- Effects: smoke becomes soft dust/vapour; slow motion stays (it's cinematic); no confetti — a light
  ripple across the board on solve.
- UI: typographic (a refined sans), icon buttons, compact tray, chapter/level select as a clean grid,
  settings sheet (sound, music, language, quality, look), mature EN/SL copy everywhere.
- Sound: retune instruments and bed to ambient/minimal; keep determinism.

### Scope 2 — Difficulty + levels
- Chapters as above; the 3 intro levels teach placing/turning/play wordlessly.
- Retune existing levels (tighter trays, decoys, par = true minimum) and add new hard levels that
  combine machines, terrain and bells; verify minimal par by search where feasible.
- Stars: ★ solved, ★★ ≤ par+1, ★★★ = par (optimal); a hint reveals one piece and caps that level
  at ★★.
- All existing level rules still apply (solvable, buildable by tapping, no shortcuts, deterministic).
