import { describe, expect, it } from 'bun:test';
import { type AccessError, createDevices } from '../src/client/devices.ts';
import type { FromGame } from '../src/types.ts';

const why = (p: Promise<unknown>) => p.then(() => 'дали', (e: AccessError) => `${e.access}: ${e.reason}`);

describe('устройства на экране игры', () => {
  it('на платформе без доступов сразу отказ, а не вечное ожидание', async () => {
    const sent: FromGame[] = [];
    const { api, allow } = createDevices((m) => sent.push(m));
    allow(undefined);
    expect(await why(api.microphone())).toBe('microphone: unavailable');
    api.keepAwake(true);
    expect(sent).toEqual([]);
  });

  it('просит, слушает, узнаёт о паузе и закрывает', async () => {
    const sent: FromGame[] = [];
    const { api, allow, receive } = createDevices((m) => sent.push(m));
    allow(['microphone']);
    const asked = api.microphone({ noiseSuppression: false });
    expect(sent.pop()).toEqual({ t: 'open', id: 1, k: 'microphone', o: { noiseSuppression: false } });
    receive({ t: 'opened', id: 1, info: { sampleRate: 48_000 } });
    const mic = await asked;
    const heard: number[] = [];
    const lives: boolean[] = [];
    mic.onSound((d) => heard.push(d.length));
    mic.onLive((on) => lives.push(on));
    receive({ t: 'data', id: 1, d: new Float32Array(1024) });
    receive({ t: 'live', id: 1, on: false });
    expect([mic.sampleRate, mic.live, heard, lives]).toEqual([48_000, false, [1024], [false]]);
    mic.close();
    mic.close();
    expect(sent).toEqual([{ t: 'close', id: 1 }]);
    receive({ t: 'data', id: 1, d: new Float32Array(1024) });
    expect(heard).toEqual([1024]);
  });

  it('отказ приходит тому, кто просил', async () => {
    const { api, allow, receive } = createDevices(() => {});
    allow(['camera', 'location']);
    const both = Promise.all([why(api.camera()), why(api.location())]);
    receive({ t: 'refused', id: 2, reason: 'denied' });
    receive({ t: 'refused', id: 1, reason: 'missing' });
    expect(await both).toEqual(['camera: missing', 'location: denied']);
    expect(receive({ t: 'online', on: true })).toBe(false);
  });
});
