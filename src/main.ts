import './style.css';
import { BUYABLE, type PieceType, type Side } from './game/pieces';
import { BOARD_SIZE, DEPLOY_ROWS, simulate, type BattleEvent, type BattleResult, type Placement } from './game/sim';
import { armyCost, BUDGET, randomArmy, rng } from './game/army';
import {
  freePieces,
  killsBy,
  LEADER_IDS,
  LEADERS,
  PLUNDER_CAP,
  plunderEarned,
  randomLeader,
  statsFor,
  type LeaderId,
} from './game/leaders';

type Phase = 'setup' | 'battle' | 'result';

const state = {
  phase: 'setup' as Phase,
  leader: 'king' as LeaderId,
  enemyLeader: 'king' as LeaderId,
  player: [] as Placement[],
  enemy: [] as Placement[],
  selected: 'pawn' as PieceType,
  speed: 1,
  seed: Math.floor(Math.random() * 1e9),
  skip: false,
  log: [] as string[],
  /** Gold the player's Captain plundered last battle: extra budget for this one. */
  plunder: 0,
  /** Plunder an enemy Captain arrives with. */
  enemyPlunder: 0,
  /** Shown once in setup, e.g. when pieces had to be dropped to fit the budget. */
  notice: '',
};

const boardEl = document.getElementById('board')!;
const panelEl = document.getElementById('panel')!;
const overlayEl = document.getElementById('overlay')!;

const leaderOf = (side: Side) => (side === 'white' ? state.leader : state.enemyLeader);
const stats = (side: Side, type: PieceType) => statsFor(leaderOf(side), type);
const isFree = (type: PieceType) => freePieces(state.leader).includes(type);
const plunders = (id: LeaderId) => !!LEADERS[id].killsPerGold;
/** Plunder only pays out while the Captain leads. */
const bonus = () => (plunders(state.leader) ? state.plunder : 0);
const budget = () => BUDGET + bonus();

/** Default squares for the king and any retinue pieces. */
const FREE_HOME: Partial<Record<PieceType, [number, number]>> = { king: [4, 7], deputy: [3, 7] };

function freePlacements(leader: LeaderId): Placement[] {
  return freePieces(leader).map((type) => {
    const [x, y] = FREE_HOME[type] ?? [0, 7];
    return { type, side: 'white', x, y };
  });
}

function newOpponent() {
  state.seed = Math.floor(Math.random() * 1e9);
  const rand = rng(state.seed);
  state.enemyLeader = randomLeader(rand);
  // An enemy Captain arrives with loot from earlier raids, like the player's own.
  state.enemyPlunder = plunders(state.enemyLeader) ? Math.floor(rand() * (PLUNDER_CAP + 1)) : 0;
  state.enemy = randomArmy('black', rand, state.enemyLeader, BUDGET + state.enemyPlunder);
}

/** Switch leader, keeping as much of the current army as still fits. */
function setLeader(id: LeaderId) {
  if (id === state.leader) return;
  const oldFree = freePieces(state.leader);
  const newFree = freePieces(id);
  state.leader = id;
  const bought = state.player.filter((p) => !oldFree.includes(p.type));
  while (armyCost(bought, id) > budget()) bought.pop();
  const army = [...state.player.filter((p) => oldFree.includes(p.type) && newFree.includes(p.type))];
  for (const fp of freePlacements(id)) {
    if (army.some((k) => k.type === fp.type)) continue;
    // A new retinue piece takes its home square, bumping a bought piece if needed.
    const bump = bought.findIndex((p) => p.x === fp.x && p.y === fp.y);
    if (bump >= 0) bought.splice(bump, 1);
    if (army.some((p) => p.x === fp.x && p.y === fp.y)) {
      const spot = firstFreeSquare([...army, ...bought]);
      if (!spot) bought.pop();
      [fp.x, fp.y] = spot ?? firstFreeSquare([...army, ...bought])!;
    }
    army.push(fp);
  }
  state.player = [...army, ...bought];
  if (!newFree.includes(state.selected) && !BUYABLE.includes(state.selected)) state.selected = 'pawn';
}

function firstFreeSquare(pieces: Placement[]): [number, number] | null {
  for (const y of [...DEPLOY_ROWS.white].reverse())
    for (let x = 0; x < BOARD_SIZE; x++) if (!pieces.some((p) => p.x === x && p.y === y)) return [x, y];
  return null;
}

function init() {
  state.player = freePlacements(state.leader);
  newOpponent();
  buildBoardSquares();
  renderSetup();
}

// ---------- Board ----------

const pieceLayer = document.createElement('div');
pieceLayer.className = 'piece-layer';

