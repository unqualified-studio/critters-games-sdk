/**
 * Физика боя. Её считают и сервер, и телефон, поэтому здесь нет случайностей и времени с часов.
 * Пол - плоскость x, z, высота - y. На экране x идёт вправо, z - к зрителю. Единица - примерно полметра.
 */
export const DT = 1 / 60;
export const BODY_R = 0.46;
export const GLOVE_R = 0.32;
export const SHOULDER_Y = 1.75;
/** Рост: столько места занимает упавший. */
export const TALL = 2.6;
/** Длина руки, пока её не растянули. */
export const ARM = 1.8;

const WALK = 3;
/** Повернул резче SHARP радиан - рука пошла в удар. Плавный поворот руку не поднимает. */
const SHARP = 0.8;
/** Сколько секунд рука отдыхает после удара. */
const REST = 1;
/** За столько секунд ходьбы набирается полный разбег. Меньше MIN_RUN - повернул, но не ударил. */
const RUN_UP = 1.1, MIN_RUN = 0.35;
const GRAVITY = 20;
/** Жёсткость резины и во сколько раз рука может растянуться. */
const RUBBER = 220, RUBBER_DAMP = 5, MAX_STRETCH = 1.75;
/** Ближе этого рука ещё не разогналась: удар слабее. */
const CLOSE = 1.35;
/** Столько секунд после удара боец летит и не управляет собой. Второй раз за это время не попасть. */
const FLY = 0.5;
const CEILING = 2.8;
/** Канаты: где тело их касается, насколько они поддаются, жёсткость на входе и на выходе. */
const ROPE_GAP = 0.2, ROPE_MAX = 0.85, ROPE_IN = 34, ROPE_OUT = 74;
/** Выше этого перчатка пролетает над канатами. */
const ROPE_TOP = 1.35;

export type Glove = { x: number; y: number; z: number; vx: number; vy: number; vz: number };
export type Boxer = {
  x: number; z: number; vx: number; vz: number;
  /** Куда смотрит и как быстро крутится. */
  a: number; w: number;
  /** Наклон: длина 1 - уже упал. И скорость наклона. */
  lx: number; lz: number; ux: number; uz: number;
  /** Головокружение от 0 до 1. */
  diz: number;
  /** Сколько секунд ещё лежать, сколько нельзя бить после подъёма, сколько назад получил удар. */
  down: number; safe: number; hurt: number;
  /** Сколько секунд никого не бил. От этого слабеют ноги. */
  calm: number;
  /** Удар с поворота: сторона (1 влево, -1 вправо, 0 - нет удара), сколько длится, сила: от 1 соперник ложится. */
  sw: number; st: number; force: number;
  /** Куда смотрел перед ударом, на сколько повернул и куда полетит рука, в радианах. */
  from: number; arc: number; to: number;
  /** Разбег от 0 до 1: копится, пока идёт, и весь уходит в удар. */
  run: number;
  /** Сколько секунд рука ещё не готова бить. */
  rest: number;
  /** Секунд на ногах, падений. */
  up: number; falls: number;
  g: [Glove, Glove];
};
export type Ring = { t: number; half: number; phase: 'fight' | 'end'; /** Сколько раз добавляли время. */ extra: number; b: Record<string, Boxer> };
/** Куда идти. Удар получается сам, если резко повернуть. */
export type Input = { x: number; z: number };
export type Hit =
  | { k: 'hit'; by: string; to: string; x: number; y: number; z: number; p: number }
  | { k: 'clash'; x: number; y: number; z: number; p: number }
  | { k: 'fall'; who: string; self: boolean };

export const IDLE: Input = { x: 0, z: 0 };
export const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** На таком расстоянии бьёт сама перчатка. Ближе достаёт только рука, это слабее. */
export const BEST_REACH = 2.5;
/** Насколько ослабли ноги, от 0 до 1. Иначе выгоднее всего было бы убегать. */
export const weak = (b: Boxer) => clamp((b.calm - 7) / 5, 0, 1);

