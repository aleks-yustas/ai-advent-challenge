import {
  printAgents,
  printCompressionUsage,
  printCurrentAgent,
  printCurrentTask,
  printFiles,
  printHelp,
  printHistory,
  printInfo,
  printWeatherResult,
  printWeatherTools,
  printMcpServers,
  printMcpTools,
  printLongTermMemory,
  printMemory,
  printDoneTasks,
  printOperationUsage,
  printRequestLog,
  printRequestLogList,
  printStats,
  printTask,
  printTaskUpdate,
  printTasks,
  printUsage,
  printWorkingMemory,
  printWorkflowStageResult,
  printWorkflowStageStart,
  printWorkflowStatus,
  printWorkflowTransition,
  printOpenTasks,
} from "./cli-renderer.js";

export class CommandRouter {
  constructor({
    config,
    history,
    tokenAccounting,
    fileContext,
    memory,
    contextAssembler,
    agentRegistry,
    requestLogger,
    taskWorkflow,
    weatherService = null,
    toolExecutor = null,
    mcpRegistry = null,
    ragService = null,
    startedAt,
  }) {
    this.config = config;
    this.history = history;
    this.tokenAccounting = tokenAccounting;
    this.fileContext = fileContext;
    this.memory = memory;
    this.contextAssembler = contextAssembler;
    this.agentRegistry = agentRegistry;
    this.requestLogger = requestLogger;
    this.taskWorkflow = taskWorkflow;
    this.weatherService = weatherService;
    this.toolExecutor = toolExecutor;
    this.mcpRegistry = mcpRegistry;
    this.ragService = ragService;
    this.startedAt = startedAt;
    this.exactHandlers = new Map([
      ["/help", () => this.handleHelp()],
      ["/info", () => this.handleInfo()],
      ["/agents", () => this.handleAgents()],
      ["/agent current", () => this.handleCurrentAgent()],
      ["/history", () => this.handleHistory()],
      ["/stats", () => this.handleStats()],
      ["/usage", () => this.handleUsage()],
      ["/workflow status", () => this.handleWorkflowStatus()],
      ["/workflow reset", () => this.handleWorkflowReset()],
      ["/workflow run", () => this.handleWorkflowRun()],
      ["/workflow approve", () => this.handleWorkflowApprove()],
      ["/workflow retry-planning", () => this.handleWorkflowRetryPlanning()],
      ["/workflow back-planning", () => this.handleWorkflowBackPlanning()],
      ["/request-log", () => this.handleRequestLog()],
      ["/request-log list", () => this.handleRequestLogList()],
      ["/request-log clear", () => this.handleRequestLogClear()],
      ["/memory", () => this.handleMemory()],
      ["/memory working", () => this.handleWorkingMemory()],
      ["/memory long-term", () => this.handleLongTermMemory()],
      ["/memory clear-working", () => this.handleClearWorkingMemory()],
      ["/memory clear-all", () => this.handleClearAllMemory()],
      ["/tasks", () => this.handleTasks()],
      ["/tasks open", () => this.handleOpenTasks()],
      ["/tasks done", () => this.handleDoneTasks()],
      ["/task current", () => this.handleCurrentTask()],
      ["/compress-history", () => this.handleCompressHistory()],
      ["/files", () => this.handleFiles()],
      ["/weather tools", () => this.handleWeatherTools()],
      ["/mcp", () => this.handleMcpList()],
      ["/mcp reload", () => this.handleMcpReload()],
      ["/clear-files", () => this.handleClearFiles()],
      ["/clear-usage", () => this.handleClearUsage()],
      ["/clear", () => this.handleClear()],
      ["/exit", () => this.handleExit()],
      ["/rag on", () => this.handleRagOn()],
      ["/rag off", () => this.handleRagOff()],
      ["/rag status", () => this.handleRagStatus()],
      ["/rag eval", () => this.handleRagEval()],
    ]);
    this.prefixHandlers = [
      {
        prefix: "/attach-file ",
        handler: (command) => this.handleAttachFile(command),
      },
      {
        prefix: "/attach-folder ",
        handler: (command) => this.handleAttachFolder(command),
      },
      {
        prefix: "/agent use ",
        handler: (command) => this.handleUseAgent(command),
      },
      {
        prefix: "/workflow start ",
        handler: (command) => this.handleWorkflowStart(command),
      },
      {
        prefix: "/task cancel ",
        handler: (command) => this.handleTaskCancel(command),
      },
      {
        prefix: "/task status ",
        handler: (command) => this.handleTaskStatus(command),
      },
      {
        prefix: "/task result ",
        handler: (command) => this.handleTaskResult(command),
      },
      {
        prefix: "/task ",
        handler: (command) => this.handleTask(command),
      },
      {
        prefix: "/mcp tools ",
        handler: (command) => this.handleMcpTools(command),
      },
      {
        prefix: "/mcp add ",
        handler: (command) => this.handleMcpAdd(command),
      },
      {
        prefix: "/mcp remove ",
        handler: (command) => this.handleMcpRemove(command),
      },
      {
        prefix: "/mcp enable ",
        handler: (command) => this.handleMcpEnable(command),
      },
      {
        prefix: "/mcp disable ",
        handler: (command) => this.handleMcpDisable(command),
      },
      {
        prefix: "/rag compare ",
        handler: (command) => this.handleRagCompare(command),
      },
      {
        prefix: "/weather now ",
        handler: (command) => this.handleWeatherNow(command),
      },
      {
        prefix: "/weather forecast ",
        handler: (command) => this.handleWeatherForecast(command),
      },
      {
        prefix: "/weather summary ",
        handler: (command) => this.handleWeatherSummary(command),
      },
      {
        prefix: "/weather compare ",
        handler: (command) => this.handleWeatherCompare(command),
      },
    ];
  }

