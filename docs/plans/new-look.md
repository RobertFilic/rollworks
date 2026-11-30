# Plan: "New Look" art pass

Goal: make Rollworks look and feel like a premium toy diorama (Nintendo / Monument Valley /
Townscaper level of polish), without changing gameplay, and keep 60 fps on a mid-range tablet.
The musical-pieces hook comes right after and reuses this plan's event stream (scope 0).

Principles
- **Behind a switch until approved.** `#look=next` (or the in-game toggle) shows the new look; the
  current look stays the default until the director approves scope 5. Kids are never surprised.
- **Gameplay untouched.** No change to `src/core`, `src/track`, `src/physics`, `src/levels`
  except the event stream in scope 0. Every level test must keep passing.
- **Track pieces stay code-built** from path data (exact fit with the simulation). Scenery and
  props may be authored models. The marble character is simple parts (sphere + eyes), not AI-made.
- **Quality tiers.** Low / medium / high, chosen automatically from measured frame time and
  overridable. Post-processing only on medium/high. Low must look good too.
- **One gate per visual decision.** The director approves the style frame (after scope 2) before
  motion and scenery are built on top of it.

## Scopes

| # | Scope | Owner (model) | Depends on | Size |
|---|---|---|---|---|
| 0 | Foundations | Chief of Staff (Opus) | — | 1 session |
| 1 | Diorama, sky and lighting | Render lead (Sonnet) | 0 | 1–2 sessions |
| 2 | Pieces and materials | Render lead (Sonnet) | 1 | 1–2 sessions |
| — | **Gate A: style frame** | Director | 1, 2 | your review |
| 3 | Motion and juice | Render/UI lead (Sonnet) | 0, Gate A | 2 sessions |
| 4 | Scenery assets | Design lead (Sonnet) | Gate A | 1 session (+ Meshy optional) |
| 5 | Device check and tuning | Director + Chief of Staff | 3, 4 | your devices |
| — | **Gate B: ship the new look** | Director | 5 | your review |
| 6 | Rollout and clean-up | Render lead (Sonnet) | Gate B | 1 session |

Scopes 3 and 4 can run in parallel (different folders). Everything else is sequential.

### Scope 0 — Foundations (Chief of Staff)
- `look` setting: `classic | next`, from `#look=next` (combinable with `#level=…`), remembered per
  device, plus a small toggle on the home screen while the art pass is in progress.
- Quality tiers: `low | medium | high`, auto-picked from a 2-second frame-time sample, override with
  `#quality=low|medium|high`. Dev-only FPS / draw-call overlay (`#fps`).
- **Simulation event stream** (contract change): the simulation emits `SimEvent`s per tick —
  `enter-piece`, `launch`, `bounce`, `catch`, `land`, `splash`, `hit-wall`, `fall`, `goal` — with
  piece id, position and speed. Pure and deterministic; covered by tests. Scope 3 animates from
  it; the musical pieces will play notes from it.
- Asset pipeline: `/assets/models`, `/assets/LICENSES.md` (one row per asset: source, licence,
  prompt/date if generated), `gltf-transform` script to simplify, weld, compress (meshopt) and
  bake colours.
- Acceptance: classic look pixel-identical by default; all tests pass; event-stream tests pass.

### Scope 1 — Diorama, sky and lighting
- Board becomes a floating island: rounded rim, soil and rock strata on the sides, soft shadow
  below. Sky gradient per world (Meadow = bright morning, Wild Valley = warm late afternoon), slow
  drifting clouds.
- Lighting: environment map (PMREM), ACES or AgX tone mapping, one soft key light with PCF-soft
  shadows, hemisphere fill. Ambient occlusion baked into tile and terrain vertex colours (free on
  low tier); GTAO/SSAO pass only on high.
- Post (medium/high): tilt-shift depth of field (the miniature look), gentle bloom, colour grade,
  SMAA. Low: none, but tuned lighting so it still reads well.
- Acceptance: side-by-side screenshots classic vs next on 3 levels (phone + tablet sizes);
  draw calls and triangle counts reported per tier.

### Scope 2 — Pieces and materials
- Bevelled hex tiles and rounded trough cross-sections; pillars with caps.
- Materials: toy plastic (clearcoat) per piece colour; glass marble (transmission on high, env-map
  fake on low); wood and stone for hills/walls with subtle texture; water with gentle waves, foam
  at edges and soft shoreline; gaps with depth gradient.
- Machines redesigned for readability: cannon (clear barrel and wheels, readable aim), lift (glass
  tube, turning spiral), catcher (funnel with rim lip), trampoline (fabric pad, bold arrow).
- Acceptance: every piece and terrain type shown in a "piece gallery" screenshot; cannon reads as
  a cannon at a glance from the default camera (queue Q13).

### Gate A — Style frame
Director reviews screenshots and plays `#look=next` on their own devices. Approve or redirect
before any motion or scenery work.

### Scope 3 — Motion and juice
- Building: drop-in with squash and stretch, dust puff, neighbour tile ripple, erase pop, springy
  turn. Ghost shimmer.
- Marble: true rolling with spin, landing squash, sparkle trail; eyes and simple expressions
  (dizzy on lifts, wide-eyed on cannon, splash grumble, happy in the cup).
- Machines from the event stream: cannon recoil + smoke puff + tiny camera shake, trampoline
  stretch, lift spiral spin, catcher swirl, water splash, wall "bonk" stars.
- Camera: follow-cam replay with smooth damping; slow motion on launch and bounce; cinematic orbit
  on win. Must respect `prefers-reduced-motion`.
- Idle life: grass and flower sway, butterflies, water ripples, machines idling.
- Win: stars fly into the win card; confetti with gravity.
- Acceptance: short screen recordings (GIF) of placing, a cannon jump, a bounce, a win; no
  per-frame allocations; low tier keeps 60 fps target.

### Scope 4 — Scenery assets
- Start with free CC0 packs (Kenney, Quaternius): trees, bushes, flowers, rocks, reeds, a few
  props. Scatter deterministically on empty hexes outside the board and on the island rim, never
  on buildable tiles (scenery must not confuse what's tappable).
- Optional Meshy batch for unique pieces, all from one approved style image, cleaned with the
  pipeline and recoloured to the palette. Check Meshy's commercial terms first.
- Acceptance: every asset in `/assets/LICENSES.md`; total model budget per level stated.

### Scope 5 — Device check and tuning
- Director opens `#look=next&fps` on their phone and tablet; reports fps per tier on 3 levels.
- Chief of Staff tunes tier thresholds and cuts or downgrades effects that cost too much.
- Kids playtest: does the new look change how they play (can they still read tappable tiles,
  heights, aim)?

### Gate B — Ship it
Director approves making `next` the default.

### Scope 6 — Rollout and clean-up
- `next` becomes the default; `classic` code removed (or kept as the low-end fallback if scope 5
  says so). Docs, decisions and queue updated.

## After this plan
This is milestone M1 of `docs/plans/roadmap.md`, which places all the other ideas: M2 every
machine plays a song, M3 marble collection and zero-text onboarding, M4 level editor and "Save my
machine", M5 deeper puzzles and play together, M6 daily puzzle, M7 launch.
