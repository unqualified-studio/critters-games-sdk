import { describe, expect, it } from 'bun:test';
import { Match } from '../src/engine/match.ts';
import { defineRobot, int, num, rules, shape } from '../src/index.ts';
import { type Manifest, parseManifest } from '../src/manifest.ts';
import type { Player } from '../src/types.ts';

const manifest = (over: Record<string, unknown> = {}): Manifest => parseManifest({
  id: 'demo', version: '1.0.0', sdk: 1, title: 'Т', rules: 'П', players: { min: 2, max: 4 }, mode: 'turns', color: '#112233',
  metrics: { hits: { title: 'Попадания', type: 'share' } }, ...over,
}).manifest!;
const people = (n: number, robots = 0): Player[] => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: '', color: i, robot: i >= n - robots }));

type S = { n: Record<string, number>; turn: string; log: string[] };
const { action, defineGame } = rules<S>();
const game = defineGame({
  start(ctx) {
    ctx.timer(1000, 'p1');
    return { n: Object.fromEntries(ctx.present.map((id) => [id, 0])), turn: 'p1', log: [] };
  },
  actions: {
    add: action({ by: int(1, 5) }, (ctx, s, me, { by }) => {
      s.n[me]! += by;
      ctx.metric('hits', 1, me);
      ctx.emit({ k: 'add', r: ctx.random() }, me);
      if (s.n[me]! >= 10) ctx.finish();
    }),
    boom: action((ctx, s, me) => {
      s.n[me] = 99;
      ctx.emit('лишнее');
      throw new Error('ой');
    }),
    keep: action((ctx, _s, me) => ctx.save(me, { best: ((ctx.saved(me) as any)?.best ?? 0) + 1 })),
  },
  timeout(ctx, s) {
    s.log.push(`t${ctx.now}`);
    ctx.timer(1000);
  },
  leave: (_c, s, id) => void s.log.push(`left ${id}`),
  view: (s, me) => ({ mine: s.n[me], log: s.log }),
  scores: (s) => s.n,
});
const start = (n = 2, over = {}, online = people(n).map((p) => p.id)) => Match.start(game, manifest(over), null, { players: people(n), seed: 1, online }, 1000);

describe('ходы', () => {
  it('применяются, лишние и неверные отбрасываются', () => {
    const m = start();
    m.action('p1', 'add', { by: 3, extra: 1 }, 1010);
    for (const [who, name, p] of [['p1', 'add', { by: 9 }], ['p1', 'add', null], ['p9', 'add', { by: 1 }], ['p1', 'toString', {}], ['p1', '__proto__', {}]] as const) m.action(who, name, p, 1010);
    expect(m.frame('p1').v).toEqual({ mine: 3, log: [] });
    expect(m.take().events).toHaveLength(1);
    expect(m.take()).toEqual({ dirty: false, quick: [], events: [], errors: [], result: null });
  });

  it('ошибка в ходе откатывает его и не валит матч', () => {
    const m = start();
    m.action('p1', 'boom', {}, 1010);
    expect(m.frame('p1').v).toEqual({ mine: 0, log: [] });
    const out = m.take();
    expect(out.errors[0]).toContain('ой');
    expect(out.events).toEqual([]);
    // Кто шлёт только сломанные ходы, того перестаём слушать, а остальные играют.
    for (let i = 0; i < 30; i++) m.action('p1', 'boom', {}, 1010);
    expect(m.take().errors).toHaveLength(19);
    m.action('p1', 'add', { by: 1 }, 1010);
    m.action('p2', 'add', { by: 1 }, 1010);
    expect(m.frame('p1').scores).toEqual({ p1: 0, p2: 1 });
    const robot = defineRobot({ think: () => ({ act: 'boom', wait: 0 }) });
    expect(() => Match.start(game, manifest({ robot: true }), robot, { players: people(2, 1), seed: 1, online: ['p1'] }, 0).tick(30_000)).toThrow('Слишком много ошибок');
  });

  it('конец, места, метрики и сохранения', () => {
    const m = Match.start(game, manifest(), null, { players: people(3, 1), seed: 1, online: ['p1', 'p2'], saves: { p1: { best: 4 } } }, 0);
    m.action('p1', 'keep', {}, 5);
    m.action('p3', 'add', { by: 5 }, 5);
    m.action('p2', 'add', { by: 5 }, 5);
    m.action('p1', 'add', { by: 5 }, 6);
    m.action('p1', 'add', { by: 5 }, 7);
    const { result } = m.take();
    expect(result).toMatchObject({ walkover: false, ms: 7, saves: { p1: { best: 5 } }, metrics: { hits: { n: 3, total: 3 } } });
    expect(result!.standings.map((s) => [s.id, s.place])).toEqual([['p1', 1], ['p2', 2], ['p3', 2]]);
    m.action('p2', 'add', { by: 5 }, 8);
    expect(m.take().result).toBeNull();
  });
});

