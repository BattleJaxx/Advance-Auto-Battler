import { movementOf, type Movement, type PieceStats, type PieceType, type Side } from './pieces';
import { DEFAULT_LEADERS, LEADERS, statsFor, type BattleView, type LeaderHooks, type Leaders } from './leaders';

export const BOARD_SIZE = 8;
/** Rows each side may deploy into during setup. Row 0 is the top (black's back rank). */
export const DEPLOY_ROWS: Record<Side, number[]> = {
  black: [0, 1, 2],
  white: [5, 6, 7],
};

export interface Placement {
  type: PieceType;
  side: Side;
  x: number;
  y: number;
}

export interface Unit extends Placement {
  id: number;
  hp: number;
  maxHp: number;
  /** How this unit moves and strikes. */
  move: Movement;
  /** The piece whose loss loses the game. Starts as the king; a leader may pass it on. */
  royal: boolean;
}

export type BattleEvent =
  | { kind: 'round'; round: number }
  | { kind: 'move'; id: number; fromX: number; fromY: number; x: number; y: number }
  | { kind: 'attack'; id: number; targetId: number; damage: number; targetHp: number; vengeance?: boolean }
  | { kind: 'death'; id: number }
  | { kind: 'promote'; id: number; to: PieceType }
  | { kind: 'succession'; id: number }
  | { kind: 'end'; winner: Side | 'draw'; reason: string };

export interface BattleResult {
  winner: Side | 'draw';
  reason: string;
  rounds: number;
  events: BattleEvent[];
  initial: Unit[];
  leaders: Leaders;
}

export const MAX_ROUNDS = 80;
/** Rounds without any damage before the battle is adjudicated. */
export const STALL_ROUNDS = 12;

const forward = (side: Side) => (side === 'white' ? -1 : 1);
const farRank = (side: Side) => (side === 'white' ? 0 : BOARD_SIZE - 1);
const inBounds = (x: number, y: number) => x >= 0 && y >= 0 && x < BOARD_SIZE && y < BOARD_SIZE;
const enemyOf = (side: Side): Side => (side === 'white' ? 'black' : 'white');

const ORTHO: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAG: [number, number][] = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ALL8 = [...ORTHO, ...DIAG];
const KNIGHT: [number, number][] = [
  [1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1],
];

function slideDirs(type: Movement): [number, number][] | null {
  if (type === 'queen') return ALL8;
  if (type === 'rook' || type === 'cannon') return ORTHO;
  if (type === 'bishop') return DIAG;
  return null;
}

class Board {
  private grid: (Unit | null)[] = new Array(BOARD_SIZE * BOARD_SIZE).fill(null);
  constructor(units: Unit[]) {
    for (const u of units) this.set(u.x, u.y, u);
  }
  at(x: number, y: number): Unit | null {
    return this.grid[y * BOARD_SIZE + x];
  }
  set(x: number, y: number, u: Unit | null) {
    this.grid[y * BOARD_SIZE + x] = u;
  }
}

/** Squares a unit standing at (x, y) could strike, given current blockers. */
function attackSquares(board: Board, u: Unit, x: number, y: number): [number, number][] {
  const out: [number, number][] = [];
  const dirs = slideDirs(u.move);
  if (dirs) {
    // A cannon's shot carries over the first piece in line to the next one too.
    const reach = u.move === 'cannon' ? 2 : 1;
    for (const [dx, dy] of dirs) {
      let cx = x + dx, cy = y + dy;
      let found = 0;
      while (inBounds(cx, cy) && found < reach) {
        const occ = board.at(cx, cy);
        if (occ && occ !== u) {
          out.push([cx, cy]);
          found++;
        }
        cx += dx;
        cy += dy;
      }
    }
    return out;
  }
  const offsets =
    u.move === 'knight' ? KNIGHT
    : u.move === 'king' ? ALL8
    : [[-1, forward(u.side)], [1, forward(u.side)]] as [number, number][];
  for (const [dx, dy] of offsets) {
    if (inBounds(x + dx, y + dy)) out.push([x + dx, y + dy]);
  }
  return out;
}

