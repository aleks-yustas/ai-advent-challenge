import { randomUUID } from "node:crypto";
import { JsonStore } from "./json-store.js";

function preview(text, maxChars = 800) {
  const value = String(text || "").replace(/\s+/g, " ").trim();
  return value.length > maxChars ? `${value.slice(0, maxChars)}...` : value;
}

export class RequestLogger {
  constructor({
    filePath,
    tokenAccounting,
    storage = {},
    maxPreviewChars = 1200,
  }) {
    this.store = new JsonStore({
      filePath,
      defaultValue: [],
      format: storage.format,
      pretty: storage.pretty,
    });
    this.tokenAccounting = tokenAccounting;
    this.maxPreviewChars = maxPreviewChars;
    this.records = [];
  }

  async load() {
    this.records = await this.store.load({
      warningLabel: "Лог запросов",
      normalize: (records) => (Array.isArray(records) ? records : []),
    });
  }

  getRecords() {
    return [...this.records];
  }

  getLastRecord() {
    return this.records.at(-1) || null;
  }

  async clear() {
    this.records = [];
    await this.store.save(this.records);
  }

  buildParts(parts = []) {
    return (parts || []).map((part) => ({
      key: part.key,
      label: part.label,
      category: part.category,
      role: part.role,
      tokens: this.tokenAccounting.estimateMessageTokens({
        role: part.role,
        content: part.content,
      }),
      chars: String(part.content || "").length,
      preview: preview(part.content, this.maxPreviewChars),
    }));
  }

  async log({
    operation,
    prompt,
    model,
    agent,
    messages,
    parts = [],
    preflight,
    options,
    status,
    usage = null,
    error = null,
    durationMs = 0,
  }) {
    const messageCount = Array.isArray(messages) ? messages.length : 0;
    const record = {
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      operation,
      status,
      model,
      agentId: agent?.id || null,
      agentName: agent?.name || null,
      promptPreview: preview(prompt, 400),
      durationMs,
      preflight,
      options: options
        ? {
            model: options.model,
            temperature: options.temperature,
            topP: options.topP,
            topK: options.topK,
            maxTokens: options.maxTokens,
            reasoningEffort: options.reasoningEffort,
          }
        : null,
      messageCount,
      parts: this.buildParts(parts),
      usage: usage
        ? {
            promptTokens: usage.prompt_tokens || usage.input_tokens || 0,
            completionTokens:
              usage.completion_tokens || usage.output_tokens || 0,
            totalTokens: usage.total_tokens || 0,
          }
        : null,
      error: error
        ? {
            name: error.name,
            message: error.message,
            status: error.status || error.code || null,
          }
        : null,
    };

    this.records.push(record);
    await this.store.save(this.records);
    return record;
  }
}
