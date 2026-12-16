import { PIECES, type PieceStats, type PieceType, type Side } from './pieces';
import type { BattleResult, Unit } from './sim';

/**
 * Leaders. A player picks one before the game, and the leader IS their king
 * (the "royal" piece: lose it and you lose).
 *
 * Each leader is defined by:
 *  - `royal`: stat overrides for its king piece,
 *  - `retinue`: free pieces it always brings (placed like the king),
 *  - `mods`: tweaks to 2 or 3 piece types (stats and flavour names),
 *  - `hooks`: one passive, written against the small hook API below.
 *
 * To add a leader (Commander, Captain, Alpha...), add an entry to LEADERS and,
 * if its passive needs a hook that doesn't exist yet, add that hook here and
 * one call to it in sim.ts.
 */
export type LeaderId = 'king' | 'sheriff' | 'captain';

export type PieceMod = Partial<
  Pick<PieceStats, 'name' | 'blurb' | 'cost' | 'hp' | 'attack' | 'initiative' | 'moveAs' | 'badge' | 'retreats'>
>;

/** What the battle exposes to a leader's passive. */
export interface BattleView {
  units: readonly Unit[];
  /** Scratch space for this leader's side, fresh for every battle. */
  memory: Record<string, unknown>;
}

export interface LeaderHooks {
  /** An enemy just hit one of this leader's units. */
  onAllyAttacked?(target: Unit, attacker: Unit, view: BattleView): void;
  /** Extra priority when unit u chooses among targets in reach. Higher wins. */
  targetPriority?(u: Unit, target: Unit, view: BattleView): number;
  /** Added to the score of standing on (x, y) when unit u moves. Lower is better. */
  moveBias?(u: Unit, x: number, y: number, threatened: Unit[], view: BattleView): number;
  /** The royal piece fell. Return a unit to inherit royal status, or null to lose. */
  onRoyalFall?(fallen: Unit, view: BattleView): Unit | null;
  /** Whether this attack is called out as special in the battle log. */
  isVengeance?(u: Unit, target: Unit, view: BattleView): boolean;
}

export interface Leader {
  id: LeaderId;
  name: string;
  faction: string;
  blurb: string;
  passive: { name: string; text: string };
  royal: PieceMod;
  retinue: PieceType[];
  mods: Partial<Record<PieceType, PieceMod>>;
  hooks: LeaderHooks;
  /** Plunder: enemy pieces this leader's side must destroy to earn 1 bonus budget for the next battle. */
  killsPerGold?: number;
}

const chebyshev = (ax: number, ay: number, bx: number, by: number) =>
  Math.max(Math.abs(ax - bx), Math.abs(ay - by));

/** Sheriff: the Deputy marks anyone who hits the Sheriff, hunts them, and takes over if the Sheriff falls. */
const sheriffHooks: LeaderHooks = {
  onAllyAttacked(target, attacker, view) {
    if (!target.royal) return;
    marked(view).add(attacker.id);
  },
  targetPriority(u, target, view) {
    return u.type === 'deputy' && marked(view).has(target.id) ? 10000 : 0;
  },
  isVengeance(u, target, view) {
    return u.type === 'deputy' && marked(view).has(target.id);
  },
  moveBias(u, x, y, threatened, view) {
    if (u.type !== 'deputy' || u.royal) return 0;
    const marks = marked(view);
    const wanted = view.units.filter((e) => e.hp > 0 && marks.has(e.id));
    if (wanted.length > 0) {
      // Hunt: ride to a square that threatens a marked enemy, else close the distance.
      if (threatened.some((t) => marks.has(t.id))) return -500;
      return 3 * Math.min(...wanted.map((e) => chebyshev(x, y, e.x, e.y)));
    }
    // Guard: stay within two squares of the Sheriff until someone draws on the Sheriff.
    const sheriff = view.units.find((a) => a.side === u.side && a.royal && a.hp > 0);
    if (!sheriff) return 0;
    return 4 * Math.max(0, chebyshev(x, y, sheriff.x, sheriff.y) - 2);
  },
  onRoyalFall(fallen, view) {
    return view.units.find((a) => a.side === fallen.side && a.type === 'deputy' && a.hp > 0) ?? null;
  },
};

