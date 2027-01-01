/** Языки платформы. Первый - запасной: на нём говорим с тем, чей язык не знаем. */
export const LANGS = ['en', 'ru', 'uz'] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = 'en';
/** Как язык называет себя сам. */
export const LANG_NAMES: Record<Lang, string> = { en: 'English', ru: 'Русский', uz: 'Oʻzbekcha' };

/** Язык платформы по коду вида ru, ru-RU или uz_Latn. */
export function langOf(code: unknown): Lang {
  const base = typeof code === 'string' ? code.toLowerCase().split(/[-_]/)[0] : '';
  return LANGS.find((l) => l === base) ?? DEFAULT_LANG;
}

/** Русская форма слова: 1 игрок, 2 игрока, 5 игроков. В английском и узбекском хватает сравнения с единицей. */
export function ruPlural(n: number, one: string, few: string, many: string): string {
  const d = Math.abs(n) % 10, h = Math.abs(n) % 100;
  if (!Number.isInteger(n)) return few;
  return d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
}

/** Тексты на всех языках. Набор задаёт английский: пропущенную строку найдёт typecheck. */
export type Texts<T> = { en: T } & Record<Exclude<Lang, 'en'>, NoInfer<T>>;
