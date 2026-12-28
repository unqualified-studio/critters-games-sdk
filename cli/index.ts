#!/usr/bin/env bun
import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { type Built, buildGame } from '../src/build.ts';
import { type CheckResult, type GameModule, checkGame } from '../src/check.ts';
import pkg from '../package.json';

const HELP = `critters - инструменты для игр Critters

  critters new <имя> [--realtime]    создать игру из заготовки
  critters dev [папка] [--port N]    симулятор платформы: телефоны, робот, задержка, обрывы
  critters check [папка]             проверить игру, как это сделает платформа
  critters pack [папка]              проверить и собрать архив для платформы
  critters demo [папка]              собрать страницу, где можно сыграть с роботом без сервера
  critters publish [папка]           собрать и отправить черновик на платформу
                                     (адрес в CRITTERS_URL, ключ в CRITTERS_TOKEN)
  critters mcp [папка с играми]      MCP-сервер: Claude сам создаёт, проверяет и загружает игры`;

const [command, ...rest] = process.argv.slice(2);
const flag = (name: string) => rest.includes(`--${name}`);
const option = (name: string) => (rest.includes(`--${name}`) ? rest[rest.indexOf(`--${name}`) + 1] : undefined);
const values = rest.filter((a, i) => !a.startsWith('--') && !['--port', '--sdk'].includes(rest[i - 1] ?? ''));
const dir = resolve(values[0] ?? '.');

function die(message: string): never {
  console.error(message);
  process.exit(1);
}

/** SDK из соседней папки, если его склонировали, иначе с GitHub. */
function nearby(target: string): string {
  const root = join(import.meta.dir, '..');
  return root.includes('node_modules') ? `github:verve-neowise/critters-games-sdk#v${pkg.version}` : `file:${relative(target, root)}`;
}

function create(name: string | undefined) {
  if (!name || !/^[a-z][a-z0-9-]{1,29}$/.test(name)) die('Имя игры: латинские буквы, цифры и дефисы, например critters new find-pair');
  const target = resolve(name);
  if (existsSync(target) && readdirSync(target).length) die(`Папка ${name} уже есть, и в ней что-то лежит.`);
  mkdirSync(target, { recursive: true });
  cpSync(join(import.meta.dir, '../templates', flag('realtime') ? 'realtime' : 'turns'), target, { recursive: true, filter: (from) => !/[\\/]templates[\\/]\w+[\\/]dist/.test(from) });
  const manifest = join(target, 'game.json');
  const json = require(manifest);
  writeFileSync(manifest, `${JSON.stringify({ ...json, id: name }, null, 2)}\n`);
  writeFileSync(join(target, 'package.json'), `${JSON.stringify({
    name, private: true, type: 'module',
    scripts: { dev: 'critters dev', check: 'critters check', pack: 'critters pack', demo: 'critters demo', typecheck: 'tsc --noEmit' },
    dependencies: { '@critters/sdk': option('sdk') ?? nearby(target), react: '^19', 'react-dom': '^19' },
    devDependencies: { '@types/bun': pkg.devDependencies['@types/bun'], '@types/react': '^19', '@types/react-dom': '^19', typescript: pkg.devDependencies.typescript },
  }, null, 2)}\n`);
  const { compilerOptions } = require('../tsconfig.json');
  writeFileSync(join(target, 'tsconfig.json'), `${JSON.stringify({ compilerOptions, include: ['client', 'server', 'shared'] }, null, 2)}\n`);
  writeFileSync(join(target, '.gitignore'), 'node_modules/\ndist/\n');
  console.log(`Готово: ${name}\n\n  cd ${name}\n  bun install\n  bun run dev`);
}

export async function load(built: Built): Promise<GameModule> {
  const url = URL.createObjectURL(new Blob([built.server], { type: 'text/javascript' }));
  return import(url);
}

function report(results: CheckResult[]): boolean {
  for (const r of results) {
    console.log(`${r.ok ? '✓' : r.warning ? '!' : '✗'} ${r.title}`);
    if (r.detail) console.log(`  ${r.detail.replaceAll('\n', '\n  ')}`);
  }
  return results.every((r) => r.ok || r.warning);
}

async function verified(): Promise<Built> {
  const built = await buildGame(dir);
  if (!report(checkGame(await load(built), built.manifest))) die('\nИгра не прошла проверки.');
  return built;
}

const kb = (n: number) => `${Math.ceil(n / 1024)} КБ`;

try {
  if (command === 'new') create(values[0]);
  else if (command === 'dev') {
    const { simulate } = await import('../simulator/server.ts');
    await simulate(dir, Number(option('port')) || 4400);
  } else if (command === 'check') {
    await verified();
    console.log('\nВсё в порядке.');
  } else if (command === 'pack') {
    const { manifest, zip } = await verified();
    const file = join(dir, 'dist', `${manifest.id}-${manifest.version}.zip`);
    await Bun.write(file, zip);
    console.log(`\nАрхив: ${file} (${kb(zip.length)})`);
  } else if (command === 'demo') {
    const { buildDemo } = await import('../simulator/demo-build.ts');
    const out = join(dir, 'dist', 'demo');
    const files = await buildDemo(await verified(), out);
    console.log(`\nСтраница: ${out}\nФайлы: ${files.join(', ')}`);
  } else if (command === 'publish') {
    const url = process.env.CRITTERS_URL?.replace(/\/+$/, '');
    const token = process.env.CRITTERS_TOKEN;
    if (!url || !token) die('Укажите CRITTERS_URL и CRITTERS_TOKEN.');
    const { manifest, zip } = await verified();
    const res = await fetch(`${url}/api/games`, { method: 'POST', body: new Blob([zip as Uint8Array<ArrayBuffer>]), headers: { authorization: `Bearer ${token}`, 'content-type': 'application/zip' } });
    const body = await res.json().catch(() => ({})) as { errors?: string[] };
    if (!res.ok) die(`\nПлатформа не приняла игру:\n${(body.errors ?? [`ответ ${res.status}`]).join('\n')}`);
    console.log(`\n${manifest.title} ${manifest.version} на платформе. Это черновик: откройте его для всех в приложении или в боте.`);
  } else if (command === 'mcp') {
    const { serveMcp } = await import('./mcp.ts');
    serveMcp(dir);
  } else {
    console.log(HELP);
    if (command && command !== 'help') process.exit(1);
  }
} catch (err) {
  die((err as Error).message);
}