  async handle(command) {
    const exactHandler = this.exactHandlers.get(command);

    if (exactHandler) {
      return exactHandler();
    }

    for (const { prefix, handler } of this.prefixHandlers) {
      if (command.startsWith(prefix)) {
        return handler(command);
      }
    }

    if (command.startsWith("/")) {
      console.log("Неизвестная команда. Введите /help для справки.");
      return { handled: true, shouldExit: false };
    }

    return { handled: false, shouldExit: false };
  }

  async handleHelp() {
    printHelp();
    return { handled: true, shouldExit: false };
  }

  async handleInfo() {
    printInfo({
      config: this.config,
      activeAgent: this.agentRegistry.getActiveAgent(),
      history: this.history,
      tokenAccounting: this.tokenAccounting,
      fileContext: this.fileContext,
      memory: this.memory,
    });
    return { handled: true, shouldExit: false };
  }

  async handleHistory() {
    printHistory(this.history);
    return { handled: true, shouldExit: false };
  }

  async handleAgents() {
    printAgents(this.agentRegistry);
    return { handled: true, shouldExit: false };
  }

  async handleCurrentAgent() {
    printCurrentAgent(this.agentRegistry);
    return { handled: true, shouldExit: false };
  }

  async handleStats() {
    printStats(this.history, this.tokenAccounting, this.startedAt);
    return { handled: true, shouldExit: false };
  }

  async handleUsage() {
    printUsage({
      tokenAccounting: this.tokenAccounting,
      contextAssembler: this.contextAssembler,
    });
    return { handled: true, shouldExit: false };
  }

  async handleWorkflowStatus() {
    printWorkflowStatus(this.taskWorkflow.getStatus());
    return { handled: true, shouldExit: false };
  }

  async handleWorkflowStart(command) {
    const identifier = command.slice("/workflow start ".length).trim();

    if (!identifier) {
      console.log("Использование: /workflow start <id>");
      return { handled: true, shouldExit: false };
    }

    try {
      const result = await this.taskWorkflow.start(identifier);
      console.log(`Workflow запущен для задачи ${result.task.title}.`);
      if (result.notice) {
        console.log(result.notice);
      }
      printWorkflowStatus(this.taskWorkflow.getStatus());
      printOperationUsage(result.accountingRecord, "Оркестрация задачи");
    } catch (error) {
      if (error.code === "TASK_POLICY_VIOLATION") {
        const kind = error.policyCheck?.ruleType
          ? ` (${error.policyCheck.ruleType})`
          : "";
        console.error(`Запуск задачи запрещен${kind}: ${error.message}`);
        return { handled: true, shouldExit: false };
      }

      console.error(`Ошибка запуска workflow: ${error.message}`);
    }

    return { handled: true, shouldExit: false };
  }

