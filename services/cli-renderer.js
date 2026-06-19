import { stdout as output } from "node:process";
import {
  buildAnswerUsageReport,
  buildOperationUsageReport,
  buildStatusLine,
  buildUsageReport,
  formatUsd,
} from "./usage-reporter.js";

const ANSI = {
  reset: "\x1b[0m",
  blue: "\x1b[34m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
};

function colorize(text, color) {
  return `${color}${text}${ANSI.reset}`;
}

function sectionTitle(text) {
  return colorize(text, ANSI.yellow);
}

function fieldLabel(text) {
  return colorize(text, ANSI.yellow);
}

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

function printAgentTasks(agentTasks) {
  if (!agentTasks || agentTasks.length === 0) {
    console.log(`${fieldLabel("Agent tasks:")} -`);
    return;
  }

  console.log(fieldLabel("Agent tasks:"));
  for (const item of agentTasks) {
    console.log(`- id: ${item.id}`);
    console.log(`  title: ${item.title}`);
    console.log(`  status: ${item.status || "-"}`);
    console.log(`  source: ${item.sourceMessage || "-"}`);
    console.log(`  result: ${item.result || "-"}`);
    console.log(
      `  artifacts: ${item.artifacts?.length ? item.artifacts.join("; ") : "-"}`,
    );
  }
}

function printTaskDetails(task) {
  if (!task) {
    console.log("Задача не найдена.");
    return;
  }

  console.log("");
  console.log(sectionTitle("=== Task ==="));
  console.log(`${fieldLabel("Id:")} ${task.id}`);
  console.log(`${fieldLabel("Title:")} ${task.title}`);
  console.log(`${fieldLabel("Status:")} ${task.status || "-"}`);
  console.log(`${fieldLabel("Source:")} ${task.sourceMessage || "-"}`);
  console.log(`${fieldLabel("Result:")} ${task.result || "-"}`);
  console.log(
    `${fieldLabel("Artifacts:")} ${task.artifacts?.length ? task.artifacts.join("; ") : "-"}`,
  );
  console.log(`${fieldLabel("Updated at:")} ${task.updatedAt || "-"}`);
  console.log("");
}

function printTaskList(tasks, title = "=== Tasks ===") {
  console.log("");
  console.log(sectionTitle(title));

  if (!tasks || tasks.length === 0) {
    console.log("Задач нет.");
    console.log("");
    return;
  }

  for (const item of tasks) {
    const result = item.result ? ` | result: ${item.result}` : "";
    console.log(
      `${item.id} | ${item.title} | ${item.status || "-"}${result}`,
    );
  }

  console.log("");
}

export function printTask(task) {
  printTaskDetails(task);
}

export function printTasks(tasks) {
  printTaskList(tasks);
}

export function printOpenTasks(tasks) {
  printTaskList(tasks, "=== Open Tasks ===");
}

export function printDoneTasks(tasks) {
  printTaskList(tasks, "=== Done Tasks ===");
}

export function printCurrentTask(task) {
  if (!task) {
    console.log("Текущая задача не определена.");
    return;
  }

  printTaskDetails(task);
}

export function printTaskUpdate(task, actionLabel) {
  console.log(`${actionLabel}: ${task.id} | ${task.title} | ${task.status}`);
  if (task.result) {
    console.log(`Результат: ${task.result}`);
  }
}

export function clearConsole() {
  output.write("\x1b[2J\x1b[H");
}

export function buildPrompt(tokenAccounting, activeAgent = null) {
  const agentLine = activeAgent ? `агент: ${activeAgent.name}` : null;
  const header = agentLine
    ? `${buildStatusLine(tokenAccounting)} | ${agentLine}`
    : buildStatusLine(tokenAccounting);
  return colorize(`[${header}]\n> `, ANSI.blue);
}

export function printWelcome({ name, model, activeAgent }) {
  console.log("=== Agent CLI ===");
  console.log(`Агент: ${name}`);
  console.log(`Модель: ${model}`);
  if (activeAgent) {
    console.log(`Активный агент: ${activeAgent.name} (${activeAgent.id})`);
  }
  console.log("Введите /help для справки");
}

