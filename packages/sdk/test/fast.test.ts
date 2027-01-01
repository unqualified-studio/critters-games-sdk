import { describe, expect, it } from 'bun:test';
import { connect, createPredictor, foresee } from '../src/client/index.ts';
import { Match } from '../src/engine/match.ts';
import { num, rules } from '../src/index.ts';
import { type Manifest, parseManifest } from '../src/manifest.ts';
import type { Frame, Player } from '../src/types.ts';
import { Decoder, Encoder } from '../src/wire.ts';

const raw = { id: 'demo', version: '1.0.0', sdk: 1, title: 'Т', rules: 'П', players: { min: 2, max: 3 }, mode: 'realtime', hz: 50, color: '#112233', fast: true };
const manifest = (over = {}): Manifest => parseManifest({ ...raw, ...over }).manifest!;
type S = { x: Record<string, number> };
const move = (s: S, inputs: Record<string, number>) => { for (const id in s.x) s.x[id]! += inputs[id] ?? 0; };
const game = rules<S, number>().defineGame({
  start: (ctx) => ({ x: Object.fromEntries(ctx.present.map((id) => [id, 0])) }),
  input: num(-9, 9), idle: () => 0, step: (_c, s, i) => move(s, i), view: (s) => s, scores: (s) => s.x,
});
const people = (n: number): Player[] => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: '', color: i, robot: false }));
const start = (over = {}, n = 2) => Match.start(game, manifest(over), null, { players: people(n), seed: 1, online: people(n).map((p) => p.id) }, 0);
/** Кому ушёл бы кадр после каждого шага. */
const sent = (m: Match, from: number, steps: number) => Array.from({ length: steps }, (_, i) => {
  m.tick((from + i + 1) * 20);
  const o = m.take();
  return o.dirty ? 'all' : o.quick.join();
});

describe('быстрая сеть', () => {
  it('включается только для realtime', () => {
    const wrong = (over: object) => parseManifest({ ...raw, ...over }).errors.join();
    expect(wrong({})).toBe('');
    expect(wrong({ fast: 1 })).toContain('fast');
    expect(wrong({ mode: 'turns', hz: undefined })).toContain('fast');
    expect(manifest({ fast: undefined }).fast).toBe(false);
  });

  it('кадр на каждом шаге получает только тот, кто шлёт ходы по одному', () => {
    const m = start();
    m.take();
    expect(sent(m, 0, 4)).toEqual(['', 'all', '', 'all']);
    m.input('p1', 1, [1]);
    m.input('p2', 1, [1, 1]);
    expect(sent(m, 4, 4)).toEqual(['p1', 'all', 'p1', 'all']);
    // Связь испортилась: ходы пошли парами, и кадров снова вдвое меньше.
    m.input('p1', 2, [1, 1]);
    expect(sent(m, 8, 2)).toEqual(['', 'all']);
    m.input('p1', 4, [1]);
    m.connect('p1', false, 200);
    m.connect('p1', true, 200);
    m.take();
    expect(m.take().quick).toEqual([]);
  });

  it('без fast всё по-прежнему', () => {
    const m = start({ fast: false });
    m.take();
    m.input('p1', 1, [1]);
    expect(sent(m, 0, 4)).toEqual(['', 'all', '', 'all']);
    expect(m.frame('p1')).not.toHaveProperty('next');
  });

  it('вышедшему кадры не готовим', () => {
    const m = start({}, 3);
    m.input('p1', 1, [1]);
    m.input('p3', 1, [1]);
    m.tick(20);
    m.leave('p3', 20);
    m.take();
    m.tick(40), m.take();
    expect(sent(m, 2, 1)).toEqual(['p1']);
  });

  it('полученные ходы видны заранее, и предсказание совпадает с сервером', () => {
    const m = start();
    m.input('p1', 1, [1, 1, 1, 1]);
    m.input('p2', 1, [2, 3, 4]);
    m.tick(20);
    const wire = new Encoder(), read = new Decoder();
    const f = (read.read(wire.frame(m.frame('p1'))) as { v: Frame<S> }).v;
    expect(f.next).toEqual({ p1: [1, 1, 1], p2: [3, 4] });
    const others = foresee<number>(f), mine = structuredClone(f.v);
    for (let i = 1; i <= 3; i++) move(mine, { ...others(), p1: 1 });
    m.tick(80);
    // Третьего хода соперника ещё никто не знает: и сервер, и экран повторяют последний.
    expect(mine).toEqual(m.frame('p1').v as S);
    expect(mine.x).toEqual({ p1: 4, p2: 13 });
    expect(foresee<number>({ ...f, next: undefined })()).toEqual({ p1: 1, p2: 2 });
  });
});

it('экран сам выбирает, по сколько ходов слать', async () => {
  const g = globalThis as any, was = { ...g }, now = performance.now;
  const hear = new Set<(e: any) => void>(), out: any[] = [];
  const port: any = { postMessage: (m: any) => out.push(m) };
  let at = 0, draw: ((t: number) => void) | null = null;
  const open = async (fast: boolean) => {
    const ready = connect<S>();
    for (const fn of hear) fn({ source: g.parent, data: 'critters:port', ports: [port] });
    const frame: Frame<S> = { v: { x: { p1: 0, p2: 0 } }, scores: {}, timer: null, paused: false, hold: 0, out: [], ack: 0, inputs: {}, next: { p1: [], p2: [5] } };
    port.onmessage({ data: { t: 'init', me: 'p1', players: people(2), mode: 'realtime', hz: 50, fonts: [], frame, online: true, fast } });
    return ready;
  };
  try {
    g.parent = { postMessage() {} };
    g.window = { addEventListener() {} };
    g.document = { documentElement: {}, fonts: { add() {} } };
    g.addEventListener = (_: string, fn: (e: any) => void) => hear.add(fn);
    g.removeEventListener = (_: string, fn: (e: any) => void) => hear.delete(fn);
    g.requestAnimationFrame = (fn: (t: number) => void) => { draw = fn; return 1; };
    g.cancelAnimationFrame = () => {};
    performance.now = () => at;
    expect((await open(false)).batch).toBe(2);
    const client = await open(true), ping = (ms: number) => port.onmessage({ data: { t: 'ping', ms } });
    expect(client.batch).toBe(1);
    const p = createPredictor<S, number>(client, { step: move, input: () => 1, bodies: () => ({}) });
    const sizes = (steps: number) => { out.length = 0; for (let i = 0; i < steps; i++) draw!(at += 20); return out.filter((m) => m.t === 'input').map((m) => m.v.length); };
    expect(sizes(3)).toEqual([1, 1, 1]);
    // Ход соперника, пришедший заранее, сыгран и дальше повторяется.
    expect(p.state!.x).toEqual({ p1: 3, p2: 15 });
    ping(151);
    expect(sizes(4)).toEqual([2, 2]);
    ping(130);
    expect(client.batch).toBe(2);
    ping(90);
    expect(sizes(2)).toEqual([1, 1]);
    p.stop();
  } finally {
    performance.now = now;
    for (const k of ['parent', 'window', 'document', 'addEventListener', 'removeEventListener', 'requestAnimationFrame', 'cancelAnimationFrame']) k in was ? (g[k] = was[k]) : delete g[k];
  }
});
