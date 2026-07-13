# RAG: дни 28–29

Краткая документация по локальной генерации через Ollama и по оптимизации локальной LLM под текущий кейс проекта:

- поиск выполняется локально по уже собранному индексу
- генерация ответа выполняется локальной моделью
- профиль локальной модели можно переключать и измерять

## День 28 — Локальная LLM в RAG

### Что сделано

- добавлен провайдер `ollama-native` в [services/llm.js](/Users/ustinov/projects/ai-advent-challenge/services/llm.js)
- добавлены профили `local` и `cloud` в [services/llm-profile-factory.js](/Users/ustinov/projects/ai-advent-challenge/services/llm-profile-factory.js)
- добавлен сервис ответа [services/rag-answer-service.js](/Users/ustinov/projects/ai-advent-challenge/services/rag-answer-service.js)
- добавлены команды:
  - `/rag llm status`
  - `/rag llm local`
  - `/rag llm cloud`
  - `/rag answer <вопрос>`
  - `/rag compare-llm <вопрос>`
  - `/rag eval-llm`

### Пайплайн

1. вопрос пользователя
2. локальный retrieval через `RagService`
3. сбор контекста из top-K чанков
4. генерация ответа через локальную LLM
5. вывод latency, usage и источников

## День 29 — Оптимизация локальной LLM

### Специализация

Оптимизация сделана под текущий кейс проекта:

`локальный RAG-ассистент по технической документации Infinet Wireless`

Цель:

- уменьшить latency
- уменьшить лишний вывод
- сохранить опору на источники
- дать удобный способ сравнить до/после

### Что оптимизируется

Профиль хранится в [data/local-llm-optimization.json](/Users/ustinov/projects/ai-advent-challenge/data/local-llm-optimization.json) через [services/local-llm-optimizer.js](/Users/ustinov/projects/ai-advent-challenge/services/local-llm-optimizer.js).

Параметры:

- `temperature`
- `maxTokens`
- `numCtx`
- `topP`
- `topK`
- `promptTemplate`
- `model`

### Presets

- `baseline` — поведение до оптимизации
- `fast` — короткие и быстрые ответы
- `balanced` — текущий рекомендуемый режим
- `quality` — более подробные ответы и большой `num_ctx`

### Prompt templates

- `default`
- `concise`
- `grounded`
- `structured`

Они не меняют retrieval. Они меняют только стиль и строгость генерации после retrieval.

### Сравнение качества

Для Day 29 введена простая эвристика качества в [services/rag-optimization-service.js](/Users/ustinov/projects/ai-advent-challenge/services/rag-optimization-service.js):

- overlap ответа с `expected`
- попадание по ожидаемым источникам
- попадание по ожидаемым типам чанков

Это не human-judge и не полноценная semantic eval. Это быстрый инженерный индикатор, чтобы увидеть тренд `baseline -> optimized`.

### Новые команды

- `/rag optimize status`
- `/rag optimize presets`
- `/rag optimize use <preset>`
- `/rag optimize set <param> <value>`
- `/rag optimize template <name>`
- `/rag optimize model <tag>`
- `/rag optimize compare <вопрос>`
- `/rag optimize eval`

### Как демонстрировать

1. включить RAG: `/rag on`
2. посмотреть текущий профиль: `/rag optimize status`
3. показать baseline:
   - `/rag optimize use baseline`
   - `/rag optimize compare <вопрос>`
4. показать optimized:
   - `/rag optimize use balanced`
   - `/rag optimize compare <тот же вопрос>`
5. прогнать сводную проверку:
   - `/rag optimize eval`

### Что именно сравнивается

- качество ответа
- latency
- общее число токенов
- prompt template
- размер модели
- quantization
- доступный `context_length`

### Квантование

Код не делает квантование сам. Он использует теги моделей, уже установленные в Ollama, и показывает их метаданные через `/api/tags` и `/api/ps`.

Поэтому сравнивать квантование можно так:

1. установить несколько вариантов одной модели в Ollama
2. переключать их через `/rag optimize model <tag>`
3. сравнивать через `/rag optimize compare ...` и `/rag optimize eval`

### Скрипт для пакетной проверки

Есть отдельный сценарий:

```bash
node tasks/rag-optimize-eval.js
```

Он прогоняет `tasks/rag-eval.json` и выводит summary для `baseline` и `optimized`.
