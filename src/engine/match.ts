import { MATCH_MINUTES, type Manifest } from '../manifest.ts';
import type { Ctx, Frame, GameDefinition, Guard, MatchResult, Player, RobotDefinition, RobotTools, Standing } from '../types.ts';

/** Дольше матч не длится: платформа закончит его по текущему счёту. У игр, собранных раньше, minutes нет. */
export const matchLimit = (info: Manifest) => (info.minutes ?? MATCH_MINUTES) * 60_000;
/** Сервер подвис: лучше пропустить время, чем проматывать физику рывком. */
const CATCH_UP_MS = 250;
/** Чаще обновления не заметны, а реже - чужое движение приходит с лишней задержкой. */
const FRAMES_PER_SECOND = 30;
const RESUME_MS = 1_000;
const MAX_QUEUE = 8;
/** Если ходы не приходят дольше, экран своё уже не наверстает: перестаём засчитывать шаги без него. */
const LATE_MS = 500;
/** Экран молчит дольше: его свернули или связь пропала, а соединение этого ещё не заметило. */
const SILENT_MS = 1_500;
/** Каждый такой опоздавший шаг не засчитываем: на нём копится запас, который прячет разброс сети. */
const RESERVE_EVERY = 15;
/** Столько запас должен пролежать без дела, чтобы мы убрали из него один шаг задержки. */
const SPARE_MS = 1_500;
const SAVE_BYTES = 4_096;
const MAX_ERRORS = 20;
/** Одно действие в realtime. Его получают все игроки в каждом кадре, поэтому лишнему здесь не место. */
const INPUT_CHARS = 512;
/**
 * Столько за матч остальные ждут одного игрока: пока его нет на связи и пока он берёт время после возвращения.
 * Иначе проигравший отключается и подключается снова, а матч не кончается никогда.
 */
const PATIENCE_MS = 90_000;
/** Быстрее робот не думает: иначе отвергнутый ход он повторял бы без конца, не давая времени идти. */
const THINK_MS = 50;

type Timer = { at: number; total: number; player: string | null; /** Время на ход уже возвращали. */ again?: boolean };
/** Одно число - старые матчи и тесты: mulberry32. Четыре - sfc32. */
type Rng = number | [number, number, number, number];
type Saved = {
  clock: number;
  rng: Rng;
  players: Player[];
  present: string[];
  timer: Timer | null;
  state: any;
  inputs: Record<string, unknown>;
  metrics: MatchResult['metrics'];
  saves: Record<string, unknown>;
  changed: string[];
  unranked?: boolean;
  /** Кто доиграл: уход их места не меняет. */
  settled?: string[];
  /** О ком правилам сказали, что его нет. */
  gone?: string[];
  /** Сколько мс матч уже прождал каждого. */
  waited?: Record<string, number>;
};

export type MatchStart = { players: Player[]; /** Число или четыре случайных числа по 32 бита. По одному числу игрок может перебором узнать чужую расстановку. */ seed: number | readonly number[]; /** Кто на связи с первой секунды. */ online: string[]; saves?: Record<string, unknown>; /** realtime: сколько мс ждать перед стартом, пока откроются экраны. */ warmup?: number };
/** Столько ждут платформа и симулятор. */
export const WARMUP_MS = 1_500;
export type MatchOutput = {
  /** Экраны пора обновить. */
  dirty: boolean;
  /** fast: остальным ещё рано, а этим игрокам кадр нужен на каждом шаге. */
  quick: string[];
  events: { to: string[] | null; e: unknown }[];
  errors: string[];
  result: MatchResult | null;
};

/** Проверка из правил может и упасть на неожиданных данных: значит, данные не подходят. */
const passes = (ok: Guard<unknown>, v: unknown) => {
  try {
    return ok(v);
  } catch {
    return false;
  }
};

function sfc32(s: [number, number, number, number]): number {
  const t = (s[0] + s[1] + s[3]) >>> 0;
  s[3] = (s[3] + 1) >>> 0;
  s[0] = (s[1] ^ (s[1] >>> 9)) >>> 0;
  s[1] = (s[2] + (s[2] << 3)) >>> 0;
  s[2] = (((s[2] << 21) | (s[2] >>> 11)) + t) >>> 0;
  return t / 4294967296;
}

