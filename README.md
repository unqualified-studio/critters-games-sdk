# Critters SDK

Всё, чтобы сделать игру для [Critters](https://github.com/verve-neowise/critters-games): правила, экран, робот, проверки и симулятор платформы на своём компьютере. Нужен [Bun](https://bun.com) 1.5.

## Новая игра

Возьмите SDK рядом с будущей игрой:

```bash
git clone https://github.com/verve-neowise/critters-sdk && cd critters-sdk && bun install && cd ..
```

Создайте игру. С `--realtime` получится заготовка с физикой, без него - игра по ходам:

```bash
bun critters-sdk/cli/index.ts new find-pair
```

```bash
cd find-pair && bun install && bun run dev
```

Откроется симулятор: http://localhost:4400. Заготовка уже играется, меняйте её под себя, экран обновляется сам.

## Симулятор

Внутри работают тот же движок и то же окно игры, что на платформе:

- от одного до восьми телефонов рядом или матч с роботом;
- задержка сети, обрыв связи, перезагрузка экрана и выход любого игрока;
- «Промотать таймер», чтобы не ждать;
- «Перезапуск сервера»: матч продолжается из сохранённой копии;
- состояние матча, журнал событий и результаты проверок.

## Из чего состоит игра

```
game.json          название, правила, число игроков, режим
server/index.ts    правила
server/robot.ts    соперник-робот, если нужен
client/index.tsx   экран
shared/            общее для правил и экрана
assets/            cover и icon: svg, png, jpg или webp
```

### game.json

| Поле | Значение |
|---|---|
| `id` | Латинские буквы, цифры и дефисы. После публикации не меняйте |
| `version` | Например `1.0.0`. Увеличивайте с каждой новой сборкой |
| `sdk` | `1` |
| `title`, `about`, `rules` | Название до 30 символов, пояснение до 60, правила до 400 |
| `players` | `min` и `max` от 1 до 8. `keep` - с каким числом игроков матч ещё продолжается |
| `robot` | `true`, если можно играть с роботом |
| `mode` | `turns` - по ходам и раундам, `realtime` - физика |
| `hz` | Шагов физики в секунду для `realtime`, от 10 до 60 |
| `color` | Цвет игры вида `#7c3cf0` |
| `metrics` | Свои показатели для аналитики: `title`, `type` (`sum`, `avg`, `share`), `unit` |

### Правила

```ts
import { int, rules } from '@critters/sdk';

type State = { cells: (string | null)[]; turn: string };
const { action, defineGame } = rules<State>();

export default defineGame({
  start(ctx) {
    const first = ctx.shuffle(ctx.present)[0]!;
    ctx.timer(20_000, first);
    return { cells: Array(9).fill(null), turn: first };
  },
  actions: {
    // Ход с неподходящими данными платформа отбросит сама.
    put: action({ cell: int(0, 8) }, (ctx, state, player, { cell }) => { /* ход */ }),
  },
  timeout(ctx, state) { /* время вышло */ },
  leave(ctx, state, player) { /* игрок вышел */ },
  view: (state, player) => ({ /* что видит этот игрок */ }),
  scores: (state) => ({ p1: 0, p2: 0 }),
});
```

| `ctx` | Что делает |
|---|---|
| `players`, `present` | Все игроки и id тех, кто ещё в игре |
| `random()`, `shuffle(list)` | Случайность. `Math.random` не используйте: после сбоя матч пойдёт иначе |
| `timer(ms, player?)` | Один таймер на матч. С игроком он ждёт, пока тот вернёт связь |
| `emit(event, to?)` | Разовое событие для экрана: звук, вспышка |
| `metric(name, value?, player?)` | Показатель из `game.json` |
| `saved(player)`, `save(player, data)` | Память об игроке между матчами: рекорд, уровень |
| `finish()` | Конец матча. Места платформа расставит по `scores` |

Три правила:

1. **Состояние - обычные данные**, которые переживут `JSON`. Так матч продолжается после сбоя.
2. **Секреты не кладите во `view`.** Всё, что там есть, игрок может увидеть.
3. **Об игроке известно** только имя, аватарка, цвет и номер в этом матче: `p1`, `p2`.

В `realtime` вместо `actions` нужны `step` (один шаг физики), `input` (проверка действий) и `idle` (действие, пока игрок ничего не прислал).

### Экран

На React:

```tsx
import '@critters/sdk/theme.css';
import { Avatar, startGame, useGame } from '@critters/sdk/react';

function Game() {
  const { me, view, act, haptic, player } = useGame<View>();
  return <button onClick={() => { act('put', { cell: 4 }); haptic('light'); }}>Сходить</button>;
}
startGame(<Game />);
```

Без React возьмите `connect()` из `@critters/sdk/client`. Для физики там есть `createPredictor`: свой игрок двигается без задержки, остальные плавно. Пример - в `templates/realtime`.

Шапку с игроками, счётом, временем и выходом рисует платформа. У окна игры нет доступа к сети, поэтому картинки и звуки импортируйте в код: сборка вложит их внутрь.

## Проверить и отправить

| Команда | Что делает |
|---|---|
| `bun run check` | Проверяет игру так же, как платформа: старт, выходы, мусорные ходы, продолжение из копии, матч с роботом |
| `bun run pack` | Проверяет и собирает `dist/имя-версия.zip` |
| `bunx critters publish` | Собирает и отправляет черновик. Нужны `CRITTERS_URL` и `CRITTERS_TOKEN` |

Архив можно отправить и боту с аккаунта администратора. Игра появится черновиком, открывают её для всех в приложении: Профиль → Управление играми.

## Разработка SDK

```bash
bun install && bun test && bun run typecheck
```

Платформа хранит SDK у себя в `vendor`. Чтобы обновить его там, выполните в её папке `bash scripts/sdk.sh`: SDK должен лежать рядом, в папке `critters-sdk`.