  async handleWorkflowRun() {
    try {
      const status = this.taskWorkflow.getStatus();

      if (status.workflow.awaitingStageStartApproval) {
        console.error(
          "Workflow ожидает подтверждения запуска обязательной стадии. Сначала выполните /workflow approve.",
        );
        return { handled: true, shouldExit: false };
      }

      if (status.workflow.awaitingApproval) {
        console.error(
          "Текущий этап уже завершен. Сначала подтвердите переход командой /workflow approve.",
        );
        return { handled: true, shouldExit: false };
      }

      printWorkflowStageStart(this.taskWorkflow.getStatus());
      const result = await this.taskWorkflow.runCurrentStage();
      printWorkflowStageResult(result);
      printOperationUsage(
        result.accountingRecord,
        `Этап ${result.stage} workflow`,
      );
    } catch (error) {
      console.error(`Ошибка выполнения этапа workflow: ${error.message}`);
    }

    return { handled: true, shouldExit: false };
  }

  async handleWorkflowApprove() {
    try {
      const status = this.taskWorkflow.getStatus();
      const result = status.workflow.awaitingStageStartApproval
        ? await this.taskWorkflow.approvePendingStageStart()
        : await this.taskWorkflow.approveCurrentStage();
      printWorkflowTransition(result);

      if (!result.completed && result.nextStage) {
        const nextStatus = this.taskWorkflow.getStatus();
        printWorkflowStageStart(nextStatus);
        const stageResult = await this.taskWorkflow.runCurrentStage();
        printWorkflowStageResult(stageResult);
        printOperationUsage(
          stageResult.accountingRecord,
          `Этап ${stageResult.stage} workflow`,
        );
      }

      printWorkflowStatus(this.taskWorkflow.getStatus());
    } catch (error) {
      console.error(`Ошибка подтверждения этапа workflow: ${error.message}`);
    }

    return { handled: true, shouldExit: false };
  }

  async handleWorkflowRetryPlanning() {
    try {
      const result = await this.taskWorkflow.restartPlanning();
      printWorkflowStageResult(result);
      printOperationUsage(
        result.accountingRecord,
        `Этап ${result.stage} workflow`,
      );
      printWorkflowStatus(this.taskWorkflow.getStatus());
    } catch (error) {
      console.error(`Ошибка повторного planning: ${error.message}`);
    }

    return { handled: true, shouldExit: false };
  }

  async handleWorkflowBackPlanning() {
    try {
      const result = await this.taskWorkflow.returnToPlanning();
      printWorkflowStageResult(result);
      printOperationUsage(
        result.accountingRecord,
        `Этап ${result.stage} workflow`,
      );
      printWorkflowStatus(this.taskWorkflow.getStatus());
    } catch (error) {
      console.error(`Ошибка возврата в planning: ${error.message}`);
    }

    return { handled: true, shouldExit: false };
  }

  async handleWorkflowReset() {
    try {
      await this.memory.clearWorkflowState();
      console.log("Workflow сброшен.");
    } catch (error) {
      console.error(`Ошибка сброса workflow: ${error.message}`);
    }
    return { handled: true, shouldExit: false };
  }

  async handleRequestLog() {
    printRequestLog(this.requestLogger.getLastRecord());
    return { handled: true, shouldExit: false };
  }

  async handleRequestLogList() {
    printRequestLogList(this.requestLogger.getRecords().slice(-10));
    return { handled: true, shouldExit: false };
  }

  async handleRequestLogClear() {
    await this.requestLogger.clear();
    console.log("Лог запросов очищен.");
    return { handled: true, shouldExit: false };
  }

  async handleMemory() {
    printMemory(this.memory);
    return { handled: true, shouldExit: false };
  }

  async handleWorkingMemory() {
    printWorkingMemory(this.memory);
    return { handled: true, shouldExit: false };
  }

  async handleLongTermMemory() {
    printLongTermMemory(this.memory);
    return { handled: true, shouldExit: false };
  }

  async handleTasks() {
    printTasks(this.memory.getTasks());
    return { handled: true, shouldExit: false };
  }

  async handleOpenTasks() {
    const tasks = this.memory.getTasks().filter((task) => {
      return !["выполнена", "отменена"].includes(task.status);
    });

    printOpenTasks(tasks);
    return { handled: true, shouldExit: false };
  }

