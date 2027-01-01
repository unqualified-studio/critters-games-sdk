import '@unqualified-studio/critters-sdk/theme.css';
import './style.css';
import { type Mood, critterUrl } from '@unqualified-studio/critters-sdk/client';
import { Avatar, startGame, useGame, useSecondsLeft } from '@unqualified-studio/critters-sdk/react';
import { useEffect } from 'react';
import { COLS, type View, WIN_ROUNDS, landing } from '../shared/board.ts';
import { t } from './text.ts';

function Game() {
  const { me, view, player, act, haptic } = useGame<View>();
  const { phase, sides, turn, round, board, last, line, winner } = view;
  const over = phase === 'over';
  const mine = !over && sides[turn] === me.id;
  const color = (who: number) => player(sides[who]!)?.color ?? who;
  const won = winner !== null && sides[winner] === me.id;

  useEffect(() => { if (mine) haptic('light'); }, [mine]);
  useEffect(() => { if (winner !== null) haptic(won ? 'success' : 'error'); }, [winner]);

  const mood = (cell: number): Mood => (!line ? 'calm' : line.includes(cell) ? 'happy' : 'sad');
  return (
    <main>
      <Top />
      <p className={over ? 'news' : ''} role="status" key={over ? 'over' : 'play'}>
        {!over ? t.round(round, mine ? t.yourTurn : t.turnOf(player(sides[turn]!)?.name ?? '')) : winner === null ? t.draw : won ? t.won : t.lost(player(sides[winner]!)?.name ?? '')}
      </p>
      <div className={`board ${mine ? 'open' : ''}`} key={round}>
        {board.map((who, i) => (
          <i key={i} className={!line ? '' : line.includes(i) ? 'won' : 'dim'}>
            {who >= 0 && <img src={critterUrl(color(who), mood(i))} alt="" draggable={false} className={i === last ? 'fall' : ''} style={{ '--rows': Math.floor(i / COLS) + 1 }} />}
          </i>
        ))}
        <div className="columns">
          {Array.from({ length: COLS }, (_, col) => (
            <button key={col} disabled={!mine || landing(board, col) < 0} aria-label={t.column(col + 1)} onClick={() => act('drop', { col })}>
              <img src={critterUrl(me.color, 'happy')} alt="" draggable={false} />
            </button>
          ))}
        </div>
      </div>
    </main>
  );
}

/** Выход, время на ход и счёт раундов. Себя показываем справа. */
function Top() {
  const { me, players, scores, view, exit } = useGame<View>();
  const left = useSecondsLeft();
  const rival = players.find((p) => p.id !== me.id)!;
  return (
    <header>
      <button className="exit" aria-label={t.exit} onClick={exit}>×</button>
      {[rival, me].map((p) => {
        const turn = view.phase !== 'over' && view.sides[view.turn] === p.id;
        return (
          <div key={p.id} className={`side ${turn ? 'turn' : ''}`}>
            <Avatar player={p} size={34} />
            <span>{p.name}</span>
            <b aria-label={t.wins(scores[p.id]!, WIN_ROUNDS)}>{scores[p.id]}</b>
            {turn && left !== null && <i role="timer" className={left <= 5 ? 'low' : ''}>{left}</i>}
          </div>
        );
      })}
    </header>
  );
}

declare module 'react' {
  interface CSSProperties { '--rows'?: number }
}

startGame(<Game />);
