import { BufferAttribute, BufferGeometry, type Material, Mesh, Vector3 } from 'three';

const along = new Vector3(), side = new Vector3(), up = new Vector3();

/** Гибкая труба по точкам: из неё сделаны руки, ноги, туловище и след за перчаткой. */
export class Tube {
  readonly mesh: Mesh;
  readonly points: Vector3[];
  private spots: BufferAttribute;
  private normals: BufferAttribute;
  private sides: number;

  constructor(count: number, sides: number, material: Material) {
    this.sides = sides;
    this.points = Array.from({ length: count }, () => new Vector3());
    this.spots = new BufferAttribute(new Float32Array(count * sides * 3), 3);
    this.normals = new BufferAttribute(new Float32Array(count * sides * 3), 3);
    const shape = new BufferGeometry(), index: number[] = [];
    for (let i = 0; i < count - 1; i++) for (let j = 0; j < sides; j++) {
      const a = i * sides + j, b = i * sides + ((j + 1) % sides);
      index.push(a, a + sides, b, b, a + sides, b + sides);
    }
    shape.setIndex(index);
    shape.setAttribute('position', this.spots);
    shape.setAttribute('normal', this.normals);
    // Рисунок одежды меняется только вдоль трубы.
    shape.setAttribute('uv', new BufferAttribute(new Float32Array(Array.from({ length: count * sides }, (_, k) => [0.5, Math.floor(k / sides) / (count - 1)]).flat()), 2));
    this.mesh = new Mesh(shape, material);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
  }

  /** thick - радиус трубы в каждой точке. */
  bend(thick: (i: number) => number) {
    const { points, sides } = this, last = points.length - 1;
    for (let i = 0; i <= last; i++) {
      along.subVectors(points[Math.min(last, i + 1)]!, points[Math.max(0, i - 1)]!).normalize();
      // У вертикальной трубы берём другую опору, иначе она перекрутится.
      side.set(0, 0, 1).cross(along);
      if (side.lengthSq() < 0.05) side.set(1, 0, 0).cross(along);
      side.normalize();
      up.crossVectors(side, along);
      const p = points[i]!, r = thick(i);
      for (let j = 0; j < sides; j++) {
        const a = (j / sides) * Math.PI * 2, c = Math.cos(a), n = Math.sin(a), k = i * sides + j;
        const x = side.x * c + up.x * n, y = side.y * c + up.y * n, z = side.z * c + up.z * n;
        this.normals.setXYZ(k, x, y, z);
        this.spots.setXYZ(k, p.x + x * r, p.y + y * r, p.z + z * r);
      }
    }
    this.spots.needsUpdate = this.normals.needsUpdate = true;
  }
}
