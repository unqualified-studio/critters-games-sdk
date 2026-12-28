import { type Material, Vector3 } from 'three';
import { Tube } from './tube.ts';

const JOINTS = 14, THICK = 0.085;
const move = new Vector3();

/**
 * Резиновая рука. Бой её не считает: между плечом и перчаткой болтается цепочка точек,
 * которая провисает, ложится на пол и хлещет следом за перчаткой.
 */
export class Arm {
  readonly tube: Tube;
  private was = Array.from({ length: JOINTS }, () => new Vector3());
  private ready = false;

  constructor(material: Material) { this.tube = new Tube(JOINTS, 9, material); }

  /** length - длина расслабленной руки. steps - сколько шагов по 1/60 секунды прошло. */
  update(from: Vector3, to: Vector3, length: number, steps: number) {
    const now = this.tube.points, { was } = this, last = JOINTS - 1;
    if (!this.ready) {
      now.forEach((p, i) => was[i]!.copy(p.lerpVectors(from, to, i / last)));
      this.ready = true;
    }
    const link = Math.max(length, from.distanceTo(to)) / last;
    for (let s = 0; s < steps; s++) {
      for (let i = 1; i < last; i++) {
        const p = now[i]!, w = was[i]!;
        move.subVectors(p, w).multiplyScalar(0.94);
        w.copy(p);
        p.add(move);
        p.y -= 0.0055;
      }
      for (let pass = 0; pass < 9; pass++) {
        now[0]!.copy(from);
        now[last]!.copy(to);
        for (let i = 0; i < last; i++) {
          const a = now[i]!, b = now[i + 1]!;
          move.subVectors(b, a);
          const d = move.length() || 1;
          move.multiplyScalar((d - link) / d / 2);
          if (i) a.add(move);
          if (i + 1 < last) b.sub(move);
        }
        for (let i = 1; i < last; i++) now[i]!.y = Math.max(THICK, now[i]!.y);
      }
    }
    now[0]!.copy(from);
    now[last]!.copy(to);
    // Растянутая резина тоньше.
    const thin = Math.max(0.6, Math.min(1, Math.sqrt(length / (link * last))));
    this.tube.bend((i) => THICK * thin * (i === 0 ? 1.25 : 1));
  }
}
