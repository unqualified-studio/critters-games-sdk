import { type GameFont, type Mood, critterShape } from '@unqualified-studio/critters-sdk/host';
import type { Lang } from '@unqualified-studio/critters-sdk/manifest';
import type { MatchResult, ScreenPlayer } from '@unqualified-studio/critters-sdk/engine';

const CROWN = '<svg class="crown" viewBox="0 0 60 40"><path d="M4 8L18 20 30 2 42 20 56 8 50 38H10Z" fill="#ffd93b" stroke="#c4860c" stroke-width="3" stroke-linejoin="round"/><circle cx="30" cy="27" r="4" fill="#ff4f4a"/></svg>';
/** Те же диапазоны, что в look.css: шрифт приложения получает и окно игры. */
const FONTS = [['cyrillic', 'U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116'], ['latin', 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+2000-206F, U+20AC, U+2122, U+2212']] as const;

export const loadFonts = (): Promise<GameFont[]> =>
  Promise.all(FONTS.map(async ([name, range]) => ({ data: await (await fetch(`fonts/${name}.woff2`)).arrayBuffer(), range })));

export const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });
export const button = (parent: Element, text: string, fn: () => void, cls = 'btn') => {
  const b = make('button', cls, text);
  b.type = 'button';
  b.onclick = fn;
  parent.append(b);
  return b;
};
export const critter = (kind: number, mood?: Mood) => `<svg class="hero" viewBox="0 0 100 100" aria-hidden="true">${critterShape(kind, mood)}</svg>`;

const RESULTS: Record<Lang, { done: string; draw: string; won: string; winner(name: string): string; you: string; left: string }> = {
  en: { done: 'Done!', draw: 'It’s a draw', won: 'You won!', winner: (n) => `${n} wins`, you: 'you', left: 'left' },
  ru: { done: 'Готово!', draw: 'Ничья', won: 'Вы победили!', winner: (n) => `Победа: ${n}`, you: 'вы', left: 'вышел' },
  uz: { done: 'Tayyor!', draw: 'Durang', won: 'Siz yutdingiz!', winner: (n) => `Gʻolib: ${n}`, you: 'siz', left: 'chiqib ketdi' },
};

/** Итоги как в приложении, но с метриками игры. */
export function results({ standings, metrics }: Pick<MatchResult, 'standings' | 'metrics'>, me: string, players: ScreenPlayer[], lang: Lang, buttons: [text: string, fn: () => void][]) {
  const t = RESULTS[lang];
  const who = (id: string) => players.find((p) => p.id === id)!;
  const winners = standings.filter((s) => s.place === 1);
  // Победила команда: счёт у своих один, но это не ничья.
  const team = who(winners[0]?.id ?? me)?.team, crew = team !== undefined && winners.every((s) => who(s.id).team === team);
  const title = standings.length === 1 || (crew && winners.length === standings.length) ? t.done : crew && winners.some((s) => s.id === me) ? t.won : winners.length > 1 ? t.draw : winners[0]?.id === me ? t.won : winners[0] ? t.winner(who(winners[0].id).name) : t.done;
  const done = make('div', 'done');
  done.append(make('h2', '', title));
  const podium = make('div', 'podium');
  podium.ariaHidden = 'true';
  const top = standings.slice(0, 3);
  // Победитель стоит в середине.
  for (const s of top.length === 3 ? [top[1]!, top[0]!, top[2]!] : top) {
    const step = make('div', `step step-${s.place}`);
    step.innerHTML = `${s.place === 1 ? CROWN : ''}${critter(who(s.id).color, s.place === 1 ? 'happy' : 'sad')}<b>${s.place}</b>`;
    podium.append(step);
  }
  const rows = make('ol', 'rows');
  for (const s of standings) {
    const li = make('li', '');
    li.append(make('i', '', String(s.place)), make('span', '', `${who(s.id).name}${s.id === me && who(s.id).name.toLowerCase() !== t.you ? ` (${t.you})` : ''}`));
    if (s.left) li.append(make('i', '', t.left));
    li.append(make('b', '', String(s.score)));
    rows.append(li);
  }
  done.append(podium, rows);
  const own = Object.entries(metrics);
  if (own.length) {
    const list = make('div', 'metrics');
    for (const [k, x] of own) list.append(make('span', '', `${k}: ${x.n} раз, сумма ${x.total}`));
    done.append(list);
  }
  buttons.forEach(([text, fn], i) => button(done, text, fn, i ? 'btn' : 'btn main'));
  return done;
}
