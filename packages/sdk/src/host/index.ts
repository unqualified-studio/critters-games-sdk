import type { Access, Frame, FromGame, GameFont, Haptic, Insets, ScreenPlayer, ToGame, TopRow } from '../types.ts';
import { DEFAULT_LANG, type Lang } from '../lang.ts';
import { type Native, createDevices } from './devices.ts';
import { type Share, createShare, shareInBrowser } from './share.ts';
import { CSS } from './style.ts';
import { TEXT } from './text.ts';

export { type Mood, PLAYER_COLORS, critterShape, critterUrl, puckShape } from '../critters.ts';
export type { Native } from './devices.ts';
export { SHARE_BYTES, type Share, type ShareResult, type Shared, shareInBrowser } from './share.ts';
export type { Access, Frame, GameFont, Haptic, ScreenPlayer, TopRow } from '../types.ts';

export type MatchMessage = { t: 'act'; a: string; p: unknown } | { t: 'input'; s: number; v: unknown[] };
export type MatchView = {
  frame(f: Frame): void;
  event(e: unknown): void;
  players(list: ScreenPlayer[]): void;
  online(on: boolean): void;
  /** Сколько мс сообщение идёт до сервера и обратно. Игра покажет это сама, если захочет. */
  ping(ms: number): void;
  /** Приложение свернули, а страница об этом не узнала, как в Telegram. Микрофон и камера выключатся до возвращения. */
  active(on: boolean): void;
  destroy(): void;
};
export type MatchOptions = {
  /** Адрес страницы игры. */
  src: string;
  /** id игры. По нему помним, что игрок уже разрешил. Без него - по адресу. */
  id?: string;
  title: string;
  mode: 'turns' | 'realtime';
  hz: number;
  /** fast из game.json. */
  fast?: boolean;
  me: string;
  players: ScreenPlayer[];
  fonts?: GameFont[];
  /** Язык игрока. На нём говорят и окно матча, и сама игра. */
  lang?: Lang;
  /** access из game.json. Остального игра не получит, даже если попросит. */
  access?: readonly Access[];
  native?: Native;
  send(m: MatchMessage): void;
  onExit(): void;
  /** Таблица лучших для client.top(). */
  top?(): Promise<TopRow[]>;
  /** Как отправить или сохранить файл из игры. По умолчанию - способами браузера. */
  share?: Share;
  onHaptic?(k: Haptic): void;
  onError?(message: string): void;
};

/** Что разрешено странице игры: свой код и картинки, но не сеть и не хранилище. */
export const gameCsp = (origin: string) => [
  'sandbox allow-scripts', "default-src 'none'", "script-src 'unsafe-inline' 'wasm-unsafe-eval'", "style-src 'unsafe-inline'",
  `img-src data: blob: ${origin}`, 'font-src data:', 'media-src data: blob:', 'worker-src blob:', "form-action 'none'", "base-uri 'none'",
].join('; ');

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: Element) => {
  const e = document.createElement(tag);
  e.className = cls;
  parent?.append(e);
  return e;
};

/** Если за это время игра не отозвалась, сломалась она или сеть: выйти можно только нашей кнопкой. */
const HELLO_MS = 10_000;

/**
 * Окно игры на весь блок. Счёт, время и кнопку выхода рисует сама игра.
 * Поверх неё платформа показывает только своё: обрыв связи, отсчёт после паузы и запрос доступа.
 * Отступы от чёлки и системных кнопок берёт из --crt-top, --crt-right, --crt-bottom и --crt-left.
 * Один и тот же код работает на платформе и в симуляторе, поэтому игра выглядит там одинаково.
 */
