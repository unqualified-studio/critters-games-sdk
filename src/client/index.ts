/// <reference path="../assets.d.ts" />
import { type Devices, createDevices } from './devices.ts';
import type { Frame, FromGame, Haptic, ScreenPlayer, ToGame } from '../types.ts';

export type { Frame, Haptic, ScreenPlayer } from '../types.ts';
export { AccessError, type Camera, type Microphone, type MotionSensor } from './devices.ts';
export type { Access, AccessReason, CameraOptions, MicrophoneOptions, Motion, Place } from '../types.ts';
export { createPredictor, type Predictor } from './predictor.ts';
export { type Mood, PLAYER_COLORS, critterUrl } from '../critters.ts';

export type GameClient<V = any> = Devices & {
  readonly me: ScreenPlayer;
  readonly players: readonly ScreenPlayer[];
  /** Последнее обновление. До первого кадра - null. */
  readonly frame: Frame<V> | null;
  /** Есть ли связь с сервером. */
  readonly online: boolean;
  readonly hz: number;
  /** Сколько осталось на таймере прямо сейчас, мс. */
  timeLeft(): number;
  act(name: string, payload?: Record<string, unknown>): void;
  /** realtime: действия по шагам, начиная с номера seq. Обычно это делает createPredictor. */
  input(seq: number, values: unknown[]): void;
  haptic(kind: Haptic): void;
  exit(): void;
  onFrame(fn: (f: Frame<V>) => void): () => void;
  onEvent(fn: (e: any) => void): () => void;
  /** Любое изменение: кадр, состав или связь. */
  onChange(fn: () => void): () => void;
};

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
      let me = '', players: ScreenPlayer[] = [], frame: Frame<V> | null = null, online = true, hz = 60, at = 0;
      const devices = createDevices(send);
      const client: GameClient<V> = {
        ...devices.api,
        get me() { return players.find((p) => p.id === me)!; },
        get players() { return players; },
        get frame() { return frame; },
        get online() { return online; },
        get hz() { return hz; },
        timeLeft() {
          const t = frame?.timer;
          return !t ? 0 : t.held ? t.left : Math.max(0, t.left - (performance.now() - at));
        },
        act: (a, p = {}) => send({ t: 'act', a, p }),
        input: (s, v) => send({ t: 'input', s, v }),
        haptic: (k) => send({ t: 'haptic', k }),
        exit: () => send({ t: 'exit' }),
        onFrame: on(frames), onEvent: on(events), onChange: on(changes),
      };
      const setFrame = (f: Frame<V>) => {
        frame = f;
        at = performance.now();
        for (const fn of frames) fn(f);
      };
      port.onmessage = ({ data }: MessageEvent<ToGame>) => {
        if (data.t === 'event') {
          for (const fn of events) fn(data.e);
          return;
        }
        if (devices.receive(data)) return;
        if (data.t === 'init') {
          devices.allow(data.access);
          ({ me, players, online, hz } = data);
          for (const f of data.fonts) document.fonts.add(new FontFace('Critters', f.data, { weight: '100 900', unicodeRange: f.range }));
          if (data.frame) setFrame(data.frame as Frame<V>);
          ready(client);
        } else if (data.t === 'frame') setFrame(data.f as Frame<V>);
        else if (data.t === 'players') players = data.players;
        else if (data.t === 'online') online = data.on;
        for (const fn of changes) fn();
      };
      const fail = (m: unknown) => send({ t: 'error', m: String(m).slice(0, 1000) });
      window.addEventListener('error', (x: ErrorEvent) => fail(x.error?.stack ?? x.message));
      window.addEventListener('unhandledrejection', (x: PromiseRejectionEvent) => fail(x.reason?.stack ?? x.reason));
    });
    parent.postMessage('critters:hello', '*');
  });
}
