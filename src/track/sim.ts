/**
 * Deterministic marble simulation.
 *
 * Pure TS: no Math.random, no Date, fixed step SIM_DT. The marble is in one of
 * two modes. On *track* it is a 1D particle (arc length s, signed speed v)
 * riding a piece's path polyline under tangential gravity. In *air* it is a
 * ballistic point that may land back on a nearby track or in the goal cup.
 */
import { GRAVITY, LEVEL_HEIGHT, MARBLE_RADIUS, SIM_DT, SIM_MAX_TICKS, VOID_DEPTH, WATER_LEVEL } from '../core/constants';
import { hexDistance, hexKey, localToWorld, rotateVec, worldToHex } from '../core/hex';
import type {
  Bell,
  Layout,
  MarbleMode,
  MarbleState,
  MissReason,
  PathDef,
  Placement,
  SimEvent,
  SimEventKind,
  SimOutcome,
  SimResult,
  Vec3,
} from '../core/types';
import { ballisticStep, buildWorldPath, catchOnPath, inGoalCup, sampleAt, type WorldPath } from '../physics/flight';
import { Board } from './board';
import { pieceDef } from './pieces';

/** All tunables in one place. Changing these changes how every level feels. */
export const TUNING = {
  /** Gravity, world units / s². Drives both slopes and free fall. */
  G: GRAVITY,
  /** Linear rolling drag, 1/s. Small: it only trims speed over many seconds. */
  FRICTION: 0.05,
  /** Minimum speed on flat track, world units / s (about one hex per second). */
  CRUISE_SPEED: 1.6,
  /** |dy/ds| below this counts as flat. */
  FLAT_SLOPE: 0.02,
  /** Marble centre must come within this of a lifted path to land on it. */
  CATCH_RADIUS: 0.25,
  /** A marble may be this far below a path and still be caught. */
  CATCH_BELOW: 0.1,
  /** Ticks after leaving a piece during which it cannot re-catch the marble. */
  CATCH_IGNORE_TICKS: 36,
  /** Goal cup: horizontal radius, and vertical band around the cup's rim height. */
  GOAL_RADIUS: 0.6,
  GOAL_BELOW: 0.2,
  GOAL_ABOVE: 0.45,
  /** Speed kept when bouncing off the dead-end spawn point. */
  SPAWN_BOUNCE: 0.5,
  /**
   * Stuck detection: the run ends as 'rolled-back' when the marble reaches no
   * piece it hasn't visited before for this many ticks (4 s). Catches a marble
   * rocking in a valley, which never comes to rest because of the cruise rule.
   * The longest phase-1 piece takes ~1.1 s at cruise speed, so 4 s is safe.
   */
  STALL_TICKS: 480,
  /** Hexes beyond the board radius before a flight counts as out of bounds. */
  BOARD_MARGIN: 1,
} as const;

export interface SimOptions {
  /** Board radius; leaving the board (plus a margin) is an 'out-of-bounds' miss. Default: Infinity. */
  radius?: number;
  /** Tick cap. Default: SIM_MAX_TICKS. */
  maxTicks?: number;
}

// ---------------------------------------------------------------------------
// Compiled layout
// ---------------------------------------------------------------------------

interface CompiledPath {
  def: PathDef;
  world: WorldPath;
}

/** A catcher's funnel mouth in world space. */
interface CompiledZone {
  /** Mouth centre (xz) and the y the marble's *centre* crosses to count as entering. */
  x: number;
  z: number;
  planeY: number;
  radius: number;
  pathIndex: number;
  /** True when the path's `catch` end is its start (a), so the marble enters at s = 0. */
  atA: boolean;
}

/** A trampoline pad in world space. */
interface CompiledBounce {
  x: number;
  z: number;
  /** The y the marble's centre crosses when it touches the pad. */
  planeY: number;
  radius: number;
  /** World-frame launch velocity. */
  launch: Vec3;
}

interface CompiledPiece {
  placement: Placement;
  paths: CompiledPath[];
  zone: CompiledZone | null;
  bounce: CompiledBounce | null;
  /** World position of the cup rim centre (goal pieces only). */
  goalCentre: Vec3 | null;
}