function seeded(seed: MatchStart['seed']): Rng {
  if (typeof seed === 'number') return seed >>> 0;
  const rng = [0, 1, 2, 3].map((i) => (seed[i] ?? 0) >>> 0) as [number, number, number, number];
  // Первые числа ещё похожи на само зерно.
  for (let i = 0; i < 16; i++) sfc32(rng);
  return rng;
}

/**
 * Один матч. Про сеть ничего не знает: снаружи приходят ходы и время, обратно - кадры, события и итог.
 * Время всегда передают снаружи, поэтому матч можно промотать в тестах и продолжить на другом сервере.
 */
export class Match {
  private def: GameDefinition;
  private info: Manifest;
  private limit: number;
  private robot: RobotDefinition | null;
  private s: Saved;
  private wall: number;
  private online: Set<string>;
  private behind = 0;
  private hold = 0;
  private steps = 0;
  /** Кадр - раз в столько шагов. */
  private every: number;
  private dirty = true;
  /** fast: кто шлёт ходы по одному. Кто шлёт парами, у того слабая связь, и кадры ему идут через шаг. */
  private swift = new Set<string>();
  private quick = false;
  private events: MatchOutput['events'] = [];
  private errors: string[] = [];
  private failures = new Map<string, number>();
  private result: MatchResult | null = null;
  private delivered = false;
  private thoughts = new Map<string, { key: string; at: number; act: string; payload: unknown }>();
  private memory = new Map<string, Record<string, any>>();
  private queues = new Map<string, { seq: number; value: unknown }[]>();
  private received = new Map<string, number>();
  private acks = new Map<string, number>();
  private pace = new Map<string, { /** Шагов подряд без хода. */ late: number; missed: number; /** Самый короткий запас за последнее время. */ spare: number; steps: number }>();
  private ctx: Ctx;

  private constructor(def: GameDefinition, info: Manifest, robot: RobotDefinition | null, saved: Saved, online: string[], wall: number) {
    this.def = def;
    this.info = info;
    this.limit = matchLimit(info);
    this.every = Math.max(1, Math.round(info.hz / FRAMES_PER_SECOND));
    this.robot = robot;
    this.s = saved;
    this.wall = wall;
    this.online = new Set(online);
    this.ctx = this.makeCtx();
  }

  static start(def: GameDefinition, info: Manifest, robot: RobotDefinition | null, init: MatchStart, wall: number): Match {
    const m = new Match(def, info, robot, {
      clock: 0, rng: seeded(init.seed), players: init.players, present: init.players.map((p) => p.id), timer: null,
      state: null, inputs: {}, metrics: {}, saves: init.saves ?? {}, changed: [],
    }, init.online, wall);
    m.s.state = def.start(m.ctx);
    m.missing();
    if (info.mode === 'realtime') m.hold = init.warmup ?? 0;
    m.think();
    return m;
  }

  /** Продолжает матч из snapshot(). Все люди считаются не на связи, пока не подключатся. */
  static restore(def: GameDefinition, info: Manifest, robot: RobotDefinition | null, snapshot: string, wall: number): Match {
    const m = new Match(def, info, robot, JSON.parse(snapshot) as Saved, [], wall);
    m.think();
    return m;
  }

  get over() {
    return this.result !== null;
  }

  get players(): readonly Player[] {
    return this.s.players;
  }

  snapshot(): string {
    return JSON.stringify(this.s);
  }

  action(player: string, name: unknown, payload: unknown, wall: number) {
    this.tick(wall);
    const a = typeof name === 'string' && Object.hasOwn(this.def.actions ?? {}, name) ? this.def.actions![name]! : null;
    const robot = this.isRobot(player), failed = this.failures.get(player) ?? 0;
    if (this.over || !a || !this.s.present.includes(player) || (failed >= MAX_ERRORS && !robot)) return;
    const p = (typeof payload === 'object' && payload !== null ? payload : {}) as Record<string, unknown>;
    const clean: Record<string, unknown> = {};
    for (const [key, ok] of Object.entries(a.shape)) {
      if (!Object.hasOwn(p, key) || !passes(ok, p[key])) return;
      clean[key] = p[key];
    }
    // Ошибка в ходе не должна испортить матч: возвращаем всё, как было до него.
    const before = JSON.stringify(this.s);
    const events = this.events.length, thoughts = new Map(this.thoughts);
    try {
      a.run(this.ctx, this.s.state, player, clean);
      // Ход ничего не изменил: рассылать нечего. Робота всё равно спрашиваем заново, свой ход он уже потратил.
      if (robot || this.over || this.events.length > events || JSON.stringify(this.s) !== before) this.changed();
    } catch (err) {
      this.s = JSON.parse(before);
      this.result = null;
      this.thoughts = thoughts;
      this.events.length = events;
      this.errors.push(`Ход ${name}: ${(err as Error).stack ?? err}`);
      this.failures.set(player, failed + 1);
      // Человек больше не ходит, а матч живёт. Сломался робот - играть не с кем.
      if (robot && failed >= MAX_ERRORS) throw new Error(`Слишком много ошибок в ходах. Последняя: ${(err as Error).message}`);
    }
  }

