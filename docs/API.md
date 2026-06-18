# Module Reference

Короткий справочник созданных модулей. Это навигация по коду, а не подробная документация реализации.

## `agents/assistant-agent.js`

### `AssistantAgent`

Главная бизнес-сущность агента.

- `constructor(...)` - получает конфиг, system prompt, историю, LLM, учет токенов, файловый контекст и компрессию.
- `chat(prompt)` - сохраняет запрос пользователя, при необходимости сжимает историю, вызывает LLM, сохраняет ответ и usage.
- `buildContext()` - собирает массив сообщений для LLM: system prompt, файлы, summary/история.
- `getEffectiveSystemPrompt()` - возвращает базовый system prompt с тематическим prompt активной ветки, если включен `branching`.

## `services/llm.js`

### `LlmService`

Единая точка взаимодействия с API модели.

- `constructor({ apiKey, baseURL, model })` - создает OpenAI SDK client.
- `generate(messages)` - отправляет messages в `client.responses.create()` и возвращает текст ответа плюс `usage`.

## `services/history.js`

### `HistoryService`

Хранит историю диалога.

- `load()` - читает историю из JSON-файла.
- `save()` - сохраняет историю в JSON-файл.
- `clear()` - очищает историю.
- `addUser(content)` - добавляет сообщение пользователя.
- `addAssistant(content)` - добавляет ответ агента.
- `addMessage(role, content)` - добавляет сообщение с ролью.
- `getMessages()` - возвращает копию массива сообщений.
- `getStats()` - считает количество сообщений пользователя и агента.

## `services/prompt-loader.js`

Работа с внешним Markdown prompt.

- `loadSystemPrompt(promptPath)` - загружает system prompt из файла.
- `extractRole(systemPrompt)` - извлекает блок `# Роль` для команды `/info`.

## `services/token-accounting.js`

### `TokenAccountingService`

Считает токены, стоимость и хранит usage-статистику.

- `load()` - загружает `data/usage.json`.
- `save()` - сохраняет usage-статистику.
- `clear()` - очищает usage-статистику.
- `inspectRequest(...)` - делает preflight-оценку текущего контекста.
- `recordSuccess(...)` - записывает успешный LLM-запрос, usage и стоимость.
- `recordFailure(...)` - записывает ошибочный LLM-запрос и preflight.
- `getSummary()` - агрегирует токены, стоимость, количество запросов и сумму пользовательских request-токенов.
- `getRecords()` - возвращает все usage-записи.
- `getLastRecord()` - возвращает последнюю usage-запись.
- `getPricingFor(model)` - возвращает цену для модели.
- `normalizeUsage(usage)` - приводит API usage к единому формату.
- `calculateCost(...)` - считает стоимость в рублях.
- `distributeInputCost(...)` - расчетно выделяет стоимость части input, например текущего пользовательского запроса.
- `estimateTextTokens(text)` - приблизительно оценивает токены текста.
- `estimateMessageTokens(message)` - оценивает токены одного сообщения.
- `estimateMessagesTokens(messages)` - оценивает токены массива сообщений.
- `distributeActualInputTokens(...)` - расчетно раскладывает фактический input по частям контекста.
- `preview(text)` - делает короткий preview запроса для отчетов.

## `services/file-context.js`

### `FileContextService`

Подключает локальные файлы как временный контекст.

- `attachFile(filePath)` - читает и подключает один файл.
- `attachFolder(folderPath)` - подключает поддерживаемые файлы из папки.
- `getFiles()` - возвращает подключенные файлы.
- `clear()` - очищает файловый контекст.
- `hasFiles()` - проверяет наличие подключенных файлов.
- `getContextMessage()` - собирает одно сообщение с содержимым всех файлов для LLM.
- `getStats()` - считает количество файлов, bytes и примерные токены.
- `upsertFile(file)` - добавляет или заменяет файл в списке.
- `collectFiles(folderPath)` - собирает пути файлов в папке.
- `walk(currentPath, paths)` - рекурсивный обход папки.
- `readTextFile(path)` - читает текстовый файл и считает его токены.
- `isSupported(path)` - проверяет расширение файла.

## `services/compression.js`

### `CompressionService`

Управляет сжатием истории.

- `load()` - загружает состояние сжатия из `data/compression.json`.
- `save()` - сохраняет состояние сжатия.
- `isEnabled()` - показывает, включено ли сжатие.
- `setEnabled(enabled)` - включает или выключает сжатие.
- `reset({ keepEnabled })` - очищает summary и счетчики.
- `ensureCompressed(historyMessages)` - обновляет summary, если накопилось достаточно старых сообщений.
- `getContextMessages(historyMessages)` - возвращает summary плюс последние сообщения или полную историю.
- `getSummaryMessage()` - формирует сообщение summary для LLM-контекста.
- `getStats(historyMessages)` - возвращает статистику сжатия и экономии токенов.
- `reconcileWithHistory(historyMessages)` - сбрасывает summary, если история была очищена/укорочена.
- `hasCompressibleChunk(historyMessages)` - проверяет, есть ли блок из 10 сообщений для сжатия.
- `updateSummary(chunk, start, end)` - пересчитывает единый накопительный summary.
- `formatChunk(chunk, start)` - форматирует блок сообщений для summarization prompt.
- `normalizeSummary(state)` - мигрирует старый формат summary при загрузке.

