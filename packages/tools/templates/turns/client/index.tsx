import '@unqualified-studio/critters-sdk/theme.css';
import './style.css';
import { PLAYER_COLORS, type ScreenPlayer } from '@unqualified-studio/critters-sdk/client';
import { Avatar, startGame, useGame, useSecondsLeft } from '@unqualified-studio/critters-sdk/react';
import type { View } from '../shared/board.ts';
import { t } from './text.ts';

function Game() {
  const { me, view, player, act, haptic } = useGame<View>();
  const mine = view.turn === me.id && !view.line;
  return (
    <main>
      <Top />
      <div className="board">
        {view.cells.map((owner, i) => {
          const p = owner ? player(owner) : null;
          return (
            <button key={i} className={view.line?.includes(i) ? 'win' : ''} disabled={!mine || owner !== null}
              aria-label={t.cell(i + 1, p?.name ?? null)}
              onClick={() => { act('put', { cell: i }); haptic('light'); }}>
              {p && <Mark player={p} />}
            </button>
          );
        })}
      </div>
    </main>
  );
}

/** Выход, игроки со своими знаками, чей ход и сколько осталось. Себя показываем справа. */
function Top() {
  const { me, players, view, exit } = useGame<View>();
  const left = useSecondsLeft();
  const rival = players.find((p) => p.id !== me.id)!;
  return (
    <>
      <header>
        <button className="exit" aria-label={t.exit} onClick={exit}>×</button>
        {[rival, me].map((p) => (
          <div key={p.id} className={`side ${view.turn === p.id && !view.line ? 'turn' : ''}`}>
            <Avatar player={p} size={34} />
            <span>{p.name}</span>
            <Mark player={p} />
          </div>
        ))}
      </header>
      <p className="turn-text">
        <span role="status">{view.line ? '' : view.turn === me.id ? t.yourTurn : t.turnOf(rival.name)}</span>
        {left !== null && !view.line && <b role="timer" className={left <= 5 ? 'low' : ''}>{left}</b>}
      </p>
    </>
  );
}

const Mark = ({ player: { id, color } }: { player: ScreenPlayer }) => (id === 'p1' ? <Cross color={PLAYER_COLORS[color]!} /> : <Ring color={PLAYER_COLORS[color]!} />);
const Cross = ({ color }: { color: string }) => <svg viewBox="0 0 100 100"><path d="M26 26L74 74M74 26L26 74" stroke={color} strokeWidth="17" strokeLinecap="round" /></svg>;
const Ring = ({ color }: { color: string }) => <svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="27" fill="none" stroke={color} strokeWidth="16" /></svg>;

startGame(<Game />);