  /** realtime: действия экрана по шагам, начиная с номера seq. */
  input(player: string, seq: unknown, values: unknown) {
    if (this.over || !this.s.present.includes(player) || !Number.isSafeInteger(seq) || !Array.isArray(values) || values.length > 60) return;
    const ok = this.def.input;
    if (this.paused || !ok || !values.every((v) => passes(ok, v) && JSON.stringify(v).length <= INPUT_CHARS)) return;
    const queue = this.queues.get(player) ?? [];
    this.queues.set(player, queue);
    if (values.length === 1) this.swift.add(player);
    else this.swift.delete(player);
    for (const [i, value] of values.entries()) {
      const n = (seq as number) + i;
      // Шаг уже сыгран без этого хода: доигрывать его поздно.
      if (n <= Math.max(this.received.get(player) ?? 0, this.acks.get(player) ?? 0)) continue;
      this.received.set(player, n);
      queue.push({ seq: n, value });
    }
  }

  connect(player: string, on: boolean, wall: number) {
    this.tick(wall);
    if (this.over || !this.s.present.includes(player)) return;
    if (on) {
      // После перезагрузки экран снова считает шаги с единицы.
      this.queues.delete(player);
      this.received.delete(player);
      this.acks.delete(player);
      this.pace.delete(player);
      this.swift.delete(player);
    }
    if (on === this.online.has(player)) return;
    const stood = this.paused;
    if (on) this.online.add(player);
    else this.online.delete(player);
    const t = this.s.timer;
    // Вернулся к своему ходу: один раз даём подумать заново, дальше - только то, что осталось.
    if (on && t?.player === player && !t.again && this.patience(player) > 0) {
      this.wait(player, t.total - (t.at - this.s.clock));
      t.at = this.s.clock + t.total;
      t.again = true;
    }
    // Вернулся - это когда пришёл первый ход, а не когда открылось соединение.
    if (!on) this.away(player, true);
    if (stood && !this.paused) {
      this.wait(player, RESUME_MS);
      this.hold = RESUME_MS;
      this.missing();
    }
    this.dirty = true;
  }

  leave(player: string, wall: number) {
    this.tick(wall);
    const i = this.s.present.indexOf(player);
    if (this.over || i < 0) return;
    this.s.present.splice(i, 1);
    this.online.delete(player);
    this.thoughts.delete(player);
    const people = this.s.players.some((p) => !p.robot && this.s.present.includes(p.id));
    if (!people || this.s.present.length < this.info.players.keep) return this.finish(true);
    this.def.leave?.(this.ctx, this.s.state, player);
    this.changed();
  }

  /** Доводит матч до момента wall. */
  tick(wall: number) {
    const passed = Math.max(0, wall - this.wall);
    this.wall = Math.max(wall, this.wall);
    if (this.over) return;
    if (this.info.mode === 'realtime') this.run(passed);
    else {
      const until = this.s.clock + passed;
      this.alarms(until);
      this.advance(until);
    }
    if (!this.over && this.s.clock >= this.limit) this.finish(false);
  }

  /** Когда снова вызвать tick, или null, если без новых ходов ничего не случится. */
  nextWake(): number | null {
    if (this.over) return null;
    if (this.info.mode === 'realtime') {
      const left = this.paused ? Math.min(...this.missed().map((id) => this.patience(id)).filter((ms) => ms > 0)) : Math.max(0, 1000 / this.info.hz - this.behind);
      return left === Infinity ? null : this.wall + left;
    }
    const t = this.s.timer;
    const at = Math.min(this.limit, this.due(t), ...[...this.thoughts.values()].map((x) => x.at));
    return this.wall + Math.max(0, at - this.s.clock);
  }