function enemiesInReach(board: Board, u: Unit, x: number, y: number): Unit[] {
  const res: Unit[] = [];
  for (const [ax, ay] of attackSquares(board, u, x, y)) {
    const t = board.at(ax, ay);
    if (t && t.side !== u.side) res.push(t);
  }
  return res;
}

function moveSquares(board: Board, u: Unit, alliesLeft: number): [number, number][] {
  const out: [number, number][] = [];
  const dirs = slideDirs(u.move);
  if (dirs) {
    for (const [dx, dy] of dirs) {
      let cx = u.x + dx, cy = u.y + dy;
      while (inBounds(cx, cy) && !board.at(cx, cy)) {
        out.push([cx, cy]);
        cx += dx;
        cy += dy;
      }
    }
    return out;
  }
  if (u.move === 'pawn') {
    const ny = u.y + forward(u.side);
    if (inBounds(u.x, ny) && !board.at(u.x, ny)) out.push([u.x, ny]);
    return out;
  }
  // The king stands guard while it has an army; once alone it fights its way out.
  if (u.move === 'king' && alliesLeft > 0) return out;
  const offsets = u.move === 'knight' ? KNIGHT : ALL8;
  for (const [dx, dy] of offsets) {
    const nx = u.x + dx, ny = u.y + dy;
    if (inBounds(nx, ny) && !board.at(nx, ny)) out.push([nx, ny]);
  }
  return out;
}

const chebyshev = (ax: number, ay: number, bx: number, by: number) =>
  Math.max(Math.abs(ax - bx), Math.abs(ay - by));

/** Runs fn with u pretending to stand on (x, y), then puts the board back. */
function standingAt<T>(board: Board, u: Unit, x: number, y: number, fn: () => T): T {
  const prev = board.at(u.x, u.y);
  board.set(u.x, u.y, null);
  const occupant = board.at(x, y);
  board.set(x, y, u);
  const [ox, oy] = [u.x, u.y];
  u.x = x;
  u.y = y;
  try {
    return fn();
  } finally {
    u.x = ox;
    u.y = oy;
    board.set(x, y, occupant);
    board.set(ox, oy, prev);
  }
}

/** How many enemies could strike u if it stood on (x, y). */
function threatsOn(board: Board, u: Unit, x: number, y: number, enemies: Unit[]): number {
  return standingAt(board, u, x, y, () =>
    enemies.filter((e) => attackSquares(board, e, e.x, e.y).some(([ax, ay]) => ax === x && ay === y)).length,
  );
}

/** Hit and run: step to the adjacent square fewest enemies can strike, preferring to fall back. */
function retreat(board: Board, u: Unit, enemies: Unit[], events: BattleEvent[], ctx: Ctx) {
  let best: [number, number] | null = null;
  let bestScore = threatsOn(board, u, u.x, u.y, enemies) * 10;
  for (const [dx, dy] of ALL8) {
    const nx = u.x + dx, ny = u.y + dy;
    if (!inBounds(nx, ny) || board.at(nx, ny)) continue;
    // Falling back toward home breaks ties; lateral beats advancing.
    const s = threatsOn(board, u, nx, ny, enemies) * 10 + dy * forward(u.side) - 0.5;
    if (s < bestScore) {
      bestScore = s;
      best = [nx, ny];
    }
  }
  if (best) moveUnit(board, u, best[0], best[1], events, ctx);
}

/**
 * How attractive standing on (x, y) is for unit u. Lower is better.
 * Prefers squares that threaten the enemy king, then any enemy, then closeness.
 */
function squareScore(board: Board, u: Unit, x: number, y: number, enemies: Unit[], ctx: Ctx): number {
  // Temporarily pretend u stands at (x, y) so slider lines are computed correctly.
  const prev = board.at(u.x, u.y);
  board.set(u.x, u.y, null);
  const occupant = board.at(x, y);
  board.set(x, y, u);
  const threatened = enemiesInReach(board, u, x, y);
  board.set(x, y, occupant);
  board.set(u.x, u.y, prev);

  let score = 0;
  if (threatened.some((t) => t.royal)) score -= 100;
  if (threatened.length > 0) score -= 20;
  let nearest = Infinity;
  for (const e of enemies) {
    const d = chebyshev(x, y, e.x, e.y) + (e.royal ? -0.5 : 0);
    if (d < nearest) nearest = d;
  }
  score += nearest;
  const bias = ctx.hooks(u.side).moveBias;
  if (bias) score += bias(u, x, y, threatened, ctx.view(u.side));
  return score;
}

