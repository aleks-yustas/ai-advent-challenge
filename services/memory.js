import { JsonStore } from "./json-store.js";
import {
  buildMemoryContextMessage,
  buildMemoryContextMessages,
  createDefaultMemoryState,
  getMemoryStats,
  hasMemoryState,
  normalizeMemoryAnalysis,
  normalizeMemoryState,
  sanitizeString,
  TASK_STATUSES,
} from "./memory-normalizer.js";
import {
  buildMemoryAnalysisMessages,
  buildMemoryRequestParts,
} from "./memory/memory-request-builder.js";
import { collectDialogueMessages } from "./memory/memory-source-messages.js";

export class MemoryService {
  constructor({
    memoryPath,
    analysisPrompt,
    llm,
    storage = {},
    payloadFormat = "json",
  }) {
    this.store = new JsonStore({
      filePath: memoryPath,
      defaultValue: createDefaultMemoryState,
      format: storage.format,
      pretty: storage.pretty,
    });
    this.analysisPrompt = analysisPrompt;
    this.llm = llm;
    this.payloadFormat = payloadFormat;
    this.state = createDefaultMemoryState();
  }

  async load() {
    this.state = await this.store.load({
      warningLabel: "Память",
      normalize: normalizeMemoryState,
    });
  }

  async save() {
    await this.store.save(this.state);
  }

  getState() {
    return JSON.parse(JSON.stringify(this.state));
  }

  getStats() {
    return getMemoryStats(this.state);
  }

  getContextMessage() {
    return buildMemoryContextMessage(this.state);
  }

  getContextMessages() {
    return buildMemoryContextMessages(this.state);
  }

  getProjectPolicy() {
    return JSON.parse(
      JSON.stringify(this.state.longTermMemory.projectPolicy || {}),
    );
  }

  getTasks() {
    return [...this.state.workingMemory.agentTasks];
  }

  getTask(identifier) {
    const key = sanitizeString(identifier).toLowerCase();

    if (!key) {
      return null;
    }

    return (
      this.state.workingMemory.agentTasks.find((task) => {
        return (
          task.id.toLowerCase() === key || task.title.toLowerCase() === key
        );
      }) || null
    );
  }

  getCurrentTask() {
    const currentTask = sanitizeString(this.state.workingMemory.currentTask);

    if (currentTask) {
      return this.getTask(currentTask);
    }

    return (
      this.state.workingMemory.agentTasks.find((task) => {
        return !["выполнена", "отменена", "заблокирована"].includes(task.status);
      }) || null
    );
  }

  getWorkflowState() {
    return {
      ...this.state.workingMemory.workflow,
    };
  }

  hasContext() {
    return hasMemoryState(this.state);
  }

  hasMemory() {
    return this.hasContext();
  }

  async updateFromExchange({ userPrompt, assistantResponse }) {
    const requestMessages = buildMemoryAnalysisMessages({
      analysisPrompt: this.analysisPrompt,
      payloadFormat: this.payloadFormat,
      state: this.state,
      mode: "exchange",
      userPrompt,
      assistantResponse,
    });
    const analysis = await this.llm.requestJson({
      messages: requestMessages,
      prompt: `memory exchange: ${userPrompt}`,
      operation: "memory-exchange",
      options: {
        temperature: 0.1,
        topP: 1,
        topK: 20,
      },
      normalize: normalizeMemoryAnalysis,
      requestParts: buildMemoryRequestParts(requestMessages, "memory-exchange"),
    });

    this.applyAnalysis(analysis.data);
    this.state.updatedAt = new Date().toISOString();
    await this.save();

    return analysis.data;
  }

  async updateFromUserMessage({ userPrompt }) {
    const requestMessages = buildMemoryAnalysisMessages({
      analysisPrompt: this.analysisPrompt,
      payloadFormat: this.payloadFormat,
      state: this.state,
      mode: "user-message",
      userPrompt,
    });
    const analysis = await this.llm.requestJson({
      messages: requestMessages,
      prompt: `memory user message: ${userPrompt}`,
      operation: "memory-user-message",
      options: {
        temperature: 0.1,
        topP: 1,
        topK: 20,
      },
      normalize: normalizeMemoryAnalysis,
      requestParts: buildMemoryRequestParts(
        requestMessages,
        "memory-user-message",
      ),
    });

    this.applyAnalysis(analysis.data);
    this.state.updatedAt = new Date().toISOString();
    await this.save();

    return analysis.data;
  }

