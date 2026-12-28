import { type GameFont, type MatchView, critterShape, type Mood, mountMatch, puckShape } from '../src/host/index.ts';
import type { MatchResult, ScreenPlayer } from '../src/types.ts';
import type { FromPage, ToPage } from './protocol.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
type Unit = { view: MatchView; el: HTMLElement; online: boolean };
const CROWN = '<svg class="crown" viewBox="0 0 60 40"><path d="M4 8L18 20 30 2 42 20 56 8 50 38H10Z" fill="#ffd93b" stroke="#c4860c" stroke-width="3" stroke-linejoin="round"/><circle cx="30" cy="27" r="4" fill="#ff4f4a"/></svg>';
/** Те же диапазоны, что в page.css: шрифт приложения получает и окно игры. */
const FONTS = [['cyrillic', 'U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116'], ['latin', 'U+0000-00FF, U+0131, U+0152-0153, U+2000-206F, U+20AC, U+2122, U+2212']] as const;
let units = new Map<string, Unit>();
let players: ScreenPlayer[] = [];
let ws: WebSocket;
let run = 0;
let fonts: GameFont[] = [];
let count = '2';
let lag = 0;

/** Задержка сети в одну сторону. Порядок сообщений сохраняется, как в WebSocket. */
const later = (fn: () => void) => (lag ? setTimeout(fn, lag) : fn());
const send = (m: FromPage) => ws.readyState === 1 && ws.send(JSON.stringify(m));
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const button = (parent: Element, text: string, fn: () => void, cls = 'btn') => {
  const b = make('button', cls, text);
  b.type = 'button';
  b.onclick = fn;
  parent.append(b);
  return b;
};
const critter = (kind: number, mood?: Mood) => `<svg class="hero" viewBox="0 0 100 100" aria-hidden="true">${critterShape(kind, mood)}</svg>`;

/** Ряд кнопок, из которых выбрана одна. */
function choice(id: string, list: [value: string, text: string][], value: string, pick: (value: string) => void) {
  const box = $(id);
  box.replaceChildren();
  for (const [v, text] of list) {
    button(box, text, () => {
      for (const b of box.children) b.ariaPressed = String(b === one);
      pick(v);
    }, '').ariaPressed = String(v === value);
    const one = box.lastElementChild!;
  }
}

function fail(text: string | null) {
  $('error').hidden = text === null;
  $('error').lastElementChild!.textContent = text;
}

function waiting(text: string) {
  for (const u of units.values()) u.view.destroy();
  units = new Map();
  const el = make('div', 'wait');
  el.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true">${puckShape('sleep')}</svg>`;
  el.append(make('p', '', text));
  $('phones').replaceChildren(el);
}

function phone(p: ScreenPlayer, i: number, m: ToPage & { t: 'start' }) {
  const el = make('section', 'unit');
  el.style.setProperty('--i', String(i));
  const tools = make('div', 'tools');
  const face = make('span', '');
  const screen = make('div', 'phone');
  tools.append(face, make('b', '', p.name));
  el.append(tools, screen);
  $('phones').append(el);
  const mood = () => { face.innerHTML = critter(p.color, unit.online ? 'happy' : 'sleep'); };
  const wide = m.manifest.orientation === 'landscape';
  screen.classList.toggle('lying', wide);
  const open = () => mountMatch(screen, {
    src: `/game?${m.run}`, title: m.manifest.title, mode: m.manifest.mode, hz: m.manifest.hz, fullscreen: m.manifest.fullscreen, orientation: m.manifest.orientation, me: p.id, players, fonts,
    send: (x) => unit.online && later(() => send({ ...x, id: p.id })),
    onExit: () => send({ t: 'leave', id: p.id }),
    onError: (text) => { console.error(text); fail(`Экран игры, ${p.name}:\n${text}`); },
  });
  const line = button(tools, 'Обрыв', () => {
    unit.online = !unit.online;
    line.textContent = unit.online ? 'Обрыв' : 'Вернуть связь';
    line.classList.toggle('main', !unit.online);
    mood();
    unit.view.online(unit.online);
    send({ t: 'online', id: p.id, on: unit.online });
  });
  // Так игру увидит тот, у кого приложение не повернулось вместе с телефоном.
  if (wide) button(tools, 'Повернуть', () => screen.classList.toggle('lying'));
  button(tools, 'Обновить', () => {
    unit.view.destroy();
    unit.view = open();
    send({ t: 'online', id: p.id, on: false });
    send({ t: 'online', id: p.id, on: true });
  });
  button(tools, 'Выйти', () => send({ t: 'leave', id: p.id }));
  const unit: Unit = { view: open(), el: screen, online: true };
  mood();
  units.set(p.id, unit);
}

