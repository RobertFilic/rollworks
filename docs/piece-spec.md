# Piece spec (v1)

Source of truth: `src/track/pieces.ts`. Types: `PieceDef`, `PortDef`, `PathDef` in `src/core/types.ts`.

- A piece sits on one hex at a base **level** and occupies `height` levels.
- **Ports** sit on edge midpoints: `{side, level}` in the local frame. Two pieces connect when
  piece A's port faces world side `s` at absolute level `L`, and the neighbour across `s` has a port facing
  `opposite(s)` at the same `L`. Connection is automatic.
- **Paths** are dense polylines in the local frame (y = 0 at base). Ends at ports are flat and radial.
  Endpoints are a port, `spawn` (marble starts) or `sink` (goal reached).

| Piece | Height | Ports (side@level) | Path |
|---|---|---|---|
| start | 2 | 0@0 | spawn at centre, y=+1 level → port 0 (eased) |
| goal | 1 | all six @0 | each port → sink, dipping into a cup |
| straight | 1 | 0@0, 3@0 | flat line |
| curve | 1 | 0@0, 2@0 | flat 60° arc, radius 1.5 |
| drop | 2 | 0@1, 3@0 | line descending one level (eased) |

Rendering builds meshes from paths, so art can replace them later without touching the sim.

## World 2 machines (v2)

| Piece | Height | Ports | Path | Special |
|---|---|---|---|---|
| lift | 3 | 3@0 in, 0@2 out | in to centre, straight up 2 levels, out | `powered: 1.4`: constant speed a→b, gravity ignored, whichever end the marble entered |
| cannon | 1 | 3@0 | in → short powered feed ramp (1.8) → `launch` end at centre (muzzle y 0.15) | `launch` velocity: lands through a catcher's mouth on the same base level exactly 3 hexes ahead after 1.25 s. Clears walls/hills ≤ 2 levels above its base on both hexes it crosses; crashes into ≥ 3 levels |
| catcher | 1 | 0@0 | `catch` end at centre → out side 0 | `catchZone`: mouth centre y 0.35, radius 0.7. A marble moving down through the mouth plane within the radius is caught and leaves at cruise speed |

Simulation rules for the new endpoints:
- **powered** path: speed is set to `powered` every tick, direction a→b. Entering at b pushes the marble back out at b.
- **launch** end: switch to air with velocity = rotated `launch`, from the muzzle point. The cannon itself can't re-catch for the usual ignore window.
- **catch** end: a dead end for a marble rolling backwards (bounce like spawn). Catching happens in air mode before generic catch-onto-track.

## Terrain (v2)

`LevelFile.terrain` / `Layout.terrain`: `{q, r, kind, height?}`.
- **water** — not buildable. Marble below `WATER_LEVEL` + radius over it → miss `splash`.
- **void** — not buildable, no ground. Marble keeps falling; below `VOID_DEPTH` → miss `fell-off`.
- **rock** — solid hill `height` levels tall. Pieces sit at level ≥ height (`Board.groundLevel`). A flying marble entering the rock column: from above (top surface) → `fell-off`, from the side → `hit-wall`.
- Plain hexes: grass at 0, as before.
- **rock style**: `"style": "wall"` draws stone blocks instead of a grassy hill. Same rules. Walls of different heights are a core world-2 idea: ≤ 2 levels above a cannon's base it jumps them, taller ones need a lift and track across the top.

### Trampoline
| Piece | Height | Ports | Special |
|---|---|---|---|
| trampoline | 1 | none | `bounceZone`: pad at y 0.15, radius 0.7. A marble moving down through the pad plane inside the radius is thrown along side 0 and comes down through the mouth of a catcher **2 hexes ahead, 1 level higher** (1.1 s flight, peak ≈ 1.7 above the pad). Arrival speed doesn't matter. Feed it by rolling off an open track end one hex before it, or with a cannon. |
