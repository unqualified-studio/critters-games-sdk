import { texts } from '@unqualified-studio/critters-sdk/client';

export const t = texts({
  en: {
    exit: 'Leave the game', round: (n: number, turn: string) => `Round ${n} · ${turn}`, yourTurn: 'your turn', turnOf: (name: string) => `${name}’s turn`,
    draw: 'The round is a draw', won: 'The round is yours!', lost: (name: string) => `${name} takes the round`,
    column: (n: number) => `Column ${n}`, wins: (n: number, of: number) => `Wins: ${n} of ${of}`,
  },
  ru: {
    exit: 'Выйти из игры', round: (n, turn) => `Раунд ${n} · ${turn}`, yourTurn: 'ваш ход', turnOf: (name) => `ходит ${name}`,
    draw: 'Ничья в раунде', won: 'Раунд ваш!', lost: (name) => `Раунд берёт ${name}`,
    column: (n) => `Столбец ${n}`, wins: (n, of) => `Побед: ${n} из ${of}`,
  },
  uz: {
    exit: 'Oʻyindan chiqish', round: (n, turn) => `${n}-raund · ${turn}`, yourTurn: 'sizning navbatingiz', turnOf: (name) => `navbat: ${name}`,
    draw: 'Raund durang', won: 'Raund sizniki!', lost: (name) => `Raund gʻolibi: ${name}`,
    column: (n) => `${n}-ustun`, wins: (n, of) => `Gʻalabalar: ${of} tadan ${n} ta`,
  },
});
