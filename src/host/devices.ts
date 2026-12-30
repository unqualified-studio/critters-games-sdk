import type { Lang } from '../lang.ts';
import type { Access, AccessReason, CameraOptions, FromGame, MicrophoneOptions, Motion, Place, ToGame } from '../types.ts';
import { TEXT } from './text.ts';

/**
 * Микрофон, камера, датчики и геопозиция для игры.
 * У окна игры нет своего адреса, и браузер ему устройства не даёт. Поэтому их включает платформа:
 * спрашивает игрока, берёт поток себе и передаёт в игру звук и кадры.
 */
export type Stop = () => void;
/**
 * Свои способы платформы вместо браузерных: например, в Telegram у датчиков и геопозиции отдельные методы.
 * Если не вышло, верните причину отказа.
 */
export type Native = {
  motion?(send: (m: Motion) => void): Promise<Stop | AccessReason>;
  location?(): Promise<Place | AccessReason>;
};
type Send = (d: unknown, move?: Transferable[]) => void;
type Session = { kind: Access; options: Record<string, unknown>; stop: Stop | null; /** Выключили, потому что страницу свернули. */ paused: boolean; /** Игра забрала прошлый кадр камеры. */ ready: boolean };
type Options = {
  field: HTMLElement;
  /** По чему помнить согласие: у двух игр может быть одно название. */
  game: string;
  title: string;
  lang: Lang;
  allowed: readonly Access[];
  native?: Native;
  post(m: ToGame, move?: Transferable[]): void;
};

/** Столько раз за матч можно отказать, дальше игра получает отказ без вопроса. */
const MAX_REFUSALS = 3;
const MAX_SESSIONS = 8;
const CHUNK = 1024;
/** Карточка появилась под пальцем посреди игры: такое нажатие согласием не считаем. */
const CARD_MS = 400;

/** Что игрок уже разрешил. До перезагрузки страницы второй раз не спрашиваем. */
const agreed = new Set<string>();

class Refusal extends Error {
  readonly reason: AccessReason;
  constructor(reason: AccessReason) {
    super(reason);
    this.reason = reason;
  }
}

const reasonOf = (err: unknown): AccessReason => {
  if (err instanceof Refusal) return err.reason;
  const name = (err as Error | null)?.name;
  return name === 'NotAllowedError' ? 'denied' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'missing' : 'unavailable';
};
const limit = (v: unknown, min: number, max: number, usual: number) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v as number)) : usual);

