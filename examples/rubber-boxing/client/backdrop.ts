import { PLAYER_COLORS } from '@critters/sdk/client';

type Fan = { x: number; row: number; look: number; team: number; seed: number; joy: number };
const ROWS = 6, CELL = 72, LOOKS = 9;
const NIGHT = [40, 44, 84];
const SKIN = ['#f3b58d', '#c5835a', '#f8cfb0', '#8d5a3c', '#e8b088'], HAIR = ['#38211a', '#d9a441', '#7a2f2a', '#20222e', '#b9bccb', '#a35b2a'];
const SHIRT = ['#6b7191', '#5f6b80', '#77738c', '#7b7a84', '#666c88', '#6d7c90'];
/** Чем дальше ряд, тем сильнее он тонет в темноте. */
const dim = (hex: string, row: number, more = 0) => {
  const k = Math.min(0.9, 0.42 + row * 0.085 + more), n = parseInt(hex.slice(1), 16);
  return `rgb(${[n >> 16, (n >> 8) & 255, n & 255].map((v, i) => Math.round(v * (1 - k) + NIGHT[i]! * k)).join(' ')})`;
};

/**
 * Трибуны позади ринга: плоские человечки на обычном холсте. Нарочно приглушены и нарисованы без лишней чёткости,
 * чтобы взгляд оставался на бойцах. Рисуются 20 раз в секунду и почти ничего не стоят.
 */
export class Backdrop {
  private g: CanvasRenderingContext2D;
  private fans: Fan[] = [];
  private sprites = new Map<string, HTMLCanvasElement>();
  private flashes: { x: number; y: number; life: number }[] = [];
  private last = 0;
  private wave = -99;
  private canvas: HTMLCanvasElement;
  private still: boolean;

  constructor(canvas: HTMLCanvasElement, teams: readonly number[], still: boolean) {
    this.canvas = canvas;
    this.still = still;
    this.g = canvas.getContext('2d')!;
    for (let row = 0; row < ROWS; row++) for (let i = -9; i <= 9; i++) {
      const n = this.fans.length;
      this.fans.push({ x: i + (row % 2) / 2, row, look: (n * 5 + row) % LOOKS, team: teams[(n * 3 + row) % teams.length]!, seed: (n * 0.618) % 1, joy: 0 });
    }
  }

