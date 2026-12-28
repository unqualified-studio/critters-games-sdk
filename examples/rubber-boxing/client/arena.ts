import { AmbientLight, BoxGeometry, BufferAttribute, CanvasTexture, CapsuleGeometry, CatmullRomCurve3, Color, CylinderGeometry, DirectionalLight, HemisphereLight, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, SRGBColorSpace, Scene, SphereGeometry, TubeGeometry, Vector3, WebGLRenderer } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { starShape } from './boxer.ts';

const ELEVATION = 0.78;
const SPARKS = 90;
const mat = (color: string, roughness = 0.7) => new MeshStandardMaterial({ color, roughness });
export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

type Spark = { p: Vector3; v: Vector3; life: number; size: number };

/** Ринг, свет, зрители, искры и камера. */
export class Arena {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(34, 1, 1, 90);
  private renderer: WebGLRenderer;
  private crowd: { mesh: InstancedMesh; eyes: InstancedMesh; seats: Vector3[] };
  private sparks: Spark[] = [];
  private stars: InstancedMesh;
  private ropes: { mesh: Mesh; home: Float32Array; side: number; shake: number }[] = [];
  private view = { x: 0, z: 0, wide: 5.5, deep: 5.5 };
  private shake = 0;
  private cheer = 0;
  private half: number;
  private size = '';

