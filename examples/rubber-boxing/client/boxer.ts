import { Color, CylinderGeometry, Group, type Mesh, MeshBasicMaterial, Quaternion, Vector3 } from 'three';
import { PLAYER_COLORS } from '@critters/sdk/client';
import { ARM, type Boxer, GLOVE_R, power, weak, wrap } from '../shared/sim.ts';
import { Arm } from './arm.ts';
import { ball, createHero, gold, type Hero, put, starShape } from './heroes.ts';
import { Tube } from './tube.ts';

const DANGER = new Color('#ff2d2d');

const HIP = 0.95, SHOULDER = 1.78, NECK = 1.95, HEAD = 2.34;
const SPINE = 9, TRAIL = 8;
const UP = new Vector3(0, 1, 0), FRONT = new Vector3(0, 0, 1);
const smooth = (v: number, a: number, b: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Боец: голова героя на длинном гибком теле. Гнётся, как надувной человечек у автосалона. */
export class BoxerView {
  readonly root = new Group();
  /** Точка над головой, для имени. */
  readonly top = new Vector3();
  private hero: Hero;
  private head: Group;
  private hips: Group;
  private stars = new Group();
  private torso: Tube;
  private legs: { tube: Tube; boot: Group; side: number }[];
  private arms: { arm: Arm; joint: Mesh; glove: Group; side: number; at: Vector3; trail: Tube; fog: MeshBasicMaterial; haze: Color }[];
  private lean = { x: 0, z: 0 };
  /** Пружина: верх тела отстаёт от ног и качается. */
  private bend = { x: 0, z: 0, vx: 0, vz: 0 };
  private speed = { x: 0, z: 0 };
  private angle: number | null = null;
  private stride = 0;
  private squash = 0;

  constructor(color: number) {
    const main = new Color(PLAYER_COLORS[color % PLAYER_COLORS.length]), hero = createHero(color % 4, `#${main.getHexString()}`), { root } = this, { cuff } = hero;
    this.hero = hero;
    const head = (this.head = hero.head), hips = (this.hips = hero.hips);
    this.torso = new Tube(SPINE, 16, hero.torso);
    this.legs = [-1, 1].map((side) => {
      const tube = new Tube(7, 10, hero.leg), boot = new Group();
      put(boot, ball, hero.boot, [0, 0.09, 0.09], [0.13, 0.1, 0.22]);
      put(boot, new CylinderGeometry(0.105, 0.115, 0.22, 14), hero.boot, [0, 0.19, 0]);
      put(boot, new CylinderGeometry(0.118, 0.118, 0.05, 14), cuff, [0, 0.3, 0]);
      root.add(tube.mesh, boot);
      return { tube, boot, side };
    });
    for (let i = 0; i < 4; i++) put(this.stars, starShape, gold, [Math.cos(i * 1.571) * 0.55, 0, Math.sin(i * 1.571) * 0.55], 0.1).castShadow = false;
    root.add(head, hips, this.torso.mesh, this.stars);

    this.arms = [-1, 1].map((side) => {
      const arm = new Arm(hero.arm), joint = put(root, ball, hero.arm, [0, 0, 0], 0.125), glove = new Group(), haze = main.clone().lerp(new Color('#ffffff'), 0.45), fog = new MeshBasicMaterial({ color: haze, transparent: true, opacity: 0, depthWrite: false });
      put(glove, ball, hero.glove, [0, 0, 0.05], [GLOVE_R * 1.04, GLOVE_R, GLOVE_R * 1.16]);
      put(glove, ball, hero.glove, [-side * GLOVE_R * 0.78, GLOVE_R * 0.35, 0], [0.12, 0.12, 0.19]);
      put(glove, new CylinderGeometry(0.17, 0.21, 0.16, 18), cuff, [0, 0, -GLOVE_R * 0.95], 1, [Math.PI / 2, 0, 0]);
      const trail = new Tube(TRAIL, 8, fog);
      trail.mesh.castShadow = false;
      root.add(arm.tube.mesh, glove, trail.mesh);
      return { arm, joint, glove, side, at: new Vector3(), trail, fog, haze };
    });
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
    this.hero.awake.visible = !stunned;
    this.hero.stunned.visible = stunned;
    // Моргает и косит туда, куда качнуло. От кружения зрачки бегают по кругу.
    const blink = (time * 0.37 + b.falls * 0.3 + this.legs.length) % 1 > 0.965 ? 0.12 : 1, dizzy = Math.max(0, b.diz - 0.3);
    for (const e of this.hero.eyes) e.scale.y = e.scale.x * 1.12 * blink;
    for (const p of this.hero.pupils) {
      p.mesh.visible = blink === 1;
      const lookX = Math.max(-1, Math.min(1, -b.w * 0.1 + Math.cos(time * 9) * dizzy * 1.6)), lookY = Math.sin(time * 9) * dizzy * 1.6 + (cheer ? 0.4 : 0);
      p.mesh.position.x = p.x + lookX * p.r * 0.38;
      p.mesh.position.y = p.y + Math.max(-1, Math.min(1, lookY)) * p.r * 0.38;
    }
    this.top.copy(top).y = Math.max(1.1, top.y + 0.68 + this.hero.tall);
    this.stars.visible = b.diz > 0.45 || !awake;
    this.stars.position.copy(top).y += 0.45 + this.hero.tall * 0.4;
    this.stars.rotation.y = time * (awake ? 3 + b.diz * 5 : 4);
    for (const s of this.stars.children) s.rotation.y = time * 5;
    // Поднялся и пока неуязвим: слегка мигает.
    const shown = b.safe <= 0 || Math.sin(time * 30) > -0.55;
    for (const part of [this.head, this.hips, this.torso.mesh]) part.visible = shown;

    const steps = Math.min(3, Math.max(1, Math.round(dt * 60)));
    this.arms.forEach(({ arm, joint, glove, side, at: spot, trail, fog, haze }, i) => {
      const start = right.clone().multiplyScalar(side * 0.2).applyQuaternion(shoulderTurn).add(shoulders);
      joint.position.copy(start);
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
      fog.opacity += ((awake && !cheer ? smooth(fast, 5, 12) * 0.5 : 0) - fog.opacity) * ease;
      // Красный след: такой удар уложит, пора отходить.
      fog.color.lerp(power(fast) >= 1 ? DANGER : haze, ease);
      trail.mesh.visible = fog.opacity > 0.02;
      if (trail.mesh.visible) trail.bend((k) => GLOVE_R * 0.82 * (1 - k / (TRAIL - 1)));
    });
  }
}
