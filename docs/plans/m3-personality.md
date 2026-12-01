# Plan: M3 — Personality and progression

Goal: kids get attached to *their* marble and can start playing without reading.
Gate: a 5-year-old who can't read finishes World 1 levels 1–3 alone, and kids chase stars
to unlock a marble.

## Scopes

| # | Scope | Owner (model) | Depends on |
|---|---|---|---|
| 1 | Marble collection | Design + Sound lead (Sonnet) | — |
| P | Polish batch: bigger bells, World 3 sky, blocked-shot warning | Render lead (Sonnet) | — (parallel with 1) |
| 2 | Play without reading (ghost-hand tutorial, picture hints) | UI lead (Sonnet) | 1 |
| — | **Gate: non-reader test + "kids chase stars"** | Director | 1, 2 |

### Scope 1 — Marble collection
- 6 marbles: Cherry (start), Glass, Wood, Planet, Jelly, Gold. Unlocked by total stars
  (e.g. 0, 6, 12, 20, 30, 45 — tuned so World 1 unlocks 2–3). Names in EN and SL.
- Each marble: its own look (both looks; next look per tier) and its own **sound set** (the
  instrument family the song is played on: glass = chimes, wood = woodblocks, planet = soft synth,
  jelly = bouncy plucks, gold = bells, cherry = marimba). The tune stays the same; only the timbre
  changes. The marble's eyes and expressions stay.
- A "My marbles" shelf on the home screen: locked marbles show as silhouettes with the stars
  needed; tapping an unlocked one selects it (remembered per device). Unlock moment: after a win
  that crosses a threshold, a celebration card shows the new marble.
- Pure logic tested: unlock thresholds from saved stars, selection persistence, every marble has a
  look and a sound set.

### Polish batch (parallel)
- Bells: bigger, bolder arms (Q24); World 3 gets its own "music" sky mood.
- Aim preview turns red where a cannon or trampoline arc hits a wall or hill (Q18 part 2).

### Scope 2 — Play without reading
- Ghost hand (animated pointer) in World 1 levels 1–3 showing: pick a piece → tap the glowing
  tile → turn it → press Play. Steps advance when the child does them; it never blocks input.
- Picture hints instead of text where possible (icons for "turn", "play", "ring the bells").
- Hint on repeated misses: after 2 misses, the ghost hand points at one correct tile from the
  level's solution (never solves the whole level).
- Remembered per device; replay from a "?" button. Respects reduced motion.
