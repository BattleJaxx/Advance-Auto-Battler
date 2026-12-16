# Advance Auto-Battler

A browser auto-battler played with chess pieces on a checkerboard. You deploy
your army during a setup phase, then both armies advance and fight on their own.
The first side to lose its king loses.

## Running it

```bash
npm install
npm run dev      # local dev server
npm test         # simulation unit tests
npm run build    # type-check and production build into dist/
```

Stack: Vite + TypeScript, no framework. The battle engine (`src/game/`) is pure
TypeScript with no DOM access, so it can be tested on its own and reused later
(e.g. on a server for multiplayer).

## Playing online

Every push to `main` builds the game and deploys it to GitHub Pages:
https://battlejaxx.github.io/Advance-Auto-Battler/
(Repo Settings → Pages → Source must be set to **GitHub Actions**.)

## How a match works

1. **Setup.** You (white) have a 20-point budget and deploy into the bottom three
   rows. The king is free and mandatory. The opponent's army is shown in the top
   three rows so you can counter-place.
2. **Battle.** The engine simulates the whole battle up front, deterministically,
   and the UI replays the event log with animations (1×/2×/4× or skip).
3. **Result.** King captured = win. Retry with the same opponent, or roll a new one.

## Prototype design choices (all easy to tune)

| Piece  | Cost | HP | ATK | Initiative | Moves / strikes |
|--------|------|----|-----|------------|-----------------|
| King   | free | 12 | 2   | 5 | Holds position and strikes adjacent foes. Only moves once it is the last piece standing. |
| Queen  | 9    | 7  | 3   | 2 | Slides any direction; strikes the first enemy in any line. |
| Rook   | 5    | 8  | 2   | 3 | Slides and strikes orthogonally. |
| Bishop | 3    | 5  | 2   | 2 | Slides and strikes diagonally. |
| Knight | 3    | 5  | 2   | 1 | L-shaped leaps, ignores blockers. |
| Pawn   | 1    | 3  | 1   | 4 | Moves one square forward, strikes diagonally forward. Promotes to a full-HP queen on the far rank. |

- **Combat uses HP, not instant capture.** A strike deals ATK damage. When a piece
  is killed, the attacker steps into its square, like a chess capture.
- **Turn order.** Each round every living piece acts once, ordered by
  initiative (lower first). Within a tier the sides alternate, and which side
  goes first flips each round so neither side has a built-in edge.
- **Each piece's turn:** if an enemy is in its strike pattern, strike it
  (priority: enemy king, then a piece it can kill this hit, then the most
  valuable). Otherwise move to the reachable square that best sets up an attack:
  threatening the king beats threatening anything, which beats just getting
  closer. A piece only moves if that improves its position; pawns always march.
- **Opponent placement.** Random army within the same budget: king on the back
  rank, pawns in the front rank, other pieces anywhere in the zone.
- **Stalemates.** If nobody deals damage for 12 rounds (or 80 rounds pass), the
  side with more remaining army value (cost weighted by HP left) wins, else draw.
  In 1,000 random-vs-random battles this happened once; the rest ended by
  king capture, averaging about 8 rounds, with a near 50/50 split.

## Leaders

Pick a leader before each battle. The leader is your king; each one changes a
few pieces and adds one passive. Definitions live in `src/game/leaders.ts`.

| Leader  | Royal piece | Piece changes | Passive |
|---------|-------------|---------------|---------|
| King    | 12 HP, 2 ATK | none | Benchmark. |
| Sheriff | 6 HP | Gunslinger (bishop: 4 HP, 3 ATK, acts first), Stagecoach (rook: 4 pts, 10 HP, 1 ATK) | Free Deputy hunts whoever hits the Sheriff and takes over if the Sheriff falls. |
| Captain | 10 HP, 3 ATK | Cannon (rook: 6 HP, fires over the first piece in line), Swashbuckler (bishop: steps to the safest adjacent square after a hit that doesn't kill) | **Plunder:** every 3 enemy pieces destroyed earn 1 gold, +1 budget next battle (max +3). Only last battle's loot counts, so it can't snowball. |

The game has no campaign yet, so Plunder carries over between consecutive
battles in a session (retry or new opponent). An enemy Captain arrives with a
random 0 to 3 plunder to match. Over 4,000 random battles each, the Captain wins
about 55% vs the King and 53% vs the Sheriff with plunder carried over (47% and
43% in a single battle with none), in line with the Sheriff's ~55% vs the King.
