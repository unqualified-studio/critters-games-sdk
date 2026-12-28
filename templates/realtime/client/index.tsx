import '@critters/sdk/theme.css';
import { type GameClient, PLAYER_COLORS, connect, createPredictor } from '@critters/sdk/client';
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
  g.fillStyle = '#1f2633';
  g.beginPath();
  g.roundRect(0, 0, W, H, 8);
  g.fill();
  const s = world.state;
  if (!s) return;
  g.fillStyle = '#ffd93b';
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? STAR_R * 0.5 : STAR_R * 1.2, a = (Math.PI * i) / 5 - Math.PI / 2;
    g.lineTo(s.star.x + Math.cos(a) * r, s.star.y + Math.sin(a) * r);
  }
  g.fill();
  for (const p of client.players) {
    if (!s.bodies[p.id]) continue;
    const { x, y } = world.at(p.id);
    g.fillStyle = PLAYER_COLORS[p.color]!;
    g.beginPath();
    g.arc(x, y, R, 0, Math.PI * 2);
    g.fill();
    if (p.id === client.me.id) {
      g.strokeStyle = '#fff';
      g.lineWidth = 1.2;
      g.stroke();
    }
  }
})();
