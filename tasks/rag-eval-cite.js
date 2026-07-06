#!/usr/bin/env node
/**
 * Прогон /rag cite для всех 10 контрольных вопросов.
 * Запуск: node tasks/rag-eval-cite.js
 */

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { RagService } from "../services/rag-service.js";
import { LlmService } from "../services/llm.js";
import { agentConfig } from "../config/agent-config.js";
import dotenv from "dotenv";
dotenv.config({ quiet: true });

const hr = (ch = "─", n = 70) => ch.repeat(n);

async function main() {
  const evalData = JSON.parse(await readFile(resolve("tasks/rag-eval.json"), "utf-8"));
  const questions = evalData.questions;

  const rag = new RagService();
  const init = await rag.initialize();
  if (!init.ok) { console.error("RAG не инициализирован:", init.error); process.exit(1); }
  console.log(`RAG: ${init.chunks} чанков | BGE: ${init.bgeAvailable ? "доступен" : "недоступен (heuristic)"}\n`);

  const llm = new LlmService({
    apiKey: process.env.DEEPSEEK_KEY || process.env.OPENAI_API_KEY,
    baseURL: process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com",
    model: agentConfig.model,
    maxOutputTokens: agentConfig.maxOutputTokens,
  });

  let withAnswer = 0, withSources = 0, withQuotes = 0, lowConf = 0;

  for (const q of questions) {
    console.log(`\n${hr("═")}`);
    console.log(`[${q.id}/10] ${q.question}`);
    console.log(hr("═"));

    try {
      const result = await rag.searchWithCitations(q.question, llm);

      if (result.lowConfidence) {
        console.log("  ⚠ Низкая релевантность (не знаю)");
        lowConf++;
      }

      console.log(`\nОтвет:\n${result.answer}`);

      if (result.quotes?.length) {
        console.log("\nЦитаты:");
        for (const qt of result.quotes) console.log(`  « ${qt} »`);
        withQuotes++;
      }

      if (result.sources?.length) {
        console.log("\nИсточники:");
        for (const s of result.sources) {
          console.log(`  • ${s.title}`);
          if (s.url) console.log(`    ${s.url}`);
        }
        withSources++;
      }

      if (result.answer?.length > 10) withAnswer++;

    } catch (err) {
      console.log(`Ошибка: ${err.message}`);
    }
  }

  console.log(`\n${hr("═")}`);
  console.log("ИТОГО");
  console.log(hr("═"));
  const n = questions.length;
  console.log(`  Ответ присутствует:    ${withAnswer}/${n}`);
  console.log(`  Источники указаны:     ${withSources}/${n}`);
  console.log(`  Цитаты есть:           ${withQuotes}/${n}`);
  console.log(`  Низкая релевантность:  ${lowConf}/${n}`);

  rag.close();
}

main().catch(err => { console.error(err.message); process.exit(1); });
