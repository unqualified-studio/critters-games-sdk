import { PLAYER_COLORS } from '../critters.ts';
import type { Orientation } from '../manifest.ts';
import type { Frame, FromGame, GameFont, Haptic, ScreenPlayer, ToGame } from '../types.ts';
import { CSS } from './style.ts';

export { type Mood, PLAYER_COLORS, critterShape, critterUrl, puckShape } from '../critters.ts';
export type { Orientation } from '../manifest.ts';
export type { Frame, GameFont, Haptic, ScreenPlayer } from '../types.ts';

export type MatchMessage = { t: 'act'; a: string; p: unknown } | { t: 'input'; s: number; v: unknown[] };
export type MatchView = {
  frame(f: Frame): void;
  event(e: unknown): void;
  players(list: ScreenPlayer[]): void;
  online(on: boolean): void;
  destroy(): void;
};
export type MatchOptions = {
  /** Адрес страницы игры. */
  src: string;
  title: string;
  mode: 'turns' | 'realtime';
  hz: number;
  /** Игра на весь экран под прозрачной шапкой. */
  fullscreen?: boolean;
  /** landscape: матч лежит на боку. Если место под него вертикальное, он повернётся сам. */
  orientation?: Orientation;
  me: string;
  players: ScreenPlayer[];
  fonts?: GameFont[];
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
  const wide = o.orientation === 'landscape';
  const over = wide || o.fullscreen === true;
  const place = wide ? el('div', 'crt-turn', root) : root;
  const box = el('div', `crt-match${over ? ' crt-over' : ''}${wide ? ' crt-wide' : ''}`, place);
  const head = el('header', 'crt-head', box);
  const exit = el('button', 'crt-exit', head);
  exit.type = 'button';
  exit.ariaLabel = 'Выйти из игры';
  exit.textContent = '×';
  exit.onclick = o.onExit;
  const duel = o.players.length === 2;
  // На боку мало высоты, поэтому вся шапка в одной строке.
  const list = el('ul', duel ? 'crt-versus' : 'crt-heads', duel || wide ? head : box);
  const status = el('div', 'crt-status', duel && !wide ? box : head);
  const turnText = el('p', '', status);
  turnText.setAttribute('aria-live', 'polite');
  const clock = el('span', 'crt-timer', status);
  clock.setAttribute('role', 'timer');
  const field = el('div', 'crt-field', box);
  const iframe = el('iframe', '', field);
  iframe.title = o.title;
  iframe.setAttribute('sandbox', 'allow-scripts');
  iframe.referrerPolicy = 'no-referrer';
  const veil = el('p', 'crt-veil', field);
  veil.setAttribute('role', 'status');
  const count = el('b', 'crt-count', field);
  count.ariaHidden = 'true';

  /**
   * Телефон держат боком, а приложение осталось вертикальным: тогда поворачиваем матч сами.
   * Нажатия внутри окна игры браузер пересчитывает без нашей помощи.
   */
  const turned = wide ? new ResizeObserver(([entry]) => {
    const { width, height } = entry!.contentRect;
    const upright = height > width;
    box.style.width = upright ? `${height}px` : '';
    box.style.height = upright ? `${width}px` : '';
    box.style.rotate = upright ? '90deg' : '';
    box.style.translate = upright ? `${width}px 0` : '';
  }) : null;
  turned?.observe(place);

  let players = o.players;
  let frame: Frame | null = null;
  let online = true;
  let port: MessagePort | null = null;
  let timerAt = 0;
  let ticking = 0;
  let before: Record<string, number> = {};
  const post = (m: ToGame) => port?.postMessage(m);

  function hello(e: MessageEvent) {
    if (e.source !== iframe.contentWindow || e.data !== 'critters:hello') return;
    port?.close();
    const channel = new MessageChannel();
    port = channel.port1;
    port.onmessage = ({ data }: MessageEvent<FromGame>) => {
      if (data?.t === 'act') o.send({ t: 'act', a: data.a, p: data.p });
      else if (data?.t === 'input') o.send({ t: 'input', s: data.s, v: data.v });
      else if (data?.t === 'haptic') o.onHaptic?.(data.k);
      else if (data?.t === 'exit') o.onExit();
      else if (data?.t === 'error') o.onError?.(String(data.m));
    };
    // У окна без своего адреса нет origin, поэтому '*'. Порт достаётся только нашему iframe.
    iframe.contentWindow!.postMessage('critters:port', '*', [channel.port2]);
    post({ t: 'init', me: o.me, players, mode: o.mode, hz: o.hz, fonts: o.fonts ?? [], frame, online });
  }
  addEventListener('message', hello);
  iframe.src = o.src;

  function drawPlayers() {
    const turn = frame?.timer?.player ?? null;
    // В игре на двоих свои очки справа, а на боку слева: там поля стоят рядом, и своё ближе к началу.
    const side = wide ? -1 : 1;
    const order = duel ? players.toSorted((a, b) => side * (Number(a.id === o.me) - Number(b.id === o.me))) : players;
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
    // Пара секунд на анимацию - не время игрока. Место оставляем, чтобы строка не прыгала.
    if (over) clock.style.visibility = t && t.total <= 5_000 ? 'hidden' : '';
    if (!t) return;
    const left = t.held ? t.left : Math.max(0, t.left - (performance.now() - timerAt));
    clock.textContent = String(Math.ceil(left / 1000));
    clock.style.setProperty('--left', `${(left / t.total) * 100}%`);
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
    destroy() {
      removeEventListener('message', hello);
      clearTimeout(ticking);
      port?.close();
      turned?.disconnect();
      (wide ? place : box).remove();
    },
  };
}