  async handleDoneTasks() {
    const tasks = this.memory.getTasks().filter((task) => {
      return task.status === "выполнена";
    });

    printDoneTasks(tasks);
    return { handled: true, shouldExit: false };
  }

  async handleCurrentTask() {
    printCurrentTask(this.memory.getCurrentTask());
    return { handled: true, shouldExit: false };
  }

  async handleTask(command) {
    const identifier = command.slice("/task ".length).trim();

    if (!identifier) {
      console.log("Укажите id задачи.");
      return { handled: true, shouldExit: false };
    }

    printTask(this.memory.getTask(identifier));
    return { handled: true, shouldExit: false };
  }

  async handleTaskCancel(command) {
    const identifier = command.slice("/task cancel ".length).trim();
    if (!identifier) {
      console.log("Использование: /task cancel <id>");
      return { handled: true, shouldExit: false };
    }
    try {
      const task = await this.memory.updateTaskStatus(identifier, "отменена");
      // Reset workflow if this task was active in it
      const workflow = this.memory.getWorkflowState?.();
      if (workflow?.activeTaskId === task.id) {
        await this.memory.clearWorkflowState();
      }
      printTaskUpdate(task, "Задача отменена");
    } catch (error) {
      console.error(`Ошибка отмены задачи: ${error.message}`);
    }
    return { handled: true, shouldExit: false };
  }

  async handleTaskStatus(command) {
    const payload = command.slice("/task status ".length).trim();
    const separatorIndex = payload.indexOf(" ");

    if (separatorIndex === -1) {
      console.log("Использование: /task status <id> <status>");
      return { handled: true, shouldExit: false };
    }

    const identifier = payload.slice(0, separatorIndex).trim();
    const status = payload.slice(separatorIndex + 1).trim();

    try {
      const task = await this.memory.updateTaskStatus(identifier, status);
      printTaskUpdate(task, "Статус задачи обновлен");
    } catch (error) {
      console.error(`Ошибка обновления статуса задачи: ${error.message}`);
    }

    return { handled: true, shouldExit: false };
  }

  async handleTaskResult(command) {
    const payload = command.slice("/task result ".length).trim();
    const separatorIndex = payload.indexOf(" ");

    if (separatorIndex === -1) {
      console.log("Использование: /task result <id> <text>");
      return { handled: true, shouldExit: false };
    }

    const identifier = payload.slice(0, separatorIndex).trim();
    const result = payload.slice(separatorIndex + 1).trim();

    try {
      const task = await this.memory.updateTaskResult(identifier, result);
      printTaskUpdate(task, "Результат задачи обновлен");
    } catch (error) {
      console.error(`Ошибка обновления результата задачи: ${error.message}`);
    }

    return { handled: true, shouldExit: false };
  }

  async handleClearWorkingMemory() {
    await this.memory.clearWorkingMemory();
    console.log("Рабочая память очищена.");
    return { handled: true, shouldExit: false };
  }

  async handleClearAllMemory() {
    await this.memory.clearAll();
    console.log("Вся память очищена.");
    return { handled: true, shouldExit: false };
  }

  async handleCompressHistory() {
    const messagesBeforeCompression = this.history.getMessages();

    if (messagesBeforeCompression.length === 0) {
      console.log("История пуста. Сжимать нечего.");
      return { handled: true, shouldExit: false };
    }

    try {
      const result = await this.memory.compressHistory(messagesBeforeCompression);
      const keptMessages = Math.min(
        this.contextAssembler.recentMessagesLimit,
        messagesBeforeCompression.length,
      );
      const compressedMessages = messagesBeforeCompression.length - keptMessages;

      await this.history.keepLast(this.contextAssembler.recentMessagesLimit);

      console.log(
        `История сжата: ${result.processedMessages} сообщений обработано, ${compressedMessages} сообщений перенесено в facts, в истории оставлено ${keptMessages}.`,
      );
      printCompressionUsage(result.accountingRecord);
    } catch (error) {
      console.error(`Ошибка сжатия истории: ${error.message}`);
    }

    return { handled: true, shouldExit: false };
  }

  async handleAttachFile(command) {
    const filePath = command.slice("/attach-file ".length).trim();

    if (!filePath) {
      console.log("Укажите путь к файлу.");
      return { handled: true, shouldExit: false };
    }

    try {
      const file = await this.fileContext.attachFile(filePath);
      console.log(`Файл подключен: ${file.relativePath}.`);
    } catch (error) {
      console.error(`Ошибка подключения файла: ${error.message}`);
    }

    return { handled: true, shouldExit: false };
  }

