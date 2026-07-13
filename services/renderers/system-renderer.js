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
  console.log("/model     Текущая модель и base URL");
  console.log("/model list Список доступных моделей");
  console.log("/model use <name> Переключить модель без перезапуска");
  console.log("/provider  Текущий LLM provider");
  console.log("/provider use ollama|deepseek Переключить provider");
  console.log("/chat mode            Текущий режим чата");
  console.log("/chat mode agent      Обычный режим агента");
  console.log(
    "/chat mode local      Прямой запрос в локальную LLM без промпта SysAdmin",
  );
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
  console.log("/memory clear-working Очистить рабочую память");
  console.log("/memory clear-all Очистить всю память");
  console.log(sectionTitle("=== Tasks ==="));
  console.log("/tasks     Все задачи агента");
  console.log("/tasks open Открытые задачи");
  console.log("/tasks done Выполненные задачи");
  console.log("/task current Текущая активная задача");
  console.log("/task <id> Детали задачи");
  console.log("/task cancel <id>          Отменить задачу");
  console.log("/task status <id> <status> Обновить статус задачи");
  console.log("/task result <id> <text>   Обновить результат задачи");
  console.log(sectionTitle("=== Workflow ==="));
  console.log("/workflow status Статус state machine");
  console.log("/workflow start <id> Запустить planning для задачи");
  console.log("/workflow run Выполнить текущий этап");
  console.log(
    "/workflow approve Подтвердить завершение этапа и перейти дальше",
  );
  console.log("/workflow retry-planning Повторить planning заново");
  console.log(
    "/workflow back-planning Вернуть execution/validation в planning",
  );
  console.log("/workflow reset         Сбросить активный workflow");
  console.log(
    "/compress-history Сжать текущую историю в facts и оставить последние 5 сообщений",
  );
  console.log(sectionTitle("=== Files ==="));
  console.log("/attach-file <path> Подключить файл");
  console.log("/attach-folder <path> Подключить папку");
  console.log("/files     Подключенные файлы");
  console.log("/clear-files Очистить файловый контекст");
  console.log(sectionTitle("=== Weather MCP ==="));
  console.log("/weather tools   Список инструментов MCP сервера погоды");
  console.log("/weather now <lat> <lon> [lang]  Текущая погода");
  console.log("/weather forecast <lat> <lon> [days] [lang]  Прогноз");
  console.log("/weather summary <lat> <lon> [lang]  Краткая сводка");
  console.log(
    "/weather compare <lat1> <lon1> <lat2> <lon2> [lang]  Сравнить две точки",
  );
  console.log(sectionTitle("=== MCP Servers ==="));
  console.log("/mcp                        Список серверов");
  console.log("/mcp tools <name>           Инструменты сервера");
  console.log("/mcp add <name> --url <url> Добавить HTTP сервер");
  console.log(
    "/mcp add <name> --command <cmd> [--args '[...]']  Добавить stdio сервер",
  );
  console.log("/mcp enable <name>          Включить сервер");
  console.log("/mcp disable <name>         Отключить сервер");
  console.log("/mcp remove <name>          Удалить сервер");
  console.log("/mcp reload                 Перечитать конфиг и переподключить");
  console.log(sectionTitle("=== RAG (поиск по документации) ==="));
  console.log(
    "/rag on              Включить RAG-режим (контекст в каждый запрос)",
  );
  console.log("/rag off             Выключить");
  console.log("/rag status          Параметры, режимы, кол-во чанков");
  console.log(
    "/rag threshold <0..1>  Порог отсечения по cosine (по умолчанию 0.40)",
  );
  console.log("");
  console.log(
    "/rag mode baseline      Чистый cosine, без фильтрации и реранкинга",
  );
  console.log("/rag mode rewrite_only  + query rewriting");
  console.log("/rag mode filter        + query rewriting + threshold-фильтр");
  console.log("/rag mode rerank        + query rewriting + BGE реранкинг");
  console.log(
    "/rag mode full          + query rewriting + фильтр + BGE реранкинг",
  );
  console.log("");
  console.log("/rag vs <вопрос>        День 22: сравнение без RAG / с RAG");
  console.log(
    "/rag compare <вопрос>   День 23: без RAG / raw cosine / filter+rerank",
  );
  console.log(
    "/rag cite <вопрос>      День 24: ответ с цитатами и источниками (file://)",
  );
  console.log(
    "/rag llm status         День 28: профили local/cloud для генерации",
  );
  console.log(
    "/rag llm local          День 28: генерация RAG через локальную LLM",
  );
  console.log(
    "/rag llm cloud          День 28: генерация RAG через облачную LLM",
  );
  console.log(
    "/rag answer <вопрос>    День 28: локальный retrieval + ответ через активный RAG LLM",
  );
  console.log(
    "/rag compare-llm <вопрос> День 28: сравнение local LLM vs cloud LLM",
  );
  console.log(
    "/rag optimize status    День 29: текущий профиль оптимизации local LLM",
  );
  console.log(
    "/rag optimize presets   День 29: доступные пресеты baseline/fast/balanced/quality",
  );
  console.log("/rag optimize use <preset> День 29: применить preset");
  console.log(
    "/rag optimize set <param> <value> День 29: вручную менять temperature/max_tokens/num_ctx/top_p/top_k",
  );
  console.log(
    "/rag optimize template <name> День 29: шаблон ответа default|concise|grounded|structured",
  );
  console.log(
    "/rag optimize model <tag> День 29: смена локальной модели/квантизации",
  );
  console.log(
    "/rag optimize compare <вопрос> День 29: baseline vs optimized на одном вопросе",
  );
  console.log("");
  console.log("/rag eval               Прогон 10 контрольных вопросов");
  console.log(
    "/rag eval-vs            Прогон 10 вопросов: без RAG vs с RAG (+ chunk id)",
  );
  console.log(
    "/rag eval-cite          Прогон 10 вопросов с цитатами и статистикой",
  );
  console.log(
    "/rag eval-modes [режим] Сравнение режимов пайплайна: Hit@K, позиция, латентность",
  );
  console.log(
    "/rag eval-llm           День 28: стабильность и скорость local/cloud на 10 вопросах",
  );
  console.log(
    "/rag optimize eval      День 29: baseline vs optimized на 10 контрольных вопросах",
  );
  console.log(
    "/rag chat               День 25: мини-чат с RAG + памятью задачи (отдельный процесс)",
  );
  console.log(sectionTitle("=== Service ==="));
  console.log("/clear-usage Очистить статистику токенов");
  console.log("/clear     Очистить историю");
  console.log("/exit      Выход");
  console.log("");
}

