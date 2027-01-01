import { defineRobot } from '@unqualified-studio/critters-sdk';
import { type View, freeCells, winLine } from '../shared/board.ts';

export default defineRobot<View>({
  think({ cells, turn, line }, me, { random }) {
    const free = freeCells(cells);
    if (turn !== me || line || !free.length) return null;
    const wins = (who: string) => free.find((i) => winLine(cells.map((c, j) => (j === i ? who : c))));
    const rival = cells.find((c) => c !== null && c !== me) ?? 'rival';
    const cell = wins(me) ?? wins(rival) ?? free[Math.floor(random() * free.length)]!;
    return { act: 'put', payload: { cell }, wait: 600 + random() * 900, key: `${free.length}` };
  },
});