  async handleAttachFolder(command) {
    const folderPath = command.slice("/attach-folder ".length).trim();

    if (!folderPath) {
      console.log("Укажите путь к папке.");
      return { handled: true, shouldExit: false };
    }

    try {
      const files = await this.fileContext.attachFolder(folderPath);
      const bytes = files.reduce((total, file) => {
        return total + file.bytes;
      }, 0);
      console.log(`Папка подключена: ${files.length} файлов, ${bytes} bytes.`);
    } catch (error) {
      console.error(`Ошибка подключения папки: ${error.message}`);
    }

    return { handled: true, shouldExit: false };
  }

  async handleUseAgent(command) {
    const agentId = command.slice("/agent use ".length).trim();

    if (!agentId) {
      console.log("Укажите id агента.");
      return { handled: true, shouldExit: false };
    }

    try {
      const agent = await this.agentRegistry.setActiveAgent(agentId);
      console.log(`Активный агент переключен: ${agent.name} (${agent.id}).`);
    } catch (error) {
      console.error(`Ошибка переключения агента: ${error.message}`);
    }

    return { handled: true, shouldExit: false };
  }

  async handleFiles() {
    printFiles(this.fileContext);
    return { handled: true, shouldExit: false };
  }

  async handleClearFiles() {
    this.fileContext.clear();
    console.log("Файловый контекст очищен.");
    return { handled: true, shouldExit: false };
  }

  async handleClearUsage() {
    await this.tokenAccounting.clear();
    console.log("Статистика токенов очищена.");
    return { handled: true, shouldExit: false };
  }

  async handleClear() {
    await this.history.clear();
    await this.tokenAccounting.clear();
    await this.memory.clearWorkingMemory();
    console.log(
      "История, статистика токенов и рабочая память очищены. Долговременная память сохранена.",
    );
    return { handled: true, shouldExit: false };
  }

  ensureWeatherEnabled() {
    if (!this.weatherService?.isEnabled()) {
      throw new Error(
        "Weather MCP not configured. Set WEATHER_MCP_COMMAND and optional WEATHER_MCP_ARGS.",
      );
    }
  }

  parseWeatherCoords(tokens) {
    const lat = parseFloat(tokens[0]);
    const lon = parseFloat(tokens[1]);
    if (isNaN(lat) || isNaN(lon)) return null;
    return { lat, lon };
  }

  async handleWeatherTools() {
    try {
      this.ensureWeatherEnabled();
      const result = await this.weatherService.listTools();
      printWeatherTools(result);
    } catch (error) {
      console.error(`Ошибка weather tools: ${error.message}`);
    }
    return { handled: true, shouldExit: false };
  }

  async handleWeatherNow(command) {
    // /weather now <lat> <lon> [lang]
    const tokens = command.slice("/weather now ".length).trim().split(/\s+/);
    const coords = this.parseWeatherCoords(tokens);
    if (!coords) {
      console.log("Использование: /weather now <lat> <lon> [lang]");
      return { handled: true, shouldExit: false };
    }
    const lang = tokens[2] || undefined;
    try {
      this.ensureWeatherEnabled();
      const result = await this.weatherService.getCurrentWeather(coords.lat, coords.lon, lang);
      printWeatherResult("=== Текущая погода ===", result);
    } catch (error) {
      console.error(`Ошибка weather now: ${error.message}`);
    }
    return { handled: true, shouldExit: false };
  }

  async handleWeatherForecast(command) {
    // /weather forecast <lat> <lon> [days] [lang]
    const tokens = command.slice("/weather forecast ".length).trim().split(/\s+/);
    const coords = this.parseWeatherCoords(tokens);
    if (!coords) {
      console.log("Использование: /weather forecast <lat> <lon> [days] [lang]");
      return { handled: true, shouldExit: false };
    }
    const days = tokens[2] && !isNaN(Number(tokens[2])) ? Number(tokens[2]) : undefined;
    const lang = days !== undefined ? tokens[3] : tokens[2];
    try {
      this.ensureWeatherEnabled();
      const result = await this.weatherService.getWeatherForecast(coords.lat, coords.lon, { days, lang });
      printWeatherResult("=== Прогноз погоды ===", result);
    } catch (error) {
      console.error(`Ошибка weather forecast: ${error.message}`);
    }
    return { handled: true, shouldExit: false };
  }