/** Per-battle access to each side's leader: stats, hooks and passive memory. */
interface Ctx {
  stats(u: Unit): PieceStats;
  hooks(side: Side): LeaderHooks;
  view(side: Side): BattleView;
}

function makeCtx(leaders: Leaders, units: Unit[]): Ctx {
  const memory: Record<Side, Record<string, unknown>> = { white: {}, black: {} };
  const views: Record<Side, BattleView> = {
    white: { units, memory: memory.white },
    black: { units, memory: memory.black },
  };
  return {
    stats: (u) => statsFor(leaders[u.side], u.type),
    hooks: (side) => LEADERS[leaders[side]].hooks,
    view: (side) => views[side],
  };
}

function pickTarget(u: Unit, targets: Unit[], attack: number, ctx: Ctx): Unit {
  const priority = ctx.hooks(u.side).targetPriority;
  const value = (t: Unit) =>
    (t.royal ? 1000 : 0) +
    (t.hp <= attack ? 100 : 0) +
    ctx.stats(t).cost * 5 -
    t.hp +
    (priority ? priority(u, t, ctx.view(u.side)) : 0);
  return [...targets].sort((a, b) => value(b) - value(a) || a.id - b.id)[0];
}

function armyValue(units: Unit[], side: Side, ctx: Ctx): number {
  return units
    .filter((u) => u.side === side && u.hp > 0)
    .reduce((s, u) => s + (ctx.stats(u).cost + 1) * (u.hp / u.maxHp), 0);
}

export function createUnits(placements: Placement[], leaders: Leaders = DEFAULT_LEADERS): Unit[] {
  return placements.map((p, i) => {
    const stats = statsFor(leaders[p.side], p.type);
    return { ...p, id: i + 1, hp: stats.hp, maxHp: stats.hp, move: movementOf(stats, p.type), royal: p.type === 'king' };
  });
}

