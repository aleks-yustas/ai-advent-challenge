#!/usr/bin/env node
/**
 * Прогон /rag compare для всех 10 контрольных вопросов.
 * Запуск: node tasks/rag-compare-all.js
 */

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { RagService } from "../services/rag-service.js";
import { LlmService } from "../services/llm.js";
import { agentConfig } from "../config/agent-config.js";
import dotenv from "dotenv";
dotenv.config({ quiet: true });

const SYS =
  "Ты помощник по технической документации Infinet Wireless. Используй предоставленный контекст. Отвечай кратко — 2-4 предложения или короткий список.";
const hr = (ch = "─", n = 70) => ch.repeat(n);

async function main() {
  const evalData = JSON.parse(
    await readFile(resolve("tasks/rag-eval.json"), "utf-8"),
  );
  const questions = evalData.questions;

  const rag = new RagService();
  const init = await rag.initialize();
  if (!init.ok) {
    console.error("RAG не инициализирован:", init.error);
    process.exit(1);
  }
  console.log(
    `RAG: ${init.chunks} чанков | BGE: ${init.bgeAvailable ? "доступен" : "недоступен (heuristic)"}\n`,
  );

  const llm = new LlmService({
    apiKey: process.env.DEEPSEEK_KEY || process.env.OPENAI_API_KEY,
    baseURL: process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com",
    model: agentConfig.model,
    maxOutputTokens: agentConfig.maxOutputTokens,
  });

  const summary = [];

  for (const q of questions) {
    console.log(`\n${hr("═")}`);
    console.log(`[${q.id}/10] ${q.question}`);
    console.log(hr("═"));

    const row = { id: q.id, question: q.question, baseline: null, full: null };

    // ── 1. baseline ──────────────────────────────────────────────────────────
    console.log(`\n${hr()} `);
    console.log("1. RAG baseline (только cosine)");
    console.log(hr());
    try {
      const { result } = await rag.searchFull(q.question, {
        mode: "baseline",
        llm,
        enableRewrite: false,
        enableRerank: false,
      });
      console.log(`Чанков: ${result.length}`);
      for (const c of result) {
        console.log(
          `  [${(c.score * 100).toFixed(1)}%] ${c.title}${c.section ? ` › ${c.section}` : ""} (${c.chunk_type})`,
        );
      }
      const r = await llm.request({
        messages: [
          {
            role: "system",
            content: `${SYS}\n\nКонтекст:\n${rag.buildContext(result)}`,
          },
          { role: "user", content: q.question },
        ],
        prompt: q.question,
        operation: "rag-compare-all-baseline",
      });
      console.log(`\n${r.text}`);
      row.baseline = r.text;
    } catch (err) {
      console.log(`Ошибка: ${err.message}`);
    }

    // ── 2. full ───────────────────────────────────────────────────────────────
    console.log(`\n${hr()} `);
    console.log("2. RAG full (rewrite + filter + rerank)");
    console.log(hr());
    try {
      const { result, rewrittenQuery, stats } = await rag.searchFull(
        q.question,
        {
          mode: "full",
          llm,
          enableRewrite: true,
          enableRerank: true,
        },
      );
      if (rewrittenQuery !== q.question)
        console.log(`Запрос переписан: ${rewrittenQuery}`);
      console.log(
        `Retrieve: ${stats.retrieveN} → -${stats.filteredOut} → итого: ${result.length} (BGE: ${stats.bgeUsed ? "да" : "heuristic"})`,
      );
      for (const c of result) {
        console.log(
          `  [${(c.score * 100).toFixed(1)}%] ${c.title}${c.section ? ` › ${c.section}` : ""} (${c.chunk_type})`,
        );
      }
      const r = await llm.request({
        messages: [
          {
            role: "system",
            content: `${SYS}\n\nКонтекст:\n${rag.buildContext(result)}`,
          },
          { role: "user", content: q.question },
        ],
        prompt: q.question,
        operation: "rag-compare-all-full",
      });
      console.log(`\n${r.text}`);
      row.full = r.text;
    } catch (err) {
      console.log(`Ошибка: ${err.message}`);
    }

    // Простая эвристика: есть ли в ответе признак «нет информации»
    const noInfoMarkers = [
      "нет информации",
      "нет прямой",
      "не описана",
      "не содержит",
      "обратитесь",
      "не найден",
      "отсутствует",
    ];
    row.baselineHasAnswer = row.baseline
      ? !noInfoMarkers.some((m) => row.baseline.toLowerCase().includes(m))
      : false;
    row.fullHasAnswer = row.full
      ? !noInfoMarkers.some((m) => row.full.toLowerCase().includes(m))
      : false;

    summary.push(row);
  }

  // ── Сводная таблица ──────────────────────────────────────────────────────
  console.log(`\n\n${hr("═")}`);
  console.log("СВОДНАЯ ТАБЛИЦА — наличие ответа");
  console.log(hr("═"));
  console.log(
    `${"#".padEnd(3)} ${"Вопрос".padEnd(48)} ${"baseline".padStart(9)} ${"full".padStart(6)}`,
  );
  console.log(hr());
  for (const r of summary) {
    const b = r.baselineHasAnswer ? "  ✓" : "  ✗";
    const f = r.fullHasAnswer ? "  ✓" : "  ✗";
    console.log(
      `${String(r.id).padEnd(3)} ${r.question.slice(0, 48).padEnd(48)} ${b.padStart(9)} ${f.padStart(6)}`,
    );
  }
  console.log(hr());
  const bHits = summary.filter((r) => r.baselineHasAnswer).length;
  const fHits = summary.filter((r) => r.fullHasAnswer).length;
  console.log(`Итого: baseline ${bHits}/10, full ${fHits}/10`);

  rag.close();
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