  /** Человечек в одной из двух поз. Рисуем один раз и запоминаем. */
  private sprite({ row, look, team, seed }: Fan, up: boolean): HTMLCanvasElement {
    const key = `${row} ${look} ${team} ${Math.floor(seed * 30)} ${up}`, known = this.sprites.get(key);
    if (known) return known;
    const scale = row < 3 ? 1.6 : 1.1, c = Object.assign(document.createElement('canvas'), { width: CELL * scale, height: CELL * 1.3 * scale }), g = c.getContext('2d')!;
    const pick = (list: string[], k: number) => list[Math.floor(seed * 997 * k) % list.length]!;
    const skin = dim(pick(SKIN, 1), row), hair = dim(pick(HAIR, 3), row, 0.08), shirt = dim(pick(SHIRT, 7), row, 0.1), ours = dim(PLAYER_COLORS[team % PLAYER_COLORS.length]!, row, -0.06), dark = dim('#15172a', row), pale = dim('#ffffff', row, 0.04);
    const shape = (color: string, draw: () => void) => { g.fillStyle = color; g.beginPath(); draw(); g.fill(); };
    const line = (color: string, width: number, draw: () => void) => { g.strokeStyle = color; g.lineWidth = width; g.beginPath(); draw(); g.stroke(); };
    g.scale(scale, scale);
    g.translate(CELL / 2, 40);
    g.lineCap = g.lineJoin = 'round';

    // То, что держат в поднятой руке, рисуем позади.
    if (up && look === 1) {
      line(dim('#b98a5a', row), 2.5, () => { g.moveTo(21, 0); g.lineTo(21, -16); });
      shape(pale, () => g.roundRect(5, -37, 31, 20, 3));
      g.fillStyle = ours;
      g.font = '900 13px Critters, system-ui, sans-serif';
      g.textAlign = 'center';
      g.fillText('БЕЙ', 20.5, -22.5);
    } else if (look === 5) {
      line(pale, 2, () => { g.moveTo(up ? 21 : 20, 30); g.lineTo(up ? 24 : 27, up ? -36 : -12); });
      shape(ours, () => { const x = up ? 24 : 27, y = up ? -36 : -12; g.moveTo(x, y); g.lineTo(x - 21, y + 8); g.lineTo(x - 1, y + 16); });
    } else if (up && look === 4) shape(ours, () => { g.roundRect(13, -28, 15, 20, 5); g.roundRect(16, -42, 6.5, 20, 3); });
    if (look === 2) shape(hair, () => g.roundRect(-14, -9, 28, 32, 11));

    for (const s of [-1, 1]) {
      const both = up && (look !== 6 || s > 0);
      line(shirt, 7.5, () => { g.moveTo(s * 13, 21); if (both) g.quadraticCurveTo(s * 24, 14, s * 21, 1); else g.quadraticCurveTo(s * 20, 28, s * 15, 37); });
      shape(skin, () => g.arc(both ? s * 20 : s * 12, both ? -7 : 39, 4.6, 0, 7));
    }
    shape(shirt, () => g.roundRect(-16, 14, 32, 48, 12));
    // На майке полоса или номер цвета своего бойца.
    if (look % 3 === 0) shape(ours, () => g.rect(-16, 27, 32, 7));
    else if (look % 3 === 1) shape(ours, () => g.roundRect(-6, 25, 12, 12, 3));
    shape(skin, () => { g.roundRect(-4, 7, 8, 10, 3); g.ellipse(0, 0, 11.5, 12.5, 0, 0, 7); });

    // Лицо
    for (const s of [-1, 1]) {
      if (up && look % 2) line(dark, 1.7, () => { g.moveTo(s * 4.5 - 2, 0); g.quadraticCurveTo(s * 4.5, -3.5, s * 4.5 + 2, 0); });
      else shape(dark, () => g.arc(s * 4.5, -0.5, 1.6, 0, 7));
    }
    if (up) shape(dark, () => g.ellipse(0, 6, 3.6, 3.2, 0, 0, 7));
    else line(dark, 1.5, () => { g.moveTo(-3, 5.5); g.quadraticCurveTo(0, look % 2 ? 7.5 : 5.5, 3, 5.5); });

    // Причёски, шляпы и прочее
    const top = (from: number) => { g.arc(0, -1, 12.5, Math.PI + from, -from); };
    if (look === 0) shape(ours, () => { g.roundRect(-16, -12, 32, 4.5, 2); g.roundRect(-10, -23, 20, 13, 4); });
    else if (look === 1) shape(hair, () => { top(0.25); g.moveTo(6, -17); g.arc(0, -17, 6, 0, 7); });
    else if (look === 2) shape(hair, () => { g.arc(0, -1, 13, Math.PI + 0.1, -0.1); });
    else if (look === 3) shape(hair, () => { g.moveTo(-12, -3); g.lineTo(-10, -17); g.lineTo(-4, -11); g.lineTo(1, -20); g.lineTo(5, -11); g.lineTo(11, -16); g.lineTo(12, -3); g.quadraticCurveTo(0, -11, -12, -3); });
    else if (look === 4) shape(ours, () => { top(0.2); g.roundRect(-13, -7, 30, 4, 2); });
    else if (look === 5) shape(hair, () => { for (let a = -3.5; a < 0.5; a += 0.55) { const x = Math.cos(a) * 12, y = Math.sin(a) * 12 - 1; g.moveTo(x + 6, y); g.arc(x, y, 6, 0, 7); } });
    else if (look === 6) { shape(hair, () => top(0.3)); line(pale, 1.5, () => { g.moveTo(7, -0.5); g.arc(4.5, -0.5, 3.6, 0, 7); g.moveTo(-1, -0.5); g.arc(-4.5, -0.5, 3.6, 0, 7); }); }
    else if (look === 7) shape(hair, () => { g.moveTo(-11.5, 1); g.quadraticCurveTo(-10, 17, 0, 17); g.quadraticCurveTo(10, 17, 11.5, 1); g.quadraticCurveTo(6, 4, 0, 3); g.quadraticCurveTo(-6, 4, -11.5, 1); });
    else shape(hair, () => { top(0.15); for (const s of [-1, 1]) { g.moveTo(s * 15 + 5, -5); g.arc(s * 15, -5, 5.5, 0, 7); } });

    if (look === 6 && up) { shape(dark, () => g.roundRect(14, -22, 12, 18, 2.5)); shape(dim('#cfe6ff', row, -0.2), () => g.roundRect(15.5, -20, 9, 13, 1)); }
    if (look === 3 || look === 7) {
      // Попкорн. В радости рука с ним остаётся у груди.
      shape(pale, () => { g.moveTo(-8, 30); g.lineTo(8, 30); g.lineTo(6, 46); g.lineTo(-6, 46); });
      shape(ours, () => { g.rect(-4.5, 30, 3, 16); g.rect(1.5, 30, 3, 16); });
      shape(dim('#ffe9a8', row), () => { for (const [x, y] of [[-6, 29], [-2, 27], [2, 29], [6, 28], [0, 24]] as const) { g.moveTo(x + 3.4, y); g.arc(x, y, 3.4, 0, 7); } });
    }
    this.sprites.set(key, c);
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
    const W = Math.round(w), H = Math.round(h);
    if (canvas.width !== W || canvas.height !== H) Object.assign(canvas, { width: W, height: H });
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, w, h);
    const glow = g.createRadialGradient(w / 2, floor, 10, w / 2, floor, Math.max(w, 420) * 0.8);
    glow.addColorStop(0, '#454a66');
    glow.addColorStop(0.55, '#282c42');
    glow.addColorStop(1, 'rgb(24 27 46 / 0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, w, h);

    if (time - this.wave > 14) this.wave = time;
    const front = (time - this.wave) * 6 - 11;
    // Дальние ряды рисуем первыми. Ближние крупнее и сильнее сдвигаются за камерой.
    for (let row = ROWS - 1; row >= 0; row--) {
      const size = Math.min(1.25, zoom) * (56 - row * 3.6), y = floor - size * 0.35 - row * size * 0.72, slide = shift * (1 - row * 0.1);
      for (const f of this.fans) {
        if (f.row !== row) continue;
        const x = w / 2 + f.x * size * 0.92 - slide;
        if (x < -size || x > w + size) continue;
        f.joy = Math.max(0, f.joy - dt * 0.8);
        const roll = still ? 0 : Math.max(0, 1 - Math.abs(f.x - front) / 1.6), joy = Math.min(1, f.joy);
        const beat = still ? 0 : Math.abs(Math.sin(time * (2.2 + f.seed + joy * 5) + f.seed * 9));
        const pose = joy > 0.25 || roll > 0.35 || (!still && Math.sin(time * 0.7 + f.seed * 40) > 0.86) ? 1 : 0;
        const img = this.sprite(f, pose === 1);
        const lift = beat * size * (0.05 + joy * 0.24) + roll * size * 0.25;
        const wide = size * 1.12;
        g.save();
        g.translate(x, y - lift + size * 0.4);
        // Покачивается в такт, каждый по-своему.
        if (!still) g.rotate(Math.sin(time * (1.3 + f.seed) + f.seed * 20) * (0.035 + joy * 0.07));
        g.drawImage(img, -wide / 2, -wide * 0.98, wide, wide * 1.3);
        g.restore();
      }
    }
    // Ограждение перед первым рядом, дальше темнота зала.
    const rail = floor + 6, night = g.createLinearGradient(0, rail, 0, rail + 130);
    night.addColorStop(0, '#2a2f45');
    night.addColorStop(0.12, '#22263a');
    night.addColorStop(1, '#141724');
    g.fillStyle = night;
    g.fillRect(0, rail, w, h - rail);
    g.fillStyle = '#5a6180';
    g.fillRect(0, rail, w, 4);
    // Первые ряды перед рингом: видно только затылки.
    if (h > w) for (const [row, tone] of ['#2a2f47', '#1d2134'].entries()) {
      const size = w / (5.6 - row), y = h - size * (1.5 - row * 0.75), blob = (draw: () => void) => { g.beginPath(); draw(); g.fill(); };
      g.fillStyle = tone;
      for (let i = -1; i < 7; i++) {
        const x = (i + 0.5 + row * 0.5) * size, top = y + (still ? 0 : Math.sin(time * (1.5 + ((i + 1) % 3) * 0.3) + i * 2 + row) * size * 0.03), hat = (i + row * 2 + 7) % 4;
        blob(() => g.roundRect(x - size * 0.43, top + size * 0.24, size * 0.86, size * 1.8, size * 0.3));
        blob(() => g.ellipse(x, top, size * 0.24, size * 0.28, 0, 0, 7));
        if (hat === 0) { blob(() => g.roundRect(x - size * 0.36, top - size * 0.16, size * 0.72, size * 0.09, 4)); blob(() => g.roundRect(x - size * 0.21, top - size * 0.42, size * 0.42, size * 0.3, 8)); }
        else if (hat === 1) blob(() => g.arc(x, top - size * 0.34, size * 0.12, 0, 7));
        else if (hat === 2) for (const s of [-1, 1]) blob(() => g.arc(x + s * size * 0.27, top - size * 0.1, size * 0.11, 0, 7));
      }
    }
    // Лучи прожекторов.
    g.globalCompositeOperation = 'lighter';
    for (const [i, color] of ['#c9d2ff', '#fff1d6', '#c9d2ff'].entries()) {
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
