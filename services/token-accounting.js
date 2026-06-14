import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";

const DEFAULT_MESSAGE_OVERHEAD_TOKENS = 4;

export class TokenAccountingService {
  constructor({
    usagePath,
    model,
    pricing,
    estimatedContextLimitTokens,
    contextLimitTokens,
  }) {
    this.usagePath = usagePath;
    this.model = model;
    this.pricing = pricing;
    this.estimatedContextLimitTokens =
      estimatedContextLimitTokens || contextLimitTokens;
    this.records = [];
  }

  async load() {
    try {
      const rawUsage = await readFile(this.usagePath, "utf8");
      const records = JSON.parse(rawUsage);
      this.records = Array.isArray(records) ? records : [];
    } catch (error) {
      if (error.code !== "ENOENT") {
        console.warn(`Статистика токенов не загружена: ${error.message}`);
      }

      this.records = [];
      await this.save();
    }
  }

  inspectRequest({
    prompt,
    systemPrompt,
    historyMessages,
    rawHistoryMessages,
    fileContextMessage,
    messages,
  }) {
    const currentRequestTokens = this.estimateTextTokens(prompt);
    const currentRequestMessageTokens = prompt
      ? this.estimateMessageTokens({
          role: "user",
          content: prompt,
        })
      : 0;
    const systemPromptTokens = this.estimateMessageTokens({
      role: "system",
      content: systemPrompt,
    });
    const historyTokens = this.estimateMessagesTokens(historyMessages);
    const rawHistoryTokens = rawHistoryMessages
      ? this.estimateMessagesTokens(rawHistoryMessages)
      : historyTokens + currentRequestMessageTokens;
    const fileContextTokens = fileContextMessage
      ? this.estimateMessageTokens(fileContextMessage)
      : 0;
    const estimatedInputTokens = this.estimateMessagesTokens(messages);

    return {
      currentRequestTokens,
      currentRequestMessageTokens,
      historyTokens,
      rawHistoryTokens,
      compressionSavedTokens: Math.max(
        rawHistoryTokens - historyTokens - currentRequestMessageTokens,
        0,
      ),
      fileContextTokens,
      systemPromptTokens,
      estimatedInputTokens,
      contextLimitTokens: this.estimatedContextLimitTokens,
      estimatedTokensBeforeOverflow: Math.max(
        this.estimatedContextLimitTokens - estimatedInputTokens,
        0,
      ),
      isLikelyOverflow: estimatedInputTokens > this.estimatedContextLimitTokens,
    };
  }

  async recordSuccess({ model, prompt, responseText, usage, preflight }) {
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

    const record = {
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      model,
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
        systemPromptTokens,
      },
      cost: {
        ...cost,
        currentRequestRub: this.distributeInputCost({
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

  async recordFailure({ model, prompt, preflight, error }) {
    const record = {
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      model,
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
        summary.totalCostRub += record.cost?.totalRub || 0;
        summary.currentRequestCostRub += record.cost?.currentRequestRub || 0;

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
        totalCostRub: 0,
        currentRequestCostRub: 0,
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
    await mkdir(dirname(this.usagePath), { recursive: true });
    await writeFile(
      this.usagePath,
      `${JSON.stringify(this.records, null, 2)}\n`,
      "utf8",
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
    const inputRub =
      (billableInputTokens / 1_000_000) * pricing.inputRubPerMillion;
    const cachedInputRub =
      (cachedInputTokens / 1_000_000) * pricing.cachedInputRubPerMillion;
    const outputRub = (outputTokens / 1_000_000) * pricing.outputRubPerMillion;

    return {
      model,
      pricingFound: true,
      inputRub,
      cachedInputRub,
      outputRub,
      totalRub: inputRub + cachedInputRub + outputRub,
    };
  }

  emptyCost(model) {
    return {
      model,
      pricingFound: false,
      inputRub: 0,
      cachedInputRub: 0,
      outputRub: 0,
      totalRub: 0,
    };
  }

  estimateMessagesTokens(messages) {
    return messages.reduce((total, message) => {
      return total + this.estimateMessageTokens(message);
    }, 0);
  }

  estimateMessageTokens(message) {
    return (
      DEFAULT_MESSAGE_OVERHEAD_TOKENS +
      this.estimateTextTokens(message.role) +
      this.estimateTextTokens(message.content)
    );
  }

  estimateTextTokens(text = "") {
    const normalized = String(text).trim();

    if (!normalized) {
      return 0;
    }

    const words = normalized.match(/[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) || [];
    const cyrillicChars =
      normalized.match(/\p{Script=Cyrillic}/gu)?.length || 0;
    const asciiChars = normalized.match(/[\x00-\x7F]/g)?.length || 0;
    const otherChars = normalized.length - cyrillicChars - asciiChars;
    const charEstimate = cyrillicChars / 2.7 + asciiChars / 4 + otherChars / 2;

    return Math.max(1, Math.ceil((words.length + charEstimate) / 2));
  }

  distributeActualInputTokens({ actualInputTokens, preflight, part }) {
    if (!actualInputTokens || !preflight.estimatedInputTokens) {
      return 0;
    }

    const parts = {
      current: preflight.currentRequestTokens,
      history: preflight.historyTokens,
      files: preflight.fileContextTokens || 0,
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

    const inputCost = (cost.inputRub || 0) + (cost.cachedInputRub || 0);
    return (inputCost * partTokens) / inputTokens;
  }

  preview(text) {
    const normalized = String(text).replace(/\s+/g, " ").trim();
    return normalized.length > 80
      ? `${normalized.slice(0, 77).trim()}...`
      : normalized;
  }
}
