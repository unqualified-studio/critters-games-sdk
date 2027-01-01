import type { Lang } from '../lang.ts';
import type { FromGame, ToGame } from '../types.ts';
import { TEXT } from './text.ts';

/** Больше Telegram от бота не примет, оставляем запас. */
export const SHARE_BYTES = 45 * 1024 * 1024;
const TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'video/mp4': 'mp4', 'video/webm': 'webm' };

export type Shared = { file: File; text: string; /** На каком языке отвечать игроку. */ lang: Lang };
/** done - файл сохранён или ушёл. note - что показать игроку, можно пусто. */
export type ShareResult = { done: boolean; note: string };
/** send - выбрать, кому отправить, save - оставить себе. say показывает ход дела. */
export type Share = (what: Shared, how: 'send' | 'save', say: (text: string) => void) => Promise<ShareResult>;

/** Обычный браузер: системное меню «Поделиться», а где его нет, файл скачивается. */
export const shareInBrowser: Share = async ({ file, text, lang }, how) => {
  if (how === 'send') {
    const data = { files: [file], text };
    try {
      if (navigator.canShare?.(data)) {
        await navigator.share(data);
        return { done: true, note: TEXT[lang].sent };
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
  return { done: true, note: TEXT[lang].saved };
};

/** Свой плеер: кнопки браузера закрывают половину ролика и в каждом телефоне выглядят по-своему. */
function player(url: string, lang: Lang): HTMLElement {
  const t = TEXT[lang];
  const root = document.createElement('div');
  root.className = 'crt-player';
  root.innerHTML = `<video playsinline preload="auto"></video>
    <button type="button" class="crt-play"><svg viewBox="0 0 48 48" aria-hidden="true"><path class="go" d="M17 11.500v25L37 24Z"/><path class="stop" d="M17 12v24M31 12v24"/></svg></button>
    <input type="range" min="0" max="1000" value="0" aria-label="${t.seek}"><span></span>`;
  const [video, play, line, time] = [...root.children] as [HTMLVideoElement, HTMLButtonElement, HTMLInputElement, HTMLElement];
  video.src = url;
  // Телефон пишет ролик на ходу и длину в нём не указывает. Чтобы узнать её, браузеру нужно дойти до конца.
  let measuring = false, wasPlaying = false;
  const length = () => (Number.isFinite(video.duration) ? video.duration : 0);
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const draw = () => {
    if (measuring) return;
    const all = length(), at = all ? Math.min(1, video.currentTime / all) : 0;
    line.value = String(at * 1000);
    line.style.setProperty('--at', `${at * 100}%`);
    time.textContent = `${mmss(video.currentTime)} / ${mmss(all)}`;
    root.classList.toggle('on', !video.paused);
    play.ariaLabel = video.paused ? t.play : t.pause;
  };
  const measured = () => {
    if (!measuring || !length()) return;
    measuring = false;
    video.currentTime = 0.01;
    draw();
  };
  video.onloadedmetadata = () => {
    if (length()) {
      // iPhone не рисует первый кадр, пока ролик не тронули.
      video.currentTime = 0.01;
      return;
    }
    measuring = true;
    video.currentTime = 1e6;
  };
  video.ondurationchange = video.onseeked = () => { measured(); draw(); };
  video.ontimeupdate = video.onplay = video.onpause = video.onended = draw;
  const frame = () => {
    if (!root.isConnected) return video.pause();
    draw();
    if (!video.paused) requestAnimationFrame(frame);
  };
  play.onclick = () => {
    if (video.paused) void video.play().then(frame, () => {});
    else video.pause();
  };
  line.onpointerdown = () => {
    wasPlaying = !video.paused;
    video.pause();
  };
  line.oninput = () => { video.currentTime = (Number(line.value) / 1000) * length(); };
  line.onpointerup = line.onpointercancel = () => {
    if (wasPlaying) void video.play().then(frame, () => {});
    wasPlaying = false;
  };
  draw();
  return root;
}

type Options = { field: HTMLElement; lang: Lang; share: Share; post(m: ToGame): void };

/**
 * Карточка с тем, чем игра предлагает поделиться. Игра только отдаёт файл: что с ним делать, решает игрок,
 * и нажатие приходится на страницу платформы, иначе браузер не откроет меню «Поделиться».
 */
export function createShare({ field, lang, share, post }: Options) {
  const t = TEXT[lang];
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
    box.ariaLabel = video ? t.videoReady : t.pictureReady;
    box.tabIndex = -1;
    const add = <K extends keyof HTMLElementTagNameMap>(tag: K, content = '') => {
      const e = document.createElement(tag);
      e.textContent = content;
      box.append(e);
      return e;
    };
    add('h2', box.ariaLabel);
    if (video) box.append(player(url, lang));
    else Object.assign(add('img'), { src: url, alt: '' });
    const note = add('p');
    note.role = 'status';
    let done = false;
    const buttons: HTMLButtonElement[] = [];
    const run = async (how: 'send' | 'save') => {
      for (const b of buttons) b.disabled = true;
      const say = (s: string) => { note.textContent = s; };
      const r = await share({ file, text, lang }, how, say).catch(() => ({ done: false, note: t.failed }));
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
    buttons.push(button(t.share, () => void run('send')), button(t.save, () => void run('save')));
    buttons[0]!.className = 'yes';
    const close = () => {
      shown = null;
      box.remove();
      URL.revokeObjectURL(url);
      post({ t: 'shared', id: m.id, done });
    };
    button(t.close, close);
    shown = { id: m.id, close };
    field.append(box);
    box.focus({ preventScroll: true });
  }

  return {
    open: (m: FromGame & { t: 'share' }) => { if (Number.isSafeInteger(m.id)) open(m); },
    close: () => shown?.close(),
  };
}
