/**
 * Двоичный формат матча. Соседние кадры почти одинаковы, поэтому шлём только то, что изменилось с прошлого раза.
 * Прочитанное совпадает с тем, что дал бы JSON: те же числа, те же ключи в том же порядке.
 *
 * Сообщения обязаны приходить все и по порядку, как в WebSocket. Если кадр пришлось выбросить,
 * следующий нужно начать с чистого листа: reset().
 */

/** Стороны с разными номерами говорят на JSON. Меняйте при любой правке формата. */
export const WIRE = 1;
/** Первый байт сообщения. */
export const KIND = { full: 0, diff: 1, event: 2, input: 3, more: 4, act: 5 } as const;

const TAG = { null: 0, true: 1, false: 2, number: 3, string: 4, list: 5, object: 6 } as const;
/** Что стало со списком или объектом: новый целиком, поменялись поля, поменялся ещё и состав. */
const NEW = 0, FIELDS = 1, SHAPE = 2;
/** Правила округляют координаты до трёх или четырёх знаков: такое число - маленькое целое. */
const SCALES = [1, 1_000, 10_000] as const;
/** Вместо множителя: дальше идёт либо число как есть, либо значение другого типа. */
const OTHER = 3;
const SAFE = 2 ** 40;
/** Столько названий полей помнит соединение. Остальные пишем буквами каждый раз. */
const NAMES = 4_096;
const DEPTH = 40;

const text = { in: new TextEncoder(), out: new TextDecoder('utf-8', { fatal: true }) };
const zigzag = (n: number) => (n >= 0 ? n * 2 : -n * 2 - 1);
const unzigzag = (n: number) => (n % 2 ? -(n + 1) / 2 : n / 2);
const scaled = (v: number, scale: number): number | null => {
  const n = Math.round(v * scale);
  return Math.abs(n) < SAFE && n / scale === v ? n : null;
};
type Box = Record<string, unknown>;
const isBox = (v: unknown): v is Box => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Как в JSON: у undefined и функций места в объекте нет. */
const sent = (v: unknown) => v !== undefined && typeof v !== 'function';
const put = (o: Box, k: string, v: unknown) => {
  // Обычное присваивание поменяло бы прототип.
  if (k === '__proto__') Object.defineProperty(o, k, { value: v, enumerable: true, configurable: true, writable: true });
  else o[k] = v;
};

class Writer {
  private bytes = new Uint8Array(1_024);
  private view = new DataView(this.bytes.buffer);
  at = 0;

  private room(n: number) {
    if (this.at + n <= this.bytes.length) return;
    const next = new Uint8Array((this.at + n) * 2);
    next.set(this.bytes);
    this.bytes = next;
    this.view = new DataView(next.buffer);
  }
  byte(v: number) {
    this.room(1);
    this.bytes[this.at++] = v;
  }
  /** Маленькое число занимает один байт, большое - сколько нужно. */
  int(v: number) {
    this.room(8);
    for (; v >= 128; v = Math.floor(v / 128)) this.bytes[this.at++] = (v % 128) | 128;
    this.bytes[this.at++] = v;
  }
  float(v: number) {
    this.room(8);
    this.view.setFloat64(this.at, v);
    this.at += 8;
  }
  string(v: string) {
    const b = text.in.encode(v);
    this.int(b.length);
    this.room(b.length);
    this.bytes.set(b, this.at);
    this.at += b.length;
  }
  /** Место под отметки, какие из n полей изменились. */
  marks(n: number): number {
    const at = this.at, size = (n + 7) >> 3;
    this.room(size);
    this.bytes.fill(0, at, (this.at += size));
    return at;
  }
  mark(at: number, i: number) {
    this.bytes[at + (i >> 3)]! |= 1 << (i & 7);
  }
  take(): Uint8Array<ArrayBuffer> {
    const b = this.bytes.slice(0, this.at);
    this.at = 0;
    return b;
  }
}

