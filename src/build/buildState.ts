/**
 * Pure building state: what is on the board, which tool is selected, and the
 * rules for adding / removing / rotating. No three.js, no DOM: testable in node.
 */
import { toRot } from '../core/hex';
import type { Bell, Hex, Layout, Placement, Rot, TerrainTile, TrayPieceType } from '../core/types';
import { Board, type PlacementProblem } from '../track/board';
import { pieceDef, TRAY_PIECES } from '../track/pieces';

/** The level-independent part of a board: its size and the pieces that can't be moved. */
export interface BoardSetup {
  radius: number;
  fixed: readonly Placement[];
  /** Pieces the player may place. undefined = unlimited (Free build). */
  tray?: Readonly<Partial<Record<TrayPieceType, number>>>;
  /** Water, gaps and hills. Optional; world 1 has none. */
  terrain?: readonly TerrainTile[];
  /** Bells over hexes and the tune to ring (melody levels). */
  bells?: readonly Bell[];
  melody?: readonly number[];
}

/** What the player has selected: a tray piece to place, or the eraser. */
export type Tool = TrayPieceType | 'erase';

export type PreviewProblem = PlacementProblem | 'fixed' | 'no-room' | 'no-tray';

/** Where a tapped hex would put the selected piece. */
export interface Preview {
  placement: Placement;
  /** null = it can be placed. */
  problem: PreviewProblem | null;
}

export class BuildState {
  readonly radius: number;
  private readonly fixedPieces: readonly Placement[];
  /** Special ground; never changes while the board is open. */
  readonly terrain: readonly TerrainTile[];
  readonly bells: readonly Bell[];
  readonly melody: readonly number[];
  private placedPieces: Placement[] = [];
  private counter = 1;
  private cachedBoard: Board | null = null;
  private listeners: Array<() => void> = [];

  tool: Tool = 'straight';
  rotation: Rot = 0;
  /** The piece the player placed most recently; Turn rotates it in place. */
  activeId: string | null = null;

  /** Tray limits; undefined = unlimited. */
  readonly trayLimit: Readonly<Partial<Record<TrayPieceType, number>>> | undefined;

  constructor(setup: BoardSetup) {
    this.radius = setup.radius;
    this.fixedPieces = setup.fixed;
    this.terrain = setup.terrain ?? [];
    this.bells = setup.bells ?? [];
    this.melody = setup.melody ?? [];
    this.trayLimit = setup.tray;
    // Start with a piece the level actually offers.
    const first = TRAY_PIECES.find((t) => this.inTray(t));
    if (first) this.tool = first;
  }

  /** How many pieces of `type` the player has placed. */
  placedCount(type?: TrayPieceType): number {
    if (type === undefined) return this.placedPieces.length;
    let n = 0;
    for (const p of this.placedPieces) if (p.type === type) n++;
    return n;
  }

  /** Pieces of `type` still in the tray; Infinity when the tray is unlimited. */
  remaining(type: TrayPieceType): number {
    if (!this.trayLimit) return Infinity;
    return Math.max((this.trayLimit[type] ?? 0) - this.placedCount(type), 0);
  }

  /** True when the tray offers this type at all (always, when unlimited). */
  inTray(type: TrayPieceType): boolean {
    return !this.trayLimit || (this.trayLimit[type] ?? 0) > 0;
  }

  /** Pieces the player placed. */
  get placed(): readonly Placement[] {
    return this.placedPieces;
  }

  get fixed(): readonly Placement[] {
    return this.fixedPieces;
  }

  /** Everything on the board, fixed pieces first. */
  get all(): readonly Placement[] {
    return [...this.fixedPieces, ...this.placedPieces];
  }

  /** The layout handed to the simulation. */
  toLayout(): Layout {
    return { pieces: this.all, terrain: this.terrain, bells: this.bells, melody: this.melody };
  }

  board(): Board {
    this.cachedBoard ??= new Board(this.toLayout(), this.radius);
    return this.cachedBoard;
  }

  onChange(fn: () => void): void {
    this.listeners.push(fn);
  }

  private changed(): void {
    this.cachedBoard = null;
    for (const fn of this.listeners) fn();
  }

  private nextId(): string {
    let id = `p${this.counter++}`;
    while (this.placedPieces.some((p) => p.id === id) || this.fixedPieces.some((p) => p.id === id)) {
      id = `p${this.counter++}`;
    }
    return id;
  }