export function printInfo({
  config,
  llm = null,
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
  if (llm) {
    const runtime = llm.getRuntimeInfo();
    console.log(`Provider: ${runtime.provider}`);
    console.log(`Base URL: ${runtime.baseURL}`);
  }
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

export function printWeatherResult(title, data) {
  console.log("");
  console.log(sectionTitle(title));
  if (data?.error) {
    console.log(`Ошибка: [${data.error.code}] ${data.error.message}`);
  } else if (typeof data === "string") {
    console.log(data);
  } else {
    console.log(JSON.stringify(data, null, 2));
  }
  console.log("");
}

export function printMcpServers(servers) {
  console.log("");
  console.log(sectionTitle("=== MCP Servers ==="));
  if (!servers.length) {
    console.log("Нет подключённых серверов.");
    console.log("");
    return;
  }
  for (const s of servers) {
    const status = s.enabled
      ? colorize("✓", ANSI.green)
      : colorize("✗", ANSI.red);
    const transport = s.transport
      ? colorize(`[${s.transport}]`, ANSI.dim ?? "")
      : "";
    const addr = s.url ? ` ${s.url}` : s.command ? ` ${s.command}` : "";
    console.log(
      `${status} ${s.name}  ${transport}${addr}  (${s.toolCount} tools)`,
    );
  }
  console.log("");
  console.log("Инструменты сервера: /mcp tools <name>");
  console.log("");
}

export function printMcpTools(serverName, tools) {
  console.log("");
  console.log(sectionTitle(`=== ${serverName} tools ===`));
  if (!tools.length) {
    console.log("Инструменты не найдены.");
    console.log("");
    return;
  }
  for (const tool of tools) {
    const properties = tool.inputSchema?.properties || {};
    const required = new Set(tool.inputSchema?.required || []);
    const args = Object.entries(properties).map(([name, schema]) => {
      const type = schema?.type || "any";
      return required.has(name) ? `${name}:${type}` : `${name}?:${type}`;
    });
    console.log(`- ${tool.name}`);
    console.log(`  ${tool.description}`);
    if (args.length) console.log(`  args: ${args.join(", ")}`);
    console.log("");
  }
}

export function printWeatherTools(result) {
  const tools = Array.isArray(result?.tools) ? result.tools : [];

  console.log("");
  console.log(sectionTitle("=== Weather Tools ==="));

  if (!tools.length) {
    console.log("Инструменты не найдены.");
    console.log("");
    return;
  }

  for (const tool of tools) {
    const name = tool?.name || "unknown";
    const description = tool?.description || "Без описания.";
    const properties = tool?.inputSchema?.properties || {};
    const required = new Set(tool?.inputSchema?.required || []);
    const argEntries = Object.entries(properties);

    console.log(`- ${name}`);
    console.log(`  ${description}`);

    if (!argEntries.length) {
      console.log("  args: none");
      console.log("");
      continue;
    }

    const args = argEntries.map(([argName, schema]) => {
      const type = schema?.type || "any";
      const suffix = required.has(argName) ? "" : "?";
      return `${argName}:${type}${suffix}`;
    });

    console.log(`  args: ${args.join(", ")}`);
    console.log("");
  }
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