  async handleWeatherSummary(command) {
    // /weather summary <lat> <lon> [lang]
    const tokens = command.slice("/weather summary ".length).trim().split(/\s+/);
    const coords = this.parseWeatherCoords(tokens);
    if (!coords) {
      console.log("Использование: /weather summary <lat> <lon> [lang]");
      return { handled: true, shouldExit: false };
    }
    const lang = tokens[2] || undefined;
    try {
      this.ensureWeatherEnabled();
      const result = await this.weatherService.getWeatherSummary(coords.lat, coords.lon, lang);
      printWeatherResult("=== Сводка погоды ===", result);
    } catch (error) {
      console.error(`Ошибка weather summary: ${error.message}`);
    }
    return { handled: true, shouldExit: false };
  }

  async handleWeatherCompare(command) {
    // /weather compare <lat1> <lon1> <lat2> <lon2> [lang]
    const tokens = command.slice("/weather compare ".length).trim().split(/\s+/);
    if (tokens.length < 4) {
      console.log("Использование: /weather compare <lat1> <lon1> <lat2> <lon2> [lang]");
      return { handled: true, shouldExit: false };
    }
    const first = this.parseWeatherCoords(tokens);
    const second = this.parseWeatherCoords(tokens.slice(2));
    if (!first || !second) {
      console.log("Некорректные координаты.");
      return { handled: true, shouldExit: false };
    }
    const lang = tokens[4] || undefined;
    try {
      this.ensureWeatherEnabled();
      const result = await this.weatherService.compareWeather(first, second, lang);
      printWeatherResult("=== Сравнение погоды ===", result);
    } catch (error) {
      console.error(`Ошибка weather compare: ${error.message}`);
    }
    return { handled: true, shouldExit: false };
  }

  async handleMcpList() {
    const toolServers = this.toolExecutor?.listServers() ?? [];
    const regEntries = this.mcpRegistry?.list() ?? [];
    // Merge registry metadata (transport, url, command) into tool server list
    const servers = toolServers.map((s) => {
      const reg = regEntries.find((e) => e.name === s.name);
      return { ...s, transport: reg?.transport, url: reg?.url, command: reg?.command };
    });
    printMcpServers(servers);
    return { handled: true, shouldExit: false };
  }

  async handleMcpTools(command) {
    const serverName = command.slice("/mcp tools ".length).trim();
    if (!serverName) {
      console.log("Использование: /mcp tools <name>");
      return { handled: true, shouldExit: false };
    }
    const tools = this.toolExecutor?.getServerTools(serverName) ?? [];
    if (!tools.length) {
      console.log(`Сервер '${serverName}' не найден или инструментов нет.`);
      console.log("Список серверов: /mcp");
    } else {
      printMcpTools(serverName, tools);
    }
    return { handled: true, shouldExit: false };
  }

  async handleMcpAdd(command) {
    const args = command.slice("/mcp add ".length).trim().split(/\s+/);
    const name = args[0];
    if (!name) {
      console.log("Использование: /mcp add <name> --url <url>");
      console.log("              /mcp add <name> --command <cmd> [--args <json-array>]");
      return { handled: true, shouldExit: false };
    }
    if (!this.mcpRegistry) {
      console.log("McpRegistry не подключён.");
      return { handled: true, shouldExit: false };
    }
    const def = { name };
    const urlIdx = args.indexOf("--url");
    const cmdIdx = args.indexOf("--command");
    const argsIdx = args.indexOf("--args");
    if (urlIdx !== -1) def.url = args[urlIdx + 1];
    if (cmdIdx !== -1) def.command = args[cmdIdx + 1];
    if (argsIdx !== -1) {
      try { def.args = JSON.parse(args[argsIdx + 1]); } catch { def.args = [args[argsIdx + 1]]; }
    }
    if (!def.url && !def.command) {
      console.log("Укажите --url или --command");
      return { handled: true, shouldExit: false };
    }
    try {
      await this.mcpRegistry.add(def);
      // Reload tool executor to pick up new server
      if (this.toolExecutor) {
        this.toolExecutor.services = [
          ...this.toolExecutor.services.filter((s) => s.name !== name),
          ...this.mcpRegistry.getEnabledServices().filter((s) => s.name === name),
        ];
        await this.toolExecutor.initialize();
      }
      console.log(`✓ Сервер '${name}' добавлен и подключён.`);
    } catch (err) {
      console.log(`Ошибка: ${err.message}`);
    }
    return { handled: true, shouldExit: false };
  }

