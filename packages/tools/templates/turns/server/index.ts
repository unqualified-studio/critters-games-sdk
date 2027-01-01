import { int, rules } from '@unqualified-studio/critters-sdk';
import { type View, freeCells, winLine } from '../shared/board.ts';

type State = View & { over: boolean };

const TURN_MS = 20_000;
/** Столько показываем последний ход, прежде чем закончить матч. */
const LAST_LOOK_MS = 2_000;

const { action, defineGame } = rules<State>();

export default defineGame({
  start(ctx) {
    const first = ctx.shuffle(ctx.present)[0]!;
    ctx.timer(TURN_MS, first);
    return { cells: Array(9).fill(null), turn: first, line: null, over: false };
  },

  actions: {
    put: action({ cell: int(0, 8) }, (ctx, s, me, { cell }) => {
      if (s.over || s.turn !== me || s.cells[cell] !== null) return;
      put(ctx, s, cell);
    }),
  },

  timeout(ctx, s) {
    if (s.over) return ctx.finish();
    // Игрок задумался: ходим за него.
    put(ctx, s, ctx.shuffle(freeCells(s.cells))[0]!);
  },

  view: ({ cells, turn, line }): View => ({ cells, turn, line }),

  scores: (s) => {
    const winner = s.line && s.cells[s.line[0]!];
    return Object.fromEntries(['p1', 'p2'].map((id) => [id, id === winner ? 1 : 0]));
  },
});

type Ctx = Parameters<ReturnType<typeof defineGame>['start']>[0];

function put(ctx: Ctx, s: State, cell: number) {
  s.cells[cell] = s.turn;
  s.line = winLine(s.cells);
  if (s.line || !freeCells(s.cells).length) {
    s.over = true;
    ctx.metric('draws', s.line ? 0 : 1);
    ctx.metric('moves', 9 - freeCells(s.cells).length);
    ctx.timer(LAST_LOOK_MS);
  } else {
    s.turn = ctx.players.find((p) => p.id !== s.turn)!.id;
    ctx.timer(TURN_MS, s.turn);
  }
}