function buildBoardSquares() {
  boardEl.innerHTML = '';
  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      const sq = document.createElement('button');
      sq.className = `square ${(x + y) % 2 === 0 ? 'light' : 'dark'}`;
      sq.dataset.x = String(x);
      sq.dataset.y = String(y);
      sq.setAttribute('aria-label', `square ${String.fromCharCode(97 + x)}${8 - y}`);
      sq.addEventListener('click', () => onSquareClick(x, y));
      boardEl.appendChild(sq);
    }
  }
  boardEl.appendChild(pieceLayer);
}

function setZoneHighlight(on: boolean) {
  boardEl.querySelectorAll<HTMLElement>('.square').forEach((sq) => {
    const y = Number(sq.dataset.y);
    sq.classList.toggle('zone-white', on && DEPLOY_ROWS.white.includes(y));
    sq.classList.toggle('zone-black', on && DEPLOY_ROWS.black.includes(y));
  });
}

function pieceEl(p: Placement, hp?: number, maxHp?: number, royal = p.type === 'king'): HTMLElement {
  const s = stats(p.side, p.type);
  const el = document.createElement('div');
  el.className = `piece ${p.side}${royal ? ' royal' : ''}`;
  positionEl(el, p.x, p.y);
  const glyph = document.createElement('span');
  glyph.className = 'glyph';
  glyph.textContent = s.glyph[p.side];
  el.appendChild(glyph);
  if (s.badge) {
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = s.badge;
    el.appendChild(badge);
  }
  const bar = document.createElement('div');
  bar.className = 'hp';
  const fill = document.createElement('div');
  fill.className = 'hp-fill';
  const max = maxHp ?? s.hp;
  fill.style.width = `${(100 * (hp ?? max)) / max}%`;
  bar.appendChild(fill);
  el.appendChild(bar);
  el.title = `${s.name} (${hp ?? max}/${max} HP, ${s.attack} ATK)`;
  return el;
}

function positionEl(el: HTMLElement, x: number, y: number) {
  el.style.transform = `translate(${x * 100}%, ${y * 100}%)`;
}

function drawPlacements() {
  pieceLayer.innerHTML = '';
  for (const p of [...state.enemy, ...state.player]) pieceLayer.appendChild(pieceEl(p));
}

// ---------- Setup ----------

function onSquareClick(x: number, y: number) {
  if (state.phase !== 'setup') return;
  if (!DEPLOY_ROWS.white.includes(y)) return;
  const idx = state.player.findIndex((p) => p.x === x && p.y === y);
  if (idx >= 0) {
    const existing = state.player[idx];
    if (isFree(existing.type)) return; // free pieces can be moved but not removed
    state.player.splice(idx, 1);
  } else if (isFree(state.selected)) {
    const piece = state.player.find((p) => p.type === state.selected);
    if (piece) {
      piece.x = x;
      piece.y = y;
    }
  } else {
    if (armyCost(state.player, state.leader) + stats('white', state.selected).cost > budget()) return flashBudget();
    state.player.push({ type: state.selected, side: 'white', x, y });
  }
  renderSetup();
}

function flashBudget() {
  const b = document.querySelector('.budget');
  b?.classList.remove('flash');
  void (b as HTMLElement | null)?.offsetWidth;
  b?.classList.add('flash');
}

/** Drops the most recently bought pieces until the army fits the current budget. */
function fitBudget() {
  let dropped = 0;
  while (armyCost(state.player, state.leader) > budget()) {
    let i = state.player.length - 1;
    while (i >= 0 && isFree(state.player[i].type)) i--;
    if (i < 0) break;
    state.player.splice(i, 1);
    dropped++;
  }
  if (dropped) state.notice = `Your budget shrank, so ${dropped} piece${dropped === 1 ? ' was' : 's were'} sent ashore.`;
}

