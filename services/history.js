export class HistoryService {
  constructor() {
    this.messages = [];
  }

  async load() {
    this.messages = [];
  }

  addUser(content) {
    this.addMessage("user", content);
  }

  addAssistant(content) {
    this.addMessage("assistant", content);
  }

  addMessage(role, content) {
    this.messages.push({
      role,
      content,
    });
  }

  getMessages() {
    return [...this.messages];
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

  async save() {}

  async clear() {
    this.messages = [];
  }
}
