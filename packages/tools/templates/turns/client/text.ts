import { texts } from '@unqualified-studio/critters-sdk/client';

export const t = texts({
  en: {
    exit: 'Leave the game', yourTurn: 'Your turn', turnOf: (name: string) => `${name}’s turn`,
    cell: (n: number, who: string | null) => (who ? `Cell ${n}: ${who}` : `Cell ${n}, empty`),
  },
  ru: {
    exit: 'Выйти из игры', yourTurn: 'Ваш ход', turnOf: (name) => `Ходит ${name}`,
    cell: (n, who) => (who ? `Клетка ${n}: ${who}` : `Клетка ${n}, свободна`),
  },
  uz: {
    exit: 'Oʻyindan chiqish', yourTurn: 'Sizning navbatingiz', turnOf: (name) => `Navbat: ${name}`,
    cell: (n, who) => (who ? `${n}-katak: ${who}` : `${n}-katak, boʻsh`),
  },
});
