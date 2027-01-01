import { type Ctx, int, rules } from '@unqualified-studio/critters-sdk';
import { COLS, type Side, type View, WIN_ROUNDS, emptyBoard, landing, lineThrough, openColumns, other } from '../shared/board.ts';

type State = View & { starter: Side };

const TURN_MS = 30_000;
/** Столько показываем итог раунда. */
const OVER_MS = 3_200;
/** Ничьи не должны тянуть матч бесконечно. */
const MAX_ROUNDS = 5;

const { action, defineGame } = rules<State>();

export default defineGame({
  start(ctx) {
    const starter: Side = ctx.random() < 0.5 ? 0 : 1;
    const s: State = {
      phase: 'play', sides: ctx.players.map((p) => p.id), starter, turn: starter, round: 1,
      board: emptyBoard(), last: null, line: null, winner: null, score: [0, 0],
    };
    ctx.timer(TURN_MS, s.sides[s.turn]);
    return s;
  },

  actions: {
    drop: action({ col: int(0, COLS - 1) }, (ctx, s, me, { col }) => {
      if (s.phase === 'play' && s.sides[s.turn] === me) drop(ctx, s, col);
    }),
  },

  timeout(ctx, s) {
    // Игрок задумался: ходим за него.
    if (s.phase === 'play') return drop(ctx, s, ctx.shuffle(openColumns(s.board))[0]!);
    if (Math.max(...s.score) >= WIN_ROUNDS || s.round >= MAX_ROUNDS) {
      ctx.metric('rounds', s.round);
      return ctx.finish();
    }
    s.starter = s.turn = other(s.starter);
    s.round++;
    s.board = emptyBoard();
    s.phase = 'play';
    s.last = s.line = s.winner = null;
    ctx.timer(TURN_MS, s.sides[s.turn]);
  },

  view: ({ starter: _, ...view }): View => view,
  scores: (s) => Object.fromEntries(s.sides.map((id, i) => [id, s.score[i]!])),
});

function drop(ctx: Ctx, s: State, col: number) {
  const cell = landing(s.board, col);
  if (cell < 0) return;
  s.board[cell] = s.turn;
  s.last = cell;
  s.line = lineThrough(s.board, cell);
  if (!s.line && openColumns(s.board).length) {
    s.turn = other(s.turn);
    return ctx.timer(TURN_MS, s.sides[s.turn]);
  }
  s.phase = 'over';
  if (s.line) {
    s.winner = s.turn;
    s.score[s.turn]++;
    ctx.metric('first', s.turn === s.starter ? 1 : 0);
  }
  ctx.metric('draws', s.line ? 0 : 1);
  ctx.metric('moves', s.board.filter((who) => who >= 0).length);
  ctx.timer(OVER_MS);
}