class Reader {
  private bytes: Uint8Array;
  private view: DataView;
  at = 0;
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  get left() { return this.bytes.length - this.at; }
  byte(): number {
    if (this.at >= this.bytes.length) throw new RangeError('Сообщение оборвано');
    return this.bytes[this.at++]!;
  }
  int(): number {
    let v = 0;
    for (let k = 1; k <= 2 ** 49; k *= 128) {
      const b = this.byte();
      v += (b & 127) * k;
      if (b < 128) return v;
    }
    throw new RangeError('Слишком большое число');
  }
  /** Количество. Каждому элементу нужен хотя бы байт, поэтому больше остатка их быть не может. */
  count(): number {
    const n = this.int();
    if (n > this.left) throw new RangeError('Сообщение оборвано');
    return n;
  }
  float(): number {
    const v = this.view.getFloat64(this.at);
    this.at += 8;
    return v;
  }
  string(): string {
    const n = this.count();
    return text.out.decode(this.bytes.subarray(this.at, (this.at += n)));
  }
  marks(n: number): (i: number) => boolean {
    const at = this.at;
    this.at += (n + 7) >> 3;
    if (this.at > this.bytes.length) throw new RangeError('Сообщение оборвано');
    return (i) => (this.bytes[at + (i >> 3)]! & (1 << (i & 7))) !== 0;
  }
}

/**
 * Пишет значения одного потока. Помнит, что уже есть у читателя, в своей копии:
 * правила меняют состояние на месте, и сравнивать со вчерашней ссылкой нельзя.
 */
export class Encoder {
  private w = new Writer();
  private names = new Map<string, number>();
  private has = false;
  private last: unknown;

  /** Читатель пропустил сообщение или подключился заново: дальше - всё целиком. */
  reset() {
    this.names.clear();
    this.has = false;
    this.last = undefined;
  }

  /** Очередной кадр: первый целиком, дальше - разница. */
  frame(v: unknown): Uint8Array<ArrayBuffer> {
    this.w.at = 0;
    this.w.byte(this.has ? KIND.diff : KIND.full);
    this.last = this.has ? this.diff(this.last, v) : this.value(v);
    this.has = true;
    return this.w.take();
  }

  /** Событие. С кадрами не связано, поэтому прочитается, даже если соседний кадр выбросили. */
  static event(v: unknown): Uint8Array<ArrayBuffer> {
    const e = new Encoder();
    e.w.byte(KIND.event);
    e.value(v);
    return e.w.take();
  }

  /** Действия по шагам: каждое - разница с предыдущим, в том числе из прошлого сообщения. Для ходов заводите свой Encoder, не тот, что пишет кадры. */
  input(seq: number, values: readonly unknown[]): Uint8Array<ArrayBuffer> {
    this.w.at = 0;
    this.w.byte(this.has ? KIND.more : KIND.input);
    this.w.int(seq);
    this.w.int(values.length);
    for (const v of values) {
      this.last = this.has ? this.diff(this.last, v) : this.value(v);
      this.has = true;
    }
    return this.w.take();
  }

  static act(name: string, payload: unknown): Uint8Array<ArrayBuffer> {
    const e = new Encoder();
    e.w.byte(KIND.act);
    e.w.string(name);
    e.value(payload);
    return e.w.take();
  }

  private name(k: string) {
    const id = this.names.get(k);
    if (id !== undefined) return this.w.int(id + 1);
    this.w.int(0);
    this.w.string(k);
    if (this.names.size < NAMES) this.names.set(k, this.names.size);
  }

  /** Пишет значение целиком и возвращает его копию. */
  private value(v: unknown): unknown {
    const { w } = this;
    if (typeof v === 'number' && Number.isFinite(v)) {
      w.byte(TAG.number);
      return this.number(0, v);
    }
    if (typeof v === 'string') {
      w.byte(TAG.string);
      w.string(v);
      return v;
    }
    if (typeof v === 'boolean') {
      w.byte(v ? TAG.true : TAG.false);
      return v;
    }
    if (Array.isArray(v)) {
      w.byte(TAG.list);
      w.int(v.length);
      return Array.from(v, (x) => this.value(x));
    }
    if (typeof v === 'object' && v !== null) {
      const o = v as Box, keys = Object.keys(o).filter((k) => sent(o[k])), copy: Box = {};
      w.byte(TAG.object);
      w.int(keys.length);
      for (const k of keys) {
        this.name(k);
        put(copy, k, this.value(o[k]));
      }
      return copy;
    }
    w.byte(TAG.null);
    return null;
  }