function compilePiece(p: Placement): CompiledPiece {
  const def = pieceDef(p.type);
  const paths = def.paths.map((pd) => ({
    def: pd,
    world: buildWorldPath(pd.points.map((pt) => localToWorld(pt, p, p.level, p.rot))),
  }));
  let zone: CompiledZone | null = null;
  if (def.catchZone) {
    const zd = def.catchZone;
    const c = localToWorld(zd.centre, p, p.level, p.rot);
    const path = def.paths[zd.path]!;
    zone = {
      x: c.x,
      z: c.z,
      planeY: c.y + MARBLE_RADIUS,
      radius: zd.radius,
      pathIndex: zd.path,
      atA: path.a.kind === 'catch',
    };
  }
  let bounce: CompiledBounce | null = null;
  if (def.bounceZone) {
    const bd = def.bounceZone;
    const c = localToWorld(bd.centre, p, p.level, p.rot);
    bounce = { x: c.x, z: c.z, planeY: c.y + MARBLE_RADIUS, radius: bd.radius, launch: rotateVec(bd.launch, p.rot) };
  }
  const goalCentre = p.type === 'goal' ? localToWorld({ x: 0, y: 0, z: 0 }, p, p.level, p.rot) : null;
  return { placement: p, paths, zone, bounce, goalCentre };
}

/** Index of the path in `piece` that has the given port at either end, or -1. */
function pathUsingPort(piece: CompiledPiece, port: number): number {
  return piece.paths.findIndex(
    (cp) => (cp.def.a.kind === 'port' && cp.def.a.port === port) || (cp.def.b.kind === 'port' && cp.def.b.port === port),
  );
}

const sign = (n: number, fallback: 1 | -1): 1 | -1 => (n > 0 ? 1 : n < 0 ? -1 : fallback);

// ---------------------------------------------------------------------------
// Simulation
// ---------------------------------------------------------------------------

/** Steppable run, for the renderer. One step() = one SIM_DT tick. */
export class Simulation {
  private readonly board: Board;
  private readonly pieces = new Map<string, CompiledPiece>();
  private readonly byHex = new Map<string, CompiledPiece[]>();
  private readonly goals: CompiledPiece[] = [];
  private readonly hasTerrain: boolean;
  private readonly radius: number;
  private readonly maxTicks: number;
  private readonly trail: Vec3[] = [];
  private readonly events: SimEvent[] = [];

  // Bells: indices into layout.bells per hex, the tune to play, and progress through it.
  private readonly bells: readonly Bell[];
  private readonly bellsByHex = new Map<string, number[]>();
  private readonly melody: readonly number[];
  private melodyPos = 0;
  /** Hex the marble was over last tick, so a bell rings once per visit. */
  private lastHexKey: string | null = null;

  private tick = 0;
  private mode: MarbleMode = 'air';
  private result: SimOutcome = 'running';
  private miss: MissReason | null = null;

  private readonly pos: Vec3 = { x: 0, y: 0, z: 0 };
  /** Free-flight velocity (air mode). */
  private readonly vel: Vec3 = { x: 0, y: 0, z: 0 };
  /** Position at the start of the current air tick (for crossing and side-entry tests). */
  private readonly prev: Vec3 = { x: 0, y: 0, z: 0 };

  // Track mode.
  private piece: CompiledPiece | null = null;
  private pathIndex = 0;
  private s = 0;
  private v = 0;
  /** Last direction of travel, used when speed is exactly zero on flat track. */
  private dir: 1 | -1 = 1;

  // Air mode: a piece just left cannot catch the marble straight away.
  private ignorePiece: string | null = null;
  private ignoreUntil = 0;

  // Stuck detection: pieces visited so far, and when the last new one was reached.
  private readonly visited = new Set<string>();
  private lastProgressTick = 0;

