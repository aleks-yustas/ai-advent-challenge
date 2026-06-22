import {
  printAgents,
  printCompressionUsage,
  printCurrentAgent,
  printCurrentTask,
  printFiles,
  printHelp,
  printHistory,
  printInfo,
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
      ["/memory adapt", () => this.handleAdaptMemory()],
      ["/memory clear-working", () => this.handleClearWorkingMemory()],
      ["/memory clear-all", () => this.handleClearAllMemory()],
      ["/tasks", () => this.handleTasks()],
      ["/tasks open", () => this.handleOpenTasks()],
      ["/tasks done", () => this.handleDoneTasks()],
      ["/task current", () => this.handleCurrentTask()],
      ["/compress-history", () => this.handleCompressHistory()],
      ["/files", () => this.handleFiles()],
      ["/clear-files", () => this.handleClearFiles()],
      ["/clear-usage", () => this.handleClearUsage()],
      ["/clear", () => this.handleClear()],
      ["/exit", () => this.handleExit()],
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
      const result = await this.taskWorkflow.approveCurrentStage();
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

  async handleAdaptMemory() {
    const messages = this.history.getMessages();

    if (messages.length === 0 && !this.memory.hasMemory()) {
      console.log("Нет данных для адаптации памяти.");
      return { handled: true, shouldExit: false };
    }

    try {
      const result = await this.memory.adaptMemory(messages);
      console.log(
        `Память переадаптирована по новым правилам. Обработано сообщений: ${result.processedMessages}.`,
      );
      printOperationUsage(result.accountingRecord, "Адаптация памяти");
    } catch (error) {
      console.error(`Ошибка адаптации памяти: ${error.message}`);
    }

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

  async handleExit() {
    return { handled: true, shouldExit: true };
  }
}
