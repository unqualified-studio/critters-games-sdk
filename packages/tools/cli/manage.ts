import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Access, type Game, type Right, manage, whoami } from './account.ts';
import { agree, answer, bold, busy, cyan, day, dim, green, live, next, ok, plural, red, say, title, warn, wrap, yellow } from './ui.ts';

const ID = /^[a-z][a-z0-9-]{1,29}$/;

function here(): string | null {
  const file = join(process.cwd(), 'game.json');
  if (!existsSync(file)) return null;
  try {
    return String(JSON.parse(readFileSync(file, 'utf8')).id);
  } catch {
    return null;
  }
}

type Mine = Game & { rights: Right[] };

async function choose(to: Access, name: string | undefined): Promise<Mine> {
  const me = await busy('Смотрю ваши игры', () => whoami(to)), rights = me.rights ?? [];
  const games = me.games.map((g) => ({ ...g, rights }));
  if (!games.length) throw new Error('Игр на платформе пока нет. Загрузите первую: critters publish');
  const id = name ?? here();
  if (id) {
    const game = ID.test(id) && games.find((g) => g.id === id);
    if (!game) throw new Error(`Игры «${id}» на платформе нет. Ваши игры: ${games.map((g) => g.id).join(', ')}`);
    return game;
  }
  if (games.length === 1) return games[0]!;
  if (!live) throw new Error(`Укажите игру: ${games.map((g) => g.id).join(', ')}`);
  const { select } = await import('@clack/prompts');
  return answer(select({ showInstructions: false, message: 'Какая игра?', options: games.map((g) => ({ value: g, label: g.title, hint: g.id })) }));
}

const trusted = (g: Mine) => g.rights.includes('publish') && !(g.hidden && g.hiddenBy === 'admin') && g.review?.state !== 'returned';

function card(g: Mine, full = false): string {
  const stars = g.votes ? `★ ${g.stars.toFixed(1).replace('.', ',')} (${g.votes})` : '';
  const numbers = [stars, g.people && `${plural(g.people, 'игрок', 'игрока', 'игроков')} за месяц`].filter(Boolean).join(' · ');
  const r = g.review;
  const draft = r?.state === 'waiting' ? yellow(`на проверке с ${day(r.at)}`) : r ? red('возвращена') : dim('черновик');
  const old = full ? g.approved.filter((v) => v !== g.live) : [];
  return [
    title(g.title, g.id),
    g.live && `  ${g.hidden ? dim('○') : green('●')} ${bold(g.live)}  ${g.hidden ? dim(g.hiddenBy === 'author' ? 'скрыта вами' : 'скрыта администратором') : green('в каталоге')}${numbers && `  ${dim(numbers)}`}`,
    g.draft && `  ${dim('○')} ${bold(g.draft)}  ${draft}`,
    r?.reason && `    ${wrap(r.reason, 4)}`,
    old.length > 0 && `  ${dim(`Прежние версии: ${old.join(', ')}`)}`,
    g.draft && !r && next(`critters submit ${g.id}`, trusted(g) ? 'открыть всем игрокам' : 'отправить на проверку'),
    r?.state === 'returned' && next('critters publish', 'загрузить исправленную версию'),
    full && r?.state === 'waiting' && next(`critters withdraw ${g.id}`, 'снять с проверки'),
    full && g.rights.includes('manage') && g.live && g.hidden && g.hiddenBy === 'author' && next(`critters show ${g.id}`, 'вернуть в каталог'),
    full && g.rights.includes('manage') && old.length > 0 && next(`critters rollback ${old[0]} ${g.id}`, 'вернуться на прежнюю версию'),
  ].filter(Boolean).join('\n');
}

export async function status(to: Access, name?: string) {
  if (name) return say(card(await choose(to, name), true));
  const { name: who, games, rights = [] } = await busy('Смотрю ваши игры', () => whoami(to));
  say(dim(`${who} · ${games.length ? plural(games.length, 'игра', 'игры', 'игр') : 'игр пока нет'}`), '', games.map((g) => card({ ...g, rights })).join('\n\n') || next('critters publish', 'загрузить первую игру'));
}

export async function submit(to: Access, yes: boolean, name?: string, rev?: string) {
  const g = await choose(to, name);
  const build = rev ?? g.rev;
  if (!build) throw new Error(`У «${g.title}» нет черновика. Загрузите новую версию: critters publish`);
  if (trusted(g)) await agree(`Открыть «${g.title}» ${g.draft} всем игрокам? Если версия просит новые доступы, она уйдёт на проверку.`, yes);
  const after = await busy(trusted(g) ? 'Открываю версию' : 'Отправляю на проверку', () => manage(to, g.id, { op: 'submit', rev: build }));
  if (after?.live === g.draft && !after?.review) return say(ok(`${bold(g.title)} ${g.draft} уже в каталоге.`), next(`critters story ${g.id}`, 'рассказать друзьям в истории'));
  say(ok(`${bold(g.title)} ${g.draft} на проверке. О решении напишет бот, состояние покажет ${cyan('critters status')}.`));
}

export async function withdraw(to: Access, name?: string) {
  const g = await choose(to, name);
  await busy('Снимаю с проверки', () => manage(to, g.id, { op: 'withdraw' }));
  say(ok(`${bold(g.title)} ${g.draft ?? ''} больше не на проверке. Черновик остался.`));
}

export async function story(to: Access, name?: string) {
  const g = await choose(to, name);
  if (!g.live || g.hidden) throw new Error(`«${g.title}» сейчас не в каталоге. В историю можно добавить только открытую игру.`);
  await busy('Добавляю в историю', () => manage(to, g.id, { op: 'story' }));
  say(ok(`${bold(g.title)} ${g.live} в вашей истории. Друзья увидят её 24 часа, удалить можно в Critters.`));
}

export async function visible(to: Access, on: boolean, name: string | undefined, yes: boolean) {
  const g = await choose(to, name);
  if (!on) await agree(`Скрыть «${g.title}»? Игра пропадёт из каталога, начатые матчи доиграют.`, yes);
  await busy(on ? 'Возвращаю в каталог' : 'Скрываю', () => manage(to, g.id, { op: on ? 'show' : 'hide' }));
  say(on ? ok(`${bold(g.title)} снова в каталоге.`) : ok(`${bold(g.title)} скрыта. Вернуть: ${cyan(`critters show ${g.id}`)}`));
}

export async function rollback(to: Access, args: string[], yes: boolean) {
  const wanted = args.find((a) => /^\d+\.\d+\.\d+$/.test(a));
  const g = await choose(to, args.find((a) => a !== wanted));
  const old = g.approved.filter((v) => v !== g.live);
  if (!old.length) throw new Error(`У «${g.title}» нет другой одобренной версии.`);
  let version = wanted ?? '';
  if (!version) {
    if (!live) throw new Error(`Укажите версию: ${old.join(', ')}`);
    const { select } = await import('@clack/prompts');
    version = await answer(select({ showInstructions: false, message: `Сейчас ${g.live}. На какую версию вернуться?`, options: old.map((v) => ({ value: v, label: v })) }));
  }
  await agree(`Открыть «${g.title}» ${version} вместо ${g.live}?`, yes);
  await busy('Возвращаю версию', () => manage(to, g.id, { op: 'rollback', version }));
  say(ok(`${bold(g.title)}: открыта версия ${version}.`), g.hidden && warn('Игра всё ещё скрыта.'));
}
