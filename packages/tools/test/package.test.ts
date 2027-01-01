import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zipSync } from 'fflate';
import { packGame, readGame } from '@unqualified-studio/critters-sdk/archive';
import { buildGame } from '@unqualified-studio/critters-sdk/build';
import { checkGame } from '@unqualified-studio/critters-sdk/check';
import { type Lang, langOf, localize, missingTexts, parseManifest, ruPlural } from '@unqualified-studio/critters-sdk/manifest';
import type { Ctx, GameDefinition, RobotDefinition } from '@unqualified-studio/critters-sdk/engine';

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

it('у пакетов одна версия', async () => {
  const [sdk, tools] = await Promise.all(['sdk', 'tools'].map((p) => Bun.file(join(import.meta.dir, `../../${p}/package.json`)).json()));
  expect(tools.version).toBe(sdk.version);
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
  it('скриншоты идут по порядку и необязательны', async () => {
    const { manifest, zip, ...game } = await buildGame(template('turns'));
    expect(readGame(zip).game!.shots).toEqual([]);
    const shots = [1, 2].map((n) => ({ type: 'image/webp', bytes: new Uint8Array([n]) }));
    expect(readGame(packGame({ ...manifest, hz: undefined }, { ...game, shots })).game!.shots).toEqual(shots);
  });
  it('poster необязателен и не подменяет cover', async () => {
    const { manifest, zip, ...game } = await buildGame(template('turns'));
    expect(readGame(zip).game!.poster).toBeNull();
    const raw = { ...manifest, hz: undefined }, poster = { type: 'image/webp', bytes: new Uint8Array([7]) };
    const read = readGame(packGame(raw, { ...game, poster })).game!;
    expect(read.poster).toEqual(poster);
    expect(read.cover).toEqual(game.cover);
    expect(readGame(packGame(raw, { ...game, poster: { ...poster, bytes: new Uint8Array(1024 * 1024 + 1) } })).errors[0]).toContain('assets/poster.webp больше 1 МБ');
  });
  it('не распаковывает бомбу', () => {
    // Архив врёт о размере файла.
    const lie = zipSync({ 'server/index.js': crypto.getRandomValues(new Uint8Array(5000)) });
    const at = lie.findLastIndex((_, i) => lie[i] === 0x50 && lie[i + 1] === 0x4b && lie[i + 2] === 1 && lie[i + 3] === 2);
    new DataView(lie.buffer, lie.byteOffset).setUint32(at + 24, 1, true);
    expect(readGame(lie).errors).toEqual(['Это не zip-архив или он повреждён.']);
    const { errors } = readGame(zipSync({ 'server/index.js': new Uint8Array(20 * 1024 * 1024 + 1) }));
    expect(errors[0]).toContain('20 МБ');
  });
  it('game.json: переводы проверяются, а чего нет, берётся из английского и из основного текста', () => {
    const base = { id: 'one', version: '1.0.0', sdk: 1, title: 'Кот', about: 'Мяу', rules: 'Правила', players: { min: 1, max: 1 }, mode: 'turns', color: '#abcdef', metrics: { cats: { title: 'Коты', type: 'sum' } } };
    const m = parseManifest({ ...base, i18n: { en: { title: 'Cat', rules: 'Rules', metrics: { cats: 'Cats' } }, uz: { title: 'Mushuk' } } }).manifest!;
    const of = (lang: Lang) => { const { title, about, rules, metrics } = localize(m, lang); return [title, about, rules, metrics.cats!.title]; };
    expect(of('ru')).toEqual(['Кот', 'Мяу', 'Правила', 'Коты']);
    expect(of('en')).toEqual(['Cat', 'Мяу', 'Rules', 'Cats']);
    expect(of('uz')).toEqual(['Mushuk', 'Мяу', 'Rules', 'Cats']);
    expect(missingTexts(m)).toEqual(['i18n.en.about', 'i18n.uz.about', 'i18n.uz.rules']);
    // Сборки, загруженные раньше, переводов не знают.
    const { i18n: _, lang: __, ...old } = m;
    expect(localize(old, 'uz').title).toBe('Кот');
    for (const [i18n, error] of [[{ ru: {} }, 'i18n.ru'], [{ de: {} }, 'i18n.de'], [{ en: { title: 'x'.repeat(31) } }, 'i18n.en.title'], [{ en: { name: 'x' } }, 'i18n.en.name'], [{ en: { constructor: 'x' } }, 'i18n.en.constructor'], [{ en: { metrics: { dogs: 'Dogs' } } }, 'i18n.en.metrics'], [[], 'i18n']] as const) {
      expect(parseManifest({ ...base, i18n }).errors.join()).toContain(error);
    }
    expect(['ru-RU', 'uz', 'uz_Latn', 'EN', 'de', '', null, 'toString'].map(langOf)).toEqual(['ru', 'uz', 'uz', 'en', 'en', 'en', 'en', 'en']);
    expect([1, 2, 5, 11, 12, 21, 22, 112, 0].map((n) => ruPlural(n, 'a', 'b', 'c')).join('')).toBe('abcccabcc');
  });
  it('game.json: значения по умолчанию', () => {
    const base = { id: 'one', version: '1.0.0', sdk: 1, title: 'Т', rules: 'П', players: { min: 1, max: 1 }, mode: 'turns', color: '#ABCDEF' };
    expect(parseManifest(base).manifest).toMatchObject({ players: { keep: 1 }, access: [], robot: false, about: '', color: '#abcdef' });
    expect(parseManifest({ ...base, access: ['microphone', 'camera'] }).manifest!.access).toEqual(['microphone', 'camera']);
    for (const access of ['microphone', ['network'], ['camera', 'camera']]) expect(parseManifest({ ...base, access }).errors[0]).toContain('access');
    const party = (options: unknown) => parseManifest({ ...base, players: { min: 2, max: 6, options } });
    expect(party([2, 4, 6]).manifest!.players.options).toEqual([2, 4, 6]);
    expect(party([4]).manifest!.players.options).toEqual([4]);
    for (const options of [[4, 2], [2, 2], [2, 8], [1, 2], '2']) expect(party(options).errors[0]).toContain('players.options');
    expect(parseManifest({ ...base, sdk: 2, color: 'red', metrics: { X: {} } }).errors).toHaveLength(3);
    const crews = (teams: unknown, max = 4) => parseManifest({ ...base, players: { min: 2, max, teams } });
    expect([crews(2).manifest!.players.teams, crews(undefined).manifest!.players.teams]).toEqual([2, 0]);
    for (const bad of [crews(1), crews(3), crews('2'), crews(2, 5)]) expect(bad.errors[0]).toContain('players.teams');
  });
});

