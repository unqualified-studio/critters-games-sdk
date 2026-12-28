import { BoxGeometry, type BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Group, type Material, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, SRGBColorSpace, Shape, SphereGeometry, TorusGeometry, TubeGeometry, Vector3 } from 'three';

export const ball = new SphereGeometry(1, 28, 20);
export const toy = (color: string | Color, roughness = 0.42) => new MeshPhysicalMaterial({ color, roughness, clearcoat: 0.45, clearcoatRoughness: 0.35 });
export const white = toy('#ffffff', 0.3), ink = toy('#191a1f', 0.25);
export const gold = new MeshStandardMaterial({ color: '#ffd93b', emissive: '#7a5b00', roughness: 0.25, metalness: 0.35 });

export const starShape = (() => {
  const s = new Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.5 : 1, a = (Math.PI * i) / 5 + Math.PI / 2;
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  return new ExtrudeGeometry(s, { depth: 0.3, bevelSize: 0.12, bevelThickness: 0.12, bevelSegments: 1 });
})();

type Triple = [number, number, number];
export function put(parent: Group, shape: BufferGeometry, material: Material, at: Triple, size: number | Triple = 1, turn: Triple = [0, 0, 0]) {
  const m = new Mesh(shape, material);
  m.position.set(...at);
  if (typeof size === 'number') m.scale.setScalar(size);
  else m.scale.set(...size);
  m.rotation.set(...turn);
  m.castShadow = true;
  parent.add(m);
  return m;
}
/** Изогнутый жгут: усы, рот. */
const cord = (parent: Group, material: Material, thick: number, path: Triple[]) =>
  put(parent, new TubeGeometry(new CatmullRomCurve3(path.map((p) => new Vector3(...p))), 18, thick, 8), material, [0, 0, 0]);

/** Одежда на туловище: полосы [откуда, докуда, цвет] снизу вверх, от 0 до 1. */
function cloth(base: string, bands: [number, number, string][]): Material {
  const c = Object.assign(document.createElement('canvas'), { width: 4, height: 256 }), g = c.getContext('2d')!;
  g.fillStyle = base;
  g.fillRect(0, 0, 4, 256);
  for (const [from, to, color] of bands) {
    g.fillStyle = color;
    g.fillRect(0, (1 - to) * 256, 4, (to - from) * 256);
  }
  const map = new CanvasTexture(c);
  map.colorSpace = SRGBColorSpace;
  return new MeshPhysicalMaterial({ map, roughness: 0.55, clearcoat: 0.2 });
}

export type Hero = {
  head: Group; hips: Group; awake: Group; stunned: Group;
  eyes: Mesh[]; pupils: { mesh: Mesh; x: number; y: number; r: number }[];
  torso: Material; arm: Material; leg: Material; boot: Material; glove: Material; cuff: Material;
  /** Насколько причёска выше обычной головы. */
  tall: number;
};

export const HERO_NAMES = ['Усач', 'Бабуля', 'Панк', 'Рестлер'] as const;

