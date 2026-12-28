import { defineRobot } from '@critters/sdk';
import { type Input, type Ring } from '../shared/sim.ts';

type Memory = { foe?: string; until?: number; mode?: 'go' | 'spin' | 'rest'; side?: number; next?: number; tired?: number };

export default defineRobot<Ring, Input>({
  steer({ b, half }, me, { memory, now, random }) {
    const m = memory as Memory, my = b[me];
    const foes = Object.entries(b).filter(([id, x]) => id !== me && x.down <= 0);
    if (!my || my.down > 0 || !foes.length) return { x: 0, z: 0, s: 0 };
    const far = (id: string) => Math.hypot(b[id]!.x - my.x, b[id]!.z - my.z);
    const near = foes.map(([id]) => id).sort((x, y) => far(x) - far(y))[0]!;
    const leader = foes.toSorted(([, x], [, y]) => y.up - x.up)[0]![0];
    // Обычно идёт на ближайшего, но часто и на лидера: отсидеться в стороне не выйдет.
    if (!m.foe || !b[m.foe] || b[m.foe]!.down > 0 || now > (m.next ?? 0)) {
      m.foe = random() < 0.5 ? near : leader;
      m.next = now + 1500 + random() * 2000;
    }
    m.tired ??= 0.45 + random() * 0.25;
    const toward = (id: string, k: number): Input => {
      const d = far(id) || 1;
      return { x: ((b[id]!.x - my.x) / d) * k, z: ((b[id]!.z - my.z) / d) * k, s: 0 };
    };
    if (my.diz > m.tired) m.mode = 'rest';
    if (m.mode === 'rest') {
      if (my.diz > 0.18) {
        // Отходит от ближайшего и не застревает в углу.
        const away = toward(near, far(near) < 3.4 ? -0.8 : 0);
        return { x: clamp(away.x - (my.x / half) * 0.7), z: clamp(away.z - (my.z / half) * 0.7), s: 0 };
      }
      m.mode = 'go';
      m.tired = 0.45 + random() * 0.25;
    }
    if (m.mode === 'spin') {
      if (now < m.until!) return { ...toward(m.foe, far(m.foe) > 1.9 ? 0.85 : 0.1), s: m.side! };
      m.mode = 'go';
      // Один на один даёт передохнуть чуть дольше.
      m.until = now + (Object.keys(b).length === 2 ? 1400 : 700) + random() * 1300;
    }
    const d = far(m.foe);
    if (d < 3.3 && now > (m.until ?? 0)) {
      m.mode = 'spin';
      m.side = random() < 0.5 ? 1 : -1;
      m.until = now + 1000 + random() * 1100;
    }
    // Чужая карусель близко: лучше переждать.
    if (Math.abs(b[near]!.w) > 5.5 && far(near) < 3) return toward(near, -0.7);
    return toward(m.foe, d > 2 ? 0.9 : 0.2);
  },
});

const clamp = (v: number) => Math.min(1, Math.max(-1, v));
