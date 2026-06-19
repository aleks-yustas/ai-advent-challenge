import { randomUUID } from "node:crypto";
import { JsonStore } from "./json-store.js";

export class TokenAccountingService {
  constructor({
    usagePath,
    model,
    pricing,
    contextLimitTokens,
    tokenizer,
    storage = {},
  }) {
    this.store = new JsonStore({
      filePath: usagePath,
      defaultValue: [],
      format: storage.format,
      pretty: storage.pretty,
    });
    this.model = model;
    this.pricing = pricing;
    this.contextLimitTokens = contextLimitTokens;
    this.tokenizer = tokenizer;
    this.records = [];
  }

  async load() {
    this.records = await this.store.load({
      warningLabel: "Статистика токенов",
      normalize: (records) => (Array.isArray(records) ? records : []),
    });
  }

  inspectRequest({
    prompt,
    systemPrompt,
    historyMessages,
    fileContextMessage,
    memoryContextMessage,
    messages,
    parts = [],
  }) {
    const currentRequestTokens = this.estimateTextTokens(prompt);
    const partMap = this.summarizeParts(parts);
    const systemPromptTokens =
      partMap.systemPromptTokens ||
      this.estimateMessageTokens({
        role: "system",
        content: systemPrompt,
      });
    const historyTokens =
      partMap.historyTokens || this.estimateMessagesTokens(historyMessages);
    const fileContextTokens =
      partMap.fileContextTokens ||
      (fileContextMessage ? this.estimateMessageTokens(fileContextMessage) : 0);
    const memoryContextTokens =
      partMap.memoryContextTokens ||
      (memoryContextMessage
        ? this.estimateMessageTokens(memoryContextMessage)
        : 0);
    const estimatedInputTokens = this.estimateMessagesTokens(messages, {
      addGenerationPrompt: true,
    });

    return {
      currentRequestTokens,
      historyTokens,
      fileContextTokens,
      memoryContextTokens,
      systemPromptTokens,
      estimatedInputTokens,
      contextLimitTokens: this.contextLimitTokens,
      estimatedTokensBeforeOverflow: Math.max(
        this.contextLimitTokens - estimatedInputTokens,
        0,
      ),
      isLikelyOverflow: estimatedInputTokens > this.contextLimitTokens,
    };
  }

  inspectMessages({
    prompt = "",
    messages = [],
    parts = {},
  }) {
    const estimatedInputTokens = this.estimateMessagesTokens(messages, {
      addGenerationPrompt: true,
    });

    return {
      currentRequestTokens: parts.currentRequestTokens ?? this.estimateTextTokens(prompt),
      historyTokens: parts.historyTokens ?? 0,
      fileContextTokens: parts.fileContextTokens ?? 0,
      memoryContextTokens: parts.memoryContextTokens ?? 0,
      systemPromptTokens: parts.systemPromptTokens ?? 0,
      estimatedInputTokens,
      contextLimitTokens: this.contextLimitTokens,
      estimatedTokensBeforeOverflow: Math.max(
        this.contextLimitTokens - estimatedInputTokens,
        0,
      ),
      isLikelyOverflow: estimatedInputTokens > this.contextLimitTokens,
    };
  }