function marked(view: BattleView): Set<number> {
  return ((view.memory.marked as Set<number> | undefined) ??= new Set<number>());
}

/** Most bonus budget a Captain can carry into one battle. */
export const PLUNDER_CAP = 3;

export const LEADERS: Record<LeaderId, Leader> = {
  king: {
    id: 'king',
    name: 'King',
    faction: 'Classic',
    blurb: 'The standard chess set. No tricks, no weaknesses.',
    passive: { name: 'Benchmark', text: 'Plays by the standard rules. Every other leader is balanced against it.' },
    royal: {},
    retinue: [],
    mods: {},
    hooks: {},
  },
  sheriff: {
    id: 'sheriff',
    name: 'Sheriff',
    faction: 'Cowboys',
    blurb: 'A frailer king who never rides alone.',
    passive: {
      name: 'Deputy',
      text: 'Brings a free Deputy that hunts down anyone who strikes the Sheriff. If the Sheriff falls, the Deputy takes over as your king at its current health.',
    },
    royal: {
      name: 'Sheriff',
      hp: 6,
      blurb: 'Your king, but frailer (6 HP). Lose the Sheriff and the Deputy steps up.',
    },
    retinue: ['deputy'],
    mods: {
      bishop: {
        name: 'Gunslinger',
        hp: 4,
        attack: 3,
        initiative: 1,
        blurb: 'Quick draw: acts first and hits hard down the diagonals, but goes down fast.',
      },
      rook: {
        name: 'Stagecoach',
        cost: 4,
        hp: 10,
        attack: 1,
        blurb: 'Cheap and armoured. Rolls along ranks and files, soaking up fire.',
      },
    },
    hooks: sheriffHooks,
  },
  captain: {
    id: 'captain',
    name: 'Captain',
    faction: 'Pirates',
    blurb: 'A hard-bitten king who fights for loot.',
    passive: {
      name: 'Plunder',
      text: `Every 3 enemy pieces your crew destroys earn 1 gold: +1 budget in your next battle, up to +${PLUNDER_CAP}. Win or lose, you keep what you took.`,
    },
    royal: {
      name: 'Captain',
      hp: 10,
      attack: 3,
      badge: '☠',
      blurb: 'Your king. A little frailer (10 HP) but swings a heavier cutlass (3 ATK).',
    },
    retinue: [],
    mods: {
      rook: {
        name: 'Cannon',
        moveAs: 'cannon',
        hp: 6,
        badge: '●',
        blurb: 'Rolls along ranks and files and fires over the first piece in line, hitting enemies hiding behind it.',
      },
      bishop: {
        name: 'Swashbuckler',
        retreats: true,
        badge: '⚔',
        blurb: 'Slashes along the diagonals, then leaps to the safest square next to it.',
      },
    },
    hooks: {},
    killsPerGold: 3,
  },
};

/** Gold a side's leader plunders from a finished battle, to spend in the next one. */
export function plunderEarned(result: BattleResult, side: Side): number {
  const per = LEADERS[result.leaders[side]].killsPerGold;
  if (!per) return 0;
  return Math.min(PLUNDER_CAP, Math.floor(killsBy(result, side) / per));
}

/** Enemy pieces a side destroyed in a battle. */
export function killsBy(result: BattleResult, side: Side): number {
  const enemyIds = new Set(result.initial.filter((u) => u.side !== side).map((u) => u.id));
  return result.events.filter((e) => e.kind === 'death' && enemyIds.has(e.id)).length;
}

export const LEADER_IDS = Object.keys(LEADERS) as LeaderId[];

/** Stats of a piece type as fielded by the given leader. */
export function statsFor(leader: LeaderId, type: PieceType): PieceStats {
  const l = LEADERS[leader];
  const mod = type === 'king' ? l.royal : l.mods[type];
  return mod ? { ...PIECES[type], ...mod } : PIECES[type];
}

/** Free pieces a side always fields: the king plus the leader's retinue. */
export function freePieces(leader: LeaderId): PieceType[] {
  return ['king', ...LEADERS[leader].retinue];
}

export type Leaders = Record<Side, LeaderId>;
export const DEFAULT_LEADERS: Leaders = { white: 'king', black: 'king' };

export function randomLeader(random: () => number): LeaderId {
  return LEADER_IDS[Math.floor(random() * LEADER_IDS.length)];
}
