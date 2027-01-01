import { type GameFont, type MatchView, critterShape, critterUrl, mountMatch, puckShape } from '@unqualified-studio/critters-sdk/host';
import { LANGS, type Lang, localize } from '@unqualified-studio/critters-sdk/manifest';
import type { ScreenPlayer, TopRow } from '@unqualified-studio/critters-sdk/engine';
import { button, critter, loadFonts, make, results } from './parts.ts';
import type { FromPage, ToPage } from './protocol.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
type Unit = { view: MatchView; el: HTMLElement; online: boolean; reload(): void };
let units = new Map<string, Unit>();
let players: ScreenPlayer[] = [];
let ws: WebSocket;
let run = 0;
let fonts: GameFont[] = [];
const SIZES: Record<string, number> = { 320: 568, 360: 640, 390: 844 };
const asked = new URLSearchParams(location.search);
const wanted = (key: string, list: readonly string[], other: string) => (list.includes(asked.get(key) ?? '') ? asked.get(key)! : other);
let first = asked.get('players');
let count = '2';
let lag = Number(wanted('lag', ['0', '60', '120', '250'], '0'));
let lang = wanted('lang', LANGS, 'ru') as Lang;
/** Лучшее каждого, пока открыт симулятор. */
const best = new Map<string, number>();

/** Таблица лучших как на платформе. Соседей придумываем вокруг своего результата, чтобы было видно список. */
async function top(me: string): Promise<TopRow[]> {
  const mine = best.get(me) ?? 0;
  const others = [2, 1.5, 1.2, 0.7, 0.4].map((k, i) => ({ name: ['Марат', 'Лола', 'Тимур', 'Ника', 'Самый храпящий человек'][i]!, avatar: critterUrl(i + 2), score: Math.ceil((mine || 20) * k), me: false }));
  const list = mine ? [...others, { ...players.find((p) => p.id === me)!, score: mine, me: true }] : others;
  return list.sort((a, b) => b.score - a.score).map(({ name, avatar, score, me }, i) => ({ place: i + 1, name, avatar, score, me }));
}

/** Задержка сети в одну сторону. Порядок сообщений сохраняется, как в WebSocket. */
const later = (fn: () => void) => (lag ? setTimeout(fn, lag) : fn());
const send = (m: FromPage) => ws.readyState === 1 && ws.send(JSON.stringify(m));
function keep(key: string, value: string) {
  asked.set(key, value);
  history.replaceState(null, '', `?${asked}`);
}
function resize(width: string) {
  $('phones').style.setProperty('--w', `${width}px`);
  $('phones').style.setProperty('--h', `${SIZES[width]}px`);
}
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
  const open = () => {
    const view = mountMatch(screen, {
      src: `/game?${m.run}`, title: localize(m.manifest, lang).title, lang, mode: m.manifest.mode, hz: m.manifest.hz, fast: m.manifest.fast, me: p.id, players, fonts, access: m.manifest.access,
      send: (x) => unit.online && later(() => send({ ...x, id: p.id })),
      onExit: () => send({ t: 'leave', id: p.id }),
      top: players.length === 1 ? () => top(p.id) : undefined,
      onError: (text) => { console.error(text); fail(`Экран игры, ${p.name}:\n${text}`); },
    });
    view.ping(lag * 2);
    return view;
  };
  const line = button(tools, 'Обрыв', () => {
    unit.online = !unit.online;
    line.textContent = unit.online ? 'Обрыв' : 'Вернуть связь';
    line.classList.toggle('main', !unit.online);
    mood();
    unit.view.online(unit.online);
    send({ t: 'online', id: p.id, on: unit.online });
  });
  const reload = () => {
    unit.view.destroy();
    unit.view = open();
    unit.view.online(unit.online);
    if (!unit.online) return;
    send({ t: 'online', id: p.id, on: false });
    send({ t: 'online', id: p.id, on: true });
  };
  button(tools, 'Обновить', reload);
  button(tools, 'Выйти', () => send({ t: 'leave', id: p.id }));
  const unit: Unit = { view: open(), el: screen, online: true, reload };
  mood();
  units.set(p.id, unit);
}

function receive(m: ToPage) {
  switch (m.t) {
    case 'start': {
      fail(null);
      const { min, max, options, teams } = m.manifest.players;
      document.title = `${m.manifest.title} - симулятор Critters`;
      $('title').textContent = m.manifest.title;
      $('version').textContent = `${m.manifest.id} ${m.manifest.version}`;
      count = m.setup.solo ? 'solo' : `${m.setup.players}${m.setup.teams ? 't' : ''}`;
      const sizes = (options.length ? options : Array.from({ length: max - min + 1 }, (_, i) => min + i)).map((n): [string, string] => [String(n), String(n)]);
      for (let n = teams; teams && n <= max; n += teams) if (n >= min) sizes.push([`${n}t`, n === teams ? 'Одна команда' : Array(n / teams).fill(teams).join(' на ')]);
      choice('count', m.manifest.robot ? [...sizes, ['solo', 'С роботом']] : sizes, count, (v) => { count = v; keep('players', v); fresh(); });
      showChecks(m.checks);
      if (m.run === run) return;
      const start = first;
      first = null;
      if (start && start !== count && (sizes.some(([v]) => v === start) || (start === 'solo' && m.manifest.robot))) {
        count = start;
        return fresh();
      }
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
      if (players.length === 1 && !m.result.unranked) for (const s of m.result.standings) best.set(s.id, Math.max(best.get(s.id) ?? 0, s.score));
      for (const [id, u] of units) u.el.append(results(m.result, id, players, lang, [['Ещё матч', fresh]]));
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

const fresh = () => send({ t: 'new', players: count === 'solo' ? 2 : parseInt(count), solo: count === 'solo', teams: count.endsWith('t') });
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
choice('lag', [['0', 'Нет'], ['60', '60'], ['120', '120'], ['250', '250']], String(lag), (v) => {
  lag = Number(v);
  keep('lag', v);
  for (const u of units.values()) u.view.ping(lag * 2);
});
// Игра узнаёт язык при запуске, поэтому окна открываем заново.
choice('lang', LANGS.map((l): [string, string] => [l, l.toUpperCase()]), lang, (v) => {
  lang = v as Lang;
  keep('lang', v);
  for (const u of units.values()) u.reload();
});
document.body.classList.toggle('bare', asked.has('bare'));
const width = wanted('size', Object.keys(SIZES), '360');
resize(width);
choice('size', Object.entries(SIZES).map(([w, h]): [string, string] => [w, `${w}×${h}`]), width, (v) => {
  resize(v);
  keep('size', v);
});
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
fonts = await loadFonts();
connect();