  async recordSuccess({ model, prompt, responseText, usage, preflight, agent }) {
    const normalizedUsage = this.normalizeUsage(usage);
    const responseEstimate = this.estimateTextTokens(responseText);
    const outputTokens = normalizedUsage.outputTokens || responseEstimate;
    const inputTokens =
      normalizedUsage.inputTokens || preflight.estimatedInputTokens;
    const totalTokens =
      normalizedUsage.totalTokens || inputTokens + outputTokens;
    const cachedInputTokens = normalizedUsage.cachedInputTokens || 0;
    const cost = this.calculateCost({
      model,
      inputTokens,
      outputTokens,
      cachedInputTokens,
    });
    const currentRequestTokens = this.distributeActualInputTokens({
      actualInputTokens: inputTokens,
      preflight,
      part: "current",
    });
    const historyTokens = this.distributeActualInputTokens({
      actualInputTokens: inputTokens,
      preflight,
      part: "history",
    });
    const fileContextTokens = this.distributeActualInputTokens({
      actualInputTokens: inputTokens,
      preflight,
      part: "files",
    });
    const systemPromptTokens = this.distributeActualInputTokens({
      actualInputTokens: inputTokens,
      preflight,
      part: "system",
    });
    const memoryContextTokens = this.distributeActualInputTokens({
      actualInputTokens: inputTokens,
      preflight,
      part: "memory",
    });

    const record = {
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      model,
      agentId: agent?.id || null,
      agentName: agent?.name || null,
      status: "success",
      promptPreview: this.preview(prompt),
      preflight,
      usage: {
        source: normalizedUsage.hasActualUsage ? "api" : "estimate",
        inputTokens,
        outputTokens,
        totalTokens,
        cachedInputTokens,
        currentRequestTokens,
        historyTokens,
        fileContextTokens,
        memoryContextTokens,
        systemPromptTokens,
      },
      cost: {
        ...cost,
        currentRequestUsd: this.distributeInputCost({
          cost,
          inputTokens,
          partTokens: currentRequestTokens,
        }),
      },
    };

    this.records.push(record);
    await this.save();
    return record;
  }

  async recordFailure({ model, prompt, preflight, error, agent }) {
    const record = {
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      model,
      agentId: agent?.id || null,
      agentName: agent?.name || null,
      status: "failure",
      promptPreview: this.preview(prompt),
      preflight,
      error: {
        name: error.name,
        message: error.message,
        status: error.status || error.code || null,
      },
      cost: this.emptyCost(model),
    };

    this.records.push(record);
    await this.save();
    return record;
  }

  getSummary() {
    return this.records.reduce(
      (summary, record) => {
        summary.requests += 1;

        if (record.status === "success") {
          summary.successfulRequests += 1;
        } else {
          summary.failedRequests += 1;
        }

        summary.inputTokens += record.usage?.inputTokens || 0;
        summary.outputTokens += record.usage?.outputTokens || 0;
        summary.totalTokens += record.usage?.totalTokens || 0;
        summary.cachedInputTokens += record.usage?.cachedInputTokens || 0;
        summary.currentRequestTokens += record.usage?.currentRequestTokens || 0;
        summary.totalCostUsd += record.cost?.totalUsd || 0;
        summary.currentRequestCostUsd += record.cost?.currentRequestUsd || 0;

        return summary;
      },
      {
        requests: 0,
        successfulRequests: 0,
        failedRequests: 0,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        cachedInputTokens: 0,
        currentRequestTokens: 0,
        totalCostUsd: 0,
        currentRequestCostUsd: 0,
      },
    );
  }

  getRecords() {
    return [...this.records];
  }

  getLastRecord() {
    return this.records.at(-1) || null;
  }

  getPricingFor(model = this.model) {
    return this.pricing[model] || null;
  }

  async save() {
    await this.store.save(this.records);
  }

  summarizeParts(parts = []) {
    return (parts || []).reduce(
      (summary, part) => {
        const tokens = this.estimateMessageTokens({
          role: part.role,
          content: part.content,
        });

        if (part.category === "system_prompt") {
          summary.systemPromptTokens += tokens;
        } else if (part.category === "history") {
          summary.historyTokens += tokens;
        } else if (part.category === "file_context") {
          summary.fileContextTokens += tokens;
        } else if (
          [
            "memory_context",
            "project_memory",
            "open_tasks",
            "global_constraints",
            "working_memory",
          ].includes(part.category)
        ) {
          summary.memoryContextTokens += tokens;
        }

        return summary;
      },
      {
        systemPromptTokens: 0,
        historyTokens: 0,
        fileContextTokens: 0,
        memoryContextTokens: 0,
      },
    );
  }

