# RAG: дни 21–25

Полное описание реализации RAG-системы на базе локальной технической документации Infinet Wireless.

---

## День 21 — Индексирование документации

**Репозиторий:** `rag-indexer/`

### Задача

Построить офлайн-пайплайн индексирования: загрузить 127 HTML-страниц из Confluence, нарезать на чанки двумя стратегиями, сгенерировать эмбеддинги и сохранить в SQLite.

### Стек

| Компонент | Решение |
|---|---|
| Парсинг HTML | Cheerio |
| Эмбеддинги | Ollama `nomic-embed-text` (768 dim) |
| Хранение | SQLite + better-sqlite3 |
| HTML → Markdown | Turndown (CJS через createRequire) |

### Две стратегии чанкинга

**Стратегия A — fixed (фиксированный размер)**
- Источник: конвертированные `.md` файлы
- Размер: 500 токенов (токен = слово), перекрытие 75
- Шаг: 425 токенов
- Результат: 349 чанков, однородный размер

**Стратегия B — elements (структурная)**
- Источник: исходные `.html` файлы (Confluence)
- Парсинг по DOM: каждый смысловой элемент — отдельный чанк
- 5 типов чанков:

| chunk_type | Источник в HTML | Содержимое |
|---|---|---|
| `text` | `<p>`, `<ul>`, `<table>` | Текст раздела под одним заголовком |
| `code` | `.code.panel > pre` | Блок кода + предыдущий `<p>` как контекст |
| `figure` | `<img.confluence-embedded-image>` | Alt + подпись |
| `note` | `.confluence-information-macro-note` | Текст блока «Примечание» |
| `warning` | `.confluence-information-macro-warning` | Текст блока «Предостережение» |

- Результат: 1345 чанков, размер от 1 до 4734 токенов

### Обогащение чанков (добавлено при переиндексации)

Проблема: для чанков типа `code`, `warning`, `note` эмбеддер не видел раздел документа — он хранился только в метаполе `section`, но не в `text`.

Решение: breadcrumb-префикс в начале `text`:

```
Документ › Раздел › Подраздел

<содержимое чанка>
```

| Тип | До обогащения | После |
|---|---|---|
| `text` | `## Заголовок\nтекст` | без изменений |
| `code` | `контекст\n```код```` | `Документ › Раздел\n\nконтекст\n```код```` |
| `warning`/`note` | `**WARNING**\nтекст` | `Документ › Раздел\n\n**WARNING**\nтекст` |
| `figure` | `[Рисунок]\nОписание: alt` | `Документ › Раздел\n[Рисунок]\nОписание: alt` |

Эффект: русский заголовок раздела оказывается рядом с английскими CLI-командами — улучшает мультиязычный поиск.

### Запуск индексирования

```bash
cd rag-indexer
ollama serve                  # если Ollama ещё не запущена

node index.js                 # обе стратегии
node index.js fixed           # только стратегия A: фиксированный размер (349 чанков)
node index.js elements        # только стратегия B: структурная по элементам (1345 чанков)
```

Пайплайн при каждом запуске полностью пересоздаёт таблицу (`DROP TABLE IF EXISTS chunks`), затем записывает все чанки заново. Существующие данные в БД заменяются без конфликтов — идемпотентный запуск.

Прогресс выводится построчно: номер файла, имя, количество чанков.

### Итог индекса

```
fixed:    349 чанков
elements: 1345 чанков
Всего:    1694 чанков
БД:       rag-indexer/data/index.db
```

---

## День 22 — RAG-поиск в агенте

### Архитектура

Все эмбеддинги загружаются в память при старте (~8 МБ). Поиск — dot product в JS (nomic-embed-text возвращает нормализованные векторы, cosine = dot product).

```
Запрос → embed (Ollama) → cosine по всем чанкам → top-K → inject в system prompt
```

**`services/rag-service.js`** — ядро:
- Подключается к SQLite через `better-sqlite3` (read-only)
- `initialize()` — загружает индекс, проверяет Ollama
- `search(query)` — возвращает top-K чанков с метаданными
- `buildContext(chunks)` — форматирует чанки в блок для промпта

**Интеграция в `AssistantAgent`:**
- При `ragService.active === true` перед каждым запросом к LLM агент ищет релевантные чанки и дописывает их в системный промпт

