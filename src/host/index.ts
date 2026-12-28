import { PLAYER_COLORS } from '../critters.ts';
import type { Frame, FromGame, GameFont, Haptic, ScreenPlayer, ToGame } from '../types.ts';
import { CSS } from './style.ts';

export { type Mood, PLAYER_COLORS, critterShape, critterUrl } from '../critters.ts';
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
  const box = el('div', 'crt-match', root);
  const head = el('header', 'crt-head', box);
  const exit = el('button', 'crt-exit', head);
  exit.type = 'button';
  exit.ariaLabel = 'Выйти из игры';
  exit.textContent = '×';
  exit.onclick = o.onExit;
  const list = el('ul', 'crt-players', head);
  const bar = el('div', 'crt-timer', box);
  const fill = el('i', '', bar);
  const field = el('div', 'crt-field', box);
  const iframe = el('iframe', '', field);
  iframe.title = o.title;
  iframe.setAttribute('sandbox', 'allow-scripts');
  iframe.referrerPolicy = 'no-referrer';
  const veil = el('p', 'crt-veil', field);
  veil.setAttribute('role', 'status');

  let players = o.players;
  let frame: Frame | null = null;
  let online = true;
  let port: MessagePort | null = null;
  let timerAt = 0;
  let raf = 0;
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
    list.replaceChildren(...players.map((p) => {
      const li = el('li', [p.online ? '' : 'away', frame?.out.includes(p.id) ? 'out' : '', turn === p.id ? 'turn' : ''].join(' '));
      li.style.setProperty('--c', PLAYER_COLORS[p.color] ?? '#fff');
      const img = el('img', '', li);
      img.src = p.avatar;
      img.alt = '';
      el('span', 'crt-name', li).textContent = p.id === o.me ? 'Вы' : p.name;
      if (frame) el('b', '', li).textContent = String(frame.scores[p.id] ?? 0);
      return li;
    }));
  }

  function drawStatus() {
    const away = players.filter((p) => !p.online && !p.robot && !frame?.out.includes(p.id)).map((p) => p.name);
    const text = !online ? 'Нет связи. Переподключаемся…' : frame?.paused && away.length ? `Ждём: ${away.join(', ')}` : frame && frame.hold > 0 ? 'Приготовьтесь…' : '';
    veil.textContent = text;
    veil.hidden = !text;
  }

  function drawTimer() {
    cancelAnimationFrame(raf);
    const t = frame?.timer;
    bar.style.visibility = t ? 'visible' : 'hidden';
    if (!t) return;
    const left = t.held ? t.left : Math.max(0, t.left - (performance.now() - timerAt));
    fill.style.transform = `scaleX(${left / t.total})`;
    bar.classList.toggle('low', !t.held && left < Math.min(5000, t.total / 3));
    if (!t.held && left > 0) raf = requestAnimationFrame(drawTimer);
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
      cancelAnimationFrame(raf);
      port?.close();
      box.remove();
    },
  };
}
