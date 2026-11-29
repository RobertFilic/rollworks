/**
 * Board: an index over a Layout. Answers "what occupies this cell", "can this
 * piece go here" and "what does this port connect to". Shared by the builder
 * (placement rules) and the simulation (seams between pieces).
 */
import { LEVEL_HEIGHT } from '../core/constants';
import { hexDistance, hexKey, localToWorld, neighbor, opposite, rotateSide, sideMidpoint } from '../core/hex';
import type { Hex, Layout, PieceDef, Placement, PortDef, Side, TerrainTile, Vec3 } from '../core/types';
import { pieceDef } from './pieces';

/** Highest base level a piece may sit on. */
export const MAX_LEVEL = 6;

/** A port resolved into world terms. */
export interface WorldPort {
  pieceId: string;
  portIndex: number;
  /** World side the port faces. */
  side: Side;
  /** Absolute level of the port. */
  level: number;
  /** World position of the edge midpoint at track height. */
  pos: Vec3;
}

export type PlacementProblem =
  | 'overlap'
  | 'out-of-bounds'
  | 'too-high'
  | 'below-ground'
  | 'duplicate-id'
  /** On water or a gap, or sunk into a hill. */
  | 'terrain';

const cellKey = (q: number, r: number, level: number) => `${q},${r},${level}`;
const portKey = (q: number, r: number, level: number, side: Side) => `${q},${r},${level},${side}`;

export class Board {
  readonly pieces: readonly Placement[];
  private readonly byId = new Map<string, Placement>();
  private readonly cells = new Map<string, string>();
  private readonly ports = new Map<string, WorldPort>();
  private readonly terrain = new Map<string, TerrainTile>();

  /** @param radius board size; pieces outside it are reported by `problems`. */
  constructor(
    layout: Layout,
    readonly radius: number = Infinity,
  ) {
    this.pieces = layout.pieces;
    for (const t of layout.terrain ?? []) this.terrain.set(hexKey(t), t);
    for (const p of layout.pieces) {
      this.byId.set(p.id, p);
      const def = pieceDef(p.type);
      for (let l = p.level; l < p.level + def.height; l++) {
        const k = cellKey(p.q, p.r, l);
        // First piece wins; overlaps are reported by problems().
        if (!this.cells.has(k)) this.cells.set(k, p.id);
      }
      for (const wp of worldPorts(p, def)) {
        const k = portKey(p.q, p.r, wp.level, wp.side);
        if (!this.ports.has(k)) this.ports.set(k, wp);
      }
    }
  }

  get(id: string): Placement | undefined {
    return this.byId.get(id);
  }

  /** Special ground on a hex, if any. */
  terrainAt(h: Hex): TerrainTile | undefined {
    return this.terrain.get(hexKey(h));
  }

  /** Lowest level a piece may sit at on this hex: a hill's height, 0 on grass, null on water or a gap. */
  groundLevel(h: Hex): number | null {
    const t = this.terrain.get(hexKey(h));
    if (!t) return 0;
    if (t.kind === 'rock') return Math.max(1, t.height ?? 1);
    return null;
  }

  /** The piece occupying a cell, if any. */
  at(h: Hex, level: number): Placement | undefined {
    const id = this.cells.get(cellKey(h.q, h.r, level));
    return id === undefined ? undefined : this.byId.get(id);
  }

  /** The topmost piece on a hex, if any. */
  top(h: Hex): Placement | undefined {
    let best: Placement | undefined;
    for (const p of this.pieces) {
      if (p.q === h.q && p.r === h.r && (!best || p.level > best.level)) best = p;
    }
    return best;
  }

  /** Lowest free level on a hex at or above `from` that fits a piece of `height`. */
  firstFreeLevel(h: Hex, height: number, from = 0): number {
    const ground = this.groundLevel(h);
    if (ground === null) return -1;
    for (let level = Math.max(from, ground); level <= MAX_LEVEL; level++) {
      let free = true;
      for (let l = level; l < level + height; l++) {
        if (this.cells.has(cellKey(h.q, h.r, l))) {
          free = false;
          break;
        }
      }
      if (free) return level;
    }
    return -1;
  }

