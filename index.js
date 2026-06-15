#!/usr/bin/env node

import dotenv from "dotenv";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { resolve } from "node:path";
import { AssistantAgent } from "./agents/assistant-agent.js";
import { agentConfig } from "./config/agent-config.js";
import { CompressionService } from "./services/compression.js";
import { DemoScriptService } from "./services/demo-script.js";
import { FileContextService } from "./services/file-context.js";
import { HistoryService } from "./services/history.js";
import { LlmService } from "./services/llm.js";
import { extractRole, loadSystemPrompt } from "./services/prompt-loader.js";
import { TokenAccountingService } from "./services/token-accounting.js";

dotenv.config({ quiet: true });

const startedAt = new Date();
const promptPath = resolve(agentConfig.promptFile);
const historyPath = resolve(agentConfig.historyFile);
const usagePath = resolve(agentConfig.usageFile);
const compressionPath = resolve(agentConfig.compressionFile);

function formatDate(date) {
  const pad = (value) => String(value).padStart(2, "0");

  return [
    date.getFullYear(),
    "-",
    pad(date.getMonth() + 1),
    "-",
    pad(date.getDate()),
    " ",
    pad(date.getHours()),
    ":",
    pad(date.getMinutes()),
  ].join("");
}

function printHelp() {
  console.log("");
  console.log("/help      Справка");
  console.log("/info      Информация об агенте");
  console.log("/history   История диалога");
  console.log("/stats     Статистика");
  console.log("/usage     Токены и стоимость");
  console.log("/clear-usage Очистить статистику токенов");
  console.log("/compression Состояние сжатия истории");
  console.log("/compression on|off Включить или выключить сжатие");
  console.log("/compression rebuild Пересобрать summary");
  console.log("/compression reset Очистить summary");
  console.log("/demo load <path> Загрузить демо-сообщения из файла");
  console.log("/demo next Подставить следующее демо-сообщение вручную");
  console.log("/demo status Состояние демо-режима");
  console.log("/demo reset Вернуться к первому демо-сообщению");
  console.log("/demo clear Отключить демо-файл");
  console.log("/attach-file <path> Подключить файл");
  console.log("/attach-folder <path> Подключить папку");
  console.log("/files     Подключенные файлы");
  console.log("/clear-files Очистить файловый контекст");
  console.log("/clear     Очистить историю");
  console.log("/exit      Выход");
  console.log("");
}

function formatRub(value) {
  return `${value.toFixed(6)} ₽`;
}

function buildStatusLine(tokenAccounting) {
  const summary = tokenAccounting.getSummary();
  return [
    `Диалог: ${summary.totalTokens} tokens`,
    `запросы: ${summary.currentRequestTokens} tokens`,
    `стоимость: ${formatRub(summary.totalCostRub)}`,
  ].join(" | ");
}

function buildPrompt(tokenAccounting) {
  return `[${buildStatusLine(tokenAccounting)}]\n> `;
}

function printInfo({
  config,
  role,
  history,
  tokenAccounting,
  fileContext,
  compression,
}) {
  const pricing = tokenAccounting.getPricingFor(config.model);
  const fileStats = fileContext.getStats();
  const compressionStats = compression.getStats(history.getMessages());

  console.log("");
  console.log("=== Agent Info ===");
  console.log(`Name: ${config.name}`);
  console.log(`Version: ${config.version}`);
  console.log(`Model: ${config.model}`);
  console.log(`Context limit: ${config.contextLimitTokens} tokens`);
  console.log("Prompt file:");
  console.log(config.promptFile);
  console.log("Role:");
  console.log(role);
  console.log(`History messages: ${history.getMessages().length}`);
  console.log(`Compression: ${compressionStats.enabled ? "on" : "off"}`);
  console.log(`Summary version: ${compressionStats.summaryVersion}`);
  console.log(`Attached files: ${fileStats.files}`);
  console.log(`Attached file tokens estimate: ${fileStats.estimatedTokens}`);
  console.log("Pricing:");
  if (pricing) {
    console.log(`Input: ${pricing.inputRubPerMillion} ₽ / 1M tokens`);
    console.log(`Output: ${pricing.outputRubPerMillion} ₽ / 1M tokens`);
    console.log(
      `Cached input: ${pricing.cachedInputRubPerMillion} ₽ / 1M tokens`,
    );
  } else {
    console.log("Нет цены для текущей модели в локальной таблице.");
  }
  console.log("");
}

function printHistory(history) {
  const messages = history.getMessages();

  if (messages.length === 0) {
    console.log("История пуста.");
    return;
  }

  console.log("");
  for (const message of messages) {
    console.log(`[${message.role.toUpperCase()}]`);
    console.log(message.content);
  }
  console.log("");
}

