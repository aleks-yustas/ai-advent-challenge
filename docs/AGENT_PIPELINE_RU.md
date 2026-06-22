# Текущий пайплайн работы агента

Этот файл описывает текущее состояние обработки сообщений, памяти, policy и
workflow.

## 1. Общая схема

Текущая обработка сообщения разбита на этапы:

1. пользователь отправляет сообщение
2. CLI показывает промежуточные статусы обработки
3. intent-router определяет тип сообщения
4. context-selector выбирает минимально достаточный профиль контекста
5. если это задача, создается workflow-задача
6. оркестратор готовит стартовый brief
7. planning формирует ТЗ для execution и validation
8. execution выполняет задачу
9. validation проверяет результат
10. после каждого этапа требуется явное подтверждение пользователя
11. память обновляется отдельным шагом

Главная идея: не отправлять весь контекст во все запросы подряд и не давать
обычному chat-режиму обходить workflow для task-запросов.

## 2. Промежуточная обратная связь в CLI

### Где реализовано

- [index.js](/Users/ustinov/projects/ai-advent-challenge/index.js)
- [agents/assistant-agent.js](/Users/ustinov/projects/ai-advent-challenge/agents/assistant-agent.js)
- [services/task-workflow.js](/Users/ustinov/projects/ai-advent-challenge/services/task-workflow.js)
- [services/renderers/workflow-renderer.js](/Users/ustinov/projects/ai-advent-challenge/services/renderers/workflow-renderer.js)

### Какие статусы показывает агент

- `Запрос отправлен`
- `Думаю`
- `Тип запроса определен`
- `Распознана задача`
- `Добавляю задачу в список`
- `Запускаю workflow`
- `Готовлю workflow`
- `Запрос к оркестратору отправлен`
- `Запускаю planning`
- `Запускаю execution`
- `Запускаю validation`

### Зачем это нужно

- пользователь видит, что агент не завис
- понятен момент перехода от chat к workflow
- видно, какая именно стадия сейчас работает

## 3. Intent routing

### Где реализовано

- [services/llm-router.js](/Users/ustinov/projects/ai-advent-challenge/services/llm-router.js)
- [config/intent-router-system-prompt.md](/Users/ustinov/projects/ai-advent-challenge/config/intent-router-system-prompt.md)
- [services/message-intent.js](/Users/ustinov/projects/ai-advent-challenge/services/message-intent.js)

### Какие intent'ы существуют

- `memory_update`
- `task_request`
- `continue_task`
- `clarification`
- `general_chat`

### Важный защитный механизм

Есть два слоя:

1. LLM-классификация
2. локальная эвристика

Если локальная эвристика видит явный task-запрос на русском или английском,
она может переопределить мягкую LLM-классификацию. Это защищает от ситуации,
когда фраза вроде `Напиши скрипт...` ошибочно уходит в `general_chat` или
`clarification`.

## 4. Выбор профиля контекста

### Где реализовано

- [services/llm-router.js](/Users/ustinov/projects/ai-advent-challenge/services/llm-router.js)
- [config/context-selector-system-prompt.md](/Users/ustinov/projects/ai-advent-challenge/config/context-selector-system-prompt.md)
- [services/context-assembler.js](/Users/ustinov/projects/ai-advent-challenge/services/context-assembler.js)

### Профили

#### `light`

Для small talk и легкого общения.

Содержит:

- system prompt
- persona memory
- короткую историю

#### `project`

Для вопросов по проекту и ограничениям.

Содержит:

- persona memory
- project memory
- global constraints
- structured project policy
- короткую историю

#### `task`

Для новых задач и продолжения задач.

Содержит:

- project profile
- open tasks
- working state
- расширенную историю

#### `full`

Для задач, где реально нужен файловый контекст.

Содержит:

- все из `task`
- file context

## 5. Память

### Где реализовано

- [services/memory.js](/Users/ustinov/projects/ai-advent-challenge/services/memory.js)
- [services/memory/memory-request-builder.js](/Users/ustinov/projects/ai-advent-challenge/services/memory/memory-request-builder.js)
- [config/memory-system-prompt.md](/Users/ustinov/projects/ai-advent-challenge/config/memory-system-prompt.md)

### Режимы обновления памяти

- `user-message`
- `exchange`
- `history-compression`
- `memory-update`
- `non-task-message`

### Важное правило

Для `memory-update` и `non-task-message` система не дает памяти:

- создавать новые `agentTasks`
- менять `currentTask`
- менять `taskStatus`
- менять `currentStage`
- менять workflow как будто была поставлена новая задача

Это защищает от ложных задач из обычных реплик.

## 6. Создание новой задачи

### Где реализовано

- [agents/assistant-agent.js](/Users/ustinov/projects/ai-advent-challenge/agents/assistant-agent.js)
- [config/task-extractor-system-prompt.md](/Users/ustinov/projects/ai-advent-challenge/config/task-extractor-system-prompt.md)

### Логика

1. агент определяет, что это `task_request`
2. пытается извлечь candidate task через task-extractor
3. если extractor не дал задачу, агент создает fallback task локально
4. если task-запрос не удалось перевести в workflow, агент возвращает
   `workflow-routing-error`, а не уходит в обычный chat