export function printHelp() {
  console.log("");
  console.log(sectionTitle("=== Help ==="));
  console.log("/help      Справка");
  console.log("/info      Информация об агенте");
  console.log("/history   История диалога");
  console.log("/stats     Статистика");
  console.log("/usage     Токены и стоимость");
  console.log("/request-log Последний лог запроса");
  console.log("/request-log list Последние логи запросов");
  console.log("/request-log clear Очистить лог запросов");
  console.log(sectionTitle("=== Agents ==="));
  console.log("/agents    Список агентов");
  console.log("/agent current Текущий агент");
  console.log("/agent use <id> Переключить агента");
  console.log(sectionTitle("=== Memory ==="));
  console.log("/memory    Память агента");
  console.log("/memory working Текущая рабочая память");
  console.log("/memory long-term Текущая долговременная память");
  console.log("/memory adapt Переадаптировать память по новым правилам");
  console.log("/memory migrate-structure Преобразовать память к новой структуре задач");
  console.log("/memory clear-working Очистить рабочую память");
  console.log("/memory clear-all Очистить всю память");
  console.log(sectionTitle("=== Tasks ==="));
  console.log("/tasks     Все задачи агента");
  console.log("/tasks open Открытые задачи");
  console.log("/tasks done Выполненные задачи");
  console.log("/task current Текущая активная задача");
  console.log("/task <id> Детали задачи");
  console.log("/task status <id> <status> Обновить статус задачи");
  console.log("/task result <id> <text> Обновить результат задачи");
  console.log(
    "/compress-history Сжать текущую историю в facts и оставить последние 5 сообщений",
  );
  console.log(sectionTitle("=== Files ==="));
  console.log("/attach-file <path> Подключить файл");
  console.log("/attach-folder <path> Подключить папку");
  console.log("/files     Подключенные файлы");
  console.log("/clear-files Очистить файловый контекст");
  console.log(sectionTitle("=== Service ==="));
  console.log("/clear-usage Очистить статистику токенов");
  console.log("/clear     Очистить историю");
  console.log("/exit      Выход");
  console.log("");
}

export function printInfo({
  config,
  activeAgent,
  history,
  tokenAccounting,
  fileContext,
  memory,
}) {
  const pricing = tokenAccounting.getPricingFor(config.model);
  const fileStats = fileContext.getStats();
  const memoryStats = memory.getStats();

  console.log("");
  console.log(sectionTitle("=== Agent Info ==="));
  console.log(`Name: ${config.name}`);
  console.log(`Version: ${config.version}`);
  console.log(`Model: ${config.model}`);
  console.log(`Context limit: ${config.contextLimitTokens} tokens`);
  if (activeAgent) {
    console.log(`Active agent: ${activeAgent.name} (${activeAgent.id})`);
    console.log("Prompt file:");
    console.log(activeAgent.promptFile);
    console.log("Role:");
    console.log(activeAgent.role);
  }
  console.log(`History messages: ${history.getMessages().length}`);
  console.log(`Working memory items: ${memoryStats.workingItems}`);
  console.log(`Long-term memory items: ${memoryStats.longTermItems}`);
  console.log(`Attached files: ${fileStats.files}`);
  console.log(`Attached file tokens estimate: ${fileStats.estimatedTokens}`);
  console.log("Pricing:");

  if (pricing) {
    console.log(`Input: $${pricing.inputUsdPerMillion} / 1M tokens`);
    console.log(`Output: $${pricing.outputUsdPerMillion} / 1M tokens`);
    console.log(
      `Cached input: $${pricing.cachedInputUsdPerMillion} / 1M tokens`,
    );
  } else {
    console.log("Нет цены для текущей модели в локальной таблице.");
  }

  console.log("");
}

