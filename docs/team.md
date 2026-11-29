# Team and workflow

Modelled on the creative director's operating framework:

```
Chief of Staff ─┬─ Product Lead ───────┐
                ├─ Engineering Lead ───┤   sub-agents: write code, test,
                ├─ Design Lead ────────┤   chase reviews, coordinate
                └─ Operations Lead ────┘
                          │
                          ▼
                 Prioritized queue (docs/queue.md)  ◀── new ideas the director hadn't considered
                          │
                          ▼
          Creative director (Silc): batch review → decide / approve / feedback
                          │                                   │
                          ▼                                   ▼
          Human review & security checks → merge       Director brain (docs/brain.md):
                                                      learns preferences, distils judgment,
                                                      improves first drafts → feeds leads
```

## Roles

| Role | Model | Owns | Does |
|---|---|---|---|
| Chief of Staff / Lead architect | Opus | `/docs`, `src/core`, `CLAUDE.md`, merges | Breaks work down, writes contracts, reviews every change, keeps queue and brain current |
| Product Lead | Sonnet | `src/levels`, level design in `/docs` | Levels, difficulty curve, "one new piece per world", brings new ideas to the queue |
| Engineering Lead — track & physics | Sonnet (escalate hard bugs to Opus/Fable) | `src/track`, `src/physics` | Path following, free flight, determinism |
| Engineering Lead — building & camera | Sonnet | `src/build`, `src/camera`, `src/render`, `src/main.ts` | Hex grid, placement, snapping, rendering, camera |
| Design Lead | Sonnet | `src/ui`, `/assets` | Tray, menus, touch, kid-friendly feedback, EN/SL text, art direction |
| Operations Lead — QA & release | Haiku | `/tests` (shared), CI, release | Level-solve and determinism tests, perf budgets, PWA/Capacitor |

Model policy: Sonnet for well-specified feature work, Haiku for high-volume checking, Opus for
architecture, contracts and review. A task that keeps failing is escalated alone; the team isn't upgraded.

## Loop
1. Chief of Staff picks the top queue items for the current phase and briefs a lead with contracts + brain.
2. The lead's sub-agents implement and test in their folder only.
3. Chief of Staff reviews (correctness, contracts, determinism, perf) and posts the result to the queue.
4. Director reviews the queue in a batch: approve, reject, or give feedback.
5. Feedback is distilled into `docs/brain.md` as a rule; decisions go to `docs/decisions.md`.
6. Phase gates are playtests with the kids. Nothing moves phases without one.
