import { describe, expect, test } from 'bun:test';
import { Decoder, Encoder, KIND } from '../src/wire.ts';

const json = (v: unknown) => JSON.stringify(v ?? null);
/** Прогоняет кадры через провод и сверяет с JSON, вместе с порядком ключей. */
function pass(frames: unknown[]): number[] {
  const e = new Encoder(), d = new Decoder();
  return frames.map((f) => {
    const want = json(f), bytes = e.frame(f), m = d.read(bytes);
    expect(m.kind).toBe('frame');
    expect(json((m as { v: unknown }).v)).toBe(want);
    return bytes.length;
  });
}
const seeded = (s: number) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);

describe('двоичный формат', () => {
  test('любое значение читается так же, как из JSON', () => {
    const odd = [
      0, -0, 1, -1, 0.1, 0.0005, -4.619, 1e9, 2 ** 40, 2 ** 53, 1e300, 5e-324, 1 / 3, NaN, Infinity, '', 'Привет ўғил 🐻', 'a\0b', true, false, null,
      [], {}, [[]], [1, undefined, 3], { a: undefined, b: 1 }, { f: () => 1, z: 2 }, { '': 0, 10: 1, 2: 2 }, JSON.parse('{"__proto__":{"x":1},"a":1}'),
    ];
    for (const a of odd) for (const b of odd) pass([a, b, a, { v: a, w: [b] }, { v: b, w: [a, b] }, { w: [a] }]);
  });

  test('правила меняют состояние на месте, а разница всё равно верная', () => {
    const s: any = { cars: { p1: { x: 1.5, items: [0, 0] } }, gone: {} };
    const e = new Encoder(), d = new Decoder();
    const check = () => expect((d.read(e.frame({ ...s })) as any).v).toEqual(s);
    check();
    s.cars.p1.items[1] = 4;
    check();
    s.gone[7] = 12;
    s.cars.p1.x = 1.501;
    check();
    delete s.gone[7];
    s.cars.p2 = { x: 0, items: [] };
    check();
  });

  test('случайные цепочки правок', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const r = seeded(seed), pick = <T>(l: T[]) => l[Math.floor(r() * l.length)]!;
      const leaf = () => pick<unknown>([Math.floor(r() * 300) - 100, Math.round(r() * 1e5) / 1000, Math.round(r() * 1e5) / 1e4, r(), 'p' + Math.floor(r() * 9), r() < 0.5, null]);
      const make = (deep: number): unknown => (deep && r() < 0.6 ? (r() < 0.5 ? Array.from({ length: Math.floor(r() * 5) }, () => make(deep - 1)) : Object.fromEntries(Array.from({ length: Math.floor(r() * 6) }, () => [pick(['x', 'y', 'hp', '3', '12', 'имя']), make(deep - 1)]))) : leaf());
      const stir = (v: any, deep: number): unknown => {
        if (typeof v !== 'object' || v === null) return r() < 0.4 ? leaf() : v;
        if (Array.isArray(v)) return [...v.filter(() => r() > 0.1).map((x) => stir(x, deep - 1)), ...(r() < 0.2 ? [make(1)] : [])];
        return Object.fromEntries([...Object.entries(v).filter(() => r() > 0.1).map(([k, x]) => [k, stir(x, deep - 1)]), ...(r() < 0.2 ? [[pick(['z', '7', 'new']), make(1)]] : [])]);
      };
      const frames = [make(4)];
      for (let i = 0; i < 40; i++) frames.push(stir(frames.at(-1), 4));
      pass(frames);
    }
  });

  test('прошлый кадр после следующего не меняется', () => {
    const e = new Encoder(), d = new Decoder();
    const a = (d.read(e.frame({ x: 1, l: [{ y: 1 }] })) as any).v;
    d.read(e.frame({ x: 2, l: [{ y: 5 }] }));
    expect(a).toEqual({ x: 1, l: [{ y: 1 }] });
  });

  test('ничего не изменилось - несколько байт, координата - ещё два-три', () => {
    const men = Object.fromEntries(['p1', 'p2', 'p3', 'p4'].map((id, i) => [id, { x: i * 3.25, z: -4.619, a: 1.571, hp: 100, by: '', items: [0, 0] }]));
    const next = structuredClone(men);
    next.p1!.x += 0.25;
    const [, still, moved] = pass([men, men, next]);
    expect(still).toBeLessThan(6);
    expect(moved! - still!).toBeLessThan(8);
  });

  test('выброшенный кадр: событие читается, а после reset всё целиком', () => {
    const e = new Encoder(), d = new Decoder();
    d.read(e.frame({ a: 1 }));
    e.frame({ a: 2, added: 'поле, о котором читатель не знает' });
    expect(d.read(Encoder.event({ k: 'boom', added: 1 }))).toEqual({ kind: 'event', v: { k: 'boom', added: 1 } });
    e.reset();
    expect(d.read(e.frame({ a: 3, added: 'x' }))).toEqual({ kind: 'frame', v: { a: 3, added: 'x' } });
    expect(d.read(e.frame({ a: 4, added: 'x' }))).toEqual({ kind: 'frame', v: { a: 4, added: 'x' } });
  });

  test('ходы и действия', () => {
    const e = new Encoder(), d = new Decoder();
    expect(d.read(e.input(1, [{ x: 0.5, z: 0 }, { x: 0.51, z: 0 }]))).toEqual({ kind: 'input', seq: 1, values: [{ x: 0.5, z: 0 }, { x: 0.51, z: 0 }] });
    const bytes = e.input(3, [{ x: 0.51, z: 0 }]);
    expect(bytes.length).toBeLessThan(8);
    expect(d.read(bytes)).toEqual({ kind: 'input', seq: 3, values: [{ x: 0.51, z: 0 }] });
    e.reset();
    expect(d.read(e.input(4, [{ y: 1 }]))).toEqual({ kind: 'input', seq: 4, values: [{ y: 1 }] });
    expect(d.read(Encoder.act('put', { cell: 4 }))).toEqual({ kind: 'act', name: 'put', payload: { cell: 4 } });
  });

  test('мусор - это ошибка, а не зависание и не гигабайты памяти', () => {
    const r = seeded(5), e = new Encoder();
    const good = [e.frame({ a: [1, 2, { b: 'x' }], c: {} }), e.frame({ a: [1, 3], c: { d: 1 } })];
    for (let i = 0; i < 20_000; i++) {
      const d = new Decoder();
      try {
        if (r() < 0.7) d.read(good[0]!);
        const b = r() < 0.5 ? good[1]!.slice() : Uint8Array.from({ length: Math.floor(r() * 30) }, () => Math.floor(r() * 256));
        if (b.length) b[Math.floor(r() * b.length)] = Math.floor(r() * 256);
        d.read(b);
      } catch (err) {
        expect(err).toBeInstanceOf(Error);
      }
    }
    expect(() => new Decoder().read(Uint8Array.of(KIND.diff, 0))).toThrow('Нет кадра');
    expect(() => new Decoder().read(Uint8Array.of(KIND.full, 5, 255, 255, 255, 127))).toThrow('оборвано');
    expect(() => new Decoder().read(new Uint8Array(200).fill(5).fill(KIND.full, 0, 1).map((b, i) => (i && i % 2 === 0 ? 1 : b)))).toThrow();
    const o = new Decoder().read(Encoder.act('a', JSON.parse('{"__proto__":{"bad":1}}'))) as any;
    expect(o.payload.bad).toBeUndefined();
  });
});
