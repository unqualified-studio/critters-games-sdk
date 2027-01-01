#!/usr/bin/env bun
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { GAME_BYTES, gameBytes } from '@unqualified-studio/critters-sdk/archive';
import { type Built, buildGame } from '@unqualified-studio/critters-sdk/build';
import { type CheckResult, type GameModule, checkGame } from '@unqualified-studio/critters-sdk/check';
import { LANGS } from '@unqualified-studio/critters-sdk/manifest';
import { access, forget, platformUrl, remember, upload, whoami } from './account.ts';
import { type Changes, PICTURES, PLAIN, TEXTS, edit } from './edit.ts';
import { advice, explain, freePort, readGameJson } from './project.ts';
import { rollback, stats, status, story, submit, visible, withdraw } from './manage.ts';
import { Cancelled, answer, bold, busy, cyan, dim, fail, live, next, ok, pad, red, say, table, title, warn } from './ui.ts';
import pkg from '../package.json';

const GROUPS: [string, [string, string][]][] = [
  ['Создать и проверить', [
    ['new <имя>', 'новая игра из шаблона, с --realtime - с физикой'],
    ['dev [папка]', 'симулятор: телефоны, робот, задержка, обрывы, порт - --port'],
    ['check [папка]', 'проверить, как это сделает платформа'],
    ['edit [папка]', 'название, описание, цвет, переводы и картинки'],
    ['shot [папка]', 'снять экран игры: ширина 320 и 390, три языка'],
    ['demo [папка]', 'страница для игры с роботом без сервера'],
    ['pack [папка]', 'архив игры'],
  ]],
  ['Выпустить', [
    ['publish [папка]', 'отправить черновик, с --submit - сразу на проверку'],
    ['submit [игра]', 'отправить черновик на проверку'],
    ['withdraw [игра]', 'снять с проверки'],
    ['story [игра]', 'добавить свежий выпуск в свою историю для друзей'],
  ]],
  ['Управлять', [
    ['status [игра]', 'ваши игры, версии и решения'],
    ['stats [игра]', 'игроки, оценки и ошибки, срок - --days 1, 7 или 30'],
    ['rollback [версия] [игра]', 'вернуться на одобренную версию'],
    ['hide [игра]', 'скрыть из каталога'],
    ['show [игра]', 'вернуть в каталог'],
  ]],
  ['Доступ', [
    ['login', 'запомнить ключ автора из студии'],
    ['logout', 'забыть ключ'],
    ['mcp [папка]', 'инструменты для Claude: claude mcp add critters -- critters mcp .'],
  ]],
];

const OPTIONS: [string, string][] = [
  ...Object.entries(TEXTS).map(([k, v]): [string, string] => [`--${k} "текст"`, v]),
  ['--version 1.1.0', 'Версия'],
  ['--color "#a1b2c3"', 'Цвет'],
  ['--lang en', `Язык текстов: ${LANGS.join(', ')}`],
  ['--cover файл', 'Обложка, так же --poster, --icon, --shot-1 ... --shot-6'],
];

function helpFor(command: string) {
  const row = GROUPS.flatMap(([, rows]) => rows).find(([k]) => k.split(' ')[0] === command);
  if (!row) return help();
  say(title(`critters ${row[0]}`), `  ${row[1]}`, command === 'edit' && `\n${table(OPTIONS.map(([k, v]) => [pad(k, 26), v]))}`, '', dim('Все команды: critters help'));
}

const help = () => say(
  title('critters', pkg.version), '',
  ...GROUPS.flatMap(([name, rows]) => [bold(name), table(rows.map(([k, v]) => [pad(k, 26), v])), '']),
  bold('Параметры edit'), table(OPTIONS.map(([k, v]) => [pad(k, 26), v])), '',
  dim('Игру можно не указывать, если вы в её папке. Вопросы пропускает --yes.'),
  dim('В GitHub Actions ключ берётся из CRITTERS_TOKEN.'),
);

