import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { LANGS, LANG_NAMES, type Lang, type Manifest, missingTexts, parseManifest } from '@unqualified-studio/critters-sdk/manifest';
import { applyEdits, modify } from 'jsonc-parser';
import { answer, bold, cyan, dim, green, live, next, ok, red, say, title, warn, wrap } from './ui.ts';

export const TEXTS = { title: 'Название', genre: 'Жанр', about: 'Кратко', rules: 'Правила', changes: 'Что нового' } as const;
export const PLAIN = { version: 'Версия', color: 'Цвет' } as const;
const IMAGES: Record<string, string> = { cover: 'Обложка 640×576', poster: 'Постер 800×1000', icon: 'Значок 200×200', ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`shot-${n}`, `Скриншот ${n}`])) };
export const PICTURES = Object.keys(IMAGES);
const KINDS = ['.svg', '.png', '.webp', '.jpg'];
const IMAGE_BYTES = 1024 * 1024;

type Text = keyof typeof TEXTS;
export type Changes = Partial<Record<string, string>>;

function read(dir: string): string {
  const file = join(dir, 'game.json');
  if (!existsSync(file)) throw new Error(`В папке ${dir} нет game.json. Перейдите в папку игры или укажите её: critters edit папка`);
  return readFileSync(file, 'utf8');
}

function parsed(source: string): Manifest {
  const { manifest, errors } = parseManifest(JSON.parse(source));
  if (!manifest) throw new Error(errors.join('\n'));
  return manifest;
}

function put(source: string, key: string, value: string, lang: Lang): string {
  const main = key in PLAIN || lang === (JSON.parse(source).lang ?? 'ru');
  return applyEdits(source, modify(source, main ? [key] : ['i18n', lang, key], value.trim() || undefined, { formattingOptions: { insertSpaces: true, tabSize: 2 } }));
}

const pictures = (dir: string) => (existsSync(join(dir, 'assets')) ? readdirSync(join(dir, 'assets')) : []);
const pictureOf = (dir: string, name: string) => KINDS.map((k) => name + k).find((f) => pictures(dir).includes(f));

function checked(from: string): { file: string; kind: string } {
  const file = resolve(from.trim().replace(/^(['"])(.*)\1$/, '$2')), kind = extname(file).toLowerCase().replace('.jpeg', '.jpg');
  if (!existsSync(file) || !statSync(file).isFile()) throw new Error(`Файла ${file} нет.`);
  if (!KINDS.includes(kind)) throw new Error('Картинка: подойдёт svg, png, webp или jpg.');
  if (statSync(file).size > IMAGE_BYTES) throw new Error('Картинка тяжелее 1 МБ.');
  return { file, kind };
}

function place(dir: string, name: string, { file, kind }: { file: string; kind: string }) {
  const target = join(dir, 'assets', name + kind);
  mkdirSync(join(dir, 'assets'), { recursive: true });
  if (file !== target) copyFileSync(file, target);
  for (const k of KINDS) if (k !== kind) rmSync(join(dir, 'assets', name + k), { force: true });
}

const swatch = (color: string) => {
  if (!live || process.env.NO_COLOR) return color;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  return `\x1b[48;2;${r};${g};${b}m    \x1b[0m ${color}`;
};
const textOf = (m: Manifest, key: Text, lang: Lang) => (lang === m.lang ? m[key] : m.i18n[lang]?.[key]) ?? '';

function look(dir: string, m: Manifest, lang: Lang = m.lang): string {
  const missing = missingTexts(m);
  return [
    title(textOf(m, 'title', lang) || m.title, `${m.id} · ${m.version} · ${LANG_NAMES[lang]}`),
    ...(Object.keys(TEXTS) as Text[]).slice(1).map((k) => `  ${dim(TEXTS[k].padEnd(11))}${wrap(textOf(m, k, lang), 13) || red('нет')}`),
    `  ${dim('Цвет'.padEnd(11))}${swatch(m.color)}`,
    `  ${dim('Картинки'.padEnd(11))}${PICTURES.filter((n) => !/[4-6]$/.test(n) || pictureOf(dir, n)).map((n) => (pictureOf(dir, n) ? green(n) : dim(`${n} нет`))).join('  ')}`,
    missing.length > 0 && warn(`Не хватает переводов: ${missing.map((x) => x.replace('i18n.', '')).join(', ')}`),
  ].filter(Boolean).join('\n');
}

export async function edit(dir: string, changes: Changes, lang: string | undefined) {
  if (lang !== undefined && !LANGS.includes(lang as Lang)) throw new Error(`Язык: ${LANGS.join(', ')}`);
  let source = read(dir);
  const m = parsed(source), to = (lang as Lang | undefined) ?? m.lang;
  const given = Object.entries(changes) as [string, string][];
  if (!given.length) return live ? ask(dir, source, to) : say(look(dir, m, to));
  const files = given.filter(([k]) => PICTURES.includes(k)).map(([k, v]) => [k, checked(v)] as const);
  for (const [k, v] of given) if (!PICTURES.includes(k)) source = put(source, k, v, to);
  const fresh = parsed(source);
  writeFileSync(join(dir, 'game.json'), source);
  for (const [name, file] of files) place(dir, name, file);
  say(look(dir, fresh, to), '', ok('Сохранено.'), next('critters publish', 'отправить новую версию'));
}

async function ask(dir: string, first: string, start: Lang) {
  const { select, text } = await import('@clack/prompts');
  const problem = (work: () => unknown) => { try { work(); } catch (err) { return (err as Error).message; } };
  let source = first, lang = start, changed = false;
  for (;;) {
    const m = parsed(source);
    say('', look(dir, m, lang), '');
    const short = (s: string) => (s.length > 40 ? `${s.slice(0, 40)}…` : s);
    const what = await answer(select<string>({ showInstructions: false, message: 'Что изменить?', maxItems: 12, options: [
      ...Object.entries(TEXTS).map(([value, label]) => ({ value, label, hint: short(textOf(m, value as Text, lang).replaceAll('\n', ' ')) })),
      ...Object.entries(PLAIN).map(([value, label]) => ({ value, label, hint: m[value as keyof typeof PLAIN] })),
      { value: 'lang', label: 'Язык текстов', hint: LANG_NAMES[lang] },
      ...PICTURES.map((value) => ({ value, label: IMAGES[value]!, hint: pictureOf(dir, value) ?? 'нет' })),
      { value: 'done', label: 'Готово' },
    ] }));
    if (what === 'done') break;
    if (what === 'lang') {
      lang = await answer(select<Lang>({ showInstructions: false, message: 'На каком языке?', options: LANGS.map((value) => ({ value, label: LANG_NAMES[value] })) }));
      continue;
    }
    if (PICTURES.includes(what)) {
      const from = await answer(text({ message: `${IMAGES[what]}: путь к файлу`, placeholder: 'можно перетащить файл сюда', validate: (v) => problem(() => checked(v ?? '')) }));
      place(dir, what, checked(from));
    } else {
      const now = what in PLAIN ? m[what as keyof typeof PLAIN] : textOf(m, what as Text, lang);
      const value = await answer(text({ message: { ...TEXTS, ...PLAIN }[what as Text], initialValue: now, validate: (v) => problem(() => parsed(put(source, what, v ?? '', lang))) }));
      source = put(source, what, value, lang);
      writeFileSync(join(dir, 'game.json'), source);
    }
    changed = true;
  }
  if (changed) say(ok(`Сохранено в ${bold('game.json')}. Игроки увидят это в новой версии: увеличьте ${cyan('version')}.`), next('critters publish', 'отправить новую версию'));
}