  setTool(tool: Tool): void {
    this.tool = tool;
    if (tool === 'erase') this.activeId = null;
    this.changed();
  }

  /** The active piece, if it is still on the board. */
  get active(): Placement | null {
    return this.activeId ? (this.placedPieces.find((p) => p.id === this.activeId) ?? null) : null;
  }

  /** Stop treating any piece as active (e.g. when Play starts). */
  deactivate(): void {
    if (this.activeId === null) return;
    this.activeId = null;
    this.changed();
  }

  /**
   * Turn by one 60° step (+1 clockwise from above, -1 back). Turns the active
   * piece in place when there is one, and sets the rotation for the next piece.
   */
  rotate(step: 1 | -1 = 1): Rot {
    const act = this.active;
    if (act) {
      const turned: Placement = { ...act, rot: toRot(act.rot + step) };
      const others = this.all.filter((p) => p.id !== act.id);
      if (new Board({ pieces: others, terrain: this.terrain }, this.radius).canPlace(turned) === null) {
        this.placedPieces = this.placedPieces.map((p) => (p === act ? turned : p));
        this.rotation = turned.rot;
        this.changed();
        return this.rotation;
      }
    }
    this.rotation = toRot(this.rotation + step);
    this.changed();
    return this.rotation;
  }

  /**
   * True when a start or goal sits on this hex: nothing may go there. Fixed
   * track pieces don't block: pieces may stack on them (they just can't be
   * erased or turned, since only placed pieces are ever erased or turned).
   */
  isFixedHex(h: Hex): boolean {
    return this.fixedPieces.some((p) => p.q === h.q && p.r === h.r && (p.type === 'start' || p.type === 'goal'));
  }

  /** What placing the selected piece on `h` would do. null when the eraser is selected. */
  preview(h: Hex): Preview | null {
    if (this.tool === 'erase') return null;
    const type = this.tool;
    const height = pieceDef(type).height;
    const board = this.board();
    const level = board.firstFreeLevel(h, height);
    const placement: Placement = {
      id: '__preview',
      type,
      q: h.q,
      r: h.r,
      level: Math.max(level, 0),
      rot: this.rotation,
    };
    let problem: PreviewProblem | null;
    if (this.isFixedHex(h)) problem = 'fixed';
    else if (level < 0) problem = 'no-room';
    else problem = board.canPlace(placement);
    if (problem === null && this.remaining(type) <= 0) problem = 'no-tray';
    return { placement, problem };
  }

  /** Place the selected piece on `h`. Returns it, or null if it can't go there. */
  place(h: Hex): Placement | null {
    const pv = this.preview(h);
    if (!pv || pv.problem) return null;
    const placement: Placement = { ...pv.placement, id: this.nextId() };
    this.placedPieces = [...this.placedPieces, placement];
    this.activeId = placement.id;
    this.changed();
    return placement;
  }

  /** The topmost piece (fixed or placed) on `h`. */
  topPieceAt(h: Hex): Placement | null {
    let best: Placement | null = null;
    for (const p of this.all) {
      if (p.q === h.q && p.r === h.r && (!best || p.level >= best.level)) best = p;
    }
    return best;
  }

  /** Remove the topmost player-placed piece on `h`. Fixed pieces stay. */
  eraseAt(h: Hex): Placement | null {
    let best: Placement | null = null;
    for (const p of this.placedPieces) {
      if (p.q === h.q && p.r === h.r && (!best || p.level > best.level)) best = p;
    }
    if (!best) return null;
    const gone = best;
    this.placedPieces = this.placedPieces.filter((p) => p !== gone);
    if (this.activeId === gone.id) this.activeId = null;
    this.changed();
    return gone;
  }

  /** Apply the selected tool to a hex: place or erase. Returns true if the board changed. */
  tap(h: Hex): boolean {
    if (this.tool !== 'erase') {
      const act = this.active;
      if (act && this.topPieceAt(h)?.id === act.id) {
        const before = act.rot;
        this.rotate(1);
        return this.active?.rot !== before;
      }
    }
    return this.tool === 'erase' ? this.eraseAt(h) !== null : this.place(h) !== null;
  }

  /** Remove every player-placed piece. */
  clear(): void {
    if (this.placedPieces.length === 0) {
      this.deactivate();
      return;
    }
    this.placedPieces = [];
    this.activeId = null;
    this.changed();
  }
}
