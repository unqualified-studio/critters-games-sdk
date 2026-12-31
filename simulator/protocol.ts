import type { CheckResult } from '../src/check.ts';
import type { Manifest } from '../src/manifest.ts';
import type { Frame, MatchResult, ScreenPlayer } from '../src/types.ts';

export type Setup = { players: number; solo: boolean; /** Командами, а не каждый за себя. */ teams?: boolean };
export type ToPage =
  | { t: 'start'; run: number; manifest: Manifest; players: ScreenPlayer[]; setup: Setup; checks: CheckResult[] }
  | { t: 'error'; error: string }
  | { t: 'checks'; list: CheckResult[] }
  | { t: 'players'; players: ScreenPlayer[] }
  | { t: 'frame'; id: string; f: Frame }
  | { t: 'event'; id: string; e: unknown }
  | { t: 'state'; state: unknown }
  | { t: 'result'; result: MatchResult }
  | { t: 'log'; log: string[] };
export type FromPage =
  | ({ t: 'new' } & Setup)
  | { t: 'act'; id: string; a: string; p: unknown }
  | { t: 'input'; id: string; s: number; v: unknown[] }
  | { t: 'online'; id: string; on: boolean }
  | { t: 'leave'; id: string }
  | { t: 'restart' }
  | { t: 'skip' };
