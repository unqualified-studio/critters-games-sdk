/** Что видит экран. Тип общий, чтобы правила и экран не разошлись. */
export type View = { cells: (string | null)[]; turn: string; line: number[] | null };

const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

export const winLine = (cells: View['cells']) =>
  LINES.find(([a, b, c]) => cells[a!] !== null && cells[a!] === cells[b!] && cells[a!] === cells[c!]) ?? null;

export const freeCells = (cells: View['cells']) => cells.flatMap((c, i) => (c === null ? [i] : []));
