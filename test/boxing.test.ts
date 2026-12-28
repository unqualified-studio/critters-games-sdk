import { expect, test } from 'bun:test';
import { join } from 'node:path';
import game from '../examples/rubber-boxing/server/index.ts';
import robot from '../examples/rubber-boxing/server/robot.ts';
import { BEST_REACH, type Hit, IDLE, type Input, type Ring, placeBoxers, step } from '../examples/rubber-boxing/shared/sim.ts';
import { Match } from '../src/engine/match.ts';
import { parseManifest } from '../src/manifest.ts';

const { manifest } = parseManifest(await Bun.file(join(import.meta.dir, '../examples/rubber-boxing/game.json')).json());
const run = (s: Ring, inputs: Record<string, Input>, seconds: number, each?: () => void) => {
  const out: Hit[] = [];
  for (let i = 0; i < seconds * 60; i++) { out.push(...step(s, inputs)); each?.(); }
  return out;
};
const spin: Input = { x: 0, z: 0, s: 1 };
const start = (n: number, robots = n - 1) => Match.start(game, manifest!, robot, { players: Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: '', color: i, robot: i >= n - robots })), online: ['p1', 'p2'], seed: 3 }, 0);

test('перчатки лежат на полу, а от раскрутки взлетают и летят дальше по инерции', () => {
  const s = placeBoxers(['a', 'b']), a = s.b.a!;
  run(s, {}, 1);
  expect(Math.max(...a.g.map((g) => g.y))).toBeLessThan(0.35);
  let top = 0;
  run(s, { a: spin }, 2, () => (top = Math.max(top, a.g[0].y)));
  expect(top).toBeGreaterThan(0.8);
  run(s, {}, 0.1);
  expect(Math.hypot(a.g[0].vx, a.g[0].vz)).toBeGreaterThan(8);
});

test('кто долго крутится, падает сам, а потом встаёт', () => {
  const s = placeBoxers(['a', 'b']);
  s.b.b!.x = 3.4;
  s.b.a!.x = -3.4;
  expect(run(s, { a: spin }, 4.5)).toContainEqual({ k: 'fall', who: 'a', self: true });
  run(s, {}, 4);
  expect(s.b.a!.down).toBe(0);
  expect(s.b.a!.falls).toBe(1);
});

/** Замах на столько секунд, потом соперник оказывается на расстоянии удара. */
const swing = (seconds: number, change: Partial<Ring['b'][string]> = {}) => {
  const s = placeBoxers(['a', 'b']), { a, b } = s.b as Record<'a' | 'b', Ring['b'][string]>;
  Object.assign(a, { x: 0, z: 0 });
  a.g.forEach((g, i) => Object.assign(g, { x: i ? 0.9 : -0.9, z: 0 }));
  Object.assign(b, { x: 4.2, z: 4.2, down: 99 });
  run(s, { a: spin }, seconds);
  Object.assign(b, { x: a.x, z: a.z + BEST_REACH, vx: 0, vz: 0, lx: 0, lz: 0, ux: 0, uz: 0, down: 0, calm: 0, hurt: 9, diz: 0, ...change });
  const from = { x: b.x, z: b.z }, hits = run(s, { a: spin }, 0.5).filter((h) => h.k === 'hit' && h.to === 'b').length;
  run(s, {}, 0.5);
  return { hits, down: b.down > 0, moved: Math.hypot(b.x - from.x, b.z - from.z) };
};

test('короткий замах ничего не даёт, средний отбрасывает, сильный укладывает', () => {
  expect(swing(0.3).hits).toBe(0);
  const middle = swing(1.05);
  expect(middle).toMatchObject({ hits: 1, down: false });
  expect(middle.moved).toBeGreaterThan(0.8);
  expect(swing(1.7)).toMatchObject({ hits: 1, down: true });
});

test('ослабевшие ноги не держат и от среднего удара', () => {
  expect(swing(1.05, { calm: 20 }).down).toBe(true);
});

test('телефон и сервер считают бой одинаково', () => {
  const s = placeBoxers(['a', 'b', 'c']), inputs = { a: spin, b: { x: -1, z: 0, s: -1 }, c: { x: 0.4, z: 0.6, s: 0 } };
  run(s, inputs, 2);
  const copy = structuredClone(s);
  run(s, inputs, 3);
  run(copy, inputs, 3);
  expect(copy).toEqual(s);
  expect(JSON.stringify(s)).not.toContain('null');
});

test('при ничьей добавляется время, но не бесконечно', () => {
  const m = start(2, 0);
  let now = 0, extra = 0, over = 0;
  for (; !m.over && now < 200_000; now += 1000 / 60) {
    m.tick(now);
    for (const { e } of m.take().events as { e: { k: string } }[]) if (e.k === 'extra') extra++;
    if (!over && m.over) over = now;
  }
  expect(extra).toBe(3);
  expect(m.over).toBe(true);
  expect(over).toBeWithin(120_000, 126_000);
});

test('четверо дерутся до победы, лишнего в обновлении нет', () => {
  const m = start(4);
  expect(JSON.stringify(m.frame('p1')).length).toBeLessThan(2_500);
  let result = null as ReturnType<Match['take']>['result'] | null, falls = 0;
  for (let now = 0; !result && now < 200_000; now += 1000 / 60) {
    m.tick(now);
    const out = m.take();
    expect(out.errors).toEqual([]);
    falls += (out.events as { e: Hit }[]).filter(({ e }) => e.k === 'fall').length;
    result = out.result;
  }
  expect(falls).toBeGreaterThan(4);
  expect(result!.standings).toHaveLength(4);
  expect(result!.standings[0]!.score).toBeGreaterThanOrEqual(result!.standings[3]!.score);
});

test('ход с мусором не проходит', () => {
  for (const bad of [{ x: 5, z: 0, s: 0 }, { x: 0, z: 0 }, { x: Number.NaN, z: 0, s: 0 }, null, 'a']) expect(game.input!(bad)).toBeFalsy();
  expect(game.input!({ ...IDLE })).toBe(true);
});

test('канаты принимают бойца и выстреливают обратно быстрее', () => {
  const s = placeBoxers(['a', 'b']), a = s.b.a!, edge = s.half;
  s.b.b!.z = -3.5;
  Object.assign(a, { x: edge - 1.2, z: 0, vx: 5 });
  let far = 0, back = 0, into = 0;
  run(s, {}, 1.6, () => {
    if (a.x < edge - 0.2 && a.vx > 0) into = a.vx;
    far = Math.max(far, a.x);
    back = Math.min(back, a.vx);
  });
  expect(far).toBeWithin(edge - 0.1, edge + 0.66);
  expect(-back).toBeGreaterThan(into);
  expect(a.down).toBe(0);
});