  private number(was: number, v: number): number {
    for (let i = 0; i < SCALES.length; i++) {
      const a = scaled(was, SCALES[i]!), b = a === null ? null : scaled(v, SCALES[i]!);
      if (b === null) continue;
      this.w.int(zigzag(b - a!) * 4 + i);
      return v;
    }
    this.w.int(OTHER);
    this.w.float(v);
    return v;
  }

  private diff(was: unknown, v: unknown): unknown {
    const { w } = this;
    if (typeof was === 'number') {
      if (typeof v === 'number' && Number.isFinite(v)) return this.number(was, v);
      w.int(4 + OTHER);
      return this.value(v);
    }
    if (Array.isArray(was)) {
      if (Array.isArray(v)) {
        const n = Math.min(was.length, v.length);
        w.byte(was.length === v.length ? FIELDS : SHAPE);
        if (was.length !== v.length) w.int(v.length);
        const at = w.marks(n);
        for (let i = 0; i < n; i++) if (!same(was[i], v[i])) {
          w.mark(at, i);
          was[i] = this.diff(was[i], v[i]);
        }
        was.length = n;
        for (let i = n; i < v.length; i++) was.push(this.value(v[i]));
        return was;
      }
    } else if (isBox(was) && isBox(v)) {
      const old = Object.keys(was), next = Object.keys(v).filter((k) => sent(v[k]));
      if (old.length === next.length && old.every((k, i) => k === next[i])) {
        w.byte(FIELDS);
        this.fields(was, v, old);
        return was;
      }
      // Одни поля ушли, новые встали в конец. Иначе порядок у читателя был бы другим, и объект идёт целиком.
      const kept = old.filter((k) => Object.hasOwn(v, k) && sent(v[k]));
      const copy: Box = {};
      for (const k of kept) put(copy, k, was[k]);
      for (const k of next.slice(kept.length)) put(copy, k, null);
      if (kept.length && Object.keys(copy).every((k, i) => k === next[i]) && kept.every((k, i) => k === next[i])) {
        w.byte(SHAPE);
        const at = w.marks(old.length);
        old.forEach((k, i) => { if (!Object.hasOwn(copy, k)) w.mark(at, i); });
        this.fields(copy, v, kept);
        w.int(next.length - kept.length);
        for (const k of next.slice(kept.length)) {
          this.name(k);
          put(copy, k, this.value(v[k]));
        }
        return copy;
      }
    }
    if (typeof was === 'object' && was !== null) w.byte(NEW);
    return this.value(v);
  }

  private fields(was: Box, v: Box, keys: string[]) {
    const at = this.w.marks(keys.length);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i]!;
      if (same(was[k], v[k])) continue;
      this.w.mark(at, i);
      put(was, k, this.diff(was[k], v[k]));
    }
  }
}

/** Совпадёт ли у читателя без правок. a - наша копия, b - то, что отправляем. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || a === null) return a === null && (b === undefined || typeof b === 'function' || (typeof b === 'number' && !Number.isFinite(b)));
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (!isBox(b)) return false;
  const keys = Object.keys(a);
  let i = 0;
  for (const k of Object.keys(b)) {
    if (!sent(b[k])) continue;
    if (keys[i++] !== k || !same((a as Box)[k], b[k])) return false;
  }
  return i === keys.length;
}

export type Message =
  | { kind: 'frame'; v: unknown }
  | { kind: 'event'; v: unknown }
  | { kind: 'input'; seq: number; values: unknown[] }
  | { kind: 'act'; name: string; payload: unknown };

/** Читает поток, который написал Encoder. На испорченном сообщении бросает ошибку: дальше этот поток читать нельзя. */
export class Decoder {
  private names: string[] = [];
  private has = false;
  private last: unknown;

