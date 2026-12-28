import type { Input } from '../shared/sim.ts';

const REACH = 46;
/** Через сколько пикселей пути смотрим, куда повернул палец: мельче - дрожь. */
const STEP = 6;
/** За это время, в секундах, вращение затихает втрое. */
const FADE = 0.45;
const KEYS: Record<string, [keyof Input, number]> = {
  KeyA: ['x', -1], ArrowLeft: ['x', -1], KeyD: ['x', 1], ArrowRight: ['x', 1], KeyW: ['z', -1], ArrowUp: ['z', -1], KeyS: ['z', 1], ArrowDown: ['z', 1],
  KeyQ: ['s', -1], KeyE: ['s', 1],
};
const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

/**
 * Одним пальцем: ведёшь - боец идёт, водишь кругами - раскручивается в ту же сторону.
 * Считаем не круги вокруг середины, а поворот самого пути пальца: так круг засчитывается где угодно и любого размера.
 * С клавиатуры - WASD и Q, E.
 */
export function createControls(root: HTMLElement) {
  const box = document.createElement('div');
  box.className = 'controls';
  box.innerHTML = `<div class="stick"><i></i><svg viewBox="-70 -70 140 140" aria-hidden="true"><g><path d="M0-62A62 62 0 1 1-44-44" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round"/><path d="M-29-60L-56-54-35-33z" fill="currentColor" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/></g></svg><b></b></div>
    <p class="hint"><span>Водите кругами, чтобы раскрутиться</span></p><div class="head"><span>Голова</span><i><b></b></i></div>`;
  root.append(box);
  const stick = box.querySelector<HTMLElement>('.stick')!, base = stick.querySelector('i')!, knob = stick.querySelector('b')!, ring = stick.querySelector('svg')!, arrow = ring.querySelector('g')!;
  const head = box.querySelector<HTMLElement>('.head')!, bar = head.querySelector<HTMLElement>('i b')!;
  const move = { x: 0, z: 0 }, calm = { x: 0, z: 0 }, keys = new Set<string>();
  let finger: number | null = null, home = { x: 0, y: 0 }, mark = { x: 0, y: 0 }, heading: number | null = null;
  /** Насколько палец закрутил путь, в радианах. Плюс - по часовой. */
  let turned = 0, at = performance.now(), learned = 0, spinning = false, angle = 0;

  const show = (p: { x: number; y: number } | null, dx = 0, dy = 0) => {
    base.style.translate = ring.style.translate = p ? `${p.x}px ${p.y}px` : '';
    knob.style.translate = p ? `${p.x + dx}px ${p.y + dy}px` : '';
  };
  const drag = (e: PointerEvent) => {
    if (e.pointerId !== finger) return;
    for (const p of e.getCoalescedEvents?.() ?? [e]) {
      const mx = p.clientX - mark.x, my = p.clientY - mark.y;
      if (Math.hypot(mx, my) < STEP) continue;
      const now = Math.atan2(my, mx), turn = heading === null ? 0 : wrap(now - heading);
      // Разворот назад - это не круг: в какую сторону крутить, непонятно.
      if (Math.abs(turn) < 2.3) turned = Math.max(-3.8, Math.min(3.8, turned + turn));
      heading = now;
      mark = { x: p.clientX, y: p.clientY };
    }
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
    const r = stick.getBoundingClientRect();
    show({ x: home.x - r.left - r.width / 2, y: home.y - (r.bottom - 104) }, dx, dy);
  };
  stick.onpointerdown = (e) => {
    if (finger !== null) return;
    finger = e.pointerId;
    stick.setPointerCapture(e.pointerId);
    home = { x: e.clientX, y: e.clientY };
    mark = { ...home };
    heading = null;
    drag(e);
  };
  stick.onpointermove = drag;
  stick.onpointerup = stick.onpointercancel = stick.onlostpointercapture = (e) => {
    if (e.pointerId !== finger) return;
    finger = null;
    move.x = move.z = 0;
    show(null);
  };
  addEventListener('keydown', (e: KeyboardEvent) => { if (KEYS[e.code]) { keys.add(e.code); e.preventDefault(); } });
  addEventListener('keyup', (e: KeyboardEvent) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  addEventListener('contextmenu', (e) => e.preventDefault());

  const short = (n: number) => Math.round(Math.max(-1, Math.min(1, n)) * 100) / 100;
  return {
    get height() { return box.offsetHeight; },
    read(): Input {
      const now = performance.now(), dt = Math.min(0.1, (now - at) / 1000);
      at = now;
      turned *= Math.exp(-dt / FADE);
      const spin = Math.abs(turned) < 0.95 ? 0 : turned / 2.6;
      // Пока палец описывает круги, идём туда, куда он сдвинут в среднем, а не мечемся за ним.
      const ease = 1 - Math.exp(-dt / (spin ? 0.3 : 0.03));
      calm.x += (move.x - calm.x) * ease;
      calm.z += (move.z - calm.z) * ease;
      const out: Input = { x: calm.x, z: calm.z, s: spin };
      for (const k of keys) out[KEYS[k]![0]] += KEYS[k]![1];
      const d = Math.max(1, Math.hypot(out.x, out.z)), s = short(out.s);
      if (Math.abs(s) > 0.6 !== spinning) {
        spinning = !spinning;
        if (spinning && ++learned === 3) box.classList.add('learned');
      }
      angle += s * dt * 480;
      arrow.style.transform = `rotate(${angle}deg) scale(${s < 0 ? -1 : 1}, 1)`;
      ring.classList.toggle('on', Math.abs(s) > 0.3);
      return { x: short(out.x / d), z: short(out.z / d), s };
    },
    /** Насколько кружится голова, от 0 до 1. */
    dizzy(v: number, down: boolean) {
      bar.style.scale = `${v} 1`;
      head.classList.toggle('bad', v > 0.6);
      box.classList.toggle('off', down);
    },
  };
}
