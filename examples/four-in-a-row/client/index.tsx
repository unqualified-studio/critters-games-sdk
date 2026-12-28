import '@critters/sdk/theme.css';
import './style.css';
import { type Mood, critterUrl } from '@critters/sdk/client';
import { startGame, useGame } from '@critters/sdk/react';
import { useEffect } from 'react';
import { COLS, type View, WIN_ROUNDS, landing } from '../shared/board.ts';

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
  // Чей ход и сколько осталось, показывает шапка платформы.
  return (
    <main>
      <p className={over ? 'news' : ''} role="status" key={over ? 'over' : 'play'}>
        {!over ? `Раунд ${round}, играем до ${WIN_ROUNDS} побед` : winner === null ? 'Ничья в раунде' : won ? 'Раунд ваш!' : `Раунд берёт ${player(sides[winner]!)?.name}`}
      </p>
      <div className={`board ${mine ? 'open' : ''}`} key={round}>
        {board.map((who, i) => (
          <i key={i} className={!line ? '' : line.includes(i) ? 'won' : 'dim'}>
            {who >= 0 && <img src={critterUrl(color(who), mood(i))} alt="" draggable={false} className={i === last ? 'fall' : ''} style={{ '--rows': Math.floor(i / COLS) + 1 }} />}
          </i>
        ))}
        <div className="columns">
          {Array.from({ length: COLS }, (_, col) => (
            <button key={col} disabled={!mine || landing(board, col) < 0} aria-label={`Столбец ${col + 1}`} onClick={() => act('drop', { col })}>
              <img src={critterUrl(me.color, 'happy')} alt="" draggable={false} />
            </button>
          ))}
        </div>
      </div>
    </main>
  );
}

declare module 'react' {
  interface CSSProperties { '--rows'?: number }
}

startGame(<Game />);
