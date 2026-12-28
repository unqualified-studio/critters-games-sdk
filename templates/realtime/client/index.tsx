import '@critters/sdk/theme.css';
import { type GameClient, connect, createPredictor } from '@critters/sdk/client';
import { type Point, type View, H, R, STAR_R, W, move } from '../shared/sim.ts';

const canvas = document.createElement('canvas');
canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none';
document.getElementById('root')!.append(canvas);
const g = canvas.getContext('2d')!;

const client: GameClient<View> = await connect<View>();
let target: Point | null = null;
let scale = 1, left = 0, top = 0;

const world = createPredictor<View, Point>(client, {
  step: move,
  input: (s) => target ?? { ...s.bodies[client.me.id]! },
  bodies: (s) => s.bodies,
});

/** Игроки на поле - их же аватарки. */
const faces = new Map(client.players.map((p) => [p.id, Object.assign(new Image(), { src: p.avatar })]));

const aim = (e: PointerEvent) => {
  const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));
  target = { x: clamp((e.clientX - left) / scale, W), y: clamp((e.clientY - top) / scale, H) };
};
canvas.onpointerdown = aim;
canvas.onpointermove = (e) => e.buttons && aim(e);
client.onEvent((e) => e.k === 'star' && client.haptic(e.by === client.me.id ? 'success' : 'light'));

(function draw() {
  requestAnimationFrame(draw);
  const dpr = devicePixelRatio, w = innerWidth, h = innerHeight;
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) Object.assign(canvas, { width: w * dpr, height: h * dpr });
  scale = Math.min((w - 24) / W, (h - 24) / H);
  left = (w - W * scale) / 2;
  top = (h - H * scale) / 2;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  g.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * left, dpr * top);
  const court = g.createLinearGradient(0, 0, 0, H);
  court.addColorStop(0, '#3f77ff');
  court.addColorStop(1, '#1546e0');
  g.fillStyle = court;
  g.beginPath();
  g.roundRect(0, 0, W, H, 9);
  g.fill();
  g.strokeStyle = 'rgb(255 255 255 / .22)';
  g.lineWidth = 1.2;
  g.beginPath();
  g.arc(W / 2, H / 2, 20, 0, Math.PI * 2);
  g.moveTo(0, H / 2);
  g.lineTo(W, H / 2);
  g.stroke();
  const s = world.state;
  if (!s) return;
  // Звезда покачивается, чтобы её было легче заметить.
  const swing = Math.sin(performance.now() / 260), size = STAR_R * (1.35 + swing * 0.1);
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? size * 0.55 : size, a = (Math.PI * i) / 5 - Math.PI / 2 + swing * 0.14;
    g.lineTo(s.star.x + Math.cos(a) * r, s.star.y + Math.sin(a) * r);
  }
  g.closePath();
  g.lineJoin = 'round';
  g.lineWidth = 1.6;
  g.fillStyle = g.strokeStyle = '#ffd93b';
  g.fill();
  g.stroke();
  for (const p of client.players) {
    if (!s.bodies[p.id]) continue;
    const { x, y } = world.at(p.id);
    g.fillStyle = p.id === client.me.id ? 'rgb(255 255 255 / .5)' : 'rgb(0 0 0 / .25)';
    g.beginPath();
    g.ellipse(x, y + R * 0.95, R, R * 0.35, 0, 0, Math.PI * 2);
    g.fill();
    g.save();
    g.beginPath();
    // Фото обрезаем по кругу, а рога и уши зверька остаются целиком.
    if (p.avatar.startsWith('data:')) g.rect(x - R * 2, y - R * 2, R * 4, R * 4);
    else g.arc(x, y, R, 0, Math.PI * 2);
    g.clip();
    const face = faces.get(p.id)!;
    if (face.complete && face.naturalWidth) g.drawImage(face, x - R * 1.15, y - R * 1.3, R * 2.3, R * 2.3);
    g.restore();
  }
})();