describe('время', () => {
  it('таймер игрока стоит, пока тот не на связи', () => {
    const m = start();
    expect(m.nextWake()).toBe(2000);
    m.connect('p1', false, 1500);
    m.tick(9000);
    expect(m.frame('p1')).toMatchObject({ v: { log: [] }, timer: { held: true, left: 1000 } });
    m.connect('p1', true, 9000);
    m.tick(9999);
    expect((m.frame('p1').v as any).log).toEqual([]);
    m.tick(10_000);
    expect((m.frame('p1').v as any).log).toHaveLength(1);
  });

  it('выход: игра продолжается, пока хватает людей', () => {
    const m = start(3);
    m.leave('p2', 1100);
    expect((m.frame('p1').v as any).log).toEqual(['left p2']);
    m.action('p3', 'add', { by: 1 }, 1100);
    m.leave('p1', 1200);
    expect(m.take().result).toMatchObject({ walkover: true, standings: [{ id: 'p3', place: 1, left: false }, { id: 'p1', place: 2, left: true }, { id: 'p2', place: 2, left: true }] });
  });

  it('доигравший может уйти: место остаётся по счёту', () => {
    const early = defineGame({ ...game, actions: { ...game.actions, win: action((ctx, s, me) => { s.n[me] = 5; ctx.done(me); ctx.done(me); }) } });
    const m = Match.start(early, manifest(), null, { players: people(3), seed: 1, online: ['p1', 'p2', 'p3'] }, 1000);
    m.action('p1', 'win', {}, 1100);
    m.leave('p1', 1200);
    expect(m.over).toBe(false);
    // Место переживает и перезапуск сервера.
    const again = Match.restore(early, manifest(), null, m.snapshot(), 1200);
    again.action('p2', 'add', { by: 1 }, 1300);
    again.leave('p3', 1400);
    expect(again.take().result!.standings).toEqual([{ id: 'p1', score: 5, left: false, place: 1 }, { id: 'p2', score: 1, left: false, place: 2 }, { id: 'p3', score: 0, left: true, place: 3 }]);
  });

  it('продолжается из копии с теми же случайными числами и без потерянного времени', () => {
    const m = start();
    m.action('p1', 'add', { by: 2 }, 1400);
    m.take();
    const copy = Match.restore(game, manifest(), null, m.snapshot(), 500_000);
    for (const p of ['p1', 'p2']) copy.connect(p, true, 500_000);
    const r = [m, copy].map((x, i) => {
      x.action('p2', 'add', { by: 1 }, i ? 500_100 : 1500);
      return x.take().events[0];
    });
    expect(r[0]).toEqual(r[1]!);
    copy.tick(500_999);
    expect((copy.frame('p1').v as any).log).toEqual([]);
    copy.tick(501_100);
    expect((copy.frame('p1').v as any).log).toHaveLength(1);
  });
});

describe('робот', () => {
  it('думает заданное время и не начинает заново, пока key тот же', () => {
    const robot = defineRobot<{ mine: number }>({ think: ({ mine }) => ({ act: 'add', payload: { by: 1 }, wait: 300, key: String(mine) }) });
    const m = Match.start(game, manifest({ robot: true }), robot, { players: people(2, 1), seed: 1, online: ['p1'] }, 0);
    m.action('p1', 'add', { by: 1 }, 200);
    m.tick(299);
    expect(m.frame('p2').scores.p2).toBe(0);
    m.tick(300);
    expect(m.frame('p2').scores.p2).toBe(1);
    m.tick(900);
    expect(m.frame('p2').scores.p2).toBe(3);
  });
});

