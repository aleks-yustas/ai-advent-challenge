# RAG / Local LLM: дни 26–30

Документация по этапам, связанным с локальной LLM: запуск модели, интеграция в приложение, подключение к RAG, оптимизация и вынос в приватный сервис.

## День 26 — Запуск локальной LLM

### Задача

Запустить локальную модель и проверить, что к ней можно обратиться локально через HTTP API.

### Что использовалось

- `Ollama`
- локальные модели, которые реально использовались в проекте и проверялись вручную:
  - `qwen3:4b`
  - `qwen3:8b`
  - `qwen2.5:7b`

### Что проверялось

1. модель запущена локально
2. доступен HTTP API
3. модель отвечает на простой запрос

### Примеры проверок

Проверка списка моделей:

```bash
curl http://127.0.0.1:11434/api/tags
```

Простой запрос к локальной модели:

```bash
curl http://127.0.0.1:11434/api/chat -d '{
  "model": "qwen2.5:7b",
  "messages": [
    { "role": "user", "content": "Кто ты? Ответь одной короткой фразой." }
  ],
  "stream": false,
  "options": {
    "num_predict": 80,
    "temperature": 0.2
  }
}'
```

### Минимум 3 запроса разной сложности

В рамках этапа проверялись:

1. короткое представление модели
2. краткий фактологический ответ
3. более длинный вопрос с генерацией полного ответа

### Результат

Локальная LLM была поднята и успешно отвечала по HTTP API Ollama.

## День 27 — Интеграция локальной LLM в приложение

### Задача

Подключить локальную модель в реальное приложение так, чтобы приложение могло работать без облачной модели.

### Что выбрано в проекте

Основное приложение — существующий Node.js CLI-агент.

### Что реализовано

В проекте добавлено переключение провайдера и модели во время работы CLI:

- `deepseek` / облако
- `ollama` / локальная модель

И добавлен отдельный режим прямого локального чата без системного промпта `SysAdmin`.

### Основные файлы

- [index.js](/Users/ustinov/projects/ai-advent-challenge/index.js)
- [services/llm.js](/Users/ustinov/projects/ai-advent-challenge/services/llm.js)
- [services/command-router.js](/Users/ustinov/projects/ai-advent-challenge/services/command-router.js)
- [services/renderers/system-renderer.js](/Users/ustinov/projects/ai-advent-challenge/services/renderers/system-renderer.js)

### Команды

- `/provider`
- `/provider use ollama`
- `/model`
- `/model list`
- `/model use <name>`
- `/chat mode`
- `/chat mode agent`
- `/chat mode local`

### Как это работает

1. CLI получает пользовательский ввод
2. `CommandRouter` переключает runtime LLM
3. в режиме `agent` запрос идёт через обычный пайплайн агента
4. в режиме `local-raw` запрос уходит напрямую в локальную LLM без системного промпта `SysAdmin`
5. ответ печатается в CLI

### Результат

Приложение умеет работать с локальной LLM без участия облачной модели, в том числе в простом режиме:

`запрос пользователя -> локальная LLM -> ответ`

## День 28 — Локальная LLM + RAG

### Задача

Подключить локальную LLM к уже существующему RAG-пайплайну:

- индекс уже построен локально
- retrieval работает локально
- генерация ответа идёт через локальную модель

### Что реализовано

Добавлены отдельные профили генерации:

- `local`
- `cloud`

и отдельный слой ответа поверх retrieval.

### Основные файлы

- [services/llm.js](/Users/ustinov/projects/ai-advent-challenge/services/llm.js)
- [services/llm-profile-factory.js](/Users/ustinov/projects/ai-advent-challenge/services/llm-profile-factory.js)
- [services/rag-answer-service.js](/Users/ustinov/projects/ai-advent-challenge/services/rag-answer-service.js)
- [tasks/rag-eval-llm.js](/Users/ustinov/projects/ai-advent-challenge/tasks/rag-eval-llm.js)

### Команды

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

### Что сравнивалось

- ответы локальной модели
- ответы облачной модели
- скорость
- стабильность

### Результат

RAG-система в проекте умеет работать полностью локально по цепочке:

`локальный индекс -> локальный retrieval -> локальная генерация`

## День 29 — Оптимизация локальной LLM

### Задача

