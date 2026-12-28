import { type BufferAttribute, CanvasTexture, CapsuleGeometry, CatmullRomCurve3, Color, CylinderGeometry, DirectionalLight, HemisphereLight, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshPhysicalMaterial, NeutralToneMapping, PCFShadowMap, PMREMGenerator, PerspectiveCamera, PlaneGeometry, RingGeometry, SRGBColorSpace, Scene, SphereGeometry, TubeGeometry, Vector3, WebGLRenderer } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { BEST_REACH } from '../shared/sim.ts';
import { starShape } from './heroes.ts';

const ELEVATION = 0.66;
const SPARKS = 170;
const mat = (color: string, roughness = 0.5) => new MeshPhysicalMaterial({ color, roughness, clearcoat: 0.4, clearcoatRoughness: 0.35 });
export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

type Spark = { p: Vector3; v: Vector3; life: number; size: number; /** Конфетти падает медленно и кружится. */ light: boolean; color: string };

/** Ринг, свет, искры и камера. */
export class Arena {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(34, 1, 1, 90);
  private renderer: WebGLRenderer;
  private sparks: Spark[] = [];
  private stars: InstancedMesh;
  private reach: { mesh: Mesh; paint: MeshBasicMaterial };
  private ropes: { mesh: Mesh; home: Float32Array; side: number; soft: number }[] = [];
  /** Натяжение каната с каждой стороны: насколько вытянут, как быстро движется и в каком месте. */
  private pull = [0, 1, 2, 3].map(() => ({ out: 0, v: 0, at: 0, held: false, moving: false }));
  private view = { x: 0, z: 0, wide: 5.5, deep: 5.5 };
  private shake = 0;
  private bulbs!: InstancedMesh;
  private party = 0;
  private colors: string[] = [];
  private half: number;
  private size = '';
  private sun: DirectionalLight;
  /** Качество: 0 - полное, 3 - самое простое. Снижаем сами, если телефон не успевает. */
  private level = 0;
  private slow = 0;

