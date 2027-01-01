import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const root = mkdtempSync(join(tmpdir(), 'critters-mcp-'));
const outside = mkdtempSync(join(tmpdir(), 'critters-out-'));
const cli = join(import.meta.dir, '../cli/index.ts');
const client = new Client({ name: 'test', version: '1' });
const got: { auth: string | null; bytes: number }[] = [];
const platform = Bun.serve({
  port: 0,
  async fetch(req) {
    got.push({ auth: req.headers.get('authorization'), bytes: (await req.arrayBuffer()).byteLength });
    return got.length === 1 ? Response.json({ game: {} }) : Response.json({ errors: ['Версия 1.0.0 уже опубликована.'] }, { status: 422 });
  },
});
const call = async (name: string, args: Record<string, unknown> = {}) => {
  const r = await client.callTool({ name, arguments: args }) as { content: { text: string }[]; isError?: boolean };
  return { text: r.content[0]!.text, bad: !!r.isError };
};

describe('MCP для разработки', () => {
  beforeAll(async () => {
    const tools = join(import.meta.dir, '..');
    for (const [name, from] of [['tic', 'turns'], ['loop', 'turns']] as const) {
      cpSync(join(tools, 'templates', from), join(root, name), { recursive: true });
      mkdirSync(join(root, name, 'node_modules/@unqualified-studio'), { recursive: true });
      symlinkSync(join(tools, '../sdk'), join(root, name, 'node_modules/@unqualified-studio/critters-sdk'));
      for (const dep of ['react', 'react-dom']) symlinkSync(join(tools, '../../node_modules', dep), join(root, name, 'node_modules', dep));
    }
    // Правила пишут в stdout: протокол от этого ломаться не должен.
    writeFileSync(join(root, 'loop/server/index.ts'), 'console.log("шум"); throw new Error("сломано");');
    writeFileSync(join(outside, 'game.json'), '{}');
    symlinkSync(outside, join(root, 'escape'));
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli, 'mcp', root], env: { ...process.env as Record<string, string>, CRITTERS_URL: `http://localhost:${platform.port}`, CRITTERS_TOKEN: 'секрет-ключ'.replace(/[^\x20-\x7e]/g, 'k') }, stderr: 'ignore' }));
  });
  afterAll(async () => {
    await client.close();
    platform.stop(true);
    for (const d of [root, outside]) rmSync(d, { recursive: true, force: true });
  });

  it('называет инструменты и честно помечает те, что только читают', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['build_demo', 'check_game', 'create_game', 'game_stats', 'list_games', 'my_games', 'pack_game', 'read_guide', 'start_simulator', 'stop_simulator', 'take_screenshots', 'upload_draft']);
    expect(tools.filter((t) => t.annotations?.readOnlyHint).map((t) => t.name).sort()).toEqual(['check_game', 'game_stats', 'list_games', 'my_games', 'read_guide']);
    const guide = (await call('read_guide')).text;
    for (const part of ['### game.json', '#### Робот', '### Как выпустить игру', 'critters submit', '## Обновить SDK']) expect(guide).toContain(part);
  });

  it('проверяет и собирает игру, ошибку показывает текстом', async () => {
    expect((await call('list_games')).text).toContain('tic-tac-toe');
    const [good, bad] = await Promise.all([call('check_game', { game: 'tic' }), call('check_game', { game: 'loop' })]);
    expect(good).toMatchObject({ bad: false });
    expect(good.text).toContain('Проверки пройдены');
    expect(bad.bad).toBe(true);
    expect(bad.text).toContain('сломано');
    expect((await call('pack_game', { game: 'tic' })).text).toContain('tic-tac-toe-1.0.0.zip');
  }, 20_000);

  it('собирает страницу для пробы, без робота отказывает', async () => {
    const page = await call('build_demo', { game: 'tic' });
    expect(page).toMatchObject({ bad: false, text: expect.stringContaining('артефакт') });
    const out = join(root, 'tic/dist/demo');
    for (const f of /Файлы: (.+)/.exec(page.text)![1]!.split(', ')) expect(await Bun.file(join(out, f)).exists()).toBe(true);
    const html = await Bun.file(join(out, 'index.html')).text();
    expect(html).toContain('Крестики-нолики');
    // Кнопку подписывает demo.js: язык известен только в браузере.
    expect(await Bun.file(join(out, 'demo.js')).text()).toContain('Играть с роботом');
    expect(html).not.toContain('{{');
    const manifest = join(root, 'tic/game.json');
    const before = await Bun.file(manifest).text();
    writeFileSync(manifest, before.replace('"robot": true', '"robot": false'));
    expect(await call('build_demo', { game: 'tic' })).toMatchObject({ bad: true, text: expect.stringContaining('нужен робот') });
    writeFileSync(manifest, before);
  }, 20_000);

  it('не выходит за рабочую папку', async () => {
    for (const game of ['escape', `../${outside.split('/').at(-1)}`]) expect(await call('check_game', { game })).toEqual({ bad: true, text: 'Эта папка вне рабочей папки MCP.' });
    expect((await call('check_game', { game: 'нет' })).text).toContain('нет game.json');
  });

  it('симулятор открывается один раз и закрывается', async () => {
    const { text } = await call('start_simulator', { game: 'tic' });
    const url = /http:\/\/localhost:\d+/.exec(text)![0];
    expect(await (await fetch(url)).text()).toContain('Симулятор');
    expect((await call('start_simulator', { game: 'tic' })).text).toContain(`уже открыт: ${url}`);
    expect((await call('stop_simulator', { game: 'tic' })).text).toContain('остановлен');
    expect(await fetch(url).then(() => 'открыт', () => 'закрыт')).toBe('закрыт');
  }, 20_000);

  it('загружает черновик и передаёт отказ платформы', async () => {
    const first = await call('upload_draft', { game: 'tic' });
    expect(first.text).toContain('Это черновик');
    expect(got[0]!.auth).toStartWith('Bearer ');
    expect(got[0]!.bytes).toBeGreaterThan(1000);
    expect(await call('upload_draft', { game: 'tic' })).toMatchObject({ bad: true, text: expect.stringContaining('уже опубликована') });
  }, 20_000);
});
