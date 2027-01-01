#!/usr/bin/env bun
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { type Built, buildGame } from '@unqualified-studio/critters-sdk/build';
import { type CheckResult, type GameModule, checkGame } from '@unqualified-studio/critters-sdk/check';
import { access, forget, platformUrl, remember, upload, whoami } from './account.ts';
import pkg from '../package.json';

const HELP = `critters ${pkg.version} - инструменты для игр Critters

  critters login                     запомнить ключ автора из студии
  critters new <имя> [--realtime]    создать игру и поставить зависимости
  critters dev [папка] [--port N]    симулятор платформы: телефоны, робот, задержка, обрывы
  critters check [папка]             проверить игру, как это сделает платформа
  critters publish [папка]           проверить, собрать и отправить черновик на платформу
  critters status                    ваши игры на платформе
  critters pack [папка]              проверить и собрать архив для платформы
  critters demo [папка]              собрать страницу, где можно сыграть с роботом без сервера
  critters mcp [папка с играми]      MCP-сервер: Claude сам создаёт, проверяет и загружает игры
  critters logout                    забыть ключ

В GitHub Actions ключ берётся из CRITTERS_TOKEN.`;

const [command, ...rest] = process.argv.slice(2);
const flag = (name: string) => rest.includes(`--${name}`);
const option = (name: string) => (rest.includes(`--${name}`) ? rest[rest.indexOf(`--${name}`) + 1] : undefined);
const values = rest.filter((a, i) => !a.startsWith('--') && !['--port'].includes(rest[i - 1] ?? ''));
const dir = resolve(values[0] ?? '.');

function die(message: string): never {
  console.error(message);
  process.exit(1);
}

const SDK = '@unqualified-studio/critters-sdk';
const REGISTRY = 'https://npm.pkg.github.com';
const LOGIN = `npm login --scope=@unqualified-studio --auth-type=legacy --registry=${REGISTRY}`;

async function create(name: string | undefined) {
  if (!name || !/^[a-z][a-z0-9-]{1,29}$/.test(name)) die('Имя игры: латинские буквы, цифры и дефисы, например critters new find-pair');
  const target = resolve(name);
  if (existsSync(target) && readdirSync(target).length) die(`Папка ${name} уже есть, и в ней что-то лежит.`);
  mkdirSync(target, { recursive: true });
  const json = (file: string, value: unknown) => writeFileSync(join(target, file), `${JSON.stringify(value, null, 2)}\n`);
  for (const from of ['common', flag('realtime') ? 'realtime' : 'turns']) {
    cpSync(join(import.meta.dir, '../templates', from), target, { recursive: true, filter: (f) => !/[\\/]templates[\\/]\w+[\\/]dist/.test(f) });
  }
  const read = (file: string) => readFileSync(join(target, file), 'utf8');
  json('game.json', { ...JSON.parse(read('game.json')), id: name });
  writeFileSync(join(target, 'README.md'), read('README.md').replaceAll('{{name}}', name));
  json('package.json', {
    name, private: true, type: 'module',
    scripts: { dev: 'critters dev', check: 'critters check', pack: 'critters pack', demo: 'critters demo', typecheck: 'tsc --noEmit' },
    dependencies: { [SDK]: pkg.version, react: '^19', 'react-dom': '^19' },
    devDependencies: { [pkg.name]: pkg.version, '@types/bun': pkg.devDependencies['@types/bun'], '@types/react': '^19', '@types/react-dom': '^19', typescript: pkg.devDependencies.typescript },
  });
  writeFileSync(join(target, '.gitignore'), 'node_modules/\ndist/\n');
  writeFileSync(join(target, '.npmrc'), `@unqualified-studio:registry=${REGISTRY}\n`);
  console.log(`Игра создана: ${target}`);
  if (!flag('no-install')) {
    const code = await Bun.spawn([process.execPath, 'install'], { cwd: target, stdio: ['ignore', 'inherit', 'inherit'] }).exited;
    if (code) die(`\nЗависимости не поставились. Если GitHub Packages ответил 401 или 403, войдите и повторите bun install:\n  ${LOGIN}`);
  }
  console.log(`\n  cd ${name}${flag('no-install') ? '\n  bun install' : ''}\n  bun run dev`);
}

async function login() {
  const url = platformUrl();
  let token: string | symbol;
  if (process.stdin.isTTY) {
    const { isCancel, password } = await import('@clack/prompts');
    token = await password({ message: `Ключ автора из студии ${url}` });
    if (isCancel(token)) die('Отменено.');
  } else token = await Bun.stdin.text();
  const key = String(token ?? '').trim();
  if (!/^[\x21-\x7e]+$/.test(key)) die('Ключ пустой или скопирован не целиком.');
  const { name } = await whoami({ url, token: key });
  console.log(`Вы вошли: ${name}. Ключ лежит в ${remember({ url, token: key })}`);
}

const signed = () => access() ?? die('Сначала войдите: critters login. Ключ выдаёт студия в профиле Critters.');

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
  if (command === 'new') await create(values[0]);
  else if (command === 'login') await login();
  else if (command === 'logout') {
    forget();
    console.log('Ключ удалён с этого компьютера. Отключить его совсем можно в студии.');
  } else if (command === 'status') {
    const { name, games } = await whoami(signed());
    console.log([name, ...games.map((g) => `  ${g.id}  ${g.title}  ${[g.live && `открыта ${g.live}`, g.draft && `черновик ${g.draft}`].filter(Boolean).join(', ')}`)].join('\n'));
    if (!games.length) console.log('Игр пока нет.');
  }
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
    const to = signed();
    const { manifest, zip } = await verified();
    await upload(to, zip).catch((err: Error) => die(`\nПлатформа не приняла игру:\n${err.message}`));
    console.log(`\n${manifest.title} ${manifest.version} на платформе. Это черновик: игроки его не видят, пока версию не откроют.`);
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
