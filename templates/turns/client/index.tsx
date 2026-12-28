import '@critters/sdk/theme.css';
import './style.css';
import { PLAYER_COLORS } from '@critters/sdk/client';
import { startGame, useGame } from '@critters/sdk/react';
import type { View } from '../shared/board.ts';

function Game() {
  const { me, view, player, act, haptic } = useGame<View>();
  const mine = view.turn === me.id && !view.line;
  return (
    <main>
      <p role="status">{view.line ? 'Три в ряд!' : mine ? 'Ваш ход' : `Ходит ${player(view.turn)?.name}`}</p>
      <div className="board">
        {view.cells.map((owner, i) => {
          const p = owner ? player(owner) : null;
          return (
            <button key={i} className={view.line?.includes(i) ? 'win' : ''} disabled={!mine || owner !== null}
              aria-label={p ? `Клетка ${i + 1}: ${p.name}` : `Клетка ${i + 1}, свободна`}
              onClick={() => { act('put', { cell: i }); haptic('light'); }}>
              {p && (p.id === 'p1' ? <Cross color={PLAYER_COLORS[p.color]!} /> : <Ring color={PLAYER_COLORS[p.color]!} />)}
            </button>
          );
        })}
      </div>
    </main>
  );
}

const Cross = ({ color }: { color: string }) => <svg viewBox="0 0 100 100"><path d="M26 26L74 74M74 26L26 74" stroke={color} strokeWidth="17" strokeLinecap="round" /></svg>;
const Ring = ({ color }: { color: string }) => <svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="27" fill="none" stroke={color} strokeWidth="16" /></svg>;

startGame(<Game />);
