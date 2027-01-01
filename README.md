# Critters SDK

Всё, чтобы сделать игру для [Critters](https://critters.neowise.uz) на своём компьютере и отправить её на платформу. Нужен [Bun](https://bun.com) 1.5.

| Пакет | Что внутри |
|---|---|
| [`@unqualified-studio/critters-sdk`](packages/sdk) | Правила, экран, движок матча, проверки. [Полное руководство](packages/sdk/README.md) |
| [`@unqualified-studio/critters-tools`](packages/tools) | Команда `critters`: создать игру, запустить, проверить, отправить |

## Установка

Пакеты лежат в своём реестре, токен и вход не нужны. Один раз скажите Bun, где их брать:

```bash
echo "@unqualified-studio:registry=https://npm.unqualified.uz/" >> ~/.npmrc
```

На Windows допишите строку из кавычек в файл `.npmrc` в своей домашней папке. Затем поставьте `critters`:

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

Сыграйте в черновик на телефоне и отправьте его на проверку. О решении напишет бот:

```bash
critters submit
```

## Вместе с Claude

В каждой новой игре уже лежат правила для агента, скиллы и подключение MCP. Откройте Claude Code в папке игры, разрешите сервер `critters` и опишите, что хотите сделать. Отправляет игру на проверку только автор.

## Разработка SDK

```bash
bun install && bun test && bun run typecheck
```

Версия у обоих пакетов одна. Чтобы выпустить её, увеличьте `version` в обоих `package.json`: после слияния в `main` GitHub Actions опубликует пакеты и поставит тег. Выпущенную версию не заменить.

### Реестр

На `npm.unqualified.uz` работает [Verdaccio](https://verdaccio.org), настройки в `registry`. Скачивать пакеты `@unqualified-studio` может каждый, публиковать - только GitHub Actions этого репозитория: ключ лежит в секрете `NPM_AUTH`. Остальные библиотеки идут с npmjs.com.

Поставить реестр или обновить его настройки может владелец сервера. Первый запуск сам создаст ключ и положит его в секреты, с `--new-key` ключ заменится:

```bash
bash registry/install.sh
```

## Лицензия

[MIT](LICENSE). Шрифты симулятора - по своей лицензии: [LICENSE](packages/tools/simulator/fonts/LICENSE).