export function printMemory(memory) {
  const state = memory.getState();

  console.log("");
  console.log(sectionTitle("=== Memory ==="));
  console.log(fieldLabel("Short-term memory:"));
  console.log(
    "Текущий диалог хранится в history.json и выводится через /history.",
  );
  console.log("");
  console.log(fieldLabel("Working memory:"));
  console.log(
    `${fieldLabel("Current stage:")} ${state.workingMemory.currentStage || "-"}`,
  );
  console.log(
    `${fieldLabel("Task summary:")} ${state.workingMemory.taskSummary || "-"}`,
  );
  console.log(
    `${fieldLabel("Current task:")} ${state.workingMemory.currentTask || "-"}`,
  );
  console.log(
    `${fieldLabel("Task status:")} ${state.workingMemory.taskStatus || "-"}`,
  );
  console.log(
    `${fieldLabel("Used tools:")} ${state.workingMemory.usedTools.length ? state.workingMemory.usedTools.join("; ") : "-"}`,
  );
  printAgentTasks(state.workingMemory.agentTasks);
  console.log(
    `${fieldLabel("Constraints:")} ${state.workingMemory.constraints.length ? state.workingMemory.constraints.join("; ") : "-"}`,
  );
  console.log(
    `${fieldLabel("Open questions:")} ${state.workingMemory.openQuestions.length ? state.workingMemory.openQuestions.join("; ") : "-"}`,
  );
  console.log(
    `${fieldLabel("Artifacts:")} ${state.workingMemory.artifacts.length ? state.workingMemory.artifacts.join("; ") : "-"}`,
  );
  console.log("");
  console.log(fieldLabel("Long-term memory:"));
  console.log(state.longTermMemory.memoryDocument || "-");
  console.log("");
}

export function printWorkingMemory(memory) {
  const state = memory.getState();

  console.log("");
  console.log(sectionTitle("=== Working Memory ==="));
  console.log(
    `${fieldLabel("Current stage:")} ${state.workingMemory.currentStage || "-"}`,
  );
  console.log(
    `${fieldLabel("Task summary:")} ${state.workingMemory.taskSummary || "-"}`,
  );
  console.log(
    `${fieldLabel("Current task:")} ${state.workingMemory.currentTask || "-"}`,
  );
  console.log(
    `${fieldLabel("Task status:")} ${state.workingMemory.taskStatus || "-"}`,
  );
  console.log(
    `${fieldLabel("Used tools:")} ${state.workingMemory.usedTools.length ? state.workingMemory.usedTools.join("; ") : "-"}`,
  );
  printAgentTasks(state.workingMemory.agentTasks);
  console.log(
    `${fieldLabel("Constraints:")} ${state.workingMemory.constraints.length ? state.workingMemory.constraints.join("; ") : "-"}`,
  );
  console.log(
    `${fieldLabel("Open questions:")} ${state.workingMemory.openQuestions.length ? state.workingMemory.openQuestions.join("; ") : "-"}`,
  );
  console.log(
    `${fieldLabel("Artifacts:")} ${state.workingMemory.artifacts.length ? state.workingMemory.artifacts.join("; ") : "-"}`,
  );
  console.log("");
}

export function printLongTermMemory(memory) {
  const state = memory.getState();

  console.log("");
  console.log(sectionTitle("=== Long-Term Memory ==="));
  console.log(state.longTermMemory.memoryDocument || "-");
  console.log("");
}

export function printHistory(history) {
  const messages = history.getMessages();

  if (messages.length === 0) {
    console.log("История пуста.");
    return;
  }

  console.log("");
  for (const message of messages) {
    const suffix =
      message.role === "assistant" && message.agentName
        ? `:${message.agentName}`
        : "";
    console.log(`[${message.role.toUpperCase()}${suffix}]`);
    console.log(message.content);
  }
  console.log("");
}

export function printAgents(agentRegistry) {
  const activeAgent = agentRegistry.getActiveAgent();

  console.log("");
  console.log(sectionTitle("=== Agents ==="));
  for (const agent of agentRegistry.getAgents()) {
    const marker = activeAgent?.id === agent.id ? "*" : " ";
    console.log(`${marker} ${agent.id} | ${agent.name}`);
  }
  console.log("");
}