  constructor(layout: Layout, options: SimOptions = {}) {
    this.radius = options.radius ?? Infinity;
    this.maxTicks = options.maxTicks ?? SIM_MAX_TICKS;
    this.board = new Board(layout, this.radius);
    this.hasTerrain = (layout.terrain?.length ?? 0) > 0;
    this.bells = layout.bells ?? [];
    this.melody = layout.melody ?? [];
    this.bells.forEach((b, i) => {
      const k = hexKey(b);
      const list = this.bellsByHex.get(k);
      if (list) list.push(i);
      else this.bellsByHex.set(k, [i]);
    });
    for (const p of layout.pieces) {
      const cp = compilePiece(p);
      this.pieces.set(p.id, cp);
      const k = hexKey(p);
      const list = this.byHex.get(k);
      if (list) list.push(cp);
      else this.byHex.set(k, [cp]);
      if (cp.goalCentre) this.goals.push(cp);
    }

    const start = layout.pieces.find((p) => p.type === 'start');
    const startPiece = start ? this.pieces.get(start.id) : undefined;
    const spawnIndex = startPiece ? startPiece.paths.findIndex((cp) => cp.def.a.kind === 'spawn') : -1;
    if (!startPiece || spawnIndex < 0) {
      this.end('miss', 'no-start');
    } else {
      this.mode = 'track';
      this.piece = startPiece;
      this.pathIndex = spawnIndex;
      this.s = 0;
      this.v = 0;
      this.placeOnTrack();
      this.noteVisit(startPiece);
      this.emit('enter-piece', startPiece);
    }
    this.trail.push({ ...this.pos });
    // The marble starts over the start hex; a bell there doesn't ring until it comes back.
    this.lastHexKey = this.bellsByHex.size > 0 ? hexKey(worldToHex(this.pos.x, this.pos.z)) : null;
  }

  get state(): MarbleState {
    const vel = this.mode === 'track' ? this.trackVelocity() : { ...this.vel };
    return {
      tick: this.tick,
      mode: this.mode,
      pos: { ...this.pos },
      vel,
      pieceId: this.mode === 'track' && this.piece ? this.piece.placement.id : null,
      pathIndex: this.mode === 'track' ? this.pathIndex : null,
    };
  }

  get outcome(): SimOutcome {
    return this.result;
  }

  get missReason(): MissReason | null {
    return this.miss;
  }

  /** Every event so far, in order. Read new ones by remembering how many you've seen. */
  get eventsSoFar(): readonly SimEvent[] {
    return this.events;
  }

  /** The marble centre for every tick so far, including tick 0. */
  get trailSoFar(): readonly Vec3[] {
    return this.trail;
  }

  /** Advance one tick. No-op once the outcome is not 'running'. */
  step(): void {
    if (this.result !== 'running') return;
    this.tick++;
    if (this.mode === 'track') this.stepTrack();
    else this.stepAir();
    if (this.result === 'running') this.ringBells();
    this.trail.push({ ...this.pos });
    if (this.result === 'running' && this.tick >= this.maxTicks) this.end('timeout', null);
  }

  // ---- track mode ----------------------------------------------------------

  private currentPath(): WorldPath {
    return this.piece!.paths[this.pathIndex]!.world;
  }

  private trackVelocity(): Vec3 {
    if (!this.piece) return { x: 0, y: 0, z: 0 };
    const t = sampleAt(this.currentPath(), this.s).tangent;
    return { x: t.x * this.v, y: t.y * this.v, z: t.z * this.v };
  }

  /** Put pos at the marble centre for the current (piece, path, s). */
  private placeOnTrack(): void {
    const path = this.currentPath();
    const sm = sampleAt(path, Math.min(Math.max(this.s, 0), path.length));
    this.pos.x = sm.point.x;
    this.pos.y = sm.point.y + MARBLE_RADIUS;
    this.pos.z = sm.point.z;
  }

  private stepTrack(): void {
    const path = this.currentPath();
    const slope = sampleAt(path, Math.min(Math.max(this.s, 0), path.length)).slope;

    let v: number;
    const powered = this.piece!.paths[this.pathIndex]!.def.powered;
    if (powered !== undefined) {
      // Lift / cannon feed: constant speed a -> b, whichever end the marble came in at.
      v = powered;
    } else {
      // Tangential gravity and drag (semi-implicit: speed first, then position).
      v = this.v + (-TUNING.G * slope - TUNING.FRICTION * this.v) * SIM_DT;
      // Cruise rule: flat track never lets the marble stall.
      if (Math.abs(slope) < TUNING.FLAT_SLOPE && Math.abs(v) < TUNING.CRUISE_SPEED) {
        v = sign(v, this.dir) * TUNING.CRUISE_SPEED;
      }
    }
    if (v !== 0) this.dir = sign(v, this.dir);
    this.v = v;
    this.s += v * SIM_DT;

    this.resolveEnds();
    if (this.result !== 'running' || this.mode !== 'track') return;
    this.placeOnTrack();
    this.checkStall();
  }

