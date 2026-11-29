/**
 * Rollworks shared contracts.
 *
 * Owned by the lead (Chief of Staff). Other agents code against these types
 * and never change them on their own: ask for a change through docs/queue.md.
 * See docs/piece-spec.md and docs/level-format.md for the prose version.
 */

/** Plain 3D vector. Kept free of three.js so the simulation runs headless. */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Axial hex coordinate (flat-top hexes). See src/core/hex.ts. */
export interface Hex {
  q: number;
  r: number;
}

/** A hex side, 0..5. Side i points at angle -30° + 60°·i in the xz-plane (atan2(z, x)). */
export type Side = 0 | 1 | 2 | 3 | 4 | 5;

/** Rotation in 60° steps, 0..5. Rotating by k moves local side s to world side (s + k) % 6. */
export type Rot = 0 | 1 | 2 | 3 | 4 | 5;

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

/** Every piece type in the game. Phase 1: start, goal and three track pieces. */
export type PieceType = 'start' | 'goal' | 'straight' | 'curve' | 'drop';

/** Piece types a player may place from the tray. start and goal are level fixtures. */
export type TrayPieceType = Exclude<PieceType, 'start' | 'goal'>;

/** A connector on a hex edge, in the piece's local frame. */
export interface PortDef {
  side: Side;
  /** Height above the piece's base level, in whole levels (0 = base). */
  level: number;
}

/**
 * One end of a track path. A path runs between two ports, or between a port and
 * the piece centre (spawn: the marble starts here; sink: reaching it wins).
 */
export type Endpoint =
  | { kind: 'port'; port: number /* index into PieceDef.ports */ }
  | { kind: 'spawn' }
  | { kind: 'sink' };

/** A track the marble can follow inside a piece. */
export interface PathDef {
  a: Endpoint;
  b: Endpoint;
  /**
   * Polyline from a to b in the piece's local frame, in world units, with y
   * measured from the piece's base level surface (0 at its base).
   * Dense enough to treat as smooth. Ends at ports are horizontal and point
   * straight out of the edge, so speed carries cleanly across seams.
   */
  points: readonly Vec3[];
}

/** Static definition of a piece type. See src/track/pieces.ts. */
export interface PieceDef {
  type: PieceType;
  /** How many height levels the piece occupies, starting at its base level. */
  height: number;
  ports: readonly PortDef[];
  paths: readonly PathDef[];
}

/** A piece placed on the board. */
export interface Placement {
  /** Stable id, unique within a layout. */
  id: string;
  type: PieceType;
  q: number;
  r: number;
  /** Base level, 0 = ground. Pieces above 0 get automatic support pillars. */
  level: number;
  rot: Rot;
}

/** Everything on the board at the moment Play is pressed. */
export interface Layout {
  pieces: readonly Placement[];
}

// ---------------------------------------------------------------------------
// Simulation
// ---------------------------------------------------------------------------

export type SimOutcome = 'running' | 'goal' | 'miss' | 'timeout';

/** Why a run ended in 'miss'. Drives the kid-facing hint. */
export type MissReason = 'fell-off' | 'out-of-bounds' | 'rolled-back' | 'no-start';

export type MarbleMode = 'track' | 'air' | 'done';

export interface MarbleState {
  tick: number;
  mode: MarbleMode;
  /** World position of the marble's centre. */
  pos: Vec3;
  /** World velocity. */
  vel: Vec3;
  /** On track: the piece and path being followed. */
  pieceId: string | null;
  pathIndex: number | null;
}

export interface SimResult {
  outcome: Exclude<SimOutcome, 'running'>;
  missReason: MissReason | null;
  ticks: number;
  /** Marble centre sampled every tick, for replay and the ghost trail. */
  trail: Vec3[];
  final: MarbleState;
}

// ---------------------------------------------------------------------------
// Levels
// ---------------------------------------------------------------------------

/** Level file format, version 1. See docs/level-format.md. */
export interface LevelFile {
  format: 1;
  id: string;
  world: number;
  order: number;
  name: { en: string; sl: string };
  /** Board is every hex within this distance of (0, 0). */
  radius: number;
  /** Pieces the player cannot move: always includes exactly one start and one goal. */
  fixed: Placement[];
  /** Pieces the player can place, with counts. */
  tray: Partial<Record<TrayPieceType, number>>;
  /** The intended solution: pieces added to `fixed`. QA replays it on every change. */
  solution: Placement[];
  /** Tray pieces for 3 stars (≤ par). 2 stars: ≤ par + 1. 1 star: reached the goal. */
  par: number;
}
