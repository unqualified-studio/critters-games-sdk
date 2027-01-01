import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { LANGS } from '@unqualified-studio/critters-sdk/manifest';
import { freePort } from '../cli/project.ts';
import { simulate } from './server.ts';

const SIZES = { 320: 568, 390: 844 } as const;
const MOMENTS = 3;
const SKIPS = 6;
const LOOK_MS = 1500;

export async function takeShots(dir: string, out: string): Promise<{ files: string[]; errors: string[] }> {
  const sim = await simulate(dir, await freePort(4400), { quiet: true });
  const errors = new Set<string>(), files: string[] = [];
  const { lang: main, robot } = sim.manifest;
  const views = new Map<number, Bun.WebView>();
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const shot = async (width: 320 | 390, lang: string, moment: number) => {
    let view = views.get(width);
    if (!view) {
      view = new Bun.WebView({
        width, height: SIZES[width], ...(process.platform !== 'darwin' && { backend: { type: 'chrome', url: false } }),
        console: (type, ...args) => { if (type === 'error') errors.add(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')); },
      });
      views.set(width, view);
    }
    await view.navigate(`${sim.url}/?bare=1&size=${width}&lang=${lang}${robot ? '&players=solo' : ''}`);
    await Bun.sleep(LOOK_MS);
    const file = join(out, `${width}-${lang}-${moment}.png`);
    await Bun.write(file, await view.screenshot());
    files.push(file);
  };
  try {
    for (let moment = 1; moment <= MOMENTS; moment++) {
      if (moment > 1) await sim.forward(SKIPS);
      if (moment === 2) for (const width of [320, 390] as const) for (const lang of LANGS) await shot(width, lang, moment);
      else await shot(390, main, moment);
    }
  } catch (err) {
    if (files.length || process.platform === 'darwin') throw err;
    throw new Error(`Для снимков нужен Chrome или Chromium. Если он стоит в необычном месте, укажите путь в BUN_CHROME_PATH.\n${(err as Error).message}`);
  } finally {
    for (const v of views.values()) v.close();
    sim.stop();
  }
  return { files, errors: [...errors, ...sim.problems()].map((e) => (e === 'Script error.' ? 'Экран игры упал. Место ошибки покажет critters dev, открытый в Chrome.' : e)) };
}
