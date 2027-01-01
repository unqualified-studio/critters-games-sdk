import { Match, WARMUP_MS } from '@unqualified-studio/critters-sdk/engine';
import type { GameModule } from '@unqualified-studio/critters-sdk/check';
import { type GameFont, type MatchView, critterUrl, mountMatch } from '@unqualified-studio/critters-sdk/host';
import { LANGS, LANG_NAMES, type Lang, type Manifest, langOf, localize } from '@unqualified-studio/critters-sdk/manifest';
import type { ScreenPlayer } from '@unqualified-studio/critters-sdk/engine';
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

const TEXT: Record<Lang, { you: string; robot: string; foes: string; play: string; alone: string; note: string; again: string; about: string; how: string; together: string }> = {
  en: { you: 'You', robot: 'Robot', foes: 'Opponents', play: 'Play with a robot', alone: 'Play', note: 'Trial, version {v}. Points are not saved to a profile.', again: 'Play again', about: 'About the game', how: 'How to play', together: 'Together' },
  ru: { you: 'Вы', robot: 'Робот', foes: 'Сколько соперников', play: 'Играть с роботом', alone: 'Играть', note: 'Проба игры, версия {v}. Очки в профиль не идут.', again: 'Сыграть ещё', about: 'Об игре', how: 'Как играем', together: 'Вместе' },
  uz: { you: 'Siz', robot: 'Robot', foes: 'Raqiblar soni', play: 'Robot bilan oʻynash', alone: 'Oʻynash', note: 'Oʻyin namunasi, {v} versiya. Ochkolar profilga yozilmaydi.', again: 'Yana oʻynash', about: 'Oʻyin haqida', how: 'Qanday oʻynaymiz', together: 'Birga' },
};
let lang = langOf(new URLSearchParams(location.search).get('lang') ?? navigator.language);

let fonts: GameFont[] = [];
let match: Match | null = null;
let view: MatchView | null = null;
let timer = 0;

/** Вы и роботы. */
const seats = (total: number, team = 0): ScreenPlayer[] => Array.from({ length: total }, (_, i) =>
  ({ id: `p${i + 1}`, name: i === 0 ? TEXT[lang].you : i === 1 ? TEXT[lang].robot : `${TEXT[lang].robot} ${i}`, color: i, robot: i > 0, avatar: critterUrl(i), online: true, ...(team && { team: Math.floor(i / team) }) }));
const least = manifest.robot ? Math.max(2, manifest.players.min) : 1;
/** Составы: сначала команды, если они есть, потом каждый за себя. */
const size = manifest.robot ? manifest.players.teams : 0;
const crews: { total: number; team: number }[] = [
  ...(size ? Array.from({ length: manifest.players.max / size }, (_, i) => ({ total: (i + 1) * size, team: size })).filter((c) => c.total >= least) : []),
  ...Array.from({ length: Math.max(1, manifest.players.max - least + 1) }, (_, i) => ({ total: least + i, team: 0 })),
];
let crew = crews[0]!;
let players = seats(crew.total, crew.team);
const crewName = (c: typeof crew) => (c.team && c.total === c.team ? TEXT[lang].together : size ? Array(c.team ? c.total / c.team : c.total).fill(c.team || 1).join(':') : String(c.total - 1));

// Если игра на компанию, соперников можно выбрать.
if (manifest.robot && manifest.players.max > least) {
  const box = document.createElement('fieldset');
  box.className = 'foes';
  if (size) box.classList.add('crews');
  box.innerHTML = `<legend id="foes"></legend>${crews.map((_, i) => `<label><input type="radio" name="foes" value="${i}"${i ? '' : ' checked'}><span></span></label>`).join('')}`;
  box.onchange = (e) => (crew = crews[Number((e.target as HTMLInputElement).value)]!);
  $('play').before(box);
}

/** Страница на выбранном языке. */
function speak() {
  const { title, about, rules } = localize(manifest, lang), t = TEXT[lang];
  document.documentElement.lang = lang;
  document.title = title;
  for (const [id, text] of Object.entries({ title, about, rules, play: manifest.robot ? t.play : t.alone, note: t.note.replace('{v}', manifest.version), foes: size ? t.how : t.foes })) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }
  document.querySelectorAll('.foes span').forEach((el, i) => (el.textContent = crewName(crews[i]!)));
  $('langs').replaceChildren(...LANGS.map((l) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = LANG_NAMES[l];
    b.ariaPressed = String(l === lang);
    b.onclick = () => { lang = l; speak(); };
    return b;
  }));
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
    players = seats(match.players.length, match.players[0]!.team === undefined ? 0 : size);
    match.connect(ME, true, now());
  } else {
    players = seats(crew.total, crew.team);
    match = Match.start(game, manifest, robot, { players: players.map(({ avatar: _, online: __, ...p }) => p), online: [ME], seed: crypto.getRandomValues(new Uint32Array(1))[0]!, warmup: WARMUP_MS }, now());
  }
  view = mountMatch($('match'), {
    src: 'about:blank', title: localize(manifest, lang).title, lang, mode: manifest.mode, hz: manifest.hz, fast: manifest.fast, me: ME, players, fonts, access: manifest.access,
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
  if (out.dirty || out.quick.length) view.frame(match.frame(ME));
  if (out.result) $('match').append(results({ ...out.result, metrics: {} }, ME, players, lang, [[TEXT[lang].again, () => play()], [TEXT[lang].about, home]]));
  const at = match.nextWake();
  if (at !== null) timer = window.setTimeout(() => { match?.tick(now()); flush(); }, Math.max(0, at - now()));
}

// Свернули страницу - время на ход не идёт, как при потере связи.
document.addEventListener('visibilitychange', () => {
  match?.connect(ME, !document.hidden, now());
  flush();
});
$('play').onclick = () => play();
speak();

fonts = await loadFonts();
hot?.snapshot?.(() => (match && !match.over ? { copy: match.snapshot() } : null));
const boot = (saved: Saved) => { if (saved?.copy) play(saved.copy); };
if (hot?.ready) hot.ready(boot);
