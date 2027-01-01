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
| `critters dev` | Симулятор платформы, порт - `--port 4401` |
| `critters check` | Проверяет игру, как это сделает платформа |
| `critters shot` | Снимает экран посреди матча: ширина 320 и 390, три языка |
| `critters edit` | Меняет название, описание, цвет, переводы и картинки |
| `critters publish` | Проверяет, собирает и отправляет черновик |
| `critters submit` | Отправляет черновик на проверку |
| `critters withdraw` | Снимает с проверки |
| `critters stats` | Игроки, матчи, оценки, комментарии и ошибки в правилах. Срок: `--days 1`, `7` или `30` |
| `critters story` | Добавляет свежий выпуск в вашу историю, друзья видят её 24 часа |
| `critters status` | Ваши игры: версии, решения, оценка, игроки |
| `critters rollback` | Возвращает одобренную версию |
| `critters hide`, `critters show` | Скрывает игру из каталога и возвращает |
| `critters pack` | Архив игры |
| `critters demo` | Страница, где можно сыграть с роботом без сервера |
| `critters mcp` | MCP-сервер для Claude. В новой игре уже подключён, в папке с играми: `claude mcp add critters -- critters mcp .` |
| `critters logout` | Забывает ключ на этом компьютере |

Без команды `critters` откроет меню, `critters help` покажет все параметры, `critters edit --help` - параметры одной команды. В папке игры её `id` указывать не нужно.

`critters edit` без параметров спрашивает, что изменить. Для скриптов есть параметры:

```bash
critters edit --title "Кости" --version 1.1.0 --changes "Новый режим"
critters edit --lang en --title "Dice"
critters edit --cover обложка.png --shot-1 кадр.png
```

Игроки увидят оформление в новой версии, когда её одобрят. `hide` и `rollback` просят подтверждение, в скриптах добавьте `--yes`.

Если администратор разрешил вам публиковать без проверки, `submit` сразу открывает версию всем и тоже просит подтверждение. На проверку она уйдёт, только если просит новые доступы к телефону.

Ключ лежит в `~/.config/critters/access.json`, читать его может только ваш пользователь. В GitHub Actions ключ берётся из `CRITTERS_TOKEN`.

Руководство по играм: [critters-sdk](https://github.com/unqualified-studio/critters-games-sdk/blob/main/packages/sdk/README.md).
