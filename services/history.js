import { JsonStore } from "./json-store.js";

export class HistoryService {
  constructor(historyPath, storage = {}) {
    this.store = new JsonStore({
      filePath: historyPath,
      defaultValue: [],
      format: storage.format,
      pretty: storage.pretty,
    });
    this.messages = [];
  }

  async load() {
    this.messages = await this.store.load({
      warningLabel: "История",
      normalize: (messages) => {
      if (!Array.isArray(messages)) {
        throw new Error("History file must contain an array");
      }

      return messages.filter((message) => {
        return (
          message &&
          ["user", "assistant"].includes(message.role) &&
          typeof message.content === "string"
        );
      }).map((message) => {
        return {
          role: message.role,
          content: message.content,
          agentId:
            typeof message.agentId === "string" ? message.agentId : null,
          agentName:
            typeof message.agentName === "string" ? message.agentName : null,
        };
      });
      },
    });
  }

  addUser(content) {
    this.addMessage("user", content);
  }

  addAssistant(content, metadata = {}) {
    this.addMessage("assistant", content, metadata);
  }

  addMessage(role, content, metadata = {}) {
    this.messages.push({
      role,
      content,
      agentId: metadata.agentId || null,
      agentName: metadata.agentName || null,
    });
  }

  getMessages() {
    return [...this.messages];
  }

  async keepLast(count) {
    const normalizedCount = Math.max(0, Number(count) || 0);
    this.messages = this.messages.slice(-normalizedCount);
    await this.save();
  }

  getStats() {
    return this.messages.reduce(
      (stats, message) => {
        stats.total += 1;

        if (message.role === "user") {
          stats.user += 1;
        }

        if (message.role === "assistant") {
          stats.assistant += 1;
        }

        return stats;
      },
      {
        total: 0,
        user: 0,
        assistant: 0,
      },
    );
  }

  async save() {
    await this.store.save(this.messages);
  }

  async clear() {
    this.messages = [];
    await this.save();
  }
}
