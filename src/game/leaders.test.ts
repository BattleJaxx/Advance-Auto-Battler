import { describe, expect, it } from 'vitest';
import { simulate, type Placement } from './sim';
import { armyCost, BUDGET, randomArmy, rng } from './army';
import { LEADER_IDS, randomLeader, statsFor } from './leaders';

const p = (type: Placement['type'], side: Placement['side'], x: number, y: number): Placement => ({ type, side, x, y });

describe('leaders', () => {
  it('King keeps the standard set', () => {
    expect(statsFor('king', 'king').hp).toBe(12);
    expect(statsFor('king', 'bishop').name).toBe('Bishop');
  });

  it('Sheriff is a frailer king with cowboy pieces', () => {
    expect(statsFor('sheriff', 'king')).toMatchObject({ name: 'Sheriff', hp: 6 });
    expect(statsFor('sheriff', 'bishop')).toMatchObject({ name: 'Gunslinger', attack: 3, initiative: 1 });
    expect(statsFor('sheriff', 'rook')).toMatchObject({ name: 'Stagecoach', cost: 4, hp: 10 });
  });

  it('the Deputy hunts whoever struck the Sheriff', () => {
    const r = simulate(
      [p('king', 'white', 4, 7), p('deputy', 'white', 2, 6), p('rook', 'black', 4, 2), p('king', 'black', 0, 0)],
      { white: 'sheriff', black: 'king' },
    );
    const rookId = 3;
    const firstHitOnSheriff = r.events.findIndex((e) => e.kind === 'attack' && e.targetId === 1);
    const revenge = r.events.findIndex((e) => e.kind === 'attack' && e.id === 2 && e.vengeance);
    expect(firstHitOnSheriff).toBeGreaterThan(-1);
    expect(revenge).toBeGreaterThan(firstHitOnSheriff);
    expect(r.events[revenge]).toMatchObject({ targetId: rookId });
  });

  it('the Deputy inherits king status at its current health when the Sheriff falls', () => {
    const r = simulate(
      [
        p('king', 'white', 0, 7),
        p('deputy', 'white', 7, 5),
        p('queen', 'black', 0, 1),
        p('queen', 'black', 1, 0),
        p('king', 'black', 7, 0),
      ],
      { white: 'sheriff', black: 'king' },
    );
    const sheriffDeath = r.events.findIndex((e) => e.kind === 'death' && e.id === 1);
    expect(sheriffDeath).toBeGreaterThan(-1);
    const succ = r.events.findIndex((e) => e.kind === 'succession');
    expect(succ).toBeGreaterThan(sheriffDeath);
    expect(r.events[succ]).toMatchObject({ id: 2 });
    // The game did not end when the Sheriff fell.
    expect(r.events.findIndex((e) => e.kind === 'end')).toBeGreaterThan(succ);
    // If the Deputy dies too, white loses on the spot.
    if (r.events.some((e) => e.kind === 'death' && e.id === 2)) expect(r.winner).toBe('black');
  });

  it('without a Deputy the Sheriff falling ends the game', () => {
    const r = simulate([p('king', 'white', 0, 7), p('queen', 'black', 0, 1), p('king', 'black', 7, 0)], {
      white: 'sheriff',
      black: 'king',
    });
    expect(r.winner).toBe('black');
    expect(r.reason).toMatch(/sheriff/);
  });

  it('random armies field the leader retinue within budget, for every leader', () => {
    for (const leader of LEADER_IDS) {
      for (let seed = 1; seed <= 30; seed++) {
        const army = randomArmy('white', rng(seed), leader);
        expect(armyCost(army, leader)).toBeLessThanOrEqual(BUDGET);
        expect(army.filter((u) => u.type === 'king')).toHaveLength(1);
        expect(army.filter((u) => u.type === 'deputy')).toHaveLength(leader === 'sheriff' ? 1 : 0);
        expect(new Set(army.map((u) => `${u.x},${u.y}`)).size).toBe(army.length);
      }
    }
  });

  it('battles between random leaders are deterministic and terminate', () => {
    for (let seed = 1; seed <= 150; seed++) {
      const rand = rng(seed);
      const leaders = { white: randomLeader(rand), black: randomLeader(rand) };
      const army = [...randomArmy('white', rand, leaders.white), ...randomArmy('black', rand, leaders.black)];
      const a = simulate(army, leaders);
      expect(simulate(army, leaders).events).toEqual(a.events);
      expect(a.events.at(-1)?.kind).toBe('end');
    }
  });
});
