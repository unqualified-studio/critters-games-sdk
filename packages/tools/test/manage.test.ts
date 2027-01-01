import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const cli = join(import.meta.dir, '../cli/index.ts');
const home = mkdtempSync(join(tmpdir(), 'critters-manage-'));
const project = join(home, 'dice');
const base = { rev: null, draft: null, review: null, hidden: false, hiddenBy: null, people: 0, stars: 0, votes: 0, approved: [] };
const GAMES = [
  { ...base, id: 'dice', title: 'Кости', live: '1.1.0', draft: '1.2.0', rev: 'rev-12', people: 21, stars: 4.5, votes: 8, approved: ['1.1.0', '1.0.0'] },
  { ...base, id: 'pairs', title: 'Пары', live: null, draft: '1.0.0', rev: 'rev-p', review: { state: 'returned', at: Date.now(), reason: 'Добавьте таймер' } },
];
const figures = (id: string, title: string, more = {}) => ({
  id, title, players: 12, starts: 40, finished: 30, quits: 4, solo: 2, rematches: 5, avgMs: 95_000, ping: 64, custom: [], before: { players: 10, starts: 44, finished: 30 },
  daily: [{ day: '2027-01-01', players: 3, starts: 10, finished: 8 }, { day: '2027-01-02', players: 9, starts: 30, finished: 22 }],
  stars: null, votes: [0, 0, 0, 0, 0], comments: { n: 0, last: [] }, faults: [], ...more,
});
const STATS = [
  figures('dice', 'Кости', {
    stars: 4.5, votes: [0, 0, 0, 1, 1], comments: { n: 1, last: [{ user: { name: 'Вера' }, text: 'Хорошая\x1b[2J игра', at: Date.now() }] },
    faults: [{ version: '1.1.0', text: 'Ход put: Error: занято\n    at run (rules.mjs:12:5)', fatal: true, n: 3, at: Date.now() }, { version: '1.1.0', text: '', fatal: false, n: 2, at: Date.now() }],
  }),
  figures('pairs', 'Пары'),
];
let asked = '';
let rights = ['manage'];
let calls: { path: string; body: unknown }[] = [];
const platform = Bun.serve({
  port: 0,
  async fetch(req) {
    const { pathname, search } = new URL(req.url);
    if (pathname === '/api/author/stats') {
      asked = search;
      return Response.json({ days: Number(new URLSearchParams(search).get('days')), games: STATS });
    }
    if (req.method === 'GET') return Response.json({ name: 'Аня', rights, games: GAMES });
    if (pathname === '/api/games') return Response.json({ game: { id: 'dice', rev: 'rev-new' } });
    const body = await req.json() as { op: string };
    calls.push({ path: pathname, body });
    if (rights.includes('publish') && body.op === 'submit') return Response.json({ game: { ...GAMES[0], live: '1.2.0', draft: null, rev: null } });
    return body.op === 'show' ? Response.json({ errors: ['Игру скрыл администратор.'] }, { status: 422 }) : Response.json({ game: GAMES[0] });
  },
});

