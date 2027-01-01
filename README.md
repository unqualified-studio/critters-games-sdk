# Critters SDK

Всё, чтобы сделать игру для [Critters](https://critters.neowise.uz) на своём компьютере и отправить её на платформу. Нужен [Bun](https://bun.com) 1.5.

| Пакет | Что внутри |
|---|---|
| [`@unqualified-studio/critters-sdk`](packages/sdk) | Правила, экран, движок матча, проверки. [Полное руководство](packages/sdk/README.md) |
| [`@unqualified-studio/critters-tools`](packages/tools) | Команда `critters`: создать игру, запустить, проверить, отправить |

## Установка

Пакеты лежат в GitHub Packages, а он пускает только после входа, даже к открытым пакетам. Один раз на компьютере:

1. Создайте [токен GitHub](https://github.com/settings/tokens/new?scopes=read:packages&description=critters) с одним правом `read:packages`.
2. Войдите. Логин - ваш на GitHub, пароль - этот токен:

   ```bash
   npm login --scope=@unqualified-studio --auth-type=legacy --registry=https://npm.pkg.github.com
   ```

3. Поставьте `critters`:

   ```bash
   bun add -g @unqualified-studio/critters-tools
   ```

## Новая игра

Создайте игру. С `--realtime` в конце получится заготовка с физикой, без него - игра по ходам:

```bash
critters new find-pair
```

```bash
cd find-pair && bun run dev
```

## Отправить на Critters

Получите ключ в студии (профиль Critters → «Стать разработчиком»), войдите один раз и отправьте черновик:

```bash
critters login
```

```bash
critters publish
```

## Разработка SDK

```bash
bun install && bun test && bun run typecheck
```

Версия у обоих пакетов одна. Чтобы выпустить её, увеличьте `version` в обоих `package.json`: после слияния в `main` GitHub Actions опубликует пакеты и поставит тег. Выпущенную версию не заменить.

## Лицензия

[MIT](LICENSE). Шрифты симулятора - по своей лицензии: [LICENSE](packages/tools/simulator/fonts/LICENSE).
