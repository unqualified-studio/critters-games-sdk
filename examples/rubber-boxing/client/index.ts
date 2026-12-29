import '@critters/sdk/theme.css';
import './style.css';
import { PLAYER_COLORS, connect, createPredictor } from '@critters/sdk/client';
import { type Hit, type Input, type Ring, step } from '../shared/sim.ts';
import { Arena, calm } from './arena.ts';
import { Backdrop } from './backdrop.ts';
import { BoxerView } from './boxer.ts';
import { createControls } from './controls.ts';
import { createHud } from './hud.ts';

const WORDS = ['БАМ!', 'ШМЯК!', 'БАЦ!', 'ХЛОП!', 'БУМ!'];
const root = document.getElementById('root')!;
root.innerHTML = '<canvas class="crowd"></canvas><canvas class="ring"></canvas><div class="over" aria-hidden="true"><svg class="mine" viewBox="0 0 26 20"><path d="M4 4h18L13 16z"/></svg></div>';
const canvas = root.querySelector<HTMLCanvasElement>('.ring')!, over = root.querySelector<HTMLElement>('.over')!, mine = root.querySelector<SVGElement>('.mine')!;

const client = await connect<Ring>();
const read = createControls(root.querySelector('.ring')!);
const hud = createHud(root, client);
const me = client.me.id;

const world = createPredictor<Ring, Input>(client, {
  step,
  input: read,
  // Предсказатель сглаживает плоские точки: наш z для него - y.
  bodies: (s) => Object.fromEntries(Object.entries(s.b).flatMap(([id, b]) => [[id, { x: b.x, y: b.z }], ...b.g.map((g, i) => [`${id}:${i}`, { x: g.x, y: g.z }])])),
  snap: 3,
});
const spot = (name: string) => { const p = world.at(name); return { x: p.x, z: p.y }; };

let arena: Arena | null = null;
try {
  // Надпись на борту рисуем нашим шрифтом, поэтому ждём его.
  await document.fonts.load('900 74px Critters', 'Ё').catch(() => {});
  arena = new Arena(canvas, client.players.length > 2 ? 5 : 4.3);
} catch {
  hud.say('Здесь не работает 3D', 0);
}
const crowd = new Backdrop(root.querySelector<HTMLCanvasElement>('.crowd')!, [...new Set(client.players.map((p) => p.color))], calm);
const views = new Map<string, BoxerView>();
for (const p of client.players) {
  const view = new BoxerView(p.color);
  arena?.scene.add(view.root);
  views.set(p.id, view);
}
const team = (id: string) => client.players.find((p) => p.id === id)?.color ?? 0;
const color = (id: string) => PLAYER_COLORS[team(id) % PLAYER_COLORS.length]!;

function word(x: number, y: number, z: number, power: number, paint: string) {
  if (!arena) return;
  const el = document.createElement('b'), at = arena.project(views.get(me)!.top.clone().set(x, y + 0.5, z), innerWidth, innerHeight);
  el.textContent = power >= 1 ? 'НОКДАУН!' : WORDS[Math.floor(Math.random() * WORDS.length)]!;
  el.style.cssText = `left:${at.x}px;top:${at.y}px;color:${paint};font-size:${18 + power * 13}px;--tilt:${Math.random() * 30 - 15}deg`;
  el.onanimationend = () => el.remove();
  over.append(el);
}

