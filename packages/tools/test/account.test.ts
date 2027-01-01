import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const cli = join(import.meta.dir, '../cli/index.ts');
const home = mkdtempSync(join(tmpdir(), 'critters-home-'));
const file = join(home, 'critters/access.json');
const seen: (string | null)[] = [];
const platform = Bun.serve({
  port: 0,
  async fetch(req) {
    seen.push(`${req.method} ${new URL(req.url).pathname} ${req.headers.get('authorization')}`);
    await req.arrayBuffer();
    if (req.headers.get('authorization') !== 'Bearer good-key') return Response.json({ errors: ['Ключ не подходит.'] }, { status: 403 });
    return Response.json(req.method === 'GET' ? { name: 'Аня', games: [{ id: 'find-pair', title: 'Пары', live: null, draft: '1.0.0', rev: 'r1', review: null, hidden: false, hiddenBy: null, people: 0, stars: 0, votes: 0, approved: [] }] } : { game: {} });
  },
});
const url = `http://localhost:${platform.port}`;

async function critters(args: string[], { input = '', env = {}, cwd = home }: { input?: string; env?: Record<string, string>; cwd?: string } = {}) {
  const { CRITTERS_TOKEN: _, ...clean } = process.env;
  const p = Bun.spawn([process.execPath, cli, ...args], { cwd, env: { ...clean, XDG_CONFIG_HOME: home, CRITTERS_URL: url, ...env }, stdin: new Blob([input]), stdout: 'pipe', stderr: 'pipe' });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { text: out + err, code };
}

describe('вход и публикация', () => {
  beforeAll(async () => { expect((await critters(['new', 'find-pair', '--no-install'])).code).toBe(0); });
  afterAll(() => {
    platform.stop(true);
    rmSync(home, { recursive: true, force: true });
  });

  it('создаёт целый проект', async () => {
    const at = (f: string) => readFileSync(join(home, 'find-pair', f), 'utf8');
    expect(JSON.parse(at('game.json')).id).toBe('find-pair');
    expect(at('README.md')).toStartWith('# find-pair\n');
    expect(at('README.md')).not.toContain('{{');
    expect(at('.npmrc')).toBe('@unqualified-studio:registry=https://npm.unqualified.uz/\n');
    expect(at('.github/workflows/game.yml')).toContain('critters publish');
    expect(existsSync(join(home, 'find-pair/client/index.tsx'))).toBe(true);
  });

  it('неверный ключ не запоминает, верный не показывает', async () => {
    const bad = await critters(['login'], { input: 'bad-key\n' });
    expect(bad.code).toBe(1);
    expect(bad.text).toContain('Ключ не подходит.');
    expect(existsSync(file)).toBe(false);
    expect(await critters(['publish', 'find-pair'])).toMatchObject({ code: 1, text: expect.stringContaining('critters login') });
    const good = await critters(['login'], { input: 'good-key\n' });
    expect(good).toMatchObject({ code: 0, text: expect.stringContaining('Аня') });
    expect(good.text).not.toContain('good-key');
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect((await critters(['status'])).text).toMatch(/Пары  find-pair\n.*1\.0\.0  черновик/);
  });

  it('сохранённый ключ не уходит на другой адрес', async () => {
    seen.length = 0;
    expect((await critters(['status'], { env: { CRITTERS_URL: `http://127.0.0.1:${platform.port}` } })).code).toBe(1);
    expect((await critters(['status'], { env: { CRITTERS_URL: 'http://example.com' } })).text).toContain('https');
    expect(seen).toEqual([]);
  });

  it('ключ из окружения главнее, выход удаляет сохранённый', async () => {
    expect((await critters(['status'], { env: { CRITTERS_TOKEN: 'bad-key' } })).code).toBe(1);
    expect((await critters(['logout'])).code).toBe(0);
    expect(existsSync(file)).toBe(false);
    expect((await critters(['status'], { env: { CRITTERS_TOKEN: 'good-key' } })).code).toBe(0);
  });
});
