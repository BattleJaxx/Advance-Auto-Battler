export type Side = 'white' | 'black';
export type PieceType = 'king' | 'queen' | 'rook' | 'bishop' | 'knight' | 'pawn' | 'deputy';
/**
 * Movement/strike patterns. Every chess piece has its own; special pieces borrow
 * one via `moveAs`. 'cannon' slides like a rook but fires over the first piece in line.
 */
export type Movement = Exclude<PieceType, 'deputy'> | 'cannon';

export interface PieceStats {
  name: string;
  /** Army-building cost. The king is free and mandatory. */
  cost: number;
  hp: number;
  attack: number;
  /** Lower acts earlier within a round. */
  initiative: number;
  glyph: Record<Side, string>;
  blurb: string;
  /** Moves and strikes like this piece. Defaults to the piece's own type. */
  moveAs?: Movement;
  /** Small marker drawn on the piece so special pieces are told apart from the chess set. */
  badge?: string;
  /** Hit and run: after a strike that doesn't kill, step to the safest adjacent square. */
  retreats?: boolean;
}

export const PIECES: Record<PieceType, PieceStats> = {
  king: {
    name: 'King',
    cost: 0,
    hp: 12,
    attack: 2,
    initiative: 5,
    glyph: { white: '♔', black: '♚' },
    blurb: 'Mandatory. Holds its ground and strikes adjacent foes. Lose it and you lose.',
  },
  queen: {
    name: 'Queen',
    cost: 9,
    hp: 7,
    attack: 3,
    initiative: 2,
    glyph: { white: '♕', black: '♛' },
    blurb: 'Slides any direction. Strikes anything in her lines.',
  },
  rook: {
    name: 'Rook',
    cost: 5,
    hp: 8,
    attack: 2,
    initiative: 3,
    glyph: { white: '♖', black: '♜' },
    blurb: 'Sturdy. Slides and strikes along ranks and files.',
  },
  bishop: {
    name: 'Bishop',
    cost: 3,
    hp: 5,
    attack: 2,
    initiative: 2,
    glyph: { white: '♗', black: '♝' },
    blurb: 'Slides and strikes along diagonals.',
  },
  knight: {
    name: 'Knight',
    cost: 3,
    hp: 5,
    attack: 2,
    initiative: 1,
    glyph: { white: '♘', black: '♞' },
    blurb: 'Fastest. Leaps in an L, ignoring blockers.',
  },
  pawn: {
    name: 'Pawn',
    cost: 1,
    hp: 3,
    attack: 1,
    initiative: 4,
    glyph: { white: '♙', black: '♟' },
    blurb: 'Marches forward, strikes diagonally ahead. Promotes to a queen on the far rank.',
  },
  deputy: {
    name: 'Deputy',
    cost: 0,
    hp: 4,
    attack: 2,
    initiative: 1,
    glyph: { white: '♘', black: '♞' },
    blurb: 'Rides like a knight. Only granted by a leader.',
    moveAs: 'knight',
    badge: '★',
  },
};

export const movementOf = (stats: PieceStats, type: PieceType): Movement => stats.moveAs ?? (type as Movement);

export const BUYABLE: PieceType[] = ['queen', 'rook', 'bishop', 'knight', 'pawn'];