  constructor(canvas: HTMLCanvasElement, half: number) {
    this.half = half;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.view.wide = this.view.deep = half + 1;
    const { scene } = this;
    scene.add(new AmbientLight('#ffffff', 0.55), new HemisphereLight('#dfe6ff', '#7a4a6c', 1.35));
    const sun = new DirectionalLight('#fff3dc', 2.1);
    sun.position.set(-4, 13, 5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 2, far: 26 });
    sun.shadow.normalBias = 0.04;
    scene.add(sun);
    this.ring();
    this.crowd = this.people();
    this.stars = new InstancedMesh(starShape, new MeshBasicMaterial({ color: '#ffffff' }), SPARKS);
    this.stars.frustumCulled = false;
    for (let i = 0; i < SPARKS; i++) this.stars.setColorAt(i, new Color('#fff'));
    this.stars.count = 0;
    scene.add(this.stars);
  }

  private ring() {
    const { scene, half } = this, wide = half * 2 + 1.1;
    const base = new Mesh(new RoundedBoxGeometry(wide, 1.1, wide, 3, 0.18), mat('#f0561d'));
    base.position.y = -0.58;
    const canvas = Object.assign(document.createElement('canvas'), { width: 1024, height: 1024 });
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#e9d3ab';
    g.fillRect(0, 0, 1024, 1024);
    g.strokeStyle = '#d9bb84';
    g.lineWidth = 26;
    g.strokeRect(58, 58, 908, 908);
    g.beginPath();
    g.arc(512, 512, 250, 0, 7);
    g.stroke();
    g.fillStyle = '#d9bb84';
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 92 : 190, a = (Math.PI * i) / 5 - Math.PI / 2;
      g.lineTo(512 + Math.cos(a) * r, 526 + Math.sin(a) * r);
    }
    g.lineJoin = 'round';
    g.closePath();
    g.fill();
    g.stroke();
    const paint = new CanvasTexture(canvas);
    paint.colorSpace = SRGBColorSpace;
    paint.anisotropy = 4;
    const floor = new Mesh(new PlaneGeometry(half * 2, half * 2), new MeshStandardMaterial({ map: paint, roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(base, floor);

    const edge = half + 0.12, pads = ['#ff4f4a', '#ffffff', '#3f8cff', '#ffffff'];
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([x = 0, z = 0], i) => {
      const post = new Mesh(new CylinderGeometry(0.13, 0.13, 1.5, 14), mat('#39405e', 0.4));
      post.position.set(x * edge, 0.72, z * edge);
      const pad = new Mesh(new CapsuleGeometry(0.2, 0.75, 4, 14), mat(pads[i]!, 0.5));
      pad.position.set(x * edge, 0.8, z * edge);
      pad.castShadow = post.castShadow = true;
      scene.add(post, pad);
      const [nx = 0, nz = 0] = [[1, -1], [1, 1], [-1, 1], [-1, -1]][i]!;
      for (const [y, color] of [[0.45, '#3f8cff'], [0.82, '#ffffff'], [1.18, '#ff4f4a']] as const) {
        const line = new CatmullRomCurve3(Array.from({ length: 9 }, (_, k) => new Vector3(x * edge + ((nx - x) * edge * k) / 8, y, z * edge + ((nz - z) * edge * k) / 8)));
        const mesh = new Mesh(new TubeGeometry(line, 24, 0.045, 6), mat(color, 0.5));
        scene.add(mesh);
        this.ropes.push({ mesh, home: (mesh.geometry.getAttribute('position').array as Float32Array).slice(), side: i, shake: 0 });
      }
    });
  }

  private people() {
    const seats: Vector3[] = [], colors = ['#4a4f78', '#564a7d', '#3f5580', '#62507a'];
    for (let row = 0; row < 3; row++) for (let i = -6; i <= 6; i++) seats.push(new Vector3(i * 1.55 + (row % 2) * 0.75, -0.5 + row * 0.75, -this.half - 2.3 - row * 1.5));
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) for (let row = 0; row < 2; row++) seats.push(new Vector3(s * (this.half + 2.2 + row * 1.5), -0.7 + row * 0.6, -this.half + i * 1.6 + row * 0.7));
    const mesh = new InstancedMesh(new SphereGeometry(0.62, 18, 14), new MeshStandardMaterial({ roughness: 0.8 }), seats.length);
    const eyes = new InstancedMesh(new SphereGeometry(0.11, 10, 8), new MeshBasicMaterial({ color: '#cfd3ea' }), seats.length * 2);
    seats.forEach((_, i) => mesh.setColorAt(i, new Color(colors[(i * 7) % 4])));
    mesh.frustumCulled = eyes.frustumCulled = false;
    this.scene.add(mesh, eyes);
    return { mesh, eyes, seats };
  }

  burst(x: number, y: number, z: number, power: number, colors: readonly string[]) {
    const n = Math.round(5 + power * 9);
    for (let i = 0; i < n; i++) {
      if (this.sparks.length >= SPARKS) this.sparks.shift();
      const a = Math.random() * Math.PI * 2, v = 2 + Math.random() * 5 * power;
      this.sparks.push({ p: new Vector3(x, y, z), v: new Vector3(Math.cos(a) * v, 2 + Math.random() * 4, Math.sin(a) * v), life: 0.45 + Math.random() * 0.35, size: 0.07 + Math.random() * 0.1 });
    }
    this.sparks.forEach((_, i) => i >= this.sparks.length - n && this.stars.setColorAt(i, new Color(colors[i % colors.length])));
    this.stars.instanceColor!.needsUpdate = true;
  }
  jolt(power: number) { if (!calm) this.shake = Math.max(this.shake, power); }
  excite(power: number) { this.cheer = Math.min(1.4, this.cheer + power); }
  /** Боец налетел на канат. 0 - дальний, дальше по часовой. */
  rope(side: number, power: number) { for (const r of this.ropes) if (r.side === side) r.shake = Math.max(r.shake, Math.min(0.4, power)); }

  /** free - сколько пикселей снизу занято кнопками. */
  draw(spots: readonly { x: number; z: number }[], dt: number, time: number, w: number, h: number, free: number) {
    const { camera, view, half } = this;
    const size = `${w} ${h} ${free}`;
    if (size !== this.size) {
      this.size = size;
      this.renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.setViewOffset(w, h, 0, free / 2, w, h);
    }
    // Камера держит в кадре всех бойцов, но не приближается слишком близко.
    const xs = spots.map((s) => s.x), zs = spots.map((s) => s.z), ease = 1 - Math.exp(-dt * 2.2);
    const max = half + 0.75, reach = (v: number[]) => [(Math.min(...v) + Math.max(...v)) / 2, Math.min(max, Math.max(3.6, (Math.max(...v) - Math.min(...v)) / 2 + 2.5))] as const;
    const [x, wide] = spots.length ? reach(xs) : [0, max], [z, deep] = spots.length ? reach(zs) : [0, max];
    const keep = (v: number, by: number) => Math.max(by - max, Math.min(max - by, v));
    view.wide += (wide - view.wide) * ease;
    view.deep += (deep - view.deep) * ease;
    view.x += (keep(x, wide) - view.x) * ease;
    view.z += (keep(z, deep) - view.z) * ease;
    const tall = Math.tan((camera.fov * Math.PI) / 360), usable = tall * Math.max(0.35, (h - free) / h);
    const far = Math.max(view.wide / (tall * camera.aspect), (view.deep * Math.sin(ELEVATION) + 1.1) / usable) + view.deep * Math.cos(ELEVATION) * 0.75;
    this.shake *= Math.exp(-dt * 7);
    const sx = Math.sin(time * 71) * this.shake * 0.3, sy = Math.cos(time * 83) * this.shake * 0.3;
    camera.position.set(view.x + sx, 0.5 + Math.sin(ELEVATION) * far + sy, view.z + Math.cos(ELEVATION) * far);
    camera.lookAt(view.x + sx, 0.5 + sy, view.z);

    const place = new Matrix4();
    this.cheer = Math.max(0, this.cheer - dt * 0.7);
    this.crowd.seats.forEach((s, i) => {
      const y = s.y + (calm ? 0 : Math.abs(Math.sin(time * (3 + (i % 5) * 0.6) + i)) * (0.08 + this.cheer * 0.6));
      this.crowd.mesh.setMatrixAt(i, place.makeTranslation(s.x, y, s.z));
      for (const e of [0, 1]) this.crowd.eyes.setMatrixAt(i * 2 + e, place.makeTranslation(s.x + (e ? 0.2 : -0.2) - s.x * 0.012, y + 0.22, s.z + 0.54));
    });
    this.crowd.mesh.instanceMatrix.needsUpdate = this.crowd.eyes.instanceMatrix.needsUpdate = true;

    for (const s of this.sparks) {
      s.life -= dt;
      s.v.y -= 14 * dt;
      s.p.addScaledVector(s.v, dt);
    }
    this.sparks = this.sparks.filter((s) => s.life > 0);
    this.stars.count = this.sparks.length;
    this.sparks.forEach((s, i) => this.stars.setMatrixAt(i, place.makeRotationY(time * 6 + i).scale(new Vector3().setScalar(s.size * Math.min(1, s.life * 4))).setPosition(s.p)));
    this.stars.instanceMatrix.needsUpdate = true;

    for (const r of this.ropes) {
      if (r.shake < 0.004) continue;
      r.shake *= Math.exp(-dt * 5);
      const spot = r.mesh.geometry.getAttribute('position') as BufferAttribute, across = r.side % 2 ? 0 : 2, by = r.side === 0 || r.side === 3 ? -1 : 1;
      for (let i = 0; i < spot.count; i++) {
        const t = r.home[i * 3 + 2 - across]! / (half + 0.12);
        spot.setComponent(i, across, r.home[i * 3 + across]! + by * (1 - t * t) * Math.cos(time * 26) * r.shake);
      }
      spot.needsUpdate = true;
    }
    this.renderer.render(this.scene, camera);
  }

  /** Где точка на экране. */
  project(p: Vector3, w: number, h: number) {
    const v = p.clone().project(this.camera);
    return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h };
  }
}
