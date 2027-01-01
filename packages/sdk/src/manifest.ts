import { DEFAULT_LANG, LANGS, type Lang } from './lang.ts';
import type { Access } from './types.ts';

export { DEFAULT_LANG, LANGS, LANG_NAMES, type Lang, type Texts, langOf, ruPlural } from './lang.ts';

export const SDK_VERSION = 1;
export const ACCESS: readonly Access[] = ['microphone', 'camera', 'motion', 'location'];

export type MetricInfo = { title: string; /** Сумма, среднее на одно событие или доля в процентах. */ type: 'sum' | 'avg' | 'share'; unit?: string };

/** Перевод текстов игры. Чего нет, берём из английского, а нет и там - из основного текста. */
export type ManifestTexts = { title?: string; genre?: string; about?: string; rules?: string; changes?: string; /** Названия показателей из metrics. */ metrics?: Record<string, string> };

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
  players: { min: number; max: number; /** С каким числом игроков матч ещё продолжается. */ keep: number; /** Из чего хозяин выбирает в лобби. Пусто - выбора нет, годится любое число от min до max. */ options: number[]; /** По сколько человек в команде, если хозяин выберет игру командами. 0 - команд в игре нет. */ teams: number };
  /** Можно ли играть одному с роботом. */
  robot: boolean;
  mode: 'turns' | 'realtime';
  /** Сколько минут может длиться матч. Дольше часа - только в одиночной игре. */
  minutes: number;
  hz: number;
  /** Быстрая сеть: ходы и кадры на каждом шаге. Трафика вдвое больше. */
  fast: boolean;
  color: string;
  metrics: Record<string, MetricInfo>;
  /** Что игра попросит у игрока: микрофон, камеру, датчики движения, геопозицию. */
  access: Access[];
  /** Язык основных текстов. */
  lang: Lang;
  /** Тексты на остальных языках. */
  i18n: Partial<Record<Lang, ManifestTexts>>;
};

export const MAX_PLAYERS = 8;
/** Обычный предел матча и самый большой, на всю ночь. */
export const MATCH_MINUTES = 60;
export const LONG_MINUTES = 12 * 60;

const LENGTHS = { title: 30, genre: 20, about: 60, rules: 400, changes: 500 } as const;
type TextKey = keyof typeof LENGTHS;
const TEXT_KEYS = Object.keys(LENGTHS) as TextKey[];

/** Та же игра с текстами на нужном языке. Работает и со старыми сборками, где переводов нет. */
export function localize<M extends Pick<Manifest, TextKey | 'metrics'> & Partial<Pick<Manifest, 'lang' | 'i18n'>>>(m: M, lang: Lang): M {
  if (!m.i18n || lang === (m.lang ?? 'ru')) return m;
  const list = [m.i18n[lang], ...((m.lang ?? 'ru') === DEFAULT_LANG ? [] : [m.i18n[DEFAULT_LANG]])];
  const out = { ...m };
  for (const key of TEXT_KEYS) {
    const found = list.find((t) => t?.[key])?.[key];
    if (found) out[key] = found;
  }
  out.metrics = Object.fromEntries(Object.entries(m.metrics).map(([name, x]) => [name, { ...x, title: list.find((t) => t?.metrics?.[name])?.metrics?.[name] ?? x.title }]));
  return out;
}

/** Каких текстов не хватает для всех языков платформы. Показатели видят только администраторы, их не требуем. */
export function missingTexts(m: Manifest): string[] {
  return LANGS.filter((l) => l !== m.lang).flatMap((l) => TEXT_KEYS.filter((k) => m[k] && !m.i18n[l]?.[k]).map((k) => `i18n.${l}.${k}`));
}

const FIELDS = ['$schema', 'id', 'version', 'sdk', ...TEXT_KEYS, 'players', 'robot', 'mode', 'hz', 'fast', 'minutes', 'color', 'access', 'metrics', 'lang', 'i18n'];
const PLAYER_FIELDS = ['min', 'max', 'keep', 'options', 'teams'];