function printStats(history, tokenAccounting) {
  const stats = history.getStats();
  const usage = tokenAccounting.getSummary();

  console.log("");
  console.log("=== Statistics ===");
  console.log(`Всего сообщений: ${stats.total}`);
  console.log(`Пользователь: ${stats.user}`);
  console.log(`Агент: ${stats.assistant}`);
  console.log(`LLM запросов: ${usage.requests}`);
  console.log(`Токенов всего: ${usage.totalTokens}`);
  console.log(`Стоимость всего: ${formatRub(usage.totalCostRub)}`);
  console.log("Начало сессии:");
  console.log(formatDate(startedAt));
  console.log("");
}

function printFiles(fileContext) {
  const files = fileContext.getFiles();
  const stats = fileContext.getStats();

  if (files.length === 0) {
    console.log("Файлы не подключены.");
    return;
  }

  console.log("");
  console.log("=== Attached Files ===");
  for (const file of files) {
    console.log(
      `${file.relativePath} | ${file.bytes} bytes | ~${file.estimatedTokens} tokens`,
    );
  }
  console.log("");
  console.log(`Всего файлов: ${stats.files}`);
  console.log(`Всего bytes: ${stats.bytes}`);
  console.log(`Оценка токенов: ${stats.estimatedTokens}`);
  console.log("");
}

function printCompression(compression, history) {
  const stats = compression.getStats(history.getMessages());
  const historyMessages = history.getMessages();
  const summaryMessage = compression.getSummaryMessage();
  const recentMessages =
    stats.rawRecentMessageCount > 0
      ? historyMessages.slice(-stats.rawRecentMessageCount)
      : [];

  console.log("");
  console.log("=== Compression ===");
  console.log(`Mode: ${stats.enabled ? "on" : "off"}`);
  console.log(`Recent messages kept: ${stats.recentMessages}`);
  console.log(`Total history messages: ${stats.totalMessages}`);
  console.log(`Summarized messages: ${stats.summarizedMessageCount}`);
  console.log(`Raw recent messages in context: ${stats.rawRecentMessageCount}`);
  console.log(`Has summary: ${stats.hasSummary ? "yes" : "no"}`);
  console.log(`Summary version: ${stats.summaryVersion}`);
  console.log(`Raw history tokens: ${stats.rawHistoryTokens}`);
  console.log(`Compressed history tokens: ${stats.compressedHistoryTokens}`);
  console.log(`Summary tokens: ${stats.summaryTokens}`);
  console.log(`Estimated saved tokens: ${stats.savedTokens}`);
  console.log("");
  console.log("=== Compression Prompt ===");
  console.log(compression.getSummarySystemPrompt());

  if (stats.enabled) {
    console.log("");
    console.log("=== LLM Context With Compression ===");

    if (summaryMessage) {
      console.log("[SUMMARY MESSAGE]");
      console.log(summaryMessage.content);
      console.log("");
    } else {
      console.log("[SUMMARY MESSAGE]");
      console.log("Summary пока не создан: история еще помещается в raw-окно.");
      console.log("");
    }

    console.log(`[RAW RECENT MESSAGES: ${recentMessages.length}]`);
    for (const [index, message] of recentMessages.entries()) {
      const absoluteIndex =
        historyMessages.length - recentMessages.length + index + 1;
      console.log(`[${absoluteIndex}] ${message.role.toUpperCase()}`);
      console.log(message.content);
      console.log("");
    }
  }

  console.log("");
}

function printDemoStatus(demoScript) {
  const stats = demoScript.getStats();

  if (!demoScript.isLoaded()) {
    console.log("Демо-файл не загружен.");
    return;
  }

  console.log("");
  console.log("=== Demo Script ===");
  console.log(`File: ${stats.filePath}`);
  console.log(`Messages: ${stats.total}`);
  console.log(`Used: ${stats.sent}`);
  console.log(`Remaining: ${stats.remaining}`);
  console.log(`Next: ${stats.nextIndex || "-"}`);
  console.log("");
}