  async clear() {
    this.records = [];
    await this.save();
  }

  normalizeUsage(usage) {
    if (!usage) {
      return {
        hasActualUsage: false,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        cachedInputTokens: 0,
      };
    }

    const inputTokens = usage.input_tokens || usage.prompt_tokens || 0;
    const outputTokens = usage.output_tokens || usage.completion_tokens || 0;
    const totalTokens = usage.total_tokens || inputTokens + outputTokens;
    const cachedInputTokens =
      usage.prompt_cache_hit_tokens ||
      usage.input_tokens_details?.cached_tokens ||
      usage.prompt_tokens_details?.cached_tokens ||
      0;

    return {
      hasActualUsage: true,
      inputTokens,
      outputTokens,
      totalTokens,
      cachedInputTokens,
    };
  }

  calculateCost({ model, inputTokens, outputTokens, cachedInputTokens = 0 }) {
    const pricing = this.getPricingFor(model);

    if (!pricing) {
      return this.emptyCost(model);
    }

    const billableInputTokens = Math.max(inputTokens - cachedInputTokens, 0);
    const inputUsd =
      (billableInputTokens / 1_000_000) * pricing.inputUsdPerMillion;
    const cachedInputUsd =
      (cachedInputTokens / 1_000_000) * pricing.cachedInputUsdPerMillion;
    const outputUsd = (outputTokens / 1_000_000) * pricing.outputUsdPerMillion;

    return {
      model,
      pricingFound: true,
      inputUsd,
      cachedInputUsd,
      outputUsd,
      totalUsd: inputUsd + cachedInputUsd + outputUsd,
    };
  }

  emptyCost(model) {
    return {
      model,
      pricingFound: false,
      inputUsd: 0,
      cachedInputUsd: 0,
      outputUsd: 0,
      totalUsd: 0,
    };
  }

  estimateMessagesTokens(messages, { addGenerationPrompt = false } = {}) {
    if (this.tokenizer) {
      return this.tokenizer.countMessages(messages, {
        addGenerationPrompt,
      });
    }

    return messages.reduce((total, message) => {
      return total + this.estimateMessageTokens(message);
    }, 0);
  }

  estimateMessageTokens(message) {
    if (this.tokenizer) {
      return this.tokenizer.countMessage(message);
    }

    return (
      this.estimateTextTokens(message.role) +
      this.estimateTextTokens(message.content)
    );
  }

  estimateTextTokens(text = "") {
    if (this.tokenizer) {
      return this.tokenizer.count(text);
    }

    const normalized = String(text).trim();

    if (!normalized) {
      return 0;
    }

    const words = normalized.match(/[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) || [];
    return Math.max(1, Math.ceil(words.length / 0.75));
  }

  distributeActualInputTokens({ actualInputTokens, preflight, part }) {
    if (!actualInputTokens || !preflight.estimatedInputTokens) {
      return 0;
    }

    const parts = {
      current: preflight.currentRequestTokens,
      history: preflight.historyTokens,
      files: preflight.fileContextTokens || 0,
      memory: preflight.memoryContextTokens || 0,
      system: preflight.systemPromptTokens,
    };

    return Math.round(
      (actualInputTokens * parts[part]) / preflight.estimatedInputTokens,
    );
  }

  distributeInputCost({ cost, inputTokens, partTokens }) {
    if (!inputTokens || !partTokens) {
      return 0;
    }

    const inputCost = (cost.inputUsd || 0) + (cost.cachedInputUsd || 0);
    return (inputCost * partTokens) / inputTokens;
  }

  preview(text) {
    const normalized = String(text).replace(/\s+/g, " ").trim();
    return normalized.length > 80
      ? `${normalized.slice(0, 77).trim()}...`
      : normalized;
  }
}
