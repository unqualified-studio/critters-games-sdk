/// <reference path="../assets.d.ts" />
import { type Devices, createDevices } from './devices.ts';
import { DEFAULT_LANG, type Lang, type Texts } from '../lang.ts';
import type { Frame, FromGame, Haptic, Insets, ScreenPlayer, ToGame, TopRow } from '../types.ts';

export type { Frame, Haptic, Insets, ScreenPlayer, TopRow } from '../types.ts';
export { AccessError, type Camera, type Microphone, type MotionSensor } from './devices.ts';
export type { Access, AccessReason, CameraOptions, MicrophoneOptions, Motion, Place } from '../types.ts';
export { createPredictor, foresee, short, type Predictor } from './predictor.ts';
export { type Mood, PLAYER_COLORS, critterUrl } from '../critters.ts';
export { type Lang, ruPlural } from '../lang.ts';

/** Язык игрока. До connect() - запасной. */
let spoken: Lang = DEFAULT_LANG;

/**
 * Тексты экрана на всех языках: const t = texts({ en: { go: 'Go!' }, ru: { go: 'Вперёд!' }, uz: { go: 'Olgʻa!' } }).
 * Дальше t.go сам возвращает строку на языке игрока. Читайте её при рисовании, а не при загрузке файла: до connect() язык ещё неизвестен.
 */
export const texts = <T extends object>(all: Texts<T>): T => new Proxy(all.en, { get: (_, key) => (all[spoken] as T)[key as keyof T] });

export type GameClient<V = any> = Devices & {
  readonly me: ScreenPlayer;
  readonly players: readonly ScreenPlayer[];
  /** Последнее обновление. До первого кадра - null. */
  readonly frame: Frame<V> | null;
  /** Есть ли связь с сервером. */
  readonly online: boolean;
  /** Сколько мс сообщение идёт до сервера и обратно. null - ещё не измерили. */
  readonly ping: number | null;
  readonly hz: number;
  /** По сколько шагов отправлять в одном client.input(). Обычно 2, с fast - 1, пока связь хорошая. Меняется по ходу матча. */
  readonly batch: number;
  /** Язык игрока: en, ru или uz. */
  readonly lang: Lang;
  /** Отступы от чёлки и системных кнопок. В стилях это --safe-top, --safe-right, --safe-bottom и --safe-left. */
  readonly insets: Insets;
  /** Сколько осталось на таймере прямо сейчас, мс. */
  timeLeft(): number;
  act(name: string, payload?: Record<string, unknown>): void;
  /** realtime: действия по шагам, начиная с номера seq. Обычно это делает createPredictor. */
  input(seq: number, values: unknown[]): void;
  haptic(kind: Haptic): void;
  /** Спросить, точно ли игрок уходит, и закончить матч. Кнопку выхода рисует сама игра. */
  exit(): void;
  /** Лучшие результаты одиночных матчей этой игры. null - таблицы сейчас нет. */
  top(): Promise<TopRow[] | null>;
  /** Есть ли у платформы карточка «Поделиться». */
  readonly canShare: boolean;
  /**
   * Показать карточку с картинкой или видео: игрок сам решит, отправить, сохранить или закрыть.
   * PNG, JPEG, MP4 или WebM до 45 МБ. true - отправил или сохранил.
   */
  share(file: Blob, o?: { text?: string; /** Имя файла без расширения, латиницей. */ name?: string }): Promise<boolean>;
  onFrame(fn: (f: Frame<V>) => void): () => void;
  onEvent(fn: (e: any) => void): () => void;
  /** Любое изменение: кадр, состав, связь или отступы. */
  onChange(fn: () => void): () => void;
};

/** С fast: при таком пинге вдвое больше пакетов только забивают канал, а при таком связь снова хорошая. */
const WEAK_MS = 150, GOOD_MS = 120;