export function mountMatch(root: HTMLElement, o: MatchOptions): MatchView {
  const lang = o.lang ?? DEFAULT_LANG;
  const t = TEXT[lang];
  if (!document.getElementById('crt-style')) {
    const style = document.createElement('style');
    style.id = 'crt-style';
    style.textContent = CSS;
    document.head.append(style);
  }
  const box = el('div', 'crt-match', root);
  const iframe = el('iframe', '', box);
  iframe.title = o.title;
  iframe.setAttribute('sandbox', 'allow-scripts');
  iframe.referrerPolicy = 'no-referrer';
  // Звук игры можно включить нажатием на платформе, а не только внутри окна.
  iframe.allow = 'autoplay *';
  const safe = el('i', 'crt-safe', box);
  const veil = el('div', 'crt-veil', box);
  const news = el('p', '', veil);
  news.setAttribute('role', 'status');
  const exit = el('button', '', veil);
  exit.type = 'button';
  exit.textContent = t.exit;
  exit.onclick = o.onExit;
  const count = el('b', 'crt-count', box);
  count.ariaHidden = 'true';

  let players = o.players;
  let frame: Frame | null = null;
  let online = true;
  let delay: number | null = null;
  let port: MessagePort | null = null;
  let silent = false;
  let best: Promise<TopRow[] | null> | null = null;
  /** Просьбы подряд ждут один ответ. */
  const top = () => (best ??= Promise.resolve(o.top?.()).then((rows) => rows ?? null, () => null).finally(() => { best = null; }));
  const post = (m: ToGame, move: Transferable[] = []) => port?.postMessage(m, move);
  const devices = createDevices({ field: box, game: o.id ?? o.src, title: o.title, lang, allowed: o.access ?? [], native: o.native, post });
  const sharing = createShare({ field: box, lang, share: o.share ?? shareInBrowser, post });

  const insets = (): Insets => {
    const { paddingTop, paddingRight, paddingBottom, paddingLeft } = getComputedStyle(safe);
    return { top: parseFloat(paddingTop), right: parseFloat(paddingRight), bottom: parseFloat(paddingBottom), left: parseFloat(paddingLeft) };
  };
  const resize = new ResizeObserver(() => post({ t: 'insets', insets: insets() }));
  resize.observe(safe, { box: 'border-box' });

  const waiting = window.setTimeout(() => {
    silent = true;
    draw();
  }, HELLO_MS);

  function hello(e: MessageEvent) {
    if (e.source !== iframe.contentWindow || e.data !== 'critters:hello') return;
    clearTimeout(waiting);
    silent = false;
    draw();
    port?.close();
    devices.reset();
    sharing.close();
    const channel = new MessageChannel();
    port = channel.port1;
    port.onmessage = ({ data }: MessageEvent<FromGame>) => {
      if (data?.t === 'act') o.send({ t: 'act', a: data.a, p: data.p });
      else if (data?.t === 'input') o.send({ t: 'input', s: data.s, v: data.v });
      else if (data?.t === 'haptic') o.onHaptic?.(data.k);
      else if (data?.t === 'exit') o.onExit();
      else if (data?.t === 'top') void top().then((rows) => post({ t: 'top', id: data.id, rows }));
      else if (data?.t === 'share') sharing.open(data);
      else if (data?.t === 'error') o.onError?.(String(data.m));
      else if (data) devices.receive(data);
    };
    // У окна без своего адреса нет origin, поэтому '*'. Порт достаётся только нашему iframe.
    iframe.contentWindow!.postMessage('critters:port', '*', [channel.port2]);
    post({ t: 'init', me: o.me, players, mode: o.mode, hz: o.hz, fonts: o.fonts ?? [], frame, online, access: o.access ?? [], insets: insets(), top: !!o.top, share: true, lang, fast: !!o.fast });
    if (delay !== null) post({ t: 'ping', ms: delay });
  }
  addEventListener('message', hello);
  iframe.src = o.src;

  function draw() {
    const away = players.filter((p) => !p.online && !p.robot && !frame?.out.includes(p.id)).map((p) => p.name);
    const text = silent ? t.slow : !online ? t.offline : frame?.paused && away.length ? t.waiting(away.join(', ')) : '';
    news.textContent = text;
    veil.hidden = !text;
    exit.hidden = !silent;
    const n = text || !frame || frame.hold <= 0 ? '' : String(Math.ceil(frame.hold / 1000));
    // Каждая цифра отсчёта влетает заново.
    if (count.textContent !== n) {
      count.textContent = n;
      count.style.animation = 'none';
      void count.offsetWidth;
      count.style.animation = '';
    }
  }

  draw();

  return {
    frame(f) {
      frame = f;
      post({ t: 'frame', f });
      draw();
    },
    event: (e) => post({ t: 'event', e }),
    players(next) {
      players = next;
      post({ t: 'players', players });
      draw();
    },
    online(on) {
      online = on;
      post({ t: 'online', on });
      draw();
    },
    ping(ms) {
      delay = Math.round(ms);
      post({ t: 'ping', ms: delay });
    },
    active: devices.active,
    destroy() {
      devices.destroy();
      sharing.close();
      removeEventListener('message', hello);
      clearTimeout(waiting);
      resize.disconnect();
      port?.close();
      box.remove();
    },
  };
}