export function createDevices({ field, game, title, lang, allowed, native = {}, post }: Options) {
  const t = TEXT[lang];
  const sessions = new Map<number, Session>();
  let shown = true;
  let refusals = 0;
  let asking: Promise<unknown> = Promise.resolve();
  let card: { close(yes: boolean): void } | null = null;
  let awake = false;
  let lock: WakeLockSentinel | null = null;
  let locking = false;
  let dead = false;
  /** Обещали узнать место один раз. */
  let place: Place | null = null;

  const visible = () => shown && !document.hidden;

  function ask(kind: Access): Promise<boolean> {
    const key = `${game}:${kind}`;
    if (agreed.has(key)) return Promise.resolve(true);
    if (dead || refusals >= MAX_REFUSALS) return Promise.resolve(false);
    return new Promise((done) => {
      const [asks, why] = t.access[kind];
      const box = document.createElement('div');
      box.className = 'crt-ask';
      box.role = 'dialog';
      box.ariaLabel = asks(title);
      box.tabIndex = -1;
      const add = (tag: string, text: string) => {
        const e = document.createElement(tag);
        e.textContent = text;
        box.append(e);
        return e;
      };
      const close = (yes: boolean) => {
        card = null;
        box.remove();
        if (yes) agreed.add(key);
        else refusals++;
        done(yes);
      };
      add('h2', asks(title));
      add('p', why);
      const yes = add('button', t.allow);
      yes.className = 'yes';
      const since = performance.now();
      yes.onclick = () => { if (performance.now() - since > CARD_MS) close(true); };
      add('button', t.later).onclick = () => close(false);
      card = { close };
      field.append(box);
      box.focus({ preventScroll: true });
    });
  }

  async function open(id: number, kind: Access, raw: unknown) {
    const s: Session = { kind, options: (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>, stop: null, paused: false, ready: true };
    try {
      if (!allowed.includes(kind)) throw new Refusal('undeclared');
      if (sessions.has(id) || sessions.size >= MAX_SESSIONS) throw new Refusal('unavailable');
      sessions.set(id, s);
      // Вопросы идут по одному, даже если игра просит всё сразу.
      const answer = asking.then(() => sessions.get(id) === s && ask(kind));
      asking = answer;
      if (!await answer) throw new Refusal('denied');
      if (sessions.get(id) !== s) return;
      if (kind === 'location') {
        const found = place ?? await (native.location ?? locate)();
        if (typeof found === 'string') throw new Refusal(found);
        place = found;
        if (sessions.get(id) !== s) return;
        sessions.delete(id);
        post({ t: 'opened', id, info: found });
        return;
      }
      const info = await start(id, s);
      if (sessions.get(id) !== s) return;
      post({ t: 'opened', id, info });
      if (!visible()) pause(id, s);
    } catch (err) {
      if (sessions.get(id) === s) sessions.delete(id);
      if (!dead) post({ t: 'refused', id, reason: reasonOf(err) });
    }
  }

  async function start(id: number, s: Session): Promise<unknown> {
    s.paused = false;
    s.ready = true;
    const send: Send = (d, move) => post({ t: 'data', id, d }, move);
    const ended = () => { if (sessions.get(id) === s) close(id); };
    const { stop, info } = await (s.kind === 'microphone' ? microphone(s.options, send, ended) : s.kind === 'camera' ? camera(s, send, ended) : motion(send, native.motion));
    // Пока устройство включалось, игра успела передумать.
    if (sessions.get(id) === s) s.stop = stop;
    else stop();
    return info;
  }

  function pause(id: number, s: Session) {
    if (!s.stop) return;
    s.stop();
    s.stop = null;
    s.paused = true;
    post({ t: 'live', id, on: false });
  }

  function close(id: number) {
    const s = sessions.get(id);
    if (!s) return;
    pause(id, s);
    sessions.delete(id);
  }

  /** Страницу свернули - отпускаем устройства, вернулись - включаем снова. */
  function refresh() {
    for (const [id, s] of sessions) {
      if (!visible()) pause(id, s);
      else if (s.paused) {
        start(id, s).then(() => {
          if (sessions.get(id) !== s) return;
          post({ t: 'live', id, on: true });
          if (!visible()) pause(id, s);
        }, () => close(id));
      }
    }
    void keepAwake();
  }

  async function keepAwake() {
    if (!awake || !visible()) {
      void lock?.release().catch(() => {});
      lock = null;
      return;
    }
    if (locking || (lock && !lock.released)) return;
    locking = true;
    const next = await navigator.wakeLock?.request('screen').catch(() => null) ?? null;
    locking = false;
    if (awake && visible() && !dead) lock = next;
    else void next?.release().catch(() => {});
  }

  function reset() {
    card?.close(false);
    for (const id of [...sessions.keys()]) close(id);
    awake = false;
    void keepAwake();
  }

  document.addEventListener('visibilitychange', refresh);
  return {
    receive(m: FromGame) {
      if (dead) return;
      if (m.t === 'open' && Number.isSafeInteger(m.id)) void open(m.id, m.k, m.o);
      else if (m.t === 'close') close(m.id);
      else if (m.t === 'next') {
        const s = sessions.get(m.id);
        if (s) s.ready = true;
      } else if (m.t === 'awake') {
        awake = m.on === true;
        void keepAwake();
      }
    },
    active(on: boolean) {
      shown = on;
      refresh();
    },
    /** Окно игры открылось заново: всё, что оно просило раньше, ему больше не нужно. */
    reset,
    destroy() {
      dead = true;
      document.removeEventListener('visibilitychange', refresh);
      reset();
    },
  };
}

type Running = { stop: Stop; info: unknown };

function media(constraints: MediaStreamConstraints): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Refusal('unavailable');
  return navigator.mediaDevices.getUserMedia(constraints);
}

const RECORDER = `registerProcessor('critters-mic', class extends AudioWorkletProcessor {
  buffer = new Float32Array(${CHUNK}); size = 0;
  process([input]) {
    const from = input[0];
    if (from) for (let i = 0; i < from.length; i++) {
      this.buffer[this.size++] = from[i];
      if (this.size === ${CHUNK}) { this.port.postMessage(this.buffer, [this.buffer.buffer]); this.buffer = new Float32Array(${CHUNK}); this.size = 0; }
    }
    return true;
  }
})`;

async function microphone(o: MicrophoneOptions, send: Send, ended: Stop): Promise<Running> {
  const { echoCancellation = true, noiseSuppression = true, autoGainControl = true } = o;
  const stream = await media({ audio: { echoCancellation, noiseSuppression, autoGainControl } });
  const ctx = new AudioContext();
  const stop = () => {
    for (const t of stream.getTracks()) t.stop();
    void ctx.close().catch(() => {});
  };
  try {
    void ctx.resume().catch(() => {});
    const source = ctx.createMediaStreamSource(stream);
    const node = await recorder(ctx, (d) => send(d, [d.buffer as ArrayBuffer]));
    // Выход пустой, но без него браузер не прокачивает звук через узел.
    source.connect(node).connect(ctx.destination);
    stream.getAudioTracks()[0]!.onended = ended;
    return { stop, info: { sampleRate: ctx.sampleRate } };
  } catch (err) {
    stop();
    throw err;
  }
}

