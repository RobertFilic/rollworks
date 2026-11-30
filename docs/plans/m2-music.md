# Plan: M2 — Every machine plays a song

Goal: every run sounds like a little tune that belongs to that machine. The same machine always
plays the same melody (the simulation is deterministic and the notes come from its event stream).
Gate: kids replay a run just to hear it.

Principles
- **No audio files to start.** Everything is synthesised with Web Audio (small, instant, no
  licences). Samples can replace instruments later behind the same interface.
- **Always pleasant.** Notes come from a pentatonic scale per world, so any machine sounds musical.
- **Driven by `SimEvent`s,** scheduled against playback time, so slow motion and the music stay in
  step and nothing changes the simulation.
- **Kid- and parent-friendly.** Mute toggle on every screen, remembered per device; sound starts
  only after the first tap (iOS requirement); quiet by default (no sudden loud sounds).
- **Budget:** audio must not cost frames: no per-frame allocation, a small voice pool.

## Scopes

| # | Scope | Owner (model) | Depends on |
|---|---|---|---|
| 1 | Sound engine and piece instruments | Sound lead (Sonnet) | — |
| 2 | Sound design: effects, ambience, UI | Sound lead (Sonnet) | 1 |
| 3 | Melody goal: bells (contract + sim) | Chief of Staff (Opus) | — (parallel with 1) |
| 4 | Melody levels (World 3 "Music Hills") | Product lead (Sonnet) | 3 |
| — | **Gate: kids replay runs to hear them** | Director | 1–4 |

### Scope 1 — Sound engine and piece instruments
- `src/audio/`: AudioContext unlocked on first user gesture; master gain + limiter; mute and volume
  (remembered); a small voice pool.
- Music mapping (pure, tested): event → note. Instrument by piece type, pitch by height and order:
  straight = soft marimba tick, curve = gliding note, drop = falling two-note, lift = rising
  arpeggio while inside, cannon = low boom + bright pluck on landing, trampoline = "boing" with a
  pitch bend, catcher = chime, goal = a short chord that resolves the melody.
- Scheduling follows playback time (slow motion slows the music's timing, not its pitch).
- Same machine → identical note list (test).

### Scope 2 — Sound design
- Rolling sound whose pitch and volume follow speed; splash, bonk, fall, stuck; placing, erasing,
  turning; button taps; win fanfare and star "pings"; the slow-motion "whoosh" (hook exists).
- Calm music bed per world (procedural chords), ducked while a run plays.

### Scope 3 — Melody goal (contract)
- New level element: **bells** on hexes, each with a note. The marble rings a bell when it passes
  its hex. Optional level goal: ring the bells in a given order (a melody) before reaching the
  goal. Contract in `src/core/types.ts`, sim events `bell`, tests.

### Scope 4 — Melody levels
- World 3 "Music Hills / Glasbeni griči": 5 levels that use bells (first bell, two bells in order,
  a tune that needs a lift, a tune across water, a short known children's melody).
- Same rules as all levels: solvable, buildable by tapping, no shortcuts, deterministic.
