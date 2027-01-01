import { Match, matchLimit } from './engine/match.ts';
import { type Manifest, missingTexts } from './manifest.ts';
import type { GameDefinition, Player, RobotDefinition } from './types.ts';

export type CheckResult = { title: string; ok: boolean; detail?: string; /** Не ошибка, но стоит посмотреть. */ warning?: boolean };
export type GameModule = { game: GameDefinition; robot: RobotDefinition | null };

const STATE_BYTES = 256 * 1024;
const VIEW_BYTES = 64 * 1024;
const JUNK: unknown[] = [null, 5, 'x', [], {}, { column: -1 }, { column: 1e9 }, { __proto__: null }, { text: 'я'.repeat(1e4) }];

/** Правильно ли устроен модуль с правилами. */
export function moduleErrors({ game, robot }: GameModule, info: Manifest): string[] {
  const errors: string[] = [];
  const fn = (v: unknown) => typeof v === 'function';
  if (!game || !fn(game.start) || !fn(game.view) || !fn(game.scores)) errors.push('В правилах нужны функции start, view и scores');
  else if (info.mode === 'realtime') {
    if (!fn(game.step) || !fn(game.input) || !fn(game.idle)) errors.push('Для mode: realtime нужны step, input и idle');
    if (info.robot && !fn(robot?.steer)) errors.push('Роботу в realtime нужна функция steer');
  } else {
    if (!game.actions || !Object.keys(game.actions).length) errors.push('Нужен хотя бы один ход в actions');
    if (info.robot && !fn(robot?.think)) errors.push('Роботу нужна функция think');
  }
  return errors;
}

