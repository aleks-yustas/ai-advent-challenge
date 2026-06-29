# MCP: Дни 16–20

## День 16. Подключение MCP

### Что сделано

Реализован собственный MCP-клиент без SDK — через raw JSON-RPC 2.0 поверх stdio.

**[`services/mcp-stdio-client.js`](../services/mcp-stdio-client.js)** — клиент запускает MCP-сервер как дочерний процесс, отправляет JSON-строки в stdin и читает ответы из stdout по одной строке. Поддерживает `initialize` handshake, `tools/list` и `tools/call`.

**[`services/mcp-http-client.js`](../services/mcp-http-client.js)** — клиент для MCP Streamable HTTP (спецификация 2025-03-26). Отправляет POST на `/mcp` с заголовком `Accept: application/json, text/event-stream`. Умеет разбирать как JSON-ответ так и SSE-поток.

**[`services/mcp-service.js`](../services/mcp-service.js)** — обёртка: выбирает транспорт по наличию `url` (HTTP) или `command` (stdio). Предоставляет единый интерфейс `isEnabled()` / `listTools()` / `callTool()` / `close()`.

### Проверка

```bash
# Список инструментов погодного сервера
node --input-type=module <<'EOF'
import { McpStdioClient } from "./services/mcp-stdio-client.js";
const client = new McpStdioClient({ command: "node", args: ["path/to/server.js"] });
const result = await client.listTools();
console.log(result.tools.map(t => t.name));
await client.close();
EOF
```

---

## День 17. Первый инструмент MCP

### Что сделано

Разработан MCP-сервер погоды на базе Яндекс Погоды API.

