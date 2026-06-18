#!/usr/bin/env node

import dotenv from "dotenv";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { resolve } from "node:path";
import { AssistantAgent } from "./agents/assistant-agent.js";
import { agentConfig } from "./config/agent-config.js";
import { CompressionService } from "./services/compression.js";
import { ContextStrategyService } from "./services/context-strategy.js";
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
const contextStrategyPath = resolve(agentConfig.contextStrategyFile);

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
  console.log("/context   Текущая стратегия контекста");
  console.log("/context full|sliding|facts|branching Переключить стратегию");
  console.log("/facts     Sticky facts");
  console.log("/facts set key=value Добавить fact вручную");
  console.log("/facts clear Очистить facts");
  console.log("/branch graph Граф веток");
  console.log("/branch auto on|off Автопереключение веток по теме");
  console.log("/demo load <path> Загрузить демо-сценарий");
  console.log("/demo next Подставить следующее демо-сообщение");
  console.log("/demo status Статус демо-сценария");
  console.log("/demo reset Начать демо-сценарий сначала");
  console.log("/demo clear Отключить демо-сценарий");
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

function buildStatusLine(tokenAccounting, contextStrategy) {
  const summary = tokenAccounting.getSummary();
  const parts = [
    `Диалог: ${summary.totalTokens} tokens`,
    `запросы: ${summary.currentRequestTokens} tokens`,
    `стоимость: ${formatRub(summary.totalCostRub)}`,
  ];
  const topic = contextStrategy?.getCurrentTopicLabel();

  if (topic) {
    parts.unshift(`ветка: ${topic}`);
  }

  return parts.join(" | ");
}

function buildPrompt(tokenAccounting, contextStrategy) {
  return `[${buildStatusLine(tokenAccounting, contextStrategy)}]\n> `;
}

function printInfo({
  config,
  role,
  history,
  tokenAccounting,
  fileContext,
  compression,
  contextStrategy,
}) {
  const pricing = tokenAccounting.getPricingFor(config.model);
  const fileStats = fileContext.getStats();
  const compressionStats = compression.getStats(history.getMessages());
  const strategyStats = contextStrategy.getStats(history.getMessages());

  console.log("");
  console.log("=== Agent Info ===");
  console.log(`Name: ${config.name}`);
  console.log(`Version: ${config.version}`);
  console.log(`Model: ${config.model}`);
  console.log(
    `Estimated context limit: ${config.estimatedContextLimitTokens} tokens`,
  );
  console.log("Prompt file:");
  console.log(config.promptFile);
  console.log("Role:");
  console.log(role);
  console.log(`History messages: ${history.getMessages().length}`);
  console.log(`Context strategy: ${strategyStats.strategy}`);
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

  console.log("");
  console.log("=== Compression ===");
  console.log(`Mode: ${stats.enabled ? "on" : "off"}`);
  console.log(`Recent messages kept: ${stats.recentMessages}`);
  console.log(`Chunk size: ${stats.chunkSize}`);
  console.log(`Total history messages: ${stats.totalMessages}`);
  console.log(`Summarized messages: ${stats.summarizedMessageCount}`);
  console.log(`Has summary: ${stats.hasSummary ? "yes" : "no"}`);
  console.log(`Summary version: ${stats.summaryVersion}`);
  console.log(`Raw history tokens: ${stats.rawHistoryTokens}`);
  console.log(`Compressed history tokens: ${stats.compressedHistoryTokens}`);
  console.log(`Summary tokens: ${stats.summaryTokens}`);
  console.log(`Estimated saved tokens: ${stats.savedTokens}`);
  console.log("");
}

function printContextStrategy(contextStrategy, history) {
  const stats = contextStrategy.getStats(history.getMessages());

  console.log("");
  console.log("=== Context Strategy ===");
  console.log(`Strategy: ${stats.strategy}`);
  console.log(`Source messages: ${stats.sourceMessages}`);
  console.log(`Context messages: ${stats.contextMessages}`);
  console.log(`Sliding window: ${stats.slidingWindowMessages}`);
  console.log(`Facts window: ${stats.factsWindowMessages}`);
  console.log(`Facts: ${stats.facts}`);
  console.log(`Branches: ${stats.branches}`);
  console.log(`Active branch: ${stats.activeBranch || "-"}`);
  console.log(`Current topic: ${stats.currentTopic || "-"}`);
  console.log(`Auto branching: ${stats.autoBranching ? "on" : "off"}`);
  console.log("");
}

function printFacts(contextStrategy) {
  const facts = contextStrategy.getFacts();
  const entries = Object.entries(facts);

  if (entries.length === 0) {
    console.log("Facts пусты.");
    return;
  }

  console.log("");
  console.log("=== Sticky Facts ===");
  for (const [key, value] of entries) {
    console.log(`${key}: ${value}`);
  }
  console.log("");
}