export function placeBoxers(ids: readonly string[]): Ring {
  const half = ids.length > 2 ? 5 : 4.3;
  const b: Ring['b'] = {};
  ids.forEach((id, i) => {
    // Вдвоём - лицом к лицу слева и справа, втроём и вчетвером - по углам.
    const at = ids.length === 2 ? Math.PI * i : Math.PI / 4 + (Math.PI * 2 * i) / ids.length;
    const r = half * 0.62, x = -Math.cos(at) * r, z = Math.sin(at) * r, a = Math.atan2(-x, -z);
    const glove = (side: number): Glove => ({ x: x + Math.cos(a) * side * 0.9, y: GLOVE_R, z: z - Math.sin(a) * side * 0.9, vx: 0, vy: 0, vz: 0 });
    b[id] = { x, z, vx: 0, vz: 0, a, w: 0, lx: 0, lz: 0, ux: 0, uz: 0, diz: 0, down: 0, safe: 0, hurt: 9, calm: 0, sw: 0, st: 0, force: 0, from: 0, arc: 0, to: 0, run: 0, rest: 0, up: 0, falls: 0, g: [glove(-1), glove(1)] };
  });
  return { t: 0, half, phase: 'fight', extra: 0, b };
}

export function shoulder(b: Boxer, side: number) {
  const s = side ? 0.4 : -0.4, lying = b.down > 0, far = lying ? 1.7 : 0.9;
  return { x: b.x + Math.cos(b.a) * s + b.lx * far, y: lying ? 0.3 : SHOULDER_Y, z: b.z - Math.sin(b.a) * s + b.lz * far };
}

/** Один шаг боя. Возвращает удары и падения. */
export function step(s: Ring, inputs: Record<string, Input>): Hit[] {
  const out: Hit[] = [];
  const all = Object.entries(s.b);
  s.t++;
  all.forEach(([id, b], i) => {
    walk(s, b, s.phase === 'end' ? IDLE : inputs[id] ?? IDLE, i);
    // Промахнулся рядом с соперником - хотя бы пытался, ноги слабеют не так быстро.
    if (b.sw && b.st === DT && all.some(([, o]) => o !== b && o.down <= 0 && Math.hypot(o.x - b.x, o.z - b.z) < 3.6)) b.calm *= 0.4;
    if (b.sw && b.st < flight(b) * LAUNCH) aim(b, all);
    for (const side of [0, 1]) swing(b, side, s.half);
  });
  for (let i = 0; i < all.length; i++) {
    for (let j = 0; j < all.length; j++) {
      if (i === j) continue;
      if (i < j) {
        bump(all[i]![1], all[j]![1]);
        for (const p of all[i]![1].g) for (const q of all[j]![1].g) clash(p, q, out);
      }
      for (const g of all[i]![1].g) punch(s, all[i]![0], g, all[j]![0], all[j]![1], out);
    }
  }
  for (const [id, b] of all) {
    if (b.down > 0 || (Math.hypot(b.lx, b.lz) < 1 && b.diz < 1)) continue;
    fall(b);
    out.push({ k: 'fall', who: id, self: b.hurt > 1.2 });
  }
  return out;
}

const outside = (v: number, half: number) => Math.sign(v) * Math.max(0, Math.abs(v) - half);

function fall(b: Boxer) {
  let lean = Math.hypot(b.lx, b.lz);
  // Голова закружилась, а наклона почти нет: падает туда, куда шёл.
  if (lean < 0.05) [b.lx, b.lz, lean] = [Math.sin(b.a), Math.cos(b.a), 1];
  b.lx /= lean;
  b.lz /= lean;
  b.ux = b.uz = b.sw = b.force = b.run = 0;
  b.falls++;
  // Каждый раз вставать всё труднее.
  b.down = Math.min(2 + (b.falls - 1) * 0.4, 4);
}