**Репозиторий:** [yandex-weather-mcp](https://github.com/Ystas/yandex-weather-mcp) *(TypeScript, Node.js)*

#### Инструменты

| Инструмент | Описание |
|---|---|
| `geocode_address` | Геокодинг адреса → координаты |
| `get_current_weather` | Текущая погода по координатам |
| `get_weather_forecast` | Прогноз на N дней |
| `get_weather_summary` | Краткая текстовая сводка |
| `compare_weather` | Сравнение погоды в двух точках |

Сервер скрывает API-ключ от клиента, кэширует запросы в памяти (5–15 минут), нормализует ответ Яндекс Погоды в единый формат. Ошибки возвращаются структурированно: `{ error: { code, message } }`.

#### Подключение к агенту

```env
# .env
WEATHER_MCP_COMMAND=node
WEATHER_MCP_ARGS=["/path/to/yandex-weather-mcp/dist/index.js"]
```

Агент динамически получает список инструментов через `ToolExecutor.initialize()` и вызывает их по мере необходимости.

---

## День 18. Планировщик и фоновые задачи

### Что сделано

Периодический сбор данных реализован на стороне агента, а не в MCP-сервере. Расписание задаётся пользователем в промпте.

**[`services/agent-scheduler.js`](../services/agent-scheduler.js)** — планировщик запускает `setInterval` (тик раз в минуту), сравнивает время последнего сбора с заданным интервалом и вызывает `weatherService.getCurrentWeather()`. Наблюдения сохраняются в `data/observations.json`. Данные старше 7 дней автоматически удаляются.

**[`services/scheduler-mcp-adapter.js`](../services/scheduler-mcp-adapter.js)** — адаптер, который оборачивает планировщик в MCP-совместимый интерфейс. Агент управляет задачами через инструменты:

| Инструмент | Описание |
|---|---|
| `schedule_weather` | Запустить периодический сбор для адреса |
| `list_scheduled_weather` | Список активных задач |
| `get_weather_report` | Сводка за период (15m / 1h / 6h / 24h / 7d) |
| `unschedule_weather` | Остановить задачу |

Сбор работает в фоне и не прерывает ввод пользователя. Уведомления в консоль отключены.

#### Пример

```
> Опрашивай погоду в Ростове-на-Дону раз в минуту
> Дай отчёт за последний час
```

---

## День 19. Композиция MCP-инструментов

### Что сделано

Реализован автоматический пайплайн мониторинга погоды из нескольких инструментов разных серверов.

**[`mcp-servers/threshold/index.js`](../mcp-servers/threshold/)** — сервер проверки порога. Принимает данные погоды и правило (`field`, `operator`, `value`), возвращает `{ breached, field, actual }`. Поддерживает dot-notation путь к полю (`feels_like`, `wind_speed` и т.д.).

**[`mcp-servers/notifier/index.js`](../mcp-servers/notifier/)** — сервер отправки уведомлений. Инструмент `send_telegram` отправляет сообщение через Telegram Bot API. Токен и chat\_id берутся из `.env`.

**[`mcp-servers/filesystem-log/index.js`](../mcp-servers/filesystem-log/)** — сервер работы с файлами. Инструменты `read_file` и `write_file` ограничены директорией `logs/`. Запускается как stdio-процесс.

#### Пайплайн

```
geocode_address → get_current_weather → check_threshold → send_telegram → read_file → write_file
```

1. Геокодинг адреса
2. Получение текущей погоды
3. Проверка порога (например: температура > 30)
4. Отправка Telegram-уведомления если порог превышен
5. Чтение текущего лог-файла
6. Запись обновлённой строки в лог

---

## День 20. Orchestration MCP

### Что сделано

**[`services/tool-executor.js`](../services/tool-executor.js)** — центральный оркестратор. При старте вызывает `listTools()` на каждом подключённом сервере и строит реестр: `toolName → { service, serverName }`. Агент получает все инструменты как единый список OpenAI function calling.

**[`services/mcp-registry.js`](../services/mcp-registry.js)** — реестр серверов. Конфигурация хранится в [`config/mcp-servers.json`](../config/mcp-servers.json). Серверы можно добавлять, удалять и переключать прямо из CLI агента без перезапуска.

**[`services/mcp-http-client.js`](../services/mcp-http-client.js)** — поддержка Streamable HTTP транспорта (MCP 2025-03-26). Позволяет подключать публичные MCP-серверы, например MDN:

```
/mcp add mdn --url https://mcp.mdn.mozilla.net
```

#### Инструменты управления серверами в CLI

```
/mcp                              — список подключённых серверов
/mcp tools <name>                 — инструменты конкретного сервера
/mcp add <name> --url <url>       — добавить HTTP-сервер
/mcp add <name> --command <cmd> --args '[...]'  — добавить stdio-сервер
/mcp enable <name>                — включить сервер
/mcp disable <name>               — отключить сервер
/mcp remove <name>                — удалить из конфига
/mcp reload                       — переподключить без перезапуска
```

#### Конфигурация серверов

```json
[
  { "name": "threshold",      "url": "http://localhost:3001", "enabled": true },
  { "name": "notifier",       "url": "http://localhost:3002", "enabled": true },
  { "name": "filesystem-log", "command": "node", "args": ["..."], "enabled": true },
  { "name": "mdn",            "url": "https://mcp.mdn.mozilla.net", "enabled": true }
]
```

#### Docker Compose

threshold и notifier запускаются в Docker через HTTP-транспорт:

```bash
docker compose up -d
```

#### Memory-on-demand

Вместо передачи полного контекста памяти в каждый запрос агент получает только оглавление доступных секций и запрашивает нужные через встроенный инструмент `get_memory`:

```
get_memory(["tasks", "working_state"])
```

Это сокращает расход токенов на tool-запросах.

#### Пример длинного флоу

```
> Проверь температуру в Москве, если выше 25°C — отправь уведомление и запиши в лог

🔧 geocode_address → get_current_weather → check_threshold → send_telegram → read_file → write_file

Температура 27°C, порог превышен. Уведомление отправлено. Лог обновлён.
```
