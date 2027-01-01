import { defineRobot } from '@unqualified-studio/critters-sdk';
import { type Board, COLS, NEED, ROWS, type Side, type View, landing, lineThrough, other } from '../shared/board.ts';

const DEPTH = 4;
const WIN = 10_000;
/** Как часто робот выбирает второй по силе ход, чтобы его можно было обыграть. */
const SLIP = 0.2;
/** Сначала смотрим середину: там ходы сильнее, и перебор короче. */
const ORDER = [3, 2, 4, 1, 5, 0, 6];

/** Все четвёрки клеток, в которых можно собрать линию. */
const WINDOWS: number[][] = [];
for (let r = 0; r < ROWS; r++) {
  for (let c = 0; c < COLS; c++) {
    for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]] as const) {
      const r1 = r + dr * (NEED - 1), c1 = c + dc * (NEED - 1);
      if (r1 < ROWS && c1 >= 0 && c1 < COLS) WINDOWS.push(Array.from({ length: NEED }, (_, k) => (r + dr * k) * COLS + c + dc * k));
    }
  }
}

function value(b: Board, me: Side): number {
  let sum = 0;
  for (const w of WINDOWS) {
    let mine = 0, theirs = 0;
    for (const i of w) {
      if (b[i] === me) mine++;
      else if (b[i] !== -1) theirs++;
    }
    if (mine && !theirs) sum += mine * mine;
    else if (theirs && !mine) sum -= theirs * theirs;
  }
  return sum;
}

function search(b: Board, me: Side, depth: number, alpha: number, beta: number): number {
  if (depth === 0) return value(b, me);
  let best = -Infinity;
  for (const c of ORDER) {
    const i = landing(b, c);
    if (i < 0) continue;
    b[i] = me;
    const v = lineThrough(b, i) ? WIN + depth : -search(b, other(me), depth - 1, -beta, -alpha);
    b[i] = -1;
    best = Math.max(best, v);
    alpha = Math.max(alpha, v);
    if (alpha >= beta) break;
  }
  return best === -Infinity ? 0 : best;
}

/** Свою победу и чужую угрозу видит всегда, в остальном изредка ошибается. */
export function chooseColumn(board: Board, me: Side, random: () => number): number {
  const b = [...board];
  const rated = ORDER.filter((c) => landing(b, c) >= 0).map((c) => {
    const i = landing(b, c);
    b[i] = me;
    const v = lineThrough(b, i) ? WIN * 2 : -search(b, other(me), DEPTH - 1, -Infinity, Infinity);
    b[i] = -1;
    return { c, v };
  }).sort((x, y) => y.v - x.v);
  const safe = rated.filter((m) => m.v > -WIN);
  return rated[0]!.v < WIN && safe.length > 1 && random() < SLIP ? safe[1]!.c : rated[0]!.c;
}

export default defineRobot<View>({
  think({ phase, sides, turn, round, board }, me, { random }) {
    if (phase !== 'play' || sides[turn] !== me) return null;
    const moves = board.filter((who) => who >= 0).length;
    return { act: 'drop', payload: { col: chooseColumn(board, turn, random) }, wait: 700 + random() * 800, key: `${round}-${moves}` };
  },
});
