import { expect, it } from 'bun:test';
import { connect } from '../src/client/index.ts';
import type { Frame } from '../src/types.ts';

it('часы на экране стоят, пока стоит матч', async () => {
  const was = { ...globalThis } as any, g = globalThis as any, now = performance.now;
  const hear = new Set<(e: any) => void>();
  const port: any = { postMessage() {} };
  let at = 1000;
  try {
    g.parent = { postMessage() {} };
    g.window = { addEventListener() {} };
    g.document = { documentElement: {}, fonts: { add() {} } };
    g.addEventListener = (_: string, fn: (e: any) => void) => hear.add(fn);
    g.removeEventListener = (_: string, fn: (e: any) => void) => hear.delete(fn);
    performance.now = () => at;
    const ready = connect();
    for (const fn of hear) fn({ source: g.parent, data: 'critters:port', ports: [port] });
    const frame = (over: Partial<Frame>): Frame => ({ v: null, scores: {}, timer: { left: 9000, total: 9000, player: null, held: false }, paused: false, hold: 0, out: [], ...over });
    port.onmessage({ data: { t: 'init', me: 'p1', players: [], mode: 'realtime', hz: 60, fonts: [], frame: frame({ paused: true }), online: true } });
    const client = await ready, after = (ms: number) => ((at += ms), client.timeLeft());
    expect(after(5000)).toBe(9000);
    port.onmessage({ data: { t: 'frame', f: frame({ hold: 3000 }) } });
    expect([after(2000), after(1000), after(500)]).toEqual([9000, 9000, 8500]);
    port.onmessage({ data: { t: 'frame', f: frame({}) } });
    expect([after(1000), after(20_000)]).toEqual([8000, 0]);
  } finally {
    performance.now = now;
    for (const k of ['parent', 'window', 'document', 'addEventListener', 'removeEventListener']) k in was ? (g[k] = was[k]) : delete g[k];
  }
});