function walk(s: Ring, b: Boxer, to: Input, index: number) {
  b.safe = Math.max(0, b.safe - DT);
  b.hurt = Math.min(9, b.hurt + DT);
  b.calm = b.down > 0 ? 0 : Math.min(20, b.calm + DT);
  const oldX = b.vx, oldZ = b.vz;
  if (b.down > 0) {
    b.down -= DT;
    b.vx -= b.vx * 3 * DT;
    b.vz -= b.vz * 3 * DT;
    b.w -= b.w * 4 * DT;
    // Длинный: упал через канаты - сползает обратно на ринг.
    b.x -= outside(b.x + b.lx * TALL, s.half) * 5 * DT;
    b.z -= outside(b.z + b.lz * TALL, s.half) * 5 * DT;
    if (b.down <= 0) {
      b.down = b.lx = b.lz = b.ux = b.uz = 0;
      b.diz = 0.25;
      b.safe = 1.2;
    }
  } else {
    if (s.phase === 'fight') b.up += DT;
    const push = Math.min(1, Math.hypot(to.x, to.z));
    // Пока тяжёлая рука летит, ноги почти стоят, а потом её ещё тащить за собой.
    const speed = WALK * (1 - 0.35 * b.diz) * (1 - 0.55 * weak(b)) * (b.sw ? 0.25 : b.rest > 0 ? 0.8 : 1);
    const want = Math.atan2(to.x, to.z), steering = push > 0.5 && b.hurt > FLY;
    turn(b, want, steering);
    // Канат выстрелил: подошвы скользят, и боец летит.
    const line = s.half - ROPE_GAP, thrown = (Math.abs(b.x) > line - 0.5 && b.x * b.vx < -2) || (Math.abs(b.z) > line - 0.5 && b.z * b.vz < -2);
    const grip = (push > 0.1 ? 5 : 3.5) * (thrown || b.hurt < FLY ? 0.2 : 1) * DT;
    b.vx += ((push > 0.1 ? to.x * speed : 0) - b.vx) * grip;
    b.vz += ((push > 0.1 ? to.z * speed : 0) - b.vz) * grip;

    // Сначала разворачивается корпус, рука тянется следом.
    if (steering) b.w += (wrap(want - b.a) * (b.sw ? 48 : 26) - b.w * (b.sw ? 11 : 7.5)) * DT;
    else b.w -= b.w * 4 * DT;
    b.w = clamp(b.w, -14, 14);
    // Голова проходит сама. Но кто долго никого не бьёт, того шатает всё сильнее, пока не упадёт.
    b.diz = clamp(b.diz + (weak(b) * 0.38 - 0.2) * DT, 0, 1);
    // Чем сильнее кружится голова, тем хуже держится и тем больше шатает.
    const hold = 34 * (1 - 0.6 * b.diz), damp = 5.5 * (1 - 0.5 * b.diz), sway = b.diz * b.diz * 13 * DT;
    b.ux += (-hold * b.lx - damp * b.ux) * DT - (b.vx - oldX) * 0.35 + Math.sin(s.t * 0.085 + index * 2) * sway;
    b.uz += (-hold * b.lz - damp * b.uz) * DT - (b.vz - oldZ) * 0.35 + Math.cos(s.t * 0.071 + index * 2) * sway;
    b.lx += b.ux * DT;
    b.lz += b.uz * DT;
  }
  b.a = wrap(b.a + b.w * DT);
  b.x += b.vx * DT;
  b.z += b.vz * DT;
  ropes(b, s.half);
}

