#!/usr/bin/env node

import dotenv from "dotenv";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { resolve } from "node:path";
import { AssistantAgent } from "./agents/assistant-agent.js";
import { agentConfig } from "./config/agent-config.js";
import { HistoryService } from "./services/history.js";
import { LlmService } from "./services/llm.js";
import { extractRole, loadSystemPrompt } from "./services/prompt-loader.js";

dotenv.config({ quiet: true });

const startedAt = new Date();
const promptPath = resolve(agentConfig.promptFile);
const historyPath = resolve(agentConfig.historyFile);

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
  console.log("/clear     Очистить историю");
  console.log("/exit      Выход");
  console.log("");
}

function printInfo({ config, role, history }) {
  console.log("");
  console.log("=== Agent Info ===");
  console.log(`Name: ${config.name}`);
  console.log(`Version: ${config.version}`);
  console.log(`Model: ${config.model}`);
  console.log("Prompt file:");
  console.log(config.promptFile);
  console.log("Role:");
  console.log(role);
  console.log(`History messages: ${history.getMessages().length}`);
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

function printStats(history) {
  const stats = history.getStats();

  console.log("");
  console.log("=== Statistics ===");
  console.log(`Всего сообщений: ${stats.total}`);
  console.log(`Пользователь: ${stats.user}`);
  console.log(`Агент: ${stats.assistant}`);
  console.log("Начало сессии:");
  console.log(formatDate(startedAt));
  console.log("");
}

async function main() {
  const systemPrompt = await loadSystemPrompt(promptPath);
  const role = extractRole(systemPrompt);

  const history = new HistoryService(historyPath);
  await history.load();

  const llm = new LlmService({
    apiKey: process.env.PROXYAPI_KEY || process.env.OPENAI_API_KEY,
    baseURL: process.env.OPENAI_BASE_URL || "https://api.proxyapi.ru/openai/v1",
    model: agentConfig.model,
  });

  const agent = new AssistantAgent({
    config: agentConfig,
    systemPrompt,
    history,
    llm,
  });

  const rl = readline.createInterface({
    input,
    output,
    prompt: "> ",
  });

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
  rl.prompt();

  for await (const line of rl) {
    const command = line.trim();

    if (!command) {
      rl.prompt();
      continue;
    }

    if (command === "/help") {
      printHelp();
      rl.prompt();
      continue;
    }

    if (command === "/info") {
      printInfo({
        config: agentConfig,
        role,
        history,
      });
      rl.prompt();
      continue;
    }

    if (command === "/history") {
      printHistory(history);
      rl.prompt();
      continue;
    }

    if (command === "/stats") {
      printStats(history);
      rl.prompt();
      continue;
    }

    if (command === "/clear") {
      await history.clear();
      console.log("История очищена.");
      rl.prompt();
      continue;
    }

    if (command === "/exit") {
      await shutdown();
      break;
    }

    if (command.startsWith("/")) {
      console.log("Неизвестная команда. Введите /help для справки.");
      rl.prompt();
      continue;
    }

    try {
      const answer = await agent.chat(command);
      console.log("");
      console.log(answer);
      console.log("");
    } catch (error) {
      console.error(`Ошибка: ${error.message}`);
    }

    rl.prompt();
  }
}

main().catch((error) => {
  console.error(`Ошибка запуска: ${error.message}`);
  process.exit(1);
});
