import { type GameClient, PLAYER_COLORS } from '@critters/sdk/client';
import { type Ring } from '../shared/sim.ts';
import { face } from './faces.ts';

const put = (parent: Element, tag: string, cls: string, html = '') => {
  const e = document.createElement(tag);
  e.className = cls;
  e.innerHTML = html;
  parent.append(e);
  return e;
};
/** Кадров много, а меняется здесь мало: трогаем страницу, только когда текст другой. */
const set = (e: Element, text: string) => { if (e.textContent !== text) e.textContent = text; };

/** Афиша боя: таблички бойцов по краям, табло посередине. Число на табличке - секунды на ногах. */
export function createHud(root: HTMLElement, client: GameClient<Ring>) {
  const top = put(root, 'header', 'hud'), left = put(top, 'div', 'side'), board = put(top, 'b', 'board', '<span></span>'), right = put(top, 'div', 'side right');
  const clock = board.firstElementChild!;
  board.setAttribute('role', 'timer');
  // Себя показываем первым.
  const list = client.players.toSorted((a, b) => Number(b.id === client.me.id) - Number(a.id === client.me.id));
  const plates = list.map((p, i) => {
    const box = put(i < Math.floor(list.length / 2) ? left : right, 'div', 'plate', `${face(p.color)}<b></b><small></small>`);
    box.style.setProperty('--c', PLAYER_COLORS[p.color % PLAYER_COLORS.length]!);
    box.querySelector('small')!.textContent = p.id === client.me.id ? 'Вы' : p.name;
    return { id: p.id, box, time: box.querySelector('b')! };
  });
  const exit = put(root, 'button', 'exit', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>') as HTMLButtonElement;
  exit.type = 'button';
  exit.ariaLabel = 'Выйти из игры';
  exit.onclick = () => client.exit();
  const shout = put(root, 'p', 'shout');
  shout.setAttribute('role', 'status');
  const stick = put(root, 'div', 'stick teach', '<i></i><b></b>');
  stick.style.setProperty('--c', PLAYER_COLORS[client.me.color % PLAYER_COLORS.length]!);
  // Имена нужны, только чтобы познакомиться.
  if ((client.frame?.v.t ?? 0) < 60) {
    top.classList.add('names');
    setTimeout(() => top.classList.remove('names'), 6000);
  } else stick.classList.remove('teach');
  root.style.setProperty('--rows', String(Math.ceil(list.length / 2)));

  let charge = -1;
  return {
    draw(s: Ring) {
      // Кольцо стика желтеет, пока копится разбег: полное - рука ударит в полную силу.
      const my = s.b[client.me.id], next = my && !my.sw ? Math.round(my.run * 20) / 20 : 0;
      if (next !== charge) stick.style.setProperty('--run', String(charge = next));
      const sec = Math.ceil(client.timeLeft() / 1000);
      set(clock, s.phase === 'end' ? '0' : String(sec));
      board.classList.toggle('hurry', s.phase === 'fight' && sec <= 10);
      for (const { id, box, time } of plates) {
        const b = s.b[id];
        box.classList.toggle('out', !b);
        box.classList.toggle('down', !!b && b.down > 0);
        if (b) set(time, String(Math.floor(b.up)));
      }
    },
    /** Крупное слово на весь экран. ms = 0 - до конца матча. */
    say(text: string, ms: number) {
      shout.textContent = text;
      shout.classList.remove('on');
      void shout.offsetWidth;
      shout.classList.add('on');
      if (ms) setTimeout(() => { if (shout.textContent === text) shout.classList.remove('on'); }, ms);
    },
    /** Игрок ударил сам: жест можно больше не показывать. */
    learned: () => stick.classList.remove('teach'),
    stick,
  };
}
