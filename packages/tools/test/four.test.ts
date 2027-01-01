import { expect, test } from 'bun:test';
import { join } from 'node:path';
import game from '../examples/four-in-a-row/server/index.ts';
import robot, { chooseColumn } from '../examples/four-in-a-row/server/robot.ts';
import { COLS, type Board, type Side, type View, emptyBoard, landing, lineThrough, openColumns } from '../examples/four-in-a-row/shared/board.ts';
import { Match } from '@unqualified-studio/critters-sdk/engine';
import { parseManifest } from '@unqualified-studio/critters-sdk/manifest';

const { manifest } = parseManifest(await Bun.file(join(import.meta.dir, '../examples/four-in-a-row/game.json')).json());
const people = [{ id: 'p1', name: 'Аня', color: 0, robot: false }, { id: 'p2', name: 'Боря', color: 1, robot: false }];
const fill = (moves: [Side, number][]) => {
  const b = emptyBoard();
  for (const [side, col] of moves) b[landing(b, col)] = side;
  return b;
};
const seeded = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

test('линии находятся во всех направлениях и не переходят через край поля', () => {
  expect(lineThrough(fill([[0, 1], [0, 2], [0, 3], [0, 4]]), 5 * COLS + 2)).toHaveLength(4);
  expect(lineThrough(fill([[0, 6], [0, 6], [0, 6], [0, 6]]), 2 * COLS + 6)).toHaveLength(4);
  const up = fill([[0, 0], [1, 1], [0, 1], [1, 2], [1, 2], [0, 2], [1, 3], [1, 3], [1, 3], [0, 3]]);
  expect(lineThrough(up, 5 * COLS)!.toSorted((a, b) => a - b)).toEqual([17, 23, 29, 35]);
  const edge = emptyBoard();
  for (const i of [33, 34, 35, 36]) edge[i] = 0;
  expect(lineThrough(edge, 34)).toBeNull();
});

test('матч идёт до двух побед, раунды начинают по очереди, чужой ход не принимается', () => {
  let now = 0;
  const m = Match.start(game, manifest!, null, { players: people, online: ['p1', 'p2'], seed: 7 }, now);
  const view = () => m.frame('p1').v as View;
  const first = view().turn;
  m.action(view().sides[1 - first]!, 'drop', { col: 0 }, now);
  expect(view().last).toBeNull();
  // p1 строит столбец 0, p2 роняет в столбец 6 и иногда в 5.
  const play = () => {
    while (view().phase === 'play') {
      const { turn, sides, board } = view();
      const theirs = board.filter((x) => x === 1).length;
      m.action(sides[turn]!, 'drop', { col: turn === 0 ? 0 : theirs % 2 ? 5 : 6 }, (now += 500));
    }
  };
  play();
  expect(view()).toMatchObject({ winner: 0, score: [1, 0] });
  m.tick((now += 3_300));
  expect(view()).toMatchObject({ round: 2, turn: 1 - first, last: null, line: null });
  play();
  m.tick((now += 3_300));
  const { result } = m.take();
  expect(result!.standings.map((s) => [s.id, s.score, s.place])).toEqual([['p1', 2, 1], ['p2', 0, 2]]);
  expect(result!.metrics.rounds).toEqual({ n: 1, total: 2 });
});

test('робот берёт победу, закрывает угрозу и уверенно обыгрывает случайные ходы', () => {
  const never = () => 1;
  expect(chooseColumn(fill([[1, 0], [1, 1], [1, 2], [0, 6], [0, 6], [0, 6]]), 1, never)).toBe(3);
  expect(chooseColumn(fill([[0, 6], [0, 6], [0, 6], [1, 0], [1, 1]]), 1, never)).toBe(6);
  const random = seeded(42);
  let wins = 0;
  for (let n = 0; n < 20; n++) {
    const b: Board = emptyBoard();
    for (let side: Side = n % 2 ? 1 : 0; openColumns(b).length; side = side ? 0 : 1) {
      const open = openColumns(b);
      const cell = landing(b, side ? chooseColumn(b, 1, random) : open[Math.floor(random() * open.length)]!);
      b[cell] = side;
      if (lineThrough(b, cell)) { wins += side; break; }
    }
  }
  expect(wins).toBeGreaterThanOrEqual(18);
});

test('робот отвечает на ход человека', () => {
  const m = Match.start(game, manifest!, robot, { players: [people[0]!, { ...people[1]!, robot: true }], online: ['p1'], seed: 3 }, 0);
  m.tick(2_000);
  const before = (m.frame('p1').v as View).board.filter((x) => x === 1).length;
  m.action('p1', 'drop', { col: 0 }, 2_000);
  m.tick(4_000);
  expect((m.frame('p1').v as View).board.filter((x) => x === 1).length).toBe(before + 1);
});