  async compressHistory(messages) {
    const sourceMessages = collectDialogueMessages(messages);

    const requestMessages = buildMemoryAnalysisMessages({
      analysisPrompt: this.analysisPrompt,
      payloadFormat: this.payloadFormat,
      state: this.state,
      mode: "history-compression",
      history: sourceMessages,
    });
    const analysis = await this.llm.requestJson({
      messages: requestMessages,
      prompt: "/compress-history",
      operation: "history-compression",
      options: {
        temperature: 0.1,
        topP: 1,
        topK: 20,
      },
      normalize: normalizeMemoryAnalysis,
      requestParts: buildMemoryRequestParts(
        requestMessages,
        "history-compression",
      ),
    });

    this.applyAnalysis(analysis.data);
    this.state.updatedAt = new Date().toISOString();
    await this.save();

    return {
      analysis: analysis.data,
      processedMessages: sourceMessages.length,
      requestMessages,
      responseText: analysis.text,
      usage: analysis.usage,
      accountingRecord: analysis.accountingRecord,
    };
  }

  async adaptMemory(messages) {
    const sourceMessages = collectDialogueMessages(messages);

    const requestMessages = buildMemoryAnalysisMessages({
      analysisPrompt: this.analysisPrompt,
      payloadFormat: this.payloadFormat,
      state: this.state,
      mode: "memory-adaptation",
      history: sourceMessages,
    });
    const analysis = await this.llm.requestJson({
      messages: requestMessages,
      prompt: "/memory adapt",
      operation: "memory-adaptation",
      options: {
        temperature: 0.1,
        topP: 1,
        topK: 20,
      },
      normalize: normalizeMemoryAnalysis,
      requestParts: buildMemoryRequestParts(
        requestMessages,
        "memory-adaptation",
      ),
    });

    this.applyAnalysis(analysis.data);
    this.state.updatedAt = new Date().toISOString();
    await this.save();

    return {
      analysis: analysis.data,
      processedMessages: sourceMessages.length,
      requestMessages,
      responseText: analysis.text,
      usage: analysis.usage,
      accountingRecord: analysis.accountingRecord,
    };
  }

  applyAnalysis(analysis) {
    this.state.workingMemory.currentStage = analysis.workingMemory.currentStage;
    this.state.workingMemory.taskSummary = analysis.workingMemory.taskSummary;
    this.state.workingMemory.currentTask = analysis.workingMemory.currentTask;
    this.state.workingMemory.taskStatus = analysis.workingMemory.taskStatus;
    this.state.workingMemory.usedTools = analysis.workingMemory.usedTools;
    this.state.workingMemory.agentTasks = analysis.workingMemory.agentTasks;
    this.state.workingMemory.constraints = analysis.workingMemory.constraints;
    this.state.workingMemory.openQuestions =
      analysis.workingMemory.openQuestions;
    this.state.workingMemory.artifacts = analysis.workingMemory.artifacts;
    if (analysis.workingMemory.workflow?.activeTaskId) {
      this.state.workingMemory.workflow = analysis.workingMemory.workflow;
    }

    if (analysis.longTermMemory.memoryDocument) {
      this.state.longTermMemory.memoryDocument =
        analysis.longTermMemory.memoryDocument;
    }

    this.state.longTermMemory.projectPolicy =
      analysis.longTermMemory.projectPolicy ||
      createDefaultMemoryState().longTermMemory.projectPolicy;
  }

  async rejectTaskByPolicy(identifier, violation) {
    const normalizedId = sanitizeString(identifier).toLowerCase();

    if (!normalizedId) {
      throw new Error("Не указан идентификатор задачи.");
    }

    let removedTask = null;
    const reason = sanitizeString(
      violation?.message ||
        violation?.rule?.violationMessage ||
        violation?.rule?.summary ||
        "Задача нарушает правила проекта.",
    );

    this.state.workingMemory.agentTasks = this.state.workingMemory.agentTasks.filter(
      (task) => {
        if (
          task.id.toLowerCase() === normalizedId ||
          task.title.toLowerCase() === normalizedId
        ) {
          removedTask = {
            ...task,
            status: "отменена",
            result: reason,
            updatedAt: new Date().toISOString(),
          };
          return false;
        }

        return true;
      },
    );

    if (!removedTask) {
      throw new Error("Задача не найдена.");
    }

    this.state.workingMemory.currentTask = "";
    this.state.workingMemory.taskStatus = "";
    this.state.workingMemory.taskSummary = reason;
    this.state.workingMemory.openQuestions = [];
    this.state.workingMemory.workflow =
      createDefaultMemoryState().workingMemory.workflow;
    this.state.updatedAt = new Date().toISOString();
    await this.save();

    return removedTask;
  }

