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
    llm = null,
    switchLlmRuntime = null,
    localLlmOptimizer = null,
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
    this.llm = llm;
    this._llm = llm;
    this.switchLlmRuntime = switchLlmRuntime;
    this.localLlmOptimizer = localLlmOptimizer;
    this.startedAt = startedAt;
    this.chatMode = "agent";
    this.exactHandlers = new Map([
      ["/help", () => this.handleHelp()],
      ["/info", () => this.handleInfo()],
      ["/model", () => this.handleModelStatus()],
      ["/model list", () => this.handleModelList()],
      ["/provider", () => this.handleProviderStatus()],
      ["/chat mode", () => this.handleChatModeStatus()],
      ["/chat mode agent", () => this.handleChatModeAgent()],
      ["/chat mode local", () => this.handleChatModeLocal()],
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
      ["/rag eval-vs", () => this.handleRagEvalVs()],
      ["/rag eval-cite", () => this.handleRagEvalCite()],
      ["/rag eval-modes", () => this.handleRagEvalModes("all")],
      ["/rag eval-modes all", () => this.handleRagEvalModes("all")],
      ["/rag llm status", () => this.handleRagLlmStatus()],
      ["/rag llm local", () => this.handleRagLlmProfile("local")],
      ["/rag llm cloud", () => this.handleRagLlmProfile("cloud")],
      ["/rag eval-llm", () => this.handleRagEvalLlm()],
      ["/rag optimize status", () => this.handleRagOptimizeStatus()],
      ["/rag optimize presets", () => this.handleRagOptimizePresets()],
      ["/rag optimize eval", () => this.handleRagOptimizeEval()],
      ["/rag chat", () => this.handleRagChat()],
      ["/rag mode baseline", () => this.handleRagMode("baseline")],
      ["/rag mode rewrite_only", () => this.handleRagMode("rewrite_only")],
      ["/rag mode filter", () => this.handleRagMode("filter")],
      ["/rag mode rerank", () => this.handleRagMode("rerank")],
      ["/rag mode full", () => this.handleRagMode("full")],
      ["/rag rerank on", () => this.handleRagRerankToggle(true)],
      ["/rag rerank off", () => this.handleRagRerankToggle(false)],
      ["/rag rerank heuristic", () => this.handleRagRerankMode("heuristic")],
      ["/rag rerank model", () => this.handleRagRerankMode("model")],
      ["/rag rerank bge", () => this.handleRagRerankMode("bge")],
      ["/rag rewrite on", () => this.handleRagRewriteToggle(true)],
      ["/rag rewrite off", () => this.handleRagRewriteToggle(false)],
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
        prefix: "/model use ",
        handler: (command) => this.handleModelUse(command),
      },
      {
        prefix: "/provider use ",
        handler: (command) => this.handleProviderUse(command),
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
        prefix: "/rag eval-modes ",
        handler: (command) =>
          this.handleRagEvalModes(
            command.slice("/rag eval-modes ".length).trim(),
          ),
      },
      {
        prefix: "/rag compare ",
        handler: (command) => this.handleRagCompare(command),
      },
      {
        prefix: "/rag answer ",
        handler: (command) => this.handleRagAnswer(command),
      },
      {
        prefix: "/rag compare-llm ",
        handler: (command) => this.handleRagCompareLlm(command),
      },
      {
        prefix: "/rag optimize use ",
        handler: (command) => this.handleRagOptimizeUse(command),
      },
      {
        prefix: "/rag optimize set ",
        handler: (command) => this.handleRagOptimizeSet(command),
      },
      {
        prefix: "/rag optimize template ",
        handler: (command) => this.handleRagOptimizeTemplate(command),
      },
      {
        prefix: "/rag optimize model ",
        handler: (command) => this.handleRagOptimizeModel(command),
      },
      {
        prefix: "/rag optimize compare ",
        handler: (command) => this.handleRagOptimizeCompare(command),
      },
      {
        prefix: "/rag vs ",
        handler: (command) => this.handleRagVs(command),
      },
      {
        prefix: "/rag cite ",
        handler: (command) => this.handleRagCite(command),
      },
      {
        prefix: "/rag threshold ",
        handler: (command) => this.handleRagThreshold(command),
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

  getChatMode() {
    return this.chatMode;
  }

  isLocalRawMode() {
    return this.chatMode === "local-raw";
  }

  async handleInfo() {
    printInfo({
      config: this.config,
      llm: this.llm,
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

  async handleModelStatus() {
    if (!this.llm) {
      console.log("LLM не подключен.");
      return { handled: true, shouldExit: false };
    }

    const runtime = this.llm.getRuntimeInfo();
    console.log(`Провайдер: ${runtime.provider}`);
    console.log(`Модель: ${runtime.model}`);
    console.log(`Base URL: ${runtime.baseURL}`);
    return { handled: true, shouldExit: false };
  }

  async handleProviderStatus() {
    if (!this.llm) {
      console.log("LLM не подключен.");
      return { handled: true, shouldExit: false };
    }

    const runtime = this.llm.getRuntimeInfo();
    console.log(`Текущий провайдер: ${runtime.provider}`);
    console.log(`Текущая модель: ${runtime.model}`);
    return { handled: true, shouldExit: false };
  }

  async handleChatModeStatus() {
    console.log(`Текущий режим чата: ${this.chatMode}`);
    if (this.chatMode === "local-raw") {
      console.log(
        "Сообщения уходят напрямую в локальную LLM без системного промпта SysAdmin и без агентного пайплайна.",
      );
    } else {
      console.log(
        "Сообщения обрабатываются обычным пайплайном агента с памятью, policy, workflow и системным промптом активного агента.",
      );
    }
    return { handled: true, shouldExit: false };
  }

  async handleChatModeAgent() {
    this.chatMode = "agent";
    console.log("Режим чата: agent");
    return { handled: true, shouldExit: false };
  }

  async handleChatModeLocal() {
    if (!this.llm) {
      console.log("LLM не подключен.");
      return { handled: true, shouldExit: false };
    }

    const runtime = this.llm.getRuntimeInfo();
    if (
      this.switchLlmRuntime &&
      runtime.provider !== "ollama" &&
      runtime.provider !== "ollama-native"
    ) {
      try {
        const next = await this.switchLlmRuntime({ provider: "ollama" });
        console.log(
          `Провайдер переключен на локальный: ${next.provider} / ${next.model}`,
        );
      } catch (error) {
        console.log(
          `Не удалось переключиться на локальную LLM: ${error.message}`,
        );
        return { handled: true, shouldExit: false };
      }
    }

    this.chatMode = "local-raw";
    console.log("Режим чата: local-raw");
    console.log(
      "Теперь запросы уходят напрямую в локальную LLM без системного промпта SysAdmin.",
    );
    return { handled: true, shouldExit: false };
  }

  async handleModelList() {
    if (!this.llm) {
      console.log("LLM не подключен.");
      return { handled: true, shouldExit: false };
    }

    try {
      const runtime = this.llm.getRuntimeInfo();
      const models = await this.llm.listAvailableModels({
        pricing: this.config.pricing,
      });

      console.log(`Доступные модели (${runtime.provider}):`);
      if (!models.length) {
        console.log("Список пуст.");
      } else {
        for (const model of models) {
          const marker = model === runtime.model ? "*" : " ";
          console.log(`${marker} ${model}`);
        }
      }
    } catch (error) {
      console.error(`Ошибка model list: ${error.message}`);
    }

    return { handled: true, shouldExit: false };
  }

  async handleModelUse(command) {
    const model = command.slice("/model use ".length).trim();

    if (!model) {
      console.log("Использование: /model use <name>");
      return { handled: true, shouldExit: false };
    }

    if (!this.switchLlmRuntime) {
      console.log("Переключение модели недоступно.");
      return { handled: true, shouldExit: false };
    }

    try {
      const next = await this.switchLlmRuntime({ model });
      console.log(`Модель переключена: ${next.model} (${next.provider})`);
    } catch (error) {
      console.error(`Ошибка model use: ${error.message}`);
    }

    return { handled: true, shouldExit: false };
  }

  async handleProviderUse(command) {
    const provider = command
      .slice("/provider use ".length)
      .trim()
      .toLowerCase();

    if (!provider) {
      console.log("Использование: /provider use ollama|deepseek");
      return { handled: true, shouldExit: false };
    }

    if (!["ollama", "deepseek"].includes(provider)) {
      console.log("Допустимые провайдеры: ollama, deepseek");
      return { handled: true, shouldExit: false };
    }

    if (!this.switchLlmRuntime) {
      console.log("Переключение провайдера недоступно.");
      return { handled: true, shouldExit: false };
    }

    try {
      const next = await this.switchLlmRuntime({ provider });
      console.log(`Провайдер переключен: ${next.provider}`);
      console.log(`Текущая модель: ${next.model}`);
    } catch (error) {
      console.error(`Ошибка provider use: ${error.message}`);
    }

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
      const result = await this.memory.compressHistory(
        messagesBeforeCompression,
      );
      const keptMessages = Math.min(
        this.contextAssembler.recentMessagesLimit,
        messagesBeforeCompression.length,
      );
      const compressedMessages =
        messagesBeforeCompression.length - keptMessages;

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
      const result = await this.weatherService.getCurrentWeather(
        coords.lat,
        coords.lon,
        lang,
      );
      printWeatherResult("=== Текущая погода ===", result);
    } catch (error) {
      console.error(`Ошибка weather now: ${error.message}`);
    }
    return { handled: true, shouldExit: false };
  }

  async handleWeatherForecast(command) {
    // /weather forecast <lat> <lon> [days] [lang]
    const tokens = command
      .slice("/weather forecast ".length)
      .trim()
      .split(/\s+/);
    const coords = this.parseWeatherCoords(tokens);
    if (!coords) {
      console.log("Использование: /weather forecast <lat> <lon> [days] [lang]");
      return { handled: true, shouldExit: false };
    }
    const days =
      tokens[2] && !isNaN(Number(tokens[2])) ? Number(tokens[2]) : undefined;
    const lang = days !== undefined ? tokens[3] : tokens[2];
    try {
      this.ensureWeatherEnabled();
      const result = await this.weatherService.getWeatherForecast(
        coords.lat,
        coords.lon,
        { days, lang },
      );
      printWeatherResult("=== Прогноз погоды ===", result);
    } catch (error) {
      console.error(`Ошибка weather forecast: ${error.message}`);
    }
    return { handled: true, shouldExit: false };
  }

  async handleWeatherSummary(command) {
    // /weather summary <lat> <lon> [lang]
    const tokens = command
      .slice("/weather summary ".length)
      .trim()
      .split(/\s+/);
    const coords = this.parseWeatherCoords(tokens);
    if (!coords) {
      console.log("Использование: /weather summary <lat> <lon> [lang]");
      return { handled: true, shouldExit: false };
    }
    const lang = tokens[2] || undefined;
    try {
      this.ensureWeatherEnabled();
      const result = await this.weatherService.getWeatherSummary(
        coords.lat,
        coords.lon,
        lang,
      );
      printWeatherResult("=== Сводка погоды ===", result);
    } catch (error) {
      console.error(`Ошибка weather summary: ${error.message}`);
    }
    return { handled: true, shouldExit: false };
  }

  async handleWeatherCompare(command) {
    // /weather compare <lat1> <lon1> <lat2> <lon2> [lang]
    const tokens = command
      .slice("/weather compare ".length)
      .trim()
      .split(/\s+/);
    if (tokens.length < 4) {
      console.log(
        "Использование: /weather compare <lat1> <lon1> <lat2> <lon2> [lang]",
      );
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
      const result = await this.weatherService.compareWeather(
        first,
        second,
        lang,
      );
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
      return {
        ...s,
        transport: reg?.transport,
        url: reg?.url,
        command: reg?.command,
      };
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
      console.log(
        "              /mcp add <name> --command <cmd> [--args <json-array>]",
      );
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
      try {
        def.args = JSON.parse(args[argsIdx + 1]);
      } catch {
        def.args = [args[argsIdx + 1]];
      }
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
          ...this.mcpRegistry
            .getEnabledServices()
            .filter((s) => s.name === name),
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
        this.toolExecutor.services = this.toolExecutor.services.filter(
          (s) => s.name !== name,
        );
        await this.toolExecutor.initialize();
      }
      console.log(`✓ Сервер '${name}' удалён.`);
    } catch (err) {
      console.log(`Ошибка: ${err.message}`);
    }
    return { handled: true, shouldExit: false };
  }

  async handleMcpEnable(command) {
    return this._handleMcpToggle(
      command.slice("/mcp enable ".length).trim(),
      true,
    );
  }

  async handleMcpDisable(command) {
    return this._handleMcpToggle(
      command.slice("/mcp disable ".length).trim(),
      false,
    );
  }

  async _handleMcpToggle(name, enabled) {
    if (!name || !this.mcpRegistry) {
      console.log(
        `Использование: /mcp ${enabled ? "enable" : "disable"} <name>`,
      );
      return { handled: true, shouldExit: false };
    }
    try {
      await this.mcpRegistry.setEnabled(name, enabled);
      if (this.toolExecutor) {
        const updated = this.mcpRegistry.getEnabledServices();
        this.toolExecutor.services = [
          ...this.toolExecutor.services.filter(
            (s) => !this.mcpRegistry.list().find((e) => e.name === s.name),
          ),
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
          ...this.toolExecutor.services.filter(
            (s) => !this.mcpRegistry.list().find((e) => e.name === s.name),
          ),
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
      console.log(
        "RAG не инициализирован. Проверьте подключение к базе данных и Ollama.",
      );
      return { handled: true, shouldExit: false };
    }
    if (!this.ragService.isEnabled()) {
      console.log("RAG недоступен (нет БД или Ollama). Статус: /rag status");
      return { handled: true, shouldExit: false };
    }
    this.ragService.active = true;
    console.log(
      `RAG включён. Стратегия: ${this.ragService.strategy}, чанков: ${this.ragService.index.length}, порог: ${this.ragService.threshold}, реранкинг: ${this.ragService.rerankEnabled ? "вкл" : "выкл"}`,
    );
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
      const r = this.ragService;
      const state = r.active ? "включён" : "отключён";
      console.log(
        [
          `RAG: ${state} | Доступен: ${r.isEnabled() ? "да" : "нет"}`,
          `Стратегия: ${r.strategy} | Чанков: ${r.index.length}`,
          `Режим: ${r.pipelineMode} | BGE: ${r.bgeAvailable ? "доступен" : "недоступен"} | rerankMode: ${r.rerankMode}`,
          `rewrite: ${r.queryRewriteEnabled ? "on" : "off"} | rerank: ${r.rerankEnabled ? "on" : "off"}`,
          `retrieveN: ${r.retrieveN} | finalK: ${r.finalK} | threshold: ${r.threshold}`,
        ].join("\n"),
      );
    }
    return { handled: true, shouldExit: false };
  }

  async _getRagAnswerService() {
    if (!this.ragAnswerService) {
      const { RagAnswerService } = await import("./rag-answer-service.js");
      this.ragAnswerService = new RagAnswerService({
        ragService: this.ragService,
      });
    }
    return this.ragAnswerService;
  }

  async _getRagLlmProfiles() {
    if (!this.ragLlmProfileFactory) {
      const { createLlmProfileFactory } =
        await import("./llm-profile-factory.js");
      this.ragLlmProfileFactory = createLlmProfileFactory({
        requestLogger: this.requestLogger,
      });
    }

    if (!this.ragLlmProfiles) {
      this.ragLlmProfiles = {
        local: this.ragLlmProfileFactory.createLocal(
          this.localLlmOptimizer?.getCurrentProfile?.() || null,
        ),
        cloud: this.ragLlmProfileFactory.createCloud(),
      };
      this.activeRagLlmProfile = this.activeRagLlmProfile || "local";
    }

    return this.ragLlmProfiles;
  }

  async _refreshRagLlmProfiles() {
    this.ragLlmProfiles = null;
    return this._getRagLlmProfiles();
  }

  async _getRagOptimizationService() {
    if (!this.ragOptimizationService) {
      const { RagOptimizationService } =
        await import("./rag-optimization-service.js");
      const profiles = await this._getRagLlmProfiles();
      this.ragOptimizationService = new RagOptimizationService({
        ragService: this.ragService,
        profileFactory: this.ragLlmProfileFactory,
        optimizer: this.localLlmOptimizer,
      });
      if (!profiles.local) {
        throw new Error("Локальный LLM профиль недоступен.");
      }
    }
    return this.ragOptimizationService;
  }

  async _findRagEvalQuestionSpec(question) {
    try {
      const { readFile } = await import("node:fs/promises");
      const { resolve } = await import("node:path");
      const evalData = JSON.parse(
        await readFile(resolve("tasks/rag-eval.json"), "utf-8"),
      );
      return (
        evalData.questions.find(
          (item) =>
            String(item.question).trim().toLowerCase() ===
            String(question).trim().toLowerCase(),
        ) || null
      );
    } catch {
      return null;
    }
  }

  _printRagAnswerResult(result, label = "") {
    if (!result?.ok) {
      console.log(`${label}Ошибка: ${result?.error || "неизвестно"}`);
      return;
    }

    console.log(`${label}Провайдер: ${result.provider}`);
    console.log(`${label}Модель: ${result.model}`);
    console.log(
      `${label}Латентность: total ${result.totalLatencyMs} ms | retrieve ${result.retrievalLatencyMs} ms | generate ${result.generation.latencyMs} ms`,
    );

    if (result.chunks?.length) {
      console.log(`${label}Источники:`);
      for (const chunk of result.chunks) {
        console.log(
          `${label}  • ${chunk.title}${chunk.section ? ` › ${chunk.section}` : ""} (${chunk.chunk_type}) [${(chunk.score * 100).toFixed(1)}%]`,
        );
      }
    }

    console.log(`\n${label}Ответ:\n${result.answer}\n`);
  }

  _buildLocalRagAnswerOptions() {
    if (!this.localLlmOptimizer) {
      return {};
    }
    const profile = this.localLlmOptimizer.getCurrentProfile();
    return {
      llmOptions: {
        maxTokens: profile.maxTokens,
        numPredict: profile.maxTokens,
        numCtx: profile.numCtx,
        temperature: profile.temperature,
        topP: profile.topP,
        topK: profile.topK,
      },
      answerStyle: this.localLlmOptimizer.getPromptTemplateInstruction(
        profile.promptTemplate,
      ),
    };
  }

  async handleRagLlmStatus() {
    const profiles = await this._getRagLlmProfiles();
    console.log(
      `Активный RAG LLM профиль: ${this.activeRagLlmProfile || "local"}`,
    );
    console.log(
      `LOCAL  -> ${profiles.local.getRuntimeInfo().provider} | ${profiles.local.getRuntimeInfo().model} | ${profiles.local.getRuntimeInfo().baseURL}`,
    );
    if (profiles.cloud) {
      console.log(
        `CLOUD  -> ${profiles.cloud.getRuntimeInfo().provider} | ${profiles.cloud.getRuntimeInfo().model} | ${profiles.cloud.getRuntimeInfo().baseURL}`,
      );
    } else {
      console.log("CLOUD  -> не настроен");
    }
    return { handled: true, shouldExit: false };
  }

  async handleRagOptimizeStatus() {
    if (!this.localLlmOptimizer) {
      console.log("Локальный оптимизатор не подключен.");
      return { handled: true, shouldExit: false };
    }

    const profiles = await this._getRagLlmProfiles();
    const local = profiles.local;
    const state = this.localLlmOptimizer.getState();
    const catalog = await local.getModelCatalog().catch(() => []);
    const running = await local.getRunningModels().catch(() => []);
    const modelName = state.current.model || local.getRuntimeInfo().model;
    const meta = catalog.find((item) => item.name === modelName) || null;
    const runtime =
      running.find(
        (item) => item.model === modelName || item.name === modelName,
      ) || null;

    console.log("=== Day 29: Local LLM Optimize ===");
    console.log(`Активный preset: ${state.activePreset}`);
    console.log(`Модель: ${modelName}`);
    console.log(`temperature: ${state.current.temperature}`);
    console.log(`max_tokens: ${state.current.maxTokens}`);
    console.log(`num_ctx: ${state.current.numCtx}`);
    console.log(`top_p: ${state.current.topP}`);
    console.log(`top_k: ${state.current.topK}`);
    console.log(`prompt template: ${state.current.promptTemplate}`);
    if (meta) {
      console.log(
        `quantization: ${meta.details?.quantization_level || "unknown"}`,
      );
      console.log(`parameters: ${meta.details?.parameter_size || "unknown"}`);
      console.log(
        `model context: ${meta.details?.context_length || "unknown"}`,
      );
      console.log(`model size: ${meta.size || "unknown"} bytes`);
    }
    if (runtime?.size_vram != null) {
      console.log(`runtime size_vram: ${runtime.size_vram}`);
    }
    console.log("Назначение шаблона:");
    console.log(this.localLlmOptimizer.getPromptTemplateInstruction());
    return { handled: true, shouldExit: false };
  }

  async handleRagOptimizePresets() {
    if (!this.localLlmOptimizer) {
      console.log("Локальный оптимизатор не подключен.");
      return { handled: true, shouldExit: false };
    }

    console.log("=== Presets ===");
    for (const preset of this.localLlmOptimizer.getPresets()) {
      console.log(`- ${preset.name}`);
      console.log(`  ${preset.description}`);
      console.log(
        `  temp=${preset.settings.temperature} | max_tokens=${preset.settings.maxTokens} | num_ctx=${preset.settings.numCtx} | top_p=${preset.settings.topP} | top_k=${preset.settings.topK} | template=${preset.settings.promptTemplate}`,
      );
    }
    return { handled: true, shouldExit: false };
  }

  async handleRagOptimizeUse(command) {
    const preset = command.slice("/rag optimize use ".length).trim();
    if (!preset) {
      console.log(
        "Использование: /rag optimize use baseline|fast|balanced|quality",
      );
      return { handled: true, shouldExit: false };
    }

    try {
      const profile = await this.localLlmOptimizer.usePreset(preset);
      await this._refreshRagLlmProfiles();
      console.log(`Профиль переключен: ${preset}`);
      console.log(
        `temp=${profile.temperature} | max_tokens=${profile.maxTokens} | num_ctx=${profile.numCtx} | top_p=${profile.topP} | top_k=${profile.topK} | template=${profile.promptTemplate}`,
      );
    } catch (error) {
      console.log(`Ошибка /rag optimize use: ${error.message}`);
    }
    return { handled: true, shouldExit: false };
  }

  async handleRagOptimizeSet(command) {
    const args = command.slice("/rag optimize set ".length).trim();
    const [name, value] = args.split(/\s+/, 2);
    if (!name || !value) {
      console.log(
        "Использование: /rag optimize set temperature|max_tokens|num_ctx|top_p|top_k <value>",
      );
      return { handled: true, shouldExit: false };
    }

    try {
      const profile = await this.localLlmOptimizer.setParam(name, value);
      await this._refreshRagLlmProfiles();
      console.log(`Параметр обновлен: ${name}=${value}`);
      console.log(
        `temp=${profile.temperature} | max_tokens=${profile.maxTokens} | num_ctx=${profile.numCtx} | top_p=${profile.topP} | top_k=${profile.topK} | template=${profile.promptTemplate}`,
      );
    } catch (error) {
      console.log(`Ошибка /rag optimize set: ${error.message}`);
    }
    return { handled: true, shouldExit: false };
  }

  async handleRagOptimizeTemplate(command) {
    const template = command.slice("/rag optimize template ".length).trim();
    if (!template) {
      console.log(
        "Использование: /rag optimize template default|concise|grounded|structured",
      );
      return { handled: true, shouldExit: false };
    }

    try {
      const profile = await this.localLlmOptimizer.setTemplate(template);
      await this._refreshRagLlmProfiles();
      console.log(`Шаблон ответа переключен: ${profile.promptTemplate}`);
      console.log(
        this.localLlmOptimizer.getPromptTemplateInstruction(
          profile.promptTemplate,
        ),
      );
    } catch (error) {
      console.log(`Ошибка /rag optimize template: ${error.message}`);
    }
    return { handled: true, shouldExit: false };
  }

  async handleRagOptimizeModel(command) {
    const model = command.slice("/rag optimize model ".length).trim();
    if (!model) {
      console.log("Использование: /rag optimize model <ollama-tag>");
      return { handled: true, shouldExit: false };
    }

    try {
      const profile = await this.localLlmOptimizer.setModel(model);
      await this._refreshRagLlmProfiles();
      console.log(`Локальная RAG модель: ${profile.model}`);
      console.log(
        "Подсказка: для сравнения квантования удобно переключать теги одной семьи, например q4/q8/fp16 если они установлены в Ollama.",
      );
    } catch (error) {
      console.log(`Ошибка /rag optimize model: ${error.message}`);
    }
    return { handled: true, shouldExit: false };
  }

  _printOptimizationResult(label, result) {
    console.log(label);
    console.log("─────");
    console.log(
      `model=${result.model} | temp=${result.profile.temperature} | max_tokens=${result.profile.maxTokens} | num_ctx=${result.profile.numCtx}`,
    );
    console.log(
      `template=${result.profile.promptTemplate} | quantization=${result.profileMeta?.quantization || "unknown"} | context=${result.profileMeta?.contextLength || "unknown"}`,
    );
    console.log(
      `latency=${result.totalLatencyMs} ms | tokens=${result.usageSummary.totalTokens} | quality=${result.quality ? result.quality.score.toFixed(3) : "n/a"}`,
    );
    if (result.quality) {
      console.log(
        `  overlap=${result.quality.overlap.toFixed(3)} | sourceHit=${result.quality.sourceHit.toFixed(3)} | chunkType=${result.quality.chunkTypeHit.toFixed(3)}`,
      );
    }
    console.log(`\nОтвет:\n${result.answer}\n`);
  }

  async handleRagOptimizeCompare(command) {
    const question = command.slice("/rag optimize compare ".length).trim();
    if (!question) {
      console.log("Использование: /rag optimize compare <вопрос>");
      return { handled: true, shouldExit: false };
    }
    if (!this.ragService?.isEnabled()) {
      console.log("RAG недоступен.");
      return { handled: true, shouldExit: false };
    }

    try {
      const optimization = await this._getRagOptimizationService();
      const questionSpec = await this._findRagEvalQuestionSpec(question);
      const comparison = await optimization.compareQuestion(
        question,
        questionSpec,
      );
      console.log(`\nСравнение baseline vs optimized`);
      console.log(`Вопрос: ${comparison.question}\n`);
      this._printOptimizationResult("BASELINE", comparison.baseline);
      this._printOptimizationResult("OPTIMIZED", comparison.optimized);
      console.log(
        "quality — это эвристика: overlap expected + source hit + chunk type hit.",
      );
    } catch (error) {
      console.log(`Ошибка /rag optimize compare: ${error.message}`);
    }

    return { handled: true, shouldExit: false };
  }

  async handleRagOptimizeEval() {
    if (!this.ragService?.isEnabled()) {
      console.log("RAG недоступен.");
      return { handled: true, shouldExit: false };
    }

    try {
      const { readFile } = await import("node:fs/promises");
      const { resolve } = await import("node:path");
      const evalData = JSON.parse(
        await readFile(resolve("tasks/rag-eval.json"), "utf-8"),
      );
      const optimization = await this._getRagOptimizationService();
      const summary = {
        baseline: {
          questions: 0,
          totalLatencyMs: 0,
          totalTokens: 0,
          totalQuality: 0,
          profile: optimization.optimizer.getBaselineProfile(),
        },
        optimized: {
          questions: 0,
          totalLatencyMs: 0,
          totalTokens: 0,
          totalQuality: 0,
          profile: optimization.optimizer.getCurrentProfile(),
        },
      };

      console.log("=== Day 29 Eval ===");
      for (const item of evalData.questions) {
        const comparison = await optimization.compareQuestion(
          item.question,
          item,
        );
        const baselineQuality =
          comparison.baseline.quality?.score?.toFixed(3) || "n/a";
        const optimizedQuality =
          comparison.optimized.quality?.score?.toFixed(3) || "n/a";

        for (const key of ["baseline", "optimized"]) {
          const result = comparison[key];
          summary[key].questions += 1;
          summary[key].totalLatencyMs += result.totalLatencyMs || 0;
          summary[key].totalTokens += result.usageSummary.totalTokens || 0;
          summary[key].totalQuality += result.quality?.score || 0;
        }

        console.log(`\n[${item.id}/10] ${item.question}`);
        console.log(
          `base ${comparison.baseline.totalLatencyMs} ms / q=${baselineQuality} | opt ${comparison.optimized.totalLatencyMs} ms / q=${optimizedQuality}`,
        );
        this._printOptimizationResult("BASELINE", comparison.baseline);
        this._printOptimizationResult("OPTIMIZED", comparison.optimized);
      }

      console.log("");
      console.log("=== Day 29 Summary ===");
      console.log(
        `BASELINE  | latency=${summary.baseline.questions ? Math.round(summary.baseline.totalLatencyMs / summary.baseline.questions) : 0} ms | tokens=${summary.baseline.questions ? Math.round(summary.baseline.totalTokens / summary.baseline.questions) : 0} | quality=${summary.baseline.questions ? (summary.baseline.totalQuality / summary.baseline.questions).toFixed(3) : "0.000"}`,
      );
      console.log(
        `OPTIMIZED | latency=${summary.optimized.questions ? Math.round(summary.optimized.totalLatencyMs / summary.optimized.questions) : 0} ms | tokens=${summary.optimized.questions ? Math.round(summary.optimized.totalTokens / summary.optimized.questions) : 0} | quality=${summary.optimized.questions ? (summary.optimized.totalQuality / summary.optimized.questions).toFixed(3) : "0.000"}`,
      );
      console.log("");
      console.log("Профили:");
      console.log(
        `baseline  -> temp=${summary.baseline.profile.temperature}, max_tokens=${summary.baseline.profile.maxTokens}, num_ctx=${summary.baseline.profile.numCtx}, template=${summary.baseline.profile.promptTemplate}`,
      );
      console.log(
        `optimized -> temp=${summary.optimized.profile.temperature}, max_tokens=${summary.optimized.profile.maxTokens}, num_ctx=${summary.optimized.profile.numCtx}, template=${summary.optimized.profile.promptTemplate}`,
      );
      console.log("");
      console.log(
        "quality — эвристика, не human judge. Но для Day 29 хорошо показывает тренд до/после.",
      );
    } catch (error) {
      console.log(`Ошибка /rag optimize eval: ${error.message}`);
    }

    return { handled: true, shouldExit: false };
  }

  async handleRagLlmProfile(profile) {
    const profiles = await this._getRagLlmProfiles();
    if (profile === "cloud" && !profiles.cloud) {
      console.log("Cloud LLM не настроен. Проверь CLOUD_LLM_* или DEEPSEEK_*.");
      return { handled: true, shouldExit: false };
    }
    this.activeRagLlmProfile = profile;
    const current = profiles[profile].getRuntimeInfo();
    console.log(
      `Активный RAG LLM профиль: ${profile} -> ${current.provider} / ${current.model}`,
    );
    return { handled: true, shouldExit: false };
  }

  async handleRagAnswer(command) {
    const question = command.slice("/rag answer ".length).trim();
    if (!question) {
      console.log("Использование: /rag answer <вопрос>");
      return { handled: true, shouldExit: false };
    }
    if (!this.ragService?.isEnabled()) {
      console.log("RAG недоступен.");
      return { handled: true, shouldExit: false };
    }

    try {
      const profiles = await this._getRagLlmProfiles();
      const profile = this.activeRagLlmProfile || "local";
      const llm = profiles[profile];
      const answerService = await this._getRagAnswerService();
      const result = await answerService.answer(question, llm, {
        operation: `rag-answer-${profile}`,
        ...(profile === "local" ? this._buildLocalRagAnswerOptions() : {}),
      });
      this._printRagAnswerResult(result);
    } catch (error) {
      console.log(`Ошибка /rag answer: ${error.message}`);
    }
    return { handled: true, shouldExit: false };
  }

  async handleRagCompareLlm(command) {
    const question = command.slice("/rag compare-llm ".length).trim();
    if (!question) {
      console.log("Использование: /rag compare-llm <вопрос>");
      return { handled: true, shouldExit: false };
    }
    if (!this.ragService?.isEnabled()) {
      console.log("RAG недоступен.");
      return { handled: true, shouldExit: false };
    }

    try {
      const profiles = await this._getRagLlmProfiles();
      const answerService = await this._getRagAnswerService();
      const result = await answerService.compare(
        question,
        profiles.local,
        profiles.cloud,
        {
          localOptions: this._buildLocalRagAnswerOptions(),
        },
      );

      console.log("\nLOCAL");
      console.log("─────");
      this._printRagAnswerResult(result.local);

      if (result.cloud) {
        console.log("CLOUD");
        console.log("─────");
        this._printRagAnswerResult(result.cloud);
      } else {
        console.log("CLOUD не настроен.");
      }
    } catch (error) {
      console.log(`Ошибка /rag compare-llm: ${error.message}`);
    }
    return { handled: true, shouldExit: false };
  }

  async handleRagEvalLlm() {
    if (!this.ragService?.isEnabled()) {
      console.log("RAG недоступен.");
      return { handled: true, shouldExit: false };
    }
    try {
      const { readFile } = await import("node:fs/promises");
      const { resolve } = await import("node:path");
      const evalData = JSON.parse(
        await readFile(resolve("tasks/rag-eval.json"), "utf-8"),
      );
      const profiles = await this._getRagLlmProfiles();
      const answerService = await this._getRagAnswerService();

      const summary = {
        local: { ok: 0, latency: 0 },
        cloud: { ok: 0, latency: 0 },
      };

      for (const item of evalData.questions) {
        console.log(`\n[${item.id}/10] ${item.question}`);
        const comparison = await answerService.compare(
          item.question,
          profiles.local,
          profiles.cloud,
        );

        if (comparison.local?.ok) {
          summary.local.ok += 1;
          summary.local.latency += comparison.local.totalLatencyMs;
          console.log("LOCAL");
          console.log("─────");
          this._printRagAnswerResult(comparison.local);
        } else {
          console.log(`LOCAL ERROR: ${comparison.local?.error}`);
        }

        if (comparison.cloud) {
          if (comparison.cloud.ok) {
            summary.cloud.ok += 1;
            summary.cloud.latency += comparison.cloud.totalLatencyMs;
            console.log("CLOUD");
            console.log("─────");
            this._printRagAnswerResult(comparison.cloud);
          } else {
            console.log(`CLOUD ERROR: ${comparison.cloud.error}`);
          }
        }
      }

      console.log("\nИтог:");
      console.log(
        `LOCAL success ${summary.local.ok}/10 | avg ${summary.local.ok ? Math.round(summary.local.latency / summary.local.ok) : 0} ms`,
      );
      if (profiles.cloud) {
        console.log(
          `CLOUD success ${summary.cloud.ok}/10 | avg ${summary.cloud.ok ? Math.round(summary.cloud.latency / summary.cloud.ok) : 0} ms`,
        );
      }
      console.log(
        "Качество оценивается вручную по ответам /rag compare-llm или tasks/rag-eval-llm.js.",
      );
    } catch (error) {
      console.log(`Ошибка /rag eval-llm: ${error.message}`);
    }
    return { handled: true, shouldExit: false };
  }

  async handleRagThreshold(command) {
    const val = parseFloat(command.slice("/rag threshold ".length).trim());
    if (isNaN(val) || val < 0 || val > 1) {
      console.log("Использование: /rag threshold <0..1>  (например: 0.75)");
      return { handled: true, shouldExit: false };
    }
    if (this.ragService) {
      this.ragService.threshold = val;
      console.log(`Порог отсечения установлен: ${val}`);
    }
    return { handled: true, shouldExit: false };
  }

  async handleRagRerankToggle(enabled) {
    if (this.ragService) {
      this.ragService.rerankEnabled = enabled;
      console.log(`Реранкинг ${enabled ? "включён" : "отключён"}.`);
    }
    return { handled: true, shouldExit: false };
  }

  async handleRagMode(mode) {
    if (!this.ragService) return { handled: true, shouldExit: false };
    this.ragService.pipelineMode = mode;
    const desc = {
      baseline: "только retrieve (cosine)",
      rewrite_only: "retrieve + query rewrite (если rewrite on)",
      filter: "retrieve + similarity-фильтр (+ rewrite, если rewrite on)",
      rerank:
        "retrieve + reranker (+ rewrite, если rewrite on, если rerank on)",
      full: "retrieve + фильтр + reranker (+ rewrite, если rewrite on, если rerank on)",
    };
    console.log(`Режим пайплайна: ${mode} — ${desc[mode]}`);
    return { handled: true, shouldExit: false };
  }

  async handleRagRerankMode(mode) {
    if (!this.ragService) return { handled: true, shouldExit: false };
    this.ragService.rerankMode = mode;
    this.ragService.rerankEnabled = true;
    if (mode === "bge") {
      console.log("Режим реранкинга: bge.");
      console.log(
        "Используется safe-hybrid: baseline top-1 сохраняется, остальное уточняется через BGE.",
      );
    } else if (mode === "heuristic") {
      console.log(
        "Режим реранкинга: heuristic (cosine + keyword + type boost).",
      );
    } else if (mode === "model") {
      console.log(
        "Режим model пока не реализован в текущем пайплайне. Используйте bge или heuristic.",
      );
      this.ragService.rerankMode = "bge";
    }
    return { handled: true, shouldExit: false };
  }

  async handleRagRewriteToggle(enabled) {
    if (this.ragService) {
      this.ragService.queryRewriteEnabled = enabled;
      console.log(`Query rewriting ${enabled ? "включён" : "отключён"}.`);
    }
    return { handled: true, shouldExit: false };
  }

  _printChunks(chunks) {
    for (const c of chunks) {
      const kw =
        c.keywordScore !== undefined
          ? ` kw:${(c.keywordScore * 100).toFixed(0)}%`
          : "";
      const cos =
        c.cosineScore !== undefined
          ? ` cos:${(c.cosineScore * 100).toFixed(1)}%`
          : "";
      const model =
        c.modelScore !== undefined
          ? ` llm:${(c.modelScore * 10).toFixed(0)}/10`
          : "";
      console.log(
        `  • [итог:${(c.score * 100).toFixed(1)}%${cos}${kw}${model}] ${c.title}${c.section ? ` › ${c.section}` : ""} (${c.chunk_type})`,
      );
    }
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
      console.log("LLM не передан в CommandRouter.");
      return { handled: true, shouldExit: false };
    }

    const hr = (label) => {
      console.log(`\n${"─".repeat(62)}`);
      if (label) console.log(label);
    };

    console.log(`\nВопрос: ${question}\n`);

    const SYS =
      "Ты помощник по технической документации Infinet Wireless. Отвечай ТОЛЬКО на основе предоставленного контекста. Никогда не говори что не знаешь — всегда давай ответ из контекста, даже если он неполный. Отвечай кратко — 2-4 предложения или короткий список.";

    // ── 1. RAG — baseline (только cosine, без rewrite) ───────────────────────
    hr("1. RAG baseline — cosine top-5, без rewrite и реранкинга");
    try {
      const { result } = await this.ragService.searchFull(question, {
        mode: "baseline",
        llm,
        enableRewrite: false,
        enableRerank: false,
      });
      for (const c of result) {
        console.log(
          `  [${(c.score * 100).toFixed(1)}%] ${c.title}${c.section ? ` › ${c.section}` : ""} (${c.chunk_type})`,
        );
      }
      const r = await llm.request({
        messages: [
          {
            role: "system",
            content: `${SYS}\n\nКонтекст:\n${this.ragService.buildContext(result)}`,
          },
          { role: "user", content: question },
        ],
        prompt: question,
        operation: "rag-compare-baseline",
      });
      console.log(`\n${r.text}`);
    } catch (err) {
      console.log(`Ошибка запуска: ${err.message}`);
    }

    // ── 2. RAG — full (rewrite + filter + rerank) ─────────────────────────────
    hr(
      `2. RAG full — rewrite → filter(>${this.ragService.threshold}) → heuristic rerank → top-5`,
    );
    try {
      const { result, candidates, rewrittenQuery, stats } =
        await this.ragService.searchFull(question, {
          mode: "full",
          llm,
          enableRewrite: true,
          enableRerank: true,
        });
      if (rewrittenQuery !== question)
        console.log(`  Запрос: ${rewrittenQuery}`);
      console.log(
        `  Retrieve: ${stats.retrieveN} → filter: -${stats.filteredOut} → итого: ${result.length}`,
      );
      const chunks = result.length
        ? result
        : candidates.slice(0, this.ragService.finalK);
      for (const c of chunks) {
        console.log(
          `  [${(c.score * 100).toFixed(1)}%] ${c.title}${c.section ? ` › ${c.section}` : ""} (${c.chunk_type})`,
        );
      }
      const r = await llm.request({
        messages: [
          {
            role: "system",
            content: `${SYS}\n\nКонтекст:\n${this.ragService.buildContext(chunks)}`,
          },
          { role: "user", content: question },
        ],
        prompt: question,
        operation: "rag-compare-full",
      });
      console.log(`\n${r.text}`);
    } catch (err) {
      console.log(`Ошибка: ${err.message}`);
    }

    console.log(`\n${"─".repeat(62)}\n`);
    return { handled: true, shouldExit: false };
  }

  async handleRagVs(command) {
    const question = command.slice("/rag vs ".length).trim();
    if (!question) {
      console.log("Использование: /rag vs <вопрос>");
      return { handled: true, shouldExit: false };
    }
    if (!this.ragService?.isEnabled()) {
      console.log("RAG недоступен.");
      return { handled: true, shouldExit: false };
    }
    const llm = this._llm;
    if (!llm) {
      console.log("LLM не передан в CommandRouter.");
      return { handled: true, shouldExit: false };
    }

    const SYS =
      "Ты помощник по технической документации Infinet Wireless. Отвечай кратко и по делу.";
    const hr = (label) => {
      console.log(`\n${"═".repeat(62)}`);
      console.log(label);
      console.log("═".repeat(62));
    };

    console.log(`\nВопрос: ${question}`);

    // ── БЕЗ RAG ──────────────────────────────────────────────────────────────
    hr("БЕЗ RAG");
    try {
      const r = await llm.request({
        messages: [
          { role: "system", content: SYS },
          { role: "user", content: question },
        ],
        prompt: question,
        operation: "rag-vs-no-rag",
      });
      console.log(r.text);
    } catch (err) {
      console.log(`Ошибка: ${err.message}`);
    }

    // ── С RAG ─────────────────────────────────────────────────────────────────
    hr("С RAG");
    try {
      const chunks = await this.ragService.search(question);
      console.log(`Источники (${chunks.length}):`);
      for (const c of chunks) {
        console.log(
          `  • ${c.title}${c.section ? ` › ${c.section}` : ""} (${c.chunk_type})`,
        );
      }
      console.log("");

      const context = this.ragService.buildContext(chunks);
      const r = await llm.request({
        messages: [
          {
            role: "system",
            content: `${SYS}\n\nРелевантные фрагменты документации:\n${context}`,
          },
          { role: "user", content: question },
        ],
        prompt: question,
        operation: "rag-vs-with-rag",
      });
      console.log(r.text);
    } catch (err) {
      console.log(`Ошибка: ${err.message}`);
    }

    console.log("");
    return { handled: true, shouldExit: false };
  }

  _printCiteResult(result) {
    if (!result.ok) {
      console.log(`Ошибка: ${result.error}`);
      return;
    }

    if (result.lowConfidence) {
      console.log("⚠  Низкая релевантность — модель ответит 'не знаю'");
    }

    if (result.rewrittenQuery) {
      console.log(`Запрос: ${result.rewrittenQuery}`);
    }

    console.log(`\nОтвет:\n${result.answer}`);

    if (result.quotes?.length) {
      console.log("\nЦитаты:");
      for (const q of result.quotes) {
        console.log(`  « ${q.slice(0, 200)}${q.length > 200 ? "…" : ""} »`);
      }
    } else {
      console.log(
        "\nЦитаты: отсутствуют" +
          (result.parseError ? " (ошибка парсинга JSON)" : ""),
      );
    }

    const docsToShow = result.sources?.length
      ? result.sources
      : (result.allDocSources ?? []);
    if (docsToShow.length) {
      const label = result.sources?.length
        ? "Источники"
        : "Использованные документы";
      console.log(`\n${label}:`);
      for (const s of docsToShow) {
        const link = s.path ? `file://${s.path}` : "";
        console.log(`  • ${s.title ?? s}`);
        if (link) console.log(`    ${link}`);
      }
    } else {
      console.log("\nИсточники: не указаны");
    }
  }

  async handleRagCite(command) {
    const question = command.slice("/rag cite ".length).trim();
    if (!question) {
      console.log("Использование: /rag cite <вопрос>");
      return { handled: true, shouldExit: false };
    }
    if (!this.ragService?.isEnabled()) {
      console.log("RAG недоступен.");
      return { handled: true, shouldExit: false };
    }
    const llm = this._llm;
    if (!llm) {
      console.log("LLM не передан в CommandRouter.");
      return { handled: true, shouldExit: false };
    }

    console.log(`\nВопрос: ${question}\n`);
    const result = await this.ragService.searchWithCitations(question, llm);
    this._printCiteResult(result);
    console.log("");
    return { handled: true, shouldExit: false };
  }

  async handleRagEvalCite() {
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
    let evalData;
    try {
      evalData = JSON.parse(
        await readFile(resolve("tasks/rag-eval.json"), "utf-8"),
      );
    } catch {
      console.log("Не удалось загрузить tasks/rag-eval.json");
      return { handled: true, shouldExit: false };
    }

    console.log(`\n${"═".repeat(62)}`);
    console.log("  RAG Eval Day 24 — источники и цитаты");
    console.log(`${"═".repeat(62)}\n`);

    let withAnswer = 0,
      withSources = 0,
      withQuotes = 0,
      lowConf = 0;

    for (const q of evalData.questions) {
      console.log(`[${q.id}/10] ${q.question}`);
      const result = await this.ragService.searchWithCitations(
        q.question,
        llm,
        { topK: evalData.topK },
      );
      this._printCiteResult(result);

      // Статистика
      if (result.answer && result.answer.length > 10) withAnswer++;
      if (result.sources?.length) withSources++;
      if (result.quotes?.length) withQuotes++;
      if (result.lowConfidence) lowConf++;

      console.log(`\n${"═".repeat(62)}\n`);
    }

    const n = evalData.questions.length;
    console.log("Итого:");
    console.log(`  Ответ присутствует:    ${withAnswer}/${n}`);
    console.log(`  Источники указаны:     ${withSources}/${n}`);
    console.log(`  Цитаты есть:           ${withQuotes}/${n}`);
    console.log(`  Низкая релевантность:  ${lowConf}/${n}`);

    return { handled: true, shouldExit: false };
  }

  async handleRagEvalVs() {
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
    let evalData;
    try {
      evalData = JSON.parse(
        await readFile(resolve("tasks/rag-eval.json"), "utf-8"),
      );
    } catch {
      console.log("Не удалось загрузить tasks/rag-eval.json");
      return { handled: true, shouldExit: false };
    }

    const SYS =
      "Ты помощник по технической документации Infinet Wireless. Отвечай кратко и по делу.";

    console.log(`\n${"═".repeat(62)}`);
    console.log("  RAG Eval — сравнение без RAG / с RAG (10 вопросов)");
    console.log(`${"═".repeat(62)}\n`);

    for (const q of evalData.questions) {
      console.log(`${"═".repeat(62)}`);
      console.log(`[${q.id}/10] ${q.question}`);

      // БЕЗ RAG
      console.log(`\n${"─".repeat(30)} БЕЗ RAG ${"─".repeat(23)}`);
      try {
        const r = await llm.request({
          messages: [
            { role: "system", content: SYS },
            { role: "user", content: q.question },
          ],
          prompt: q.question,
          operation: "rag-eval-vs-no-rag",
        });
        console.log(r.text);
      } catch (err) {
        console.log(`Ошибка: ${err.message}`);
      }

      // С RAG
      console.log(`\n${"─".repeat(31)} С RAG ${"─".repeat(25)}`);
      try {
        const chunks = await this.ragService.search(q.question, llm);
        for (const c of chunks) {
          console.log(
            `  [${(c.score * 100).toFixed(1)}%] ${c.chunk_id} | ${c.title}${c.section ? ` › ${c.section}` : ""} (${c.chunk_type})`,
          );
        }
        const context = this.ragService.buildContext(chunks);
        const r = await llm.request({
          messages: [
            {
              role: "system",
              content: `${SYS}\n\nРелевантные фрагменты документации:\n${context}`,
            },
            { role: "user", content: q.question },
          ],
          prompt: q.question,
          operation: "rag-eval-vs-with-rag",
        });
        console.log(r.text);
      } catch (err) {
        console.log(`Ошибка: ${err.message}`);
      }

      console.log("");
    }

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
        const { rewrittenQuery, raw, filtered, reranked } =
          await this.ragService.searchFull(q.question, {
            topK: evalData.topK,
            llm,
          });

        if (rewrittenQuery !== q.question) {
          console.log(`Запрос переписан: ${rewrittenQuery}`);
        }
        console.log(
          `Поиск: ${raw.length} raw → ${filtered.length} после порога → ${reranked.length} после реранкинга`,
        );

        for (const c of reranked) {
          const kw =
            c.keywordScore !== undefined
              ? ` kw:${(c.keywordScore * 100).toFixed(0)}%`
              : "";
          const cos =
            c.cosineScore !== undefined
              ? ` cos:${(c.cosineScore * 100).toFixed(1)}%`
              : "";
          console.log(
            `  [${(c.score * 100).toFixed(1)}%${cos}${kw}] ${c.title}${c.section ? ` › ${c.section}` : ""} (${c.chunk_type})`,
          );
        }

        const context = this.ragService.buildContext(reranked);
        const resultRag = await llm.request({
          messages: [
            {
              role: "system",
              content: `Ты помощник по технической документации Infinet Wireless. Используй предоставленный контекст как основной источник, отвечай кратко.\n\nКонтекст:\n${context}`,
            },
            { role: "user", content: q.question },
          ],
          prompt: q.question,
          operation: "rag-eval",
        });

        console.log(`\nОтвет:\n${resultRag.text}`);
      } catch (err) {
        console.log(`Ошибка: ${err.message}`);
      }
      console.log(`\n${"═".repeat(62)}\n`);
    }

    return { handled: true, shouldExit: false };
  }

  async handleRagChat() {
    console.log("\nДень 25 — Мини-чат с RAG + памятью задачи");
    console.log("Запустите отдельным процессом:");
    console.log("\n  node tasks/rag-chat.js\n");
    console.log("Команды внутри чата: /state  /history  /clear  /exit");
    return { handled: true, shouldExit: false };
  }

  async handleRagEvalModes(modeArg = "all") {
    if (!this.ragService?.initialized) {
      console.log("RAG не инициализирован.");
      return { handled: true, shouldExit: false };
    }

    const { PIPELINE_MODES } = await import("./rag-service.js");

    const modes = modeArg === "all" ? PIPELINE_MODES : [modeArg];
    if (!PIPELINE_MODES.includes(modes[0])) {
      console.log(`Неизвестный режим: ${modes[0]}`);
      console.log(`Доступные: all, ${PIPELINE_MODES.join(", ")}`);
      return { handled: true, shouldExit: false };
    }

    const { readFile } = await import("node:fs/promises");
    const { resolve } = await import("node:path");
    let evalData;
    try {
      evalData = JSON.parse(
        await readFile(resolve("tasks/rag-eval.json"), "utf-8"),
      );
    } catch {
      console.log("Не удалось загрузить tasks/rag-eval.json");
      return { handled: true, shouldExit: false };
    }

    const questions = evalData.questions;
    const llm = this._llm;
    const rag = this.ragService;
    const K = rag.finalK;
    const hr = (ch = "─", n = 68) => ch.repeat(n);

    function findHitPos(result, expectedSources) {
      for (let i = 0; i < result.length; i++) {
        const title = (result[i].title || "").toLowerCase();
        for (const src of expectedSources) {
          if (title.includes(src.toLowerCase())) return i + 1;
        }
      }
      return null;
    }

    const allResults = [];

    for (const mode of modes) {
      console.log(`\n${hr("═")}`);
      console.log(`Режим: ${mode.toUpperCase()}`);
      console.log(hr());

      let totalLatency = 0;
      const rows = [];

      for (const q of questions) {
        const t0 = Date.now();
        const { result, stats } = await rag.searchFull(q.question, {
          mode,
          llm,
          enableRewrite: mode !== "baseline",
          enableRerank: mode === "rerank" || mode === "full",
        });
        const latency = Date.now() - t0;
        totalLatency += latency;

        const pos = findHitPos(result, q.expected_sources);
        rows.push({
          id: q.id,
          question: q.question,
          hitPos: pos,
          hit: pos !== null,
          latency,
          stats,
        });

        const posStr = pos ? `pos:${pos}` : "miss";
        const bge = stats?.bgeUsed ? ` bge:${stats.latency?.bgeMs}мс` : "";
        console.log(
          `  [${q.id}] ${posStr.padEnd(6)} ${latency}мс${bge}  ${q.question.slice(0, 55)}`,
        );
      }

      const hits = rows.filter((r) => r.hit).length;
      const positions = rows.filter((r) => r.hitPos).map((r) => r.hitPos);
      const meanPos = positions.length
        ? (positions.reduce((a, b) => a + b, 0) / positions.length).toFixed(1)
        : "—";
      const hitRate = ((hits / questions.length) * 100).toFixed(0);
      const avgLatency = Math.round(totalLatency / questions.length);

      console.log(hr());
      console.log(
        `Hit@${K}: ${hits}/${questions.length} (${hitRate}%)  Средняя позиция: ${meanPos}  Латентность: ${avgLatency} мс`,
      );
      allResults.push({ mode, hits, hitRate, meanPos, avgLatency });
    }

    if (allResults.length > 1) {
      console.log(`\n${hr("═")}`);
      console.log("СВОДНАЯ ТАБЛИЦА");
      console.log(hr("═"));
      console.log(
        `${"Режим".padEnd(14)} ${"Hit@K".padStart(6)} ${"Позиция".padStart(8)} ${"Латентность".padStart(12)}`,
      );
      console.log(hr());
      for (const r of allResults) {
        console.log(
          `${r.mode.padEnd(14)} ${(r.hitRate + "%").padStart(6)} ${String(r.meanPos).padStart(8)} ${(r.avgLatency + " мс").padStart(12)}`,
        );
      }
      console.log(hr());
      const best = allResults.reduce((a, b) =>
        parseInt(a.hitRate) >= parseInt(b.hitRate) ? a : b,
      );
      const fastest = allResults.reduce((a, b) =>
        a.avgLatency <= b.avgLatency ? a : b,
      );
      console.log(`\nЛучший hit rate:  ${best.mode} (${best.hitRate}%)`);
      console.log(
        `Самый быстрый:    ${fastest.mode} (${fastest.avgLatency} мс)`,
      );
    }

    return { handled: true, shouldExit: false };
  }

  async handleExit() {
    return { handled: true, shouldExit: true };
  }
}
