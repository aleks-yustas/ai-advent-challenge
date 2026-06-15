# AI Agent Project Notes

Краткая карта проекта по веткам. Подробный справочник классов и методов: [API.md](./API.md).

## Текущая архитектура

Проект построен как модульный CLI-агент:

- `index.js` - консольный интерфейс, команды меню, запуск сервисов.
- `agents/assistant-agent.js` - центральная сущность агента и сбор контекста для LLM.
- `services/llm.js` - единственная точка вызова LLM API.
- `services/history.js` - история диалога.
- `services/prompt-loader.js` - загрузка системного prompt из Markdown.
- `services/token-accounting.js` - учет токенов и стоимости.
- `services/file-context.js` - временное подключение локальных файлов в контекст.
- `services/compression.js` - сжатие старой истории в единый summary.
- `services/demo-script.js` - подстановка демо-сообщений из внешнего файла.
- `config/agent-config.js` - модель, пути, лимиты, цены и настройки.
- `config/system-prompt.md` - роль и поведение агента.

Runtime-файлы игнорируются Git:

- `data/history.json`
- `data/usage.json`
- `data/compression.json`

## Ветки и этапы

### `task-6` - Агент с памятью только в рамках запуска

Задача: сделать отдельную сущность агента, которая принимает запрос, вызывает LLM и использует историю внутри текущей сессии.

Что есть:

- CLI на `node index.js`.
- Класс `AssistantAgent`.
- Вызов LLM через `LlmService`.
- История хранится в памяти процесса.
- После перезапуска история теряется.

Ключевые файлы:

- `index.js` - команды CLI и пользовательский ввод.
- `agents/assistant-agent.js` - метод `chat()`, сбор контекста и вызов LLM.
- `services/history.js` - in-memory история.
- `services/llm.js` - OpenAI Responses API.
- `services/prompt-loader.js` - внешний system prompt.

### `task-7` - Сохранение контекста между запусками

Задача: сохранять и восстанавливать историю диалога.

Что добавлено:

- История пишется в `data/history.json`.
- При запуске история загружается обратно.
- Агент продолжает диалог после перезапуска.
- `data/history.json` добавлен в `.gitignore`, чтобы реальные диалоги не уходили в репозиторий.

Ключевые файлы:

- `services/history.js` - `load()`, `save()`, `clear()`.
- `agents/assistant-agent.js` - сохраняет запрос и ответ после каждого шага.
- `.gitignore` - исключает runtime-историю.

### `task-8` - Работа с токенами, стоимостью и файлами

Задача: считать токены и стоимость запросов, показать влияние размера контекста.

Что добавлено:

- Учет `input`, `output`, `total`, `cached input`.
- Расчет стоимости по локальной таблице цен ProxyAPI.
- Команды `/usage` и `/clear-usage`.
- Оценка текущего контекста и предупреждение о переполнении.
- Подключение локальных файлов и папок для быстрого роста контекста.

Ключевые файлы:

- `services/token-accounting.js` - оценки, фактический `usage`, стоимость.
- `services/file-context.js` - `/attach-file`, `/attach-folder`, `/files`.
- `index.js` - меню токенов и файлов.
- `config/agent-config.js` - цены, лимит контекста, настройки файлов.

Важно:

- Точные токены берутся из `response.usage`, если API их вернул.
- Разбивка input на system/history/files/current request является расчетной.
- Файлы напрямую влияют на контекстное окно, но не сохраняются в историю.

### `task-9` - Управление контекстом через сжатие истории

Задача: экономить токены истории через summary.

Что добавлено:

- Команды `/compression`, `/compression on`, `/compression off`, `/compression rebuild`, `/compression reset`.
- Последние `10` сообщений остаются как есть.
- Все более старые сообщения сжимаются блоками по `10` в один общий накопительный summary.
- В LLM-контекст идет один summary последней версии плюс свежие сообщения.
- Полная история остается в `data/history.json`.
- Summary хранится отдельно в `data/compression.json`.
- Демо-режим подставляет пользовательские сообщения из файла без автоматической отправки.

Ключевые файлы:

- `services/compression.js` - состояние сжатия, пересчет summary, выбор сообщений для контекста.
- `services/demo-script.js` - загрузка файла сценария и выдача следующего сообщения.
- `agents/assistant-agent.js` - вызывает компрессию перед LLM-запросом.
- `services/token-accounting.js` - показывает raw/compressed history tokens и экономию.
- `index.js` - команды управления сжатием.

## Основные CLI-команды

- `/help` - список команд.
- `/info` - конфигурация агента.
- `/history` - полная история диалога.
- `/stats` - сообщения, запросы, токены, стоимость.
- `/usage` - подробный отчет по токенам и стоимости.
- `/clear` - очистить историю и summary.
- `/clear-usage` - очистить статистику токенов.
- `/attach-file <path>` - подключить файл в контекст.
- `/attach-folder <path>` - подключить папку в контекст.
- `/files` - список подключенных файлов.
- `/clear-files` - убрать файловый контекст.
- `/compression` - состояние сжатия.
- `/compression on` - включить сжатие.
- `/compression off` - выключить сжатие.
- `/compression rebuild` - пересобрать summary.
- `/compression reset` - очистить summary.
- `/demo load <path>` - загрузить демо-сообщения из файла.
- `/demo next` - подставить следующее демо-сообщение в строку ввода.
- `/demo status` - показать прогресс демо-сценария.
- `/demo reset` - начать демо-сценарий сначала.
- `/demo clear` - отключить демо-файл.
- `/exit` - сохранить данные и выйти.

## Быстрая проверка

```bash
git switch task-9
node index.js
```

Проверка памяти:

```text
Меня зовут Алекс.
/exit
```

После перезапуска:

```text
Как меня зовут?
```

Проверка токенов:

```text
/usage
/attach-file ./some-large-file.txt
/usage
```

Проверка сжатия:

```text
/compression on
/compression
/usage
```

Проверка демо-режима для `task-9`:

```text
/demo load examples/task-9-demo-script.txt
/demo status
/demo next
```

После `/demo next` сообщение только подставляется в строку ввода. Для отправки нажмите Enter вручную; перед отправкой текст можно отредактировать.
