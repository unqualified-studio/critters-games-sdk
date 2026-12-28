import { PLAYER_COLORS } from '../critters.ts';
import type { Access, Frame, FromGame, GameFont, Haptic, ScreenPlayer, ToGame } from '../types.ts';
import { type Native, createDevices } from './devices.ts';
import { CSS } from './style.ts';

export { type Mood, PLAYER_COLORS, critterShape, critterUrl, puckShape } from '../critters.ts';
export type { Native } from './devices.ts';
export type { Access, Frame, GameFont, Haptic, ScreenPlayer } from '../types.ts';

export type MatchMessage = { t: 'act'; a: string; p: unknown } | { t: 'input'; s: number; v: unknown[] };
export type MatchView = {
  frame(f: Frame): void;
  event(e: unknown): void;
  players(list: ScreenPlayer[]): void;
  online(on: boolean): void;
  /** Приложение свернули, а страница об этом не узнала, как в Telegram. Микрофон и камера выключатся до возвращения. */
  active(on: boolean): void;
  destroy(): void;
};
export type MatchOptions = {
  /** Адрес страницы игры. */
  src: string;
  title: string;
  mode: 'turns' | 'realtime';
  hz: number;
  me: string;
  players: ScreenPlayer[];
  fonts?: GameFont[];
  /** access из game.json. Остального игра не получит, даже если попросит. */
  access?: readonly Access[];
  native?: Native;
  send(m: MatchMessage): void;
  onExit(): void;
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

/**
 * Рисует матч: шапку со счётом и таймером и окно игры под ней.
 * Один и тот же код работает на платформе и в симуляторе, поэтому игра выглядит там одинаково.
 */
export function mountMatch(root: HTMLElement, o: MatchOptions): MatchView {
  if (!document.getElementById('crt-style')) {
    const style = document.createElement('style');
    style.id = 'crt-style';
    style.textContent = CSS;
    document.head.append(style);
  }
  const box = el('div', 'crt-match', root);
  const head = el('header', 'crt-head', box);
  const exit = el('button', 'crt-exit', head);
  exit.type = 'button';
  exit.ariaLabel = 'Выйти из игры';
  exit.textContent = '×';
  exit.onclick = o.onExit;
  const duel = o.players.length === 2;
  const list = el('ul', duel ? 'crt-versus' : 'crt-heads', duel ? head : box);
  const status = el('div', 'crt-status', duel ? box : head);
  const turnText = el('p', '', status);
  turnText.setAttribute('aria-live', 'polite');
  const clock = el('span', 'crt-timer', status);
  clock.setAttribute('role', 'timer');
  const field = el('div', 'crt-field', box);
  const iframe = el('iframe', '', field);
  iframe.title = o.title;
  iframe.setAttribute('sandbox', 'allow-scripts');
  iframe.referrerPolicy = 'no-referrer';
  // Звук игры можно включить нажатием на платформе, а не только внутри окна.
  iframe.allow = 'autoplay *';
  const veil = el('p', 'crt-veil', field);
  veil.setAttribute('role', 'status');
  const count = el('b', 'crt-count', field);
  count.ariaHidden = 'true';

  let players = o.players;
  let frame: Frame | null = null;
  let online = true;
  let port: MessagePort | null = null;
  let timerAt = 0;
  let ticking = 0;
  let before: Record<string, number> = {};
  const post = (m: ToGame, move: Transferable[] = []) => port?.postMessage(m, move);
  const devices = createDevices({ field, title: o.title, allowed: o.access ?? [], native: o.native, post });

  function hello(e: MessageEvent) {
    if (e.source !== iframe.contentWindow || e.data !== 'critters:hello') return;
    port?.close();
    devices.reset();
    const channel = new MessageChannel();
    port = channel.port1;
    port.onmessage = ({ data }: MessageEvent<FromGame>) => {
      if (data?.t === 'act') o.send({ t: 'act', a: data.a, p: data.p });
      else if (data?.t === 'input') o.send({ t: 'input', s: data.s, v: data.v });
      else if (data?.t === 'haptic') o.onHaptic?.(data.k);
      else if (data?.t === 'exit') o.onExit();
      else if (data?.t === 'error') o.onError?.(String(data.m));
      else if (data) devices.receive(data);
    };
    // У окна без своего адреса нет origin, поэтому '*'. Порт достаётся только нашему iframe.
    iframe.contentWindow!.postMessage('critters:port', '*', [channel.port2]);
    post({ t: 'init', me: o.me, players, mode: o.mode, hz: o.hz, fonts: o.fonts ?? [], frame, online, access: o.access ?? [] });
  }
  addEventListener('message', hello);
  iframe.src = o.src;

  function drawPlayers() {
    const turn = frame?.timer?.player ?? null;
    // В игре на двоих свои очки всегда справа.
    const order = duel ? players.toSorted((a, b) => Number(a.id === o.me) - Number(b.id === o.me)) : players;
    list.replaceChildren(...order.map((p) => {
      const li = el('li', [p.online ? '' : 'away', frame?.out.includes(p.id) ? 'out' : '', turn === p.id ? 'turn' : ''].join(' '));
      li.style.setProperty('--c', PLAYER_COLORS[p.color] ?? '#fff');
      const img = el('img', p.avatar.startsWith('data:') ? '' : 'photo', li);
      img.src = p.avatar;
      img.alt = '';
      el('span', 'crt-name', li).textContent = p.name;
      const score = frame?.scores[p.id] ?? 0;
      el('b', score === (before[p.id] ?? score) ? '' : 'new', li).textContent = String(score);
      return li;
    }));
    before = { ...frame?.scores };
    turnText.textContent = !turn ? '' : turn === o.me ? 'Ваш ход' : `Ходит ${players.find((p) => p.id === turn)?.name ?? 'соперник'}`;
  }

  function drawStatus() {
    const away = players.filter((p) => !p.online && !p.robot && !frame?.out.includes(p.id)).map((p) => p.name);
    const text = !online ? 'Нет связи. Переподключаемся…' : frame?.paused && away.length ? `Ждём: ${away.join(', ')}` : '';
    veil.textContent = text;
    veil.hidden = !text;
    const n = text || !frame || frame.hold <= 0 ? '' : String(Math.ceil(frame.hold / 1000));
    // Каждая цифра отсчёта влетает заново.
    if (count.textContent !== n) {
      count.textContent = n;
      count.style.animation = 'none';
      void count.offsetWidth;
      count.style.animation = '';
    };
  }

  function drawTimer() {
    clearTimeout(ticking);
    const t = frame?.timer;
    status.classList.toggle('empty', !t && o.mode === 'realtime');
    clock.hidden = !t;
    if (!t) return;
    const left = t.held ? t.left : Math.max(0, t.left - (performance.now() - timerAt));
    clock.textContent = String(Math.ceil(left / 1000));
    clock.classList.toggle('low', !t.held && left <= Math.min(10_000, t.total / 3));
    if (!t.held && left > 0) ticking = window.setTimeout(drawTimer, left % 1000 + 5);
  }

  let shown = '';
  const refresh = () => {
    // Кадры realtime идут 30 раз в секунду, а шапка меняется редко.
    const key = JSON.stringify([players, frame?.scores, frame?.out, frame?.timer?.player]);
    if (key !== shown) {
      shown = key;
      drawPlayers();
    }
    drawStatus();
  };
  refresh();
  drawTimer();

  return {
    frame(f) {
      frame = f;
      timerAt = performance.now();
      post({ t: 'frame', f });
      refresh();
      drawTimer();
    },
    event: (e) => post({ t: 'event', e }),
    players(next) {
      players = next;
      post({ t: 'players', players });
      refresh();
    },
    online(on) {
      online = on;
      post({ t: 'online', on });
      refresh();
    },
    active: devices.active,
    destroy() {
      devices.destroy();
      removeEventListener('message', hello);
      clearTimeout(ticking);
      port?.close();
      box.remove();
    },
  };
}
