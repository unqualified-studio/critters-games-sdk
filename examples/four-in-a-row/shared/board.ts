export const COLS = 7;
export const ROWS = 6;
export const NEED = 4;
export const WIN_ROUNDS = 2;

export type Side = 0 | 1;
/** Поле по строкам сверху вниз: 0 и 1 - зверьки сторон, -1 - пусто. */
export type Board = number[];

/** Что видит экран. Тип общий, чтобы правила и экран не разошлись. */
export type View = {
  phase: 'play' | 'over';
  sides: string[];
  turn: Side;
  round: number;
  board: Board;
  /** Куда упал последний зверёк. */
  last: number | null;
  /** Линия, которая принесла раунд. */
  line: number[] | null;
  /** Кто взял раунд. null - ничья или раунд ещё идёт. */
  winner: Side | null;
  score: [number, number];
};

export const emptyBoard = (): Board => Array<number>(COLS * ROWS).fill(-1);
export const other = (side: Side): Side => (side === 0 ? 1 : 0);

/** Клетка, куда упадёт зверёк, или -1, если столбец полон. */
export function landing(b: Board, col: number): number {
  for (let r = ROWS - 1; r >= 0; r--) if (b[r * COLS + col] === -1) return r * COLS + col;
  return -1;
}

export const openColumns = (b: Board) => Array.from({ length: COLS }, (_, c) => c).filter((c) => landing(b, c) >= 0);

/** Клетки собранной линии, проходящей через cell, или null. */
export function lineThrough(b: Board, cell: number): number[] | null {
  const who = b[cell];
  if (who === undefined || who < 0) return null;
  const r0 = Math.floor(cell / COLS), c0 = cell % COLS;
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]] as const) {
    const cells = [cell];
    for (const s of [1, -1]) {
      for (let k = 1; ; k++) {
        const r = r0 + dr * k * s, c = c0 + dc * k * s;
        if (r < 0 || r >= ROWS || c < 0 || c >= COLS || b[r * COLS + c] !== who) break;
        cells.push(r * COLS + c);
      }
    }
    if (cells.length >= NEED) return cells;
  }
  return null;
}
