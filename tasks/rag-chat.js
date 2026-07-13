#!/usr/bin/env node
/**
 * День 25 — Мини-чат с RAG + памятью задачи
 *
 * Запуск: node tasks/rag-chat.js
 *
 * Каждый ответ:
 *   - ищет релевантные чанки через RAG (full pipeline)
 *   - отвечает с учётом истории диалога
 *   - выводит источники
 *   - обновляет память задачи (goal / constraints / clarified_terms)
 *
 * Команды:
 *   /state   — показать текущую память задачи
 *   /history — показать историю диалога
 *   /clear   — сбросить историю и память
 *   /exit    — выход
 */

import * as readline from "node:readline/promises";
import { resolve } from "node:path";
import { RagService } from "../services/rag-service.js";
import { LlmService } from "../services/llm.js";
import { agentConfig } from "../config/agent-config.js";
import dotenv from "dotenv";
dotenv.config({ quiet: true });

const hr = (ch = "─", n = 68) => ch.repeat(n);

// ── Начальное состояние памяти задачи ────────────────────────────────────────

function emptyState() {
  return { goal: null, constraints: [], clarified_terms: {} };
}

// ── Обновление памяти задачи ──────────────────────────────────────────────────

async function updateTaskState(state, history, llm) {
  if (history.length < 2) return state;

  // Берём последние 6 сообщений чтобы не тратить лишние токены
  const recent = history
    .slice(-6)
    .map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.content}`)
    .join("\n");

  try {
    const res = await llm.request({
      messages: [
        {
          role: "system",
          content:
            "Извлеки состояние задачи из диалога. Верни ТОЛЬКО валидный JSON:\n" +
            '{"goal": "цель диалога одной фразой или null", "constraints": ["список ограничений/условий"], "clarified_terms": {"термин": "уточнение"}}\n' +
            "Если ничего нет — верни null для goal, [] для constraints, {} для clarified_terms.",
        },
        { role: "user", content: recent },
      ],
      prompt: "extract task state",
      operation: "rag-chat-state",
    });

    const text = res.text
      .trim()
      .replace(/^```json\n?/, "")
      .replace(/\n?```$/, "");
    const parsed = JSON.parse(text);
    return {
      goal: parsed.goal ?? state.goal,
      constraints: parsed.constraints?.length
        ? parsed.constraints
        : state.constraints,
      clarified_terms: {
        ...state.clarified_terms,
        ...(parsed.clarified_terms ?? {}),
      },
    };
  } catch {
    return state;
  }
}

// ── Системный промпт для основного ответа ─────────────────────────────────────

function buildSystemPrompt(ragContext, state) {
  const parts = ["Ты помощник по технической документации Infinet Wireless."];

  const hasState =
    state.goal ||
    state.constraints.length ||
    Object.keys(state.clarified_terms).length;
  if (hasState) {
    parts.push("\n── Память задачи ──");
    if (state.goal) parts.push(`Цель диалога: ${state.goal}`);
    if (state.constraints.length)
      parts.push(`Ограничения: ${state.constraints.join("; ")}`);
    if (Object.keys(state.clarified_terms).length) {
      const terms = Object.entries(state.clarified_terms)
        .map(([k, v]) => `${k} = ${v}`)
        .join("; ");
      parts.push(`Уточнённые термины: ${terms}`);
    }
  }

  if (ragContext) {
    parts.push("\n── Релевантные фрагменты документации ──");
    parts.push(ragContext);
  }

  parts.push(
    "\nОтвечай кратко и по делу, опираясь на документацию и историю диалога.",
  );
  return parts.join("\n");
}

// ── Вывод источников ──────────────────────────────────────────────────────────

function printSources(chunks) {
  if (!chunks.length) return;
  const seen = new Set();
  const unique = chunks.filter((c) => {
    if (seen.has(c.title)) return false;
    seen.add(c.title);
    return true;
  });
  console.log("\nИсточники:");
  for (const c of unique) {
    const score = (c.score * 100).toFixed(0);
    console.log(
      `  • [${score}%] ${c.title}${c.section ? ` › ${c.section}` : ""}`,
    );
  }
}

// ── Вывод памяти задачи ───────────────────────────────────────────────────────

function printState(state) {
  console.log("\n── Память задачи ──────────────────────────────────────");
  console.log(`  Цель:       ${state.goal ?? "(не определена)"}`);
  console.log(
    `  Ограничения: ${state.constraints.length ? state.constraints.join("; ") : "(нет)"}`,
  );
  const terms = Object.entries(state.clarified_terms);
  if (terms.length) {
    console.log("  Термины:");
    for (const [k, v] of terms) console.log(`    ${k} → ${v}`);
  } else {
    console.log("  Термины:    (нет)");
  }
  console.log(hr());
}

// ── Главный цикл ──────────────────────────────────────────────────────────────

async function main() {
  console.log(hr("═"));
  console.log("  День 25 — Мини-чат с RAG + памятью задачи");
  console.log("  Команды: /state  /history  /clear  /exit");
  console.log(hr("═"));

  const rag = new RagService();
  const init = await rag.initialize();
  if (!init.ok) {
    console.error("RAG не инициализирован:", init.error);
    process.exit(1);
  }
  console.log(
    `RAG: ${init.chunks} чанков | BGE: ${init.bgeAvailable ? "доступен" : "heuristic"}\n`,
  );

  const llm = new LlmService({
    apiKey: process.env.DEEPSEEK_KEY || process.env.OPENAI_API_KEY,
    baseURL: process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com",
    model: agentConfig.model,
    maxOutputTokens: agentConfig.maxOutputTokens,
  });

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  let history = []; // [{role, content}]
  let state = emptyState();

  while (true) {
    const input = (await rl.question("\nВы: ")).trim();
    if (!input) continue;

    // ── Команды ───────────────────────────────────────────────────────────────
    if (input === "/exit") {
      console.log("Выход.");
      break;
    }
    if (input === "/clear") {
      history = [];
      state = emptyState();
      console.log("История и память сброшены.");
      continue;
    }
    if (input === "/state") {
      printState(state);
      continue;
    }
    if (input === "/history") {
      if (!history.length) {
        console.log("История пуста.");
        continue;
      }
      console.log("\n── История диалога ────────────────────────────────────");
      for (const m of history)
        console.log(
          `[${m.role}] ${m.content.slice(0, 120)}${m.content.length > 120 ? "…" : ""}`,
        );
      console.log(hr());
      continue;
    }

    // ── RAG: поиск чанков ────────────────────────────────────────────────────
    let chunks = [];
    try {
      const { result } = await rag.searchFull(input, {
        mode: "full",
        llm,
        enableRewrite: true,
        enableRerank: true,
      });
      chunks = result;
    } catch (err) {
      console.log(`[RAG ошибка: ${err.message}]`);
    }

    const ragContext = rag.buildContext(chunks);
    const systemPrompt = buildSystemPrompt(ragContext, state);

    // ── LLM: ответ с историей ────────────────────────────────────────────────
    history.push({ role: "user", content: input });

    let answer = "";
    try {
      const res = await llm.request({
        messages: [{ role: "system", content: systemPrompt }, ...history],
        prompt: input,
        operation: "rag-chat",
      });
      answer = res.text;
    } catch (err) {
      answer = `Ошибка: ${err.message}`;
    }

    history.push({ role: "assistant", content: answer });

    // ── Вывод ─────────────────────────────────────────────────────────────────
    console.log(`\n${hr()}`);
    console.log(`Ассистент:\n${answer}`);
    printSources(chunks);
    console.log(hr());

    // ── Обновление памяти задачи (фоново, не блокирует чат) ───────────────────
    updateTaskState(state, history, llm)
      .then((s) => {
        state = s;
      })
      .catch(() => {});
  }

  rl.close();
  rag.close();
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
