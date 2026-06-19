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

export class MemoryService {
  constructor({ memoryPath, analysisPrompt, llm, storage = {} }) {
    this.store = new JsonStore({
      filePath: memoryPath,
      defaultValue: createDefaultMemoryState,
      format: storage.format,
      pretty: storage.pretty,
    });
    this.analysisPrompt = analysisPrompt;
    this.llm = llm;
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
        return !["выполнена", "отменена"].includes(task.status);
      }) || null
    );
  }

  hasContext() {
    return hasMemoryState(this.state);
  }

  hasMemory() {
    return this.hasContext();
  }

  async updateFromExchange({ userPrompt, assistantResponse }) {
    const requestMessages = this.buildAnalysisMessages({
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
      requestParts: this.buildRequestParts(requestMessages, "memory-exchange"),
    });

    this.applyAnalysis(analysis.data);
    this.state.updatedAt = new Date().toISOString();
    await this.save();

    return analysis.data;
  }

  async updateFromUserMessage({ userPrompt }) {
    const requestMessages = this.buildAnalysisMessages({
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
      requestParts: this.buildRequestParts(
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
    const sourceMessages = Array.isArray(messages)
      ? messages
          .filter((message) => {
            return (
              message &&
              ["user", "assistant"].includes(message.role) &&
              typeof message.content === "string"
            );
          })
          .map((message) => ({
            role: message.role,
            content: message.content,
          }))
      : [];

    const requestMessages = this.buildAnalysisMessages({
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
      requestParts: this.buildRequestParts(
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
      preflight: analysis.preflight,
      accountingRecord: analysis.accountingRecord,
    };
  }

  async adaptMemory(messages) {
    const sourceMessages = Array.isArray(messages)
      ? messages
          .filter((message) => {
            return (
              message &&
              ["user", "assistant"].includes(message.role) &&
              typeof message.content === "string"
            );
          })
          .map((message) => ({
            role: message.role,
            content: message.content,
          }))
      : [];

    const requestMessages = this.buildAnalysisMessages({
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
      requestParts: this.buildRequestParts(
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
      preflight: analysis.preflight,
      accountingRecord: analysis.accountingRecord,
    };
  }

  async migrateStructure(messages) {
    const sourceMessages = Array.isArray(messages)
      ? messages
          .filter((message) => {
            return (
              message &&
              ["user", "assistant"].includes(message.role) &&
              typeof message.content === "string"
            );
          })
          .map((message) => ({
            role: message.role,
            content: message.content,
          }))
      : [];

    const requestMessages = this.buildAnalysisMessages({
      mode: "memory-structure-migration",
      history: sourceMessages,
    });
    const analysis = await this.llm.requestJson({
      messages: requestMessages,
      prompt: "/memory migrate-structure",
      operation: "memory-structure-migration",
      options: {
        temperature: 0.1,
        topP: 1,
        topK: 20,
      },
      normalize: normalizeMemoryAnalysis,
      requestParts: this.buildRequestParts(
        requestMessages,
        "memory-structure-migration",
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
      preflight: analysis.preflight,
      accountingRecord: analysis.accountingRecord,
    };
  }

  buildAnalysisMessages({
    mode,
    userPrompt,
    assistantResponse = "",
    history = [],
  }) {
    return [
      {
        role: "system",
        content: this.analysisPrompt,
      },
      {
        role: "user",
        content: JSON.stringify(
          {
            mode,
            currentMemory: this.state,
            history:
              [
                "history-compression",
                "memory-adaptation",
                "memory-structure-migration",
              ].includes(mode)
                ? history
                : undefined,
            exchange:
              mode === "user-message"
                ? {
                    user: userPrompt,
                    assistant: "",
                    note: "assistant response is not available yet; update only facts already known from the user message and existing memory",
                  }
                : [
                      "history-compression",
                      "memory-adaptation",
                      "memory-structure-migration",
                    ].includes(mode)
                  ? undefined
                : {
                    user: userPrompt,
                    assistant: assistantResponse,
                  },
          },
          null,
          2,
        ),
      },
    ];
  }

  buildRequestParts(messages, labelPrefix) {
    return messages.map((message, index) => ({
      key: `${labelPrefix}-${index + 1}`,
      label:
        message.role === "system"
          ? `${labelPrefix} system prompt`
          : `${labelPrefix} payload`,
      category: message.role === "system" ? "system_prompt" : "memory_payload",
      role: message.role,
      content: message.content,
    }));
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

    if (analysis.longTermMemory.memoryDocument) {
      this.state.longTermMemory.memoryDocument =
        analysis.longTermMemory.memoryDocument;
    }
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