/** Удар с поворота. Сила - от разбега и от того, как круто повернул. */
function turn(b: Boxer, want: number, steering: boolean) {
  b.rest = Math.max(0, b.rest - DT);
  const off = wrap(want - b.a), sharp = steering && Math.abs(off) > SHARP;
  if (!b.sw && !sharp) {
    const going = steering && b.rest <= 0 && Math.hypot(b.vx, b.vz) > WALK * 0.5;
    b.run = clamp(b.run + (going ? DT / RUN_UP : -DT / 0.5), 0, 1);
  }
  if (!b.sw && sharp && b.run < MIN_RUN) b.run = 0;
  if (!b.sw && sharp && b.rest <= 0 && b.run >= MIN_RUN) {
    // Развернулся ровно назад: крутимся туда, куда уже начали.
    b.sw = Math.abs(off) > 2.9 && Math.abs(b.w) > 0.3 ? Math.sign(b.w) : Math.sign(off);
    b.st = b.force = b.arc = 0;
    b.from = b.a;
  }
  if (!b.sw) return;
  b.st += DT;
  // Палец ещё ведёт поворот: первые мгновения сила растёт вместе с ним.
  if (steering && b.st < 0.25) {
    b.arc = Math.max(b.arc, Math.min(Math.PI, Math.abs(wrap(want - b.from))));
    b.force = swingForce(b.arc, b.run);
  }
  if (b.st >= flight(b) + 0.2) stop(b);
}

/** Рука волочится сзади, поэтому бьёт та, что со стороны поворота: ей ближе, и крутиться вокруг бойца не нужно. */
const hand = (b: Boxer) => (b.sw < 0 ? 0 : 1);
/** За сколько секунд перчатка долетит. Первую часть, до LAUNCH, она подтягивается к плечу. */
const LAUNCH = 0.6;
const flight = (b: Boxer) => 0.68 + b.arc * 0.06;

/** Рука летит туда, куда повернул боец. Если соперник почти там - прямо в него. С вылетом направление уже не меняется. */
function aim(b: Boxer, all: [string, Boxer][]) {
  b.to = b.from + b.sw * b.arc;
  let best = 0.75;
  for (const [, o] of all) {
    const x = o.x - b.x, z = o.z - b.z, off = wrap(Math.atan2(x, z) - (b.from + b.sw * b.arc));
    if (o === b || o.down > 0 || Math.hypot(x, z) > 3.8 || Math.abs(off) >= best) continue;
    best = Math.abs(off);
    b.to = b.from + b.sw * b.arc + off;
  }
}

export const swingForce = (angle: number, run: number) => clamp(0.4 + (angle - SHARP) * 0.42, 0.4, 1.15) * (0.3 + 0.7 * run);

function stop(b: Boxer) {
  // Промахнулся сильным ударом - голова кружится сильнее.
  b.diz = Math.min(0.97, b.diz + b.force * 0.22);
  b.sw = b.st = b.force = b.run = 0;
  b.rest = REST;
}

/**
 * Канаты: чем глубже боец в них вдавился, тем сильнее толкают назад. Обратно выстреливают резче,
 * чем приняли, поэтому от них можно разогнаться.
 */
function ropes(b: Boxer, half: number) {
  for (const [p, v, u] of [['x', 'vx', 'ux'], ['z', 'vz', 'uz']] as const) {
    const side = Math.sign(b[p]), deep = Math.abs(b[p]) - (half - ROPE_GAP);
    if (deep <= 0) continue;
    const push = deep * (b[v] * side > 0 ? ROPE_IN : ROPE_OUT) * DT;
    b[v] -= side * push;
    // Ноги канат остановил, а голова летит дальше.
    if (b.down <= 0) b[u] += side * push * 0.12;
    if (deep > ROPE_MAX) {
      b[p] = side * (half - ROPE_GAP + ROPE_MAX);
      if (b[v] * side > 0) b[v] *= -0.6;
    }
  }
}