describe('realtime', () => {
  type R = { x: Record<string, number> };
  const rt = rules<R, { d: number }>().defineGame({
    start: (ctx) => ({ x: Object.fromEntries(ctx.present.map((id) => [id, 0])) }),
    input: shape({ d: num(-1, 1) }),
    idle: () => ({ d: 0 }),
    step(ctx, s, inputs) {
      for (const [id, i] of Object.entries(inputs)) s.x[id]! += i.d;
      if (s.x.p1! >= 50) ctx.finish();
    },
    view: (s) => s,
    scores: (s) => s.x,
  });
  const make = () => Match.start(rt, manifest({ mode: 'realtime', hz: 50 }), null, { players: people(2), seed: 1, online: ['p1', 'p2'] }, 0);

  it('считает шаги, подтверждает действия и повторяет последнее', () => {
    const m = make();
    m.input('p1', 1, [{ d: 1 }, { d: 1 }]);
    m.input('p1', 1, [{ d: 1 }, { d: 1 }]);
    m.input('p2', 1, [{ d: 5 }]);
    for (let t = 20; t <= 100; t += 20) m.tick(t);
    // Три последних шага сыграны без хода, но засчитаны: экран не должен считать их ещё раз.
    expect(m.frame('p1')).toMatchObject({ v: { x: { p1: 5, p2: 0 } }, ack: 5 });
  });

  it('опоздавший ход не доигрывает, а следующий принимает', () => {
    const m = make();
    m.input('p1', 1, [{ d: 1 }]);
    for (let t = 20; t <= 60; t += 20) m.tick(t);
    m.input('p1', 2, [{ d: -1 }, { d: -1 }, { d: -1 }]);
    m.tick(80);
    expect(m.frame('p1')).toMatchObject({ scores: { p1: 2 }, ack: 4 });
    m.tick(100);
    expect(m.frame('p1').scores.p1).toBe(1);
  });

  it('при долгом молчании перестаёт засчитывать шаги, а потом снова слушает экран', () => {
    const m = make();
    m.input('p1', 1, [{ d: 0 }]);
    for (let t = 20; t <= 2000; t += 20) m.tick(t);
    const { ack } = m.frame('p1');
    expect(ack).toBeGreaterThan(20);
    expect(ack).toBeLessThanOrEqual(26);
    m.input('p1', 2, Array.from({ length: 60 }, () => ({ d: 1 })));
    m.tick(2020);
    expect(m.frame('p1')).toMatchObject({ scores: { p1: 1 }, ack: 60 });
  });

  it('убирает запас, который не нужен', () => {
    const m = make();
    let seq = 0;
    const send = (n: number) => { m.input('p1', seq + 1, Array.from({ length: n }, () => ({ d: 0 }))); seq += n; };
    send(6);
    for (let t = 20; t <= 12_000; t += 20) { m.tick(t); send(1); }
    // Ещё не сыграно: столько шагов ход ждёт своей очереди.
    expect(seq - m.frame('p1').ack!).toBeLessThanOrEqual(2);
  });

  it('с away матч не ждёт пропавшего, но стоит, если пропали все', () => {
    const log: string[] = [];
    const race = { ...rt, away: (_c: unknown, _s: unknown, id: string, gone: boolean) => void log.push(`${id} ${gone}`) };
    const m = Match.start(race, manifest({ mode: 'realtime', hz: 50 }), null, { players: people(3, 1), seed: 1, online: ['p1'] }, 0);
    expect(log).toEqual(['p2 true']);
    m.input('p1', 1, [{ d: 1 }]);
    m.tick(20);
    expect(m.frame('p1')).toMatchObject({ paused: false, scores: { p1: 1 } });
    m.connect('p2', true, 20);
    expect(m.frame('p1').hold).toBe(0);
    m.input('p2', 1, [{ d: 0 }]);
    m.input('p1', 2, [{ d: 0 }]);
    m.tick(40);
    m.connect('p2', false, 40);
    m.connect('p1', false, 40);
    m.tick(500);
    expect(m.frame('p1')).toMatchObject({ paused: true, scores: { p1: 1 } });
    m.connect('p1', true, 500);
    expect(m.frame('p1')).toMatchObject({ paused: false, hold: 1000 });
    expect(log).toEqual(['p2 true', 'p2 false', 'p2 true', 'p1 true']);
    // Сервер перезапустился: вернулся второй, а первого ещё нет.
    const again = Match.restore(race, manifest({ mode: 'realtime', hz: 50 }), null, m.snapshot(), 0);
    again.connect('p2', true, 0);
    again.input('p2', 1, [{ d: 0 }]);
    for (let t = 20; t <= 1020; t += 20) again.tick(t);
    expect(log.slice(4)).toEqual(['p2 false']);
  });

  it('away приходит и тому, кто на связи, но молчит', () => {
    const log: string[] = [];
    const race = { ...rt, away: (_c: unknown, _s: unknown, id: string, gone: boolean) => void log.push(`${id} ${gone}`) };
    const m = Match.start(race, manifest({ mode: 'realtime', hz: 50 }), null, { players: people(2), seed: 1, online: ['p1', 'p2'] }, 0);
    for (let n = 1; n <= 100; n++) {
      m.input('p1', n, [{ d: 0 }]);
      m.tick(n * 20);
    }
    expect(log).toEqual(['p2 true']);
    m.input('p2', 1, [{ d: 0 }]);
    m.tick(2020);
    expect(log).toEqual(['p2 true', 'p2 false']);
  });

  it('стоит, пока кого-то нет, и не проматывает зависание рывком', () => {
    const m = make();
    m.input('p1', 1, [{ d: 1 }]);
    m.tick(20);
    m.connect('p2', false, 20);
    m.tick(5000);
    expect(m.frame('p1')).toMatchObject({ paused: true, scores: { p1: 1 } });
    expect(m.nextWake()).toBe(90_020);
    m.connect('p2', true, 5000);
    for (let t = 5020; t <= 5980; t += 20) m.tick(t);
    expect(m.frame('p1').scores.p1).toBe(1);
    for (let t = 6000; t <= 6040; t += 20) m.tick(t);
    expect(m.frame('p1').scores.p1).toBe(3);
    m.tick(9000);
    expect(m.frame('p1').scores.p1).toBe(4);
  });
});

