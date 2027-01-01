import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import type { Built } from '@unqualified-studio/critters-sdk/build';
import type { Image } from '@unqualified-studio/critters-sdk/archive';
import { unknownFields } from '@unqualified-studio/critters-sdk/manifest';
import { type ParseError, parse } from 'jsonc-parser';

const TEMPLATES = join(import.meta.dir, '../templates');
const SHOTS = 3;

export function readGameJson(dir: string): string {
  const file = join(dir, 'game.json');
  if (!existsSync(file)) throw new Error(`В папке ${dir} нет game.json. Перейдите в папку игры или укажите её после команды.`);
  const source = readFileSync(file, 'utf8'), errors: ParseError[] = [];
  parse(source, errors, { disallowComments: true });
  if (errors.length) throw new Error(`game.json, строка ${source.slice(0, errors[0]!.offset).split('\n').length}: ошибка в записи. Проверьте запятые, кавычки и скобки рядом.`);
  return source;
}

const sources = (dir: string, folder: string): string => (existsSync(join(dir, folder)) ? readdirSync(join(dir, folder), { recursive: true, encoding: 'utf8' }) : [])
  .filter((f) => /\.[jt]sx?$/.test(f)).map((f) => readFileSync(join(dir, folder, f), 'utf8')).join('\n').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');

async function sizeOf({ type, bytes }: Image): Promise<{ width: number; height: number } | null> {
  if (type !== 'image/svg+xml') return new Bun.Image(bytes).metadata().catch(() => null);
  const head = /<svg\b[^>]*>/.exec(new TextDecoder().decode(bytes))?.[0] ?? '';
  const box = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(head);
  const [width, height] = box ? [Number(box[1]), Number(box[2])] : ['width', 'height'].map((k) => Number(new RegExp(`\\s${k}\\s*=\\s*["']([\\d.]+)`).exec(head)?.[1]));
  return width && height ? { width, height } : null;
}

export async function advice(dir: string, built: Built): Promise<string[]> {
  const list: string[] = [], { manifest: m } = built, raw = JSON.parse(readGameJson(dir));
  const unknown = unknownFields(raw);
  if (unknown.length) list.push(`В game.json есть поля, которых платформа не знает: ${unknown.join(', ')}. Проверьте, нет ли опечатки.`);
  if (/\bMath\.random\b|\bDate\.now\b|\bnew Date\b/.test(sources(dir, 'server') + sources(dir, 'shared'))) list.push('В правилах есть Math.random или время с часов. Берите ctx.random() и ctx.now: иначе после сбоя сервера матч пойдёт по-другому.');
  if (!/(?<![\w.'"`-])exit(?![\w'"`-]|\s*:)|\.exit\s*\(|\.exit\b(?=\s*\})/.test(sources(dir, 'client'))) list.push('Не нашёл кнопку выхода: экран нигде не вызывает exit().');
  const samples = await Promise.all(['turns', 'realtime'].map(async (t) => ({
    title: (await Bun.file(join(TEMPLATES, t, 'game.json')).json()).title as string, cover: await Bun.file(join(TEMPLATES, t, 'assets/cover.svg')).bytes(), icon: await Bun.file(join(TEMPLATES, t, 'assets/icon.svg')).bytes(),
  })));
  const same = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b));
  const left = [
    samples.some((s) => s.title === m.title) && 'название', samples.some((s) => same(s.cover, built.cover.bytes)) && 'обложка', samples.some((s) => same(s.icon, built.icon.bytes)) && 'значок',
  ].filter(Boolean);
  if (left.length) list.push(`Осталось от заготовки: ${left.join(', ')}.`);
  if (!m.changes) list.push('Нет changes: напишите, что нового в этой версии. У первой - «Первая версия».');
  if (!built.poster) list.push('Нет постера assets/poster 800×1000: на странице игры будет обложка.');
  if (built.shots.length < SHOTS) list.push(`Скриншотов ${built.shots.length}, нужно от ${SHOTS}. Снять их поможет critters shot.`);
  const [cover, poster, icon, ...shots] = await Promise.all([built.cover, built.poster, built.icon, ...built.shots].map((i) => i && sizeOf(i)));
  const wrong = (name: string, size: { width: number; height: number } | null | undefined, w: number, h: number) => {
    if (size && Math.abs(size.width / size.height / (w / h) - 1) > 0.02) list.push(`${name}: сейчас ${size.width}×${size.height}, нужно ${w}×${h} или крупнее с теми же пропорциями.`);
  };
  wrong('Обложка', cover, 640, 576);
  wrong('Постер', poster, 800, 1000);
  wrong('Значок', icon, 200, 200);
  if (new Set(shots.map((s) => s && `${s.width}×${s.height}`)).size > 1) list.push('Скриншоты разного размера, сделайте одинаковыми.');
  return list;
}

export function explain(text: string, server: string): string {
  const lines = server.split('\n');
  return text.replace(/\(?blob:[^\s:]+:(\d+)(?::\d+)?\)?/g, (_, n: string) => {
    const at = Number(n) - 1, head = lines.slice(0, at).findLast((l) => /^\/\/ .*\.[jt]sx?$/.test(l));
    const file = head?.replace(/^\/\/ /, '').replace(/^.*?((?:server|shared)\/)/, '$1');
    return file && lines[at]?.trim() ? `${file}: ${lines[at]!.trim().slice(0, 120)}` : 'правила';
  });
}

const isFree = (port: number) => new Promise<boolean>((done) => {
  const s = createServer().once('error', () => done(false)).listen(port, () => s.close(() => done(true)));
});

export async function freePort(from: number): Promise<number> {
  for (let port = from; port < from + 100; port++) if (await isFree(port)) return port;
  throw new Error('Нет свободного порта для симулятора.');
}
