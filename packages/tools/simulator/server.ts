import { watch } from 'node:fs';
import { join, relative } from 'node:path';
import type { ServerWebSocket } from 'bun';
import { type Built, buildGame } from '@unqualified-studio/critters-sdk/build';
import { type GameModule, checkGame } from '@unqualified-studio/critters-sdk/check';
import { critterUrl } from '@unqualified-studio/critters-sdk/host';
import { Match, WARMUP_MS } from '@unqualified-studio/critters-sdk/engine';
import { gameCsp } from '@unqualified-studio/critters-sdk/host';
import { explain } from '../cli/project.ts';
import type { Player } from '@unqualified-studio/critters-sdk/engine';
import type { FromPage, Setup, ToPage } from './protocol.ts';

const NAMES = ['Аня', 'Боря', 'Вера', 'Глеб', 'Даша', 'Егор', 'Жанна', 'Захар'];
const LOG_MAX = 200;

/** Локальная копия платформы: тот же движок, то же окно игры и те же запреты для окна игры. */
export async function simulate(dir: string, port: number, { quiet = false } = {}) {
  const pages = new Set<ServerWebSocket<undefined>>();
  let built: Built | null = null;
  let module: GameModule | null = null;
  let error: string | null = null;
  let checks: ToPage & { t: 'checks' } = { t: 'checks', list: [] };
  let match: Match | null = null;
  let players: Player[] = [];
  let online = new Set<string>();
  let setup: Setup = { players: 2, solo: false };
  /** Насколько промотали время вперёд. */
  let skew = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let run = 0;
  let log: string[] = [];

  const now = () => Date.now() + skew;
  const tell = (m: ToPage) => { const text = JSON.stringify(m); for (const p of pages) p.send(text); };
  const note = (line: string) => {
    log = [...log, `${new Date().toLocaleTimeString('ru')}  ${line}`].slice(-LOG_MAX);
    tell({ t: 'log', log });
  };
  const roster = () => players.map((p) => ({ ...p, avatar: critterUrl(p.color), online: p.robot || online.has(p.id) }));

  async function rebuild() {
    try {
      const next = await buildGame(dir, { minify: false });
      const mod = await import(URL.createObjectURL(new Blob([next.server], { type: 'text/javascript' }))) as GameModule;
      checks = { t: 'checks', list: checkGame(mod, next.manifest) };
      const broken = checks.list[0]!;
      if (!broken.ok) throw new Error(broken.detail);
      built = next;
      module = mod;
      error = null;
      const { min, max, options } = built.manifest.players;
      setup = { players: options.length && !options.includes(setup.players) ? options[0]! : Math.min(max, Math.max(min, setup.players)), solo: setup.solo && built.manifest.robot, teams: setup.teams && !!built.manifest.players.teams };
      begin();
    } catch (err) {
      error = (err as Error).message;
      tell({ t: 'error', error });
      if (!quiet) console.error(error);
    }
  }

  function begin() {
    const { manifest } = built!;
    const size = manifest.players.teams;
    const n = setup.solo ? Math.max(2, manifest.players.min) : setup.players;
    players = Array.from({ length: n }, (_, i) => {
      const robot = setup.solo && i > 0;
      return { id: `p${i + 1}`, name: robot ? 'Робот' : NAMES[i]!, color: i, robot, ...(size && (setup.teams || setup.solo) && { team: Math.floor(i / size) }) };
    });
    online = new Set(players.filter((p) => !p.robot).map((p) => p.id));
    run++;
    log = [];
    guard(() => {
      match = Match.start(module!.game, manifest, module!.robot, { players, online: [...online], seed: Math.floor(Math.random() * 2 ** 32), warmup: WARMUP_MS }, now());
    });
    hello();
    note('Матч начался');
    flush();
  }

  function hello(to?: ServerWebSocket<undefined>) {
    // Игра ещё собирается: страница пока показывает шайбу.
    if (!error && !built) return;
    const m: ToPage = error || !built ? { t: 'error', error: error! }
      : { t: 'start', run, manifest: built.manifest, players: roster(), setup, checks: checks.list };
    if (to) {
      to.send(JSON.stringify(m));
      // Страницу открыли посреди матча: сразу показываем, что в нём сейчас.
      if (match) to.send(JSON.stringify({ t: 'state', state: JSON.parse(match.snapshot()) } satisfies ToPage));
      to.send(JSON.stringify({ t: 'log', log } satisfies ToPage));
    }
    else tell(m);
  }

  function guard(fn: () => void) {
    try {
      fn();
    } catch (err) {
      match = null;
      note(`ОШИБКА, матч остановлен: ${explain(String((err as Error).stack ?? err), built?.server ?? '')}`);
    }
  }

  function flush() {
    clearTimeout(timer);
    guard(() => {
      if (!match) return;
      const out = match.take();
      for (const e of out.errors) note(`ОШИБКА: ${explain(String(e), built?.server ?? '')}`);
      for (const { to, e } of out.events) {
        for (const p of players) if (!p.robot && online.has(p.id) && (!to || to.includes(p.id))) tell({ t: 'event', id: p.id, e });
        note(`Событие ${to ? `для ${to.join(', ')}` : 'всем'}: ${JSON.stringify(e).slice(0, 200)}`);
      }
      for (const id of out.dirty ? online : out.quick) tell({ t: 'frame', id, f: match.frame(id) });
      if (out.dirty) tell({ t: 'state', state: JSON.parse(match.snapshot()) });
      if (out.result) {
        tell({ t: 'result', result: out.result });
        note(`Итог: ${out.result.standings.map((s) => `${s.place}. ${players.find((p) => p.id === s.id)!.name} (${s.score})`).join(', ')}`);
      }
      const at = match.nextWake();
      if (at !== null) timer = setTimeout(() => { guard(() => match?.tick(now())); flush(); }, Math.max(0, at - now()));
    });
  }

  function command(m: FromPage) {
    if (m.t === 'new') {
      setup = { players: m.players, solo: m.solo, teams: m.teams };
      return built && begin();
    }
    if (!match || !built || !module) return;
    guard(() => {
      if (m.t === 'act') match!.action(m.id, m.a, m.p, now());
      else if (m.t === 'input') match!.input(m.id, m.s, m.v);
      else if (m.t === 'online') {
        if (m.on) online.add(m.id);
        else online.delete(m.id);
        match!.connect(m.id, m.on, now());
        note(`${players.find((p) => p.id === m.id)!.name}: ${m.on ? 'снова на связи' : 'связь пропала'}`);
        tell({ t: 'players', players: roster() });
      } else if (m.t === 'leave') {
        online.delete(m.id);
        note(`${players.find((p) => p.id === m.id)!.name}: выход из матча`);
        match!.leave(m.id, now());
        tell({ t: 'players', players: roster() });
      } else if (m.t === 'restart') {
        // То же, что при обновлении платформы: память пропала, матч продолжается из копии.
        const copy = match!.snapshot();
        match = Match.restore(module!.game, built!.manifest, module!.robot, copy, now());
        for (const id of online) match.connect(id, true, now());
        note(`Сервер перезапущен, матч продолжен из копии (${copy.length} байт)`);
      } else if (m.t === 'skip') {
        const at = match!.nextWake();
        if (at === null || built!.manifest.mode === 'realtime') return note('Проматывать нечего');
        skew += Math.max(0, at - now());
        match!.tick(now());
        note('Время промотано до следующего события');
      }
    });
    flush();
  }

  const script = await Bun.build({ entrypoints: [join(import.meta.dir, 'page.ts')], target: 'browser' });
  const js = await script.outputs[0]!.text();
  const html = await Bun.file(join(import.meta.dir, 'page.html')).text();
  const server = Bun.serve({
    port,
    fetch(req, srv) {
      const { pathname, origin } = new URL(req.url);
      if (pathname === '/ws') return srv.upgrade(req) ? undefined : new Response(null, { status: 400 });
      if (pathname === '/') return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
      if (/^\/(look|page)\.css$/.test(pathname)) return new Response(Bun.file(join(import.meta.dir, pathname)));
      if (/^\/fonts\/(cyrillic|latin)\.woff2$/.test(pathname)) return new Response(Bun.file(join(import.meta.dir, pathname)), { headers: { 'cache-control': 'max-age=86400' } });
      if (pathname === '/page.js') return new Response(js, { headers: { 'content-type': 'text/javascript; charset=utf-8' } });
      if (pathname === '/game' && built) return new Response(built.client, { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': gameCsp(origin), 'cache-control': 'no-store' } });
      return new Response('Not found', { status: 404 });
    },
    websocket: {
      open(ws) {
        pages.add(ws);
        hello(ws);
        ws.send(JSON.stringify({ t: 'log', log } satisfies ToPage));
        if (match) for (const id of online) ws.send(JSON.stringify({ t: 'frame', id, f: match.frame(id) } satisfies ToPage));
      },
      message(_ws, data) {
        try {
          command(JSON.parse(String(data)));
        } catch (err) {
          note(`ОШИБКА: ${(err as Error).message}`);
        }
      },
      close: (ws) => void pages.delete(ws),
    },
  });

  await rebuild();
  const url = `http://localhost:${server.port}`;
  const handle = {
    url,
    get manifest() { return built!.manifest; },
    async forward(steps: number) {
      if (built?.manifest.mode === 'realtime') return Bun.sleep(3000);
      for (let i = 0; i < steps && match && !match.over; i++) command({ t: 'skip' });
      if (!match || match.over) begin();
    },
    problems: () => log.filter((l) => l.includes('ОШИБКА')),
    stop() {
      clearTimeout(timer);
      match = null;
      void server.stop(true);
    },
  };
  if (quiet) {
    if (error) { handle.stop(); throw new Error(error); }
    return handle;
  }
  let pending: ReturnType<typeof setTimeout> | undefined;
  watch(dir, { recursive: true }, (_e, file) => {
    if (!file || /(^|\/)(node_modules|dist|\.git)(\/|$)/.test(relative('.', file))) return;
    clearTimeout(pending);
    pending = setTimeout(() => {
      console.log(`Изменился ${file}, собираем заново`);
      void rebuild();
    }, 120);
  });
  console.log(`Симулятор: ${url}`);
  return handle;
}
