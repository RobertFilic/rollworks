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

/**
 * Every piece type in the game.
 * World 1: start, goal, straight, curve, drop. World 2 adds machines:
 * lift (carries the marble up), cannon (fires it in a fixed arc), catcher (a funnel
 * that catches a falling marble and sends it out along a track), trampoline (a pad
 * that bounces a falling marble up along its arrow).
 */
export type PieceType =
  | 'start'
  | 'goal'
  | 'straight'
  | 'curve'
  | 'drop'
  | 'lift'
  | 'cannon'
  | 'catcher'
  | 'trampoline';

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
 * a special end inside the piece:
 * - spawn: the marble starts here (start piece). A dead end otherwise.
 * - sink: reaching it wins (goal piece).
 * - launch: reaching it fires the marble into the air with PathDef.launch (cannon).
 * - catch: a falling marble caught by PieceDef.catchZone is put here (catcher).
 *   A dead end for a marble rolling backwards into it.
 */
export type Endpoint =
  | { kind: 'port'; port: number /* index into PieceDef.ports */ }
  | { kind: 'spawn' }
  | { kind: 'sink' }
  | { kind: 'launch' }
  | { kind: 'catch' };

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
  /**
   * Powered track (lift): the marble moves from a to b at exactly this speed,
   * ignoring gravity and friction, whichever end it entered from.
   */
  powered?: number;
  /** Launch velocity in the piece's local frame, used when the marble reaches a `launch` end. */
  launch?: Vec3;
}

/** A funnel zone that catches a falling marble (catcher piece). Local frame. */
export interface CatchZoneDef {
  /** Centre of the funnel mouth. */
  centre: Vec3;
  /** Horizontal radius of the mouth. */
  radius: number;
  /** The path (index into PieceDef.paths) whose `catch` end receives the marble. */
  path: number;
}

/**
 * A springy pad (trampoline). A marble moving down through the pad plane within
 * the radius is thrown with `launch` (local frame), whatever speed it arrived with.
 */
export interface BounceZoneDef {
  /** Centre of the pad surface. */
  centre: Vec3;
  /** Horizontal radius of the pad. */
  radius: number;
  /** Launch velocity in the piece's local frame. */
  launch: Vec3;
}

/** Static definition of a piece type. See src/track/pieces.ts. */
export interface PieceDef {
  type: PieceType;
  /** How many height levels the piece occupies, starting at its base level. */
  height: number;
  ports: readonly PortDef[];
  paths: readonly PathDef[];
  catchZone?: CatchZoneDef;
  bounceZone?: BounceZoneDef;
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

// ---------------------------------------------------------------------------
// Terrain
// ---------------------------------------------------------------------------

/**
 * A hex of special ground. Hexes without a tile are plain grass at level 0.
 * - water: nothing can be built on it; a marble that falls in splashes.
 * - void: an empty gap with no ground; nothing can be built; a marble falls through.
 * - rock: a solid hill `height` levels tall (≥ 1). Pieces sit on its top; a
 *   flying marble that hits its side or top ends the run.
 */
export type TerrainKind = 'water' | 'void' | 'rock';

export interface TerrainTile {
  q: number;
  r: number;
  kind: TerrainKind;
  /** Rock only: height in levels, ≥ 1. */
  height?: number;
  /**
   * Rock only, looks only: 'hill' (default, grassy top) or 'wall' (stone blocks).
   * Both play the same: solid, buildable on top, a flying marble crashes into them.
   * Rows of walls at different heights decide the puzzle: up to 2 levels above a
   * cannon's base it can jump over; taller walls need a lift and a track across the top.
   */
  style?: 'hill' | 'wall';
}

// ---------------------------------------------------------------------------
// Bells (melody levels)
// ---------------------------------------------------------------------------

/**
 * A bell hanging over a hex. It rings whenever the marble moves into that hex, at any
 * height, on track or in the air. Bells take no space: pieces can sit under them.
 */
export interface Bell {
  q: number;
  r: number;
  /** Scale degree (0 = the world's root note, 1 = the next note up, …). Sets the pitch. */
  note: number;
}

/** Everything on the board at the moment Play is pressed. */
export interface Layout {
  pieces: readonly Placement[];
  terrain?: readonly TerrainTile[];
  bells?: readonly Bell[];
  /**
   * Optional tune: indices into `bells` that must ring in this order before the goal counts.
   * Other rings in between are allowed (the tune is a subsequence of what rang).
   */
  melody?: readonly number[];
}

// ---------------------------------------------------------------------------
// Simulation
// ---------------------------------------------------------------------------

export type SimOutcome = 'running' | 'goal' | 'miss' | 'timeout';

/** Why a run ended in 'miss'. Drives the kid-facing hint. */
export type MissReason =
  | 'fell-off' //   landed on the ground or a hilltop, or fell into a gap
  | 'out-of-bounds'
  | 'rolled-back' // rocked back and forth without reaching anything new
  | 'no-start'
  | 'splash' //     fell into water
  | 'hit-wall' //   flew into the side of a hill
  | 'melody'; //    reached the goal without playing the level's tune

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

/**
 * Something that happened during a run, for animation and sound. Emitted by the
 * simulation in tick order; deterministic like everything else it produces.
 * - enter-piece: the marble rolled onto a piece's track (including the start at tick 0).
 * - take-off:    it left a track through an open end and is now flying/falling.
 * - launch:      a cannon fired it.          - bounce: a trampoline threw it.
 * - catch:       a catcher funnel caught it. - land:   it landed on a track from the air.
 * - bell:        it rang a bell (see SimEvent.bell).
 * - goal:        it reached the goal.        - splash / hit-wall / wrong-tune / fell / stuck / timeout: the run ended
 *   without the goal (fell = landed on the ground, a hilltop, fell into a gap or off the board).
 */
export type SimEventKind =
  | 'bell'
  | 'enter-piece'
  | 'take-off'
  | 'launch'
  | 'bounce'
  | 'catch'
  | 'land'
  | 'goal'
  | 'splash'
  | 'hit-wall'
  | 'wrong-tune'
  | 'fell'
  | 'stuck'
  | 'timeout';

export interface SimEvent {
  tick: number;
  kind: SimEventKind;
  /** The piece involved, if any (the piece entered, the cannon, the trampoline, …). */
  pieceId: string | null;
  pieceType: PieceType | null;
  /** Marble centre when it happened. */
  pos: Vec3;
  /** Marble speed (world units / s) when it happened. */
  speed: number;
  /** 'bell' events: which bell (index into Layout.bells) and its note. */
  bell?: { index: number; note: number };
}

export interface SimResult {
  outcome: Exclude<SimOutcome, 'running'>;
  missReason: MissReason | null;
  ticks: number;
  /** Marble centre sampled every tick, for replay and the ghost trail. */
  trail: Vec3[];
  /** Everything that happened, in order. */
  events: SimEvent[];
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
  /** Special ground (water, gaps, hills). Optional; world 1 has none. */
  terrain?: TerrainTile[];
  /** Bells over hexes (melody levels). */
  bells?: Bell[];
  /** Indices into `bells` that must ring in order before the goal counts. */
  melody?: number[];
  /** Pieces the player cannot move: always includes exactly one start and one goal. */
  fixed: Placement[];
  /** Pieces the player can place, with counts. */
  tray: Partial<Record<TrayPieceType, number>>;
  /** The intended solution: pieces added to `fixed`. QA replays it on every change. */
  solution: Placement[];
  /** Tray pieces for 3 stars (≤ par). 2 stars: ≤ par + 1. 1 star: reached the goal. */
  par: number;
}