function printUsage({
  tokenAccounting,
  systemPrompt,
  history,
  fileContext,
  compression,
}) {
  const summary = tokenAccounting.getSummary();
  const records = tokenAccounting.getRecords();
  const last = tokenAccounting.getLastRecord();
  const historyMessages = history.getMessages();
  const contextHistoryMessages =
    compression.getContextMessages(historyMessages);
  const fileContextMessage = fileContext.getContextMessage();
  const currentContext = tokenAccounting.inspectRequest({
    prompt: "",
    systemPrompt,
    historyMessages: contextHistoryMessages,
    rawHistoryMessages: historyMessages,
    fileContextMessage,
    messages: [
      {
        role: "system",
        content: systemPrompt,
      },
      ...(fileContextMessage ? [fileContextMessage] : []),
      ...contextHistoryMessages,
    ],
  });

  console.log("");
  console.log("=== Token Usage ===");
  console.log(`Запросов всего: ${summary.requests}`);
  console.log(`Успешных: ${summary.successfulRequests}`);
  console.log(`С ошибкой: ${summary.failedRequests}`);
  console.log(`Input tokens: ${summary.inputTokens}`);
  console.log(`Output tokens: ${summary.outputTokens}`);
  console.log(`Cached input tokens: ${summary.cachedInputTokens}`);
  console.log(`User request tokens: ${summary.currentRequestTokens}`);
  console.log(`Total tokens: ${summary.totalTokens}`);
  console.log(`User request cost: ${formatRub(summary.currentRequestCostRub)}`);
  console.log(`Total cost: ${formatRub(summary.totalCostRub)}`);
  console.log("");
  console.log("=== Current Context Estimate ===");
  console.log(`History messages: ${historyMessages.length}`);
  console.log(`Compression: ${compression.isEnabled() ? "on" : "off"}`);
  console.log(`System prompt tokens: ${currentContext.systemPromptTokens}`);
  console.log(`File context tokens: ${currentContext.fileContextTokens}`);
  console.log(`History tokens: ${currentContext.historyTokens}`);
  console.log(`Raw history tokens: ${currentContext.rawHistoryTokens}`);
  console.log(
    `Compression saved tokens: ${currentContext.compressionSavedTokens}`,
  );
  console.log(`Context estimate: ${currentContext.estimatedInputTokens}`);
  console.log(`Context limit: ${currentContext.contextLimitTokens}`);
  console.log(
    `Tokens before limit: ${currentContext.estimatedTokensBeforeOverflow}`,
  );

  if (!last) {
    console.log("Деталей пока нет: задайте агенту первый вопрос.");
    console.log("");
    return;
  }

  console.log("");
  console.log("=== Last Request ===");
  console.log(`Status: ${last.status}`);
  console.log(`Model: ${last.model}`);
  console.log(`Prompt: ${last.promptPreview}`);
  console.log(
    `Usage source: ${last.usage?.source || "preflight estimate only"}`,
  );
  console.log(
    `Current request tokens: ${last.usage?.currentRequestTokens || 0}`,
  );
  console.log(
    `Current request cost: ${formatRub(last.cost?.currentRequestRub || 0)}`,
  );
  console.log(`File context tokens: ${last.usage?.fileContextTokens || 0}`);
  console.log(`History tokens: ${last.usage?.historyTokens || 0}`);
  console.log(`Raw history tokens: ${last.preflight?.rawHistoryTokens || 0}`);
  console.log(
    `Compression saved tokens: ${last.preflight?.compressionSavedTokens || 0}`,
  );
  console.log(`System prompt tokens: ${last.usage?.systemPromptTokens || 0}`);
  console.log(`Input tokens: ${last.usage?.inputTokens || 0}`);
  console.log(`Output tokens: ${last.usage?.outputTokens || 0}`);
  console.log(`Total tokens: ${last.usage?.totalTokens || 0}`);
  console.log(`Cost: ${formatRub(last.cost?.totalRub || 0)}`);

  if (last.preflight?.isLikelyOverflow) {
    console.log("Overflow: предварительная оценка выше лимита контекста.");
  }

  if (last.error) {
    console.log(`Error: ${last.error.message}`);
  }

  console.log("");
  console.log("=== Recent Requests ===");
  for (const record of records.slice(-5)) {
    console.log(
      `${record.timestamp} | ${record.status} | ${record.usage?.totalTokens || 0} tokens | ${formatRub(record.cost?.totalRub || 0)} | ${record.promptPreview}`,
    );
  }
  console.log("");
}

function printAnswerUsage(preflight, lastRecord) {
  if (preflight.isLikelyOverflow) {
    console.log(
      `Предупреждение: оценка контекста ${preflight.estimatedInputTokens} токенов выше лимита ${preflight.contextLimitTokens}. API может вернуть ошибку переполнения.`,
    );
  }

  if (!lastRecord) {
    return;
  }

  const userRequestTokens =
    lastRecord.usage?.currentRequestTokens || preflight.currentRequestTokens;
  const userRequestCost = lastRecord.cost?.currentRequestRub || 0;

  console.log(
    `Запрос пользователя: ${userRequestTokens} tokens. Стоимость input-части: ${formatRub(userRequestCost)}.`,
  );
  console.log(
    `LLM запрос: input ${lastRecord.usage?.inputTokens || 0}, output ${lastRecord.usage?.outputTokens || 0}, total ${lastRecord.usage?.totalTokens || 0}. Стоимость запроса: ${formatRub(lastRecord.cost?.totalRub || 0)}.`,
  );
}

