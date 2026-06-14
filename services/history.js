import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export class HistoryService {
  constructor(historyPath) {
    this.historyPath = historyPath;
    this.messages = [];
  }

  async load() {
    try {
      const rawHistory = await readFile(this.historyPath, "utf8");
      const messages = JSON.parse(rawHistory);

      if (!Array.isArray(messages)) {
        throw new Error("History file must contain an array");
      }

      this.messages = messages.filter((message) => {
        return (
          message &&
          ["user", "assistant"].includes(message.role) &&
          typeof message.content === "string"
        );
      });
    } catch (error) {
      if (error.code !== "ENOENT") {
        console.warn(`История не загружена: ${error.message}`);
      }

      this.messages = [];
      await this.save();
    }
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

  async save() {
    await mkdir(dirname(this.historyPath), { recursive: true });
    await writeFile(
      this.historyPath,
      `${JSON.stringify(this.messages, null, 2)}\n`,
      "utf8",
    );
  }

  async clear() {
    this.messages = [];
    await this.save();
  }
}