  /** Handle s running past either end of the path, possibly hopping across several pieces. */
  private resolveEnds(): void {
    for (let hops = 0; hops < 8; hops++) {
      const cp = this.piece!.paths[this.pathIndex]!;
      const len = cp.world.length;
      let atB: boolean;
      let over: number;
      if (this.s > len) {
        atB = true;
        over = this.s - len;
      } else if (this.s < 0) {
        atB = false;
        over = -this.s;
      } else {
        return;
      }
      const end = atB ? cp.def.b : cp.def.a;

      switch (end.kind) {
        case 'sink':
          this.s = len;
          this.placeOnTrack();
          this.end('goal', null, this.piece);
          return;
        case 'spawn':
        case 'catch':
          // Dead end: bounce back into the piece, losing half the speed.
          this.s = atB ? len : 0;
          this.v = (atB ? -1 : 1) * Math.abs(this.v) * TUNING.SPAWN_BOUNCE;
          this.dir = atB ? -1 : 1;
          return;
        case 'launch':
          this.launch(atB);
          return;
        case 'port':
          break;
        default: {
          const unreachable: never = end;
          return unreachable;
        }
      }

      const link = this.board.connection(this.piece!.placement.id, end.port);
      const next = link ? this.pieces.get(link.pieceId) : undefined;
      const nextIndex = link && next ? pathUsingPort(next, link.portIndex) : -1;
      if (!link || !next || nextIndex < 0) {
        this.takeOff(atB, over);
        return;
      }
      // Carry leftover distance and speed onto the connected piece, moving away from the seam.
      const nextPath = next.paths[nextIndex]!;
      const entersAtA = nextPath.def.a.kind === 'port' && nextPath.def.a.port === link.portIndex;
      const speed = Math.abs(this.v);
      this.piece = next;
      this.pathIndex = nextIndex;
      this.s = entersAtA ? over : nextPath.world.length - over;
      this.v = entersAtA ? speed : -speed;
      this.dir = entersAtA ? 1 : -1;
      this.noteVisit(next);
      this.emit('enter-piece', next);
    }
  }

  /** Leave the track through an unconnected port and fly. */
  private takeOff(atB: boolean, over: number): void {
    const path = this.currentPath();
    const sm = sampleAt(path, atB ? path.length : 0);
    const t = sm.tangent;
    this.vel.x = t.x * this.v;
    this.vel.y = t.y * this.v;
    this.vel.z = t.z * this.v;
    const d = Math.sign(this.v) * over;
    this.pos.x = sm.point.x + t.x * d;
    this.pos.y = sm.point.y + MARBLE_RADIUS + t.y * d;
    this.pos.z = sm.point.z + t.z * d;
    this.ignorePiece = this.piece!.placement.id;
    this.ignoreUntil = this.tick + TUNING.CATCH_IGNORE_TICKS;
    this.mode = 'air';
    this.emit('take-off', this.piece);
    this.piece = null;
  }

  /** Fire the marble into the air from a `launch` end (cannon). */
  private launch(atB: boolean): void {
    const piece = this.piece!;
    const path = piece.paths[this.pathIndex]!;
    const sm = sampleAt(path.world, atB ? path.world.length : 0);
    this.pos.x = sm.point.x;
    this.pos.y = sm.point.y + MARBLE_RADIUS;
    this.pos.z = sm.point.z;
    const l = path.def.launch;
    if (l) {
      const w = rotateVec(l, piece.placement.rot);
      this.vel.x = w.x;
      this.vel.y = w.y;
      this.vel.z = w.z;
    } else {
      // No launch vector: just carry on in the direction of travel.
      const d = atB ? 1 : -1;
      this.vel.x = sm.tangent.x * d * Math.abs(this.v);
      this.vel.y = sm.tangent.y * d * Math.abs(this.v);
      this.vel.z = sm.tangent.z * d * Math.abs(this.v);
    }
    this.ignorePiece = piece.placement.id;
    this.ignoreUntil = this.tick + TUNING.CATCH_IGNORE_TICKS;
    this.piece = null;
    this.mode = 'air';
    this.emit('launch', piece);
  }

