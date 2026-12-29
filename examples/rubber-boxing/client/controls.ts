import type { Input } from '../shared/sim.ts';

/** Короткий ход: важно, куда палец повернул, а не где он стоит. */
const REACH = 24;
const KEYS: Record<string, [keyof Input, number]> = {
  KeyA: ['x', -1], ArrowLeft: ['x', -1], KeyD: ['x', 1], ArrowRight: ['x', 1], KeyW: ['z', -1], ArrowUp: ['z', -1], KeyS: ['z', 1], ArrowDown: ['z', 1],
};

/** Одним пальцем в любом месте экрана: ведёшь - боец идёт, резко повернул - бьёт. С клавиатуры - WASD или стрелки. */
export function createControls(area: HTMLElement) {
  const move = { x: 0, z: 0 }, keys = new Set<string>();
  let finger: number | null = null, home = { x: 0, y: 0 };
  area.onpointerdown = (e) => {
    if (finger !== null) return;
    finger = e.pointerId;
    area.setPointerCapture(e.pointerId);
    home = { x: e.clientX, y: e.clientY };
  };
  area.onpointermove = (e) => {
    if (e.pointerId !== finger) return;
    let dx = e.clientX - home.x, dy = e.clientY - home.y;
    const d = Math.hypot(dx, dy);
    // Палец ушёл далеко: середина едет за ним, и развернуться можно сразу.
    if (d > REACH) {
      home.x += dx * (1 - REACH / d);
      home.y += dy * (1 - REACH / d);
      dx *= REACH / d;
      dy *= REACH / d;
    }
    move.x = dx / REACH;
    move.z = dy / REACH;
  };
  area.onpointerup = area.onpointercancel = area.onlostpointercapture = (e) => {
    if (e.pointerId !== finger) return;
    finger = null;
    move.x = move.z = 0;
  };
  addEventListener('keydown', (e: KeyboardEvent) => { if (KEYS[e.code]) { keys.add(e.code); e.preventDefault(); } });
  addEventListener('keyup', (e: KeyboardEvent) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  addEventListener('contextmenu', (e) => e.preventDefault());

  const short = (n: number) => Math.round(Math.max(-1, Math.min(1, n)) * 100) / 100;
  return (): Input => {
    const out: Input = { ...move };
    for (const k of keys) out[KEYS[k]![0]] += KEYS[k]![1];
    const d = Math.max(1, Math.hypot(out.x, out.z));
    return { x: short(out.x / d), z: short(out.z / d) };
  };
}
