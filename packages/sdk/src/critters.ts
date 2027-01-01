/** Цвета игроков: у зверька, фишки и в счёте один и тот же. */
export const PLAYER_COLORS = ['#ff4f4a', '#3f8cff', '#38c95c', '#a873ff', '#ff9a2e', '#1fc8c4', '#ff72b6', '#f5c62c'];
const EDGE = ['#b8232c', '#1c57c4', '#1a8a40', '#6c3bc4', '#c4620c', '#0c8488', '#c23a80', '#b58406'];
const INK = '#191a1f';

export type Mood = 'calm' | 'happy' | 'sleep' | 'sad' | 'fierce';

const ROUND = 'M50 24C74 24 89 38 89 59S73 92 50 92 11 80 11 59 26 24 50 24Z';
const SQUARE = 'M32 26H68C80 26 87 33 87 45V73C87 85 80 92 68 92H32C20 92 13 85 13 73V45C13 33 20 26 32 26Z';
const GHOST = 'M50 20C74 20 87 36 87 58V90C80 96 74 84 66 90 60 96 56 84 50 90 44 96 40 84 34 90 26 84 20 96 13 90V58C13 36 26 20 50 20Z';
const BODIES = [ROUND, SQUARE, ROUND, ROUND, ROUND, GHOST, ROUND, ROUND];

/** Уши, рога и прочее: рисуются позади тела. */
const EXTRAS: ((c: string, e: string) => string)[] = [
  () => '<path d="M20 42C8 32 8 16 14 6 22 18 32 22 42 27ZM80 42C92 32 92 16 86 6 78 18 68 22 58 27Z" fill="#ffe3b0"/>',
  (c, e) => `<path d="M50 30V12" stroke="${e}" stroke-width="6"/><circle cx="50" cy="10" r="8" fill="#ffd93b"/><path d="M8 52h10v18H8zM82 52h10v18H82z" fill="${c}"/>`,
  (c) => `<circle cx="29" cy="28" r="18" fill="${c}"/><circle cx="71" cy="28" r="18" fill="${c}"/>`,
  (c) => `<path d="M22 40L20 14 36 25 42 5 53 22 66 7 67 26 84 17 78 42Z" fill="${c}"/>`,
  (c, e) => `<path d="M15 48L16 8 46 30ZM85 48L84 8 54 30Z" fill="${c}" stroke="${c}" stroke-width="5" stroke-linejoin="round"/><path d="M23 34L23 20 34 29ZM77 34L77 20 66 29Z" fill="${e}"/>`,
  () => '',
  (c, e) => `<path d="M24 40C12 14 20-2 30 0S44 18 42 34ZM76 40C88 14 80-2 70 0S56 18 58 34Z" fill="${c}"/><path d="M28 28C23 14 27 6 31 8S37 20 36 30ZM72 28C77 14 73 6 69 8S63 20 64 30Z" fill="${e}"/>`,
  (c, e) => `<circle cx="21" cy="30" r="15" fill="${c}"/><circle cx="79" cy="30" r="15" fill="${c}"/><circle cx="21" cy="30" r="7" fill="${e}"/><circle cx="79" cy="30" r="7" fill="${e}"/>`,
];

function face(kind: number, mood: Mood): string {
  const eyes = kind === 2 ? [[29, 29, 11], [71, 29, 11]] : kind === 3 ? [[50, 50, 17]] : [[34, 53, 11], [66, 53, 11]];
  const line = `fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"`;
  const look = eyes.map(([x = 0, y = 0, r = 0]) =>
    mood === 'happy' ? `<path d="M${x - r + 1} ${y + 4}Q${x} ${y - r - 3} ${x + r - 1} ${y + 4}" ${line}/>`
    : mood === 'sleep' ? `<path d="M${x - r + 1} ${y}Q${x} ${y + r - 2} ${x + r - 1} ${y}" ${line}/>`
    : `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/><circle cx="${x}" cy="${y + (mood === 'sad' ? r * 0.35 : 0)}" r="${r * 0.55}" fill="${INK}"/><circle cx="${x - r * 0.2}" cy="${y - r * 0.2}" r="${r * 0.18}" fill="#fff"/>`).join('');
  const brows = mood !== 'fierce' ? '' : kind === 3 ? `<path d="M32 34L50 42 68 34" ${line}/>`
    : `<path d="M${eyes[0]![0]! - 12} ${eyes[0]![1]! - 15}L${eyes[0]![0]! + 11} ${eyes[0]![1]! - 7}M${eyes[1]![0]! + 12} ${eyes[1]![1]! - 15}L${eyes[1]![0]! - 11} ${eyes[1]![1]! - 7}" ${line}/>`;
  const mouth = {
    happy: `<path d="M34 66H66C66 80 59 86 50 86S34 80 34 66Z" fill="${INK}"/><path d="M41 80C44 75 56 75 59 80 56 85 44 85 41 80Z" fill="#ff7d8a"/>`,
    fierce: `<path d="M34 70H66V80H34Z" fill="#fff" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/><path d="M42 70V80M50 70V80M58 70V80" stroke="${INK}" stroke-width="3"/>`,
    sad: `<path d="M39 80Q50 69 61 80" ${line}/>`,
    sleep: `<ellipse cx="50" cy="75" rx="5" ry="6" fill="${INK}"/>`,
    calm: `<path d="M38 71Q50 82 62 71" ${line}/>`,
  }[mood];
  // Класс нужен странице, чтобы зверёк моргал.
  return `<g class="eyes">${look}</g>${brows}${mouth}`;
}

/** Содержимое без <svg>, поле 100×100. */
export function critterShape(kind: number, mood: Mood = 'calm'): string {
  const c = PLAYER_COLORS[kind]!, e = EDGE[kind]!, body = BODIES[kind]!;
  return `${EXTRAS[kind]!(c, e)}<path d="${body}" fill="${e}" transform="translate(0 5)"/><path d="${body}" fill="${c}"/>`
    + `<ellipse cx="29" cy="37" rx="9" ry="5" fill="#fff" opacity=".4" transform="rotate(-38 29 37)"/>${face(kind, mood)}`;
}

/** Шайба говорит за приложение: «пока тихо», «подключаемся». */
export const puckShape = (mood: Mood = 'fierce') =>
  '<circle cx="50" cy="56" r="42" fill="#0b0c12"/><circle cx="50" cy="50" r="42" fill="#343a5c"/><circle cx="50" cy="50" r="34" fill="#434b75"/>'
  + `<path d="M22 34A34 34 0 0 1 48 16" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".5"/><g transform="translate(0 -6)">${face(-1, mood)}</g>`;

export const critterUrl = (kind: number, mood?: Mood) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${critterShape(kind, mood)}</svg>`)}`;
