import { randomUUID } from "node:crypto";
import { JsonStore } from "./json-store.js";

export class TokenAccountingService {
  constructor({
    usagePath,
    model,
    pricing,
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
    this.records = [];
  }

  async load() {
    this.records = await this.store.load({
      warningLabel: "Статистика токенов",
      normalize: (records) => (Array.isArray(records) ? records : []),
    });
  }

  async save() {
    await this.store.save(this.records);
  }

  async clear() {
    this.records = [];
    await this.save();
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
        summary.totalCostUsd += record.cost?.totalUsd || 0;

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
        totalCostUsd: 0,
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

  async recordSuccess({ model, prompt, usage, agent }) {
    const normalizedUsage = this.normalizeUsage(usage);
    const cost = this.calculateCost({
      model,
      inputTokens: normalizedUsage.inputTokens,
      outputTokens: normalizedUsage.outputTokens,
      cachedInputTokens: normalizedUsage.cachedInputTokens,
    });

    const record = {
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      model,
      agentId: agent?.id || null,
      agentName: agent?.name || null,
      status: "success",
      promptPreview: this.preview(prompt),
      usage: {
        source: normalizedUsage.hasActualUsage ? "api" : "missing",
        inputTokens: normalizedUsage.inputTokens,
        outputTokens: normalizedUsage.outputTokens,
        totalTokens: normalizedUsage.totalTokens,
        cachedInputTokens: normalizedUsage.cachedInputTokens,
      },
      cost,
    };

    this.records.push(record);
    await this.save();
    return record;
  }

  async recordFailure({ model, prompt, error, agent }) {
    const record = {
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      model,
      agentId: agent?.id || null,
      agentName: agent?.name || null,
      status: "failure",
      promptPreview: this.preview(prompt),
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

  preview(text) {
    const normalized = String(text).replace(/\s+/g, " ").trim();
    return normalized.length > 80
      ? `${normalized.slice(0, 77).trim()}...`
      : normalized;
  }
}