  frame(player: string): Frame {
    const t = this.s.timer;
    const base: Frame = {
      v: this.def.view(this.s.state, player),
      scores: this.def.scores(this.s.state),
      timer: t && { left: Math.round(this.held(t) && !t.again ? t.total : Math.max(0, t.at - this.s.clock)), total: t.total, player: t.player, held: this.held(t) },
      paused: this.paused,
      hold: Math.round(this.hold),
      out: this.s.players.filter((p) => !this.s.present.includes(p.id)).map((p) => p.id),
    };
    if (this.info.mode === 'realtime') Object.assign(base, { ack: this.acks.get(player) ?? 0, inputs: this.s.inputs, ...(this.info.fast && { next: this.upcoming() }) });
    return base;
  }

  /** Кадры сразу для нескольких игроков. Если view у всех один, считаем его один раз. */
  frames(players: readonly string[]): Frame[] {
    if (!this.def.sharedView || !players.length) return players.map((id) => this.frame(id));
    const first = this.frame(players[0]!);
    return players.map((id) => (this.info.mode === 'realtime' ? { ...first, ack: this.acks.get(id) ?? 0 } : first));
  }

  /** Забирает всё, что накопилось с прошлого раза. */
  take(): MatchOutput {
    const out: MatchOutput = { dirty: this.dirty, quick: this.quick && !this.dirty ? [...this.swift].filter((id) => this.s.present.includes(id)) : [], events: this.events, errors: this.errors, result: this.delivered ? null : this.result };
    this.dirty = this.quick = false;
    this.events = [];
    this.errors = [];
    this.delivered ||= this.over;
    return out;
  }

  /** Ходы, которые уже пришли, а шаг их ещё не наступил. Экран соперника узнает о них раньше. */
  private upcoming(): Record<string, unknown[]> {
    return Object.fromEntries(this.people.map((id) => [id, (this.queues.get(id) ?? []).map((x) => x.value)]));
  }

  private get paused() {
    if (this.info.mode !== 'realtime') return false;
    const people = this.people, gone = this.missed();
    if (gone.length === people.length) return people.length > 0;
    // Правила сами знают, что делать с пропавшим: стоим, только если не осталось никого.
    return !this.def.away && gone.some((id) => this.patience(id) > 0);
  }

  private get people() {
    return this.s.players.filter((p) => !p.robot && this.s.present.includes(p.id)).map((p) => p.id);
  }

  /** Люди, которых сейчас нет на связи. */
  private missed() {
    return this.people.filter((id) => !this.online.has(id));
  }

  private isRobot(id: string) {
    return this.s.players.find((p) => p.id === id)?.robot === true;
  }

  /** Сколько ещё ждать этого игрока. Если больше ждать некому, терпение не кончается. */
  private patience(id: string) {
    return this.people.some((x) => x !== id && this.online.has(x)) ? Math.max(0, PATIENCE_MS - (this.s.waited?.[id] ?? 0)) : Infinity;
  }

  private wait(id: string, ms: number) {
    if (this.patience(id) < Infinity) (this.s.waited ??= {})[id] = (this.s.waited?.[id] ?? 0) + Math.max(0, ms);
  }

  /** Время матча идёт, а таймер того, кого ждём, стоит. */
  private advance(to: number) {
    const passed = to - this.s.clock, t = this.s.timer;
    this.s.clock = to;
    if (!t || !(passed > 0) || !this.held(t)) return;
    const stood = Math.min(passed, this.patience(t.player!));
    t.at += stood;
    this.wait(t.player!, stood);
  }

  /** Когда сработает таймер, если игрок так и не вернётся. */
  private due(t: Timer | null) {
    return !t ? Infinity : this.held(t) ? t.at + this.patience(t.player!) : t.at;
  }

  /** Матч идёт, а кого-то нет с самого начала или после перезапуска сервера: говорим о них правилам. */
  private missing() {
    for (const p of this.s.players) if (!p.robot && this.s.present.includes(p.id) && !this.online.has(p.id)) this.away(p.id, true);
  }

  private away(player: string, gone: boolean) {
    if (this.over || this.info.mode !== 'realtime' || !this.def.away) return;
    const others = (this.s.gone ?? []).filter((id) => id !== player);
    if (gone === (others.length < (this.s.gone?.length ?? 0))) return;
    this.s.gone = gone ? [...others, player] : others;
    this.def.away(this.ctx, this.s.state, player, gone);
  }

  private held(t: Timer) {
    return t.player !== null && !this.online.has(t.player) && !this.isRobot(t.player) && this.patience(t.player) > 0;
  }