  /** Why `candidate` can't be added to this board (ignoring a piece with the same id, so moves work). */
  canPlace(candidate: Placement): PlacementProblem | null {
    if (hexDistance(candidate, { q: 0, r: 0 }) > this.radius) return 'out-of-bounds';
    if (candidate.level < 0) return 'below-ground';
    if (candidate.level > MAX_LEVEL) return 'too-high';
    const ground = this.groundLevel(candidate);
    if (ground === null || candidate.level < ground) return 'terrain';
    const def = pieceDef(candidate.type);
    for (let l = candidate.level; l < candidate.level + def.height; l++) {
      const id = this.cells.get(cellKey(candidate.q, candidate.r, l));
      if (id !== undefined && id !== candidate.id) return 'overlap';
    }
    return null;
  }

  /** Every problem in the layout, by piece id. Empty when the layout is valid. */
  problems(): Map<string, PlacementProblem> {
    const out = new Map<string, PlacementProblem>();
    const seen = new Set<string>();
    for (const p of this.pieces) {
      if (seen.has(p.id)) {
        out.set(p.id, 'duplicate-id');
        continue;
      }
      seen.add(p.id);
      const def = pieceDef(p.type);
      let problem: PlacementProblem | null = null;
      if (hexDistance(p, { q: 0, r: 0 }) > this.radius) problem = 'out-of-bounds';
      else if (p.level < 0) problem = 'below-ground';
      else if (p.level > MAX_LEVEL) problem = 'too-high';
      else if (this.groundLevel(p) === null || p.level < (this.groundLevel(p) ?? 0)) problem = 'terrain';
      else {
        for (let l = p.level; l < p.level + def.height; l++) {
          if (this.cells.get(cellKey(p.q, p.r, l)) !== p.id) problem = 'overlap';
        }
      }
      if (problem) out.set(p.id, problem);
    }
    return out;
  }

  /** The port on a neighbouring piece that meets this one, if any. */
  connection(pieceId: string, portIndex: number): WorldPort | null {
    const p = this.byId.get(pieceId);
    if (!p) return null;
    const def = pieceDef(p.type);
    const local = def.ports[portIndex];
    if (!local) return null;
    const side = rotateSide(local.side, p.rot);
    const n = neighbor(p, side);
    return this.ports.get(portKey(n.q, n.r, p.level + local.level, opposite(side))) ?? null;
  }

  /** All ports of a placed piece in world terms. */
  worldPorts(pieceId: string): WorldPort[] {
    const p = this.byId.get(pieceId);
    return p ? worldPorts(p, pieceDef(p.type)) : [];
  }

  /** Ports with nothing attached: where a run can fall off. Useful for hints. */
  openPorts(): WorldPort[] {
    const out: WorldPort[] = [];
    for (const p of this.pieces) {
      for (const wp of worldPorts(p, pieceDef(p.type))) {
        if (!this.connection(p.id, wp.portIndex)) out.push(wp);
      }
    }
    return out;
  }
}

function worldPorts(p: Placement, def: PieceDef): WorldPort[] {
  return def.ports.map((port: PortDef, portIndex) => {
    const side = rotateSide(port.side, p.rot);
    const path = def.paths.find(
      (pd) =>
        (pd.a.kind === 'port' && pd.a.port === portIndex) || (pd.b.kind === 'port' && pd.b.port === portIndex),
    );
    // Use the path's actual end point so world ports match the track exactly.
    let local: Vec3 = { ...sideMidpoint(port.side), y: port.level * LEVEL_HEIGHT };
    if (path) {
      local = path.a.kind === 'port' && path.a.port === portIndex ? path.points[0]! : path.points[path.points.length - 1]!;
    }
    return {
      pieceId: p.id,
      portIndex,
      side,
      level: p.level + port.level,
      pos: localToWorld(local, p, p.level, p.rot),
    };
  });
}
