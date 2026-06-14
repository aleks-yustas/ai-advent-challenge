import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const SUMMARY_SYSTEM_PROMPT = `
Ты обновляешь единый summary истории диалога для будущего AI-агента.
Сохраняй факты, имена, цели пользователя, решения, команды, ошибки и важные предпочтения.
Объединяй старый summary и новый блок сообщений в один актуальный summary.
Не добавляй новых фактов.
Пиши кратко, но так, чтобы агент мог продолжить диалог без полной истории.
`.trim();

export class CompressionService {
  constructor({ statePath, config, llm, tokenAccounting }) {
    this.statePath = statePath;
    this.config = config;
    this.llm = llm;
    this.tokenAccounting = tokenAccounting;
    this.state = {
      enabled: false,
      summarizedMessageCount: 0,
      summary: null,
      summaryVersion: 0,
    };
  }

  async load() {
    try {
      const rawState = await readFile(this.statePath, "utf8");
      const state = JSON.parse(rawState);

      this.state = {
        enabled: Boolean(state.enabled),
        summarizedMessageCount: Number(state.summarizedMessageCount) || 0,
        summary: this.normalizeSummary(state),
        summaryVersion: Number(state.summaryVersion) || 0,
      };
    } catch (error) {
      if (error.code !== "ENOENT") {
        console.warn(`Сжатие истории не загружено: ${error.message}`);
      }

      await this.save();
    }
  }

  async save() {
    await mkdir(dirname(this.statePath), { recursive: true });
    await writeFile(
      this.statePath,
      `${JSON.stringify(this.state, null, 2)}\n`,
      "utf8",
    );
  }

  isEnabled() {
    return this.state.enabled;
  }

  async setEnabled(enabled) {
    this.state.enabled = enabled;
    await this.save();
  }

  async reset({ keepEnabled = true } = {}) {
    this.state = {
      enabled: keepEnabled ? this.state.enabled : false,
      summarizedMessageCount: 0,
      summary: null,
      summaryVersion: 0,
    };
    await this.save();
  }

  async ensureCompressed(historyMessages) {
    if (!this.isEnabled()) {
      return;
    }

    this.reconcileWithHistory(historyMessages);

    while (this.hasCompressibleChunk(historyMessages)) {
      const start = this.state.summarizedMessageCount;
      const end = start + this.config.chunkSize;
      const chunk = historyMessages.slice(start, end);
      const summary = await this.updateSummary(chunk, start, end);

      this.state.summary = summary;
      this.state.summaryVersion += 1;
      this.state.summarizedMessageCount = end;
      await this.save();
    }
  }

  getContextMessages(historyMessages) {
    if (!this.isEnabled()) {
      return historyMessages;
    }

    this.reconcileWithHistory(historyMessages);

    const summaryMessage = this.getSummaryMessage();
    const recentMessages = historyMessages.slice(
      this.state.summarizedMessageCount,
    );

    return summaryMessage
      ? [summaryMessage, ...recentMessages]
      : recentMessages;
  }

  getSummaryMessage() {
    if (!this.state.summary) {
      return null;
    }

    return {
      role: "user",
      content: [
        "Сжатая история предыдущего диалога. Используй ее как память вместо старых полных сообщений.",
        "",
        this.state.summary.content,
      ].join("\n"),
    };
  }

  getStats(historyMessages) {
    this.reconcileWithHistory(historyMessages);

    const rawHistoryTokens =
      this.tokenAccounting.estimateMessagesTokens(historyMessages);
    const contextMessages = this.getContextMessages(historyMessages);
    const compressedHistoryTokens =
      this.tokenAccounting.estimateMessagesTokens(contextMessages);
    const summaryMessage = this.getSummaryMessage();
    const summaryTokens = summaryMessage
      ? this.tokenAccounting.estimateMessageTokens(summaryMessage)
      : 0;

    return {
      enabled: this.isEnabled(),
      recentMessages: this.config.recentMessages,
      chunkSize: this.config.chunkSize,
      totalMessages: historyMessages.length,
      summarizedMessageCount: this.state.summarizedMessageCount,
      summaryVersion: this.state.summaryVersion,
      hasSummary: Boolean(this.state.summary),
      rawHistoryTokens,
      compressedHistoryTokens,
      summaryTokens,
      savedTokens: Math.max(rawHistoryTokens - compressedHistoryTokens, 0),
    };
  }

  reconcileWithHistory(historyMessages) {
    if (this.state.summarizedMessageCount <= historyMessages.length) {
      return;
    }

    this.state.summarizedMessageCount = 0;
    this.state.summary = null;
    this.state.summaryVersion = 0;
  }

  hasCompressibleChunk(historyMessages) {
    const unsummarizedMessages =
      historyMessages.length -
      this.state.summarizedMessageCount -
      this.config.recentMessages;

    return unsummarizedMessages >= this.config.chunkSize;
  }

  async updateSummary(chunk, start, end) {
    const oldSummary = this.state.summary?.content || "Summary пока пуст.";
    const payload = [
      "Текущий общий summary:",
      oldSummary,
      "",
      `Новый блок сообщений ${start + 1}-${end}:`,
      this.formatChunk(chunk, start),
    ].join("\n");

    const messages = [
      {
        role: "system",
        content: SUMMARY_SYSTEM_PROMPT,
      },
      {
        role: "user",
        content: payload,
      },
    ];

    const result = await this.llm.generate(messages);
    const preflight = this.tokenAccounting.inspectRequest({
      prompt: payload,
      systemPrompt: SUMMARY_SYSTEM_PROMPT,
      historyMessages: [],
      rawHistoryMessages: chunk,
      fileContextMessage: null,
      messages,
    });

    await this.tokenAccounting.recordSuccess({
      model: this.llm.model,
      prompt: `summary update ${start + 1}-${end}`,
      responseText: result.text,
      usage: result.usage,
      preflight,
    });

    return {
      range: {
        start: 0,
        end,
      },
      updatedAt: new Date().toISOString(),
      sourceMessageCount: end,
      lastChunkMessageCount: chunk.length,
      lastChunkTokens: this.tokenAccounting.estimateMessagesTokens(chunk),
      summaryTokens: this.tokenAccounting.estimateTextTokens(result.text),
      content: result.text,
    };
  }

  formatChunk(chunk, start) {
    return chunk
      .map((message, index) => {
        return `[${start + index + 1}] ${message.role.toUpperCase()}\n${message.content}`;
      })
      .join("\n\n");
  }

  normalizeSummary(state) {
    if (state.summary && typeof state.summary.content === "string") {
      return state.summary;
    }

    if (Array.isArray(state.summaries) && state.summaries.length > 0) {
      const lastSummary = state.summaries.at(-1);

      return {
        range: {
          start: 0,
          end:
            Number(state.summarizedMessageCount) || lastSummary.range?.end || 0,
        },
        updatedAt: new Date().toISOString(),
        sourceMessageCount: Number(state.summarizedMessageCount) || 0,
        migratedFromBlocks: state.summaries.length,
        summaryTokens: state.summaries.reduce((total, summary) => {
          return total + (summary.summaryTokens || 0);
        }, 0),
        content: state.summaries
          .map((summary, index) => {
            return `Блок ${index + 1}: ${summary.content}`;
          })
          .join("\n"),
      };
    }

    return null;
  }
}
