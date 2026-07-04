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
import { FileContextService } from "./services/file-context.js";
import { HistoryService } from "./services/history.js";
import { LlmService } from "./services/llm.js";
import { WeatherService } from "./services/weather-service.js";
import { McpRegistry } from "./services/mcp-registry.js";
import { AgentScheduler } from "./services/agent-scheduler.js";
import { SchedulerMcpAdapter } from "./services/scheduler-mcp-adapter.js";
import { ToolExecutor } from "./services/tool-executor.js";
import { MemoryService } from "./services/memory.js";
import {
  buildPrompt,
  clearConsole,
  clearStatusLine,
  printAgentAnswer,
  printAnswerUsage,
  printOperationUsage,
  printWelcome,
  printWorkflowAutoStart,
  printWorkflowBlocked,
  printWorkflowProgress,
  printWorkflowRejected,
  printWorkflowStageResult,
  printWorkflowStatus,
} from "./services/cli-renderer.js";
import { loadSystemPrompt } from "./services/prompt-loader.js";
import { RequestLogger } from "./services/request-logger.js";
import { TokenAccountingService } from "./services/token-accounting.js";
import { TaskWorkflowService } from "./services/task-workflow.js";
import { TaskPolicyService } from "./services/task-policy.js";
import { RagService } from "./services/rag-service.js";

dotenv.config({ quiet: true });

const startedAt = new Date();
const memoryPromptPath = resolve(agentConfig.memoryPromptFile);
const historyPath = resolve(agentConfig.historyFile);
const usagePath = resolve(agentConfig.usageFile);
const requestLogPath = resolve(agentConfig.requestLogFile);
const memoryPath = resolve(agentConfig.memoryFile);

const VERBOSE_STATUS = process.env.VERBOSE_STATUS === "1" || process.argv.includes("--verbose");

async function main() {
  const workflowStatusReporter = (title, detail = "") => {
    if (VERBOSE_STATUS) {
      const text = detail ? `${title}: ${detail}` : title;
      console.log(`  ⏳ ${text}`);
    } else {
      printWorkflowProgress(title, detail);
    }
  };
  const memoryPrompt = await loadSystemPrompt(memoryPromptPath);
  const history = new HistoryService(historyPath, agentConfig.storage);
  await history.load();

  const tokenAccounting = new TokenAccountingService({
    usagePath,
    model: agentConfig.model,
    pricing: agentConfig.pricing,
    storage: agentConfig.storage,
  });
  await tokenAccounting.load();

  const fileContext = new FileContextService({
    cwd: process.cwd(),
    config: agentConfig.files,
  });

  const weatherService = new WeatherService({
    command: process.env.WEATHER_MCP_COMMAND || "",
    args: process.env.WEATHER_MCP_ARGS || "",
    cwd: process.cwd(),
    env: process.env,
  });

  const mcpRegistry = new McpRegistry({
    configPath: resolve("config/mcp-servers.json"),
    cwd: process.cwd(),
  });
  await mcpRegistry.load();

  const requestLogger = new RequestLogger({
    filePath: requestLogPath,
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
    payloadFormat: agentConfig.payloadFormat?.memory,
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

  const taskPolicy = new TaskPolicyService({
    memory,
  });

  const taskWorkflow = new TaskWorkflowService({
    llm,
    memory,
    agentRegistry,
    taskPolicy,
    payloadFormat: agentConfig.payloadFormat?.workflow,
    statusReporter: workflowStatusReporter,
  });

  const scheduler = new AgentScheduler({
    weatherService,
    dataDir: resolve("data"),
  });
  scheduler.load();
  scheduler.start();

  const toolExecutor = new ToolExecutor(
    [
      { name: "weather",   service: weatherService },
      { name: "scheduler", service: new SchedulerMcpAdapter(scheduler) },
      ...mcpRegistry.getEnabledServices(),
    ],
    { memory, weatherService },
  );
  await toolExecutor.initialize();

  const ragService = new RagService();
  const ragInitResult = await ragService.initialize();
  if (ragInitResult.ok) {
    console.log(`RAG загружен: ${ragInitResult.chunks} чанков. Включите командой /rag on`);
  } else {
    console.log(`RAG недоступен: ${ragInitResult.error}`);
  }

  const agent = new AssistantAgent({
    config: agentConfig,
    llm,
    tokenAccounting,
    memory,
    contextAssembler,
    agentRegistry,
    taskWorkflow,
    taskPolicy,
    statusReporter: workflowStatusReporter,
    toolExecutor,
    ragService,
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
    taskWorkflow,
    weatherService,
    toolExecutor,
    mcpRegistry,
    ragService,
    startedAt,
  });
  commandRouter._llm = llm;

  const rl = readline.createInterface({
    input,
    output,
    prompt: "> ",
  });

  function promptUser() {
    rl.setPrompt(
      buildPrompt(
        tokenAccounting,
        agentRegistry.getActiveAgent(),
        taskWorkflow.getStatus(),
      ),
    );
    rl.prompt();
  }

  async function shutdown() {
    await history.save();
    await memory.save();
    scheduler.stop();
    await weatherService.close();
    await mcpRegistry.close();
    ragService.close();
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
      clearStatusLine();

      if (result.type === "workflow-blocked") {
        printWorkflowBlocked();
        console.log(result.message);
        promptUser();
        continue;
      }

      if (result.type === "workflow-rejected") {
        printWorkflowRejected(result);
        promptUser();
        continue;
      }

      if (result.type === "workflow-routing-error") {
        console.log("");
        console.log("=== Workflow Routing Error ===");
        console.log(result.message);
        console.log("");
        promptUser();
        continue;
      }

      if (result.type === "workflow-stage") {
        printWorkflowAutoStart(result.task.title);
        if (result.workflowNotice) {
          console.log(result.workflowNotice);
          console.log("");
        }
        printOperationUsage(result.startResult.accountingRecord, "Оркестрация задачи");
        printWorkflowStageResult(result.stageResult);
        printOperationUsage(result.stageResult.accountingRecord, `Этап ${result.stageResult.stage} workflow`);
        printWorkflowStatus(result.workflowStatus);
        promptUser();
        continue;
      }

      if (result.type === "memory-updated") {
        printAgentAnswer(result.answer, agentRegistry.getActiveAgent());
        promptUser();
        continue;
      }

      if (result.type === "workflow-start-pending") {
        printWorkflowAutoStart(result.task.title);
        if (result.workflowNotice) {
          console.log(result.workflowNotice);
          console.log("");
        }
        printOperationUsage(result.startResult.accountingRecord, "Оркестрация задачи");
        printWorkflowStatus(result.workflowStatus);
        promptUser();
        continue;
      }

      if (result.calledTools?.length) {
        console.log(`🔧 ${result.calledTools.join(" → ")}`);
      }
      printAgentAnswer(result.answer, agentRegistry.getActiveAgent());
      printAnswerUsage(tokenAccounting.getLastRecord());
      console.log("");
    } catch (error) {
      clearStatusLine();
      console.error(`Ошибка: ${error.message}`);
    }

    promptUser();
  }
}

main().catch((error) => {
  console.error(`Ошибка запуска: ${error.message}`);
  process.exit(1);
});