/** Знакомится с платформой. Вызывается один раз при запуске игры. */
export function connect<V = any>(): Promise<GameClient<V>> {
  return new Promise((ready) => {
    addEventListener('message', function hello(e: MessageEvent) {
      if (e.source !== parent || e.data !== 'critters:port' || !e.ports[0]) return;
      removeEventListener('message', hello);
      const port = e.ports[0];
      const frames = new Set<(f: Frame<V>) => void>();
      const events = new Set<(e: any) => void>();
      const changes = new Set<() => void>();
      const on = <T>(set: Set<T>) => (fn: T) => (set.add(fn), () => void set.delete(fn));
      const send = (m: FromGame) => port.postMessage(m);
      let me = '', players: ScreenPlayer[] = [], frame: Frame<V> | null = null, online = true, hz = 60, at = 0, ping: number | null = null, fast = false, weak = false;
      let insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
      const tops = new Map<number, (rows: TopRow[] | null) => void>();
      const shares = new Map<number, (done: boolean) => void>();
      let canTop = false, canShare = false, asked = 0;
      const devices = createDevices(send);
      const client: GameClient<V> = {
        ...devices.api,
        get me() { return players.find((p) => p.id === me)!; },
        get players() { return players; },
        get frame() { return frame; },
        get online() { return online; },
        get ping() { return ping; },
        get hz() { return hz; },
        get batch() { return fast && !weak ? 1 : 2; },
        get lang() { return spoken; },
        get insets() { return insets; },
        timeLeft() {
          const t = frame?.timer;
          if (!t || !frame) return 0;
          // На паузе и на отсчёте перед продолжением время матча стоит, поэтому и часы стоят.
          return t.held || frame.paused ? t.left : Math.max(0, t.left - Math.max(0, performance.now() - at - frame.hold));
        },
        act: (a, p = {}) => send({ t: 'act', a, p }),
        input: (s, v) => send({ t: 'input', s, v }),
        haptic: (k) => send({ t: 'haptic', k }),
        exit: () => send({ t: 'exit' }),
        top: () => new Promise((done) => {
          if (!canTop) return done(null);
          tops.set(++asked, done);
          send({ t: 'top', id: asked });
        }),
        get canShare() { return canShare; },
        share: (file, o = {}) => new Promise((done) => {
          if (!canShare) return done(false);
          shares.set(++asked, done);
          send({ t: 'share', id: asked, file, ...o });
        }),
        onFrame: on(frames), onEvent: on(events), onChange: on(changes),
      };
      const setFrame = (f: Frame<V>) => {
        frame = f;
        at = performance.now();
        for (const fn of frames) fn(f);
      };
      const setInsets = (next: Insets) => {
        insets = next;
        for (const [side, px] of Object.entries(next)) document.documentElement.style.setProperty(`--safe-${side}`, `${px}px`);
      };
      port.onmessage = ({ data }: MessageEvent<ToGame>) => {
        if (data.t === 'event') {
          for (const fn of events) fn(data.e);
          return;
        }
        if (data.t === 'top') {
          tops.get(data.id)?.(data.rows);
          tops.delete(data.id);
          return;
        }
        if (data.t === 'shared') {
          shares.get(data.id)?.(data.done);
          shares.delete(data.id);
          return;
        }
        if (devices.receive(data)) return;
        if (data.t === 'init') {
          devices.allow(data.access);
          spoken = data.lang ?? DEFAULT_LANG;
          document.documentElement.lang = spoken;
          canTop = !!data.top;
          canShare = !!data.share;
          fast = !!data.fast;
          ({ me, players, online, hz } = data);
          if (data.insets) setInsets(data.insets);
          for (const f of data.fonts) document.fonts.add(new FontFace('Critters', f.data, { weight: '100 900', unicodeRange: f.range }));
          if (data.frame) setFrame(data.frame as Frame<V>);
          ready(client);
        } else if (data.t === 'frame') setFrame(data.f as Frame<V>);
        else if (data.t === 'players') players = data.players;
        else if (data.t === 'online') online = data.on;
        else if (data.t === 'ping') {
          ping = data.ms;
          weak = ping > (weak ? GOOD_MS : WEAK_MS);
        }
        else if (data.t === 'insets') setInsets(data.insets);
        for (const fn of changes) fn();
      };
      const fail = (m: unknown) => send({ t: 'error', m: String(m).slice(0, 1000) });
      window.addEventListener('error', (x: ErrorEvent) => fail(x.error?.stack ?? x.message));
      window.addEventListener('unhandledrejection', (x: PromiseRejectionEvent) => fail(x.reason?.stack ?? x.reason));
    });
    parent.postMessage('critters:hello', '*');
  });
}
