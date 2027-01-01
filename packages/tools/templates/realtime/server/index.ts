import { num, rules, shape } from '@unqualified-studio/critters-sdk';
import { type Point, type View, H, R, STAR_R, W, move } from '../shared/sim.ts';

const GOAL = 5;
const MATCH_MS = 120_000;
const { defineGame } = rules<View, Point>();

export default defineGame({
  start(ctx) {
    ctx.timer(MATCH_MS);
    return {
      bodies: Object.fromEntries(ctx.present.map((id, i) => [id, { x: (W * (i + 1)) / (ctx.present.length + 1), y: H - 20 }])),
      star: { x: W / 2, y: 30 },
      score: Object.fromEntries(ctx.present.map((id) => [id, 0])),
    };
  },

  input: shape({ x: num(0, W), y: num(0, H) }),
  idle: (s, me) => ({ ...s.bodies[me]! }),

  step(ctx, s, inputs) {
    move(s, inputs);
    const lucky = ctx.present.find((id) => Math.hypot(s.bodies[id]!.x - s.star.x, s.bodies[id]!.y - s.star.y) < R + STAR_R);
    if (!lucky) return;
    s.score[lucky]!++;
    s.star = { x: 10 + ctx.random() * (W - 20), y: 10 + ctx.random() * (H - 20) };
    ctx.emit({ k: 'star', by: lucky });
    ctx.metric('stars', 1, lucky);
    if (s.score[lucky]! >= GOAL) ctx.finish();
  },

  timeout: (ctx) => ctx.finish(),
  leave: (_ctx, s, id) => void delete s.bodies[id],
  view: (s) => s,
  scores: (s) => s.score,
});
