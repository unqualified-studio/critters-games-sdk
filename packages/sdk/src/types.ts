import type { Lang } from './lang.ts';

/** Игрок, каким его видит игра. id действует только в этом матче: p1, p2 и так далее. */
export type Player = { id: string; name: string; color: number; robot: boolean; /** Номер команды с нуля. Нет поля - каждый за себя. */ team?: number };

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
  /** Игрок доиграл, а матч ещё идёт. Уйдёт раньше остальных - место всё равно по scores(), а не последнее. */
  done(player: string): void;
  /** Этот матч не попадёт в таблицу лучших: другой режим, где счёт сравнивать нечестно. */
  unranked(): void;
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
  /**
   * Игрока нет: связь пропала или он свернул приложение (gone - true). Прислал первый ход - false. Если эта функция есть, матч в realtime
   * не ждёт пропавшего: решите, кто играет за него. Не вернётся за 30 секунд - придёт leave.
   */
  away?(ctx: Ctx, state: S, player: string, gone: boolean): void;
  /** Что видит этот игрок. Чужие карты и ответы сюда не кладите. */
  view(state: S, player: string): unknown;
  /** view и scores у всех игроков одинаковые, секретов в них нет. Тогда сервер готовит кадр один раз на всех. */
  sharedView?: boolean;
  /** Очки каждого. По ним платформа расставляет места, а игра показывает счёт. */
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
  /** fast: что каждый сделает на следующих шагах. Сервер это уже получил, но ещё не сыграл. */
  next?: Record<string, unknown[]>;
};

export type Standing = { id: string; score: number; place: number; left: boolean };
export type MatchResult = {
  standings: Standing[];
  /** Матч закончился раньше времени: остальные вышли. */
  walkover: boolean;
  ms: number;
  metrics: Record<string, { n: number; total: number }>;
  saves: Record<string, unknown>;
  /** Правила попросили не записывать счёт в таблицу лучших. */
  unranked?: boolean;
};

/** Кусок шрифта платформы: файл и буквы, которые в нём есть. */
export type GameFont = { data: ArrayBuffer; range: string };

/** Доступы, на которые нужно согласие игрока. Игра перечисляет их в game.json. */
export type Access = 'microphone' | 'camera' | 'motion' | 'location';
/**
 * Почему доступа нет: игрок отказал, на устройстве нет такого датчика,
 * доступ не указан в game.json, здесь его дать нельзя.
 */
export type AccessReason = 'denied' | 'missing' | 'undeclared' | 'unavailable';
/** Браузер по умолчанию чистит голос и вырезает остальное. Для храпа, свиста и музыки всё это выключают. */
export type MicrophoneOptions = { echoCancellation?: boolean; noiseSuppression?: boolean; autoGainControl?: boolean };
/** width - ширина кадра, от 16 до 640. fps - от 1 до 30. */
export type CameraOptions = { facing?: 'user' | 'environment'; width?: number; fps?: number };
/** Ускорение вместе с тяжестью, м/с², и наклон в градусах. */
export type Motion = { x: number; y: number; z: number; alpha: number; beta: number; gamma: number };
/** Широта, долгота и точность в метрах. */
export type Place = { lat: number; lon: number; accuracy: number };

/** Сколько пикселей у краёв закрывают чёлка, системные кнопки и полоса жестов. */
export type Insets = { top: number; right: number; bottom: number; left: number };

/** Строка таблицы лучших. Первые десять мест и сам игрок, если он ниже. */
export type TopRow = { place: number; name: string; avatar: string; score: number; me: boolean };

/** Сообщения между платформой и окном игры. */
export type ToGame =
  | { t: 'init'; me: string; players: ScreenPlayer[]; mode: 'turns' | 'realtime'; hz: number; fonts: GameFont[]; frame: Frame | null; online: boolean; access?: readonly Access[]; insets?: Insets; top?: boolean; share?: boolean; lang?: Lang; fast?: boolean }
  | { t: 'top'; id: number; rows: TopRow[] | null }
  | { t: 'shared'; id: number; done: boolean }
  | { t: 'insets'; insets: Insets }
  | { t: 'frame'; f: Frame }
  | { t: 'event'; e: unknown }
  | { t: 'players'; players: ScreenPlayer[] }
  | { t: 'online'; on: boolean }
  | { t: 'ping'; ms: number }
  | { t: 'opened'; id: number; info: unknown }
  | { t: 'refused'; id: number; reason: AccessReason }
  | { t: 'data'; id: number; d: unknown }
  | { t: 'live'; id: number; on: boolean };
export type FromGame =
  | { t: 'act'; a: string; p: unknown }
  | { t: 'input'; s: number; v: unknown[] }
  | { t: 'haptic'; k: Haptic }
  | { t: 'exit' }
  | { t: 'top'; id: number }
  | { t: 'share'; id: number; file: Blob; text?: string; name?: string }
  | { t: 'open'; id: number; k: Access; o: unknown }
  | { t: 'close'; id: number }
  | { t: 'next'; id: number }
  | { t: 'awake'; on: boolean }
  | { t: 'error'; m: string };
export type Haptic = 'light' | 'medium' | 'heavy' | 'success' | 'warning' | 'error';