**`tasks/rag-eval.json`** — 10 контрольных вопросов:
сброс к заводским, VLAN, режимы радио, обновление прошивки, QoS,
статистика интерфейса, SNMP, MINT, резервирование канала, безопасность.

### Команды дня 22

```
/rag on              — включить RAG-режим в агенте
/rag off             — выключить
/rag status          — текущие параметры
/rag vs <вопрос>     — сравнение: без RAG / с RAG (два блока)
/rag eval            — прогон 10 контрольных вопросов
```

---

## День 23 — Реранкинг и фильтрация (BGE cross-encoder)

> Reranker: `BAAI/bge-reranker-v2-m3` — мультиязычная cross-encoder модель (~2.3 ГБ).
> Поддерживает русский нативно. Запускается как отдельный Python-сервис рядом с агентом.

### Окружение

**Платформа:** Mac Pro M1 (arm64), Python 3.12  
**venv:** `rag-indexer/.venv` (Python 3.12, не использовать 3.14 — слишком свежий)  
**Ключевые пакеты:** `sentence-transformers`, `transformers 5.x`, `torch`

Почему `CrossEncoder`, а не `FlagReranker` (родная библиотека BAAI):  
`FlagEmbedding` жёстко завязан на `transformers==4.44.2` и с transformers 5.x падает на `XLMRobertaTokenizer`. `sentence-transformers` работает с 5.x корректно и даёт те же веса модели.

Модель кэшируется в `~/.cache/huggingface` — переживает пересоздание venv.

### Запуск BGE-сервиса

```bash
cd rag-indexer
source .venv/bin/activate
python3 reranker_service.py                    # CPU, порт 5001
RERANKER_DEVICE=mps python3 reranker_service.py   # MPS (M1 GPU, проверить на NaN)
RERANKER_PORT=5002 python3 reranker_service.py    # другой порт
```

Агент проверяет доступность сервиса при старте (`GET /health`). Если сервис недоступен — автоматически переключается на heuristic reranker.

### Двухэтапная схема retrieve → rerank

```
retrieve_top_N  →  [filter]  →  rerank  →  final_top_K → LLM
     20                            BGE            5
```

| Параметр | Значение по умолчанию | Переменная окружения |
|---|---|---|
| `retrieveN` | 20 | `RAG_RETRIEVE_TOP_N` |
| `finalK` | 5 | `RAG_FINAL_TOP_K` |
| `threshold` | 0.65 | `RAG_SIM_THRESHOLD` |

### Пять режимов пайплайна

| Режим | Retrieve | Query rewrite | Similarity-фильтр | BGE reranker |
|---|---|---|---|---|
| `baseline` | ✓ | — | — | — |
| `rewrite_only` | ✓ | ✓ | — | — |
| `filter` | ✓ | ✓ | ✓ | — |
| `rerank` | ✓ | ✓ | — | ✓ |
| `full` | ✓ | ✓ | ✓ | ✓ |

**Что делает каждый режим:**

- **`baseline`** — чистый cosine-поиск: embed запрос → dot product по всем чанкам → top-N → top-K в LLM. Никакой дополнительной обработки. Быстро, предсказуемо, служит точкой отсчёта для сравнения.

- **`rewrite_only`** — перед embedding LLM переписывает запрос: добавляет синонимы, технические термины, английские эквиваленты. Улучшает recall на мультиязычных и нечётких запросах (русский вопрос → чанк с английскими CLI-командами).

- **`filter`** — rewrite_only + threshold-фильтр: чанки с cosine < 0.65 отсекаются до реранкинга. Убирает шумные слабо-релевантные чанки. Если все отсечены — fallback на raw топ (пустой контекст не отдаётся).

- **`rerank`** — rewrite_only + BGE cross-encoder переранжирует кандидатов. Cross-encoder получает пары `(query, chunk)` и вычисляет relevance score через cross-attention — видит оба текста целиком, понимает смысл лучше cosine. При недоступном Python-сервисе — автоматический fallback на heuristic: `0.65 × cosine + 0.25 × keyword_overlap + 0.10 × type_boost`.

- **`full`** — всё вместе: rewrite → threshold-filter → BGE rerank → top-K в LLM. Максимальное качество за счёт максимальной латентности. Рекомендуемый режим для демонстрации.

### BGE cross-encoder vs heuristic