describe('длинный матч и матч мимо таблицы', () => {
  const H = 60 * 60_000;
  const night = rules<{ n: number }>();
  const quiet = night.defineGame({
    start: () => ({ n: 0 }),
    actions: { free: night.action((ctx, s) => { s.n = 7; ctx.unranked(); }) },
    view: (s) => s,
    scores: (s) => ({ p1: s.n }),
  });
  const solo = { players: { min: 1, max: 1 }, metrics: undefined };
  const begin = (over = {}) => Match.start(quiet, manifest({ ...solo, ...over }), null, { players: people(1), seed: 1, online: ['p1'] }, 0);

  it('без minutes матч идёт час, с minutes - сколько указано', () => {
    const usual = begin(), long = begin({ minutes: 720 });
    expect([usual.nextWake(), long.nextWake()]).toEqual([H, 12 * H]);
    for (const m of [usual, long]) m.tick(H);
    expect([usual.over, long.over]).toEqual([true, false]);
    long.tick(12 * H);
    expect(long.over).toBe(true);
  });

  it('дольше часа можно только в одиночной игре с ходами', () => {
    const wrong = (over: object) => parseManifest({ ...manifest(solo), metrics: undefined, hz: undefined, minutes: 720, ...over }).errors;
    expect(wrong({})).toEqual([]);
    for (const over of [{ players: { min: 1, max: 2 } }, { mode: 'realtime' }, { minutes: 721 }, { minutes: 0 }, { minutes: 1.5 }]) expect(wrong(over).join()).toContain('minutes');
  });

  it('unranked доходит до итога и переживает сохранение', () => {
    const m = begin();
    m.action('p1', 'free', {}, 5);
    const again = Match.restore(quiet, manifest(solo), null, m.snapshot(), 5);
    again.leave('p1', 30_000);
    expect(again.take().result).toMatchObject({ unranked: true, standings: [{ score: 7 }] });
    const plain = begin();
    plain.leave('p1', 30_000);
    expect(plain.take().result).not.toHaveProperty('unranked');
  });
});