## `services/context-strategy.js`

### `ContextStrategyService`

Управляет стратегиями контекста без summary.

- `load()` - загружает состояние из `data/context-strategy.json`.
- `save()` - сохраняет состояние стратегий.
- `getStrategy()` - возвращает текущую стратегию.
- `setStrategy(strategy)` - переключает `full`, `sliding`, `facts` или `branching`.
- `usesCompression()` - показывает, может ли стратегия использовать summary-компрессию.
- `isBranching()` - проверяет активность branching-режима.
- `isAutoBranching()` - проверяет, включена ли автоматическая маршрутизация веток.
- `setAutoBranching(enabled)` - включает или выключает auto branching.
- `routeUserMessage(content, defaultMessages)` - отправляет текущий контекст веток в LLM-router и получает решение `keep`, `switch` или `create`.
- `getActiveMessages(defaultMessages)` - возвращает основную историю или активную ветку.
- `getContextMessages(messages)` - применяет выбранную стратегию к сообщениям.
- `addMessage(role, content)` - добавляет сообщение в активную ветку.
- `updateFactsFromUser(content)` - эвристически обновляет facts из пользовательского текста.
- `setFact(key, value)` - вручную добавляет или обновляет fact.
- `clearFacts()` - очищает sticky facts.
- `getFacts()` - возвращает facts.
- `getFactsMessage()` - формирует facts-блок для LLM.
- `decideBranchRoute(content)` - запрашивает у модели решение по ветвлению.
- `createBranchFromDecision(...)` - создает новую ветку из решения роутера.
- `getBranches()` - возвращает список веток.
- `getActiveBranch()` - возвращает активную ветку.
- `getActiveSystemPrompt(baseSystemPrompt)` - добавляет prompt активной ветки к базовому system prompt.
- `getActiveBranchSystemPrompt()` - возвращает system prompt активной ветки.
- `getCurrentTopicLabel()` - возвращает короткую метку текущей темы для CLI-вывода.
- `getStats(defaultMessages)` - статистика стратегии, facts и веток.
- `reset()` - очищает стратегию, facts и ветки.
- `extractFacts(content)` - достает простые facts из текста.
- `normalizeBranchName(name)` - нормализует имя ветки.
- `extractTopicKeywords(content)` - выделяет ключевые слова темы.
- `similarity(left, right)` - считает похожесть темы и ветки.
- `buildRouterMessages(content)` - подготавливает контекст текущей ветки, других веток и нового сообщения для LLM-router.
- `parseRouterDecision(text)` - нормализует JSON-ответ роутера.
- `createBranchSystemPrompt(...)` - формирует тематический system prompt для ветки.

## `services/demo-script.js`

### `DemoScriptService`

Загружает файл с пользовательскими демо-сообщениями и подставляет их в CLI по одному.

- `constructor({ cwd })` - задает рабочую директорию для относительных путей.
- `load(filePath)` - читает сценарий, парсит сообщения и сбрасывает позицию к началу.
- `next()` - возвращает следующее сообщение и продвигает указатель.
- `reset()` - возвращает сценарий к первому сообщению.
- `clear()` - отключает текущий сценарий.
- `isLoaded()` - проверяет, загружен ли файл сценария.
- `hasNext()` - проверяет наличие следующего сообщения.
- `getStats()` - возвращает путь, количество сообщений, прогресс и остаток.
- `parseMessages(content)` - выделяет сообщения из текстового файла.

## `config/agent-config.js`

### `agentConfig`

Главная конфигурация агента.

- `name`, `version`, `model` - метаданные.
- `promptFile`, `historyFile`, `usageFile`, `compressionFile` - пути runtime-файлов.
- `estimatedContextLimitTokens` - локальная оценка лимита контекста.
- `compression` - размер окна свежих сообщений и размер блока для summary.
- `contextStrategies` - настройки окон для `sliding` и `facts`.
- `files` - лимиты и поддерживаемые расширения файлов.
- `pricing` - локальная таблица цен ProxyAPI для расчета стоимости.

## `index.js`

CLI-вход в приложение.

- Загружает env, prompt, историю, usage и compression state.
- Создает сервисы и `AssistantAgent`.
- Обрабатывает команды меню.
- Печатает отчеты `/info`, `/stats`, `/usage`, `/files`, `/compression`.
- Управляет стратегиями через `/context`, `/facts`, `/branch`.
- Корректно сохраняет данные при `/exit` и `SIGINT`.