  /** Record arriving on a piece; a never-seen piece counts as progress. */
  private noteVisit(piece: CompiledPiece): void {
    const id = piece.placement.id;
    if (this.visited.has(id)) return;
    this.visited.add(id);
    this.lastProgressTick = this.tick;
  }

  /** No new piece for a while: the marble is rocking back and forth somewhere. */
  private checkStall(): void {
    if (this.tick - this.lastProgressTick >= TUNING.STALL_TICKS) this.end('miss', 'rolled-back');
  }

  // ---- air mode ------------------------------------------------------------

  private stepAir(): void {
    this.prev.x = this.pos.x;
    this.prev.y = this.pos.y;
    this.prev.z = this.pos.z;
    ballisticStep(this.pos, this.vel, TUNING.G, SIM_DT);

    // 1. Goal cup (forgiving finish).
    for (const g of this.goals) {
      const c = g.goalCentre!;
      if (inGoalCup(this.pos, c, TUNING.GOAL_RADIUS, TUNING.GOAL_BELOW, TUNING.GOAL_ABOVE)) {
        this.end('goal', null, g);
        return;
      }
    }

    // 2. Catcher funnels, then landing on a nearby track.
    if (this.tryBounce()) return;
    if (this.tryCatchZone()) return;
    if (this.tryCatch()) return;

    // 3. Terrain, ground and board edge.
    const ground = this.hasTerrain ? this.terrainHit() : 'grass';
    if (ground === 'ended') return;
    if (ground === 'grass' && this.pos.y < MARBLE_RADIUS) {
      this.end('miss', 'fell-off');
      return;
    }
    if (hexDistance(worldToHex(this.pos.x, this.pos.z), { q: 0, r: 0 }) > this.radius + TUNING.BOARD_MARGIN) {
      this.end('miss', 'out-of-bounds');
    }
  }

  /**
   * Terrain under the marble. Returns 'ended' when the run ended, 'open' over water
   * or a gap (the generic ground rule must not apply), else 'grass'.
   * - water: splash below the surface (WATER_LEVEL + radius).
   * - void: no ground; the marble falls until VOID_DEPTH.
   * - rock: below top + radius is a collision. Entering the column from a
   *   different hex while the centre is below the top is a wall hit; anything
   *   else (came down from above, or skimmed the top edge) is a landing.
   */
  private terrainHit(): 'ended' | 'open' | 'grass' {
    const h = worldToHex(this.pos.x, this.pos.z);
    const t = this.board.terrainAt(h);
    if (!t) return 'grass';
    const y = this.pos.y;
    switch (t.kind) {
      case 'water':
        if (y < WATER_LEVEL + MARBLE_RADIUS) {
          this.end('miss', 'splash');
          return 'ended';
        }
        return 'open';
      case 'void':
        if (y < VOID_DEPTH) {
          this.end('miss', 'fell-off');
          return 'ended';
        }
        return 'open';
      case 'rock': {
        const top = Math.max(1, t.height ?? 1) * LEVEL_HEIGHT;
        if (y >= top + MARBLE_RADIUS) return 'open';
        const from = worldToHex(this.prev.x, this.prev.z);
        const side = from.q !== h.q || from.r !== h.r;
        this.end('miss', side && y < top ? 'hit-wall' : 'fell-off');
        return 'ended';
      }
      default: {
        const unreachable: never = t.kind;
        return unreachable;
      }
    }
  }

