import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const SUMMARY_SYSTEM_PROMPT = `
Ты обновляешь единый summary истории диалога для будущего AI-агента.
Объединяй старый summary и новый блок сообщений в один актуальный summary.
Не добавляй новых фактов.
Сжимай очень агрессивно: итоговый summary должен быть не длиннее 4-5 коротких предложений.
Оставляй только самые важные факты, финальные решения, запреты и числовые ограничения.
Без списков, заголовков, markdown-таблиц и подробных объяснений.
Если детали конфликтуют, сохраняй только последнее актуальное решение.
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

  getSummarySystemPrompt() {
    return SUMMARY_SYSTEM_PROMPT;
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
      return {
        updated: false,
        updates: [],
        summary: this.state.summary,
      };
    }

    this.reconcileWithHistory(historyMessages);
    const updates = [];

    while (this.hasCompressibleMessages(historyMessages)) {
      const start = this.state.summarizedMessageCount;
      const end = Math.max(
        historyMessages.length - this.config.recentMessages,
        start,
      );
      const chunk = historyMessages.slice(start, end);
      const summary = await this.updateSummary(chunk, start, end);

      this.state.summary = summary;
      this.state.summaryVersion += 1;
      this.state.summarizedMessageCount = end;
      await this.save();

      updates.push({
        summaryVersion: this.state.summaryVersion,
        summarizedMessageCount: this.state.summarizedMessageCount,
        range: summary.range,
        lastChunkMessageCount: summary.lastChunkMessageCount,
        summary,
      });
    }

    return {
      updated: updates.length > 0,
      updates,
      summary: this.state.summary,
    };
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
      totalMessages: historyMessages.length,
      summarizedMessageCount: this.state.summarizedMessageCount,
      rawRecentMessageCount: Math.max(
        historyMessages.length - this.state.summarizedMessageCount,
        0,
      ),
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

  hasCompressibleMessages(historyMessages) {
    const unsummarizedMessages =
      historyMessages.length -
      this.state.summarizedMessageCount -
      this.config.recentMessages;

    return unsummarizedMessages > 0;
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

    const result = await this.llm.generate([
      {
        role: "system",
        content: SUMMARY_SYSTEM_PROMPT,
      },
      {
        role: "user",
        content: payload,
      },
    ]);

    const compressedSummary = this.compactSummaryText(result.text);

    return {
      range: {
        start: 0,
        end,
      },
      updatedAt: new Date().toISOString(),
      sourceMessageCount: end,
      lastChunkMessageCount: chunk.length,
      lastChunkTokens: this.tokenAccounting.estimateMessagesTokens(chunk),
      summaryTokens: this.tokenAccounting.estimateTextTokens(compressedSummary),
      content: compressedSummary,
    };
  }

  compactSummaryText(text) {
    return String(text)
      .replace(/\s+/g, " ")
      .split(/(?<=[.!?])\s+/u)
      .map((sentence) => sentence.trim())
      .filter(Boolean)
      .slice(0, 5)
      .join(" ");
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
