import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { type GamePackage, type Image, packGame, shotNames } from './archive.ts';
import { parseManifest } from './manifest.ts';

export type Built = GamePackage & { zip: Uint8Array };

/** Собирает папку игры в архив. Ошибки в коде игры бросает понятным текстом. */
export async function buildGame(dir: string, { minify = true } = {}): Promise<Built> {
  const at = (p: string) => resolve(dir, p);
  const need = (...paths: string[]) => {
    const found = paths.find((p) => existsSync(at(p)));
    if (!found) throw new Error(`Нет файла ${paths.join(' или ')}`);
    return at(found);
  };
  let raw: Record<string, unknown>;
  try {
    raw = await Bun.file(need('game.json')).json();
  } catch (err) {
    throw new Error(`game.json: ${(err as Error).message}`);
  }
  const { manifest, errors } = parseManifest(raw);
  if (!manifest) throw new Error(errors.join('\n'));

  const rulesFile = need('server/index.ts', 'server/index.js');
  const robotFile = ['server/robot.ts', 'server/robot.js'].map(at).find((p) => existsSync(p));
  if (manifest.robot && !robotFile) throw new Error('В game.json указан robot: true, но нет файла server/robot.ts');
  const screen = need('client/index.tsx', 'client/index.ts', 'client/index.js');

  const tmp = mkdtempSync(join(tmpdir(), 'critters-'));
  try {
    const entry = join(tmp, 'server.ts');
    await Bun.write(entry, `export { default as game } from ${JSON.stringify(rulesFile)};\n`
      + (robotFile ? `export { default as robot } from ${JSON.stringify(robotFile)};\n` : 'export const robot = null;\n'));
    const [server, client] = await Promise.all([
      bundle({ entrypoints: [entry], target: 'browser', format: 'esm', minify: false }, 'Правила', dir),
      bundle({
        entrypoints: [screen], target: 'browser', format: 'esm', minify, define: { 'process.env.NODE_ENV': '"production"' },
        loader: { '.svg': 'dataurl', '.png': 'dataurl', '.webp': 'dataurl', '.jpg': 'dataurl', '.mp3': 'dataurl', '.ogg': 'dataurl', '.woff2': 'dataurl' },
      }, 'Экран', dir),
    ]);
    const pictures = existsSync(at('assets')) ? readdirSync(at('assets')) : [];
    const game = {
      server: server.js,
      client: page(manifest.title, client.js, client.css),
      cover: await image(at('assets'), 'cover'),
      poster: pictures.some((f) => f.startsWith('poster.')) ? await image(at('assets'), 'poster') : null,
      icon: await image(at('assets'), 'icon'),
      shots: await Promise.all(shotNames(pictures).map((name) => image(at('assets'), name))),
    };
    return { manifest, ...game, zip: packGame(raw, game) };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

async function bundle(config: Bun.BuildConfig, what: 'Правила' | 'Экран', dir: string): Promise<{ js: string; css: string }> {
  const out = await Bun.build({ ...config, throw: false });
  if (!out.success) {
    const where = (p: (typeof out.logs)[number]['position']) => (p?.file ? `${relative(dir, p.file)}:${p.line}:${p.column}: ` : '');
    throw new Error(`${what} не ${what === 'Экран' ? 'собирается' : 'собираются'}:\n${out.logs.map((l) => where(l.position) + l.message).join('\n')}`);
  }
  const of = async (ext: string) => (await Promise.all(out.outputs.filter((o) => o.path.endsWith(ext)).map((o) => o.text()))).join('\n');
  const js = await of('.js');
  if (what === 'Правила') {
    // На платформе у правил нет ни файлов, ни сети: лучше узнать об этом сразу.
    const extra = new Bun.Transpiler({ loader: 'js' }).scanImports(js).map((i) => i.path);
    if (extra.length) throw new Error(`Правила не могут использовать: ${[...new Set(extra)].join(', ')}`);
  }
  return { js, css: await of('.css') };
}

const page = (title: string, js: string, css: string) => `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<title>${title.replace(/[&<]/g, (c) => (c === '&' ? '&amp;' : '&lt;'))}</title>
<style>${css.replaceAll('</style', '<\\/style')}</style>
</head>
<body>
<div id="root"></div>
<script type="module">${js.replaceAll('</script', '<\\/script').replaceAll('<!--', '<\\!--')}</script>
</body>
</html>
`;

async function image(dir: string, name: string): Promise<Image> {
  for (const ext of ['svg', 'png', 'webp', 'jpg']) {
    const f = Bun.file(join(dir, `${name}.${ext}`));
    if (await f.exists()) return { type: ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' ? 'image/jpeg' : `image/${ext}`, bytes: await f.bytes() };
  }
  throw new Error(`Нет картинки assets/${name}: подойдёт svg, png, webp или jpg`);
}