function renderSetup() {
  state.phase = 'setup';
  fitBudget();
  overlayEl.classList.add('hidden');
  setZoneHighlight(true);
  drawPlacements();
  const spent = armyCost(state.player, state.leader);
  const cap = budget();
  const notice = state.notice;
  state.notice = '';
  const types: PieceType[] = [...freePieces(state.leader), ...BUYABLE];
  const me = LEADERS[state.leader];
  const foe = LEADERS[state.enemyLeader];
  panelEl.innerHTML = `
    <h2>Choose your leader</h2>
    <div class="leaders">
      ${LEADER_IDS.map((id) => {
        const l = LEADERS[id];
        return `<button class="leader ${id === state.leader ? 'selected' : ''}" data-leader="${id}">
          <span class="leader-name">${l.name}</span>
          <span class="leader-faction">${l.faction}</span>
        </button>`;
      }).join('')}
    </div>
    <p class="leader-info"><strong>${me.passive.name}:</strong> ${me.passive.text}</p>
    ${plunders(state.leader) ? `<p class="plunder">🪙 Plunder chest: <strong>+${state.plunder}</strong> budget this battle.</p>` : ''}
    <p class="opponent">Opponent leads with the <strong>${foe.name}</strong> (${foe.faction})${state.enemyPlunder ? `, carrying <strong>+${state.enemyPlunder}</strong> plunder` : ''}. <span class="hint">${foe.passive.text}</span></p>
    <h2>Deploy your army</h2>
    <p class="hint">Pick a piece, then tap a square in your three highlighted rows. Tap a placed piece to remove it. Free pieces can be moved but not removed.</p>
    ${notice ? `<p class="notice">${notice}</p>` : ''}
    <div class="budget">Budget: <strong>${spent}</strong> / ${cap}${bonus() ? ` <span class="hint">(${BUDGET} + ${bonus()} plunder)</span>` : ''}</div>
    <div class="palette">
      ${types
        .map((t) => {
          const s = stats('white', t);
          const free = isFree(t);
          const tooExpensive = !free && spent + s.cost > cap;
          return `<button class="pal ${state.selected === t ? 'selected' : ''} ${tooExpensive ? 'dim' : ''}" data-type="${t}">
            <span class="pal-glyph">${s.glyph.white}${s.badge ? `<span class="pal-badge">${s.badge}</span>` : ''}</span>
            <span class="pal-name">${s.name}</span>
            <span class="pal-stats">${free ? 'free · move' : `${s.cost} pts`} · ${s.hp} HP · ${s.attack} ATK</span>
            <span class="pal-blurb">${s.blurb}</span>
          </button>`;
        })
        .join('')}
    </div>
    <div class="actions">
      <button id="btn-random">Randomize mine</button>
      <button id="btn-clear">Clear</button>
      <button id="btn-opp">New opponent</button>
    </div>
    <button id="btn-battle" class="primary">Advance!</button>
  `;
  panelEl.querySelectorAll<HTMLButtonElement>('.leader').forEach((b) =>
    b.addEventListener('click', () => {
      setLeader(b.dataset.leader as LeaderId);
      renderSetup();
    }),
  );
  panelEl.querySelectorAll<HTMLButtonElement>('.pal').forEach((b) =>
    b.addEventListener('click', () => {
      state.selected = b.dataset.type as PieceType;
      renderSetup();
    }),
  );
  byId('btn-random').addEventListener('click', () => {
    state.player = randomArmy('white', rng(Math.floor(Math.random() * 1e9)), state.leader, budget());
    renderSetup();
  });
  byId('btn-clear').addEventListener('click', () => {
    state.player = freePlacements(state.leader);
    renderSetup();
  });
  byId('btn-opp').addEventListener('click', () => {
    newOpponent();
    renderSetup();
  });
  byId('btn-battle').addEventListener('click', startBattle);
}

const byId = (id: string) => document.getElementById(id)!;

// ---------- Battle playback ----------

async function startBattle() {
  state.phase = 'battle';
  state.skip = false;
  state.log = [];
  setZoneHighlight(false);
  const result = simulate([...state.player, ...state.enemy], { white: state.leader, black: state.enemyLeader });
  renderBattlePanel();
  await playback(result);
  showResult(result);
}

function renderBattlePanel() {
  panelEl.innerHTML = `
    <h2>Battle</h2>
    <div class="round" id="round">Round 1</div>
    <div class="speed">
      Speed:
      ${[1, 2, 4]
        .map((s) => `<button data-speed="${s}" class="${state.speed === s ? 'selected' : ''}">${s}×</button>`)
        .join('')}
      <button id="btn-skip">Skip ⏭</button>
    </div>
    <ol class="log" id="log"></ol>
  `;
  panelEl.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) =>
    b.addEventListener('click', () => {
      state.speed = Number(b.dataset.speed);
      panelEl.querySelectorAll('[data-speed]').forEach((o) => o.classList.toggle('selected', o === b));
    }),
  );
  byId('btn-skip').addEventListener('click', () => (state.skip = true));
}

const wait = (ms: number) =>
  state.skip ? Promise.resolve() : new Promise<void>((r) => setTimeout(r, ms / state.speed));

const square = (x: number, y: number) => `${String.fromCharCode(97 + x)}${8 - y}`;

function addLog(text: string, cls = '') {
  const log = document.getElementById('log');
  if (!log) return;
  const li = document.createElement('li');
  li.textContent = text;
  if (cls) li.className = cls;
  log.prepend(li);
}