  /**
   * Trampolines. Same crossing test as the catcher funnel: the marble's centre
   * crosses the pad plane going down inside the pad radius. It is put on the pad
   * at the crossing point and thrown with the pad's launch velocity.
   */
  private tryBounce(): boolean {
    const prev = this.prev;
    const pos = this.pos;
    if (this.vel.y >= 0) return false;
    const h = worldToHex(pos.x, pos.z);
    for (let dq = -1; dq <= 1; dq++) {
      for (let dr = -1; dr <= 1; dr++) {
        if (dq + dr === 2 || dq + dr === -2) continue;
        const list = this.byHex.get(hexKey({ q: h.q + dq, r: h.r + dr }));
        if (!list) continue;
        for (const piece of list) {
          const b = piece.bounce;
          if (!b) continue;
          if (!(prev.y > b.planeY && pos.y <= b.planeY)) continue;
          const t = (prev.y - b.planeY) / (prev.y - pos.y);
          const x = prev.x + (pos.x - prev.x) * t;
          const z = prev.z + (pos.z - prev.z) * t;
          const dx = x - b.x;
          const dz = z - b.z;
          if (dx * dx + dz * dz > b.radius * b.radius) continue;
          this.pos.x = x;
          this.pos.y = b.planeY;
          this.pos.z = z;
          this.vel.x = b.launch.x;
          this.vel.y = b.launch.y;
          this.vel.z = b.launch.z;
          this.ignorePiece = piece.placement.id;
          this.ignoreUntil = this.tick + TUNING.CATCH_IGNORE_TICKS;
          this.noteVisit(piece);
          this.emit('bounce', piece);
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Catcher funnels. The marble is caught when its centre crosses the mouth
   * plane going down during this tick (segment test, so fast marbles can't
   * skip it) inside the mouth radius. Rising marbles never count.
   */
  private tryCatchZone(): boolean {
    const prev = this.prev;
    const pos = this.pos;
    if (this.vel.y >= 0) return false;
    const h = worldToHex(pos.x, pos.z);
    for (let dq = -1; dq <= 1; dq++) {
      for (let dr = -1; dr <= 1; dr++) {
        if (dq + dr === 2 || dq + dr === -2) continue;
        const list = this.byHex.get(hexKey({ q: h.q + dq, r: h.r + dr }));
        if (!list) continue;
        for (const piece of list) {
          const z = piece.zone;
          if (!z) continue;
          if (piece.placement.id === this.ignorePiece && this.tick < this.ignoreUntil) continue;
          if (!(prev.y > z.planeY && pos.y <= z.planeY)) continue;
          const t = (prev.y - z.planeY) / (prev.y - pos.y);
          const cx = prev.x + (pos.x - prev.x) * t - z.x;
          const cz = prev.z + (pos.z - prev.z) * t - z.z;
          if (cx * cx + cz * cz > z.radius * z.radius) continue;
          this.piece = piece;
          this.pathIndex = z.pathIndex;
          this.s = z.atA ? 0 : piece.paths[z.pathIndex]!.world.length;
          this.v = z.atA ? TUNING.CRUISE_SPEED : -TUNING.CRUISE_SPEED;
          this.dir = z.atA ? 1 : -1;
          this.mode = 'track';
          this.placeOnTrack();
          this.noteVisit(piece);
          this.emit('catch', piece);
          return true;
        }
      }
    }
    return false;
  }

  /** Snap onto the best path within reach among pieces on and next to the marble's hex. */
  private tryCatch(): boolean {
    const h = worldToHex(this.pos.x, this.pos.z);
    let best: { piece: CompiledPiece; index: number; s: number; v: number; dist: number } | null = null;
    for (let dq = -1; dq <= 1; dq++) {
      for (let dr = -1; dr <= 1; dr++) {
        if (dq + dr === 2 || dq + dr === -2) continue; // not a neighbour of a hex grid
        const list = this.byHex.get(hexKey({ q: h.q + dq, r: h.r + dr }));
        if (!list) continue;
        for (const piece of list) {
          if (piece.placement.id === this.ignorePiece && this.tick < this.ignoreUntil) continue;
          for (let i = 0; i < piece.paths.length; i++) {
            const cp = piece.paths[i]!;
            if (cp.def.a.kind === 'sink' || cp.def.b.kind === 'sink') continue; // goal handled by cup test
            // Catcher paths are entered only through the funnel (tryCatchZone): the whole
            // path is skipped here, including its short outgoing ramp. Simple and predictable.
            if (cp.def.a.kind === 'catch' || cp.def.b.kind === 'catch') continue;
            const hit = catchOnPath(cp.world, this.pos, this.vel, MARBLE_RADIUS, {
              radius: TUNING.CATCH_RADIUS,
              below: TUNING.CATCH_BELOW,
            });
            if (hit && (!best || hit.dist < best.dist)) {
              const v = this.vel.x * hit.tangent.x + this.vel.y * hit.tangent.y + this.vel.z * hit.tangent.z;
              best = { piece, index: i, s: hit.s, v, dist: hit.dist };
            }
          }
        }
      }
    }
    if (!best) return false;
    this.piece = best.piece;
    this.pathIndex = best.index;
    this.s = best.s;
    this.v = best.v;
    this.dir = sign(best.v, this.dir);
    this.mode = 'track';
    this.placeOnTrack();
    this.noteVisit(best.piece);
    this.emit('land', best.piece);
    return true;
  }

  // ---- ending --------------------------------------------------------------

  /** Ring every bell over the hex the marble just moved into. */
  private ringBells(): void {
    if (this.bellsByHex.size === 0) return;
    const k = hexKey(worldToHex(this.pos.x, this.pos.z));
    if (k === this.lastHexKey) return;
    this.lastHexKey = k;
    const list = this.bellsByHex.get(k);
    if (!list) return;
    for (const index of list) {
      if (this.melodyPos < this.melody.length && this.melody[this.melodyPos] === index) this.melodyPos++;
      this.emit('bell', null, { index, note: this.bells[index]!.note });
    }
  }

  private end(outcome: Exclude<SimOutcome, 'running'>, reason: MissReason | null, piece: CompiledPiece | null = null): void {
    if (outcome === 'goal') {
      // A bell over the goal hex rings as the marble arrives, before the tune is judged.
      this.ringBells();
      if (this.melodyPos < this.melody.length) {
        outcome = 'miss';
        reason = 'melody';
      }
    }
    this.result = outcome;
    this.miss = reason;
    this.mode = 'done';
    const kind = endEventKind(outcome, reason);
    if (kind) this.emit(kind, piece);
  }

  /** Record an event at the current tick and marble position. */
  private emit(kind: SimEventKind, piece: CompiledPiece | null, bell?: { index: number; note: number }): void {
    const speed =
      this.mode === 'track' ? Math.abs(this.v) : Math.hypot(this.vel.x, this.vel.y, this.vel.z);
    this.events.push({
      tick: this.tick,
      kind,
      pieceId: piece ? piece.placement.id : null,
      pieceType: piece ? piece.placement.type : null,
      pos: { x: this.pos.x, y: this.pos.y, z: this.pos.z },
      speed,
      ...(bell ? { bell } : {}),
    });
  }
}

/** The event that ends a run, if the ending has one (a missing start has none). */
function endEventKind(outcome: Exclude<SimOutcome, 'running'>, reason: MissReason | null): SimEventKind | null {
  if (outcome === 'goal') return 'goal';
  if (outcome === 'timeout') return 'timeout';
  switch (reason) {
    case 'splash':
      return 'splash';
    case 'hit-wall':
      return 'hit-wall';
    case 'melody':
      return 'wrong-tune';
    case 'rolled-back':
      return 'stuck';
    case 'fell-off':
    case 'out-of-bounds':
      return 'fell';
    case 'no-start':
    case null:
      return null;
  }
}

/** Run to the end, headless. Pure: same layout → same result, bit for bit. */
export function simulate(layout: Layout, options: SimOptions = {}): SimResult {
  const sim = new Simulation(layout, options);
  while (sim.outcome === 'running') sim.step();
  const outcome = sim.outcome as Exclude<SimOutcome, 'running'>;
  return {
    outcome,
    missReason: sim.missReason,
    ticks: sim.state.tick,
    trail: [...sim.trailSoFar],
    events: [...sim.eventsSoFar],
    final: sim.state,
  };
}