  async handleMcpRemove(command) {
    const name = command.slice("/mcp remove ".length).trim();
    if (!name || !this.mcpRegistry) {
      console.log("Использование: /mcp remove <name>");
      return { handled: true, shouldExit: false };
    }
    try {
      await this.mcpRegistry.remove(name);
      if (this.toolExecutor) {
        this.toolExecutor.services = this.toolExecutor.services.filter((s) => s.name !== name);
        await this.toolExecutor.initialize();
      }
      console.log(`✓ Сервер '${name}' удалён.`);
    } catch (err) {
      console.log(`Ошибка: ${err.message}`);
    }
    return { handled: true, shouldExit: false };
  }

  async handleMcpEnable(command) {
    return this._handleMcpToggle(command.slice("/mcp enable ".length).trim(), true);
  }

  async handleMcpDisable(command) {
    return this._handleMcpToggle(command.slice("/mcp disable ".length).trim(), false);
  }

  async _handleMcpToggle(name, enabled) {
    if (!name || !this.mcpRegistry) {
      console.log(`Использование: /mcp ${enabled ? "enable" : "disable"} <name>`);
      return { handled: true, shouldExit: false };
    }
    try {
      await this.mcpRegistry.setEnabled(name, enabled);
      if (this.toolExecutor) {
        const updated = this.mcpRegistry.getEnabledServices();
        this.toolExecutor.services = [
          ...this.toolExecutor.services.filter((s) => !this.mcpRegistry.list().find((e) => e.name === s.name)),
          ...updated,
        ];
        await this.toolExecutor.initialize();
      }
      console.log(`✓ Сервер '${name}' ${enabled ? "включён" : "отключён"}.`);
    } catch (err) {
      console.log(`Ошибка: ${err.message}`);
    }
    return { handled: true, shouldExit: false };
  }

  async handleMcpReload() {
    if (!this.mcpRegistry) {
      console.log("McpRegistry не подключён.");
      return { handled: true, shouldExit: false };
    }
    try {
      await this.mcpRegistry.load();
      if (this.toolExecutor) {
        this.toolExecutor.services = [
          ...this.toolExecutor.services.filter((s) => !this.mcpRegistry.list().find((e) => e.name === s.name)),
          ...this.mcpRegistry.getEnabledServices(),
        ];
        await this.toolExecutor.initialize();
      }
      console.log("✓ Конфиг перечитан, серверы переподключены.");
      printMcpServers(this.toolExecutor?.listServers() ?? []);
    } catch (err) {
      console.log(`Ошибка: ${err.message}`);
    }
    return { handled: true, shouldExit: false };
  }

  async handleRagOn() {
    if (!this.ragService) {
      console.log("RAG не инициализирован. Проверьте подключение к базе данных и Ollama.");
      return { handled: true, shouldExit: false };
    }
    if (!this.ragService.isEnabled()) {
      console.log("RAG недоступен (нет БД или Ollama). Статус: /rag status");
      return { handled: true, shouldExit: false };
    }
    this.ragService.active = true;
    console.log(`RAG включён. Стратегия: ${this.ragService.strategy}, чанков в индексе: ${this.ragService.index.length}`);
    return { handled: true, shouldExit: false };
  }

  async handleRagOff() {
    if (this.ragService) this.ragService.active = false;
    console.log("RAG отключён. Агент работает без дополнительного контекста.");
    return { handled: true, shouldExit: false };
  }

  async handleRagStatus() {
    if (!this.ragService) {
      console.log("RAG не инициализирован.");
    } else {
      const state = this.ragService.active ? "включён" : "отключён";
      const count = this.ragService.index.length;
      const enabled = this.ragService.isEnabled();
      console.log(`RAG ${state} | Доступен: ${enabled ? "да" : "нет"} | Стратегия: ${this.ragService.strategy} | Чанков: ${count} | topK: ${this.ragService.topK}`);
    }
    return { handled: true, shouldExit: false };
  }