  private changed() {
    // В realtime кадр и так уйдёт на ближайших шагах.
    if (this.info.mode === 'turns' || this.over || this.paused || this.hold > 0) this.dirty = true;
    this.think();
  }

  /** По одному отрабатываем таймер и задуманные роботами ходы в том порядке, в каком они наступили. */
  private alarms(until: number) {
    while (!this.over) {
      const timerAt = this.due(this.s.timer);
      const next = [...this.thoughts].sort((a, b) => a[1].at - b[1].at)[0];
      const at = Math.min(timerAt, next?.[1].at ?? Infinity);
      if (at > until) return;
      // Каждый случается в свой момент, даже если матч проматывают большими шагами.
      this.advance(Math.max(this.s.clock, at));
      if (next && next[1].at <= timerAt) {
        this.thoughts.delete(next[0]);
        this.action(next[0], next[1].act, next[1].payload, this.wall);
      } else {
        this.s.timer = null;
        this.def.timeout?.(this.ctx, this.s.state);
        this.changed();
      }
    }
  }

  private run(passed: number) {
    if (this.paused) {
      this.behind = 0;
      if (passed > 0) for (const id of this.missed()) this.wait(id, passed);
      if (this.paused) return;
      // Терпение кончилось: играем без него.
      this.hold = RESUME_MS;
      this.dirty = true;
      return;
    }
    const dt = 1000 / this.info.hz;
    this.behind = passed > CATCH_UP_MS ? dt : this.behind + passed;
    // Допуск нужен из-за дробного шага: 1000 / 60 не складывается ровно.
    while (this.behind >= dt - 0.01 && !this.over && !this.paused) {
      this.behind = Math.max(0, this.behind - dt);
      if (this.hold > 0) {
        this.hold = Math.max(0, this.hold - dt);
        if (this.hold === 0) this.dirty = true;
        continue;
      }
      this.s.clock += dt;
      const inputs: Record<string, unknown> = {};
      for (const id of this.s.present) inputs[id] = this.nextInput(id);
      this.s.inputs = inputs;
      this.def.step!(this.ctx, this.s.state, inputs);
      const t = this.s.timer;
      if (!this.over && t && !this.held(t) && t.at <= this.s.clock) {
        this.s.timer = null;
        this.def.timeout?.(this.ctx, this.s.state);
      }
      if (++this.steps % this.every === 0) this.dirty = true;
      else if (this.info.fast) this.quick = true;
    }
  }

  private nextInput(id: string): unknown {
    const player = this.s.players.find((p) => p.id === id)!;
    if (player.robot && this.robot?.steer) return this.robot.steer(this.def.view(this.s.state, id), id, this.tools(id));
    const queue = this.queues.get(id);
    if (queue && queue.length > MAX_QUEUE) queue.splice(0, queue.length - 2);
    const ack = this.acks.get(id);
    if (ack !== undefined) this.trim(id, queue ?? []);
    const next = queue?.shift();
    if (next) {
      this.acks.set(id, next.seq);
      this.paceOf(id).late = 0;
      this.away(id, false);
      return next.value;
    }
    // Ход опоздал: играем шаг с прежним и засчитываем его экрану. Иначе экран посчитает этот шаг ещё раз и убежит вперёд.
    const p = this.paceOf(id);
    p.late++;
    if (ack !== undefined && p.late <= (LATE_MS * this.info.hz) / 1000 && ++p.missed % RESERVE_EVERY !== 0) this.acks.set(id, ack + 1);
    if (!player.robot && p.late > (SILENT_MS * this.info.hz) / 1000) this.away(id, true);
    // Матч идёт без него: последний ход повторять уже незачем.
    const alone = !player.robot && !this.online.has(id);
    return (alone ? null : this.s.inputs[id]) ?? this.def.idle!(this.s.state, id);
  }

  private paceOf(id: string) {
    let p = this.pace.get(id);
    if (!p) this.pace.set(id, (p = { late: 0, missed: 0, spare: Infinity, steps: 0 }));
    return p;
  }

  /** Запас ходов, который ни разу не понадобился, - это просто лишняя задержка. */
  private trim(id: string, queue: { seq: number; value: unknown }[]) {
    const p = this.paceOf(id);
    p.spare = Math.min(p.spare, queue.length);
    if (++p.steps < (SPARE_MS * this.info.hz) / 1000) return;
    if (p.spare > 1) queue.shift();
    Object.assign(p, { spare: Infinity, steps: 0, missed: 0 });
  }