let lastWord = 0;
client.onEvent((e: Hit | { k: 'extra' } | { k: 'end' }) => {
  if (e.k === 'hit') {
    const from = world.state?.b[e.to], dx = (from?.x ?? e.x) - e.x, dz = (from?.z ?? e.z) - e.z, d = Math.hypot(dx, dz) || 1;
    views.get(e.to)?.hit(e.p, dx / d, dz / d);
    arena?.burst(e.x, e.y, e.z, e.p, ['#ffffff', '#ffd93b', color(e.by)]);
    if (e.p > 0.5) crowd.react(team(e.by), e.p);
    if (e.p >= 1 || performance.now() - lastWord > 220) {
      lastWord = performance.now();
      word(e.x, e.y, e.z, e.p, color(e.by));
    }
    if (e.to === me) { arena?.jolt(e.p * 0.8); client.haptic(e.p > 0.8 ? 'heavy' : 'medium'); }
    else if (e.by === me) client.haptic('light');
  } else if (e.k === 'clash') arena?.burst(e.x, e.y, e.z, e.p * 0.5, ['#ffffff', '#ffd93b']);
  else if (e.k === 'fall') {
    const b = world.state?.b[e.who];
    if (b) arena?.burst(b.x + b.lx * 1.6, 0.2, b.z + b.lz * 1.6, 1.1, ['#fff4dc', '#e2c894']);
    arena?.jolt(0.7);
    crowd.flash();
    if (e.who === me) client.haptic('error');
  } else if (e.k === 'extra') hud.say('Ещё 20 секунд', 2000);
  else {
    const scores = client.frame?.scores ?? {}, best = Math.max(...Object.values(scores)), won = client.players.filter((p) => scores[p.id] === best);
    hud.say(won.length > 1 ? 'Ничья' : won[0]?.id === me ? 'Победа!' : `${won[0]?.name ?? ''} побеждает`, 0);
    arena?.celebrate(won.map((p) => color(p.id)));
    for (const p of won) crowd.react(p.color, 5);
  }
});

let swung = false;
const pushed = new Map<string, number>();
let last = performance.now();
(function draw(t: number) {
  requestAnimationFrame(draw);
  const dt = Math.min(0.1, Math.max(0.001, (t - last) / 1000)), time = t / 1000, s = world.state;
  last = t;
  if (!s || !arena) return;
  const w = innerWidth, h = innerHeight, low = client.insets.bottom + (h > w ? 44 : 12);
  const best = Math.max(...Object.values(s.b).map((b) => Math.floor(b.up)));
  const spots: { x: number; z: number }[] = [], contacts: { side: number; at: number; out: number }[] = [];
  for (const [id, view] of views) {
    const b = s.b[id];
    view.root.visible = !!b;
    if (!b) continue;
    const at = spot(id);
    spots.push(at);
    view.update(b, at.x, at.z, [spot(`${id}:0`), spot(`${id}:1`)], dt, time, s.phase === 'end' && b.down <= 0 && Math.floor(b.up) === best && !calm);
    // Спина или лежащее тело вытягивает канат наружу.
    const reach = b.down > 0 ? 0.15 : 0.24, line = s.half + 0.12;
    for (const [side, out, along] of [[0, -at.z, at.x], [1, at.x, at.z], [2, at.z, at.x], [3, -at.x, at.z]] as const) {
      if (out + reach <= line) continue;
      contacts.push({ side, at: along / line, out: out + reach - line });
      if (t - (pushed.get(id) ?? 0) < 500) continue;
      pushed.set(id, t);
      if (id === me && Math.hypot(b.vx, b.vz) > 1.5) client.haptic('light');
    }
  }
  const own = s.b[me];
  if (own?.sw && !swung) { client.haptic('light'); hud.learned(); }
  swung = !!own?.sw;
  arena.lean(contacts, dt);
  arena.draw(spots, dt, time, w, h, low);
  const back = arena.horizon(w, h);
  crowd.draw(w, h, back.y, back.shift, back.zoom, time);
  hud.draw(s);
  mine.style.display = own && s.phase === 'fight' ? '' : 'none';
  if (own) {
    const p = arena.project(views.get(me)!.top, w, h);
    mine.style.translate = `calc(${p.x.toFixed(1)}px - 50%) calc(${(p.y - 4 + Math.sin(time * 5) * 3).toFixed(1)}px - 100%)`;
  }
})(last);