export function printCurrentAgent(agentRegistry) {
  const agent = agentRegistry.getActiveAgent();

  console.log("");
  console.log(sectionTitle("=== Current Agent ==="));
  console.log(`Id: ${agent.id}`);
  console.log(`Name: ${agent.name}`);
  console.log(`Prompt file: ${agent.promptFile}`);
  console.log(`Role: ${agent.role}`);
  console.log("");
}

export function printStats(history, tokenAccounting, startedAt) {
  const stats = history.getStats();
  const usage = tokenAccounting.getSummary();

  console.log("");
  console.log(sectionTitle("=== Statistics ==="));
  console.log(`Всего сообщений: ${stats.total}`);
  console.log(`Пользователь: ${stats.user}`);
  console.log(`Агент: ${stats.assistant}`);
  console.log(`LLM запросов: ${usage.requests}`);
  console.log(`Токенов всего: ${usage.totalTokens}`);
  console.log(`Стоимость всего: ${formatUsd(usage.totalCostUsd)}`);
  console.log("Начало сессии:");
  console.log(formatDate(startedAt));
  console.log("");
}

export function printFiles(fileContext) {
  const files = fileContext.getFiles();
  const stats = fileContext.getStats();

  if (files.length === 0) {
    console.log("Файлы не подключены.");
    return;
  }

  console.log("");
  console.log(sectionTitle("=== Attached Files ==="));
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

export function printUsage({
  tokenAccounting,
  contextAssembler,
}) {
  const report = buildUsageReport({
    tokenAccounting,
    contextAssembler,
  });
  const {
    summary,
    currentContext,
    strategyLabel,
    historyMessagesInPrompt,
    last,
    recentRecords,
  } = report;

  console.log("");
  console.log(sectionTitle("=== Token Usage ==="));
  console.log(`Запросов всего: ${summary.requests}`);
  console.log(`Успешных: ${summary.successfulRequests}`);
  console.log(`С ошибкой: ${summary.failedRequests}`);
  console.log(`Input tokens: ${summary.inputTokens}`);
  console.log(`Output tokens: ${summary.outputTokens}`);
  console.log(`Cached input tokens: ${summary.cachedInputTokens}`);
  console.log(`User request tokens: ${summary.currentRequestTokens}`);
  console.log(`Total tokens: ${summary.totalTokens}`);
  console.log(`User request cost: ${formatUsd(summary.currentRequestCostUsd)}`);
  console.log(`Total cost: ${formatUsd(summary.totalCostUsd)}`);
  console.log("");
  console.log(sectionTitle("=== Current Context Estimate ==="));
  console.log(`Context strategy: ${strategyLabel}`);
  console.log(`History messages in prompt: ${historyMessagesInPrompt}`);
  console.log(`System prompt tokens: ${currentContext.systemPromptTokens}`);
  console.log(`Memory context tokens: ${currentContext.memoryContextTokens}`);
  console.log(`File context tokens: ${currentContext.fileContextTokens}`);
  console.log(`History tokens: ${currentContext.historyTokens}`);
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
  console.log(sectionTitle("=== Last Request ==="));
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
    `Current request cost: ${formatUsd(last.cost?.currentRequestUsd || 0)}`,
  );
  console.log(`Memory context tokens: ${last.usage?.memoryContextTokens || 0}`);
  console.log(`File context tokens: ${last.usage?.fileContextTokens || 0}`);
  console.log(`History tokens: ${last.usage?.historyTokens || 0}`);
  console.log(`System prompt tokens: ${last.usage?.systemPromptTokens || 0}`);
  console.log(`Input tokens: ${last.usage?.inputTokens || 0}`);
  console.log(`Output tokens: ${last.usage?.outputTokens || 0}`);
  console.log(`Total tokens: ${last.usage?.totalTokens || 0}`);
  console.log(`Cost: ${formatUsd(last.cost?.totalUsd || 0)}`);

  if (last.preflight?.isLikelyOverflow) {
    console.log("Overflow: предварительная оценка выше лимита контекста.");
  }

  if (last.error) {
    console.log(`Error: ${last.error.message}`);
  }

  console.log("");
  console.log(sectionTitle("=== Recent Requests ==="));
  for (const record of recentRecords) {
    console.log(
      `${record.timestamp} | ${record.status} | ${record.usage?.totalTokens || 0} tokens | ${formatUsd(record.cost?.totalUsd || 0)} | ${record.promptPreview}`,
    );
  }
  console.log("");
}

