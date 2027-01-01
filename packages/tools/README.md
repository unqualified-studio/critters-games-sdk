# critters

Инструменты для игр [Critters](https://critters.neowise.uz). Нужен [Bun](https://bun.com) 1.5.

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