**BGE (`BAAI/bge-reranker-v2-m3`):** получает пары `(query, chunk)`, вычисляет score через cross-attention (понимает смысл). Скоры уже в `[0, 1]` — сигмоида встроена в `CrossEncoder.predict()`, normalize не нужен. Один батч-вызов на все кандидаты.

**Heuristic (запасной):** `0.65 × cosine + 0.25 × keyword_overlap + 0.10 × type_boost`. Работает без Python-сервиса, мгновенно.

### Скрипт сравнения режимов

```bash
cd ai-advent-challenge
node tasks/rag-eval-modes.js all           # все 5 режимов
node tasks/rag-eval-modes.js baseline      # один режим
node tasks/rag-eval-modes.js full          # только full
```

Метрики на каждый режим:
- **Hit@K** — доля вопросов где нужный документ попал в top-K
- **Средняя позиция** — средний ранг релевантного чанка
- **Латентность** — мс на вопрос, с разбивкой: rewrite / retrieve / BGE

Вывод — сводная таблица и ADR-заключение: какой режим выигрывает на реальных данных.

## День 23 — старый раздел (эвристика)

### Проблема чистого cosine-поиска

- Чанк с высоким cosine может быть из нерелевантного раздела
- Технические термины запроса могут отсутствовать в чанке
- Все типы чанков ранжируются одинаково

### Три этапа пайплайна

#### 1. Query Rewriting
LLM переписывает запрос перед эмбеддингом, добавляя синонимы и технические термины:

```
Запрос:   "как настроить VLAN на порту"
Rewrite:  "настройка VLAN тегирование портов switch vlan configuration tagged"
```

Оригинальный запрос используется для keyword overlap — он ближе к намерению пользователя.

#### 2. Threshold Filter
Чанки с cosine < `threshold` (по умолчанию 0.65) отсекаются перед реранкингом. Если все отсечены — берётся raw топ.

#### 3. Реранкинг — два режима

**Heuristic** (по умолчанию) — взвешенная сумма трёх сигналов:

| Сигнал | Вес | Описание |
|---|---|---|
| Cosine similarity | 65% | Семантическая близость эмбеддингов |
| Keyword overlap | 25% | Доля слов запроса (≥3 символов) в тексте чанка |
| Chunk type boost | 10% | code +0.04, warning +0.03, note +0.02, figure −0.02 |

```
finalScore = 0.65 × cosine + 0.25 × keyword + 0.10 × typeBoost
```

**Model (LLM-as-reranker)** — для каждого чанка параллельно спрашивает LLM: «оцени релевантность от 0 до 10»:

```
finalScore = 0.5 × (llm_score / 10) + 0.5 × cosine
```

Медленнее (N параллельных LLM-вызовов), но понимает смысл — не просто совпадение слов.

### Полный пайплайн `searchFull()`

```
query
  → rewriteQuery (LLM)          если queryRewriteEnabled
  → _rawSearch (cosine, top 15)
  → filterByThreshold (0.65)
  → rerank: heuristic | model
  → top-K
```

Возвращает все этапы: `{ rewrittenQuery, raw, filtered, reranked }`.

### Команды дня 23

```
/rag compare <вопрос>     — три режима: без RAG / raw cosine / filter+rerank+rewrite
/rag threshold <0..1>     — установить порог отсечения
/rag rerank on|off        — включить/выключить реранкинг
/rag rerank heuristic     — режим эвристики
/rag rerank model         — режим LLM-as-reranker
/rag rewrite on|off       — включить/выключить query rewriting
```

---

## День 24 — Цитаты, источники, анти-галлюцинации

### Режим структурированного ответа

**`searchWithCitations(query, llm)`** — полный пайплайн + структурированный вывод:

1. Выполняет `searchFull()` (rewrite → filter → rerank)
2. Передаёт LLM системный промпт с требованием вернуть JSON:
   ```json
   {"answer": "...", "sources": ["Название документа"], "quotes": ["цитата из текста"]}
   ```
3. Парсит JSON, сопоставляет `title` с реальными путями к файлам из метаданных чанков
4. Возвращает sources с `file://` ссылками на исходные HTML-документы

### Режим «не знаю»

Если максимальный cosine score < threshold — модели передаётся ограничительный промпт, запрещающий придумывать ответ:

