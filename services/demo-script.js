import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

export class DemoScriptService {
  constructor({ cwd }) {
    this.cwd = cwd;
    this.filePath = null;
    this.messages = [];
    this.cursor = 0;
  }

  async load(filePath) {
    const resolvedPath = resolve(this.cwd, filePath);
    const content = await readFile(resolvedPath, "utf8");
    const messages = this.parseMessages(content);

    if (messages.length === 0) {
      throw new Error("Файл не содержит демо-сообщений.");
    }

    this.filePath = resolvedPath;
    this.messages = messages;
    this.cursor = 0;

    return this.getStats();
  }

  next() {
    if (!this.isLoaded()) {
      throw new Error("Демо-файл не загружен. Используйте /demo load <path>.");
    }

    if (!this.hasNext()) {
      throw new Error("Демо-сообщения закончились.");
    }

    const index = this.cursor;
    const message = this.messages[index];
    this.cursor += 1;

    return {
      index: index + 1,
      total: this.messages.length,
      message,
    };
  }

  reset() {
    this.cursor = 0;
  }

  clear() {
    this.filePath = null;
    this.messages = [];
    this.cursor = 0;
  }

  isLoaded() {
    return this.messages.length > 0;
  }

  hasNext() {
    return this.cursor < this.messages.length;
  }

  getStats() {
    return {
      filePath: this.filePath,
      total: this.messages.length,
      sent: this.cursor,
      remaining: Math.max(this.messages.length - this.cursor, 0),
      nextIndex: this.hasNext() ? this.cursor + 1 : null,
    };
  }

  parseMessages(content) {
    const normalized = String(content).replace(/\r\n/g, "\n").trim();

    if (!normalized) {
      return [];
    }

    const blocks = normalized
      .split(/\n\s*\n/g)
      .map((message) => message.trim())
      .filter(Boolean);

    if (blocks.length > 1) {
      return blocks;
    }

    return normalized
      .split("\n")
      .map((message) => message.trim())
      .filter((message) => message && !message.startsWith("#"));
  }
}
