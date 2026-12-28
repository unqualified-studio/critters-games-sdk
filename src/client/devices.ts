import type { Access, AccessReason, CameraOptions, FromGame, MicrophoneOptions, Motion, Place, ToGame } from '../types.ts';

/** Доступа нет. Почему - в reason. */
export class AccessError extends Error {
  readonly access: Access;
  readonly reason: AccessReason;
  constructor(access: Access, reason: AccessReason) {
    super(`Нет доступа: ${access}, ${reason}`);
    this.name = 'AccessError';
    this.access = access;
    this.reason = reason;
  }
}

type Device = {
  /** false, пока игра свёрнута: платформа выключает устройство и сама включает обратно. */
  readonly live: boolean;
  onLive(fn: (on: boolean) => void): () => void;
  close(): void;
};
export type Microphone = Device & {
  readonly sampleRate: number;
  /** Звук кусками по 1024 значения от -1 до 1. */
  onSound(fn: (samples: Float32Array<ArrayBuffer>) => void): () => void;
  /** Тот же звук узлом Web Audio: для анализатора, фильтров, записи. Отстаёт примерно на 60 мс. */
  node(ctx: AudioContext): AudioNode;
};
export type Camera = Device & {
  /** Кадр можно рисовать на canvas, пока работает fn. Потом SDK его закроет. */
  onFrame(fn: (frame: ImageBitmap) => void): () => void;
};
export type MotionSensor = Device & { onMove(fn: (m: Motion) => void): () => void };

/** Каждый доступ указывают в game.json и просят, когда он понадобился: игрок увидит вопрос платформы. Отказ - AccessError. */
export type Devices = {
  microphone(o?: MicrophoneOptions): Promise<Microphone>;
  camera(o?: CameraOptions): Promise<Camera>;
  motion(): Promise<MotionSensor>;
  /** Где игрок сейчас, один раз. */
  location(): Promise<Place>;
  /** Не гасить экран. Согласие не нужно. */
  keepAwake(on: boolean): void;
};

type Line = { kind: Access; open(info: unknown): void; refuse(e: AccessError): void; data(d: any): void; live(on: boolean): void };
const LAG = 0.06;

export function createDevices(send: (m: FromGame) => void) {
  const lines = new Map<number, Line>();
  let allowed: readonly Access[] | undefined;
  let last = 0;

  /** Просит доступ. make получает ответ платформы и собирает то, что увидит игра. */
  function request<T, D = never>(kind: Access, options: object, make: (info: any, device: Device, on: (fn: (d: D) => void) => () => void) => T, after?: (id: number, d: D) => void): Promise<T> {
    return new Promise((ready, fail) => {
      // Старая платформа про доступы не знает и на просьбу не ответит.
      if (!allowed) return fail(new AccessError(kind, 'unavailable'));
      const id = ++last;
      const data = new Set<(d: D) => void>();
      const lives = new Set<(on: boolean) => void>();
      const add = <F>(set: Set<F>) => (fn: F) => (set.add(fn), () => void set.delete(fn));
      let live = true;
      const device: Device = {
        get live() { return live; },
        onLive: add(lives),
        close() {
          if (lines.delete(id)) send({ t: 'close', id });
          live = false;
        },
      };
      lines.set(id, {
        kind,
        open: (info) => {
          // Геопозицию платформа отдаёт один раз, дальше слушать нечего.
          if (kind === 'location') lines.delete(id);
          ready(make(info, device, add(data)));
        },
        refuse: (e) => { lines.delete(id); fail(e); },
        data: (d) => {
          for (const fn of data) fn(d);
          after?.(id, d);
        },
        live: (on) => {
          live = on;
          for (const fn of lives) fn(on);
        },
      });
      send({ t: 'open', id, k: kind, o: options });
    });
  }

  const api: Devices = {
    microphone: (o = {}) => request<Microphone, Float32Array<ArrayBuffer>>('microphone', o, ({ sampleRate }, device, onSound) => share(device, {
      sampleRate, onSound,
      node(ctx: AudioContext) {
        const out = ctx.createGain();
        let at = 0;
        // Куски ставим встык. Опоздали или накопились - начинаем очередь заново.
        onSound((d) => {
          if (ctx.state !== 'running') return;
          const now = ctx.currentTime;
          if (at < now || at > now + LAG * 5) at = now + LAG;
          const buffer = ctx.createBuffer(1, d.length, sampleRate);
          buffer.copyToChannel(d, 0);
          const source = ctx.createBufferSource();
          source.buffer = buffer;
          source.connect(out);
          source.start(at);
          at += buffer.duration;
        });
        return out;
      },
    })),
    camera: (o = {}) => request<Camera, ImageBitmap>('camera', o, (_info, device, onFrame) => share(device, { onFrame }), (id, frame) => {
      frame.close();
      send({ t: 'next', id });
    }),
    motion: () => request<MotionSensor, Motion>('motion', {}, (_info, device, onMove) => share(device, { onMove })),
    location: () => request<Place>('location', {}, (place) => place),
    keepAwake: (on) => { if (allowed) send({ t: 'awake', on }); },
  };

  return {
    api,
    allow(list: readonly Access[] | undefined) { allowed = list; },
    /** true, если сообщение было про устройства. */
    receive(m: ToGame): boolean {
      if (m.t !== 'opened' && m.t !== 'refused' && m.t !== 'data' && m.t !== 'live') return false;
      const line = lines.get(m.id);
      if (!line) {
        // Кадр пришёл, когда камеру уже закрыли: освобождаем память.
        if (m.t === 'data') (m.d as { close?(): void }).close?.();
      } else if (m.t === 'opened') line.open(m.info);
      else if (m.t === 'refused') line.refuse(new AccessError(line.kind, m.reason));
      else if (m.t === 'data') line.data(m.d);
      else line.live(m.on);
      return true;
    },
  };
}

/** Object.assign скопировал бы live числом на сейчас, а он меняется. */
const share = <T extends object>(device: Device, extra: T): Device & T => Object.defineProperties(extra, Object.getOwnPropertyDescriptors(device)) as Device & T;
