import type { Input } from '../shared/sim.ts';
import { createStick } from '../shared/stick.ts';

const KEYS: Record<string, [keyof Input, number]> = {
  KeyA: ['x', -1], ArrowLeft: ['x', -1], KeyD: ['x', 1], ArrowRight: ['x', 1], KeyW: ['z', -1], ArrowUp: ['z', -1], KeyS: ['z', 1], ArrowDown: ['z', 1],
};

/** Одним пальцем в любом месте экрана: ведёшь - боец идёт, резко повернул - бьёт. С клавиатуры - WASD или стрелки. */
export function createControls(area: HTMLElement, view: HTMLElement) {
  const base = view.querySelector('i')!, knob = view.querySelector('b')!;
  const stick = createStick(), keys = new Set<string>();
  let finger: number | null = null;
  /** Стик встаёт под палец, а без пальца возвращается на место. */
  const show = () => {
    const r = view.getBoundingClientRect(), x = stick.home.x - r.left, y = stick.home.y - r.top, d = Math.hypot(stick.x, stick.z) || 1, k = Math.min(stick.far, 40) / d;
    view.classList.toggle('held', finger !== null);
    base.style.translate = finger === null ? '' : `${x}px ${y}px`;
    knob.style.translate = finger === null ? '' : `${x + stick.x * k}px ${y + stick.z * k}px`;
  };
  area.onpointerdown = (e) => {
    if (finger !== null) return;
    finger = e.pointerId;
    area.setPointerCapture(e.pointerId);
    stick.down({ x: e.clientX, y: e.clientY });
    show();
  };
  area.onpointermove = (e) => {
    if (e.pointerId !== finger) return;
    stick.move({ x: e.clientX, y: e.clientY });
    show();
  };
  area.onpointerup = area.onpointercancel = area.onlostpointercapture = (e) => {
    if (e.pointerId !== finger) return;
    finger = null;
    stick.up();
    show();
  };
  addEventListener('keydown', (e: KeyboardEvent) => { if (KEYS[e.code]) { keys.add(e.code); e.preventDefault(); } });
  addEventListener('keyup', (e: KeyboardEvent) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  addEventListener('contextmenu', (e) => e.preventDefault());

  const short = (n: number) => Math.round(Math.max(-1, Math.min(1, n)) * 100) / 100;
  return (): Input => {
    const out: Input = { x: stick.x, z: stick.z };
    for (const k of keys) out[KEYS[k]![0]] += KEYS[k]![1];
    const d = Math.max(1, Math.hypot(out.x, out.z));
    return { x: short(out.x / d), z: short(out.z / d) };
  };
}
