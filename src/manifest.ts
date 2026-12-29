import type { Access } from './types.ts';

export const SDK_VERSION = 1;
export const ACCESS: readonly Access[] = ['microphone', 'camera', 'motion', 'location'];

export type MetricInfo = { title: string; /** Сумма, среднее на одно событие или доля в процентах. */ type: 'sum' | 'avg' | 'share'; unit?: string };

/** Содержимое game.json после проверки. */
export type Manifest = {
  id: string;
  version: string;
  sdk: number;
  title: string;
  /** Жанр одним-двумя словами. Пустая строка - не указан. */
  genre: string;
  about: string;
  rules: string;
  /** Что нового в этой версии. Видят администраторы. */
  changes: string;
  players: { min: number; max: number; /** С каким числом игроков матч ещё продолжается. */ keep: number; /** Из чего хозяин выбирает в лобби. Пусто - выбора нет, годится любое число от min до max. */ options: number[] };
  /** Можно ли играть одному с роботом. */
  robot: boolean;
  mode: 'turns' | 'realtime';
  /** Сколько минут может длиться матч. Дольше часа - только в одиночной игре. */
  minutes: number;
  hz: number;
  color: string;
  metrics: Record<string, MetricInfo>;
  /** Что игра попросит у игрока: микрофон, камеру, датчики движения, геопозицию. */
  access: Access[];
};

export const MAX_PLAYERS = 8;
/** Обычный предел матча и самый большой, на всю ночь. */
export const MATCH_MINUTES = 60;
export const LONG_MINUTES = 12 * 60;

/** Проверяет game.json и сразу называет все ошибки, а не первую. */
export function parseManifest(raw: unknown): { manifest: Manifest; errors: [] } | { manifest: null; errors: string[] } {
  const errors: string[] = [];
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { manifest: null, errors: ['game.json: нужен объект'] };
  const o = raw as Record<string, any>;
  const need = (ok: boolean, message: string) => void (ok || errors.push(`game.json: ${message}`));
  const str = (key: string, max: number, required = true) => {
    const v = o[key];
    if (!required && (v === undefined || v === '')) return '';
    const good = typeof v === 'string' && v.trim() !== '' && v.length <= max;
    need(good, `${key} - строка до ${max} символов`);
    return good ? v.trim() : '';
  };
  const whole = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

  need(typeof o.id === 'string' && /^[a-z][a-z0-9-]{1,29}$/.test(o.id), 'id - от 2 до 30 латинских букв, цифр и дефисов, первая буква');
  need(typeof o.version === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(o.version), 'version - три числа через точку, например 1.0.0');
  need(o.sdk === SDK_VERSION, `sdk - ${SDK_VERSION}, другие версии эта платформа не знает`);
  const title = str('title', 30);
  const genre = str('genre', 20, false);
  const about = str('about', 60, false);
  const rules = str('rules', 400);
  const changes = str('changes', 500, false);
  const p = o.players ?? {};
  need(whole(p.min, 1, MAX_PLAYERS) && whole(p.max, p.min, MAX_PLAYERS), `players - min и max от 1 до ${MAX_PLAYERS}, min не больше max`);
  need(p.keep === undefined || whole(p.keep, 1, p.min), 'players.keep - от 1 до players.min');
  const options: number[] = Array.isArray(p.options) ? p.options : [];
  need(p.options === undefined || (Array.isArray(p.options) && options.every((n, i) => whole(n, Math.max(2, p.min), p.max) && (i === 0 || n > options[i - 1]!))),
    'players.options - список чисел по возрастанию, каждое не меньше 2 и в пределах min и max');
  need(o.robot === undefined || typeof o.robot === 'boolean', 'robot - true или false');
  need(o.mode === 'turns' || o.mode === 'realtime', 'mode - turns или realtime');
  need(o.hz === undefined || (o.mode === 'realtime' && whole(o.hz, 10, 60)), 'hz - от 10 до 60, только для realtime');
  need(o.minutes === undefined || whole(o.minutes, 1, MATCH_MINUTES) || (whole(o.minutes, 1, LONG_MINUTES) && p.max === 1 && o.mode === 'turns'),
    `minutes - от 1 до ${MATCH_MINUTES}, а в одиночной игре с mode: turns до ${LONG_MINUTES}`);
  need(typeof o.color === 'string' && /^#[0-9a-f]{6}$/i.test(o.color), 'color - цвет вида #7c3cf0');
  const access: Access[] = Array.isArray(o.access) ? o.access : [];
  need(o.access === undefined || (Array.isArray(o.access) && access.every((a) => ACCESS.includes(a)) && new Set(access).size === access.length), `access - список без повторов из: ${ACCESS.join(', ')}`);
  const metrics: Manifest['metrics'] = {};
  if (o.metrics !== undefined) {
    const entries = typeof o.metrics === 'object' && o.metrics !== null ? Object.entries<any>(o.metrics) : [];
    need(entries.length > 0 && entries.length <= 12, 'metrics - от 1 до 12 метрик');
    for (const [name, m] of entries) {
      const ok = /^[a-z][a-z0-9_]{0,29}$/.test(name) && typeof m?.title === 'string' && m.title.length <= 40
        && ['sum', 'avg', 'share'].includes(m.type) && (m.unit === undefined || (typeof m.unit === 'string' && m.unit.length <= 10));
      need(ok, `metrics.${name} - нужны title до 40 символов и type: sum, avg или share`);
      if (ok) metrics[name] = { title: m.title, type: m.type, ...(m.unit && { unit: m.unit }) };
    }
  }
  if (errors.length) return { manifest: null, errors };
  return {
    errors: [],
    manifest: {
      id: o.id, version: o.version, sdk: o.sdk, title, genre, about, rules, changes, metrics, access,
      players: { min: p.min, max: p.max, keep: p.keep ?? Math.min(2, p.min), options },
      robot: o.robot ?? false, mode: o.mode, minutes: o.minutes ?? MATCH_MINUTES, hz: o.hz ?? 60, color: o.color.toLowerCase(),
    },
  };
}