/** Усач, Бабуля, Панк и Рестлер. Цвет игрока у всех на одежде и перчатках. */
export function createHero(kind: number, color: string): Hero {
  const main = toy(color), dark = toy(new Color(color).multiplyScalar(0.5));
  const head = new Group(), hips = new Group(), awake = new Group(), stunned = new Group();
  head.add(awake, stunned);
  const eyes: Mesh[] = [], pupils: Hero['pupils'] = [];
  const look = (gap: number, y: number, z: number, r: number) => {
    for (const x of [-gap, gap]) {
      eyes.push(put(awake, ball, white, [x, y, z], [r, r * 1.12, r * 0.6]));
      pupils.push({ mesh: put(awake, ball, ink, [x, y, z + r * 0.42], [r * 0.48, r * 0.48, r * 0.3]), x, y, r });
      for (const turn of [-1, 1]) put(stunned, new BoxGeometry(r * 2.1, r * 0.48, 0.05), ink, [x, y, z + r * 0.45], 1, [0, 0, (turn * Math.PI) / 4]);
    }
  };
  const shout = (y: number, z: number) => {
    put(stunned, ball, ink, [0, y, z], [0.11, 0.1, 0.05]);
    put(stunned, ball, toy('#ff7d8a'), [0.03, y - 0.07, z + 0.03], [0.06, 0.1, 0.04]);
  };
  const ears = (skin: Material, x: number) => { for (const s of [-1, 1]) put(head, ball, skin, [s * x, 0, -0.02], [0.06, 0.11, 0.08]); };
  const brows = (material: Material, y: number, z: number, slant: number, thick: number) => {
    for (const s of [-1, 1]) put(head, new BoxGeometry(0.21, thick, 0.07), material, [s * 0.15, y, z], 1, [0, 0, s * slant]);
  };
  const shorts = (pants: Material, belt: Material) => {
    put(hips, new CylinderGeometry(0.2, 0.25, 0.3, 20), pants, [0, -0.02, 0]);
    put(hips, new CylinderGeometry(0.212, 0.212, 0.09, 20), belt, [0, 0.14, 0]);
  };
  const base = { head, hips, awake, stunned, eyes, pupils, glove: main, cuff: white };

  if (kind === 0) {
    const skin = toy('#f3b58d'), hair = toy('#38211a', 0.6);
    put(head, ball, skin, [0, 0, 0], [0.37, 0.47, 0.38]);
    put(head, ball, skin, [0, -0.2, 0.06], [0.33, 0.27, 0.32]);
    ears(skin, 0.38);
    look(0.14, 0.1, 0.32, 0.12);
    brows(hair, 0.29, 0.33, 0.12, 0.075);
    put(head, ball, toy('#ee8f70'), [0, -0.03, 0.42], [0.095, 0.105, 0.12]);
    for (const s of [-1, 1]) cord(head, hair, 0.05, [[0, -0.15, 0.42], [s * 0.14, -0.21, 0.42], [s * 0.3, -0.17, 0.34], [s * 0.39, -0.03, 0.28], [s * 0.34, 0.04, 0.3]]);
    cord(head, hair, 0.028, [[0, 0.44, 0.1], [0.05, 0.58, 0.14], [0.13, 0.56, 0.16], [0.1, 0.48, 0.17]]);
    shout(-0.32, 0.33);
    shorts(dark, white);
    put(hips, ball, gold, [0, 0.14, 0.2], [0.1, 0.075, 0.035]);
    return { ...base, torso: cloth(color, [[0.14, 0.27, '#fff'], [0.4, 0.53, '#fff'], [0.66, 0.75, '#fff'], [0.8, 1, '#f3b58d']]), arm: skin, leg: skin, boot: dark, tall: 0.05 };
  }
  if (kind === 1) {
    const skin = toy('#f8cfb0'), hair = toy('#e3e5f0', 0.7), frame = toy('#e8794a', 0.3);
    put(head, ball, skin, [0, -0.03, 0], [0.34, 0.41, 0.35]);
    put(head, ball, hair, [0, 0.13, -0.08], [0.385, 0.37, 0.36]);
    put(head, ball, hair, [0, 0.57, -0.06], [0.2, 0.17, 0.2]);
    put(head, new TorusGeometry(0.15, 0.035, 8, 20), main, [0, 0.45, -0.06], 1, [Math.PI / 2, 0, 0]);
    for (const s of [-1, 1]) {
      put(head, new TorusGeometry(0.135, 0.022, 8, 26), frame, [s * 0.155, 0.02, 0.37]);
      put(head, ball, toy('#ff9d94'), [s * 0.22, -0.17, 0.25], [0.075, 0.055, 0.05]);
    }
    put(head, new BoxGeometry(0.07, 0.025, 0.025), frame, [0, 0.03, 0.39]);
    look(0.155, 0.02, 0.31, 0.105);
    put(head, ball, toy('#f2b190'), [0, -0.1, 0.36], [0.05, 0.05, 0.07]);
    cord(awake, ink, 0.02, [[-0.1, -0.22, 0.32], [0, -0.26, 0.34], [0.1, -0.22, 0.32]]);
    shout(-0.26, 0.31);
    for (let i = 0; i < 9; i++) put(head, ball, white, [Math.sin((i - 4) * 0.42) * 0.17, -0.47 - Math.cos((i - 4) * 0.42) * 0.05, Math.cos((i - 4) * 0.42) * 0.17], 0.036);
    put(hips, new CylinderGeometry(0.17, 0.37, 0.5, 24), dark, [0, -0.1, 0]);
    put(hips, new CylinderGeometry(0.37, 0.385, 0.06, 24), white, [0, -0.36, 0]);
    return { ...base, torso: cloth(color, [[0, 0.05, '#fff'], [0.3, 0.33, '#fff'], [0.52, 0.55, '#fff'], [0.78, 0.84, '#fff'], [0.84, 1, '#f8cfb0']]), arm: main, leg: toy('#e7b999'), boot: toy('#e8794a'), tall: 0.12 };
  }
  if (kind === 2) {
    const skin = toy('#e8b088'), leather = toy('#2a2c36', 0.35);
    put(head, ball, skin, [0, 0, 0], [0.33, 0.45, 0.36]);
    put(head, ball, skin, [0, -0.27, 0.1], [0.23, 0.17, 0.22]);
    ears(skin, 0.33);
    for (let i = 0; i < 7; i++) {
      const a = -0.75 + i * 0.36;
      put(head, new ConeGeometry(0.1, 0.52 - Math.abs(i - 2.5) * 0.045, 10), main, [0, Math.cos(a) * 0.6, -Math.sin(a) * 0.52], [0.62, 1, 1.15], [-a, 0, 0]);
    }
    look(0.135, 0.07, 0.31, 0.112);
    brows(leather, 0.23, 0.33, 0.38, 0.055);
    put(head, new ConeGeometry(0.07, 0.24, 12), skin, [0, -0.05, 0.44], 1, [Math.PI / 2 + 0.25, 0, 0]);
    put(head, new TorusGeometry(0.055, 0.016, 8, 18), gold, [0.35, -0.14, 0]);
    cord(awake, ink, 0.022, [[-0.11, -0.25, 0.31], [0, -0.27, 0.33], [0.12, -0.19, 0.3]]);
    shout(-0.25, 0.3);
    shorts(leather, main);
    put(hips, ball, white, [0, 0.14, 0.2], [0.07, 0.07, 0.035]);
    return { ...base, torso: cloth('#2a2c36', [[0.34, 0.42, color], [0.47, 0.51, color], [0.86, 1, '#e8b088']]), arm: skin, leg: leather, boot: main, tall: 0.36 };
  }
  const skin = toy('#c5835a'), trim = toy('#ffd23b', 0.35);
  put(head, ball, main, [0, 0, 0], [0.37, 0.47, 0.38]);
  put(head, ball, main, [0, -0.2, 0.05], [0.31, 0.26, 0.31]);
  for (const s of [-1, 1]) {
    put(head, ball, trim, [s * 0.155, 0.07, 0.295], [0.165, 0.18, 0.09], [0, 0, -s * 0.35]);
    put(head, new ConeGeometry(0.09, 0.34, 4), trim, [s * 0.38, 0.22, -0.02], [0.45, 1, 1], [0, 0, -s * 0.6]);
  }
  look(0.15, 0.06, 0.345, 0.105);
  put(head, starShape, trim, [0, 0.33, 0.29], 0.115, [-0.55, 0, 0]);
  put(head, ball, skin, [0, -0.24, 0.32], [0.15, 0.1, 0.06]);
  cord(awake, white, 0.024, [[-0.08, -0.22, 0.385], [0, -0.25, 0.395], [0.08, -0.22, 0.385]]);
  shout(-0.25, 0.365);
  put(head, new BoxGeometry(0.05, 0.42, 0.34), trim, [0, 0.36, -0.16], 1, [0.5, 0, 0]);
  shorts(main, trim);
  put(hips, starShape, trim, [0, 0.13, 0.2], 0.1);
  return { ...base, torso: cloth('#c5835a', [[0, 0.42, color], [0.42, 0.47, '#ffd23b']]), arm: skin, leg: main, boot: trim, cuff: trim, tall: 0.1 };
}