/** Runs a full deterministic battle and returns every event for playback. */
export function simulate(placements: Placement[], leaders: Leaders = DEFAULT_LEADERS): BattleResult {
  const units = createUnits(placements, leaders);
  const initial = units.map((u) => ({ ...u }));
  const board = new Board(units);
  const events: BattleEvent[] = [];
  const alive = () => units.filter((u) => u.hp > 0);
  const ctx = makeCtx(leaders, units);
  const done = (winner: Side | 'draw', reason: string, rounds: number): BattleResult => {
    events.push({ kind: 'end', winner, reason });
    return { winner, reason, rounds, events, initial, leaders };
  };

  for (const side of ['white', 'black'] as Side[]) {
    if (!units.some((u) => u.side === side && u.royal)) return done(enemyOf(side), `${side} fielded no king`, 0);
  }

  let roundsSinceDamage = 0;
  for (let round = 1; round <= MAX_ROUNDS; round++) {
    events.push({ kind: 'round', round });
    const firstSide: Side = round % 2 === 1 ? 'white' : 'black';
    const order = interleave(alive(), firstSide, ctx);
    let damageThisRound = false;

    for (const u of order) {
      if (u.hp <= 0) continue;
      const enemies = alive().filter((e) => e.side !== u.side);
      const allies = alive().filter((a) => a.side === u.side && a !== u);
      const atk = ctx.stats(u).attack;

      const inReach = enemiesInReach(board, u, u.x, u.y);
      if (inReach.length > 0) {
        const target = pickTarget(u, inReach, atk, ctx);
        const vengeance = ctx.hooks(u.side).isVengeance?.(u, target, ctx.view(u.side)) || undefined;
        target.hp = Math.max(0, target.hp - atk);
        damageThisRound = true;
        events.push({ kind: 'attack', id: u.id, targetId: target.id, damage: atk, targetHp: target.hp, vengeance });
        ctx.hooks(target.side).onAllyAttacked?.(target, u, ctx.view(target.side));
        if (target.hp === 0) {
          board.set(target.x, target.y, null);
          events.push({ kind: 'death', id: target.id });
          if (target.royal) {
            target.royal = false;
            const heir = ctx.hooks(target.side).onRoyalFall?.(target, ctx.view(target.side)) ?? null;
            if (!heir) {
              const winner = u.side;
              return done(winner, `${winner === 'white' ? 'White' : 'Black'} captured the enemy ${ctx.stats(target).name.toLowerCase()}`, round);
            }
            heir.royal = true;
            events.push({ kind: 'succession', id: heir.id });
          }
          // Chess-style capture: the attacker steps into the vacated square.
          moveUnit(board, u, target.x, target.y, events, ctx);
        } else if (ctx.stats(u).retreats) {
          retreat(board, u, alive().filter((e) => e.side !== u.side), events, ctx);
        }
        continue;
      }

      const candidates = moveSquares(board, u, allies.length);
      if (candidates.length === 0) continue;
      const here = squareScore(board, u, u.x, u.y, enemies, ctx);
      let best: [number, number] | null = null;
      let bestScore = u.move === 'pawn' ? Infinity : here;
      for (const [cx, cy] of candidates) {
        const s = squareScore(board, u, cx, cy, enemies, ctx);
        if (s < bestScore) {
          bestScore = s;
          best = [cx, cy];
        }
      }
      if (best) moveUnit(board, u, best[0], best[1], events, ctx);
    }

    roundsSinceDamage = damageThisRound ? 0 : roundsSinceDamage + 1;
    if (roundsSinceDamage >= STALL_ROUNDS) break;
  }

  const w = armyValue(units, 'white', ctx);
  const b = armyValue(units, 'black', ctx);
  const winner: Side | 'draw' = Math.abs(w - b) < 0.01 ? 'draw' : w > b ? 'white' : 'black';
  const reason =
    winner === 'draw' ? 'Stalemate: armies were evenly matched' : `Stalemate: ${winner} had the stronger remaining army`;
  return done(winner, reason, events.filter((e) => e.kind === 'round').length);
}

function moveUnit(board: Board, u: Unit, x: number, y: number, events: BattleEvent[], ctx: Ctx) {
  board.set(u.x, u.y, null);
  events.push({ kind: 'move', id: u.id, fromX: u.x, fromY: u.y, x, y });
  u.x = x;
  u.y = y;
  board.set(x, y, u);
  if (u.type === 'pawn' && y === farRank(u.side)) {
    u.type = 'queen';
    u.move = 'queen';
    u.maxHp = ctx.stats(u).hp;
    u.hp = u.maxHp;
    events.push({ kind: 'promote', id: u.id, to: 'queen' });
  }
}

/** Orders units by initiative; within a tier the sides alternate, starting with firstSide. */
function interleave(units: Unit[], firstSide: Side, ctx: Ctx): Unit[] {
  const tiers = new Map<number, Unit[]>();
  for (const u of units) {
    const ini = ctx.stats(u).initiative;
    if (!tiers.has(ini)) tiers.set(ini, []);
    tiers.get(ini)!.push(u);
  }
  const out: Unit[] = [];
  for (const ini of [...tiers.keys()].sort((a, b) => a - b)) {
    // Units closest to the enemy act first so the front line doesn't block the back.
    const progress = (u: Unit) => (u.side === 'white' ? u.y : BOARD_SIZE - 1 - u.y);
    const bySide = (s: Side) =>
      tiers.get(ini)!.filter((u) => u.side === s).sort((a, b) => progress(a) - progress(b) || a.x - b.x);
    const a = bySide(firstSide);
    const b = bySide(enemyOf(firstSide));
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (a[i]) out.push(a[i]);
      if (b[i]) out.push(b[i]);
    }
  }
  return out;
}
