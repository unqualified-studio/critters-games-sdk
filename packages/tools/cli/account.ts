import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const PLATFORM = 'https://critters.neowise.uz';
export type Access = { url: string; token: string };
export type Game = {
  id: string; title: string; live: string | null; draft: string | null; rev: string | null;
  review: { state: 'waiting' | 'returned'; at: number; reason: string } | null; hidden: boolean; hiddenBy: 'author' | 'admin' | null;
  people: number; stars: number; votes: number; approved: string[];
};
export type Right = 'publish' | 'tell' | 'manage' | 'more';
export type Author = { name: string; rights?: Right[]; games: Game[] };
export type Action = { op: 'submit'; rev: string } | { op: 'rollback'; version: string } | { op: 'withdraw' | 'hide' | 'show' | 'story' };

export type Fault = { version: string; text: string; fatal: boolean; n: number; at: number };
export type GameStats = {
  id: string; title: string; players: number; starts: number; finished: number; quits: number; solo: number; rematches: number; avgMs: number | null; ping: number | null;
  custom: { title: string; type: 'sum' | 'avg' | 'share'; unit: string; value: number | null }[];
  daily: { day: string; players: number; starts: number; finished: number }[];
  before: { players: number; starts: number; finished: number };
  stars: number | null; votes: number[];
  comments: { n: number; last: { user: { name: string }; text: string; at: number }[] };
  faults: Fault[];
};
export type Stats = { days: number; games: GameStats[] };

const file = () => join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'critters', 'access.json');

export function platformUrl(raw = process.env.CRITTERS_URL || PLATFORM): string {
  const url = URL.canParse(raw) ? new URL(raw) : null;
  const local = url && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (!url || (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))) throw new Error(`Адрес платформы должен начинаться с https: ${raw}`);
  return url.href.replace(/\/+$/, '');
}

function saved(): Access | null {
  if (!existsSync(file())) return null;
  try {
    const { url, token } = JSON.parse(readFileSync(file(), 'utf8'));
    return typeof url === 'string' && typeof token === 'string' ? { url, token } : null;
  } catch {
    return null;
  }
}

export function access(): Access | null {
  const url = platformUrl();
  const token = process.env.CRITTERS_TOKEN?.trim();
  if (token) return { url, token };
  const known = saved();
  return known?.url === url ? known : null;
}

export function remember(a: Access): string {
  mkdirSync(dirname(file()), { recursive: true, mode: 0o700 });
  writeFileSync(file(), `${JSON.stringify(a)}\n`, { mode: 0o600 });
  chmodSync(file(), 0o600);
  return file();
}

export function forget(): boolean {
  const known = existsSync(file());
  rmSync(file(), { force: true });
  return known;
}

async function ask(a: Access, path: string, init: RequestInit = {}): Promise<unknown> {
  const res = await fetch(`${a.url}${path}`, {
    ...init, redirect: 'error', headers: { ...init.headers as Record<string, string>, authorization: `Bearer ${a.token}` },
  }).catch((err: Error) => { throw new Error(`Платформа ${a.url} не отвечает: ${err.message}`); });
  const body = await res.json().catch(() => null) as { errors?: string[] } | null;
  if (res.ok) return body;
  throw new Error(body?.errors?.join('\n') ?? (res.status === 403 ? 'Платформа не приняла ключ. Получите новый в студии и выполните critters login.' : `Платформа ответила ${res.status}.`));
}

export const whoami = (a: Access) => ask(a, '/api/author') as Promise<Author>;
export const statistics = (a: Access, days: number) => ask(a, `/api/author/stats?days=${days}`) as Promise<Stats>;
export const upload = (a: Access, zip: Uint8Array) =>
  ask(a, '/api/games', { method: 'POST', body: new Blob([zip as Uint8Array<ArrayBuffer>]), headers: { 'content-type': 'application/zip' } }) as Promise<{ game: { id: string; rev: string } }>;
export const manage = async (a: Access, game: string, action: Action) => (await ask(a, `/api/author/games/${game}`, { method: 'POST', body: JSON.stringify(action), headers: { 'content-type': 'application/json' } }) as { game: Game | null }).game;