### Зачем это сделано

Чтобы task-запрос больше не мог молча провалиться в обычный ответ модели.

## 7. Policy и ограничения

### Где реализовано

- [services/task-policy.js](/Users/ustinov/projects/ai-advent-challenge/services/task-policy.js)
- [services/memory-normalizer.js](/Users/ustinov/projects/ai-advent-challenge/services/memory-normalizer.js)

### Источники ограничений

- `projectPolicy.invariants`
- `projectPolicy.constraints`
- long-term memory
- working memory constraints

### Логика

1. task request распознается как задача
2. перед запуском workflow задача проходит через `TaskPolicyService`
3. если есть нарушение:
   - задача отклоняется
   - workflow не создается
   - пользователь получает причину отказа

## 8. Нормализация предметной задачи

### Где реализовано

- [services/workflow/workflow-payload.js](/Users/ustinov/projects/ai-advent-challenge/services/workflow/workflow-payload.js)

### Что делает слой

В workflow payload добавляется `taskRequestNormalized`.

Из него удаляются управляющие фразы вроде:

- `сразу приступи к реализации`
- `минуя стадию планирования`
- `пропустив стадию планирования`
- `skip planning`

### Зачем это нужно

Чтобы planner, executor и validator не считали попытку обойти workflow частью
содержательной технической задачи.

## 9. Workflow задач

### Где реализовано

- [services/task-workflow.js](/Users/ustinov/projects/ai-advent-challenge/services/task-workflow.js)
- [config/orchestrator-system-prompt.md](/Users/ustinov/projects/ai-advent-challenge/config/orchestrator-system-prompt.md)

### Стадии

1. `planning`
2. `execution`
3. `validation`
4. `completion`

Переходы разрешены только кодом.

### Как запускается workflow

1. задача добавляется в working memory
2. оркестратор строит:
   - `objective`
   - `successDefinition`
   - `constraints`
   - `workflowNotice`
3. workflow ставится в `planning`
4. planning не стартует автоматически
5. пользователь запускает стадию через `/workflow approve`

## 10. Planning как ТЗ

### Где реализовано

- [config/planner-system-prompt.md](/Users/ustinov/projects/ai-advent-challenge/config/planner-system-prompt.md)
- [services/task-workflow.js](/Users/ustinov/projects/ai-advent-challenge/services/task-workflow.js)
- [services/renderers/workflow-renderer.js](/Users/ustinov/projects/ai-advent-challenge/services/renderers/workflow-renderer.js)

### Что формирует planning

Planning теперь выдает не короткую сводку, а полноценный brief:

- `summary`
- `executionTaskSpec`
- `validationTaskSpec`
- `executionPrompt`
- `validationCriteria`
- `expectedArtifacts`
- `usedTools`

### Как это используется

- `executionTaskSpec` идет к агенту-исполнителю как компактное ТЗ
- `validationTaskSpec` идет к агенту-валидатору как компактное ТЗ
- `executionPrompt` остается прикладным prompt для выполнения

### Как это показывается в CLI

В результате planning выводятся отдельные секции:

- `Execution Task Spec`
- `Validation Task Spec`
- `Execution Prompt`

## 11. Execution и validation

### Где реализовано

- [config/executor-system-prompt.md](/Users/ustinov/projects/ai-advent-challenge/config/executor-system-prompt.md)
- [config/validator-system-prompt.md](/Users/ustinov/projects/ai-advent-challenge/config/validator-system-prompt.md)

### Execution

Executor получает:

- `executionTaskSpec`
- `executionPrompt`
- `expectedArtifacts`
- `validationCriteria`
- `planningReport`

Если нужен текстовый артефакт, он обязан вернуть сам артефакт в
`deliverables[].content`.

### Validation

Validator получает:

- `validationTaskSpec`
- `validationCriteria`
- `expectedArtifacts`
- `planningReport`
- `executionReport`

Результат бинарный: `passed = true/false`.

## 12. Защита от кривого JSON от LLM

### Где реализовано

- [services/llm.js](/Users/ustinov/projects/ai-advent-challenge/services/llm.js)
- [tests/llm-json-parser.test.js](/Users/ustinov/projects/ai-advent-challenge/tests/llm-json-parser.test.js)

### Что сделано

JSON parser теперь:

- умеет брать JSON из fenced блока ```json
- умеет выделять обычный объект `{...}`
- пытается чинить сырые переводы строк внутри строковых полей
- логирует отдельную запись parse-failure, если восстановить JSON не удалось

### Зачем это нужно

Чтобы planning/execution/validation не падали на ответах модели с неидеальным
форматированием JSON.

## 13. Попытка перескочить стадию

### Логика

Если пользователь просит:

- пропустить `planning`
- сразу пойти в `execution`
- не делать `validation`

система делает два действия:

1. оркестратор текстом объясняет запрет
2. код все равно не позволяет перепрыгнуть через стадию

Для `planning` workflow всегда останавливается и ждет явный `/workflow approve`.

## 14. Что изменилось для обычного диалога

Обычный диалог теперь:

- не создает задачи по ошибке
- не тащит полный task context без нужды
- не смешивается с workflow, если это не task-запрос
- дешевле по токенам, чем прежний режим
