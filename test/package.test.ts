import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zipSync } from 'fflate';
import { readGame } from '../src/archive.ts';
import { buildGame } from '../src/build.ts';
import { checkGame } from '../src/check.ts';
import { parseManifest } from '../src/manifest.ts';

const template = (t: string) => join(import.meta.dir, '../templates', t);
const load = async (code: string) => import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));

describe.each(['turns', 'realtime'])('заготовка %s', (name) => {
  it('собирается, проходит проверки и читается обратно', async () => {
    const a = await buildGame(template(name));
    expect(checkGame(await load(a.server), a.manifest).filter((r) => !r.ok)).toEqual([]);
    const { game, errors } = readGame(a.zip);
    expect(errors).toEqual([]);
    expect(game!.manifest).toEqual(a.manifest);
    expect(game!.server).toBe(a.server);
    expect(game!.client).toContain('<div id="root">');
    expect(Buffer.from((await buildGame(template(name))).zip).equals(Buffer.from(a.zip))).toBe(true);
  });
});

describe('архив', () => {
  const u = (s: string) => new TextEncoder().encode(s);
  it('называет все проблемы сразу', () => {
    expect(readGame(u('не архив')).errors).toEqual(['Это не zip-архив или он повреждён.']);
    const { errors } = readGame(zipSync({ 'game.json': u('{"id":"A"}'), '../../etc/passwd': u('x') }));
    expect(errors.join('\n')).toContain('server/index.js');
    expect(errors.join('\n')).toContain('assets/cover');
    expect(errors.join('\n')).toContain('id - от 2');
  });
  it('не распаковывает бомбу', () => {
    const { errors } = readGame(zipSync({ 'server/index.js': new Uint8Array(41 * 1024 * 1024) }));
    expect(errors[0]).toContain('40 МБ');
  });
  it('game.json: значения по умолчанию', () => {
    const base = { id: 'one', version: '1.0.0', sdk: 1, title: 'Т', rules: 'П', players: { min: 1, max: 1 }, mode: 'turns', color: '#ABCDEF' };
    expect(parseManifest(base).manifest).toMatchObject({ players: { keep: 1 }, robot: false, fullscreen: false, orientation: 'portrait', about: '', color: '#abcdef' });
    expect(parseManifest({ ...base, fullscreen: true }).manifest!.fullscreen).toBe(true);
    expect(parseManifest({ ...base, fullscreen: 'да' }).errors).toHaveLength(1);
    expect(parseManifest({ ...base, orientation: 'landscape' }).manifest!.orientation).toBe('landscape');
    expect(parseManifest({ ...base, orientation: 'боком' }).errors).toHaveLength(1);
    expect(parseManifest({ ...base, sdk: 2, color: 'red', metrics: { X: {} } }).errors).toHaveLength(3);
  });
});

describe('ошибки автора', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'game-'));
    Bun.spawnSync(['cp', '-r', `${template('turns')}/.`, dir]);
    const manifest = JSON.parse(readFileSync(join(dir, 'game.json'), 'utf8'));
    writeFileSync(join(dir, 'game.json'), JSON.stringify({ ...manifest, robot: false }));
    mkdirSync(join(dir, 'node_modules/@critters'), { recursive: true });
    symlinkSync(join(import.meta.dir, '..'), join(dir, 'node_modules/@critters/sdk'));
    for (const p of ['react', 'react-dom']) symlinkSync(join(import.meta.dir, '../node_modules', p), join(dir, 'node_modules', p));
  });
  afterAll(() => rmSync(dir, { recursive: true }));
  const withRules = async (code: string) => {
    await Bun.write(join(dir, 'server/index.ts'), code);
    const b = await buildGame(dir);
    return checkGame(await load(b.server), b.manifest).filter((r) => !r.ok).map((r) => r.title);
  };
  const body = (x: string) => `export default { start: (ctx) => { ctx.timer(1000); return { a: 1 } }, actions: { put: { shape: {}, run() {} } }, timeout: (ctx) => ctx.finish(), view: (s) => s, scores: () => ({ p1: 0, p2: 0 }), ${x} };`;

  it('сеть и файлы в правилах запрещены', async () => {
    await expect(withRules(`import { readFileSync } from 'node:fs'; readFileSync('/etc/passwd'); ${body('')}`)).rejects.toThrow();
  });
  it('находит несохраняемое состояние, падающий ход и вечный матч', async () => {
    expect(await withRules(body(''))).toEqual([]);
    expect(await withRules(body('start: (ctx) => { ctx.timer(1000); return { a: new Map() } }'))).toEqual(['Состояние переживает сохранение']);
    expect(await withRules(body('actions: { put: { shape: {}, run() { throw new Error("x") } } }'))).toEqual(['Мусор вместо хода ничего не ломает']);
    expect(await withRules(body('start: () => ({ a: 1 })'))).toContain('Матч заканчивается, даже если никто не ходит');
    expect(await withRules('export default {}')).toEqual(['Модуль устроен правильно']);
  });
  it('шаблон не изменился', () => expect(readFileSync(join(template('turns'), 'server/index.ts'), 'utf8')).toContain('defineGame'));
});
