import type { Action, Ctx, GameDefinition, Guard, Payload, RobotDefinition, Shape } from './types.ts';

export type { Ctx, GameDefinition, Guard, Player, RobotDefinition, RobotTools, Thought } from './types.ts';

/**
 * Начало любых правил: const { action, defineGame } = rules<State>();
 * Так состояние и ходы получают точные типы.
 */
export function rules<S, I = never>() {
  function action(run: (ctx: Ctx, state: S, player: string) => void): Action<S>;
  function action<P extends Shape>(shape: P, run: (ctx: Ctx, state: S, player: string, payload: Payload<P>) => void): Action<S>;
  function action(a: Shape | ((...args: any[]) => void), b?: (...args: any[]) => void): Action<S> {
    return typeof a === 'function' ? { shape: {}, run: a } : { shape: a, run: b! };
  }
  return { action, defineGame: (game: GameDefinition<S, I>) => game };
}

export const defineRobot = <V, I = never>(robot: RobotDefinition<V, I>) => robot;

// Проверки данных хода. Ход, который их не прошёл, платформа просто отбросит.
export const int = (min: number, max: number): Guard<number> => (v): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
export const num = (min: number, max: number): Guard<number> => (v): v is number => Number.isFinite(v) && (v as number) >= min && (v as number) <= max;
export const bool = (): Guard<boolean> => (v): v is boolean => typeof v === 'boolean';
export const text = (max: number): Guard<string> => (v): v is string => typeof v === 'string' && v.length <= max && v.trim() !== '';
export const oneOf = <const T extends string | number>(...list: T[]): Guard<T> => (v): v is T => list.includes(v as T);
export const list = <T>(item: Guard<T>, max: number): Guard<T[]> => (v): v is T[] => Array.isArray(v) && v.length <= max && v.every(item);
export const shape = <P extends Shape>(fields: P): Guard<Payload<P>> => (v): v is Payload<P> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && Object.entries(fields).every(([k, ok]) => ok((v as Record<string, unknown>)[k]));
