import { type ReactNode, useEffect, useReducer, useRef, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { PLAYER_COLORS } from '../critters.ts';
import type { Frame, ScreenPlayer } from '../types.ts';
import { type GameClient, connect } from './index.ts';

let client: GameClient;
let version = 0;
const subscribe = (fn: () => void) => client.onChange(fn);

/** Запускает игру: ждёт платформу и первый кадр, потом рисует экран. */
export async function startGame(screen: ReactNode): Promise<void> {
  client = await connect();
  client.onChange(() => version++);
  if (!client.frame) await new Promise<void>((r) => { const off = client.onFrame(() => { off(); r(); }); });
  createRoot(document.getElementById('root')!).render(screen);
}

/** Всё, что нужно экрану. V - то, что вернула view() в правилах. */
export function useGame<V>() {
  useSyncExternalStore(subscribe, () => version);
  const { me, players, online, frame } = client;
  const f = frame as Frame<V>;
  return {
    client, me, players, online, lang: client.lang,
    view: f.v, scores: f.scores, timer: f.timer, paused: f.paused, out: f.out,
    act: client.act, haptic: client.haptic, exit: client.exit,
    player: (id: string) => players.find((p) => p.id === id),
  };
}

/** Сколько секунд осталось на таймере матча. null - таймера нет. */
export function useSecondsLeft(): number | null {
  const { timer } = useGame();
  const [, tick] = useReducer((n: number) => n + 1, 0);
  const left = client.timeLeft();
  useEffect(() => {
    if (!timer || timer.held || left <= 0) return;
    const next = setTimeout(tick, left % 1000 + 5);
    return () => clearTimeout(next);
  });
  return timer && Math.ceil(left / 1000);
}

export function useGameEvent<E>(fn: (event: E) => void) {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => client.onEvent((e) => latest.current(e as E)), []);
}

export function Avatar({ player, size = 40 }: { player: ScreenPlayer; size?: number }) {
  return <img src={player.avatar} alt="" width={size} height={size} draggable={false}
    style={{ borderRadius: '50%', objectFit: 'cover', opacity: player.online ? 1 : 0.45, background: PLAYER_COLORS[player.color] + '33' }} />;
}
