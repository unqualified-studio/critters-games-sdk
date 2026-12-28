import { BufferAttribute, BufferGeometry, Mesh, type MeshStandardMaterial, Vector3 } from 'three';

const JOINTS = 11, SIDES = 8, THICK = 0.115;
const along = new Vector3(), side = new Vector3(), up = new Vector3(), move = new Vector3();

/**
 * Резиновая рука. Бой её не считает: между плечом и перчаткой болтается цепочка точек,
 * которая провисает, ложится на пол и хлещет следом за перчаткой.
 */
export class Arm {
  readonly mesh: Mesh;
  private now = Array.from({ length: JOINTS }, () => new Vector3());
  private was = Array.from({ length: JOINTS }, () => new Vector3());
  private spots = new BufferAttribute(new Float32Array(JOINTS * SIDES * 3), 3);
  private normals = new BufferAttribute(new Float32Array(JOINTS * SIDES * 3), 3);
  private ready = false;

  constructor(material: MeshStandardMaterial) {
    const shape = new BufferGeometry(), index: number[] = [];
    for (let i = 0; i < JOINTS - 1; i++) for (let j = 0; j < SIDES; j++) {
      const a = i * SIDES + j, b = i * SIDES + ((j + 1) % SIDES);
      index.push(a, a + SIDES, b, b, a + SIDES, b + SIDES);
    }
    shape.setIndex(index);
    shape.setAttribute('position', this.spots);
    shape.setAttribute('normal', this.normals);
    this.mesh = new Mesh(shape, material);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
  }

  /** length - длина расслабленной руки. steps - сколько шагов по 1/60 секунды прошло. */
  update(from: Vector3, to: Vector3, length: number, steps: number) {
    const { now, was } = this, last = JOINTS - 1;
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
      for (let pass = 0; pass < 8; pass++) {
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
    const thick = THICK * Math.max(0.62, Math.min(1, Math.sqrt(length / (link * last))));
    for (let i = 0; i < JOINTS; i++) {
      along.subVectors(now[Math.min(last, i + 1)]!, now[Math.max(0, i - 1)]!).normalize();
      side.set(-along.z, 0, along.x);
      if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
      side.normalize();
      up.crossVectors(side, along);
      const p = now[i]!;
      for (let j = 0; j < SIDES; j++) {
        const a = (j / SIDES) * Math.PI * 2, c = Math.cos(a), n = Math.sin(a), k = i * SIDES + j;
        const x = side.x * c + up.x * n, y = side.y * c + up.y * n, z = side.z * c + up.z * n;
        this.normals.setXYZ(k, x, y, z);
        this.spots.setXYZ(k, p.x + x * thick, p.y + y * thick, p.z + z * thick);
      }
    }
    this.spots.needsUpdate = this.normals.needsUpdate = true;
  }
}
