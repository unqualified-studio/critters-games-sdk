import { expect, test } from 'bun:test';
import { join } from 'node:path';
import game from '../examples/rubber-boxing/server/index.ts';
import robot from '../examples/rubber-boxing/server/robot.ts';
import { type Hit, IDLE, type Input, type Ring, placeBoxers, step, wrap } from '../examples/rubber-boxing/shared/sim.ts';
import { Match } from '../src/engine/match.ts';
import { parseManifest } from '../src/manifest.ts';

const { manifest } = parseManifest(await Bun.file(join(import.meta.dir, '../examples/rubber-boxing/game.json')).json());
const run = (s: Ring, inputs: Record<string, Input>, seconds: number, each?: () => void) => {
  const out: Hit[] = [];
  for (let i = 0; i < seconds * 60; i++) { out.push(...step(s, inputs)); each?.(); }
  return out;
};
const start = (n: number, robots = n - 1) => Match.start(game, manifest!, robot, { players: Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: '', color: i, robot: i >= n - robots })), online: ['p1', 'p2'], seed: 3 }, 0);

/** Идёт вправо, поворачивает на столько градусов. Соперник стоит там, куда повернули. */
const turn = (degrees: number, { walk = 1.3, away = 2.5, foe = {} }: { walk?: number; away?: number; foe?: Partial<Ring['b'][string]> } = {}) => {
  const s = placeBoxers(['a', 'b']), { a, b } = s.b as Record<'a' | 'b', Ring['b'][string]>, to = Math.PI / 2 - (degrees * Math.PI) / 180;
  s.half = 9;
  Object.assign(a, { x: -2.6, z: 0, a: Math.PI / 2 });
  a.g.forEach((g, i) => Object.assign(g, { x: -3, z: i ? -0.4 : 0.4 }));
  Object.assign(b, { x: 8, z: -8, down: 99 });
  run(s, walk ? { a: { x: 1, z: 0 } } : {}, walk || 0.8);
  Object.assign(b, { x: a.x + Math.sin(to) * away, z: a.z + Math.cos(to) * away, vx: 0, vz: 0, lx: 0, lz: 0, ux: 0, uz: 0, down: 0, calm: 0, hurt: 9, diz: 0, ...foe });
  b.g.forEach((g, i) => Object.assign(g, { x: b.x + (i ? 0.4 : -0.4), z: b.z + 0.4 }));
  const from = { x: b.x, z: b.z };
  let hits = 0, when = 0, t = 0;
  run(s, { a: { x: Math.sin(to), z: Math.cos(to) } }, 1.3, () => { t += 1 / 60; if (b.hurt === 0 && !hits++) when = t; });
  return { hits, when, down: b.down > 0, moved: Math.hypot(b.x - from.x, b.z - from.z), high: Math.max(...a.g.map((g) => g.y)) };
};

test('пока боец идёт прямо или плавно поворачивает, перчатки волочатся по полу', () => {
  const s = placeBoxers(['a', 'b']), a = s.b.a!;
  s.b.b!.down = 99;
  Object.assign(a, { x: 0, z: 0 });
  run(s, {}, 1);
  let top = 0, t = 0;
  run(s, { get a() { t += 1 / 60; return { x: Math.sin(a.a + 0.4), z: Math.cos(a.a + 0.4) }; } } as Record<string, Input>, 3, () => (top = Math.max(top, a.g[0].y, a.g[1].y)));
  expect(t).toBeGreaterThan(2);
  expect(top).toBeLessThan(0.55);
});

test('резкий поворот бьёт: средний отбрасывает, крутой укладывает', () => {
  expect(turn(30).hits).toBe(0);
  const middle = turn(80);
  expect(middle).toMatchObject({ hits: 1, down: false });
  expect(middle.moved).toBeGreaterThan(0.8);
  expect(turn(150)).toMatchObject({ hits: 1, down: true });
});

test('рука тяжёлая: летит долго, от удара можно успеть уйти', () => {
  for (const degrees of [60, 90, 150]) expect(turn(degrees).when).toBeWithin(0.65, 1);
});

test('рука летит коротким путём и не крутится вокруг бойца', () => {
  for (const degrees of [60, 90, 120, 150, 175]) for (const way of [1, -1]) {
    const s = placeBoxers(['a', 'b']), a = s.b.a!;
    s.half = 20;
    s.b.b!.down = 99;
    Object.assign(a, { x: 0, z: 0, a: Math.PI / 2 });
    run(s, { a: { x: 1, z: 0 } }, 1.5);
    const to = Math.PI / 2 - (degrees * way * Math.PI) / 180, g = a.g[way > 0 ? 0 : 1];
    const at = () => Math.atan2(g.x - a.x, g.z - a.z);
    let was = at(), turned = 0, least = 0, most = 0, out = 0;
    run(s, { a: { x: Math.sin(to), z: Math.cos(to) } }, 1.2, () => {
      if (a.sw) turned += wrap(at() - was);
      least = Math.min(least, turned);
      most = Math.max(most, turned);
      was = at();
      out = Math.max(out, (g.x - a.x) * Math.sin(to) + (g.z - a.z) * Math.cos(to));
    });
    expect(out).toBeGreaterThan(2.2);
    expect(most - least).toBeLessThan(Math.PI * 0.8);
  }
});

test('сила берётся из разбега: с места удара нет, с короткого не уложить', () => {
  expect(turn(150, { walk: 0 }).hits).toBe(0);
  expect(turn(150, { walk: 0.7 })).toMatchObject({ hits: 1, down: false });
});

test('вплотную рука не успевает разогнаться', () => {
  expect(turn(150, { away: 1.2 })).toMatchObject({ hits: 1, down: false });
});

test('ослабевшие ноги не держат и от среднего удара', () => {
  expect(turn(100, { foe: { calm: 20 } }).down).toBe(true);
});

test('после удара рука отдыхает', () => {
  const s = placeBoxers(['a', 'b']), a = s.b.a!;
  s.b.b!.down = 99;
  Object.assign(a, { x: 0, z: 0 });
  let swings = 0, was = 0, i = 0;
  // Полторы секунды идёт, полторы - обратно.
  run(s, { get a() { return { x: Math.floor(i++ / 90) % 2 ? 1 : -1, z: 0 }; } } as Record<string, Input>, 6, () => { if (a.sw && !was) swings++; was = a.sw; });
  expect(swings).toBeWithin(1, 4);
  // А если просто дёргать пальцем, разбега нет и рука не поднимется.
  run(s, {}, 2);
  swings = was = i = 0;
  run(s, { get a() { return { x: Math.floor(i++ / 12) % 2 ? 1 : -1, z: 0 }; } } as Record<string, Input>, 4, () => { if (a.sw && !was) swings++; was = a.sw; });
  expect(swings).toBe(0);
});

test('телефон и сервер считают бой одинаково', () => {
  const s = placeBoxers(['a', 'b', 'c']), inputs = { a: { x: 1, z: 0 }, b: { x: -1, z: 0.4 }, c: { x: -0.4, z: 0.6 } };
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
  for (const bad of [{ x: 5, z: 0 }, { x: 0 }, { x: Number.NaN, z: 0 }, null, 'a']) expect(game.input!(bad)).toBeFalsy();
  expect(game.input!({ ...IDLE })).toBe(true);
});

test('канаты принимают бойца и выстреливают обратно быстрее', () => {
  const s = placeBoxers(['a', 'b']), a = s.b.a!, edge = s.half;
  s.b.b!.z = -3.5;
  Object.assign(a, { x: edge - 1.2, z: 0, vx: 6 });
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
