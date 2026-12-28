import { BoxGeometry, type BufferGeometry, CapsuleGeometry, Color, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Quaternion, Shape, SphereGeometry, TorusGeometry, Vector3 } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { PLAYER_COLORS } from '@critters/sdk/client';
import { ARM, type Boxer, GLOVE_R, weak, wrap } from '../shared/sim.ts';
import { Arm } from './arm.ts';

const ball = new SphereGeometry(1, 28, 20);
const plain = (color: string | Color, roughness = 0.5) => new MeshStandardMaterial({ color, roughness });
const white = plain('#ffffff', 0.35), ink = plain('#191a1f', 0.4), gold = new MeshStandardMaterial({ color: '#ffd93b', emissive: '#7a5b00', roughness: 0.4 });
const bone = plain('#ffe3b0'), tongue = plain('#ff7d8a');
const UP = new Vector3(0, 1, 0), FRONT = new Vector3(0, 0, 1);

export const starShape = (() => {
  const s = new Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.5 : 1, a = (Math.PI * i) / 5 + Math.PI / 2;
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  return new ExtrudeGeometry(s, { depth: 0.3, bevelSize: 0.12, bevelThickness: 0.12, bevelSegments: 1 });
})();

function put(parent: Group, shape: BufferGeometry, material: MeshStandardMaterial, at: [number, number, number], size: number | [number, number, number] = 1, turn: [number, number, number] = [0, 0, 0]) {
  const m = new Mesh(shape, material);
  m.position.set(...at);
  if (typeof size === 'number') m.scale.setScalar(size);
  else m.scale.set(...size);
  m.rotation.set(...turn);
  m.castShadow = true;
  parent.add(m);
  return m;
}

/** Боец: зверёк того же вида, что и на аватарке, с короткими ножками и руками, которые ему велики. */
export class BoxerView {
  readonly root = new Group();
  /** Точка над головой, для имени. */
  readonly top = new Vector3();
  private body = new Group();
  private torso = new Group();
  private awake = new Group();
  private stunned = new Group();
  private stars = new Group();
  private feet: Mesh[];
  private arms: { arm: Arm; glove: Group; from: Vector3; at: Vector3 }[];
  private lean = { x: 0, z: 0 };
  private angle: number | null = null;
  private stride = 0;
  private squash = 0;

  constructor(color: number) {
    const kind = color % PLAYER_COLORS.length, main = new Color(PLAYER_COLORS[kind]);
    const skin = plain(main, 0.42), deep = plain(main.clone().multiplyScalar(0.55)), light = plain(main.clone().lerp(new Color('#ffffff'), 0.38), 0.6);
    const { torso, awake, stunned } = this;
    torso.position.y = 1;
    if (kind === 1) put(torso, new RoundedBoxGeometry(1.24, 1.16, 1.08, 5, 0.32), skin, [0, 0, 0]);
    else put(torso, ball, skin, [0, 0, 0], [0.7, 0.63, 0.64]);
    this.extras(kind, skin, deep);

    const eyes: [number, number, number, number][] = kind === 2 ? [[-0.33, 0.5, 0.2, 0.2], [0.33, 0.5, 0.2, 0.2]] : kind === 3 ? [[0, 0.16, 0.54, 0.25]] : [[-0.24, 0.13, 0.52, 0.17], [0.24, 0.13, 0.52, 0.17]];
    for (const [x, y, z, r] of eyes) {
      put(awake, ball, white, [x, y, z], [r, r, r * 0.6]);
      put(awake, ball, ink, [x, y, z + r * 0.42], [r * 0.52, r * 0.52, r * 0.3]);
      for (const turn of [-1, 1]) put(stunned, new BoxGeometry(r * 2.1, r * 0.5, 0.08), ink, [x, y, z + r * 0.35], 1, [0, 0, (turn * Math.PI) / 4]);
    }
    put(awake, new TorusGeometry(0.17, 0.035, 8, 20, Math.PI), ink, [0, -0.13, 0.6], 1, [0.2, 0, Math.PI]);
    put(stunned, ball, ink, [0, -0.24, 0.57], [0.17, 0.13, 0.06]);
    put(stunned, ball, tongue, [0.03, -0.31, 0.61], [0.09, 0.1, 0.05]);
    torso.add(awake, stunned);
    // Пояс чемпиона, чтобы сразу было видно: это боксёр.
    put(torso, new CylinderGeometry(0.6, 0.56, 0.16, 28), kind === 1 ? white : deep, [0, -0.36, 0], kind === 1 ? [1.13, 1, 1] : [1, 1, 0.94]);
    put(torso, ball, gold, [0, -0.36, kind === 1 ? 0.62 : 0.55], [0.15, 0.12, 0.05]);
    this.feet = [-0.27, 0.27].map((x) => put(this.body, new CapsuleGeometry(0.15, 0.16, 4, 12), deep, [x, 0.15, 0.06], [1, 1, 1], [Math.PI / 2, 0, 0]));
    this.body.add(torso);

    for (let i = 0; i < 3; i++) put(this.stars, starShape, gold, [Math.cos(i * 2.1) * 0.62, 0, Math.sin(i * 2.1) * 0.62], 0.13).castShadow = false;
    this.root.add(this.body, this.stars);

    this.arms = [-0.6, 0.6].map((x) => {
      const arm = new Arm(light), glove = new Group();
      put(glove, ball, skin, [0, 0, 0.05], [GLOVE_R * 1.02, GLOVE_R * 0.98, GLOVE_R * 1.12]);
      put(glove, ball, skin, [-Math.sign(x) * GLOVE_R * 0.75, GLOVE_R * 0.35, 0], [0.13, 0.13, 0.2]);
      put(glove, new CylinderGeometry(0.2, 0.22, 0.16, 18), white, [0, 0, -GLOVE_R * 0.95], 1, [Math.PI / 2, 0, 0]);
      this.root.add(arm.mesh, glove);
      return { arm, glove, from: new Vector3(x, 0.08, 0), at: new Vector3() };
    });
  }