  async handleRagCompare(command) {
    const question = command.slice("/rag compare ".length).trim();
    if (!question) {
      console.log("Использование: /rag compare <вопрос>");
      return { handled: true, shouldExit: false };
    }
    if (!this.ragService?.isEnabled()) {
      console.log("RAG недоступен.");
      return { handled: true, shouldExit: false };
    }

    const llm = this._llm;
    if (!llm) {
      console.log("LLM не передан в CommandRouter. Добавьте llm в конструктор.");
      return { handled: true, shouldExit: false };
    }

    console.log(`\nВопрос: ${question}\n`);

    // Ответ без RAG
    console.log("─".repeat(60));
    console.log("БЕЗ RAG");
    console.log("─".repeat(60));
    try {
      const resultNoRag = await llm.request({
        messages: [
          { role: "system", content: "Ты помощник по технической документации Infinet Wireless. Отвечай кратко и по делу." },
          { role: "user", content: question },
        ],
        prompt: question,
        operation: "rag-compare-no-rag",
      });
      console.log(resultNoRag.text);
    } catch (err) {
      console.log(`Ошибка: ${err.message}`);
    }

    // Ответ с RAG
    console.log("\n" + "─".repeat(60));
    console.log("С RAG");
    console.log("─".repeat(60));
    try {
      const chunks = await this.ragService.search(question);
      const context = this.ragService.buildContext(chunks);

      console.log(`Найдено чанков: ${chunks.length}`);
      for (const c of chunks) {
        console.log(`  • [${(c.score * 100).toFixed(1)}%] ${c.title}${c.section ? ` › ${c.section}` : ""} (${c.chunk_type})`);
      }
      console.log("");

      const systemWithRag = `Ты помощник по технической документации Infinet Wireless. Отвечай на основе предоставленного контекста.

Релевантные фрагменты документации:
${context}`;

      const resultRag = await llm.request({
        messages: [
          { role: "system", content: systemWithRag },
          { role: "user", content: question },
        ],
        prompt: question,
        operation: "rag-compare-with-rag",
      });
      console.log(resultRag.text);
    } catch (err) {
      console.log(`Ошибка: ${err.message}`);
    }
    console.log("");
    return { handled: true, shouldExit: false };
  }

  async handleRagEval() {
    if (!this.ragService?.isEnabled()) {
      console.log("RAG недоступен.");
      return { handled: true, shouldExit: false };
    }
    const llm = this._llm;
    if (!llm) {
      console.log("LLM не передан в CommandRouter.");
      return { handled: true, shouldExit: false };
    }

    const { readFile } = await import("node:fs/promises");
    const { resolve } = await import("node:path");
    const evalPath = resolve("tasks/rag-eval.json");
    let evalData;
    try {
      evalData = JSON.parse(await readFile(evalPath, "utf-8"));
    } catch {
      console.log("Не удалось загрузить tasks/rag-eval.json");
      return { handled: true, shouldExit: false };
    }

    console.log(`\n${"═".repeat(62)}`);
    console.log("  RAG Eval — 10 контрольных вопросов");
    console.log(`${"═".repeat(62)}\n`);

    for (const q of evalData.questions) {
      console.log(`[${q.id}/10] ${q.question}`);
      console.log(`Ожидание: ${q.expected}`);
      console.log("─".repeat(62));

      try {
        const chunks = await this.ragService.search(q.question, evalData.topK);
        const context = this.ragService.buildContext(chunks);

        // Источники
        for (const c of chunks) {
          console.log(`  [${(c.score * 100).toFixed(1)}%] ${c.title}${c.section ? ` › ${c.section}` : ""} (${c.chunk_type})`);
        }

        const systemWithRag = `Ты помощник по технической документации Infinet Wireless. Отвечай кратко на основе контекста.\n\nКонтекст:\n${context}`;
        const resultRag = await llm.request({
          messages: [
            { role: "system", content: systemWithRag },
            { role: "user", content: q.question },
          ],
          prompt: q.question,
          operation: "rag-eval",
        });

        console.log(`\nОтвет с RAG:\n${resultRag.text}`);
      } catch (err) {
        console.log(`Ошибка: ${err.message}`);
      }
      console.log(`\n${"═".repeat(62)}\n`);
    }

    return { handled: true, shouldExit: false };
  }

  async handleExit() {
    return { handled: true, shouldExit: true };
  }
}
