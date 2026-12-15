import { BUYABLE, PIECES, type PieceType, type Side } from './pieces';
import { BOARD_SIZE, DEPLOY_ROWS, type Placement } from './sim';

export const BUDGET = 20;

export function armyCost(placements: Placement[]): number {
  return placements.reduce((s, p) => s + PIECES[p.type].cost, 0);
}

/** Small seeded PRNG (mulberry32) so opponents can be reproduced from a seed. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const backRank = (side: Side) => (side === 'white' ? 7 : 0);
const frontRank = (side: Side) => (side === 'white' ? 5 : 2);

/**
 * Builds a random but sensible army for one side: king on the back rank,
 * pawns in front, heavier pieces behind them.
 */
export function randomArmy(side: Side, random: () => number, budget = BUDGET): Placement[] {
  const taken = new Set<string>();
  const key = (x: number, y: number) => `${x},${y}`;
  const out: Placement[] = [];

  const place = (type: PieceType, rows: number[]): boolean => {
    const free: [number, number][] = [];
    for (const y of rows) for (let x = 0; x < BOARD_SIZE; x++) if (!taken.has(key(x, y))) free.push([x, y]);
    if (free.length === 0) return false;
    const [x, y] = free[Math.floor(random() * free.length)];
    taken.add(key(x, y));
    out.push({ type, side, x, y });
    return true;
  };

  place('king', [backRank(side)]);

  let remaining = budget;
  while (remaining > 0) {
    const affordable = BUYABLE.filter((t) => PIECES[t].cost <= remaining);
    if (affordable.length === 0) break;
    // Weight cheaper pieces a little more so armies are not just one queen.
    const weights = affordable.map((t) => (t === 'pawn' ? 3 : t === 'queen' ? 0.6 : 1));
    let r = random() * weights.reduce((a, b) => a + b, 0);
    let pick = affordable[0];
    for (let i = 0; i < affordable.length; i++) {
      r -= weights[i];
      if (r <= 0) {
        pick = affordable[i];
        break;
      }
    }
    const rows = pick === 'pawn' ? [frontRank(side)] : DEPLOY_ROWS[side];
    if (!place(pick, rows) && !place(pick, DEPLOY_ROWS[side])) break;
    remaining -= PIECES[pick].cost;
  }
  return out;
}
