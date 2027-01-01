import { styleText } from 'node:util';

type Style = Parameters<typeof styleText>[0];
const paint = (style: Style) => (text: string) => styleText(style, text);
export const bold = paint('bold'), dim = paint('dim'), lime = paint('greenBright'), green = paint('green'), yellow = paint('yellow'), red = paint('red'), cyan = paint('cyan');

export const live = !!(process.stdin.isTTY && process.stdout.isTTY && !process.env.CI);
export class Cancelled extends Error {}

export const pad = (text: string, width: number) => text + ' '.repeat(Math.max(0, width - Bun.stringWidth(text)));
export const say = (...lines: (string | false | null | undefined)[]) => console.log(lines.filter((l) => typeof l === 'string').join('\n'));
export const title = (text: string, note = '') => `${lime('◆')} ${bold(text)}${note && `  ${dim(note)}`}`;
export const next = (command: string, why: string) => `  ${lime('→')} ${cyan(command)}  ${dim(why)}`;
export const ok = (text: string) => `${green('✓')} ${text}`;
export const warn = (text: string) => `${yellow('!')} ${text}`;
export const fail = (text: string) => styleText('red', '✗', { stream: process.stderr }) + ` ${text}`;

export function table(rows: [string, string][], gap = 2): string {
  const width = Math.max(...rows.map(([k]) => Bun.stringWidth(k)));
  return rows.map(([k, v]) => `  ${cyan(pad(k, width + gap))}${v}`).join('\n');
}

export function wrap(text: string, indent: number): string {
  const width = Math.max(30, Math.min(process.stdout.columns || 90, 90) - indent), lines: string[] = [];
  for (const part of text.split('\n')) {
    let line = '';
    for (const word of part.split(' ')) {
      if (line && Bun.stringWidth(`${line} ${word}`) > width) { lines.push(line); line = word; } else line = line ? `${line} ${word}` : word;
    }
    lines.push(line);
  }
  return lines.join(`\n${' '.repeat(indent)}`);
}

export function plural(n: number, one: string, few: string, many: string): string {
  const d = n % 10, h = n % 100;
  return `${n} ${d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many}`;
}

export const day = (ms: number) => new Date(ms).toLocaleDateString('ru', { day: 'numeric', month: 'long' });

export async function busy<T>(text: string, work: () => Promise<T>): Promise<T> {
  if (!live) return work();
  const { spinner } = await import('@clack/prompts');
  const s = spinner({ withGuide: false });
  s.start(text);
  try {
    const done = await work();
    s.clear();
    return done;
  } catch (err) {
    s.clear();
    throw err;
  }
}

export async function answer<T>(asked: Promise<T>): Promise<Exclude<T, symbol>> {
  const value = await asked;
  if (typeof value === 'symbol') throw new Cancelled();
  return value as Exclude<T, symbol>;
}

export async function agree(message: string, yes: boolean): Promise<void> {
  if (yes) return;
  if (!live) throw new Error(`${message} Чтобы подтвердить без вопроса, добавьте --yes.`);
  const { confirm } = await import('@clack/prompts');
  if (!(await answer(confirm({ message, active: 'Да', inactive: 'Нет', initialValue: false })))) throw new Cancelled();
}