function parse() {
  if (['--version', '-v'].includes(process.argv[2] ?? '') && process.argv.length === 3) {
    say(pkg.version);
    process.exit(0);
  }
  const text = { type: 'string' } as const, on = { type: 'boolean' } as const;
  try {
    return parseArgs({
      args: process.argv.slice(2), allowPositionals: true,
      options: {
        help: { ...on, short: 'h' }, yes: { ...on, short: 'y' }, realtime: on, 'no-install': on, submit: on, port: text, lang: text, days: text,
        ...Object.fromEntries([...Object.keys(TEXTS), ...Object.keys(PLAIN), ...PICTURES].map((k) => [k, text])),
      },
    });
  } catch (err) {
    const name = /--?[\w-]+/.exec((err as Error).message)?.[0];
    return die((err as { code?: string }).code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION' ? `Нет такого параметра: ${name}. Список: critters help` : `У параметра ${name ?? ''} неверное значение. Список: critters help`);
  }
}

function die(message: string): never {
  console.error(fail(message.replaceAll('\n', '\n  ')));
  process.exit(1);
}

const { values: flags, positionals: [asked, ...values] } = parse();
const given = flags as Record<string, string | boolean | undefined>;
const flag = (name: string) => given[name] === true;
const MAX_WORDS: Record<string, number> = { login: 0, logout: 0, help: 0, rollback: 2 };
const dir = resolve(values[0] ?? '.');

const SDK = '@unqualified-studio/critters-sdk';
const REGISTRY = 'https://npm.unqualified.uz/';

const NAME = /^[a-z][a-z0-9-]{1,29}$/;
const NAME_RULE = 'От 2 до 30 знаков: строчные латинские буквы, цифры и дефисы, первой идёт буква';

async function create(name: string | undefined, realtime: boolean) {
  if (!name && live) {
    const { select, text } = await import('@clack/prompts');
    name = await answer(text({ message: 'Имя игры', placeholder: 'find-pair', validate: (v) => (NAME.test(v ?? '') ? undefined : NAME_RULE) }));
    realtime ||= await answer(select({ showInstructions: false, message: 'Как играют?', options: [{ value: false, label: 'По ходам' }, { value: true, label: 'В реальном времени', hint: 'с физикой' }] }));
  }
  if (!name || !NAME.test(name)) die(`${name ? `Имя «${name}» не подойдёт` : 'Укажите имя игры'}. ${NAME_RULE}, например: critters new find-pair`);
  const target = resolve(name);
  if (existsSync(target) && readdirSync(target).length) die(`Папка ${name} уже есть, и в ней что-то лежит.`);
  mkdirSync(target, { recursive: true });
  const json = (file: string, value: unknown) => writeFileSync(join(target, file), `${JSON.stringify(value, null, 2)}\n`);
  for (const from of ['common', realtime ? 'realtime' : 'turns']) {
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
  say(ok(`Игра ${bold(name)} создана`), dim(`  ${target}`), !flag('no-install') && '');
  if (!flag('no-install')) {
    const code = await Bun.spawn([process.execPath, 'install'], { cwd: target, stdio: ['ignore', 'inherit', 'inherit'] }).exited;
    if (code) die(`\nЗависимости не поставились. Проверьте интернет и повторите bun install в папке ${name}.`);
  }
  say('', next(`cd ${name}`, 'перейти в папку игры'), flag('no-install') && next('bun install', 'поставить зависимости'), next('bun run dev', 'открыть симулятор'), next('critters edit', 'название, описание и картинки'),
    '', dim('  Делаете с Claude Code? Откройте его в папке игры: правила и скиллы для него уже там.'));
}

async function login() {
  const url = platformUrl();
  let token: string;
  if (process.stdin.isTTY) {
    const { password } = await import('@clack/prompts');
    token = await answer(password({ message: `Ключ автора из студии ${url}` }));
  } else token = await Bun.stdin.text();
  const key = (token ?? '').trim();
  if (!/^[\x21-\x7e]+$/.test(key)) die('Ключ пустой или скопирован не целиком.');
  const { name } = await busy('Проверяю ключ', () => whoami({ url, token: key }));
  say(ok(`Вы вошли: ${bold(name)}`), dim(`  Ключ лежит в ${remember({ url, token: key })}`), '', next('critters status', 'ваши игры'));
}

const signed = () => access() ?? die(`Сначала войдите: critters login\nКлюч выдаёт студия: откройте ${platformUrl()}, затем Профиль → Стать разработчиком и дождитесь одобрения.`);

export async function load(built: Built): Promise<GameModule> {
  const url = URL.createObjectURL(new Blob([built.server], { type: 'text/javascript' }));
  return import(url);
}

function report(results: CheckResult[], server: string): boolean {
  for (const r of results) {
    say((r.ok ? ok : r.warning ? warn : (s: string) => `${red('✗')} ${s}`)(r.title), r.detail && dim(`  ${explain(r.detail, server).replaceAll('\n', '\n  ')}`));
  }
  return results.every((r) => r.ok || r.warning);
}

async function verified(): Promise<Built> {
  readGameJson(dir);
  const built = await busy('Собираю игру', () => buildGame(dir));
  const module = await load(built).catch((err: Error) => die(`Правила не запускаются:\n${explain(String(err.stack ?? err), built.server)}`));
  if (!report(checkGame(module, built.manifest), built.server)) die('Игра не прошла проверки.');
  const size = gameBytes(built);
  if (size > GAME_BYTES) die(`Игра весит ${mb(size)}, можно до ${mb(GAME_BYTES)}. Экран: ${mb(Buffer.byteLength(built.client))}. Сожмите звуки и картинки, которые он подключает.`);
  say(ok(`Размер: ${mb(size)} из ${mb(GAME_BYTES)}`));
  const notes = await advice(dir, built);
  if (notes.length) say('', bold('Перед выпуском'), ...notes.map(warn));
  return built;
}

const mb = (n: number) => `${(Math.ceil(n / 1024 / 1024 * 10) / 10).toLocaleString('ru')} МБ`;
const kb = (n: number) => `${Math.ceil(n / 1024)} КБ`;

async function publish() {
  const to = signed();
  const { manifest, zip } = await verified();
  const { game } = await busy('Отправляю на платформу', () => upload(to, zip)).catch((err: Error) => die(`Платформа не приняла игру:\n${err.message}`));
  say('', ok(`${bold(manifest.title)} ${manifest.version} на платформе. Это черновик: его видите вы и администраторы.`));
  if (flag('submit')) return submit(to, flag('yes'), game.id, game.rev);
  say('', `  ${dim('Сыграйте в черновик в Critters на телефоне, затем:')}`, next(`critters submit ${game.id}`, 'отправить на проверку'));
}

const COMMANDS: Record<string, () => unknown> = {
  new: () => create(values[0], flag('realtime')),
  login,
  logout: () => {
    if (!forget()) return say('Ключа на этом компьютере нет.');
    say(ok('Ключ удалён с этого компьютера. Отключить его совсем можно в студии.'));
  },
  status: () => status(signed(), values[0]),
  stats: () => stats(signed(), values[0], given.days as string | undefined),
  submit: () => submit(signed(), flag('yes'), values[0]),
  withdraw: () => withdraw(signed(), values[0]),
  story: () => story(signed(), values[0]),
  hide: () => visible(signed(), false, values[0], flag('yes')),
  show: () => visible(signed(), true, values[0], flag('yes')),
  rollback: () => rollback(signed(), values, flag('yes')),
  edit: () => edit(dir, Object.fromEntries([...Object.keys(TEXTS), ...Object.keys(PLAIN), ...PICTURES].filter((k) => typeof given[k] === 'string').map((k) => [k, given[k]])) as Changes, given.lang as string | undefined),
  dev: async () => {
    readGameJson(dir);
    const asked = given.port === undefined ? null : Number(given.port);
    if (asked !== null && !(Number.isInteger(asked) && asked > 0 && asked < 65536)) die('Порт - число от 1 до 65535, например --port 4401');
    const port = await freePort(asked ?? 4400);
    if (asked !== null && port !== asked) die(`Порт ${asked} занят. Свободен ${port}: critters dev --port ${port}`);
    const { simulate } = await import('../simulator/server.ts');
    await simulate(dir, port);
  },
  check: async () => {
    await verified();
    say('', ok('Проверки пройдены.'), dim('  Экран они не открывают. Посмотрите на него сами: critters dev или critters shot'));
  },
  shot: async () => {
    readGameJson(dir);
    const { takeShots } = await import('../simulator/shots.ts');
    const out = join(dir, 'dist', 'shots');
    const { files, errors } = await busy('Снимаю экран', () => takeShots(dir, out));
    say(ok(`Снимки: ${out}`), ...files.map((f) => dim(`  ${f.slice(out.length + 1)}`)));
    if (errors.length) die(`Во время матча были ошибки:\n${errors.join('\n')}`);
  },
  pack: async () => {
    const { manifest, zip } = await verified();
    const file = join(dir, 'dist', `${manifest.id}-${manifest.version}.zip`);
    await Bun.write(file, zip);
    say('', ok(`Архив: ${file} (${kb(zip.length)})`));
  },
  demo: async () => {
    const { buildDemo } = await import('../simulator/demo-build.ts');
    const out = join(dir, 'dist', 'demo');
    const files = await buildDemo(await verified(), out);
    say('', ok(`Страница: ${out}`), dim(`  Файлы: ${files.join(', ')}`));
  },
  publish,
  mcp: async () => {
    if (!existsSync(dir)) die(`Папки ${dir} нет.`);
    if (process.stdin.isTTY) console.error('Эту команду запускает Claude. Подключите её: claude mcp add critters -- critters mcp .');
    const { serveMcp } = await import('./mcp.ts');
    serveMcp(dir);
  },
  help,
};

async function menu(): Promise<string> {
  const { select } = await import('@clack/prompts');
  const inGame = existsSync(join(dir, 'game.json')), known = !!access();
  const names = [...(inGame ? ['dev', 'check', 'shot', 'edit', 'publish'] : ['new']), ...(known ? ['status', 'stats', 'submit', 'story', 'rollback', 'hide', 'show'] : ['login']), 'help'];
  const about = new Map(GROUPS.flatMap(([, rows]) => rows.map(([k, v]) => [k.split(' ')[0]!, v] as const)));
  say(title('critters', pkg.version));
  return answer(select({ showInstructions: false, message: 'Что сделать?', maxItems: 12, options: names.map((value) => ({ value, label: value, hint: about.get(value) ?? 'все команды' })) }));
}

try {
  if (flag('help') && asked) {
    helpFor(asked);
    process.exit(0);
  }
  const command = flag('help') ? 'help' : asked ?? (live ? await menu() : 'help');
  if (!Object.hasOwn(COMMANDS, command)) die(`Нет команды ${cyan(command)}. Список: critters help`);
  const extra = values[MAX_WORDS[command] ?? 1];
  if (extra !== undefined && command !== 'help') die(`Лишнее слово: ${extra}. Как пользоваться: critters ${command} --help`);
  await COMMANDS[command]!();
} catch (err) {
  if (err instanceof Cancelled) {
    say(dim('Отменено.'));
    process.exit(1);
  }
  die((err as Error).message);
}
