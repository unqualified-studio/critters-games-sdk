import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tools = join(import.meta.dir, '..'), cli = join(tools, 'cli/index.ts');
const home = mkdtempSync(join(tmpdir(), 'critters-advice-'));
const project = join(home, 'pairs');
const kept = ['game.json', 'server/index.ts', 'server/robot.ts', 'client/index.tsx'];
const original: Record<string, string> = {};
const change = (file: string, from: string | RegExp, to: string) => {
  const text = readFileSync(join(project, file), 'utf8');
  expect(text).toMatch(from);
  writeFileSync(join(project, file), text.replace(from, to));
};

async function critters(...args: string[]) {
  const p = Bun.spawn([process.execPath, cli, ...args], { cwd: project, env: { ...process.env, XDG_CONFIG_HOME: home, CRITTERS_TOKEN: '' }, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { text: out + err, code };
}

beforeAll(() => {
  Bun.spawnSync([process.execPath, cli, 'new', 'pairs', '--no-install'], { cwd: home });
  mkdirSync(join(project, 'node_modules/@unqualified-studio'), { recursive: true });
  symlinkSync(join(tools, '../sdk'), join(project, 'node_modules/@unqualified-studio/critters-sdk'));
  for (const dep of ['react', 'react-dom']) symlinkSync(join(tools, '../../node_modules', dep), join(project, 'node_modules', dep));
  for (const f of kept) original[f] = readFileSync(join(project, f), 'utf8');
});
beforeEach(() => { for (const f of kept) writeFileSync(join(project, f), original[f]!); });
afterAll(() => rmSync(home, { recursive: true, force: true }));

describe('проверка перед выпуском', () => {
  it('говорит, что осталось от заготовки и чего не хватает', async () => {
    const { text, code } = await critters('check');
    expect(code).toBe(0);
    for (const part of ['Осталось от заготовки: название, обложка, значок', 'Нет постера', 'Скриншотов 0']) expect(text).toContain(part);
    for (const part of ['Не нашёл кнопку выхода', 'Math.random', 'которых платформа не знает']) expect(text).not.toContain(part);
  });

  it('не пропускает игру больше 20 МБ и говорит, сколько она весит', async () => {
    expect((await critters('check')).text).toMatch(/Размер: \d+(,\d)? МБ из 20 МБ/);
    const code = original['client/index.tsx']!;
    writeFileSync(join(project, 'client/index.tsx'), `${code}\n(globalThis as Record<string, unknown>).noise = ${JSON.stringify('x'.repeat(20 * 1024 * 1024))};\n`);
    const { text, code: exit } = await critters('check');
    expect(exit).toBe(1);
    expect(text).toContain('можно до 20 МБ');
  });

  it('замечает опечатку, свою случайность и экран без выхода', async () => {
    change('game.json', '"robot": true', '"robot": true, "colour": "#fff"');
    change('server/index.ts', 'start(ctx) {', 'start(ctx) {\n    Math.random();');
    writeFileSync(join(project, 'client/index.tsx'), 'document.title = "exit";');
    const { text } = await critters('check');
    for (const part of ['не знает: colour', 'Math.random', 'Не нашёл кнопку выхода']) expect(text).toContain(part);
  });

  it('не пропускает робота с ходом, которого нет в правилах', async () => {
    change('server/robot.ts', "act: 'put'", "act: 'pot'");
    expect(await critters('check')).toMatchObject({ code: 1, text: expect.stringContaining('Робот делает ход «pot»') });
    writeFileSync(join(project, 'server/robot.ts'), original['server/robot.ts']!);
    change('server/robot.ts', 'payload: { cell }', 'payload: { cell: 99 }');
    expect(await critters('check')).toMatchObject({ code: 1, text: expect.stringContaining('неподходящее cell: 99') });
  });

  it('показывает место ошибки', async () => {
    change('server/index.ts', 'start(ctx) {', 'start(ctx) {\n    throw new Error("сломано");');
    expect((await critters('check')).text).toContain('server/index.ts: throw new Error');
    writeFileSync(join(project, 'server/index.ts'), original['server/index.ts']!);
    change('client/index.tsx', /^/, 'import "./nope";\n');
    expect((await critters('check')).text).toMatch(/Экран не собирается:\n\s*client\/index\.tsx:1:/);
    change('game.json', '"sdk": 1,', '"sdk": 1');
    expect((await critters('check')).text).toMatch(/game\.json, строка \d+/);
  });
});

describe('команды', () => {
  it('объясняют, что не так', async () => {
    expect((await critters('new', '--help')).text).toContain('новая игра из шаблона');
    expect((await critters('--version')).text.trim()).toMatch(/^\d+\.\d+\.\d+$/);
    expect(await critters('new', 'a1', 'b1')).toMatchObject({ code: 1, text: expect.stringContaining('Лишнее слово: b1') });
    expect(await critters('dev', 'nope')).toMatchObject({ code: 1, text: expect.stringContaining('нет game.json') });
    expect((await critters('logout')).text).toContain('Ключа на этом компьютере нет');
    const busy = Bun.serve({ port: 0, fetch: () => new Response() });
    expect(await critters('dev', '--port', String(busy.port))).toMatchObject({ code: 1, text: expect.stringContaining('занят') });
    await busy.stop(true);
  });
});