  read(bytes: Uint8Array): Message {
    const r = new Reader(bytes), kind = r.byte();
    const m = this.message(r, kind);
    if (r.left) throw new RangeError('Лишнее в конце сообщения');
    return m;
  }

  private message(r: Reader, kind: number): Message {
    if (kind === KIND.full) {
      this.names = [];
      this.last = this.value(r, 0);
      this.has = true;
      return { kind: 'frame', v: this.last };
    }
    if (kind === KIND.diff) {
      if (!this.has) throw new RangeError('Нет кадра, с которым сравнивали');
      this.last = this.patch(r, this.last, 0);
      return { kind: 'frame', v: this.last };
    }
    if (kind === KIND.event) return { kind: 'event', v: new Decoder().value(r, 0) };
    if (kind === KIND.act) return { kind: 'act', name: r.string(), payload: new Decoder().value(r, 0) };
    if (kind === KIND.input) {
      this.names = [];
      this.has = false;
    } else if (kind !== KIND.more || !this.has) throw new RangeError('Неизвестное сообщение');
    const seq = r.int(), values: unknown[] = [];
    for (let n = r.count(); n > 0; n--) {
      this.last = this.has ? this.patch(r, this.last, 0) : this.value(r, 0);
      this.has = true;
      values.push(this.last);
    }
    return { kind: 'input', seq, values };
  }

  private name(r: Reader): string {
    const id = r.int();
    if (id > 0) {
      const k = this.names[id - 1];
      if (k === undefined) throw new RangeError('Неизвестное поле');
      return k;
    }
    const k = r.string();
    if (this.names.length < NAMES) this.names.push(k);
    return k;
  }

  private value(r: Reader, depth: number): unknown {
    if (depth > DEPTH) throw new RangeError('Слишком глубоко');
    const tag = r.byte();
    if (tag === TAG.null) return null;
    if (tag === TAG.true) return true;
    if (tag === TAG.false) return false;
    if (tag === TAG.number) return this.number(r, 0, depth);
    if (tag === TAG.string) return r.string();
    if (tag === TAG.list) return Array.from({ length: r.count() }, () => this.value(r, depth + 1));
    if (tag !== TAG.object) throw new RangeError('Неизвестный тип');
    const o: Box = {};
    for (let n = r.count(); n > 0; n--) put(o, this.name(r), this.value(r, depth + 1));
    return o;
  }

  private number(r: Reader, was: number, depth: number): unknown {
    const code = r.int(), scale = SCALES[code % 4];
    if (scale !== undefined) return (Math.round(was * scale) + unzigzag(Math.floor(code / 4))) / scale;
    return code === OTHER ? r.float() : this.value(r, depth + 1);
  }

  /** Новое значение. Прошлое не трогаем: его ещё может рисовать экран. */
  private patch(r: Reader, was: unknown, depth: number): unknown {
    if (depth > DEPTH) throw new RangeError('Слишком глубоко');
    if (typeof was === 'number') return this.number(r, was, depth);
    if (typeof was !== 'object' || was === null) return this.value(r, depth);
    const how = r.byte();
    if (how === NEW) return this.value(r, depth);
    if (how !== FIELDS && how !== SHAPE) throw new RangeError('Неизвестная правка');
    if (Array.isArray(was)) {
      const length = how === SHAPE ? r.int() : was.length, n = Math.min(was.length, length), marked = r.marks(n);
      const list = was.slice(0, n);
      for (let i = 0; i < n; i++) if (marked(i)) list[i] = this.patch(r, list[i], depth + 1);
      while (list.length < length) list.push(this.value(r, depth + 1));
      return list;
    }
    const o: Box = {}, old = was as Box;
    let keys = Object.keys(old);
    if (how === SHAPE) {
      const gone = r.marks(keys.length);
      keys = keys.filter((_, i) => !gone(i));
    }
    const marked = r.marks(keys.length);
    for (let i = 0; i < keys.length; i++) put(o, keys[i]!, marked(i) ? this.patch(r, old[keys[i]!], depth + 1) : old[keys[i]!]);
    if (how === SHAPE) for (let n = r.count(); n > 0; n--) put(o, this.name(r), this.value(r, depth + 1));
    return o;
  }
}
