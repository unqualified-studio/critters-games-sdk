import { PLAYER_COLORS } from '@critters/sdk/client';

type Fan = { x: number; row: number; look: number; team: number; seed: number; joy: number };
const ROWS = 6, CELL = 64, LOOKS = 6;
const TONES = ['#666fae', '#59619b', '#4d5488', '#414776', '#363b64', '#2c3154'];

/**
 * Трибуны позади ринга: плоские силуэты на обычном холсте. Нарочно приглушены и чуть размыты,
 * чтобы взгляд оставался на бойцах. Рисуются 20 раз в секунду и почти ничего не стоят.
 */
export class Backdrop {
  private g: CanvasRenderingContext2D;
  private fans: Fan[] = [];
  private sprites: HTMLCanvasElement[][] = [];
  private flashes: { x: number; y: number; life: number }[] = [];
  private last = 0;
  private wave = -99;
  private canvas: HTMLCanvasElement;
  private teams: readonly number[];
  private still: boolean;

  constructor(canvas: HTMLCanvasElement, teams: readonly number[], still: boolean) {
    this.canvas = canvas;
    this.teams = teams;
    this.still = still;
    this.g = canvas.getContext('2d')!;
    for (let row = 0; row < ROWS; row++) for (let i = -9; i <= 9; i++) {
      const n = this.fans.length;
      this.fans.push({ x: i + (row % 2) / 2, row, look: (n * 5 + row) % LOOKS, team: teams[(n * 3 + row) % teams.length]!, seed: (n * 0.618) % 1, joy: 0 });
    }
    // По две позы на каждый ряд и вид: руки внизу и руки вверх.
    for (let row = 0; row < ROWS; row++) this.sprites.push(Array.from({ length: LOOKS * 2 * teams.length }, (_, k) => this.sprite(TONES[row]!, k % LOOKS, Math.floor(k / LOOKS) % 2 === 1, teams[Math.floor(k / LOOKS / 2)]!)));
  }

