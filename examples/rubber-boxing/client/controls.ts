import type { Input } from '../shared/sim.ts';

const REACH = 46;
const KEYS: Record<string, [keyof Input, number]> = {
  KeyA: ['x', -1], ArrowLeft: ['x', -1], KeyD: ['x', 1], ArrowRight: ['x', 1], KeyW: ['z', -1], ArrowUp: ['z', -1], KeyS: ['z', 1], ArrowDown: ['z', 1],
  KeyQ: ['s', -1], KeyJ: ['s', -1], KeyE: ['s', 1], KeyK: ['s', 1],
};

const icon = (flip: boolean) => `<svg viewBox="0 0 48 48" aria-hidden="true"${flip ? ' style="scale:-1 1"' : ''}><path d="M10 26a14 14 0 1 0 5-12" fill="none" stroke="currentColor" stroke-width="5.5" stroke-linecap="round" transform="matrix(-1 0 0 1 48 0)"/><path d="M27 6l9 8-10 6z" fill="currentColor" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/></svg>`;

/** Слева джойстик, он появляется под пальцем. Справа раскрутка. С клавиатуры - WASD и Q, E. */
export function createControls(root: HTMLElement) {
  const box = document.createElement('div');
  box.className = 'controls';
  box.innerHTML = `<div class="stick"><i></i><b></b><span>Ходить</span></div>
    <div class="spin"><div class="head"><span>Голова</span><i><b></b></i></div>
    <button data-s="-1" aria-label="Крутиться влево">${icon(true)}</button><button data-s="1" aria-label="Крутиться вправо">${icon(false)}</button></div>`;
  root.append(box);
  const stick = box.querySelector<HTMLElement>('.stick')!, base = stick.querySelector('i')!, knob = stick.querySelector('b')!;
  const head = box.querySelector<HTMLElement>('.head')!, bar = head.querySelector<HTMLElement>('i b')!;
  const move = { x: 0, z: 0 }, keys = new Set<string>(), held = new Map<number, number>();
  let finger: number | null = null, home = { x: 0, y: 0 };

  const show = (at: { x: number; y: number } | null, dx = 0, dy = 0) => {
    base.style.translate = at ? `${at.x}px ${at.y}px` : '';
    knob.style.translate = at ? `${at.x + dx}px ${at.y + dy}px` : '';
    stick.classList.toggle('on', !!at);
  };
  stick.onpointerdown = (e) => {
    if (finger !== null) return;
    finger = e.pointerId;
    stick.setPointerCapture(e.pointerId);
    home = { x: e.clientX, y: e.clientY };
    drag(e);
  };
  const drag = (e: PointerEvent) => {
    if (e.pointerId !== finger) return;
    let dx = e.clientX - home.x, dy = e.clientY - home.y;
    const d = Math.hypot(dx, dy);
    // Палец ушёл далеко: джойстик едет за ним, и развернуться можно сразу.
    if (d > REACH) {
      home.x += dx * (1 - REACH / d);
      home.y += dy * (1 - REACH / d);
      dx *= REACH / d;
      dy *= REACH / d;
    }
    move.x = dx / REACH;
    move.z = dy / REACH;
    const r = stick.getBoundingClientRect(), idle = { x: r.left + r.width / 2, y: r.bottom - 78 };
    show({ x: home.x - idle.x, y: home.y - idle.y }, dx, dy);
  };
  stick.onpointermove = drag;
  stick.onpointerup = stick.onpointercancel = stick.onlostpointercapture = (e) => {
    if (e.pointerId !== finger) return;
    finger = null;
    move.x = move.z = 0;
    show(null);
  };
  for (const b of box.querySelectorAll<HTMLButtonElement>('.spin button')) {
    b.onpointerdown = (e) => { b.setPointerCapture(e.pointerId); held.set(e.pointerId, Number(b.dataset.s)); b.classList.add('on'); };
    b.onpointerup = b.onpointercancel = b.onlostpointercapture = (e) => { held.delete(e.pointerId); b.classList.remove('on'); };
  }
  addEventListener('keydown', (e: KeyboardEvent) => { if (KEYS[e.code]) { keys.add(e.code); e.preventDefault(); } });
  addEventListener('keyup', (e: KeyboardEvent) => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); held.clear(); });
  addEventListener('contextmenu', (e) => e.preventDefault());

  const short = (n: number) => Math.round(Math.max(-1, Math.min(1, n)) * 100) / 100;
  return {
    get height() { return box.offsetHeight; },
    read(): Input {
      const out: Input = { x: move.x, z: move.z, s: 0 };
      for (const k of keys) out[KEYS[k]![0]] += KEYS[k]![1];
      for (const s of held.values()) out.s += s;
      const d = Math.max(1, Math.hypot(out.x, out.z));
      return { x: short(out.x / d), z: short(out.z / d), s: short(out.s) };
    },
    /** Насколько кружится голова, от 0 до 1. */
    dizzy(v: number, down: boolean) {
      bar.style.scale = `${v} 1`;
      head.classList.toggle('bad', v > 0.6);
      box.classList.toggle('off', down);
    },
  };
}