/** Общие проверки. Их проходит каждая игра: у автора перед сборкой и на платформе перед черновиком. */
export function checkGame(module: GameModule, info: Manifest): CheckResult[] {
  const results: CheckResult[] = [];
  const { game, robot } = module;
  const limit = matchLimit(info);
  const check = (title: string, fn: () => string | void, warning = false) => {
    try {
      const detail = fn();
      results.push({ title, ok: !detail, ...(detail && { detail, warning }) });
    } catch (err) {
      results.push({ title, ok: false, detail: String((err as Error).stack ?? err).split('\n').slice(0, 4).join('\n') });
    }
  };
  check('Модуль устроен правильно', () => moduleErrors(module, info).join('; '));
  if (!results[0]!.ok) return results;
  check('Тексты в game.json на всех языках', () => {
    const missing = missingTexts(info);
    if (missing.length) return `Не хватает: ${missing.join(', ')}`;
  }, true);

  const people = (n: number, robots = 0, team = 0): Player[] =>
    Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `Игрок ${i + 1}`, color: i, robot: i >= n - robots, ...(team && { team: Math.floor(i / team) }) }));
  const start = (players: Player[], seed = 7) => Match.start(game, info, robot, { players, seed, online: players.map((p) => p.id) }, 0);
  const sizes = [...new Set([info.players.min, ...(info.players.options ?? []), info.players.max])];
  /** Все составы: каждое число игроков, а если в игре есть команды, то и полные команды. */
  const size = info.players.teams ?? 0;
  const crews = [...sizes.map((n) => [n, 0] as const), ...(size ? Array.from({ length: info.players.max / size }, (_, i) => [(i + 1) * size, size] as const).filter(([n]) => n >= info.players.min) : [])];
  const frames = (m: Match) => JSON.stringify(m.players.map((p) => m.frame(p.id)));
  /** Прыгает от события к событию, пока матч не закончится. */
  const playOut = (m: Match, from = 0): number => {
    let now = from;
    for (let i = 0; i < 400_000 && !m.over; i++) {
      const at = m.nextWake();
      if (at === null) break;
      now = Math.max(at, now + (info.mode === 'realtime' ? 1000 / info.hz : 0));
      m.tick(now);
      const { errors } = m.take();
      if (errors.length) throw new Error(errors[0]);
    }
    return now;
  };

  check('Начинается с любым разрешённым числом игроков', () => {
    for (const [n, team] of crews) {
      const m = start(people(n, 0, team));
      for (const p of m.players) {
        const f = m.frame(p.id);
        const missing = m.players.filter((x) => !Number.isFinite(f.scores[x.id]));
        if (missing.length) return `scores() не вернула число для ${missing.map((x) => x.id).join(', ')}`;
        if (JSON.stringify(f.v ?? null).length > VIEW_BYTES) return 'view() больше 64 КБ';
      }
      if (game.sharedView && new Set(m.players.map((p) => JSON.stringify(m.frame(p.id).v))).size > 1) return 'sharedView включён, а view() у игроков разный';
    }
  });
  check('Состояние переживает сохранение', () => {
    for (const [n, team] of crews) {
      const m = start(people(n, 0, team));
      if (info.mode === 'realtime') for (let t = 0; t < 2000; t += 1000 / info.hz) m.tick(t);
      const { state } = JSON.parse(m.snapshot());
      if (!Bun.deepEquals(state, (m as any).s.state, true)) return 'В состоянии есть то, что не сохраняется: Map, Set, класс, функция, undefined или NaN';
      if (JSON.stringify(state).length > STATE_BYTES) return 'Состояние больше 256 КБ';
      const again = Match.restore(game, info, robot, m.snapshot(), 0);
      for (const p of again.players) again.connect(p.id, true, 0);
      const [a, b] = [m, again].map((x) => JSON.stringify(x.players.map((p) => x.frame(p.id).v)));
      if (a !== b) return 'После восстановления игроки видят другое';
    }
  });
  check('Мусор вместо хода ничего не ломает', () => {
    for (const name of [...Object.keys(game.actions ?? {}), 'constructor', '__proto__', '']) {
      for (const junk of JUNK) {
        const m = start(people(info.players.min));
        for (const p of m.players) m.action(p.id, name, junk, 10);
        const { errors } = m.take();
        if (errors.length) return `Ход ${name}: ${errors[0]}`;
      }
    }
    if (info.mode === 'realtime') for (const junk of JUNK) if (game.input!(junk) && JSON.stringify(junk)?.length > 200) return 'input() пропускает мусор';
  });
  check('Обрыв связи и возвращение', () => {
    const m = start(people(info.players.max));
    for (const p of m.players) m.connect(p.id, false, 100);
    m.tick(5_000);
    for (const p of m.players) m.connect(p.id, true, 6_000);
    m.tick(7_000);
    frames(m);
  });
  check('Выход любого игрока', () => {
    for (const [n, team] of crews) for (let i = 0; i < n; i++) {
      const m = start(people(n, 0, team));
      const order = [...m.players.slice(i), ...m.players.slice(0, i)];
      for (const p of order) {
        if (m.over) break;
        m.leave(p.id, 100);
        if (!m.over) frames(m);
      }
      const { result } = m.take();
      if (!result) return 'Все вышли, а матч не закончился';
      if (result.standings.length !== n) return 'В итоге не хватает игроков';
    }
  });
  check('Матч заканчивается, даже если никто не ходит', () => {
    const m = start(people(info.players.min));
    const now = playOut(m);
    if (!m.over) return 'Таймера нет, и матч зависнет, если игроки замолчат. Заведите ctx.timer()';
    if (now >= limit) return `Матч тянется ${limit / 60_000} мин и заканчивается только по пределу платформы`;
  }, true);
  if (info.robot) {
    let wrong = '';
    const watched: RobotDefinition = !robot?.think ? robot! : {
      ...robot,
      think(view, me, tools) {
        const t = robot.think!(view, me, tools), a = t && (Object.hasOwn(game.actions!, t.act) ? game.actions![t.act]! : null);
        if (t && !a) wrong ||= `Робот делает ход «${t.act}», которого нет в actions. Есть: ${Object.keys(game.actions!).join(', ')}`;
        const bad = t && a && Object.keys(a.shape).find((k) => !a.shape[k]!(t.payload?.[k]));
        if (bad) wrong ||= `Робот в ходе «${t.act}» передаёт неподходящее ${bad}: ${JSON.stringify(t.payload?.[bad])}`;
        return t;
      },
    };
    check('Роботы доигрывают матч до конца', () => {
      for (let seed = 1; seed <= 3; seed++) {
        // С роботом человек в одной команде, если команды есть.
        const n = Math.max(2, info.players.min), m = Match.start(game, info, watched, { players: people(n, n - 1, size), seed, online: people(n).map((p) => p.id) }, 0);
        const now = playOut(m);
        if (!m.over || now >= limit) return `Матч с роботом не закончился за ${limit / 60_000} мин`;
        if (wrong) return wrong;
      }
    });
  }
  return results;
}