  private sprite(tone: string, look: number, up: boolean, team: number) {
    const c = Object.assign(document.createElement('canvas'), { width: CELL * 2, height: CELL * 2.4 }), g = c.getContext('2d')!;
    g.scale(2, 2);
    g.translate(CELL / 2, 34);
    // Кверху светлее: так ряды не сливаются.
    const shade = g.createLinearGradient(0, -22, 0, 46);
    shade.addColorStop(0, tone);
    shade.addColorStop(1, '#1b1f38');
    g.fillStyle = g.strokeStyle = shade;
    g.lineCap = g.lineJoin = 'round';
    g.lineWidth = 7;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(s * 13, 20);
      if (up) g.quadraticCurveTo(s * 25, 8, s * 20, -16);
      else g.quadraticCurveTo(s * 21, 28, s * 15, 42);
      g.stroke();
    }
    g.beginPath();
    g.roundRect(-16, 13, 32, 50, 13);
    g.arc(0, 0, 11, 0, 7);
    g.fill();
    g.beginPath();
    if (look === 0) g.roundRect(-13, -14, 26, 7, 3), g.roundRect(-8, -22, 16, 12, 4);
    else if (look === 1) g.arc(0, -13, 7, 0, 7);
    else if (look === 2) g.ellipse(0, 1, 15, 14, 0, Math.PI, 0), g.roundRect(-15, 0, 6, 15, 3), g.roundRect(9, 0, 6, 15, 3);
    else if (look === 3) g.moveTo(-11, -4), g.lineTo(-8, -18), g.lineTo(-2, -10), g.lineTo(3, -20), g.lineTo(6, -10), g.lineTo(12, -15), g.lineTo(11, -2);
    else if (look === 4) g.roundRect(-11, -13, 27, 6, 3), g.arc(0, -4, 11.5, Math.PI, 0);
    g.fill();
    // Полоса на майке цвета своего бойца, тоже приглушённый.
    if (look % 2 === 0) {
      g.globalAlpha = 0.5;
      g.fillStyle = PLAYER_COLORS[team % PLAYER_COLORS.length]!;
      g.beginPath();
      g.roundRect(-14, 17, 28, 8, 3);
      g.fill();
    }
    return c;
  }

  react(team: number, power: number) { for (const f of this.fans) if (f.team === team) f.joy = Math.max(f.joy, power * (0.5 + f.seed * 0.7)); }
  /** Кто-то упал: вспышки фотоаппаратов. */
  flash() { if (!this.still) for (let i = 0; i < 5; i++) this.flashes.push({ x: Math.random(), y: Math.random(), life: 0.1 + i * 0.11 }); }

  /** floor - где на экране дальний край ринга. shift - насколько сместилась камера, zoom - её приближение. */
  draw(w: number, h: number, floor: number, shift: number, zoom: number, time: number) {
    if (time - this.last < 0.05) return;
    const dt = Math.min(0.2, time - this.last), { canvas, g, still } = this;
    this.last = time;
    const W = Math.round(w * 0.8), H = Math.round(h * 0.8);
    if (canvas.width !== W || canvas.height !== H) Object.assign(canvas, { width: W, height: H });
    g.setTransform(0.8, 0, 0, 0.8, 0, 0);
    g.clearRect(0, 0, w, h);
    const glow = g.createRadialGradient(w / 2, floor, 10, w / 2, floor, Math.max(w, 420) * 0.8);
    glow.addColorStop(0, '#4b4688');
    glow.addColorStop(0.55, '#2a2c56');
    glow.addColorStop(1, 'rgb(24 27 46 / 0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, w, h);

    if (time - this.wave > 14) this.wave = time;
    const front = (time - this.wave) * 6 - 11;
    // Дальние ряды рисуем первыми. Ближние крупнее и сильнее сдвигаются за камерой.
    for (let row = ROWS - 1; row >= 0; row--) {
      const size = Math.min(1.25, zoom) * (50 - row * 3.4), y = floor - size * 0.35 - row * size * 0.72, slide = shift * (1 - row * 0.1);
      for (const f of this.fans) {
        if (f.row !== row) continue;
        const x = w / 2 + f.x * size * 0.98 - slide;
        if (x < -size || x > w + size) continue;
        f.joy = Math.max(0, f.joy - dt * 0.8);
        const roll = still ? 0 : Math.max(0, 1 - Math.abs(f.x - front) / 1.6), joy = Math.min(1, f.joy);
        const beat = still ? 0 : Math.abs(Math.sin(time * (2.2 + f.seed + joy * 5) + f.seed * 9));
        const pose = joy > 0.25 || roll > 0.35 || (!still && Math.sin(time * 0.7 + f.seed * 40) > 0.86) ? 1 : 0;
        const img = this.sprites[row]![this.teams.indexOf(f.team) * LOOKS * 2 + pose * LOOKS + f.look]!;
        const lift = beat * size * (0.05 + joy * 0.24) + roll * size * 0.25;
        g.drawImage(img, x - size / 2, y - lift - size * 0.6, size, size * 1.2);
      }
    }
    // Лучи прожекторов.
    g.globalCompositeOperation = 'lighter';
    for (const [i, color] of ['#7f8cff', '#ff9a6c', '#b58bff'].entries()) {
      const top = w * (0.12 + i * 0.38), end = top + (still ? 0 : Math.sin(time * 0.5 + i * 2.1) * w * 0.22), ray = g.createLinearGradient(0, 0, 0, floor + 20);
      ray.addColorStop(0, `${color}42`);
      ray.addColorStop(1, `${color}00`);
      g.fillStyle = ray;
      g.beginPath();
      g.moveTo(top - 8, 0);
      g.lineTo(top + 8, 0);
      g.lineTo(end + 70, floor + 20);
      g.lineTo(end - 70, floor + 20);
      g.fill();
    }
    for (const f of this.flashes) {
      f.life -= dt;
      if (f.life > 0.1) continue;
      const x = f.x * w, y = floor * (0.25 + f.y * 0.6), spark = g.createRadialGradient(x, y, 0, x, y, 24);
      spark.addColorStop(0, '#fff');
      spark.addColorStop(0.25, 'rgb(255 255 255 / .5)');
      spark.addColorStop(1, 'rgb(255 255 255 / 0)');
      g.fillStyle = spark;
      g.fillRect(x - 24, y - 24, 48, 48);
    }
    this.flashes = this.flashes.filter((f) => f.life > 0);
    g.globalCompositeOperation = 'source-over';
  }
}
