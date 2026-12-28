import { type Ctx, num, rules, shape } from '@critters/sdk';
import { type Boxer, type Glove, IDLE, type Input, type Ring, placeBoxers, step } from '../shared/sim.ts';

const FIGHT_MS = 60_000;
const EXTRA_MS = 20_000;
const MAX_EXTRA = 3;
/** Столько победитель радуется, прежде чем появятся итоги. */
const CHEER_MS = 2_600;

const { defineGame } = rules<Ring, Input>();
const seconds = (s: Ring, id: string) => Math.floor(s.b[id]?.up ?? 0);

export default defineGame({
  start(ctx) {
    ctx.timer(FIGHT_MS);
    return placeBoxers(ctx.shuffle(ctx.present));
  },

  input: shape({ x: num(-1, 1), z: num(-1, 1), s: num(-1, 1) }),
  idle: () => ({ ...IDLE }),

  step(ctx, s, inputs) {
    for (const e of step(s, inputs)) {
      ctx.emit(e.k === 'fall' ? e : { ...e, x: short(e.x), y: short(e.y), z: short(e.z), p: short(e.p) });
      if (e.k === 'hit') ctx.metric('hits', 1, e.by);
      if (e.k === 'fall') {
        ctx.metric('falls', 1, e.who);
        ctx.metric('dizzy', e.self ? 1 : 0, e.who);
      }
    }
  },

  timeout(ctx, s) {
    if (s.phase === 'end') return ctx.finish();
    const top = ctx.present.map((id) => seconds(s, id)).sort((a, b) => b - a);
    if (top[0] === top[1] && s.extra < MAX_EXTRA) {
      s.extra++;
      ctx.emit({ k: 'extra' });
      return ctx.timer(EXTRA_MS);
    }
    end(ctx, s);
  },

  leave: (_ctx, s, id) => void delete s.b[id],
  // На экран хватит трёх знаков: так обновления вдвое легче.
  view: (s): Ring => ({ ...s, b: Object.fromEntries(Object.entries(s.b).map(([id, b]) => [id, light(b)])) }),
  scores: (s) => Object.fromEntries(['p1', 'p2', 'p3', 'p4'].map((id) => [id, seconds(s, id)])),
});

function end(ctx: Ctx, s: Ring) {
  s.phase = 'end';
  ctx.metric('extra', s.extra ? 1 : 0);
  ctx.emit({ k: 'end' });
  ctx.timer(CHEER_MS);
}

const short = (n: number) => Math.round(n * 1000) / 1000;
const round = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? short(v) : v])) as T;
const light = (b: Boxer): Boxer => ({ ...round(b), g: b.g.map((g) => round<Glove>(g)) as Boxer['g'] });
