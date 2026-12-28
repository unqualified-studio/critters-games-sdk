import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Built } from '../src/build.ts';

const here = (file: string) => join(import.meta.dir, file);
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Папка со страницей, где в игру можно сыграть с роботом. Сервер ей не нужен, только раздать файлы. Возвращает их список. */
export async function buildDemo({ manifest, client, server, cover }: Built, out: string): Promise<string[]> {
  if (!manifest.robot && manifest.players.min > 1) throw new Error('Для пробы нужен робот: в неё играет один человек. Добавьте server/robot.ts и "robot": true.');
  const script = await Bun.build({ entrypoints: [here('demo.ts')], target: 'browser' });
  const image = `cover.${cover.type === 'image/svg+xml' ? 'svg' : cover.type.split('/')[1]}`;
  const values: Record<string, string> = {
    title: escape(manifest.title), about: escape(manifest.about), rules: escape(manifest.rules), version: escape(manifest.version),
    color: escape(manifest.color), cover: image, play: manifest.robot ? 'Играть с роботом' : 'Играть',
    search: escape(`Мини-игра «${manifest.title}». ${manifest.about}. Играть можно прямо на странице${manifest.robot ? ', соперник - робот' : ''}. Тёмный фон, яркие зверьки Critters.`),
    manifest: JSON.stringify(manifest).replaceAll('<', '\\u003c'),
  };
  const html = (await Bun.file(here('demo.html')).text()).replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key]!);
  const files: Record<string, string | Uint8Array | Blob> = {
    'index.html': html, 'demo.js': script.outputs[0]!, 'rules.js': server, 'game.html': client, [image]: cover.bytes,
    'fonts/LICENSE.txt': Bun.file(here('fonts/LICENSE')),
  };
  for (const f of ['look.css', 'demo.css', 'fonts/cyrillic.woff2', 'fonts/latin.woff2']) files[f] = Bun.file(here(f));
  await rm(out, { recursive: true, force: true });
  await mkdir(join(out, 'fonts'), { recursive: true });
  await Promise.all(Object.entries(files).map(([name, body]) => Bun.write(join(out, name), body as Blob)));
  return Object.keys(files);
}