  constructor(canvas: HTMLCanvasElement, half: number) {
    this.half = half;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.view.wide = this.view.deep = half + 1.2;
    const { scene } = this;
    // Отражения комнаты дают блики, как на виниловых игрушках.
    const studio = new PMREMGenerator(this.renderer);
    scene.environment = studio.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.42;
    studio.dispose();
    this.renderer.toneMapping = NeutralToneMapping;
    scene.add(new HemisphereLight('#e6ebff', '#7a4a6c', 0.75));
    const sun = new DirectionalLight('#fff0d6', 2.5), rim = new DirectionalLight('#7f8cff', 1.6);
    sun.position.set(-4, 13, 6);
    rim.position.set(5, 6, -9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1536, 1536);
    Object.assign(sun.shadow.camera, { left: -7.5, right: 7.5, top: 7.5, bottom: -7.5, near: 2, far: 28 });
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 3;
    scene.add(rim);
    this.sun = sun;
    scene.add(sun);
    this.ring();
    this.stars = new InstancedMesh(starShape, new MeshBasicMaterial({ color: '#ffffff' }), SPARKS);
    this.stars.frustumCulled = false;
    for (let i = 0; i < SPARKS; i++) this.stars.setColorAt(i, new Color('#fff'));
    this.stars.count = 0;
    scene.add(this.stars);
    const paint = new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false });
    this.reach = { paint, mesh: new Mesh(new RingGeometry(BEST_REACH - 0.08, BEST_REACH + 0.08, 72).rotateX(-Math.PI / 2), paint) };
    // Тёмная кайма: иначе круг теряется на светлом полу.
    this.reach.mesh.add(new Mesh(new RingGeometry(BEST_REACH - 0.14, BEST_REACH + 0.14, 72).rotateX(-Math.PI / 2).translate(0, -0.01, 0), new MeshBasicMaterial({ color: '#2a1a2e', transparent: true, opacity: 0.4, depthWrite: false })));
    scene.add(this.reach.mesh);
  }

  private ring() {
    const { scene, half } = this, wide = half * 2 + 1.1;
    const base = new Mesh(new RoundedBoxGeometry(wide, 1.1, wide, 3, 0.18), mat('#f0561d'));
    base.position.y = -0.58;
    const canvas = Object.assign(document.createElement('canvas'), { width: 1024, height: 1024 });
    const g = canvas.getContext('2d')!;
    const glow = g.createRadialGradient(512, 512, 60, 512, 512, 720);
    glow.addColorStop(0, '#fff3da');
    glow.addColorStop(0.55, '#f0d9ae');
    glow.addColorStop(1, '#cf9d6a');
    g.fillStyle = glow;
    g.fillRect(0, 0, 1024, 1024);
    g.lineJoin = 'round';
    g.strokeStyle = '#e8794a';
    g.lineWidth = 14;
    g.strokeRect(66, 66, 892, 892);
    g.beginPath();
    g.arc(512, 512, 262, 0, 7);
    g.fillStyle = '#ef6a35';
    g.fill();
    g.lineWidth = 12;
    g.strokeStyle = '#fff3da';
    g.beginPath();
    g.arc(512, 512, 236, 0, 7);
    g.stroke();
    g.fillStyle = g.strokeStyle = '#fff3da';
    g.lineWidth = 30;
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 78 : 158, a = (Math.PI * i) / 5 - Math.PI / 2;
      g.lineTo(512 + Math.cos(a) * r, 522 + Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
    g.stroke();
    const paint = new CanvasTexture(canvas);
    paint.colorSpace = SRGBColorSpace;
    paint.anisotropy = 4;
    const floor = new Mesh(new PlaneGeometry(half * 2, half * 2), new MeshLambertMaterial({ map: paint }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(base, floor);
    // Борт с названием и бегущими огнями.
    const sign = Object.assign(document.createElement('canvas'), { width: 1024, height: 96 }), q = sign.getContext('2d')!;
    q.font = '900 74px Critters, system-ui, sans-serif';
    q.textAlign = 'center';
    q.textBaseline = 'middle';
    q.fillStyle = '#fff3da';
    q.fillText('РЕЗИНОВЫЙ БОКС', 512, 52, 1000);
    const text = new CanvasTexture(sign);
    text.colorSpace = SRGBColorSpace;
    text.anisotropy = 4;
    const board = new Mesh(new PlaneGeometry(6.4, 0.6), new MeshBasicMaterial({ map: text, transparent: true }));
    board.position.set(0, -0.62, wide / 2 + 0.01);
    scene.add(board);
    this.bulbs = new InstancedMesh(new SphereGeometry(0.075, 10, 8), new MeshBasicMaterial(), 26);
    for (let i = 0; i < 26; i++) this.bulbs.setMatrixAt(i, new Matrix4().makeTranslation(((i + 0.5) / 26 - 0.5) * (wide - 0.4), -0.16, wide / 2 + 0.02));
    for (let i = 0; i < 26; i++) this.bulbs.setColorAt(i, new Color('#fff'));
    this.bulbs.frustumCulled = false;
    scene.add(this.bulbs);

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
        const mesh = new Mesh(new TubeGeometry(line, 48, 0.045, 6), mat(color, 0.5));
        scene.add(mesh);
        this.ropes.push({ mesh, home: (mesh.geometry.getAttribute('position').array as Float32Array).slice(), side: i, soft: y > 1 ? 0.88 : y > 0.6 ? 1 : 0.8 });
      }
    });
  }

  burst(x: number, y: number, z: number, power: number, colors: readonly string[]) {
    const n = Math.round(5 + power * 9);
    for (let i = 0; i < n; i++) {
      if (this.sparks.length >= SPARKS) this.sparks.shift();
      const a = Math.random() * Math.PI * 2, v = 2 + Math.random() * 5 * power;
      this.sparks.push({ p: new Vector3(x, y, z), v: new Vector3(Math.cos(a) * v, 2 + Math.random() * 4, Math.sin(a) * v), life: 0.45 + Math.random() * 0.35, size: 0.06 + Math.random() * 0.09, light: false, color: colors[i % colors.length]! });
    }
  }
  jolt(power: number) { if (!calm) this.shake = Math.max(this.shake, power); }
  /** Конфетти победителю. */
  celebrate(colors: readonly string[]) { this.party = calm ? 0 : 3.2; this.colors = [...colors, '#ffffff', '#ffd93b', '#c6f432']; }
  /** Круг удара под своим бойцом. power - сила замаха: белый только толкнёт, жёлтый отбросит, красный уложит. */
  aim(x: number, z: number, power: number | null, dt: number) {
    const { mesh, paint } = this.reach, ease = 1 - Math.exp(-dt * 12);
    mesh.position.set(x, 0.03, z);
    paint.opacity += ((power === null ? 0 : power >= 1 ? 1 : power >= 0.4 ? 0.95 : 0.55) - paint.opacity) * ease;
    paint.color.lerp(new Color(power === null || power < 0.4 ? '#ffffff' : power < 1 ? '#ffb400' : '#e3001f'), ease);
    mesh.visible = paint.opacity > 0.01;
  }

  /** Кто давит на канаты: сторона 0 - дальняя, дальше по часовой, at - место от -1 до 1, out - насколько вытянул. */
  lean(contacts: readonly { side: number; at: number; out: number }[], dt: number) {
    this.pull.forEach((p, side) => {
      const c = contacts.filter((x) => x.side === side).sort((a, b) => b.out - a.out)[0];
      p.held = !!c;
      if (c) {
        p.v = 0;
        p.out += (c.out - p.out) * (1 - Math.exp(-dt * 40));
        p.at += (c.at - p.at) * (1 - Math.exp(-dt * 30));
        return;
      }
      // Отпустили: канат звенит, пока не успокоится.
      for (let i = 0, n = Math.max(1, Math.round(dt * 240)), h = dt / n; i < n; i++) {
        p.v += (-p.out * 900 - p.v * 7) * h;
        p.out += p.v * h;
      }
    });
  }

  private keepUp(dt: number) {
    // Одиночные заминки не считаем, только когда медленно подряд.
    this.slow = dt > 0.026 ? this.slow + dt : Math.max(0, this.slow - dt * 3);
    if (this.slow < 1.2 || this.level === 3) return;
    this.slow = 0;
    this.level++;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, [2, 1.4, 1, 0.8][this.level]!));
    if (this.level === 3) this.sun.castShadow = false;
    this.size = '';
  }

  /** free - сколько пикселей снизу занято кнопками. */
  draw(spots: readonly { x: number; z: number }[], dt: number, time: number, w: number, h: number, free: number) {
    this.keepUp(dt);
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
    const max = half + 1.5, reach = (v: number[]) => [(Math.min(...v) + Math.max(...v)) / 2, Math.min(max, Math.max(3.6, (Math.max(...v) - Math.min(...v)) / 2 + 2.6))] as const;
    const [x, wide] = spots.length ? reach(xs) : [0, max], [z, deep] = spots.length ? reach(zs) : [0, max];
    const keep = (v: number, by: number) => Math.max(by - max, Math.min(max - by, v));
    view.wide += (wide - view.wide) * ease;
    view.deep += (deep - view.deep) * ease;
    view.x += (keep(x, wide) - view.x) * ease;
    view.z += (keep(z, deep) - view.z) * ease;
    const tall = Math.tan((camera.fov * Math.PI) / 360), usable = tall * Math.max(0.35, (h - free) / h);
    const far = Math.max(view.wide / (tall * camera.aspect), (view.deep * Math.sin(ELEVATION) + 1.75) / usable) + view.deep * Math.cos(ELEVATION) * 0.75;
    this.shake *= Math.exp(-dt * 7);
    const sx = Math.sin(time * 71) * this.shake * 0.3, sy = Math.cos(time * 83) * this.shake * 0.3;
    camera.position.set(view.x + sx, 0.95 + Math.sin(ELEVATION) * far + sy, view.z + Math.cos(ELEVATION) * far);
    camera.lookAt(view.x + sx, 0.95 + sy, view.z);

    const place = new Matrix4(), tint = new Color();
    for (let i = 0; i < this.bulbs.count; i++) this.bulbs.setColorAt(i, tint.set((i + (calm ? 0 : Math.floor(time * 5))) % 3 ? '#a8481d' : '#fff1b8'));
    this.bulbs.instanceColor!.needsUpdate = true;
    this.party -= dt;
    if (this.party > 0) for (let i = 0; i < 2; i++) {
      if (this.sparks.length >= SPARKS) this.sparks.shift();
      this.sparks.push({ p: new Vector3(view.x + (Math.random() - 0.5) * 8, 5.5, view.z + (Math.random() - 0.5) * 7), v: new Vector3(Math.random() - 0.5, -1, Math.random() - 0.5), life: 3, size: 0.08 + Math.random() * 0.06, light: true, color: this.colors[Math.floor(Math.random() * this.colors.length)]! });
    }

    for (const s of this.sparks) {
      s.life -= dt;
      if (s.light) s.v.y = -1.9 + Math.sin(time * 5 + s.size * 90) * 0.7;
      else s.v.y -= 14 * dt;
      s.p.addScaledVector(s.v, dt);
    }
    this.sparks = this.sparks.filter((s) => s.life > 0);
    this.stars.count = this.sparks.length;
    this.sparks.forEach((s, i) => this.stars.setMatrixAt(i, place.makeRotationY(time * 6 + i).scale(new Vector3().setScalar(s.size * Math.min(1, s.life * 4))).setPosition(s.p)));
    this.sparks.forEach((s, i) => this.stars.setColorAt(i, tint.set(s.color)));
    this.stars.instanceColor!.needsUpdate = true;
    this.stars.instanceMatrix.needsUpdate = true;

    this.pull.forEach((p, side) => {
      const still = !p.held && Math.abs(p.out) < 0.003 && Math.abs(p.v) < 0.05;
      if (still && !p.moving) return;
      p.moving = !still;
      const across = side % 2 ? 0 : 2, by = side === 0 || side === 3 ? -1 : 1, at = Math.max(-0.9, Math.min(0.9, p.at));
      for (const r of this.ropes) {
        if (r.side !== side) continue;
        const spot = r.mesh.geometry.getAttribute('position') as BufferAttribute;
        for (let i = 0; i < spot.count; i++) {
          // Натянут углом: от столбов прямо к спине, а у самой спины скруглён.
          const t = r.home[i * 3 + 2 - across]! / (half + 0.12), near = t < at ? (t + 1) / (at + 1) : (1 - t) / (1 - at);
          const round = Math.max(0, Math.min(1, near)), bend = round < 0.9 ? round : 0.9 + (round - 0.9) * (1 - (round - 0.9) * 5);
          spot.setComponent(i, across, r.home[i * 3 + across]! + by * bend * (still ? 0 : p.out) * r.soft);
        }
        spot.needsUpdate = true;
      }
    });
    this.renderer.render(this.scene, camera);
  }

  /** Для фона: где дальний край ринга, куда сместилась камера и насколько она близко. */
  horizon(w: number, h: number) {
    const back = new Vector3(this.view.x, 0.2, -this.half - 0.6), near = this.project(back, w, h), side = this.project(back.clone().setX(this.view.x + 1), w, h);
    return { y: near.y, shift: this.view.x * (side.x - near.x) * 0.6, zoom: (side.x - near.x) / 34 };
  }

  /** Где точка на экране. */
  project(p: Vector3, w: number, h: number) {
    const v = p.clone().project(this.camera);
    return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h };
  }
}
