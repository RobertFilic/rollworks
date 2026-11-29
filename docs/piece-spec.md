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