  private think() {
    if (this.over || !this.robot?.think || this.info.mode === 'realtime') return;
    for (const p of this.s.players) {
      if (!p.robot || !this.s.present.includes(p.id)) continue;
      const t = this.robot.think(this.def.view(this.s.state, p.id), p.id, this.tools(p.id));
      const old = this.thoughts.get(p.id);
      if (!t) this.thoughts.delete(p.id);
      else if (!old || t.key === undefined || t.key !== old.key) {
        this.thoughts.set(p.id, { key: t.key ?? '', at: this.s.clock + Math.max(THINK_MS, t.wait || 0), act: t.act, payload: t.payload ?? {} });
      }
    }
  }

  private tools(id: string): RobotTools {
    let memory = this.memory.get(id);
    if (!memory) this.memory.set(id, (memory = {}));
    return { random: () => this.ctx.random(), now: this.s.clock, memory };
  }

  private finish(walkover: boolean) {
    const scores = this.def.scores(this.s.state);
    const rows = this.s.players.map((p) => ({ id: p.id, score: Number.isFinite(Number(scores[p.id])) ? Number(scores[p.id]) : 0, left: !this.s.present.includes(p.id) && !this.s.settled?.includes(p.id) }));
    const rank = (part: typeof rows, after: number): Standing[] =>
      part.sort((a, b) => b.score - a.score).map((r) => ({ ...r, place: after + 1 + part.filter((o) => o.score > r.score).length }));
    const stayed = rank(rows.filter((r) => !r.left), 0);
    this.result = {
      standings: [...stayed, ...rank(rows.filter((r) => r.left), stayed.length)],
      walkover,
      ms: Math.round(this.s.clock),
      metrics: this.s.metrics,
      saves: Object.fromEntries(this.s.changed.map((id) => [id, this.s.saves[id]])),
      ...(this.s.unranked && { unranked: true }),
    };
    this.s.timer = null;
    this.thoughts.clear();
    this.dirty = true;
  }

  private makeCtx(): Ctx {
    const match = this;
    const known = (id: string) => {
      const p = match.s.players.find((x) => x.id === id);
      if (!p) throw new Error(`Нет игрока ${id}`);
      return p;
    };
    return {
      get players() { return match.s.players; },
      get present() { return match.s.present; },
      get now() { return match.s.clock; },
      random() {
        const { rng } = match.s;
        if (typeof rng !== 'number') return sfc32(rng);
        let t = (match.s.rng = (rng + 0x6d2b79f5) >>> 0);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      },
      shuffle<T>(from: readonly T[]): T[] {
        const a = [...from];
        for (let i = a.length - 1; i > 0; i--) {
          const j = Math.floor(this.random() * (i + 1));
          [a[i], a[j]] = [a[j]!, a[i]!];
        }
        return a;
      },
      timer(ms, player) {
        if (!(ms > 0)) throw new Error('Таймер должен быть больше нуля');
        if (player !== undefined) known(player);
        match.s.timer = { at: match.s.clock + ms, total: ms, player: player ?? null };
      },
      stopTimer() { match.s.timer = null; },
      emit(e, to) { match.events.push({ to: to === undefined ? null : typeof to === 'string' ? [to] : [...to], e }); },
      metric(name, value = 1, player) {
        if (!Object.hasOwn(match.info.metrics, name)) throw new Error(`Метрики ${name} нет в game.json`);
        if (!Number.isFinite(value) || (player !== undefined && known(player).robot)) return;
        if (!Object.hasOwn(match.s.metrics, name)) match.s.metrics[name] = { n: 0, total: 0 };
        const m = match.s.metrics[name]!;
        m.n++;
        m.total += value;
      },
      saved: (player) => match.s.saves[known(player).id] ?? null,
      save(player, data) {
        if (known(player).robot) return;
        if (JSON.stringify(data).length > SAVE_BYTES) throw new Error('Об игроке можно запомнить не больше 4 КБ');
        match.s.saves[player] = data;
        if (!match.s.changed.includes(player)) match.s.changed.push(player);
      },
      done(player) {
        const { id } = known(player), settled = (match.s.settled ??= []);
        if (!settled.includes(id)) settled.push(id);
      },
      unranked() { match.s.unranked = true; },
      finish() { if (!match.over) match.finish(false); },
    };
  }
}
