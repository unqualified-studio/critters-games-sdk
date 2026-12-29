import { defineRobot } from '@critters/sdk';
import { type Input, type Ring, wrap } from '../shared/sim.ts';

type Memory = { foe?: string; next?: number; hit?: number; pause?: number; side?: number; turn?: number; dodge?: number; brave?: boolean; off?: number };

/** Заходит сбоку, резко поворачивает на соперника, а потом отходит, пока рука отдыхает. */
export default defineRobot<Ring, Input>({
  steer({ b, half }, me, { memory, now, random }) {
    const m = memory as Memory, my = b[me];
    const foes = Object.entries(b).filter(([id, x]) => id !== me && x.down <= 0);
    if (!my || my.down > 0 || !foes.length) return { x: 0, z: 0 };
    const far = (id: string) => Math.hypot(b[id]!.x - my.x, b[id]!.z - my.z);
    const near = foes.map(([id]) => id).sort((x, y) => far(x) - far(y))[0]!;
    const leader = foes.toSorted(([, x], [, y]) => y.up - x.up)[0]![0];
    // Обычно идёт на ближайшего, но часто и на лидера: отсидеться в стороне не выйдет.
    if (!m.foe || !b[m.foe] || b[m.foe]!.down > 0 || now > (m.next ?? 0)) {
      m.foe = random() < 0.5 ? near : leader;
      m.next = now + 2500 + random() * 2500;
    }
    /** Поворачивает плавно, чтобы не ударить раньше времени. */
    const smooth = (to: Input): Input => {
      const k = Math.min(1, Math.hypot(to.x, to.z)), a = my.a + Math.max(-0.25, Math.min(0.25, wrap(Math.atan2(to.x, to.z) - my.a)));
      return { x: clamp(Math.sin(a) * k), z: clamp(Math.cos(a) * k) };
    };
    /** Идти под углом к направлению на соперника. k меньше нуля - от него, не застревая в углу. */
    const go = (id: string, k: number, off = 0): Input => {
      const a = Math.atan2(b[id]!.x - my.x, b[id]!.z - my.z) + off, back = k < 0 ? 0.7 : 0;
      return { x: clamp(Math.sin(a) * k - (my.x / half) * back), z: clamp(Math.cos(a) * k - (my.z / half) * back) };
    };
    // Начал поворот - доводит.
    if (now < (m.hit ?? 0)) return go(m.foe, 1, m.off);
    // Рядом кто-то бьёт: чаще отскакивает, а иногда рискует.
    const danger = foes.map(([id]) => id).find((id) => b[id]!.sw && far(id) < 3.4);
    if (danger) {
      if (now > (m.dodge ?? 0)) { m.dodge = now + 1200; m.brave = random() < 0.8; }
      if (!m.brave) return smooth(go(danger, -1));
    }
    if (my.rest > 0) {
      m.pause = now + (foes.length === 1 ? 1900 : 1000) + random() * 1600;
      m.turn = undefined;
    }
    if (now < (m.pause ?? 0)) return smooth(go(near, far(near) < 2.4 ? -0.6 : 0.3));
    // Выбирает, с какой стороны зайти и насколько круто повернуть: чем круче, тем сильнее удар.
    if (m.turn === undefined) {
      m.side = random() < 0.5 ? 1 : -1;
      m.turn = 0.95 + random() * 1.05;
    }
    const d = far(m.foe), look = Math.atan2(b[m.foe]!.x - my.x, b[m.foe]!.z - my.z);
    if (d < 3.1 && Math.abs(wrap(look - my.a)) >= m.turn && my.run > 0.4) {
      m.hit = now + 600;
      // Глазомер не идеальный: иногда бьёт мимо.
      m.off = (random() - 0.5) * 2.6;
      return go(m.foe, 1, m.off);
    }
    // Издали идёт почти прямо, вблизи забирает в сторону. В угол не лезет: меняет сторону.
    if (d < 3.6 && Math.max(Math.abs(my.x), Math.abs(my.z)) > half - 0.5) m.side = Math.sign(wrap(Math.atan2(-my.x, -my.z) - look)) || 1;
    return smooth(go(m.foe, 1, m.side! * (d > 4 ? 0.3 : d > 2.9 ? 0.75 : m.turn + 0.25)));
  },
});

const clamp = (v: number) => Math.min(1, Math.max(-1, v));