Подобрать параметры локальной модели под конкретный кейс проекта:

`локальный RAG-ассистент по технической документации Infinet Wireless`

### Что оптимизировалось

- `temperature`
- `maxTokens`
- `numCtx`
- `topP`
- `topK`
- `promptTemplate`
- `model`

### Основные файлы

- [services/local-llm-optimizer.js](/Users/ustinov/projects/ai-advent-challenge/services/local-llm-optimizer.js)
- [services/rag-optimization-service.js](/Users/ustinov/projects/ai-advent-challenge/services/rag-optimization-service.js)
- [tasks/rag-optimize-eval.js](/Users/ustinov/projects/ai-advent-challenge/tasks/rag-optimize-eval.js)

### Presets

- `baseline`
- `fast`
- `balanced`
- `quality`

### Prompt templates

- `default`
- `concise`
- `grounded`
- `structured`

### Команды

- `/rag optimize status`
- `/rag optimize presets`
- `/rag optimize use <preset>`
- `/rag optimize set <param> <value>`
- `/rag optimize template <name>`
- `/rag optimize model <tag>`
- `/rag optimize compare <вопрос>`
- `/rag optimize eval`

### Что сравнивалось

- качество ответа
- latency
- число токенов
- quantization
- размер модели
- доступный `context_length`

### Результат

Для проекта появился отдельный слой оптимизации локальной LLM, который позволяет:

- менять профиль без переписывания кода
- сравнивать `baseline vs optimized`
- подбирать параметры под конкретную задачу

## День 30 — Локальная LLM как приватный сервис

### Задача

Развернуть локальную модель как сетевой сервис:

- на домашнем сервере / отдельной машине
- с HTTP API
- с доступом по сети

### Что использовалось

- `Ollama`
- сетевой доступ до Ollama по HTTP
- приватный доступ через `Tailscale`

### Что проверялось

1. модель отвечает по локальному адресу
2. модель доступна по сетевому адресу
3. можно вызывать `/api/tags` и `/api/chat`

### Примеры проверок

Проверка списка моделей:

```bash
curl http://<tailnet-ip>:11434/api/tags
```

Проверка ответа модели:

```bash
curl http://<tailnet-ip>:11434/api/chat -d '{
  "model": "qwen2.5:7b",
  "messages": [
    { "role": "user", "content": "Кто ты? Ответь одной короткой фразой." }
  ],
  "stream": false,
  "options": {
    "num_predict": 80,
    "temperature": 0.2
  }
}'
```

### Как это подключается к приложению

Локальный / приватный сервис используется через env-настройки:

- `LOCAL_LLM_BASE_URL`
- `LOCAL_LLM_MODEL`
- `LOCAL_LLM_PROVIDER=ollama-native`

или через Ollama-совместимые переменные:

- `OLLAMA_URL`
- `OLLAMA_MODEL`

### Что уже реализовано в коде для этого

- [services/llm.js](/Users/ustinov/projects/ai-advent-challenge/services/llm.js) умеет работать с `ollama-native`
- [services/llm-profile-factory.js](/Users/ustinov/projects/ai-advent-challenge/services/llm-profile-factory.js) умеет строить local profile по env
- [index.js](/Users/ustinov/projects/ai-advent-challenge/index.js) и CLI умеют переключаться на локального провайдера

### Ограничения

В проекте нет отдельного reverse proxy / rate limiter как части исходников агента.
На текущем этапе:

- HTTP API приватного сервиса используется напрямую
- базовые ограничения проверяются через параметры модели и наблюдение за контекстом / latency

### Результат

Локальная модель была вынесена в приватный сетевой сервис и может использоваться приложением по HTTP API.

## Быстрый чек-лист демонстрации дней 26–30

### День 26

```bash
curl http://127.0.0.1:11434/api/tags
curl http://127.0.0.1:11434/api/chat -d '{...}'
```

### День 27

```text
/provider use ollama
/model list
/model use <name>
```

### День 28

```text
/rag llm status
/rag answer <вопрос>
/rag compare-llm <вопрос>
```

### День 29

```text
/rag optimize status
/rag optimize compare <вопрос>
/rag optimize eval
```

### День 30

```bash
curl http://<tailnet-ip>:11434/api/tags
curl http://<tailnet-ip>:11434/api/chat -d '{...}'
```