/** Итоги как в приложении, но с метриками игры. */
function finish(me: string, { standings, metrics }: MatchResult) {
  const who = (id: string) => players.find((p) => p.id === id)!;
  const winners = standings.filter((s) => s.place === 1);
  const title = winners.length > 1 ? 'Ничья' : winners[0]?.id === me ? 'Вы победили!' : winners[0] ? `Победа: ${who(winners[0].id).name}` : 'Готово!';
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
    li.append(make('i', '', String(s.place)), make('span', '', `${who(s.id).name}${s.id === me ? ' (вы)' : ''}`));
    if (s.left) li.append(make('i', '', 'вышел'));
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
  button(done, 'Ещё матч', fresh, 'btn main');
  return done;
}

function receive(m: ToPage) {
  switch (m.t) {
    case 'start': {
      fail(null);
      const { min, max } = m.manifest.players;
      document.title = `${m.manifest.title} - симулятор Critters`;
      $('title').textContent = m.manifest.title;
      $('version').textContent = `${m.manifest.id} ${m.manifest.version}`;
      count = m.setup.solo ? 'solo' : String(m.setup.players);
      const sizes = Array.from({ length: max - min + 1 }, (_, i): [string, string] => [String(min + i), String(min + i)]);
      choice('count', m.manifest.robot ? [...sizes, ['solo', 'С роботом']] : sizes, count, (v) => { count = v; fresh(); });
      showChecks(m.checks);
      if (m.run === run) return;
      run = m.run;
      players = m.players;
      for (const u of units.values()) u.view.destroy();
      units = new Map();
      $('phones').replaceChildren();
      players.filter((p) => !p.robot).forEach((p, i) => phone(p, i, m));
      return;
    }
    case 'error':
      fail(m.error);
      return;
    case 'checks': return showChecks(m.list);
    case 'players':
      players = m.players;
      for (const u of units.values()) if (u.online) u.view.players(players);
      return;
    case 'frame': return later(() => units.get(m.id)?.online && units.get(m.id)!.view.frame(m.f));
    case 'event': return later(() => units.get(m.id)?.online && units.get(m.id)!.view.event(m.e));
    case 'state':
      $('state').textContent = JSON.stringify(m.state, null, 2);
      return;
    case 'log': {
      const el = $('log');
      el.textContent = m.log.join('\n');
      el.scrollTop = el.scrollHeight;
      return;
    }
    case 'result':
      for (const [id, u] of units) u.el.append(finish(id, m.result));
  }
}

function showChecks(list: (ToPage & { t: 'checks' })['list']) {
  const bad = list.filter((c) => !c.ok && !c.warning).length;
  $('bad').hidden = !bad;
  $('bad').textContent = String(bad);
  $('checks').replaceChildren(...list.map((c, i) => {
    const li = make('li', c.ok ? '' : c.warning ? 'warn' : 'bad');
    li.style.setProperty('--i', String(i));
    const text = make('div', '', c.title);
    if (c.detail) text.append(make('small', '', c.detail));
    li.append(make('i', '', c.ok ? '✓' : c.warning ? '!' : '×'), text);
    return li;
  }));
}

const fresh = () => send({ t: 'new', players: count === 'solo' ? 2 : Number(count), solo: count === 'solo' });
$('again').onclick = fresh;
$('restart').onclick = () => send({ t: 'restart' });
$('skip').onclick = () => send({ t: 'skip' });
for (const tab of document.querySelectorAll<HTMLElement>('[data-tab]')) {
  tab.onclick = () => {
    for (const t of document.querySelectorAll<HTMLElement>('[data-tab]')) {
      t.ariaSelected = String(t === tab);
      $(t.dataset.tab!).hidden = t !== tab;
    }
  };
}

$('logo').innerHTML = ([[1, 0, 24, 0.7], [2, 62, 24, 0.7], [0, 22, 9, 0.88]] as const)
  .map(([kind, x, y, k]) => `<g transform="translate(${x} ${y}) scale(${k})"><g class="buddy buddy-${kind}">${critterShape(kind, 'happy')}</g></g>`).join('');
$('error').firstElementChild!.innerHTML = puckShape('sad');
choice('lag', [['0', 'Нет'], ['60', '60'], ['120', '120'], ['250', '250']], '0', (v) => { lag = Number(v); });
waiting('Собираем игру…');

function connect() {
  ws = new WebSocket(`ws://${location.host}/ws`);
  ws.onmessage = (e) => receive(JSON.parse(e.data));
  ws.onclose = () => {
    if (run) waiting('Симулятор остановлен. Запустите его снова, страница подключится сама.');
    run = 0;
    setTimeout(connect, 600);
  };
}
fonts = await Promise.all(FONTS.map(async ([name, range]) => ({ data: await (await fetch(`/fonts/${name}.woff2`)).arrayBuffer(), range })));
connect();
