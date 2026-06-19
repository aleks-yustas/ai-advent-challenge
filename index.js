#!/usr/bin/env node

import dotenv from "dotenv";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { resolve } from "node:path";
import { AssistantAgent } from "./agents/assistant-agent.js";
import { agentConfig } from "./config/agent-config.js";
import { AgentRegistry } from "./services/agent-registry.js";
import { CommandRouter } from "./services/command-router.js";
import { ContextAssembler } from "./services/context-assembler.js";
import { DeepSeekTokenizer } from "./services/deepseek-tokenizer.js";
import { FileContextService } from "./services/file-context.js";
import { HistoryService } from "./services/history.js";
import { LlmService } from "./services/llm.js";
import { MemoryService } from "./services/memory.js";
import {
  buildPrompt,
  clearConsole,
  printAgentAnswer,
  printAnswerUsage,
  printWelcome,
} from "./services/cli-renderer.js";
import { loadSystemPrompt } from "./services/prompt-loader.js";
import { RequestLogger } from "./services/request-logger.js";
import { TokenAccountingService } from "./services/token-accounting.js";

dotenv.config({ quiet: true });

const startedAt = new Date();
const memoryPromptPath = resolve(agentConfig.memoryPromptFile);
const historyPath = resolve(agentConfig.historyFile);
const usagePath = resolve(agentConfig.usageFile);
const requestLogPath = resolve(agentConfig.requestLogFile);
const memoryPath = resolve(agentConfig.memoryFile);

async function main() {
  const memoryPrompt = await loadSystemPrompt(memoryPromptPath);
  const tokenizer = new DeepSeekTokenizer(resolve(agentConfig.tokenizerFile));

  const history = new HistoryService(historyPath, agentConfig.storage);
  await history.load();

  const tokenAccounting = new TokenAccountingService({
    usagePath,
    model: agentConfig.model,
    pricing: agentConfig.pricing,
    contextLimitTokens: agentConfig.contextLimitTokens,
    tokenizer,
    storage: agentConfig.storage,
  });
  await tokenAccounting.load();

  const fileContext = new FileContextService({
    cwd: process.cwd(),
    config: agentConfig.files,
    tokenAccounting,
  });

  const requestLogger = new RequestLogger({
    filePath: requestLogPath,
    tokenAccounting,
    storage: agentConfig.storage,
    maxPreviewChars: agentConfig.requestLog?.maxPreviewChars,
  });
  await requestLogger.load();

  const llm = new LlmService({
    apiKey: process.env.DEEPSEEK_KEY || process.env.OPENAI_API_KEY,
    baseURL: process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com",
    model: agentConfig.model,
    tokenAccounting,
    requestLogger,
    deepseekConfig: agentConfig.deepseek,
    maxOutputTokens: agentConfig.maxOutputTokens,
  });

  const memory = new MemoryService({
    memoryPath,
    analysisPrompt: memoryPrompt,
    llm,
    storage: agentConfig.storage,
  });
  await memory.load();

  const agentRegistry = new AgentRegistry({
    agents: agentConfig.agents,
    activeAgentPath: agentConfig.activeAgentFile,
    storage: agentConfig.storage,
  });
  await agentRegistry.load();

  const contextAssembler = new ContextAssembler({
    agentRegistry,
    history,
    contextProviders: [memory, fileContext],
  });

  const agent = new AssistantAgent({
    config: agentConfig,
    llm,
    tokenAccounting,
    memory,
    contextAssembler,
    agentRegistry,
  });

  const commandRouter = new CommandRouter({
    config: agentConfig,
    history,
    tokenAccounting,
    fileContext,
    memory,
    contextAssembler,
    agentRegistry,
    requestLogger,
    startedAt,
  });

  const rl = readline.createInterface({
    input,
    output,
    prompt: "> ",
  });

  function promptUser() {
    rl.setPrompt(buildPrompt(tokenAccounting, agentRegistry.getActiveAgent()));
    rl.prompt();
  }

  async function shutdown() {
    await history.save();
    await memory.save();
    rl.close();
    console.log("До свидания!");
  }

  process.once("SIGINT", async () => {
    console.log("");
    await shutdown();
  });

  clearConsole();
  printWelcome({
    name: agentConfig.name,
    model: agentConfig.model,
    activeAgent: agentRegistry.getActiveAgent(),
  });
  promptUser();

  for await (const line of rl) {
    const command = line.trim();

    if (!command) {
      promptUser();
      continue;
    }

    const routeResult = await commandRouter.handle(command);

    if (routeResult.shouldExit) {
      await shutdown();
      break;
    }

    if (routeResult.handled) {
      promptUser();
      continue;
    }

    try {
      const result = await agent.chat(command);
      printAgentAnswer(result.answer, agentRegistry.getActiveAgent());
      printAnswerUsage(result.preflight, tokenAccounting.getLastRecord());
      console.log("");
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
