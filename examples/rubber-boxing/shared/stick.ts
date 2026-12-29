/** Дальше FULL боец идёт в полную силу, а за EDGE середина стика едет за пальцем. */
const FULL = 24, EDGE = 36;
type Point = { x: number; y: number };

/** Стик без экрана: куда поставили палец, там и середина. Пока палец внутри кольца, она стоит на месте, и направление точное. */
export function createStick() {
  const home: Point = { x: 0, y: 0 };
  let x = 0, z = 0, far = 0;
  return {
    home,
    down(at: Point) { home.x = at.x; home.y = at.y; x = z = far = 0; },
    move(at: Point) {
      let dx = at.x - home.x, dy = at.y - home.y;
      const d = Math.hypot(dx, dy);
      if (d > EDGE) {
        home.x += dx * (1 - EDGE / d);
        home.y += dy * (1 - EDGE / d);
        dx *= EDGE / d;
        dy *= EDGE / d;
      }
      const k = Math.max(FULL, Math.min(d, EDGE));
      x = dx / k;
      z = dy / k;
      far = Math.min(d, EDGE);
    },
    up() { x = z = far = 0; },
    get x() { return x; },
    get z() { return z; },
    /** На сколько пикселей ручка ушла от середины. */
    get far() { return far; },
  };
}
