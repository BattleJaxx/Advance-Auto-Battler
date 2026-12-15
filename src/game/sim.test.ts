import { describe, expect, it } from 'vitest';
import { simulate, type Placement } from './sim';
import { armyCost, BUDGET, randomArmy, rng } from './army';

const p = (type: Placement['type'], side: Placement['side'], x: number, y: number): Placement => ({ type, side, x, y });

describe('simulate', () => {
  it('ends immediately when a side has no king', () => {
    const r = simulate([p('king', 'white', 4, 7), p('queen', 'black', 0, 0)]);
    expect(r.winner).toBe('white');
    expect(r.rounds).toBe(0);
  });

  it('a queen with a clear line kills the enemy king', () => {
    const r = simulate([
      p('king', 'white', 0, 7),
      p('queen', 'white', 4, 5),
      p('king', 'black', 4, 0),
    ]);
    expect(r.winner).toBe('white');
    expect(r.reason).toMatch(/king/);
  });

  it('attacker steps into the square of a piece it kills', () => {
    const r = simulate([
      p('king', 'white', 0, 7),
      p('rook', 'white', 3, 5),
      p('pawn', 'black', 3, 3),
      p('king', 'black', 7, 0),
    ]);
    const death = r.events.findIndex((e) => e.kind === 'death');
    expect(death).toBeGreaterThan(-1);
    const next = r.events[death + 1];
    expect(next.kind).toBe('move');
  });

  it('pawns promote on the far rank', () => {
    const r = simulate([
      p('king', 'white', 0, 7),
      p('pawn', 'white', 4, 1),
      p('king', 'black', 7, 2),
      p('rook', 'black', 7, 3),
    ]);
    expect(r.events.some((e) => e.kind === 'promote')).toBe(true);
  });

  it('is deterministic and always terminates for random armies', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const rand = rng(seed);
      const army = [...randomArmy('white', rand), ...randomArmy('black', rand)];
      const a = simulate(army);
      const b = simulate(army);
      expect(a.events).toEqual(b.events);
      expect(['white', 'black', 'draw']).toContain(a.winner);
      expect(a.events.at(-1)?.kind).toBe('end');
    }
  });
});

describe('randomArmy', () => {
  it('stays within budget, deploy zone, and has one king', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const army = randomArmy('black', rng(seed));
      expect(armyCost(army)).toBeLessThanOrEqual(BUDGET);
      expect(army.filter((u) => u.type === 'king')).toHaveLength(1);
      expect(army.every((u) => u.y <= 2)).toBe(true);
      expect(new Set(army.map((u) => `${u.x},${u.y}`)).size).toBe(army.length);
    }
  });
});
