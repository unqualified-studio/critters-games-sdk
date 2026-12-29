import type { FromGame, ToGame } from '../types.ts';

/** Больше Telegram от бота не примет, оставляем запас. */
export const SHARE_BYTES = 45 * 1024 * 1024;
const TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'video/mp4': 'mp4', 'video/webm': 'webm' };

export type Shared = { file: File; text: string };
/** done - файл сохранён или ушёл. note - что показать игроку, можно пусто. */
export type ShareResult = { done: boolean; note: string };
/** send - выбрать, кому отправить, save - оставить себе. say показывает ход дела. */
export type Share = (what: Shared, how: 'send' | 'save', say: (text: string) => void) => Promise<ShareResult>;

/** Обычный браузер: системное меню «Поделиться», а где его нет, файл скачивается. */
export const shareInBrowser: Share = async ({ file, text }, how) => {
  if (how === 'send') {
    const data = { files: [file], text };
    try {
      if (navigator.canShare?.(data)) {
        await navigator.share(data);
        return { done: true, note: 'Отправлено' };
      }
    } catch (err) {
      // Человек сам закрыл меню.
      if ((err as Error).name === 'AbortError') return { done: false, note: '' };
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  return { done: true, note: 'Файл в загрузках' };
};

type Options = { field: HTMLElement; share: Share; post(m: ToGame): void };

/**
 * Карточка с тем, чем игра предлагает поделиться. Игра только отдаёт файл: что с ним делать, решает игрок,
 * и нажатие приходится на страницу платформы, иначе браузер не откроет меню «Поделиться».
 */
export function createShare({ field, share, post }: Options) {
  let shown: { id: number; close(): void } | null = null;

  /** Тип берём из своего списка: файл из игры не должен открыться у нас как страница. */
  function fileOf(m: FromGame & { t: 'share' }): File | null {
    const type = m.file instanceof Blob ? m.file.type.split(';')[0]!.trim() : '';
    const ext = TYPES[type];
    if (!ext || !m.file.size || m.file.size > SHARE_BYTES) return null;
    const name = String(m.name ?? '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'critters';
    return new File([m.file], `${name}.${ext}`, { type });
  }

  function open(m: FromGame & { t: 'share' }) {
    const file = shown ? null : fileOf(m);
    if (!file) return post({ t: 'shared', id: m.id, done: false });
    const video = file.type.startsWith('video/');
    const text = String(m.text ?? '').slice(0, 300);
    const url = URL.createObjectURL(file);
    const box = document.createElement('div');
    box.className = 'crt-ask crt-share';
    box.role = 'dialog';
    box.ariaLabel = video ? 'Видео готово' : 'Картинка готова';
    box.tabIndex = -1;
    const add = <K extends keyof HTMLElementTagNameMap>(tag: K, content = '') => {
      const e = document.createElement(tag);
      e.textContent = content;
      box.append(e);
      return e;
    };
    add('h2', box.ariaLabel);
    if (video) Object.assign(add('video'), { src: url, controls: true, playsInline: true, preload: 'auto' });
    else Object.assign(add('img'), { src: url, alt: '' });
    const note = add('p');
    note.role = 'status';
    let done = false;
    const buttons: HTMLButtonElement[] = [];
    const run = async (how: 'send' | 'save') => {
      for (const b of buttons) b.disabled = true;
      const say = (t: string) => { note.textContent = t; };
      const r = await share({ file, text }, how, say).catch(() => ({ done: false, note: 'Не получилось. Попробуйте ещё раз' }));
      done ||= r.done;
      say(r.note);
      for (const b of buttons) b.disabled = false;
    };
    const button = (label: string, act: () => void) => {
      const b = add('button', label);
      b.type = 'button';
      b.onclick = act;
      return b;
    };
    buttons.push(button('Поделиться', () => void run('send')), button('Сохранить', () => void run('save')));
    buttons[0]!.className = 'yes';
    const close = () => {
      shown = null;
      box.remove();
      URL.revokeObjectURL(url);
      post({ t: 'shared', id: m.id, done });
    };
    button('Закрыть', close);
    shown = { id: m.id, close };
    field.append(box);
    box.focus({ preventScroll: true });
  }

  return {
    open: (m: FromGame & { t: 'share' }) => { if (Number.isSafeInteger(m.id)) open(m); },
    close: () => shown?.close(),
  };
}