function printBranchGraph(contextStrategy) {
  const branches = contextStrategy.getBranches();

  if (branches.length === 0) {
    console.log("Ветки не созданы.");
    return;
  }

  console.log("");
  console.log("=== Branch Graph ===");
  for (const branch of branches) {
    const marker = branch.active ? "*" : " ";
    const promptMarker = branch.hasSystemPrompt ? "prompt:on" : "prompt:off";
    console.log(
      `${marker} ${branch.parent || "root"} -> ${branch.name} (${branch.topic}, ${promptMarker})`,
    );
  }
  console.log("");
}

function printBranchRoute(route) {
  if (!route || route.action === "inactive" || route.action === "keep") {
    return;
  }

  if (route.action === "switch") {
    console.log(
      `Ветка переключена по теме: ${route.branch} (score ${route.score.toFixed(2)}).`,
    );
    return;
  }

  if (route.action === "create") {
    console.log(
      `Создана новая тематическая ветка: ${route.branch} (parent: ${route.parent || "root"}).`,
    );
  }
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
  contextStrategy,
}) {
  const summary = tokenAccounting.getSummary();
  const records = tokenAccounting.getRecords();
  const last = tokenAccounting.getLastRecord();
  const historyMessages = history.getMessages();
  const activeMessages = contextStrategy.getActiveMessages(historyMessages);
  const contextHistoryMessages = contextStrategy.usesCompression()
    ? compression.getContextMessages(activeMessages)
    : contextStrategy.getContextMessages(activeMessages);
  const effectiveSystemPrompt =
    contextStrategy.getActiveSystemPrompt(systemPrompt);
  const fileContextMessage = fileContext.getContextMessage();
  const currentContext = tokenAccounting.inspectRequest({
    prompt: "",
    systemPrompt: effectiveSystemPrompt,
    historyMessages: contextHistoryMessages,
    rawHistoryMessages: historyMessages,
    fileContextMessage,
    messages: [
      {
        role: "system",
        content: effectiveSystemPrompt,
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
  console.log(`Context strategy: ${contextStrategy.getStrategy()}`);
  console.log(
    `Compression: ${contextStrategy.usesCompression() && compression.isEnabled() ? "on" : "off"}`,
  );
  console.log(`System prompt tokens: ${currentContext.systemPromptTokens}`);
  console.log(
    `File context tokens estimate: ${currentContext.fileContextTokens}`,
  );
  console.log(`History tokens estimate: ${currentContext.historyTokens}`);
  console.log(
    `Raw history tokens estimate: ${currentContext.rawHistoryTokens}`,
  );
  console.log(
    `Context saved tokens estimate: ${currentContext.compressionSavedTokens}`,
  );
  console.log(`Context estimate: ${currentContext.estimatedInputTokens}`);
  console.log(`Estimated context limit: ${currentContext.contextLimitTokens}`);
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
  console.log(
    `File context tokens estimate: ${last.usage?.fileContextTokens || 0}`,
  );
  console.log(`History tokens estimate: ${last.usage?.historyTokens || 0}`);
  console.log(
    `Raw history tokens estimate: ${last.preflight?.rawHistoryTokens || 0}`,
  );
  console.log(
    `Context saved tokens estimate: ${last.preflight?.compressionSavedTokens || 0}`,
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

function printAnswerUsage(preflight, lastRecord, topicLabel) {
  if (preflight.isLikelyOverflow) {
    console.log(
      `Предупреждение: оценка контекста ${preflight.estimatedInputTokens} токенов выше локальной оценки лимита ${preflight.contextLimitTokens}. API может вернуть ошибку переполнения.`,
    );
  }

  if (!lastRecord) {
    return;
  }

  const topic = topicLabel ? `Тема: ${topicLabel}. ` : "";
  const userRequestTokens =
    lastRecord.usage?.currentRequestTokens || preflight.currentRequestTokens;
  const userRequestCost = lastRecord.cost?.currentRequestRub || 0;

  console.log(
    `${topic}Запрос пользователя: ${userRequestTokens} tokens. Стоимость input-части: ${formatRub(userRequestCost)}.`,
  );
  console.log(
    `LLM запрос: input ${lastRecord.usage?.inputTokens || 0}, output ${lastRecord.usage?.outputTokens || 0}, total ${lastRecord.usage?.totalTokens || 0}. Стоимость запроса: ${formatRub(lastRecord.cost?.totalRub || 0)}.`,
  );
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
    estimatedContextLimitTokens: agentConfig.estimatedContextLimitTokens,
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

  const contextStrategy = new ContextStrategyService({
    statePath: contextStrategyPath,
    config: agentConfig.contextStrategies,
    llm,
  });
  await contextStrategy.load();

  const agent = new AssistantAgent({
    config: agentConfig,
    systemPrompt,
    history,
    llm,
    tokenAccounting,
    fileContext,
    compression,
    contextStrategy,
  });

  const rl = readline.createInterface({
    input,
    output,
    prompt: "> ",
  });

  function promptUser(prefill = "") {
    rl.setPrompt(buildPrompt(tokenAccounting, contextStrategy));
    rl.prompt();

    if (prefill) {
      rl.write(prefill);
    }
  }

  function promptNextDemoMessage({ silentInactive = false } = {}) {
    if (!demoScript.isLoaded()) {
      if (!silentInactive) {
        console.log("Демо-файл не загружен.");
        promptUser();
      }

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
        contextStrategy,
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
        contextStrategy,
      });
      promptUser();
      continue;
    }

    if (command === "/context") {
      printContextStrategy(contextStrategy, history);
      promptUser();
      continue;
    }

    if (command.startsWith("/context ")) {
      const strategy = command.slice("/context ".length).trim();

      try {
        await contextStrategy.setStrategy(strategy);
        if (strategy === "branching") {
          await contextStrategy.setAutoBranching(true);
        }
        if (!contextStrategy.usesCompression()) {
          await compression.setEnabled(false);
        }
        console.log(`Стратегия контекста: ${strategy}.`);
        printContextStrategy(contextStrategy, history);
      } catch (error) {
        console.error(`Ошибка стратегии: ${error.message}`);
      }

      promptUser();
      continue;
    }

    if (command === "/facts") {
      printFacts(contextStrategy);
      promptUser();
      continue;
    }

    if (command.startsWith("/facts set ")) {
      const payload = command.slice("/facts set ".length).trim();
      const separatorIndex = payload.indexOf("=");

      if (separatorIndex === -1) {
        console.log("Формат: /facts set key=value");
        promptUser();
        continue;
      }

      const key = payload.slice(0, separatorIndex).trim();
      const value = payload.slice(separatorIndex + 1).trim();

      if (!key || !value) {
        console.log("Ключ и значение не должны быть пустыми.");
        promptUser();
        continue;
      }

      await contextStrategy.setFact(key, value);
      console.log(`Fact сохранен: ${key}=${value}`);
      promptUser();
      continue;
    }

    if (command === "/facts clear") {
      await contextStrategy.clearFacts();
      console.log("Facts очищены.");
      promptUser();
      continue;
    }

    if (command === "/branch graph") {
      printBranchGraph(contextStrategy);
      promptUser();
      continue;
    }

    if (command === "/branch auto on") {
      await contextStrategy.setAutoBranching(true);
      await compression.setEnabled(false);
      console.log("Auto branching включен.");
      printContextStrategy(contextStrategy, history);
      promptUser();
      continue;
    }

    if (command === "/branch auto off") {
      await contextStrategy.setAutoBranching(false);
      await contextStrategy.setStrategy("full");
      console.log("Auto branching выключен. Стратегия контекста: full.");
      printContextStrategy(contextStrategy, history);
      promptUser();
      continue;
    }

    if (command.startsWith("/demo load ")) {
      const filePath = command.slice("/demo load ".length).trim();

      if (!filePath) {
        console.log("Укажите путь к демо-файлу.");
        promptUser();
        continue;
      }

      try {
        const stats = await demoScript.load(filePath);
        console.log(
          `Демо-сценарий загружен: ${stats.total} сообщений. Первое сообщение будет подставлено сейчас.`,
        );
        promptNextDemoMessage();
      } catch (error) {
        console.error(`Ошибка загрузки демо-сценария: ${error.message}`);
        promptUser();
      }

      continue;
    }

    if (command === "/demo next") {
      promptNextDemoMessage();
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
      console.log("Демо-сценарий отключен.");
      promptUser();
      continue;
    }

    if (command === "/compression") {
      printCompression(compression, history);
      promptUser();
      continue;
    }

    if (command === "/compression on") {
      await contextStrategy.setStrategy("full");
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
      await contextStrategy.reset();
      await tokenAccounting.clear();
      console.log(
        "История, summary, стратегии контекста и статистика токенов очищены.",
      );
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
      printBranchRoute(result.branchRoute);
      printAnswerUsage(
        result.preflight,
        tokenAccounting.getLastRecord(),
        contextStrategy.getCurrentTopicLabel(),
      );
      console.log("");
      if (promptNextDemoMessage({ silentInactive: true })) {
        continue;
      }
    } catch (error) {
      console.error(`Ошибка: ${error.message}`);
      const lastRecord = tokenAccounting.getLastRecord();

      if (lastRecord?.status === "failure") {
        console.error(
          `Оценка input перед ошибкой: ${lastRecord.preflight.estimatedInputTokens} токенов из локальной оценки лимита ${lastRecord.preflight.contextLimitTokens}.`,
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