describe('нечестный игрок', () => {
  const quiet = rules<{ n: number; turn: string }>();
  const duel = quiet.defineGame({
    start: (ctx) => { ctx.timer(15_000, 'p1'); return { n: 0, turn: 'p1' }; },
    actions: {
      no: quiet.action(() => {}),
      win: quiet.action((ctx) => { ctx.finish(); throw new Error('поздно'); }),
      odd: quiet.action({ aim: (v): v is { x: number } => Number.isFinite((v as any).x) }, (_c, s) => void s.n++),
    },
    timeout(ctx, s) { s.turn = s.turn === 'p1' ? 'p2' : 'p1'; ctx.timer(15_000, s.turn); },
    view: (s) => s,
    scores: (s) => ({ p1: s.n, p2: s.n === 5 ? Infinity : 0 }),
  });
  const begin = () => Match.start(duel, manifest(), null, { players: people(2), seed: 1, online: ['p1', 'p2'] }, 0);
  const turn = (m: Match) => (m.frame('p2').v as any).turn;
  /** Уходит и возвращается, пока ход не перейдёт. */
  const stall = (m: Match, away: number, here: number, end: () => boolean) => {
    let now = 0;
    while (!end() && now < 3_600_000) {
      m.connect('p1', false, (now += here));
      m.connect('p1', true, (now += away));
      m.tick(now);
    }
    return now;
  };

  it('переподключениями ход не удержать', () => {
    for (const [away, here] of [[10, 14_000], [28_000, 10], [5_000, 5_000]] as const) {
      const m = begin();
      expect(stall(m, away, here, () => turn(m) === 'p2')).toBeLessThan(150_000);
    }
  });

  it('кто ушёл и молчит, того ждут полторы минуты', () => {
    const m = begin();
    m.connect('p1', false, 1000);
    expect(m.nextWake()).toBe(105_000);
    m.tick(104_999);
    expect([turn(m), m.frame('p2').timer!.held]).toEqual(['p1', false]);
    m.tick(105_000);
    expect(turn(m)).toBe('p2');
  });

  it('второй раз возвращается только оставшееся время', () => {
    const m = begin();
    m.connect('p1', false, 10_000);
    m.connect('p1', true, 11_000);
    expect(m.frame('p1').timer!.left).toBe(15_000);
    m.connect('p1', false, 21_000);
    m.tick(25_000);
    expect(m.frame('p2').timer).toMatchObject({ held: true, left: 5_000 });
    m.connect('p1', true, 26_000);
    expect(m.frame('p1').timer).toMatchObject({ held: false, left: 5_000 });
  });

  it('с роботом ждём сколько угодно: ждать больше некому', () => {
    const m = Match.start(duel, manifest({ robot: true }), null, { players: people(2, 1), seed: 1, online: ['p1'] }, 0);
    m.connect('p1', false, 1000);
    m.tick(500_000);
    m.connect('p1', true, 500_000);
    expect([turn(m), m.frame('p1').timer!.left]).toEqual(['p1', 15_000]);
  });

  it('бой в realtime не остановить навсегда', () => {
    const fight = rules<{ t: number; x: number }, { d: number }>().defineGame({
      start: () => ({ t: 0, x: 0 }), input: shape({ d: num(-1, 1) }), idle: () => ({ d: 0 }),
      step(ctx, s, inputs) { s.x += inputs.p1!.d; if (++s.t > 50 * 20) ctx.finish(); },
      view: (s) => s, scores: (s) => ({ p1: s.x, p2: 0 }), sharedView: true,
    });
    const make = () => Match.start(fight, manifest({ mode: 'realtime', hz: 50 }), null, { players: people(2), seed: 1, online: ['p1', 'p2'] }, 0);
    for (const [away, here] of [[28_000, 100], [1, 100]] as const) {
      const m = make();
      let now = 0;
      const pass = (ms: number) => { for (const end = now + ms; now < end;) m.tick(now += Math.min(20, end - now)); };
      while (!m.over && now < 600_000) { m.connect('p1', false, now); pass(away); m.connect('p1', true, now); pass(here); }
      expect(m.over).toBe(true);
      expect(now).toBeLessThan(180_000);
    }
    // Кого не ждут, тот стоит, а не бежит дальше.
    const m = make();
    m.input('p1', 1, [{ d: 1 }]);
    m.tick(20);
    m.connect('p1', false, 20);
    for (let t = 40; t <= 95_000; t += 20) m.tick(t);
    const f = m.frame('p2');
    expect([f.paused, f.scores.p1, (f.v as any).t > 100]).toEqual([false, 1, true]);
    m.input('p2', 1, [{ d: 0 }]);
    m.tick(95_020);
    expect(m.frames(['p1', 'p2'])).toEqual([m.frame('p1'), m.frame('p2')] as any);
  });

  it('раздутое действие не попадает в кадры', () => {
    const rt = rules<{ n: number }, { d: number }>().defineGame({ start: () => ({ n: 0 }), input: shape({ d: num(-1, 1) }), idle: () => ({ d: 0 }), step: (_c, s, i) => void (s.n += i.p1!.d), view: (s) => s, scores: (s) => ({ p1: s.n, p2: 0 }) });
    const m = Match.start(rt, manifest({ mode: 'realtime', hz: 50 }), null, { players: people(2), seed: 1, online: ['p1', 'p2'] }, 0);
    m.input('p1', 1, [{ d: 1, junk: 'x'.repeat(60_000) }]);
    m.tick(20);
    expect(m.frame('p2')).toMatchObject({ scores: { p1: 0 }, inputs: { p1: { d: 0 } } });
    m.input('p1', 1, [{ d: 1 }]);
    m.tick(40);
    expect(m.frame('p2').scores.p1).toBe(1);
  });

  it('пустой ход ничего не рассылает, а падение проверки и хода не ломает матч', () => {
    const m = begin();
    m.take();
    m.action('p1', 'no', {}, 10);
    m.action('p1', 'odd', { aim: null }, 10);
    expect(m.take()).toEqual({ dirty: false, quick: [], events: [], errors: [], result: null });
    m.action('p1', 'win', {}, 10);
    expect([m.over, m.take().result]).toEqual([false, null]);
    for (let i = 0; i < 5; i++) m.action('p1', 'odd', { aim: { x: 1 } }, 10);
    m.leave('p2', 20);
    // Бесконечность в JSON превратилась бы в null.
    expect(m.take().result!.standings.map((s) => s.score)).toEqual([5, 0]);
  });

  it('случайность из четырёх чисел: своя у каждого зерна и переживает сохранение', () => {
    const dice = rules<{ r: number[] }>();
    const roll = dice.defineGame({ start: (ctx) => ({ r: [ctx.random()] }), actions: { go: dice.action((ctx, s) => void s.r.push(ctx.random())) }, view: (s) => s.r, scores: () => ({ p1: 0, p2: 0 }) });
    const play = (seed: number[], save: boolean) => {
      let m = Match.start(roll, manifest(), null, { players: people(2), seed, online: ['p1', 'p2'] }, 0);
      for (let i = 0; i < 2000; i++) {
        if (save && i % 100 === 0) m = Match.restore(roll, manifest(), null, m.snapshot(), 0);
        m.action('p1', 'go', {}, 0);
      }
      return m.frame('p1').v as number[];
    };
    const a = play([1, 2, 3, 4], false);
    expect(play([1, 2, 3, 4], true)).toEqual(a);
    expect(play([1, 2, 3, 5], false)[0]).not.toBe(a[0]);
    expect(a.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(a.reduce((x, y) => x + y) / a.length).toBeCloseTo(0.5, 1);
  });
});
