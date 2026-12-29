import { expect, test } from 'bun:test';
import { join } from 'node:path';
import game from '../examples/rubber-boxing/server/index.ts';
import robot from '../examples/rubber-boxing/server/robot.ts';
import { type Hit, IDLE, type Input, type Ring, placeBoxers, step, wrap } from '../examples/rubber-boxing/shared/sim.ts';
import { createStick } from '../examples/rubber-boxing/shared/stick.ts';
import { Match } from '../src/engine/match.ts';
import { parseManifest } from '../src/manifest.ts';

const { manifest } = parseManifest(await Bun.file(join(import.meta.dir, '../examples/rubber-boxing/game.json')).json());
const run = (s: Ring, inputs: Record<string, Input>, seconds: number, each?: () => void) => {
  const out: Hit[] = [];
  for (let i = 0; i < seconds * 60; i++) { out.push(...step(s, inputs)); each?.(); }
  return out;
};
const start = (n: number, robots = n - 1) => Match.start(game, manifest!, robot, { players: Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: '', color: i, robot: i >= n - robots })), online: ['p1', 'p2'], seed: 3 }, 0);

/** Палец ведёт стик по кольцу или прямым мазком, как живая рука. */
function finger(stick: ReturnType<typeof createStick>, at: { x: number; y: number }, degrees: number, how: 'кольцо' | 'мазок', seconds: number) {
  const from = { ...at }, a = (degrees * Math.PI) / 180, frames = Math.max(1, Math.round(seconds * 60));
  let i = 0;
  return () => {
    const u = Math.min(1, ++i / frames), e = u * u * (3 - 2 * u);
    Object.assign(at, how === 'кольцо' ? { x: Math.cos(a * e) * 34, y: Math.sin(a * e) * 34 } : { x: from.x + Math.cos(a) * 80 * e, y: from.y + Math.sin(a) * 80 * e });
    stick.move(at);
    return { x: stick.x, z: stick.z };
  };
}
/** Идёт вправо, потом поворачивает пальцем. Соперник стоит там, куда повернули. */
const turn = (degrees: number, { walk = 1, away = 2.2, how = 'кольцо' as 'кольцо' | 'мазок', seconds = 0.2, foe = {} as Partial<Ring['b'][string]> } = {}) => {
  const s = placeBoxers(['a', 'b']), { a, b } = s.b as Record<'a' | 'b', Ring['b'][string]>, stick = createStick(), at = { x: 34, y: 0 }, to = (degrees * Math.PI) / 180;
  s.half = 20;
  Object.assign(a, { x: 0, z: 0, a: Math.PI / 2 });
  Object.assign(b, { x: 15, z: 15, down: 99 });
  stick.down({ x: 0, y: 0 });
  stick.move(at);
  run(s, walk ? { a: { x: 1, z: 0 } } : {}, walk || 0.5);
  const ahead = walk ? 0.4 : 0;
  Object.assign(b, { x: a.x + ahead + Math.cos(to) * away, z: a.z + Math.sin(to) * away, vx: 0, vz: 0, lx: 0, lz: 0, ux: 0, uz: 0, down: 0, calm: 0, hurt: 9, diz: 0, ...foe });
  b.g.forEach((g, i) => Object.assign(g, { x: b.x + Math.cos(to) * 0.6 + (i ? 0.3 : -0.3), z: b.z + Math.sin(to) * 0.6 }));
  const from = { x: b.x, z: b.z }, next = finger(stick, at, degrees, how, seconds);
  let hits = 0, when = 0, swept = 0, most = 0, least = 0, was: number | null = null, force = 0;
  for (let i = 1; i <= 80; i++) {
    step(s, { a: next() });
    if (b.hurt === 0 && !hits++) when = i / 60;
    force = Math.max(force, a.force);
    if (!a.sw) continue;
    const g = a.g[a.sw > 0 ? 1 : 0], now = Math.atan2(g.x - a.x, g.z - a.z);
    if (was !== null) swept += wrap(now - was);
    was = now;
    most = Math.max(most, swept);
    least = Math.min(least, swept);
  }
  return { hits, when, force, down: b.down > 0, moved: Math.hypot(b.x - from.x, b.z - from.z), arc: most - least };
};
const ways = (['кольцо', 'мазок'] as const).flatMap((how) => [0.08, 0.2, 0.35].map((seconds) => ({ how, seconds })));

test('пока боец идёт прямо или плавно поворачивает, перчатки волочатся по полу', () => {
  const s = placeBoxers(['a', 'b']), a = s.b.a!;
  s.b.b!.down = 99;
  Object.assign(a, { x: 0, z: 0 });
  run(s, {}, 1);
  let top = 0;
  run(s, { get a() { return { x: Math.sin(a.a + 0.4), z: Math.cos(a.a + 0.4) }; } } as Record<string, Input>, 3, () => (top = Math.max(top, a.g[0].y, a.g[1].y)));
  expect(top).toBeLessThan(0.55);
  for (const way of ways) expect(turn(25, way).force).toBe(0);
});

test('резкий поворот всегда бьёт, как бы игрок ни вёл палец', () => {
  for (const way of ways) for (const degrees of [70, 90, 120, 150, -90, -150]) for (const away of [1.4, 2.2]) {
    // Вплотную медленный мазок не успевает: боец проходит мимо раньше, чем рука.
    if (way.how === 'мазок' && way.seconds > 0.3 && away < 1.8) continue;
    const { hits, down } = turn(degrees, { ...way, away });
    expect({ degrees, away, ...way, hits: hits > 0 }).toEqual({ degrees, away, ...way, hits: true });
    if (Math.abs(degrees) <= 90) expect(down).toBe(false);
  }
});

test('чем круче поворот, тем сильнее: средний отбрасывает, почти полный разворот укладывает', () => {
  const [a, b, c] = [60, 100, 170].map((d) => turn(d));
  expect(b!.force).toBeGreaterThan(a!.force);
  expect(c!.force).toBeGreaterThan(b!.force);
  expect(b).toMatchObject({ down: false });
  expect(b!.moved).toBeGreaterThan(0.8);
  expect(c).toMatchObject({ down: true });
});

test('рука тяжёлая: удар видно заранее, с места он слабее', () => {
  for (const way of ways) for (const degrees of [70, 90, 150]) expect(turn(degrees, way).when).toBeWithin(0.3, 0.9);
  expect(turn(170, { walk: 0 })).toMatchObject({ down: false });
  expect(turn(120, { walk: 0 }).force).toBeLessThan(turn(120).force);
});

test('рука летит за корпусом и не крутится вокруг бойца', () => {
  for (const way of ways) for (const degrees of [60, 90, 120, 150, 180]) expect(turn(degrees, way).arc).toBeLessThan(Math.PI * 1.25);
});

test('ослабевшие ноги не держат и от среднего удара', () => {
  expect(turn(110, { foe: { calm: 20 } }).down).toBe(true);
});

test('после удара рука отдыхает', () => {
  const s = placeBoxers(['a', 'b']), a = s.b.a!;
  s.b.b!.down = 99;
  Object.assign(a, { x: 0, z: 0 });
  let swings = 0, was = 0, i = 0;
  // Дёргает палец туда-сюда пять раз в секунду.
  run(s, { get a() { return { x: Math.floor(i++ / 12) % 2 ? 1 : -1, z: 0 }; } } as Record<string, Input>, 6, () => { if (a.sw && !was) swings++; was = a.sw; });
  expect(swings).toBeWithin(1, 6);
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