```json
{
  "answer": "Недостаточно информации в базе знаний. Уточните вопрос...",
  "sources": [],
  "quotes": []
}
```

### Пример вывода `/rag cite`

```
Вопрос: как настроить VLAN на порту

Ответ:
Для настройки VLAN выполните команду switch vlan add...

Цитаты:
  « switch vlan add vid 100 ports 1-4 tagged »

Источники:
  • Настройка VLAN с помощью команды switch
    file:///Users/.../rag-indexer/documents/infinet/Настройка VLAN... .html
```

### Команды дня 24

```
/rag cite <вопрос>    — ответ с цитатами и источниками
/rag eval-cite        — прогон 10 вопросов, статистика наличия ответа/источников/цитат
```

---

## Параметры по умолчанию

| Параметр | Значение | Как изменить |
|---|---|---|
| Стратегия поиска | `elements` | `RAG_STRATEGY=fixed` |
| topK | 10 (поиск), 5 (вывод) | `RAG_TOP_K=5` |
| Порог (threshold) | 0.65 | `/rag threshold 0.8` |
| Режим реранкинга | `heuristic` | `/rag rerank model` |
| Query rewriting | включён | `/rag rewrite off` |
| Модель эмбеддингов | `nomic-embed-text` | `RAG_EMBED_MODEL=...` |
| Ollama URL | `http://127.0.0.1:11434` | `OLLAMA_URL=...` |
| Путь к БД | `rag-indexer/data/index.db` | `RAG_DB_PATH=...` |

---

## Все RAG-команды

```
/rag on                   — включить RAG-режим (контекст в каждый запрос)
/rag off                  — выключить
/rag status               — параметры, режимы, кол-во чанков
/rag threshold <0..1>     — порог отсечения по cosine

/rag rerank on|off        — включить/выключить реранкинг
/rag rerank heuristic     — эвристика: cosine + keyword + type boost
/rag rerank model         — LLM-as-reranker: N параллельных вызовов LLM
/rag rewrite on|off       — query rewriting перед эмбеддингом

/rag vs <вопрос>          — Day 22: без RAG / с RAG
/rag compare <вопрос>     — Day 23: без RAG / raw cosine / filter+rerank+rewrite
/rag cite <вопрос>        — Day 24: ответ с цитатами и источниками (file:// ссылки)

/rag eval                 — прогон 10 вопросов в текущем режиме пайплайна
/rag eval-vs              — прогон 10 вопросов: без RAG vs с RAG + chunk_id/score/section
/rag eval-cite            — прогон 10 вопросов с цитатами и статистикой (Day 24)
/rag eval-modes           — сравнение всех 5 режимов: Hit@K, позиция, латентность
/rag eval-modes <режим>   — один режим (baseline / rewrite_only / filter / rerank / full)
/rag chat                 — День 25: запустить мини-чат (показывает команду запуска)
```

---

## День 25 — Мини-чат с RAG + памятью задачи

### Запуск

```bash
cd ai-advent-challenge
node tasks/rag-chat.js
```

### Архитектура

```
Ввод пользователя
  → searchFull(mode=full)   — RAG: top-5 чанков
  → buildContext(chunks)    — форматирование контекста
  → LLM(system: task_state + RAG, messages: history)  — ответ с учётом истории
  → вывод ответа + источники (title, section, score)
  → updateTaskState()       — фоновый LLM-вызов: обновить память задачи
```

### Память задачи (task state)

После каждого хода лёгкий LLM-вызов извлекает из истории:

```json
{
  "goal": "настроить VLAN на порту коммутатора R5000",
  "constraints": ["только CLI", "VLAN 100-200"],
  "clarified_terms": { "коммутатор": "MAC Switch в WANFleX" }
}
```

Память инжектируется в системный промпт следующего хода — ассистент не теряет контекст задачи даже если пользователь переключается на смежные вопросы.

### Команды внутри чата

```
/state    — показать текущую память задачи
/history  — показать историю диалога
/clear    — сбросить историю и память
/exit     — выход
```

### Отличие от предыдущих дней

| | День 22–24 | День 25 |
|---|---|---|
| История диалога | нет (single-shot) | да (multi-turn) |
| Источники | только в `/rag cite` | всегда, в каждом ответе |
| Память задачи | нет | да (goal / constraints / terms) |
| Режим поиска | по команде | автоматически на каждый вопрос |