export function printAnswerUsage(preflight, lastRecord) {
  const report = buildAnswerUsageReport(preflight, lastRecord);

  if (!report) {
    return;
  }

  if (report.warning) {
    console.log(report.warning);
  }

  console.log(
    `Запрос пользователя: ${report.userRequestTokens} tokens. Стоимость input-части: ${formatUsd(report.userRequestCostUsd)}.`,
  );
  console.log(
    `LLM запрос: input ${report.inputTokens}, output ${report.outputTokens}, total ${report.totalTokens}. Стоимость запроса: ${formatUsd(report.totalCostUsd)}.`,
  );
}

export function printCompressionUsage(record) {
  const report = buildOperationUsageReport(record, "Сжатие истории");

  if (!report) {
    return;
  }

  console.log(
    `${report.label}: input ${report.inputTokens}, output ${report.outputTokens}, total ${report.totalTokens}. Стоимость операции: ${formatUsd(report.totalCostUsd)}.`,
  );
}

export function printOperationUsage(record, label) {
  const report = buildOperationUsageReport(record, label);

  if (!report) {
    return;
  }

  console.log(
    `${report.label}: input ${report.inputTokens}, output ${report.outputTokens}, total ${report.totalTokens}. Стоимость операции: ${formatUsd(report.totalCostUsd)}.`,
  );
}

export function printRequestLog(record) {
  if (!record) {
    console.log("Логов запросов пока нет.");
    return;
  }

  console.log("");
  console.log(sectionTitle("=== Request Log ==="));
  console.log(`${fieldLabel("Timestamp:")} ${record.timestamp}`);
  console.log(`${fieldLabel("Operation:")} ${record.operation}`);
  console.log(`${fieldLabel("Status:")} ${record.status}`);
  console.log(`${fieldLabel("Model:")} ${record.model}`);
  console.log(
    `${fieldLabel("Agent:")} ${record.agentName || "-"} (${record.agentId || "-"})`,
  );
  console.log(`${fieldLabel("Duration:")} ${record.durationMs} ms`);
  console.log(`${fieldLabel("Prompt:")} ${record.promptPreview || "-"}`);
  if (record.preflight) {
    console.log(
      `${fieldLabel("Estimated input:")} ${record.preflight.estimatedInputTokens} tokens`,
    );
  }
  console.log("");
  console.log(sectionTitle("=== Request Parts ==="));
  for (const part of record.parts || []) {
    console.log(
      `${part.label} | ${part.role} | ${part.category} | ${part.tokens} tokens | ${part.chars} chars`,
    );
    console.log(part.preview);
    console.log("");
  }

  if (record.error) {
    console.log(sectionTitle("=== Error ==="));
    console.log(`${record.error.name}: ${record.error.message}`);
    console.log("");
  }
}

export function printRequestLogList(records) {
  console.log("");
  console.log(sectionTitle("=== Request Logs ==="));

  if (!records || records.length === 0) {
    console.log("Логов запросов пока нет.");
    console.log("");
    return;
  }

  for (const record of records) {
    const estimated = record.preflight?.estimatedInputTokens || 0;
    console.log(
      `${record.timestamp} | ${record.status} | ${record.operation} | ${estimated} tokens | ${record.promptPreview}`,
    );
  }

  console.log("");
}

export function printAgentAnswer(answer, agent = null) {
  console.log("");
  const label = agent ? `${agent.name}>` : "Agent>";
  console.log(colorize(label, ANSI.green));
  console.log(answer);
  console.log("");
}