function printCompressionUpdate(compressionUpdate) {
  if (!compressionUpdate?.updated) {
    return;
  }

  console.log("=== Summary Updated ===");
  for (const update of compressionUpdate.updates) {
    console.log(
      `Summary version ${update.summaryVersion}: сжато сообщений всего ${update.summarizedMessageCount}, новый блок ${update.lastChunkMessageCount} сообщений.`,
    );
    console.log(update.summary.content);
    console.log("");
  }
}

async function main() {
  const systemPrompt = await loadSystemPrompt(promptPath);
  const role = extractRole(systemPrompt);

  const history = new HistoryService(historyPath);
  await history.load();

  const tokenAccounting = new TokenAccountingService({
    usagePath,
    model: agentConfig.model,
    pricing: agentConfig.pricing,
    contextLimitTokens: agentConfig.contextLimitTokens,
  });
  await tokenAccounting.load();

  const fileContext = new FileContextService({
    cwd: process.cwd(),
    config: agentConfig.files,
    tokenAccounting,
  });
  const demoScript = new DemoScriptService({
    cwd: process.cwd(),
  });

  const llm = new LlmService({
    apiKey: process.env.PROXYAPI_KEY || process.env.OPENAI_API_KEY,
    baseURL: process.env.OPENAI_BASE_URL || "https://api.proxyapi.ru/openai/v1",
    model: agentConfig.model,
  });

  const compression = new CompressionService({
    statePath: compressionPath,
    config: agentConfig.compression,
    llm,
    tokenAccounting,
  });
  await compression.load();

  const agent = new AssistantAgent({
    config: agentConfig,
    systemPrompt,
    history,
    llm,
    tokenAccounting,
    fileContext,
    compression,
  });

  const rl = readline.createInterface({
    input,
    output,
    prompt: "> ",
  });

  function promptUser(prefill = "") {
    rl.setPrompt(buildPrompt(tokenAccounting));
    rl.prompt();

    if (prefill) {
      rl.write(prefill);
    }
  }

  function promptNextDemoMessage({ silentInactive = false } = {}) {
    if (!demoScript.isLoaded()) {
      if (!silentInactive) {
        console.log("Демо-файл не загружен.");
      }

      promptUser();
      return false;
    }

    if (!demoScript.hasNext()) {
      console.log("Демо-сообщения закончились.");
      promptUser();
      return false;
    }

    const item = demoScript.next();
    console.log(
      `Демо-сообщение ${item.index}/${item.total} подставлено. Отредактируйте при необходимости и нажмите Enter для отправки.`,
    );
    promptUser(item.message);
    return true;
  }

  async function shutdown() {
    await history.save();
    rl.close();
    console.log("До свидания!");
  }

  process.once("SIGINT", async () => {
    console.log("");
    await shutdown();
  });

  console.log("=== Agent CLI ===");
  console.log(`Агент: ${agentConfig.name}`);
  console.log(`Модель: ${agentConfig.model}`);
  console.log("Введите /help для справки");
  promptUser();

  for await (const line of rl) {
    const command = line.trim();

    if (!command) {
      promptUser();
      continue;
    }

    if (command === "/help") {
      printHelp();
      promptUser();
      continue;
    }

    if (command === "/info") {
      printInfo({
        config: agentConfig,
        role,
        history,
        tokenAccounting,
        fileContext,
        compression,
      });
      promptUser();
      continue;
    }

    if (command === "/history") {
      printHistory(history);
      promptUser();
      continue;
    }

    if (command === "/stats") {
      printStats(history, tokenAccounting);
      promptUser();
      continue;
    }

    if (command === "/usage") {
      printUsage({
        tokenAccounting,
        systemPrompt,
        history,
        fileContext,
        compression,
      });
      promptUser();
      continue;
    }

    if (command === "/compression") {
      await compression.ensureCompressed(history.getMessages());
      printCompression(compression, history);
      promptUser();
      continue;
    }

    if (command === "/compression on") {
      await compression.setEnabled(true);
      await compression.ensureCompressed(history.getMessages());
      printCompression(compression, history);
      promptUser();
      continue;
    }

    if (command === "/compression off") {
      await compression.setEnabled(false);
      printCompression(compression, history);
      promptUser();
      continue;
    }

    if (command === "/compression reset") {
      await compression.reset();
      console.log("Summary очищен.");
      printCompression(compression, history);
      promptUser();
      continue;
    }

    if (command === "/compression rebuild") {
      await compression.reset();
      await compression.ensureCompressed(history.getMessages());
      console.log("Summary пересобран.");
      printCompression(compression, history);
      promptUser();
      continue;
    }

    if (command.startsWith("/demo load ")) {
      const filePath = command.slice("/demo load ".length).trim();

      if (!filePath) {
        console.log("Укажите путь к файлу.");
        promptUser();
        continue;
      }

      try {
        const stats = await demoScript.load(filePath);
        console.log(
          `Демо-файл загружен: ${stats.total} сообщений. Первое сообщение будет подставлено автоматически.`,
        );
        promptNextDemoMessage();
      } catch (error) {
        console.error(`Ошибка демо-файла: ${error.message}`);
        promptUser();
      }

      continue;
    }

    if (command === "/demo next") {
      try {
        promptNextDemoMessage();
      } catch (error) {
        console.error(`Ошибка демо-режима: ${error.message}`);
        promptUser();
      }

      continue;
    }

    if (command === "/demo status") {
      printDemoStatus(demoScript);
      promptUser();
      continue;
    }

    if (command === "/demo reset") {
      if (!demoScript.isLoaded()) {
        console.log("Демо-файл не загружен.");
        promptUser();
        continue;
      }

      demoScript.reset();
      console.log("Демо-сценарий сброшен к первому сообщению.");
      promptNextDemoMessage();
      continue;
    }

    if (command === "/demo clear") {
      demoScript.clear();
      console.log("Демо-файл отключен.");
      promptUser();
      continue;
    }

    if (command === "/clear-usage") {
      await tokenAccounting.clear();
      console.log("Статистика токенов очищена.");
      promptUser();
      continue;
    }

    if (command.startsWith("/attach-file ")) {
      const filePath = command.slice("/attach-file ".length).trim();

      if (!filePath) {
        console.log("Укажите путь к файлу.");
        promptUser();
        continue;
      }

      try {
        const file = await fileContext.attachFile(filePath);
        console.log(
          `Файл подключен: ${file.relativePath} (~${file.estimatedTokens} tokens).`,
        );
      } catch (error) {
        console.error(`Ошибка подключения файла: ${error.message}`);
      }

      promptUser();
      continue;
    }

    if (command.startsWith("/attach-folder ")) {
      const folderPath = command.slice("/attach-folder ".length).trim();

      if (!folderPath) {
        console.log("Укажите путь к папке.");
        promptUser();
        continue;
      }

      try {
        const files = await fileContext.attachFolder(folderPath);
        const tokens = files.reduce((total, file) => {
          return total + file.estimatedTokens;
        }, 0);
        console.log(
          `Папка подключена: ${files.length} файлов, ~${tokens} tokens.`,
        );
      } catch (error) {
        console.error(`Ошибка подключения папки: ${error.message}`);
      }

      promptUser();
      continue;
    }

    if (command === "/files") {
      printFiles(fileContext);
      promptUser();
      continue;
    }

    if (command === "/clear-files") {
      fileContext.clear();
      console.log("Файловый контекст очищен.");
      promptUser();
      continue;
    }

    if (command === "/clear") {
      await history.clear();
      await compression.reset();
      await tokenAccounting.clear();
      console.log("История, summary и статистика токенов очищены.");
      promptUser();
      continue;
    }

    if (command === "/exit") {
      await shutdown();
      break;
    }

    if (command.startsWith("/")) {
      console.log("Неизвестная команда. Введите /help для справки.");
      promptUser();
      continue;
    }

    try {
      const result = await agent.chat(command);
      console.log("");
      console.log(result.answer);
      console.log("");
      printCompressionUpdate(result.compressionUpdate);
      printAnswerUsage(result.preflight, tokenAccounting.getLastRecord());
      console.log("");
      promptNextDemoMessage({ silentInactive: true });
      continue;
    } catch (error) {
      console.error(`Ошибка: ${error.message}`);
      const lastRecord = tokenAccounting.getLastRecord();

      if (lastRecord?.status === "failure") {
        console.error(
          `Оценка input перед ошибкой: ${lastRecord.preflight.estimatedInputTokens} токенов из лимита ${lastRecord.preflight.contextLimitTokens}.`,
        );
      }
    }

    promptUser();
  }
}

main().catch((error) => {
  console.error(`Ошибка запуска: ${error.message}`);
  process.exit(1);
});
