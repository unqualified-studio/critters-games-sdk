import type { Frame } from '../types.ts';
import type { GameClient } from './index.ts';

type Point = { x: number; y: number };
type Options<S, I> = {
  /** Та же физика, что и в step() на сервере. Меняет state на месте. */
  step(state: S, inputs: Record<string, I>): void;
  /** Что игрок делает прямо сейчас: куда ведёт палец. */
  input(state: S): I;
  /** Что сглаживать при поправках: шайба, фишки. */
  bodies(state: S): Record<string, Point>;
  /** Ошибку больше этой исправляем сразу, без сглаживания. */
  snap?: number;
};
export type Predictor<S> = { readonly state: S | null; /** Где рисовать предмет, с учётом сглаживания. */ at(body: string): Point; stop(): void };

const MAX_PENDING = 90;
/** За это время от поправки сервера остаётся треть. Быстрее - заметны рывки, медленнее - предмет плывёт. */
const SMOOTH_MS = 400;

/**
 * Округляет дробные числа действия до четырёх знаков: на глаз разницы нет, а по сети число идёт в несколько раз короче.
 * Своя физика и сервер обязаны получить одно и то же, поэтому округляйте до того, как действие сыграно на экране.
 */
export function short<T>(v: T): T {
  if (typeof v === 'number') return (Number.isFinite(v) ? Math.round(v * 10_000) / 10_000 : v) as T;
  if (typeof v !== 'object' || v === null) return v;
  return (Array.isArray(v) ? v.map(short) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, short(x)]))) as T;
}

/**
 * Что делают остальные на следующих шагах. Каждый вызов - ещё один шаг вперёд от кадра:
 * сначала ходы, которые сервер уже получил (с fast), дальше каждый продолжает делать последнее.
 */
export function foresee<I>(f: Frame): () => Record<string, I> {
  let now = (f.inputs ?? {}) as Record<string, I>, i = 0;
  return () => {
    const step = i++;
    for (const [id, list] of Object.entries(f.next ?? {})) if (step < list.length) now = { ...now, [id]: list[step] as I };
    return now;
  };
}

/**
 * Своё действие видно сразу, не дожидаясь сервера. Каждый кадр сервера проигрываем вперёд
 * с действиями, которые он ещё не учёл, а расхождение размазываем по нескольким кадрам.
 */
export function createPredictor<S, I>(client: GameClient<S>, o: Options<S, I>): Predictor<S> {
  const dt = 1000 / client.hz, fade = Math.exp(-dt / SMOOTH_MS);
  const errors = new Map<string, Point>();
  let state: S | null = null;
  let others: () => Record<string, I> = () => ({});
  let pending: { seq: number; value: I }[] = [];
  let unsent: I[] = [];
  let seq = 0;
  let stopped = true;
  let last = performance.now();
  let raf = 0;

  const at = (name: string): Point => {
    const p = state ? o.bodies(state)[name] ?? { x: 0, y: 0 } : { x: 0, y: 0 };
    const e = errors.get(name);
    return e ? { x: p.x + e.x, y: p.y + e.y } : { x: p.x, y: p.y };
  };
  const advance = (value: I) => o.step(state!, { ...others(), [client.me.id]: value });

  function accept(f: Frame<S>) {
    const before = state ? Object.keys(o.bodies(state)).map((k) => [k, at(k)] as const) : [];
    state = structuredClone(f.v);
    others = foresee<I>(f);
    stopped = f.paused || f.hold > 0;
    pending = pending.filter((p) => p.seq > (f.ack ?? 0));
    if (!stopped) for (const p of pending) advance(p.value);
    const now = o.bodies(state);
    for (const [k, was] of before) {
      const e = now[k] ? { x: was.x - now[k].x, y: was.y - now[k].y } : { x: 0, y: 0 };
      errors.set(k, Math.hypot(e.x, e.y) > (o.snap ?? 45) ? { x: 0, y: 0 } : e);
    }
  }

  function loop(t: number) {
    raf = requestAnimationFrame(loop);
    let behind = Math.min(t - last, 250);
    while (behind >= dt - 0.01) {
      behind -= dt;
      if (!client.online) pending = [], unsent = [];
      if (!state || stopped || !client.online) continue;
      const value = short(o.input(state));
      pending.push({ seq: ++seq, value });
      if (pending.length > MAX_PENDING) pending.shift();
      unsent.push(value);
      if (unsent.length >= client.batch) {
        client.input(seq - unsent.length + 1, unsent);
        unsent = [];
      }
      for (const e of errors.values()) {
        e.x *= fade;
        e.y *= fade;
      }
      advance(value);
    }
    last = t - Math.max(0, behind);
  }

  const off = client.onFrame(accept);
  if (client.frame) accept(client.frame);
  raf = requestAnimationFrame(loop);
  return {
    get state() { return state; },
    at,
    stop() {
      off();
      cancelAnimationFrame(raf);
    },
  };
}