async function playback(result: BattleResult) {
  pieceLayer.innerHTML = '';
  const units = new Map(result.initial.map((u) => [u.id, { ...u }]));
  const els = new Map<number, HTMLElement>();
  for (const u of units.values()) {
    const el = pieceEl(u, u.hp, u.maxHp, u.royal);
    els.set(u.id, el);
    pieceLayer.appendChild(el);
  }
  const kills: Record<Side, number> = { white: 0, black: 0 };
  const label = (id: number) => {
    const u = units.get(id)!;
    return `${u.side === 'white' ? 'Your' : 'Enemy'} ${stats(u.side, u.type).name}`;
  };

  for (const e of result.events) {
    await applyEvent(e);
  }
  pieceLayer.querySelectorAll('.float').forEach((f) => f.remove());

  async function applyEvent(e: BattleEvent) {
    switch (e.kind) {
      case 'round':
        byId('round').textContent = `Round ${e.round}`;
        await wait(150);
        break;
      case 'move': {
        const u = units.get(e.id)!;
        u.x = e.x;
        u.y = e.y;
        positionEl(els.get(e.id)!, e.x, e.y);
        addLog(`${label(e.id)} → ${square(e.x, e.y)}`);
        await wait(260);
        break;
      }
      case 'attack': {
        const t = units.get(e.targetId)!;
        t.hp = e.targetHp;
        const atkEl = els.get(e.id)!;
        const tEl = els.get(e.targetId)!;
        atkEl.classList.add('striking');
        tEl.classList.add('hit');
        (tEl.querySelector('.hp-fill') as HTMLElement).style.width = `${(100 * t.hp) / t.maxHp}%`;
        tEl.title = `${stats(t.side, t.type).name} (${t.hp}/${t.maxHp} HP)`;
        floatText(tEl, `-${e.damage}`);
        addLog(
          e.vengeance
            ? `${label(e.id)} avenges the ${LEADERS[leaderOf(units.get(e.id)!.side)].name}: hits ${label(e.targetId)} for ${e.damage}`
            : `${label(e.id)} hits ${label(e.targetId)} for ${e.damage}`,
          units.get(e.id)!.side + (e.vengeance ? ' vengeance' : ''),
        );
        await wait(320);
        atkEl.classList.remove('striking');
        tEl.classList.remove('hit');
        break;
      }
      case 'death': {
        els.get(e.id)!.classList.add('dead');
        addLog(`${label(e.id)} is destroyed`, 'death');
        const killer: Side = units.get(e.id)!.side === 'white' ? 'black' : 'white';
        const per = LEADERS[leaderOf(killer)].killsPerGold;
        if (per) {
          kills[killer]++;
          if (kills[killer] % per === 0 && kills[killer] / per <= PLUNDER_CAP) {
            floatText(els.get(e.id)!, '+🪙');
            addLog(`${killer === 'white' ? 'Your' : 'Enemy'} crew plunders 1 gold`, 'promote');
          }
        }
        await wait(220);
        break;
      }
      case 'promote': {
        const u = units.get(e.id)!;
        u.type = e.to;
        u.maxHp = stats(u.side, e.to).hp;
        u.hp = u.maxHp;
        const el = els.get(e.id)!;
        el.querySelector('.glyph')!.textContent = stats(u.side, e.to).glyph[u.side];
        (el.querySelector('.hp-fill') as HTMLElement).style.width = '100%';
        addLog(`${label(e.id)} promoted!`, 'promote');
        await wait(300);
        break;
      }
      case 'succession': {
        const u = units.get(e.id)!;
        u.royal = true;
        els.get(e.id)!.classList.add('royal', 'crowned');
        addLog(`${label(e.id)} takes up the badge and now leads ${u.side === 'white' ? 'your' : 'the enemy'} army!`, 'promote');
        await wait(500);
        break;
      }
      case 'end':
        addLog(e.reason, 'end');
        break;
    }
  }
}

function floatText(el: HTMLElement, text: string) {
  const f = document.createElement('span');
  f.className = 'float';
  f.textContent = text;
  el.appendChild(f);
  setTimeout(() => f.remove(), 700);
}

function showResult(result: BattleResult) {
  state.phase = 'result';
  const loot = plunders(state.leader)
    ? `<p class="plunder">🪙 Your crew destroyed ${killsBy(result, 'white')} piece${killsBy(result, 'white') === 1 ? '' : 's'} and plundered <strong>+${plunderEarned(result, 'white')}</strong> gold for your next battle.</p>`
    : '';
  state.plunder = plunderEarned(result, 'white');
  const title = result.winner === 'white' ? 'Victory' : result.winner === 'black' ? 'Defeat' : 'Draw';
  overlayEl.innerHTML = `
    <div class="result ${result.winner}">
      <h2>${title}</h2>
      <p>${result.reason} after ${result.rounds} round${result.rounds === 1 ? '' : 's'}.</p>
      ${loot}
      <div class="actions">
        <button id="btn-retry" class="primary">Adjust &amp; retry</button>
        <button id="btn-next">New opponent</button>
      </div>
    </div>`;
  overlayEl.classList.remove('hidden');
  byId('btn-retry').addEventListener('click', renderSetup);
  byId('btn-next').addEventListener('click', () => {
    newOpponent();
    renderSetup();
  });
}

init();
