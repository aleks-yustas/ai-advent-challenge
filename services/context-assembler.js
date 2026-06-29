import { collectContextMessages } from "./context-provider.js";

export const DEFAULT_RECENT_MESSAGES_LIMIT = 5;

export class ContextAssembler {
  constructor({
    agentRegistry,
    history,
    contextProviders = [],
    recentMessagesLimit = DEFAULT_RECENT_MESSAGES_LIMIT,
  }) {
    this.agentRegistry = agentRegistry;
    this.history = history;
    this.contextProviders = contextProviders;
    this.recentMessagesLimit = recentMessagesLimit;
  }

  getRecentHistoryMessages() {
    return this.history.getMessages().slice(-this.recentMessagesLimit);
  }

  assemble(options = {}) {
    const includeTaskContext = options.includeTaskContext !== false;
    const recentMessagesLimit =
      Number(options.recentMessagesLimit) > 0
        ? Number(options.recentMessagesLimit)
        : this.recentMessagesLimit;
    const activeAgent = this.agentRegistry.getActiveAgent();
    const historyMessages = this.history.getMessages().slice(-recentMessagesLimit);
    const contextMessages = collectContextMessages(this.contextProviders, {
      includeTaskContext,
      contextProfile: options.contextProfile || "task",
      includeFiles: options.includeFiles !== false,
      hasWeatherContext: options.hasWeatherContext || false,
    });
    const parts = [
      {
        key: "system-prompt",
        label: "Agent system prompt",
        category: "system_prompt",
        role: "system",
        content: activeAgent.systemPrompt,
      },
      ...contextMessages.map((message, index) => ({
        key: `context-${index + 1}`,
        label: this.getContextLabel(message, index),
        category: this.getContextCategory(message),
        role: message.role,
        content: message.content,
      })),
      ...historyMessages.map((message, index) => {
        const rendered = this.renderHistoryMessage(message);

        return {
          key: `history-${index + 1}`,
          label: `Recent ${message.role} message ${index + 1}`,
          category: "history",
          role: rendered.role,
          content: rendered.content,
        };
      }),
    ];
    const memoryContextMessages = contextMessages.filter((message) => {
      return message.role === "system";
    });
    const fileContextMessage =
      contextMessages.find((message) => message.role === "user") || null;
    const messages = parts.map((part) => ({
      role: part.role,
      content: part.content,
    }));

    return {
      messages,
      systemPrompt: activeAgent.systemPrompt,
      historyMessages,
      fileContextMessage,
      memoryContextMessage:
        memoryContextMessages.length > 0
          ? {
              role: "system",
              content: memoryContextMessages
                .map((message) => message.content)
                .join("\n\n"),
            }
          : null,
      memoryContextMessages,
      strategyLabel: includeTaskContext
        ? `Sticky Facts + последние ${recentMessagesLimit} сообщений`
        : `Project Memory + Constraints + последние ${recentMessagesLimit} сообщений`,
      recentMessagesLimit,
      activeAgent,
      parts,
    };
  }

  getContextLabel(message, index) {
    if (message.role === "user") {
      return "Attached files context";
    }

    const firstLine = String(message.content).split("\n")[0].trim();

    if (/Project memory/i.test(firstLine)) {
      return "Project memory";
    }

    if (/Open agent tasks/i.test(firstLine)) {
      return "Open tasks";
    }

    if (/Global constraints/i.test(firstLine)) {
      return "Global constraints";
    }

    if (/Current working state/i.test(firstLine)) {
      return "Working state";
    }

    return `Context block ${index + 1}`;
  }

  getContextCategory(message) {
    if (message.role === "user") {
      return "file_context";
    }

    const firstLine = String(message.content).split("\n")[0].trim();

    if (/Project memory/i.test(firstLine)) {
      return "project_memory";
    }

    if (/Open agent tasks/i.test(firstLine)) {
      return "open_tasks";
    }

    if (/Global constraints/i.test(firstLine)) {
      return "global_constraints";
    }

    if (/Current working state/i.test(firstLine)) {
      return "working_memory";
    }

    return "memory_context";
  }

  renderHistoryMessage(message) {
    if (message.role === "assistant" && message.agentName) {
      return {
        role: "assistant",
        content: `[${message.agentName}] ${message.content}`,
      };
    }

    return {
      role: message.role,
      content: message.content,
    };
  }
}