export function unknownFields(raw: Record<string, any>): string[] {
  return [...Object.keys(raw).filter((k) => !FIELDS.includes(k)), ...Object.keys(raw.players ?? {}).filter((k) => !PLAYER_FIELDS.includes(k)).map((k) => `players.${k}`)];
}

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

  need(typeof o.id === 'string' && /^[a-z][a-z0-9-]{1,29}$/.test(o.id), 'id - от 2 до 30 знаков: строчные латинские буквы, цифры и дефисы, первой идёт буква');
  need(typeof o.version === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(o.version), 'version - три числа через точку, например 1.0.0');
  need(o.sdk === SDK_VERSION, `sdk - ${SDK_VERSION}, другие версии эта платформа не знает`);
  const title = str('title', LENGTHS.title);
  const genre = str('genre', LENGTHS.genre, false);
  const about = str('about', LENGTHS.about, false);
  const rules = str('rules', LENGTHS.rules);
  const changes = str('changes', LENGTHS.changes, false);
  need(o.lang === undefined || LANGS.includes(o.lang), `lang - язык основных текстов: ${LANGS.join(', ')}`);
  const lang: Lang = LANGS.includes(o.lang) ? o.lang : 'ru';
  const p = o.players ?? {};
  need(whole(p.min, 1, MAX_PLAYERS) && whole(p.max, p.min, MAX_PLAYERS), `players - min и max от 1 до ${MAX_PLAYERS}, min не больше max`);
  need(p.keep === undefined || whole(p.keep, 1, p.min), 'players.keep - от 1 до players.min');
  const options: number[] = Array.isArray(p.options) ? p.options : [];
  need(p.options === undefined || (Array.isArray(p.options) && options.every((n, i) => whole(n, Math.max(2, p.min), p.max) && (i === 0 || n > options[i - 1]!))),
    'players.options - список чисел по возрастанию, каждое не меньше 2 и в пределах min и max');
  need(p.teams === undefined || p.teams === 0 || (whole(p.teams, 2, MAX_PLAYERS) && p.max % p.teams === 0), 'players.teams - сколько человек в команде: от 2, и max делится на это число');
  need(o.robot === undefined || typeof o.robot === 'boolean', 'robot - true или false');
  need(o.mode === 'turns' || o.mode === 'realtime', 'mode - turns или realtime');
  need(o.hz === undefined || (o.mode === 'realtime' && whole(o.hz, 10, 60)), 'hz - от 10 до 60, только для realtime');
  need(o.fast === undefined || o.fast === false || (o.fast === true && o.mode === 'realtime'), 'fast - true или false, только для realtime');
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
  const i18n: Manifest['i18n'] = {};
  if (o.i18n !== undefined) {
    const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
    need(isObject(o.i18n), 'i18n - переводы по языкам, например { "en": { "title": "..." } }');
    for (const [l, texts] of isObject(o.i18n) ? Object.entries(o.i18n) : []) {
      if (!LANGS.includes(l as Lang) || l === lang || !isObject(texts)) {
        need(false, `i18n.${l} - нужен объект с текстами, языки: ${LANGS.filter((x) => x !== lang).join(', ')}`);
        continue;
      }
      const own: ManifestTexts = {};
      for (const [key, v] of Object.entries(texts)) {
        if (key === 'metrics') {
          const ok = isObject(v) && Object.entries(v).every(([name, t]) => Object.hasOwn(metrics, name) && typeof t === 'string' && t.trim() !== '' && t.length <= 40);
          need(ok, `i18n.${l}.metrics - названия показателей из metrics, до 40 символов`);
          if (ok) own.metrics = v as Record<string, string>;
          continue;
        }
        const max = Object.hasOwn(LENGTHS, key) ? LENGTHS[key as TextKey] : 0;
        const ok = max > 0 && typeof v === 'string' && v.trim() !== '' && v.length <= max;
        need(ok, max ? `i18n.${l}.${key} - строка до ${max} символов` : `i18n.${l}.${key} - такого текста нет, можно: ${TEXT_KEYS.join(', ')}, metrics`);
        if (ok) own[key as TextKey] = (v as string).trim();
      }
      i18n[l as Lang] = own;
    }
  }
  if (errors.length) return { manifest: null, errors };
  return {
    errors: [],
    manifest: {
      id: o.id, version: o.version, sdk: o.sdk, title, genre, about, rules, changes, metrics, access, lang, i18n,
      players: { min: p.min, max: p.max, keep: p.keep ?? Math.min(2, p.min), options, teams: p.teams ?? 0 },
      robot: o.robot ?? false, mode: o.mode, minutes: o.minutes ?? MATCH_MINUTES, hz: o.hz ?? 60, fast: o.fast ?? false, color: o.color.toLowerCase(),
    },
  };
}
