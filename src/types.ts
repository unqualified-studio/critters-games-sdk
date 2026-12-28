/** Игрок, каким его видит игра. id действует только в этом матче: p1, p2 и так далее. */
export type Player = { id: string; name: string; color: number; robot: boolean };

/** Аватарка нужна только экрану, поэтому правила её не получают. */
export type ScreenPlayer = Player & { avatar: string; online: boolean };

/** Всё, что правила могут попросить у платформы. */
export type Ctx = {
  /** Все, кто начал матч, включая вышедших. */
  readonly players: readonly Player[];
  /** id тех, кто ещё в игре. */
  readonly present: readonly string[];
  /** Миллисекунды с начала матча. Обрывы и перезапуски сервера сюда не входят. */
  readonly now: number;
  /** Случайное число от 0 до 1. Math.random в правилах не используйте: после сбоя матч пойдёт иначе. */
  random(): number;
  shuffle<T>(list: readonly T[]): T[];
  /**
   * Заводит единственный таймер матча, прежний отменяется. Когда он выйдет, вызовется timeout().
   * Если указан игрок, время идёт только пока он на связи.
   */
  timer(ms: number, player?: string): void;
  stopTimer(): void;
  /** Мгновенное событие для экрана: звук, вспышка, штрих. Кому: одному, нескольким или всем. */
  emit(event: unknown, to?: string | readonly string[]): void;
  /** Метрика из game.json. Действия роботов не считаются, если передать игрока. */
  metric(name: string, value?: number, player?: string): void;
  /** Что игра запомнила об этом игроке в прошлых матчах. */
  saved(player: string): unknown;
  /** Запомнить до 4 КБ об игроке. Запишется, когда матч закончится. */
  save(player: string, data: unknown): void;
  /** Закончить матч. Места посчитаются по scores(). */
  finish(): void;
};

export type Guard<T> = (v: unknown) => v is T;
export type Shape = Record<string, Guard<any>>;
export type Payload<P extends Shape> = { [K in keyof P]: P[K] extends Guard<infer T> ? T : never };

export type Action<S> = { shape: Shape; run(ctx: Ctx, state: S, player: string, payload: any): void };

export type GameDefinition<S = any, I = any> = {
  /** Начальное состояние: только обычные данные, без классов, Map и функций. */
  start(ctx: Ctx): S;
  /** Ходы. Состояние меняйте прямо в state. */
  actions?: Record<string, Action<S>>;
  timeout?(ctx: Ctx, state: S): void;
  /** Игрок ушёл насовсем. Если оставшихся меньше players.keep, матч закончится сам. */
  leave?(ctx: Ctx, state: S, player: string): void;
  /** Что видит этот игрок. Чужие карты и ответы сюда не кладите. */
  view(state: S, player: string): unknown;
  /** Очки каждого. По ним платформа показывает счёт и расставляет места. */
  scores(state: S): Record<string, number>;

  /** Только для mode: realtime. Один шаг физики, inputs - последнее действие каждого, кто в игре. */
  step?(ctx: Ctx, state: S, inputs: Record<string, I>): void;
  /** Проверка того, что прислал экран. */
  input?: Guard<I>;
  /** Действие, пока экран ничего не прислал. */
  idle?(state: S, player: string): I;
};

export type RobotTools = { random(): number; now: number; /** Память робота до конца матча. */ memory: Record<string, any> };
export type Thought = { act: string; payload?: Record<string, unknown>; /** Сколько думать, мс. */ wait: number; /** Пока key тот же, робот не начинает думать заново. */ key?: string };

export type RobotDefinition<V = any, I = any> = {
  /** Ход по тому, что робот видит на своём экране. null - сейчас ходить не нужно. */
  think?(view: V, me: string, tools: RobotTools): Thought | null;
  /** Для mode: realtime. Вызывается каждый шаг. */
  steer?(view: V, me: string, tools: RobotTools): I;
};

export type TimerView = { left: number; total: number; player: string | null; held: boolean };

/** Одно обновление экрана. */
export type Frame<V = unknown> = {
  v: V;
  scores: Record<string, number>;
  timer: TimerView | null;
  /** Матч стоит: кто-то потерял связь. */
  paused: boolean;
  /** Сколько мс осталось до продолжения после паузы. */
  hold: number;
  /** Кто вышел. */
  out: string[];
  /** realtime: номер последнего учтённого действия и действия всех игроков. */
  ack?: number;
  inputs?: Record<string, unknown>;
};

export type Standing = { id: string; score: number; place: number; left: boolean };
export type MatchResult = {
  standings: Standing[];
  /** Матч закончился раньше времени: остальные вышли. */
  walkover: boolean;
  ms: number;
  metrics: Record<string, { n: number; total: number }>;
  saves: Record<string, unknown>;
};

/** Кусок шрифта платформы: файл и буквы, которые в нём есть. */
export type GameFont = { data: ArrayBuffer; range: string };

/** Сообщения между платформой и окном игры. */
export type ToGame =
  | { t: 'init'; me: string; players: ScreenPlayer[]; mode: 'turns' | 'realtime'; hz: number; fonts: GameFont[]; frame: Frame | null; online: boolean }
  | { t: 'frame'; f: Frame }
  | { t: 'event'; e: unknown }
  | { t: 'players'; players: ScreenPlayer[] }
  | { t: 'online'; on: boolean };
export type FromGame =
  | { t: 'act'; a: string; p: unknown }
  | { t: 'input'; s: number; v: unknown[] }
  | { t: 'haptic'; k: Haptic }
  | { t: 'exit' }
  | { t: 'error'; m: string };
export type Haptic = 'light' | 'medium' | 'heavy' | 'success' | 'warning' | 'error';
