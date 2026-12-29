import { Match, WARMUP_MS } from '../src/engine/match.ts';
import type { GameModule } from '../src/check.ts';
import { type GameFont, type MatchView, critterUrl, mountMatch } from '../src/host/index.ts';
import type { Manifest } from '../src/manifest.ts';
import type { ScreenPlayer } from '../src/types.ts';
import { loadFonts, results } from './parts.ts';

/**
 * Игра без сервера: движок, правила и робот работают прямо на странице.
 * Собирает её critters demo, чтобы показать игру по ссылке.
 */
type Saved = { copy: string } | null;
type Hot = { ready?(fn: (saved: Saved) => void): void; snapshot?(fn: () => Saved): void };

const $ = (id: string) => document.getElementById(id)!;
const manifest = JSON.parse($('manifest').textContent!) as Manifest;
const { game, robot } = await import(new URL('./rules.js', location.href).href) as GameModule;
const hot = (window as { claude?: { hot?: Hot } }).claude?.hot;
const now = () => performance.now();
const ME = 'p1';

let fonts: GameFont[] = [];
let match: Match | null = null;
let view: MatchView | null = null;
let timer = 0;

/** Вы и роботы. */
const seats = (total: number): ScreenPlayer[] => Array.from({ length: total }, (_, i) =>
  ({ id: `p${i + 1}`, name: i === 0 ? 'Вы' : i === 1 ? 'Робот' : `Робот ${i}`, color: i, robot: i > 0, avatar: critterUrl(i), online: true }));
const least = manifest.robot ? Math.max(2, manifest.players.min) : 1;
let players = seats(least);

// Если игра на компанию, соперников можно выбрать.
if (manifest.robot && manifest.players.max > least) {
  const box = document.createElement('fieldset');
  box.className = 'foes';
  box.innerHTML = `<legend>Сколько соперников</legend>${Array.from({ length: manifest.players.max - least + 1 }, (_, i) => `<label><input type="radio" name="foes" value="${least + i}"${i ? '' : ' checked'}><span>${least + i - 1}</span></label>`).join('')}`;
  box.onchange = (e) => (players = seats(Number((e.target as HTMLInputElement).value)));
  $('play').before(box);
}

function home() {
  clearTimeout(timer);
  view?.destroy();
  view = match = null;
  $('match').replaceChildren();
  $('match').hidden = true;
  $('home').hidden = false;
}

function play(copy?: string) {
  home();
  $('home').hidden = true;
  $('match').hidden = false;
  if (copy) {
    match = Match.restore(game, manifest, robot, copy, now());
    players = seats(match.players.length);
    match.connect(ME, true, now());
  } else match = Match.start(game, manifest, robot, { players: players.map(({ avatar: _, online: __, ...p }) => p), online: [ME], seed: crypto.getRandomValues(new Uint32Array(1))[0]!, warmup: WARMUP_MS }, now());
  view = mountMatch($('match'), {
    src: 'about:blank', title: manifest.title, mode: manifest.mode, hz: manifest.hz, me: ME, players, fonts, access: manifest.access,
    send(m) {
      if (!match) return;
      if (m.t === 'act') match.action(ME, m.a, m.p, now());
      else match.input(ME, m.s, m.v);
      flush();
    },
    onExit: home,
    onError: (text) => console.error(text),
  });
  // Своя игра на своей странице: песочница здесь не нужна, а в некоторых окнах она не даёт загрузить файл.
  const frame = $('match').querySelector('iframe')!;
  frame.removeAttribute('sandbox');
  frame.src = 'game.html';
  flush();
}

function flush() {
  clearTimeout(timer);
  if (!match || !view) return;
  const out = match.take();
  for (const e of out.errors) console.error(e);
  for (const { to, e } of out.events) if (!to || to.includes(ME)) view.event(e);
  if (out.dirty) view.frame(match.frame(ME));
  if (out.result) $('match').append(results({ ...out.result, metrics: {} }, ME, players, [['Сыграть ещё', () => play()], ['Об игре', home]]));
  const at = match.nextWake();
  if (at !== null) timer = window.setTimeout(() => { match?.tick(now()); flush(); }, Math.max(0, at - now()));
}

// Свернули страницу - время на ход не идёт, как при потере связи.
document.addEventListener('visibilitychange', () => {
  match?.connect(ME, !document.hidden, now());
  flush();
});
$('play').onclick = () => play();

fonts = await loadFonts();
hot?.snapshot?.(() => (match && !match.over ? { copy: match.snapshot() } : null));
const boot = (saved: Saved) => { if (saved?.copy) play(saved.copy); };
if (hot?.ready) hot.ready(boot);