  private extras(kind: number, skin: MeshStandardMaterial, deep: MeshStandardMaterial) {
    const { torso } = this;
    if (kind === 0) for (const s of [-1, 1]) {
      put(torso, new CylinderGeometry(0.1, 0.16, 0.26, 14), bone, [s * 0.44, 0.52, 0], 1, [0, 0, -s * 0.75]);
      put(torso, new ConeGeometry(0.1, 0.34, 14), bone, [s * 0.55, 0.74, 0], 1, [0, 0, -s * 0.1]);
    } else if (kind === 1) {
      put(torso, new CylinderGeometry(0.045, 0.045, 0.3, 10), deep, [0, 0.7, 0]);
      put(torso, ball, gold, [0, 0.9, 0], 0.12);
      for (const s of [-1, 1]) put(torso, new BoxGeometry(0.14, 0.3, 0.3), deep, [s * 0.66, 0.16, 0]);
    } else if (kind === 2) for (const s of [-1, 1]) put(torso, ball, skin, [s * 0.33, 0.46, 0], 0.27);
    else if (kind === 3) for (const [x, y, tilt, h] of [[-0.44, 0.52, 0.75, 0.42], [-0.17, 0.68, 0.25, 0.52], [0.17, 0.68, -0.25, 0.52], [0.44, 0.52, -0.75, 0.42]] as const) put(torso, new ConeGeometry(0.17, h, 14), skin, [x, y, 0], 1, [0, 0, tilt]);
    else for (const s of [-1, 1]) put(torso, ball, skin, [s * 0.44, 0.5, 0], 0.22);
  }

  /** Сплющить от удара. */
  hit(power: number) { this.squash = Math.max(this.squash, power); }

  /** x, z и gloves уже сглажены. cheer - победитель радуется. */
  update(b: Boxer, x: number, z: number, gloves: readonly { x: number; z: number }[], dt: number, time: number, cheer: boolean) {
    const { body, torso, stars } = this, ease = 1 - Math.exp(-dt * 26);
    // Перед подъёмом боец плавно садится, а не выпрыгивает.
    const lie = b.down > 0 ? Math.min(1, b.down / 0.4) : 1;
    this.lean.x += (b.lx * lie - this.lean.x) * ease;
    this.lean.z += (b.lz * lie - this.lean.z) * ease;
    this.angle = this.angle === null ? b.a : this.angle + wrap(b.a - this.angle) * ease;
    const lean = Math.min(1, Math.hypot(this.lean.x, this.lean.z)), tilt = lean * 1.45, speed = Math.hypot(b.vx, b.vz);
    const jump = cheer ? Math.abs(Math.sin(time * 7)) * 0.7 : 0;
    body.position.set(x, Math.sin(tilt) * 0.52 + jump, z);
    body.quaternion.setFromAxisAngle(new Vector3(this.lean.z, 0, -this.lean.x).normalize(), tilt).multiply(new Quaternion().setFromAxisAngle(UP, this.angle));

    const awake = b.down <= 0, walk = awake ? Math.min(1, speed / 2 + Math.abs(b.w) / 7) : 0;
    this.stride += dt * (5 + speed * 3.4);
    this.feet.forEach((f, i) => {
      const s = Math.sin(this.stride + i * Math.PI);
      f.position.y = 0.15 + Math.max(0, s) * 0.17 * walk;
      f.position.z = 0.06 + Math.cos(this.stride + i * Math.PI) * 0.17 * walk;
    });
    this.squash *= Math.exp(-dt * 6);
    const wobble = Math.sin(time * 34) * this.squash * 0.2 + Math.sin(time * 3 + b.x) * 0.012;
    torso.scale.set(1 + wobble, 1 - wobble, 1 + wobble);
    torso.rotation.z = Math.sin(this.stride) * 0.11 * walk;
    // Ослабевшие ноги дрожат и подгибаются.
    const shaky = awake ? weak(b) : 0;
    body.position.x += Math.sin(time * 41) * 0.035 * shaky;
    torso.position.y = 1 - shaky * 0.12 + Math.abs(Math.sin(this.stride)) * 0.05 * walk;

    const stunned = !awake || b.hurt < 0.45 || b.diz > 0.8;
    this.awake.visible = !stunned;
    this.stunned.visible = stunned;
    body.updateMatrixWorld();
    this.top.set(0, 2.1, 0).applyMatrix4(body.matrixWorld);
    this.top.y = Math.max(1.25, this.top.y);
    stars.visible = b.diz > 0.45 || !awake;
    stars.position.copy(this.top).y -= 0.12;
    stars.rotation.y = time * (awake ? 3 + b.diz * 5 : 4);
    for (const s of stars.children) s.rotation.y = time * 5;
    // Поднялся и пока неуязвим: слегка мигает.
    body.visible = b.safe <= 0 || Math.sin(time * 30) > -0.55;

    const steps = Math.min(3, Math.max(1, Math.round(dt * 60)));
    this.arms.forEach(({ arm, glove, from, at }, i) => {
      const start = from.clone().applyMatrix4(torso.matrixWorld);
      at.set(gloves[i]!.x, b.g[i]!.y + (cheer ? jump + 1.2 : 0), gloves[i]!.z);
      glove.position.copy(at);
      const way = at.clone().sub(start).normalize();
      glove.quaternion.slerp(new Quaternion().setFromUnitVectors(FRONT, way), ease);
      arm.update(start, at.clone().addScaledVector(way, -GLOVE_R * 0.8), ARM, steps);
    });
  }
}
