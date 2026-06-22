import { formatUsd } from "../usage-reporter.js";
import { ANSI, colorize, formatDate, sectionTitle } from "./render-utils.js";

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
  console.log(sectionTitle("=== Workflow ==="));
  console.log("/workflow status Статус state machine");
  console.log("/workflow start <id> Запустить planning для задачи");
  console.log("/workflow run Выполнить текущий этап");
  console.log("/workflow approve Подтвердить завершение этапа и перейти дальше");
  console.log("/workflow retry-planning Повторить planning заново");
  console.log("/workflow back-planning Вернуть execution/validation в planning");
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
    console.log(`${file.relativePath} | ${file.bytes} bytes`);
  }
  console.log("");
  console.log(`Всего файлов: ${stats.files}`);
  console.log(`Всего bytes: ${stats.bytes}`);
  console.log("");
}

export function printAgentAnswer(answer, agent = null) {
  console.log("");
  const label = agent ? `${agent.name}>` : "Agent>";
  console.log(colorize(label, ANSI.green));
  console.log(answer);
  console.log("");
}