  async updateTaskStatus(identifier, status) {
    const normalizedId = sanitizeString(identifier).toLowerCase();
    const normalizedStatus = sanitizeString(status);

    if (!normalizedId) {
      throw new Error("Не указан идентификатор задачи.");
    }

    if (!TASK_STATUSES.includes(normalizedStatus)) {
      throw new Error(
        `Недопустимый статус. Разрешены: ${TASK_STATUSES.join(", ")}.`,
      );
    }

    let updatedTask = null;

    this.state.workingMemory.agentTasks = this.state.workingMemory.agentTasks.map(
      (task) => {
        if (
          task.id.toLowerCase() !== normalizedId &&
          task.title.toLowerCase() !== normalizedId
        ) {
          return task;
        }

        updatedTask = {
          ...task,
          status: normalizedStatus,
          updatedAt: new Date().toISOString(),
        };

        return updatedTask;
      },
    );

    if (!updatedTask) {
      throw new Error("Задача не найдена.");
    }

    if (
      this.state.workingMemory.currentTask &&
      this.state.workingMemory.currentTask.toLowerCase() ===
        updatedTask.title.toLowerCase()
    ) {
      this.state.workingMemory.taskStatus = updatedTask.status;
    }

    this.state.updatedAt = new Date().toISOString();
    await this.save();

    return updatedTask;
  }

  async updateTask(identifier, updater) {
    const normalizedId = sanitizeString(identifier).toLowerCase();

    if (!normalizedId) {
      throw new Error("Не указан идентификатор задачи.");
    }

    let updatedTask = null;

    this.state.workingMemory.agentTasks = this.state.workingMemory.agentTasks.map(
      (task) => {
        if (
          task.id.toLowerCase() !== normalizedId &&
          task.title.toLowerCase() !== normalizedId
        ) {
          return task;
        }

        updatedTask = updater({
          ...task,
        });

        return updatedTask;
      },
    );

    if (!updatedTask) {
      throw new Error("Задача не найдена.");
    }

    this.state.updatedAt = new Date().toISOString();
    await this.save();
    return updatedTask;
  }

  async updateTaskResult(identifier, result) {
    const normalizedId = sanitizeString(identifier).toLowerCase();
    const normalizedResult = sanitizeString(result);

    if (!normalizedId) {
      throw new Error("Не указан идентификатор задачи.");
    }

    let updatedTask = null;

    this.state.workingMemory.agentTasks = this.state.workingMemory.agentTasks.map(
      (task) => {
        if (
          task.id.toLowerCase() !== normalizedId &&
          task.title.toLowerCase() !== normalizedId
        ) {
          return task;
        }

        updatedTask = {
          ...task,
          result: normalizedResult,
          updatedAt: new Date().toISOString(),
        };

        return updatedTask;
      },
    );

    if (!updatedTask) {
      throw new Error("Задача не найдена.");
    }

    this.state.updatedAt = new Date().toISOString();
    await this.save();

    return updatedTask;
  }

  async setWorkflowState(nextWorkflow) {
    this.state.workingMemory.workflow = {
      ...this.state.workingMemory.workflow,
      ...nextWorkflow,
    };
    this.state.updatedAt = new Date().toISOString();
    await this.save();
    return this.getWorkflowState();
  }

  async clearWorkflowState() {
    const defaults = createDefaultMemoryState().workingMemory.workflow;
    this.state.workingMemory.workflow = defaults;
    this.state.updatedAt = new Date().toISOString();
    await this.save();
    return this.getWorkflowState();
  }

  async setWorkingSnapshot({
    currentStage,
    taskSummary,
    currentTask,
    taskStatus,
    usedTools,
    constraints,
    openQuestions,
    artifacts,
  }) {
    if (currentStage !== undefined) {
      this.state.workingMemory.currentStage = currentStage;
    }

    if (taskSummary !== undefined) {
      this.state.workingMemory.taskSummary = taskSummary;
    }

    if (currentTask !== undefined) {
      this.state.workingMemory.currentTask = currentTask;
    }

    if (taskStatus !== undefined) {
      this.state.workingMemory.taskStatus = taskStatus;
    }

    if (usedTools !== undefined) {
      this.state.workingMemory.usedTools = usedTools;
    }

    if (constraints !== undefined) {
      this.state.workingMemory.constraints = constraints;
    }

    if (openQuestions !== undefined) {
      this.state.workingMemory.openQuestions = openQuestions;
    }

    if (artifacts !== undefined) {
      this.state.workingMemory.artifacts = artifacts;
    }

    this.state.updatedAt = new Date().toISOString();
    await this.save();
  }

  async clearWorkingMemory() {
    this.state.workingMemory = createDefaultMemoryState().workingMemory;
    this.state.updatedAt = new Date().toISOString();
    await this.save();
  }

  async clearAll() {
    this.state = createDefaultMemoryState();
    this.state.updatedAt = new Date().toISOString();
    await this.save();
  }
}