async function critters(args: string[], cwd = home) {
  const p = Bun.spawn([process.execPath, cli, ...args], { cwd, env: { ...process.env, XDG_CONFIG_HOME: home, CRITTERS_URL: `http://localhost:${platform.port}`, CRITTERS_TOKEN: 'key' }, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { text: out + err, code };
}

beforeAll(async () => { expect((await critters(['new', 'dice', '--no-install'])).code).toBe(0); });
beforeEach(() => { calls = []; rights = ['manage']; });
afterAll(() => {
  platform.stop(true);
  rmSync(home, { recursive: true, force: true });
});

describe('управление играми', () => {
  it('показывает версии, оценку и причину возврата', async () => {
    const { text } = await critters(['status']);
    for (const part of ['Аня · 2 игры', '● 1.1.0  в каталоге  ★ 4,5 (8) · 21 игрок', '1.2.0  черновик', 'возвращена', 'Добавьте таймер', 'critters submit dice']) expect(text).toContain(part);
    expect(text).not.toContain('\x1b[');
    expect((await critters(['status', 'dice'])).text).toContain('Прежние версии: 1.0.0');
  });

  it('отправляет на проверку сборку, которую видит автор', async () => {
    expect((await critters(['submit'], project)).text).toContain('Кости 1.2.0 на проверке');
    expect((await critters(['withdraw', 'dice'])).code).toBe(0);
    expect(calls).toEqual([{ path: '/api/author/games/dice', body: { op: 'submit', rev: 'rev-12' } }, { path: '/api/author/games/dice', body: { op: 'withdraw' } }]);
  });

  it('показывает аналитику и ошибки в правилах', async () => {
    const all = await critters(['stats']);
    expect(asked).toBe('?days=7');
    for (const part of ['За 7 дней', 'Кости', 'Пары', '▲ 2', '▼ 4', '★ 4,5 (2)', 'Ошибки в правилах: 5']) expect(all.text).toContain(part);
    const one = await critters(['stats', 'dice', '--days', '30']);
    expect(asked).toBe('?days=30');
    for (const part of ['1 мин 35 с', 'матч прервался  1.1.0  3 раза', 'at run (rules.mjs:12:5)', 'Остальные ошибки', 'Вера', 'Хорошая']) expect(one.text).toContain(part);
    expect(one.text).not.toContain('\x1b');
    expect(one.text).not.toContain('Пары');
    expect((await critters(['stats', 'pairs'])).text).toContain('ошибок не было');
    expect(await critters(['stats', '--days', '5'])).toMatchObject({ code: 1, text: expect.stringContaining('1, 7 или 30') });
    expect(await critters(['stats', 'nope'])).toMatchObject({ code: 1, text: expect.stringContaining('dice, pairs') });
  });

  it('без согласия не скрывает и не меняет версию', async () => {
    for (const args of [['hide', 'dice'], ['rollback', '1.0.0', 'dice']]) {
      expect(await critters(args)).toMatchObject({ code: 1, text: expect.stringContaining('--yes') });
      expect(calls).toEqual([]);
    }
    expect((await critters(['hide', 'dice', '--yes'])).code).toBe(0);
    expect((await critters(['rollback', '1.0.0', '--yes'], project)).text).toContain('открыта версия 1.0.0');
    expect(calls.map((c) => c.body)).toEqual([{ op: 'hide' }, { op: 'rollback', version: '1.0.0' }]);
  });

  it('добавляет в историю только открытую игру', async () => {
    expect((await critters(['story'], project)).text).toContain('Кости 1.1.0 в вашей истории');
    expect(calls).toEqual([{ path: '/api/author/games/dice', body: { op: 'story' } }]);
    expect(await critters(['story', 'pairs'])).toMatchObject({ code: 1, text: expect.stringContaining('не в каталоге') });
    expect(calls).toHaveLength(1);
  });

  it('с правом публиковать спрашивает согласие и открывает сразу', async () => {
    rights = ['publish'];
    const { text } = await critters(['status', 'dice']);
    expect(text).toContain('открыть всем игрокам');
    expect(text).not.toContain('critters rollback');
    expect(await critters(['submit', 'dice'])).toMatchObject({ code: 1, text: expect.stringContaining('--yes') });
    expect(calls).toEqual([]);
    expect((await critters(['submit', 'dice', '--yes'])).text).toContain('Кости 1.2.0 уже в каталоге');
  });

  it('понятно отказывает', async () => {
    expect((await critters(['submit'])).text).toContain('Укажите игру: dice, pairs');
    expect((await critters(['submit', 'none'])).text).toContain('dice, pairs');
    expect((await critters(['show', 'dice'])).text).toContain('Игру скрыл администратор.');
    expect(await critters(['publihs'])).toMatchObject({ code: 1, text: expect.stringContaining('Нет команды publihs') });
    expect(await critters(['edit', '--tilte', 'x'])).toMatchObject({ code: 1, text: expect.stringContaining('--tilte') });
  });

  it('publish --submit отправляет на проверку свою сборку', async () => {
    const turns = join(import.meta.dir, '../templates/turns');
    expect((await critters(['publish', turns, '--submit'])).code).toBe(0);
    expect(calls).toEqual([{ path: '/api/author/games/dice', body: { op: 'submit', rev: 'rev-new' } }]);
  });
});

describe('оформление', () => {
  const json = () => JSON.parse(readFileSync(join(project, 'game.json'), 'utf8'));

  it('меняет тексты и переводы, остальное не трогает', async () => {
    const was = json();
    expect((await critters(['edit', '--title', 'Кубики', '--version', '1.3.0', '--color', '#a1b2c3'], project)).code).toBe(0);
    expect((await critters(['edit', '--lang', 'en', '--title', 'Dice'], project)).code).toBe(0);
    expect(json()).toEqual({ ...was, title: 'Кубики', version: '1.3.0', color: '#a1b2c3', i18n: { ...was.i18n, en: { ...was.i18n?.en, title: 'Dice' } } });
  });

  it('плохие значения не сохраняет', async () => {
    const was = readFileSync(join(project, 'game.json'), 'utf8');
    for (const args of [['--title', 'x'.repeat(31)], ['--color', 'red'], ['--version', '2'], ['--lang', 'de', '--title', 'x'], ['--title', 'Новое', '--cover', 'нет.png']]) expect((await critters(['edit', ...args], project)).code).toBe(1);
    expect(readFileSync(join(project, 'game.json'), 'utf8')).toBe(was);
  });

  it('заменяет картинку вместе с прежним форматом', async () => {
    writeFileSync(join(home, 'new.PNG'), new Uint8Array([137, 80, 78, 71]));
    writeFileSync(join(home, 'big.png'), new Uint8Array(1024 * 1024 + 1));
    expect((await critters(['edit', 'dice', '--cover', 'big.png'])).text).toContain('1 МБ');
    expect((await critters(['edit', 'dice', '--cover', 'new.PNG'])).code).toBe(0);
    expect(existsSync(join(project, 'assets/cover.png'))).toBe(true);
    expect(existsSync(join(project, 'assets/cover.svg'))).toBe(false);
  });
});
