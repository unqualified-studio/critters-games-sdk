import { type MatchView, mountMatch } from '../src/host/index.ts';
import type { ScreenPlayer } from '../src/types.ts';
import type { FromPage, ToPage } from './protocol.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const count = $<HTMLSelectElement>('count');
const lag = $<HTMLSelectElement>('lag');
type Unit = { view: MatchView; el: HTMLElement; online: boolean; button: HTMLButtonElement };
let units = new Map<string, Unit>();
let players: ScreenPlayer[] = [];
let ws: WebSocket;
let run = 0;

/** Задержка сети в одну сторону. Порядок сообщений сохраняется, как в WebSocket. */
const later = (fn: () => void) => (Number(lag.value) ? setTimeout(fn, Number(lag.value)) : fn());
const send = (m: FromPage) => ws.readyState === 1 && ws.send(JSON.stringify(m));
const button = (parent: Element, text: string, fn: () => void) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.onclick = fn;
  parent.append(b);
  return b;
};

function phone(p: ScreenPlayer, m: ToPage & { t: 'start' }) {
  const el = document.createElement('section');
  el.className = 'unit';
  el.innerHTML = '<div class="tools"><b></b></div><div class="phone"></div>';
  el.querySelector('b')!.textContent = p.name;
  const tools = el.firstElementChild!;
  const screen = el.lastElementChild as HTMLElement;
  $('phones').append(el);
  const open = () => mountMatch(screen, {
    src: `/game?${m.run}`, title: m.manifest.title, mode: m.manifest.mode, hz: m.manifest.hz, me: p.id, players,
    send: (x) => unit.online && later(() => send({ ...x, id: p.id })),
    onExit: () => send({ t: 'leave', id: p.id }),
    onError: (text) => { console.error(text); $('error').textContent = `Экран игры, ${p.name}:\n${text}`; $('error').hidden = false; },
  });
  const line = button(tools, 'Обрыв', () => {
    unit.online = !unit.online;
    line.textContent = unit.online ? 'Обрыв' : 'Вернуть связь';
    unit.view.online(unit.online);
    send({ t: 'online', id: p.id, on: unit.online });
  });
  button(tools, 'Обновить', () => {
    unit.view.destroy();
    unit.view = open();
    send({ t: 'online', id: p.id, on: false });
    send({ t: 'online', id: p.id, on: true });
  });
  button(tools, 'Выйти', () => send({ t: 'leave', id: p.id }));
  const unit: Unit = { view: open(), el: screen, online: true, button: line };
  units.set(p.id, unit);
}

function receive(m: ToPage) {
  switch (m.t) {
    case 'start': {
      $('error').hidden = true;
      const { min, max } = m.manifest.players;
      document.title = `${m.manifest.title} - симулятор Critters`;
      $('title').innerHTML = '';
      $('title').append(m.manifest.title, ' ');
      $('title').append(Object.assign(document.createElement('small'), { textContent: `${m.manifest.id} ${m.manifest.version}` }));
      count.replaceChildren(...Array.from({ length: max - min + 1 }, (_, i) => new Option(String(min + i), String(min + i))));
      if (m.manifest.robot) count.append(new Option('с роботом', 'solo'));
      count.value = m.setup.solo ? 'solo' : String(m.setup.players);
      showChecks(m.checks);
      if (m.run === run) return;
      run = m.run;
      players = m.players;
      for (const u of units.values()) u.view.destroy();
      units = new Map();
      $('phones').replaceChildren();
      for (const p of players) if (!p.robot) phone(p, m);
      return;
    }
    case 'error':
      $('error').textContent = m.error;
      $('error').hidden = false;
      return;
    case 'checks': return showChecks(m.list);
    case 'players':
      players = m.players;
      for (const u of units.values()) if (u.online) u.view.players(players);
      return;
    case 'frame': return later(() => units.get(m.id)?.online && units.get(m.id)!.view.frame(m.f));
    case 'event': return later(() => units.get(m.id)?.online && units.get(m.id)!.view.event(m.e));
    case 'state':
      if (!$('state').hidden) $('state').textContent = JSON.stringify(m.state, null, 2);
      return;
    case 'log': {
      const el = $('log');
      el.textContent = m.log.join('\n');
      el.scrollTop = el.scrollHeight;
      return;
    }
    case 'result':
      for (const u of units.values()) {
        const done = document.createElement('div');
        done.className = 'done';
        done.innerHTML = '<b>Матч окончен</b>';
        for (const s of m.result.standings) done.append(Object.assign(document.createElement('span'), { textContent: `${s.place}. ${players.find((p) => p.id === s.id)?.name}: ${s.score}${s.left ? ', вышел' : ''}` }));
        for (const [k, x] of Object.entries(m.result.metrics)) done.append(Object.assign(document.createElement('small'), { textContent: `${k}: ${x.n} раз, сумма ${x.total}` }));
        u.el.append(done);
      }
  }
}

function showChecks(list: (ToPage & { t: 'checks' })['list']) {
  $('checks').replaceChildren(...list.map((c) => {
    const li = document.createElement('li');
    li.textContent = `${c.ok ? '✓' : c.warning ? '!' : '✗'} ${c.title}`;
    if (c.detail) li.append(Object.assign(document.createElement('small'), { textContent: c.detail }));
    return li;
  }));
}

const fresh = () => send({ t: 'new', players: count.value === 'solo' ? 2 : Number(count.value), solo: count.value === 'solo' });
count.onchange = fresh;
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

(function connect() {
  ws = new WebSocket(`ws://${location.host}/ws`);
  ws.onmessage = (e) => receive(JSON.parse(e.data));
  ws.onclose = () => { run = 0; setTimeout(connect, 600); };
})();