it('проверка запускает матчи и командами, и каждый за себя', () => {
  const seen: string[] = [];
  const game = {
    start: (ctx: Ctx) => { seen.push(ctx.players.map((p) => p.team ?? '-').join('')); ctx.timer(10); return {}; },
    actions: { go: { check: () => true, run: () => {} } }, timeout: (ctx: Ctx) => ctx.finish(), view: () => ({}), scores: () => ({ p1: 0, p2: 0, p3: 0, p4: 0 }),
  } as unknown as GameDefinition;
  const { manifest } = parseManifest({ id: 'one', version: '1.0.0', sdk: 1, title: 'Т', rules: 'П', players: { min: 2, max: 4, teams: 2 }, mode: 'turns', color: '#abcdef', robot: true });
  checkGame({ game, robot: { think: () => null } as unknown as RobotDefinition }, manifest!);
  expect([...new Set(seen)].sort()).toEqual(['--', '----', '00', '0011']);
});

describe('ошибки автора', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'game-'));
    Bun.spawnSync(['cp', '-r', `${template('turns')}/.`, dir]);
    const manifest = JSON.parse(readFileSync(join(dir, 'game.json'), 'utf8'));
    writeFileSync(join(dir, 'game.json'), JSON.stringify({ ...manifest, robot: false }));
    mkdirSync(join(dir, 'node_modules/@unqualified-studio'), { recursive: true });
    symlinkSync(join(import.meta.dir, '../../sdk'), join(dir, 'node_modules/@unqualified-studio/critters-sdk'));
    for (const p of ['react', 'react-dom']) symlinkSync(join(import.meta.dir, '../../../node_modules', p), join(dir, 'node_modules', p));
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
