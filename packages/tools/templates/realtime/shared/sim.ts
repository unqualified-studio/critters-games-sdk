export const W = 100;
export const H = 150;
export const R = 6;
export const STAR_R = 4;
const SPEED = 1.1;

export type Point = { x: number; y: number };
export type View = { bodies: Record<string, Point>; star: Point; score: Record<string, number> };

/** Один шаг физики. Его считают и сервер, и телефон, поэтому здесь нет случайностей и счёта. */
export function move(s: View, inputs: Record<string, Point>) {
  for (const [id, b] of Object.entries(s.bodies)) {
    const to = inputs[id];
    if (!to) continue;
    const d = Math.hypot(to.x - b.x, to.y - b.y);
    const k = d > SPEED ? SPEED / d : 1;
    b.x += (to.x - b.x) * k;
    b.y += (to.y - b.y) * k;
  }
}
