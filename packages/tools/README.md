# critters

Инструменты для игр [Critters](https://critters.neowise.uz). Нужен [Bun](https://bun.com) 1.5.

Пакеты лежат в своём реестре, токен и вход не нужны. Один раз скажите Bun, где их брать:

```bash
echo "@unqualified-studio:registry=https://npm.unqualified.uz/" >> ~/.npmrc
```

На Windows допишите строку из кавычек в файл `.npmrc` в своей домашней папке. Затем поставьте `critters`:

```bash
bun add -g @unqualified-studio/critters-tools
```

| Команда | Что делает |
|---|---|
| `critters login` | Запоминает ключ автора из студии |
| `critters new <имя>` | Создаёт игру и ставит зависимости, с `--realtime` - с физикой |
| `critters dev` | Симулятор платформы |
| `critters check` | Проверяет игру, как это сделает платформа |
| `critters publish` | Проверяет, собирает и отправляет черновик |
| `critters status` | Ваши игры на платформе |
| `critters pack` | Архив игры |
| `critters demo` | Страница, где можно сыграть с роботом без сервера |
| `critters mcp` | MCP-сервер для Claude |
| `critters logout` | Забывает ключ на этом компьютере |

Ключ лежит в `~/.config/critters/access.json`, читать его может только ваш пользователь. В GitHub Actions ключ берётся из `CRITTERS_TOKEN`.

Руководство по играм: [critters-sdk](https://github.com/unqualified-studio/critters-games-sdk/blob/main/packages/sdk/README.md).