/** Перчатка - груз на резинке: волочится по полу, а от резкого поворота вылетает вперёд и натягивает руку. */
function swing(b: Boxer, side: number, half: number) {
  const g = b.g[side]!, from = shoulder(b, side), arm = side ? 0.4 : -0.4;
  let dx = g.x - from.x, dy = g.y - from.y, dz = g.z - from.z;
  const long = Math.hypot(dx, dy, dz) || 1;
  dx /= long; dy /= long; dz /= long;
  g.vy -= GRAVITY * DT;
  // Перчатка тяжёлая: сначала лежит и натягивает руку, потом подтягивается к плечу и вылетает вперёд, а дальше летит уже сама.
  const u = (b.st + DT) / flight(b);
  if (b.sw && side === hand(b) && u < 1.15) {
    const go = clamp((u - LAUNCH) / (1 - LAUNCH), 0, 1) ** 1.6, ahead = -0.35 + (BEST_REACH + 0.35) * go, wide = (side ? 0.85 : -0.85) * (1 - go), sin = Math.sin(b.to), cos = Math.cos(b.to);
    const to = [b.x + sin * ahead + cos * wide - g.x, 0.3 + 1.2 * clamp((u - 0.2) * 2.4, 0, 1) - g.y, b.z + cos * ahead - sin * wide - g.z] as const;
    // До вылета тянется медленно, это и есть замах.
    const top = go > 0 ? 30 : 2 + 7 * u;
    for (const [i, v] of (['vx', 'vy', 'vz'] as const).entries()) g[v] += (clamp(to[i]! * 22, -top, top) - g[v]) * (go > 0 ? 0.4 : 0.2);
  }
  if (long > ARM) {
    // Плечо само летит по кругу и тянет перчатку за собой.
    const sx = b.vx - Math.sin(b.a) * arm * b.w, sz = b.vz - Math.cos(b.a) * arm * b.w;
    const apart = (g.vx - sx) * dx + g.vy * dy + (g.vz - sz) * dz;
    const pull = Math.max(0, RUBBER * (long - ARM) + RUBBER_DAMP * apart) * DT;
    g.vx -= dx * pull; g.vy -= dy * pull; g.vz -= dz * pull;
    if (b.down <= 0) {
      b.vx += dx * pull * 0.05; b.vz += dz * pull * 0.05;
      b.ux += dx * pull * 0.014; b.uz += dz * pull * 0.014;
      b.w += (Math.cos(b.a) * dz + Math.sin(b.a) * dx) * -arm * pull * 0.05;
    }
    if (long > ARM * MAX_STRETCH) {
      g.x = from.x + dx * ARM * MAX_STRETCH; g.y = from.y + dy * ARM * MAX_STRETCH; g.z = from.z + dz * ARM * MAX_STRETCH;
      if (apart > 0) { g.vx -= dx * apart; g.vy -= dy * apart; g.vz -= dz * apart; }
    }
  }
  // После удара перчатка быстро выдыхается: она тяжёлая.
  const drag = (b.sw ? 0.4 : 2.6) * DT;
  g.vx -= g.vx * drag; g.vz -= g.vz * drag;
  g.x += g.vx * DT; g.y += g.vy * DT; g.z += g.vz * DT;
  if (g.y < ROPE_TOP) for (const [p, v] of [['x', 'vx'], ['z', 'vz']] as const) {
    const deep = Math.abs(g[p]) + GLOVE_R - half;
    if (deep > 0) g[v] -= Math.sign(g[p]) * Math.min(deep, 1) * (g[v] * g[p] > 0 ? 130 : 90) * DT;
  }
  if (g.y < GLOVE_R) {
    g.y = GLOVE_R;
    g.vy = g.vy < -2 ? g.vy * -0.35 : 0;
    g.vx -= g.vx * 4.5 * DT; g.vz -= g.vz * 4.5 * DT;
  }
}

