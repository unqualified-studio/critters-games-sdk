import { BoxGeometry, type BufferGeometry, CapsuleGeometry, Color, ConeGeometry, Group, InstancedMesh, type Material, Matrix4, MeshBasicMaterial, MeshLambertMaterial, Quaternion, SphereGeometry, Vector3 } from 'three';
import { PLAYER_COLORS } from '@critters/sdk/client';

type Fan = { x: number; y: number; z: number; team: number; kind: number; seed: number; flag: boolean; /** Сколько ещё радуется и грустит. */ joy: number; sad: number };
const SKIP = new Matrix4().makeScale(0, 0, 0);
const spin = new Quaternion(), tilt = new Quaternion(), size = new Vector3(), place = new Vector3(), X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);

/** Болельщики: такие же зверьки, каждый за своего. Всё рисуется партиями, поэтому почти ничего не стоит. */
export class Crowd {
  readonly group = new Group();
  private fans: Fan[] = [];
  private parts: Record<'body' | 'round' | 'sharp' | 'white' | 'ink' | 'mouth' | 'arm' | 'stick' | 'flag' | 'flash', InstancedMesh>;
  private flashes: { fan: number; life: number }[] = [];
  private wave = -9;
  private still: boolean;

  constructor(half: number, teams: readonly number[], still: boolean) {
    this.still = still;
    const seat = (x: number, y: number, z: number) => {
      const i = this.fans.length, team = teams[(i * 7 + Math.floor(i / 5)) % teams.length]!;
      this.fans.push({ x, y, z, team, kind: team % 4, seed: (i * 0.618) % 1, flag: i % 6 === 2, joy: 0, sad: 0 });
    };
    for (let row = 0; row < 4; row++) for (let i = -6; i <= 6; i++) seat(i * 1.5 + (row % 2) * 0.75, -0.2 + row * 0.95, -half - 2 - row * 1.35);
    for (const s of [-1, 1]) for (let row = 0; row < 2; row++) for (let i = 0; i < 6; i++) seat(s * (half + 2 + row * 1.4), -0.3 + row * 0.9, -half + 0.4 + i * 1.6 + row * 0.7);
    const n = this.fans.length, soft = () => new MeshLambertMaterial(), flat = (color: string) => new MeshBasicMaterial({ color });
    const make = (shape: BufferGeometry, material: Material, count: number) => {
      const m = new InstancedMesh(shape, material, count);
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    };
    const ball = new SphereGeometry(1, 16, 12);
    this.parts = {
      body: make(new CapsuleGeometry(0.42, 0.5, 5, 16), soft(), n), round: make(ball, soft(), n * 2), sharp: make(new ConeGeometry(0.13, 0.4, 10), soft(), n * 2),
      white: make(ball, flat('#e6e8f5'), n * 2), ink: make(ball, flat('#14151b'), n * 2), mouth: make(ball, flat('#14151b'), n), arm: make(new CapsuleGeometry(0.085, 0.5, 4, 8), soft(), n * 2),
      stick: make(new BoxGeometry(0.05, 1.1, 0.05), flat('#cfd3ea'), n), flag: make(new BoxGeometry(0.75, 0.45, 0.03), soft(), n), flash: make(ball, flat('#ffffff'), 8),
    };
    this.fans.forEach((f, i) => {
      // Дальние ряды темнее, чтобы не спорить с бойцами.
      const dim = new Color(PLAYER_COLORS[f.team % PLAYER_COLORS.length]).lerp(new Color('#2b2f52'), 0.5 + Math.max(0, -f.z - half - 2) * 0.07), horn = f.kind === 0 ? new Color('#b8a688') : dim;
      this.parts.body.setColorAt(i, dim);
      this.parts.flag.setColorAt(i, new Color(PLAYER_COLORS[f.team % PLAYER_COLORS.length]));
      for (const k of [0, 1]) {
        this.parts.round.setColorAt(i * 2 + k, f.kind === 1 ? new Color('#c9ab3a') : dim);
        this.parts.sharp.setColorAt(i * 2 + k, horn);
        this.parts.arm.setColorAt(i * 2 + k, dim);
      }
    });
  }

  /** Боец команды попал или упал: свои радуются, а за упавшего переживают. */
  react(team: number, kind: 'joy' | 'sad', power: number) {
    for (const f of this.fans) {
      if (f.team === team) f[kind] = Math.max(f[kind], power * (0.7 + f.seed * 0.6));
      else if (kind === 'sad') f.joy = Math.max(f.joy, power * 0.5 * f.seed);
    }
    if (kind === 'sad' && !this.still) for (let i = 0; i < 4; i++) this.flashes.push({ fan: Math.floor(Math.random() * this.fans.length), life: 0.12 + i * 0.13 });
  }

