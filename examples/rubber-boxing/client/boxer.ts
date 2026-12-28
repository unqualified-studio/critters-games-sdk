import { BoxGeometry, type BufferGeometry, Color, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Group, type Material, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, Quaternion, Shape, SphereGeometry, TorusGeometry, Vector3 } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { PLAYER_COLORS } from '@critters/sdk/client';
import { ARM, type Boxer, GLOVE_R, weak, wrap } from '../shared/sim.ts';
import { Arm } from './arm.ts';
import { Tube } from './tube.ts';

const HIP = 0.95, SHOULDER = 1.78, NECK = 1.95, HEAD = 2.34;
const SPINE = 9, TRAIL = 8;
const ball = new SphereGeometry(1, 28, 20);
const toy = (color: string | Color, roughness = 0.38) => new MeshPhysicalMaterial({ color, roughness, clearcoat: 0.55, clearcoatRoughness: 0.3 });
const white = toy('#ffffff', 0.3), ink = toy('#191a1f', 0.25), bone = toy('#ffe3b0'), tongue = toy('#ff7d8a');
const gold = new MeshStandardMaterial({ color: '#ffd93b', emissive: '#7a5b00', roughness: 0.25, metalness: 0.35 });
const UP = new Vector3(0, 1, 0), FRONT = new Vector3(0, 0, 1);
const smooth = (v: number, a: number, b: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export const starShape = (() => {
  const s = new Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.5 : 1, a = (Math.PI * i) / 5 + Math.PI / 2;
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  return new ExtrudeGeometry(s, { depth: 0.3, bevelSize: 0.12, bevelThickness: 0.12, bevelSegments: 1 });
})();

type Triple = [number, number, number];
function put(parent: Group, shape: BufferGeometry, material: Material, at: Triple, size: number | Triple = 1, turn: Triple = [0, 0, 0]) {
  const m = new Mesh(shape, material);
  m.position.set(...at);
  if (typeof size === 'number') m.scale.setScalar(size);
  else m.scale.set(...size);
  m.rotation.set(...turn);
  m.castShadow = true;
  parent.add(m);
  return m;
}

/** Боец: голова зверька на длинном гибком теле. Гнётся, как надувной человечек у автосалона. */
export class BoxerView {
  readonly root = new Group();
  /** Точка над головой, для имени. */
  readonly top = new Vector3();
  private head = new Group();
  private hips = new Group();
  private awake = new Group();
  private stunned = new Group();
  private stars = new Group();
  private eyes: Mesh[] = [];
  private pupils: { mesh: Mesh; x: number; y: number; r: number }[] = [];
  private torso: Tube;
  private legs: { tube: Tube; boot: Group; side: number }[];
  private arms: { arm: Arm; glove: Group; side: number; at: Vector3; trail: Tube; fog: MeshBasicMaterial }[];
  private lean = { x: 0, z: 0 };
  /** Пружина: верх тела отстаёт от ног и качается. */
  private bend = { x: 0, z: 0, vx: 0, vz: 0 };
  private speed = { x: 0, z: 0 };
  private angle: number | null = null;
  private stride = 0;
  private squash = 0;

  constructor(color: number) {
    const kind = color % PLAYER_COLORS.length, main = new Color(PLAYER_COLORS[kind]);
    const skin = toy(main), deep = toy(main.clone().multiplyScalar(0.5)), light = toy(main.clone().lerp(new Color('#ffffff'), 0.3), 0.5);
    const { head, hips, awake, stunned, root } = this;
    if (kind === 1) put(head, new RoundedBoxGeometry(0.9, 0.84, 0.8, 5, 0.24), skin, [0, 0, 0]);
    else put(head, ball, skin, [0, 0, 0], [0.5, 0.46, 0.46]);
    this.extras(kind, skin, deep);

    const eyes = kind === 2 ? [[-0.24, 0.36, 0.15, 0.15], [0.24, 0.36, 0.15, 0.15]] : kind === 3 ? [[0, 0.1, 0.37, 0.2]] : [[-0.18, 0.08, 0.37, 0.135], [0.18, 0.08, 0.37, 0.135]];
    for (const [x = 0, y = 0, z = 0, r = 0] of eyes) {
      this.eyes.push(put(awake, ball, white, [x, y, z], [r, r, r * 0.6]));
      this.pupils.push({ mesh: put(awake, ball, ink, [x, y, z + r * 0.42], [r * 0.5, r * 0.5, r * 0.3]), x, y, r });
      for (const turn of [-1, 1]) put(stunned, new BoxGeometry(r * 2.1, r * 0.5, 0.06), ink, [x, y, z + r * 0.35], 1, [0, 0, (turn * Math.PI) / 4]);
    }
    put(awake, new TorusGeometry(0.12, 0.027, 8, 20, Math.PI), ink, [0, -0.12, 0.42], 1, [0.25, 0, Math.PI]);
    put(stunned, ball, ink, [0, -0.19, 0.4], [0.12, 0.1, 0.05]);
    put(stunned, ball, tongue, [0.03, -0.26, 0.43], [0.065, 0.1, 0.04]);
    // Повязка на лбу: узел смешно торчит сзади.
    put(head, new TorusGeometry(kind === 1 ? 0.49 : 0.455, 0.042, 8, 34), white, [0, kind === 2 ? 0.12 : 0.24, 0], kind === 1 ? [1, 0.9, 1] : [0.98, 0.9, 1], [Math.PI / 2, 0, 0]).visible = kind !== 2 && kind !== 3;
    head.add(awake, stunned);

    this.torso = new Tube(SPINE, 16, skin);
    put(hips, new CylinderGeometry(0.2, 0.25, 0.3, 20), deep, [0, -0.02, 0]);
    put(hips, new CylinderGeometry(0.212, 0.212, 0.09, 20), white, [0, 0.14, 0]);
    put(hips, ball, gold, [0, 0.14, 0.2], [0.1, 0.075, 0.035]);
    this.legs = [-1, 1].map((side) => {
      const tube = new Tube(7, 10, light), boot = new Group();
      put(boot, ball, deep, [0, 0.09, 0.09], [0.13, 0.1, 0.22]);
      put(boot, new CylinderGeometry(0.105, 0.115, 0.22, 14), deep, [0, 0.19, 0]);
      put(boot, new CylinderGeometry(0.118, 0.118, 0.05, 14), white, [0, 0.3, 0]);
      root.add(tube.mesh, boot);
      return { tube, boot, side };
    });
    for (let i = 0; i < 4; i++) put(this.stars, starShape, gold, [Math.cos(i * 1.571) * 0.55, 0, Math.sin(i * 1.571) * 0.55], 0.1).castShadow = false;
    root.add(head, hips, this.torso.mesh, this.stars);

    this.arms = [-1, 1].map((side) => {
      const arm = new Arm(light), glove = new Group(), fog = new MeshBasicMaterial({ color: main.clone().lerp(new Color('#ffffff'), 0.45), transparent: true, opacity: 0, depthWrite: false });
      put(glove, ball, skin, [0, 0, 0.05], [GLOVE_R * 1.04, GLOVE_R, GLOVE_R * 1.16]);
      put(glove, ball, skin, [-side * GLOVE_R * 0.78, GLOVE_R * 0.35, 0], [0.12, 0.12, 0.19]);
      put(glove, new CylinderGeometry(0.17, 0.21, 0.16, 18), white, [0, 0, -GLOVE_R * 0.95], 1, [Math.PI / 2, 0, 0]);
      const trail = new Tube(TRAIL, 8, fog);
      trail.mesh.castShadow = false;
      root.add(arm.tube.mesh, glove, trail.mesh);
      return { arm, glove, side, at: new Vector3(), trail, fog };
    });
  }

  private extras(kind: number, skin: Material, deep: Material) {
    const { head } = this;
    if (kind === 0) for (const s of [-1, 1]) {
      put(head, new CylinderGeometry(0.075, 0.12, 0.2, 14), bone, [s * 0.32, 0.38, 0], 1, [0, 0, -s * 0.75]);
      put(head, new ConeGeometry(0.075, 0.28, 14), bone, [s * 0.4, 0.56, 0], 1, [0, 0, -s * 0.1]);
    } else if (kind === 1) {
      put(head, new CylinderGeometry(0.032, 0.032, 0.24, 10), deep, [0, 0.52, 0]);
      put(head, ball, gold, [0, 0.67, 0], 0.09);
      for (const s of [-1, 1]) put(head, new BoxGeometry(0.1, 0.22, 0.22), deep, [s * 0.48, 0.08, 0]);
    } else if (kind === 2) for (const s of [-1, 1]) put(head, ball, skin, [s * 0.24, 0.33, 0], 0.195);
    else if (kind === 3) for (const [x, y, tilt, h] of [[-0.32, 0.37, 0.75, 0.32], [-0.12, 0.49, 0.25, 0.4], [0.12, 0.49, -0.25, 0.4], [0.32, 0.37, -0.75, 0.32]] as const) put(head, new ConeGeometry(0.12, h, 14), skin, [x, y, 0], 1, [0, 0, tilt]);
    else for (const s of [-1, 1]) put(head, ball, skin, [s * 0.32, 0.37, 0], 0.16);
  }

  /** Качнуть тело от удара. x, z - куда пришлось. */
  hit(power: number, x: number, z: number) {
    this.squash = Math.max(this.squash, power);
    this.bend.vx += x * power * 9;
    this.bend.vz += z * power * 9;
  }

  /** x, z и gloves уже сглажены. cheer - победитель радуется. */
  update(b: Boxer, x: number, z: number, gloves: readonly { x: number; z: number }[], dt: number, time: number, cheer: boolean) {
    const ease = 1 - Math.exp(-dt * 26), awake = b.down <= 0;
    // Перед подъёмом боец плавно садится, а не выпрыгивает.
    const lie = awake ? 1 : Math.min(1, b.down / 0.45);
    this.lean.x += (b.lx * lie - this.lean.x) * ease;
    this.lean.z += (b.lz * lie - this.lean.z) * ease;
    this.angle = this.angle === null ? b.a : this.angle + wrap(b.a - this.angle) * ease;
    const angle = this.angle, flat = smooth(Math.hypot(this.lean.x, this.lean.z), 0.7, 1), speed = Math.hypot(b.vx, b.vz), shaky = awake ? weak(b) : 0;

    const { bend } = this;
    for (let i = 0, n = Math.max(1, Math.round(dt * 120)), h = dt / n; i < n; i++) {
      bend.vx += (-bend.x * 95 - bend.vx * 6) * h;
      bend.vz += (-bend.z * 95 - bend.vz * 6) * h;
      bend.x += bend.vx * h;
      bend.z += bend.vz * h;
    }
    bend.vx -= (b.vx - this.speed.x) * 1.5;
    bend.vz -= (b.vz - this.speed.z) * 1.5;
    this.speed = { x: b.vx, z: b.vz };
    const long = Math.hypot(bend.x, bend.z);
    if (long > 0.75) { bend.x *= 0.75 / long; bend.z *= 0.75 / long; }

    const jump = cheer ? Math.abs(Math.sin(time * 7)) * 0.75 : 0;
    const walk = awake ? Math.min(1, speed / 1.8 + Math.abs(b.w) / 7) : 0;
    this.stride += dt * (5 + speed * 3.2);
    const right = new Vector3(Math.cos(angle), 0, -Math.sin(angle)), front = new Vector3(Math.sin(angle), 0, Math.cos(angle));
    const roll = Math.sin(this.stride) * 0.09 * walk, dip = shaky * 0.16 + Math.abs(Math.sin(this.stride)) * 0.05 * walk;

    // Тело - кривая от пола до макушки. Стоя гнётся сильнее кверху, лёжа вытягивается целиком.
    const base = new Vector3(x + Math.sin(time * 41) * 0.03 * shaky, 0.24 * flat + jump, z), way = new Vector3(), at = base.clone();
    const spine: Vector3[] = [];
    let tilt = new Quaternion(), reached = 0;
    const slope = (t: number) => {
      const own = 1.5 * (flat + (1 - flat) * t * 1.35), k = (1 - flat) * t * t * 1.7;
      const sway = Math.sin(time * 2.4 + b.x * 2) * 0.05 * (1 - flat) * t;
      way.set(this.lean.x * own + bend.x * k + right.x * (roll * t + sway), 0, this.lean.z * own + bend.z * k + right.z * (roll * t + sway));
      const a = way.length();
      if (a > 1e-4) way.divideScalar(a);
      return Math.min(1.56, a);
    };
    /** Поднимается по телу до высоты h. */
    const climb = (h: number) => {
      const parts = 5, d = (h - reached) / parts;
      let a = 0;
      for (let i = 0; i < parts; i++) {
        a = slope((reached + d * (i + 0.5)) / HEAD);
        at.addScaledVector(way, Math.sin(a) * d);
        at.y += Math.cos(a) * d;
      }
      reached = h;
      tilt = new Quaternion().setFromAxisAngle(new Vector3(way.z, 0, -way.x), a);
      return at.clone();
    };
    const hip = climb(HIP - dip);
    const hipTurn = tilt.clone().multiply(new Quaternion().setFromAxisAngle(UP, angle));
    let shoulders = hip, shoulderTurn = hipTurn;
    for (let i = 0; i < SPINE; i++) {
      const h = HIP + ((NECK - HIP) * i) / (SPINE - 1);
      spine.push(i ? climb(h) : hip);
      if (h <= SHOULDER) { shoulders = spine[i]!; shoulderTurn = tilt.clone(); }
    }
    spine.forEach((p, i) => this.torso.points[i]!.copy(p));
    // Талия узкая, плечи чуть шире, шея тонкая.
    this.torso.bend((i) => [0.165, 0.145, 0.15, 0.17, 0.195, 0.215, 0.205, 0.13, 0.1][i]!);
    this.hips.position.copy(hip);
    this.hips.quaternion.copy(hipTurn);

    const top = climb(HEAD);
    this.head.position.copy(top);
    // Голова не поспевает за раскруткой.
    this.head.quaternion.copy(tilt).multiply(new Quaternion().setFromAxisAngle(UP, angle - Math.max(-0.7, Math.min(0.7, b.w * 0.07))));
    this.squash *= Math.exp(-dt * 6);
    const wobble = Math.sin(time * 34) * this.squash * 0.22;
    this.head.scale.set(1 + wobble, 1 - wobble, 1 + wobble);

    for (const { tube, boot, side } of this.legs) {
      const phase = this.stride + (side > 0 ? Math.PI : 0), up = Math.max(0, Math.sin(phase)) * 0.3 * walk, reach = Math.cos(phase) * 0.32 * walk;
      const wide = 0.2 + 0.05 * walk;
      const foot = base.clone().addScaledVector(right, side * wide).addScaledVector(front, reach * (1 - flat));
      foot.y = flat > 0.5 ? 0.16 : up + jump;
      const from = new Vector3(side * 0.1, -0.12, 0).applyQuaternion(hipTurn).add(hip), ankle = foot.clone();
      ankle.y += flat > 0.5 ? 0.05 : 0.26;
      // Колено выгибается вперёд, а ослабевшие ноги подгибаются внутрь.
      const knee = from.clone().lerp(ankle, 0.5).addScaledVector(front, (0.09 + up * 0.8 + dip * 0.9) * (1 - flat)).addScaledVector(right, side * (0.05 - shaky * 0.2 + Math.sin(time * 29) * 0.04 * shaky));
      tube.points.forEach((p, i) => { const t = i / 6, u = 1 - t; p.set(0, 0, 0).addScaledVector(from, u * u).addScaledVector(knee, 2 * u * t).addScaledVector(ankle, t * t); });
      tube.bend((i) => 0.105 - i * 0.004);
      boot.position.copy(foot);
      boot.quaternion.setFromAxisAngle(UP, angle + side * 0.18);
      if (flat > 0.5) boot.quaternion.premultiply(tilt);
      else boot.rotateX(up * 1.4);
    }

    const stunned = !awake || b.hurt < 0.4 || b.diz > 0.82;
    this.awake.visible = !stunned;
    this.stunned.visible = stunned;
    // Моргает и косит туда, куда качнуло. От кружения зрачки бегают по кругу.
    const blink = (time * 0.37 + b.falls * 0.3 + this.legs.length) % 1 > 0.965 ? 0.12 : 1, dizzy = Math.max(0, b.diz - 0.3);
    for (const e of this.eyes) e.scale.y = e.scale.x * blink;
    for (const p of this.pupils) {
      p.mesh.visible = blink === 1;
      const lookX = Math.max(-1, Math.min(1, -b.w * 0.1 + Math.cos(time * 9) * dizzy * 1.6)), lookY = Math.sin(time * 9) * dizzy * 1.6 + (cheer ? 0.4 : 0);
      p.mesh.position.x = p.x + lookX * p.r * 0.38;
      p.mesh.position.y = p.y + Math.max(-1, Math.min(1, lookY)) * p.r * 0.38;
    }
    this.top.copy(top).y = Math.max(1.1, top.y + 0.72);
    this.stars.visible = b.diz > 0.45 || !awake;
    this.stars.position.copy(top).y += 0.5;
    this.stars.rotation.y = time * (awake ? 3 + b.diz * 5 : 4);
    for (const s of this.stars.children) s.rotation.y = time * 5;
    // Поднялся и пока неуязвим: слегка мигает.
    const shown = b.safe <= 0 || Math.sin(time * 30) > -0.55;
    for (const part of [this.head, this.hips, this.torso.mesh]) part.visible = shown;

    const steps = Math.min(3, Math.max(1, Math.round(dt * 60)));
    this.arms.forEach(({ arm, glove, side, at: spot, trail, fog }, i) => {
      const start = right.clone().multiplyScalar(side * 0.19).applyQuaternion(shoulderTurn).add(shoulders);
      if (cheer) spot.lerp(new Vector3(x, 0, z).addScaledVector(right, side * (0.75 + Math.sin(time * 14) * 0.1)).setY(3 + jump), 1 - Math.exp(-dt * 9));
      else spot.set(gloves[i]!.x, b.g[i]!.y, gloves[i]!.z);
      glove.position.copy(spot);
      const to = spot.clone().sub(start).normalize();
      glove.quaternion.slerp(new Quaternion().setFromUnitVectors(FRONT, to), ease);
      arm.update(start, spot.clone().addScaledVector(to, -GLOVE_R * 0.8), ARM, steps);

      const fast = Math.hypot(b.g[i]!.vx, b.g[i]!.vy, b.g[i]!.vz), path = trail.points;
      if (path[0]!.lengthSq() === 0 || cheer) for (const p of path) p.copy(spot);
      for (let k = TRAIL - 1; k > 0; k--) path[k]!.lerp(path[k - 1]!, Math.min(1, dt * 55));
      path[0]!.copy(spot);
      // На редких кадрах хвост не должен тянуться через весь ринг.
      for (let k = 1; k < TRAIL; k++) {
        const gap = path[k]!.distanceTo(path[k - 1]!);
        if (gap > 0.35) path[k]!.lerp(path[k - 1]!, 1 - 0.35 / gap);
      }
      fog.opacity += ((awake && !cheer ? smooth(fast, 8, 19) * 0.42 : 0) - fog.opacity) * ease;
      trail.mesh.visible = fog.opacity > 0.02;
      if (trail.mesh.visible) trail.bend((k) => GLOVE_R * 0.82 * (1 - k / (TRAIL - 1)));
    });
  }
}
