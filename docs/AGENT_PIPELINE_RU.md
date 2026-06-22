# Текущий пайплайн работы агента

Этот файл описывает текущее состояние пайплайна обработки сообщений в агенте.

## 1. Общая схема

Текущая обработка сообщения разбита на несколько этапов:

1. пользователь отправляет сообщение
2. intent-router определяет тип сообщения
3. context-selector выбирает минимально достаточный профиль контекста
4. основной агент получает только выбранный контекст
5. если это задача, дополнительно может запускаться workflow
6. память обновляется отдельным шагом

Главная идея: не отправлять весь контекст во все запросы подряд.

## 2. Intent routing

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

### Что это дает

Этот слой не дает агенту путать:

- новое правило работы
- обычный разговор
- реальную постановку задачи

Если пользователь пишет что-то вроде:

- “учти”
- “предпочитаю”
- “по возможности”
- “лучше не использовать”

система должна трактовать это как `memory_update`, а не как новую задачу.

## 3. Выбор профиля контекста

### Где реализовано

- [services/llm-router.js](/Users/ustinov/projects/ai-advent-challenge/services/llm-router.js)
- [config/context-selector-system-prompt.md](/Users/ustinov/projects/ai-advent-challenge/config/context-selector-system-prompt.md)
- [services/context-assembler.js](/Users/ustinov/projects/ai-advent-challenge/services/context-assembler.js)

### Профили

#### `light`

Используется для:

- small talk
- легкого общего общения

Содержит:

- system prompt
- persona memory
- короткую историю

Не содержит:

- project memory
- policy
- open tasks
- working state
- file context

#### `project`

Используется для:

- уточнений по проекту
- вопросов по архитектуре и ограничениям

Содержит:

- persona memory
- project memory
- global constraints
- structured project policy
- короткую историю

#### `task`

Используется для:

- новых задач
- продолжения задач

Содержит:

- project profile
- open tasks
- working state
- расширенную историю

#### `full`

Используется для:

- задач, где реально нужен файловый контекст

Содержит:

- все из `task`
- file context

## 4. Как обрабатывается память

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

### Важное изменение

Для `memory-update` и `non-task-message` система больше не дает памяти:

- создавать новые `agentTasks`
- менять `currentTask`
- менять `taskStatus`
- менять `currentStage`
- менять workflow как будто была поставлена новая задача

Это защищает от ситуации, когда обычное правило работы превращается в ложную задачу.

## 5. Как агент понимает, что это новая задача

### Текущая логика

Определение новой задачи теперь идет не по полному рабочему state.

Для быстрых режимов в memory-analysis отправляется сокращенное состояние:

- `currentStage`
- `taskSummary`
- `currentTask`
- `taskStatus`
- `constraints`
- `openQuestions`
- `workflow`
- `agentTasks` только как:
  - `title`
  - `status`

### Где реализовано

- [services/memory/memory-request-builder.js](/Users/ustinov/projects/ai-advent-challenge/services/memory/memory-request-builder.js)

### Зачем это сделано

Чтобы:

- уменьшить размер prompt
- не отправлять лишние артефакты, результаты и старые подробности задач
- оставить только данные, которые реально нужны для ответа на вопрос:
  “это новая задача или продолжение старой?”

## 6. Как обрабатываются ограничения

### Где реализовано

- [services/task-policy.js](/Users/ustinov/projects/ai-advent-challenge/services/task-policy.js)
- [data/memory.json](/Users/ustinov/projects/ai-advent-challenge/data/memory.json)
- [services/memory-normalizer.js](/Users/ustinov/projects/ai-advent-challenge/services/memory-normalizer.js)

### Источники ограничений

Система берет ограничения из:

- `projectPolicy.invariants`
- `projectPolicy.constraints`
- long-term memory
- working memory constraints

### Логика

1. Если сообщение распознано как `task_request` или `continue_task`, агент получает candidate task
2. Перед запуском workflow задача проходит через `TaskPolicyService`
3. Если находится нарушение:
   - задача отклоняется
   - workflow не создается
   - пользователю возвращается причина отказа

### Важный принцип

Policy должна содержать только реальные запреты и устойчивые ограничения.  
Предпочтения пользователя не должны жить в `projectPolicy` как жесткий запрет.

## 7. Как обрабатывается попытка перескочить стадию workflow

### Где реализовано

- [services/task-workflow.js](/Users/ustinov/projects/ai-advent-challenge/services/task-workflow.js)
- [config/orchestrator-system-prompt.md](/Users/ustinov/projects/ai-advent-challenge/config/orchestrator-system-prompt.md)

### Базовый контракт workflow

Стадии:

1. `planning`
2. `execution`
3. `validation`
4. `completion`

Переходы разрешены только кодом.

### Если пользователь просит пропустить стадию

Например:

- “сразу переходи к реализации”
- “не делай planning”
- “не тестируй”

Система делает два действия:

1. Оркестратор текстом объясняет, что это запрещено правилами workflow
2. Код все равно не позволяет перепрыгнуть через стадию

### Особый случай: пропуск `planning`

Если пользователь просит пропустить `planning`, система:

- не запускает этап автоматически
- ставит workflow в состояние ожидания подтверждения запуска стадии
- требует явный `/workflow approve`

### Для `execution` и `validation`

Для них система:

- возвращает явную обратную связь, что этап нельзя пропустить
- все равно выполняет этап в штатном порядке

## 8. Что именно изменилось для обычного диалога

### Раньше

Даже простой разговор мог тащить:

- project memory
- policy
- open tasks
- working state
- files

### Сейчас

Обычный разговор:

- не запускает task workflow
- не использует тяжелый task-context без необходимости
- может ограничиться `light` profile

### Результат

- меньше токенов на small talk
- меньше ложных запусков задач
- меньше “случайного продолжения” старой работы

## 9. Основные файлы текущего пайплайна

- [index.js](/Users/ustinov/projects/ai-advent-challenge/index.js) — сборка приложения и зависимостей
- [agents/assistant-agent.js](/Users/ustinov/projects/ai-advent-challenge/agents/assistant-agent.js) — основной orchestration flow сообщения
- [services/llm-router.js](/Users/ustinov/projects/ai-advent-challenge/services/llm-router.js) — двухшаговый routing через LLM
- [services/message-intent.js](/Users/ustinov/projects/ai-advent-challenge/services/message-intent.js) — fallback intent heuristics
- [services/context-assembler.js](/Users/ustinov/projects/ai-advent-challenge/services/context-assembler.js) — сборка контекста под выбранный профиль
- [services/memory.js](/Users/ustinov/projects/ai-advent-challenge/services/memory.js) — работа с памятью
- [services/task-policy.js](/Users/ustinov/projects/ai-advent-challenge/services/task-policy.js) — проверка задачи на ограничения
- [services/task-workflow.js](/Users/ustinov/projects/ai-advent-challenge/services/task-workflow.js) — workflow задач

## 10. Краткий итог

Текущий агент работает как каскадный pipeline:

- сначала понимает тип сообщения
- затем выбирает минимально достаточный контекст
- затем отвечает
- отдельно обновляет память
- отдельно запускает workflow только для реальных задач
- отдельно проверяет ограничения до старта выполнения

Это делает поведение агента более предсказуемым, а расход токенов — более контролируемым.