  /** look - куда смотреть: на середину драки. */
  update(look: { x: number; z: number }, dt: number, time: number) {
    const { parts, still } = this, m = new Matrix4();
    // Раз в несколько секунд по трибунам прокатывается волна.
    if (time - this.wave > 13) this.wave = time;
    const front = (time - this.wave) * 7 - 12;
    this.fans.forEach((f, i) => {
      f.joy = Math.max(0, f.joy - dt * 0.75);
      f.sad = Math.max(0, f.sad - dt * 0.6);
      const joy = Math.min(1, f.joy), sad = Math.min(1, f.sad), roll = Math.max(0, 1 - Math.abs(f.x - front) / 1.8);
      const beat = still ? 0 : Math.abs(Math.sin(time * (3.2 + f.seed * 1.6 + joy * 3) + f.seed * 9));
      const y = f.y + beat * (0.07 + joy * 0.55) + (still ? 0 : roll * 0.55) - sad * 0.16;
      const turn = Math.atan2(look.x - f.x, look.z - f.z), rock = still ? 0 : Math.sin(time * 2.2 + f.seed * 7) * 0.09;
      spin.setFromAxisAngle(Y, turn).multiply(tilt.setFromAxisAngle(Z, rock)).multiply(tilt.setFromAxisAngle(X, sad * 0.25));
      const base = new Matrix4().compose(place.set(f.x, y, f.z), spin, size.set(1, 1 + beat * joy * 0.12 - sad * 0.08, 1));
      const set = (part: InstancedMesh, at: number, x: number, up: number, z: number, sx: number, sy: number, sz: number, tz = 0) =>
        part.setMatrixAt(at, m.compose(place.set(x, up, z), tilt.setFromAxisAngle(Z, tz), size.set(sx, sy, sz)).premultiply(base));
      parts.body.setMatrixAt(i, base);
      const blink = (time * 0.31 + f.seed * 5) % 1 > 0.96 ? 0.15 : 1, one = f.kind === 3, frog = f.kind === 2;
      for (const k of [0, 1]) {
        const s = k ? 1 : -1, id = i * 2 + k;
        if (f.kind === 1) k ? parts.round.setMatrixAt(id, SKIP) : set(parts.round, id, 0, 0.88, 0, 0.1, 0.1, 0.1);
        else if (frog) set(parts.round, id, s * 0.23, 0.58, 0.02, 0.19, 0.19, 0.19);
        else parts.round.setMatrixAt(id, SKIP);
        if (f.kind === 0) set(parts.sharp, id, s * 0.29, 0.68, 0, 1, 1, 1, -s * 0.35);
        else if (one) set(parts.sharp, id, s * 0.16, 0.76, 0, 1, 1, 1, -s * 0.3);
        else if (f.kind === 1 && !k) set(parts.sharp, id, 0, 0.72, 0, 0.35, 0.7, 0.35);
        else parts.sharp.setMatrixAt(id, SKIP);
        const r = one ? 0.2 : 0.13, ex = one ? 0 : s * (frog ? 0.23 : 0.17), ey = frog ? 0.6 : 0.3, ez = frog ? 0.14 : 0.35;
        if (one && k) { parts.white.setMatrixAt(id, SKIP); parts.ink.setMatrixAt(id, SKIP); }
        else {
          set(parts.white, id, ex, ey, ez, r, r * blink, r * 0.6);
          set(parts.ink, id, ex, ey - sad * 0.04, ez + r * 0.45, r * 0.5, r * 0.5 * blink, r * 0.3);
        }
        // Руки вверх, когда свой попал, и хлопают в ожидании.
        const lift = Math.max(joy, still ? 0 : roll, f.flag && k ? 0.75 : 0), wag = still ? 0 : Math.sin(time * 11 + f.seed * 9 + k) * 0.35 * lift;
        set(parts.arm, id, s * (0.47 + lift * 0.06), 0.02 + lift * 0.5, 0.12, 1, 1, 1, s * (2.7 * (1 - lift) - 0.35) + wag);
      }
      const open = Math.max(joy, roll * 0.7);
      set(parts.mouth, i, 0, 0.04, 0.4, 0.09 + open * 0.05, 0.03 + open * 0.1 + sad * 0.05, 0.05);
      if (f.flag) {
        const swing = still ? 0 : Math.sin(time * (3 + joy * 7) + f.seed * 6) * (0.22 + joy * 0.35);
        set(parts.stick, i, 0.62 - swing * 0.5, 1.15, 0.12, 1, 1, 1, swing);
        set(parts.flag, i, 0.98 - swing * 1.1, 1.45, 0.12, 1, 1, 1, swing + (still ? 0 : Math.sin(time * 9 + i) * 0.08));
      } else { parts.stick.setMatrixAt(i, SKIP); parts.flag.setMatrixAt(i, SKIP); }
    });
    this.flashes = this.flashes.filter((f) => (f.life -= dt) > 0).slice(0, 8);
    for (let i = 0; i < 8; i++) {
      const f = this.flashes[i], at = f && this.fans[f.fan]!;
      parts.flash.setMatrixAt(i, at && f.life < 0.12 ? m.makeScale(0.28, 0.28, 0.28).setPosition(at.x, at.y + 0.5, at.z + 0.6) : SKIP);
    }
    for (const p of Object.values(parts)) p.instanceMatrix.needsUpdate = true;
  }
}