/** Отдаёт звук кусками. Там, где worklet запрещён правилами страницы, работает старый способ. */
async function recorder(ctx: AudioContext, take: (d: Float32Array) => void): Promise<AudioNode> {
  const url = URL.createObjectURL(new Blob([RECORDER], { type: 'text/javascript' }));
  try {
    await ctx.audioWorklet.addModule(url);
    const node = new AudioWorkletNode(ctx, 'critters-mic');
    node.port.onmessage = (e: MessageEvent<Float32Array>) => take(e.data);
    return node;
  } catch {
    const node = ctx.createScriptProcessor(CHUNK, 1, 1);
    node.onaudioprocess = (e) => take(e.inputBuffer.getChannelData(0).slice());
    return node;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function camera(s: Session, send: Send, ended: Stop): Promise<Running> {
  const o = s.options as CameraOptions;
  const width = Math.round(limit(o.width, 16, 640, 320));
  const every = 1000 / limit(o.fps, 1, 30, 15);
  const stream = await media({ video: { facingMode: o.facing === 'environment' ? 'environment' : 'user', width: { ideal: Math.max(width, 320) } } });
  const video = document.createElement('video');
  let raf = 0;
  const stop = () => {
    cancelAnimationFrame(raf);
    for (const t of stream.getTracks()) t.stop();
    video.srcObject = null;
  };
  try {
    video.muted = video.playsInline = true;
    video.srcObject = stream;
    await video.play();
    stream.getVideoTracks()[0]!.onended = ended;
  } catch (err) {
    stop();
    throw err;
  }
  let last = 0;
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    // Допуск нужен, чтобы 15 кадров не превратились в 12 из-за частоты экрана.
    if (!s.ready || !video.videoWidth || now - last < every - 4) return;
    s.ready = false;
    last = now;
    const w = Math.min(width, video.videoWidth);
    createImageBitmap(video, { resizeWidth: w, resizeHeight: Math.max(1, Math.round((w * video.videoHeight) / video.videoWidth)) })
      .then((frame) => (stream.active ? send(frame, [frame]) : frame.close()), () => { s.ready = true; });
  };
  raf = requestAnimationFrame(loop);
  return { stop, info: null };
}

async function motion(send: Send, native: Native['motion']): Promise<Running> {
  if (native) {
    const stop = await native(send);
    if (typeof stop === 'string') throw new Refusal(stop);
    return { stop, info: null };
  }
  if (!('DeviceMotionEvent' in window)) throw new Refusal('unavailable');
  // На iPhone датчики включаются только с разрешения, и просить его надо сразу после нажатия.
  type Asks = { requestPermission?(): Promise<PermissionState> };
  const answers = await Promise.all([DeviceMotionEvent as Asks, DeviceOrientationEvent as Asks].map((e) => e.requestPermission?.()));
  if (answers.includes('denied')) throw new Refusal('denied');
  const now: Motion = { x: 0, y: 0, z: 0, alpha: 0, beta: 0, gamma: 0 };
  let found = () => {};
  const moved = ({ accelerationIncludingGravity: a }: DeviceMotionEvent) => {
    // На компьютере событие приходит, но пустое.
    if (!a || a.x === null) return;
    Object.assign(now, { x: a.x, y: a.y ?? 0, z: a.z ?? 0 });
    found();
    send({ ...now });
  };
  const turned = (e: DeviceOrientationEvent) => {
    if (e.beta !== null) Object.assign(now, { alpha: e.alpha ?? 0, beta: e.beta, gamma: e.gamma ?? 0 });
  };
  addEventListener('devicemotion', moved);
  addEventListener('deviceorientation', turned);
  const stop = () => {
    removeEventListener('devicemotion', moved);
    removeEventListener('deviceorientation', turned);
  };
  const works = await new Promise<boolean>((done) => {
    found = () => done(true);
    setTimeout(done, 1_000, false);
  });
  if (works) return { stop, info: null };
  stop();
  throw new Refusal('missing');
}

function locate(): Promise<Place> {
  return new Promise((done, fail) => {
    if (!navigator.geolocation) return fail(new Refusal('unavailable'));
    navigator.geolocation.getCurrentPosition(
      ({ coords: c }) => done({ lat: c.latitude, lon: c.longitude, accuracy: c.accuracy }),
      (e) => fail(new Refusal(e.code === e.PERMISSION_DENIED ? 'denied' : 'missing')),
      { timeout: 15_000, maximumAge: 60_000 },
    );
  });
}
