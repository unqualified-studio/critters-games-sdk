import { strFromU8, unzipSync, zipSync } from 'fflate';
import { type Manifest, parseManifest } from './manifest.ts';

/** Столько весит самый большой файл, который бот может скачать из Telegram. */
export const ARCHIVE_BYTES = 20 * 1024 * 1024;
export const GAME_BYTES = 20 * 1024 * 1024;
const IMAGE_BYTES = 1024 * 1024;
/** Скриншоты лежат в assets/shot-1, shot-2 и дальше. */
export const MAX_SHOTS = 6;

export type Image = { type: string; bytes: Uint8Array };
/** Готовая игра. В архиве всегда одни и те же места: game.json, server/index.js, client/index.html, assets/. */
export type GamePackage = { manifest: Manifest; server: string; client: string; /** Картинка карточки в каталоге. */ cover: Image; /** Картинка страницы игры. null - там покажут cover. */ poster: Image | null; icon: Image; shots: Image[] };

const TYPES: Record<string, string> = { svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg' };

export function packGame(raw: Record<string, unknown>, g: Omit<GamePackage, 'manifest' | 'shots' | 'poster'> & { shots?: Image[]; poster?: Image | null }): Uint8Array {
  const utf8 = (s: string) => new TextEncoder().encode(s);
  const ext = (i: Image) => Object.entries(TYPES).find(([, t]) => t === i.type)![0];
  // Одинаковая дата, чтобы из одного кода всегда получался один и тот же архив.
  return zipSync({
    'game.json': utf8(JSON.stringify(raw, null, 2)),
    'server/index.js': utf8(g.server),
    'client/index.html': utf8(g.client),
    [`assets/cover.${ext(g.cover)}`]: g.cover.bytes,
    ...(g.poster && { [`assets/poster.${ext(g.poster)}`]: g.poster.bytes }),
    [`assets/icon.${ext(g.icon)}`]: g.icon.bytes,
    ...Object.fromEntries((g.shots ?? []).map((s, i) => [`assets/shot-${i + 1}.${ext(s)}`, s.bytes])),
  }, { level: 9, mtime: new Date('2026-01-01T00:00:00Z') });
}

export const gameBytes = (g: Pick<GamePackage, 'server' | 'client' | 'cover' | 'poster' | 'icon' | 'shots'>) =>
  [g.server, g.client].reduce((n, s) => n + new TextEncoder().encode(s).length, 0) + [g.cover, g.poster, g.icon, ...g.shots].reduce((n, i) => n + (i?.bytes.length ?? 0), 0);

/** Имена скриншотов по порядку. Пропуски в номерах не мешают. */
export const shotNames = (files: string[]) => Array.from({ length: MAX_SHOTS }, (_, i) => `shot-${i + 1}`).filter((name) => files.some((f) => f.split('/').at(-1)!.startsWith(`${name}.`)));

/** Читает чужой архив, поэтому не верит ни размерам, ни именам. */
export function readGame(zip: Uint8Array): { game: GamePackage; errors: [] } | { game: null; errors: string[] } {
  const fail = (...errors: string[]) => ({ game: null, errors });
  if (zip.length > ARCHIVE_BYTES) return fail('Архив больше 20 МБ.');
  let files: Record<string, Uint8Array>;
  let total = 0;
  const seen = new Set<string>();
  try {
    files = unzipSync(zip, {
      filter(f) {
        if (!/^(game\.json|server\/index\.js|client\/index\.html|assets\/(cover|poster|icon|shot-[1-6])\.(svg|png|webp|jpg))$/.test(f.name)) return false;
        // Размеры в архиве пишет автор. Один файл под многими именами или размер меньше сжатого - это обман, а не игра.
        if (seen.has(f.name) || f.size > f.originalSize + 1024) throw new Error('odd');
        seen.add(f.name);
        total += Math.max(f.size, f.originalSize);
        if (total > GAME_BYTES) throw new Error('big');
        return true;
      },
    });
  } catch (err) {
    return fail((err as Error).message === 'big' ? 'Игра больше 20 МБ. Считается всё вместе: правила, экран, звуки и картинки.' : 'Это не zip-архив или он повреждён.');
  }
  const errors: string[] = [];
  const text = (name: string) => {
    const f = files[name];
    if (!f?.length) errors.push(`Нет файла ${name}. Соберите архив командой critters pack.`);
    return f ? strFromU8(f) : '';
  };
  const image = (name: string): Image => {
    const path = Object.keys(files).find((f) => f.startsWith(`assets/${name}.`));
    if (!path) errors.push(`Нет картинки assets/${name}: подойдёт svg, png, webp или jpg.`);
    else if (files[path]!.length > IMAGE_BYTES) errors.push(`${path} больше 1 МБ.`);
    return path ? { type: TYPES[path.split('.').at(-1)!]!, bytes: files[path]! } : { type: '', bytes: new Uint8Array() };
  };
  const json = text('game.json');
  let manifest: Manifest | null = null;
  if (json) {
    try {
      const parsed = parseManifest(JSON.parse(json));
      manifest = parsed.manifest;
      errors.push(...parsed.errors);
    } catch {
      errors.push('game.json: ошибка в записи, это не JSON.');
    }
  }
  const poster = Object.keys(files).some((f) => f.startsWith('assets/poster.')) ? image('poster') : null;
  const game = { server: text('server/index.js'), client: text('client/index.html'), cover: image('cover'), poster, icon: image('icon'), shots: shotNames(Object.keys(files)).map(image) };
  return errors.length || !manifest ? fail(...errors) : { game: { manifest, ...game }, errors: [] };
}
