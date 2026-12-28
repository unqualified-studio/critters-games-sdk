import { defineRobot } from '@critters/sdk';
import { BEST_REACH, type Input, type Ring } from '../shared/sim.ts';

type Memory = { foe?: string; next?: number; mode?: 'go' | 'swing' | 'rest'; until?: number; ready?: number; side?: number; dodge?: number; brave?: boolean };

/** Подходит на длину руки, замахивается, бьёт и отступает отдышаться. От чужого замаха уходит, но не всегда. */
export default defineRobot<Ring, Input>({
  steer({ b, half }, me, { memory, now, random }) {
    const m = memory as Memory, my = b[me];
    const foes = Object.entries(b).filter(([id, x]) => id !== me && x.down <= 0);
    if (!my || my.down > 0 || !foes.length) {
      m.mode = 'go';
      return { x: 0, z: 0, s: 0 };
    }
    const far = (id: string) => Math.hypot(b[id]!.x - my.x, b[id]!.z - my.z);
    const near = foes.map(([id]) => id).sort((x, y) => far(x) - far(y))[0]!;
    const leader = foes.toSorted(([, x], [, y]) => y.up - x.up)[0]![0];
    // Обычно идёт на ближайшего, но часто и на лидера: отсидеться в стороне не выйдет.
    if (m.mode !== 'swing' && (!m.foe || !b[m.foe] || b[m.foe]!.down > 0 || now > (m.next ?? 0))) {
      m.foe = random() < 0.5 ? near : leader;
      m.next = now + 2000 + random() * 2500;
    }
    const foe = b[m.foe!] ? m.foe! : near, d = far(foe);
    /** Идти к сопернику или от него, не застревая в углу. */
    const toward = (id: string, k: number, s = 0): Input => {
      const r = far(id) || 1, back = k < 0 ? 0.6 : 0;
      return { x: clamp(((b[id]!.x - my.x) / r) * k - (my.x / half) * back), z: clamp(((b[id]!.z - my.z) / r) * k - (my.z / half) * back), s };
    };

    if (m.mode === 'swing') {
      // Попал, промахнулся или голова уже кружится: хватит.
      if (now < m.until! && my.diz < 0.75 && b[foe] && b[foe]!.down <= 0 && b[foe]!.hurt > 0.25) return toward(foe, d > BEST_REACH ? 1 : d < 1.9 ? -0.8 : 0, m.side!);
      m.mode = 'rest';
      m.ready = now + (foes.length === 1 ? 1100 : 700) + random() * 1500;
    }
    // Рядом кто-то замахнулся: чаще отходит, а иногда рискует.
    const danger = foes.map(([id]) => id).find((id) => Math.abs(b[id]!.w) > 3.4 && far(id) < 3.5);
    if (danger && now > (m.dodge ?? 0)) {
      m.dodge = now + 1500;
      m.brave = random() < 0.45;
    }
    if (danger && !m.brave) return toward(danger, -1);
    if (m.mode === 'rest') {
      if (now < m.ready! || my.diz > 0.2) return toward(near, far(near) < 3.3 ? -0.7 : 0);
      m.mode = 'go';
    }
    if (d < 3.2) {
      m.mode = 'swing';
      m.side = random() < 0.5 ? 1 : -1;
      // Иногда бьёт накоротке, иногда копит на нокдаун.
      m.until = now + 1200 + random() * 1000;
    }
    return toward(foe, 0.9);
  },
});

const clamp = (v: number) => Math.min(1, Math.max(-1, v));