function punch(s: Ring, by: string, g: Glove, to: string, b: Boxer, out: Hit[]) {
  const hitter = s.b[by]!;
  if (b.down > 0 || b.safe > 0 || g.y < 0.55 || g.y > CEILING) return;
  const swinging = hitter.sw !== 0 && hitter.g[hand(hitter)] === g && hitter.st > flight(hitter) * (LAUNCH + 0.08);
  let nx = b.x - g.x, nz = b.z - g.z, k = 1;
  const d = Math.hypot(nx, nz) || 1, reach = BODY_R + GLOVE_R;
  nx /= d; nz /= d;
  if (d < reach) {
    const speed = (g.vx - b.vx) * nx + (g.vz - b.vz) * nz;
    g.x = b.x - nx * reach; g.z = b.z - nz * reach;
    if (speed > 0) { g.vx -= nx * speed * 1.2; g.vz -= nz * speed * 1.2; }
    if (!swinging) {
      if (speed > 0) { b.vx += nx * speed * 0.08; b.vz += nz * speed * 0.08; }
      return;
    }
  } else {
    // Перчатка пролетела дальше, но по пути зацепила рукой: слабее, зато и вплотную можно отпихнуть.
    if (!swinging) return;
    const ax = g.x - hitter.x, az = g.z - hitter.z, r = Math.hypot(ax, az) || 1, bx = b.x - hitter.x, bz = b.z - hitter.z;
    const along = (bx * ax + bz * az) / r, aside = (bx * az - bz * ax) / r;
    if (along < 0.3 || along > r || Math.abs(aside) > BODY_R) return;
    nx = ax / r; nz = az / r;
  }
  if (b.hurt < FLY) return;
  if (Math.hypot(b.x - hitter.x, b.z - hitter.z) < CLOSE) k = 0.65;
  const p = Math.min(1.5, hitter.force * k * (1 + weak(b) + b.diz * 0.3 + s.extra * 0.15));
  // Отлетает тем дальше, чем сильнее удар, а от сильного ещё и ложится.
  b.vx += nx * (2 + p * 5.5); b.vz += nz * (2 + p * 5.5);
  if (p >= 1) { b.ux = nx * 15; b.uz = nz * 15; }
  else { b.ux += nx * p * 5; b.uz += nz * p * 5; }
  b.w = b.w * 0.3 + clamp((g.vx * nz - g.vz * nx) * 0.12, -4, 4);
  b.diz = Math.min(0.97, b.diz + p * 0.15);
  // Получил раньше, чем ударил сам: замах сбит.
  if (b.sw) stop(b);
  b.hurt = 0;
  // Вся сила ушла в удар: дальше руке нужно отдохнуть.
  if (hitter.down <= 0) {
    hitter.calm = 0;
    stop(hitter);
    hitter.diz = Math.max(0, hitter.diz - 0.2);
    for (const o of hitter.g) { o.vx *= 0.45; o.vz *= 0.45; }
  }
  out.push({ k: 'hit', by, to, x: g.x, y: g.y, z: g.z, p });
}

function clash(p: Glove, q: Glove, out: Hit[]) {
  let nx = q.x - p.x, ny = q.y - p.y, nz = q.z - p.z;
  const d = Math.hypot(nx, ny, nz);
  if (d >= GLOVE_R * 2 || d === 0) return;
  nx /= d; ny /= d; nz /= d;
  const speed = (p.vx - q.vx) * nx + (p.vy - q.vy) * ny + (p.vz - q.vz) * nz;
  if (speed <= 0) return;
  p.vx -= nx * speed; p.vy -= ny * speed; p.vz -= nz * speed;
  q.vx += nx * speed; q.vy += ny * speed; q.vz += nz * speed;
  if (speed > 9) out.push({ k: 'clash', x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, z: (p.z + q.z) / 2, p: Math.min(1.5, speed / 20) });
}

function bump(a: Boxer, b: Boxer) {
  let nx = b.x - a.x, nz = b.z - a.z;
  const d = Math.hypot(nx, nz), over = BODY_R * 2 - d;
  if (over <= 0 || d === 0) return;
  nx /= d; nz /= d;
  a.x -= nx * over / 2; a.z -= nz * over / 2;
  b.x += nx * over / 2; b.z += nz * over / 2;
  const speed = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
  if (speed <= 0) return;
  a.vx -= nx * speed * 0.9; a.vz -= nz * speed * 0.9;
  b.vx += nx * speed * 0.9; b.vz += nz * speed * 0.9;
  for (const [who, k] of [[a, -1], [b, 1]] as const) if (who.down <= 0) { who.ux += nx * k * speed * 0.35; who.uz += nz * k * speed * 0.35; }
}
