#!/usr/bin/env node
/**
 * Сравнение режимов пайплайна RAG по 10 контрольным вопросам.
 * Метрики: Hit@K, средняя позиция релевантного чанка, латентность.
 *
 * Запуск:
 *   node tasks/rag-eval-modes.js [режим]
 *   node tasks/rag-eval-modes.js all          # все режимы
 *   node tasks/rag-eval-modes.js baseline     # один режим
 */

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { RagService, PIPELINE_MODES } from "../services/rag-service.js";
import { LlmService } from "../services/llm.js";
import { agentConfig } from "../config/agent-config.js";
import dotenv from "dotenv";
dotenv.config({ quiet: true });

const EVAL_PATH = resolve("tasks/rag-eval.json");

function hr(ch = "─", n = 68) {
  return ch.repeat(n);
}

function findHitPosition(result, expectedSources) {
  // Возвращает 1-based позицию первого чанка из ожидаемого документа, или null
  for (let i = 0; i < result.length; i++) {
    const title = (result[i].title || "").toLowerCase();
    const section = (result[i].section || "").toLowerCase();
    for (const src of expectedSources) {
      if (
        title.includes(src.toLowerCase()) ||
        section.includes(src.toLowerCase())
      ) {
        return i + 1;
      }
    }
  }
  return null;
}

async function evalMode(rag, questions, mode, llm) {
  const K = rag.finalK;
  const rows = [];
  let totalLatency = 0;

  for (const q of questions) {
    const t0 = Date.now();
    const { result, stats } = await rag.searchFull(q.question, {
      mode,
      llm,
      enableRewrite: mode !== "baseline",
      enableRerank: mode === "rerank" || mode === "full",
    });
    const latency = Date.now() - t0;
    totalLatency += latency;

    const pos = findHitPosition(result, q.expected_sources);
    rows.push({
      id: q.id,
      question: q.question,
      hitPos: pos, // null если не нашли
      hit: pos !== null,
      latency,
      stats,
    });
  }

  const hits = rows.filter((r) => r.hit).length;
  const positions = rows.filter((r) => r.hitPos).map((r) => r.hitPos);
  const meanPos = positions.length
    ? (positions.reduce((a, b) => a + b, 0) / positions.length).toFixed(1)
    : "—";
  const hitRate = ((hits / questions.length) * 100).toFixed(0);
  const avgLatency = Math.round(totalLatency / questions.length);

  return { mode, rows, hits, hitRate, meanPos, avgLatency, K };
}

function printModeResult({
  mode,
  rows,
  hits,
  hitRate,
  meanPos,
  avgLatency,
  K,
}) {
  console.log(`\n${hr("═")}`);
  console.log(
    `Режим: ${mode.toUpperCase()} | Hit@${K}: ${hits}/${rows.length} (${hitRate}%) | Средняя позиция: ${meanPos} | Латентность: ${avgLatency} мс`,
  );
  console.log(hr());
  for (const r of rows) {
    const pos = r.hitPos ? `pos:${r.hitPos}` : "miss";
    const bge = r.stats.bgeUsed ? ` bge:${r.stats.latency.bgeMs}мс` : "";
    console.log(
      `  [${r.id}] ${pos.padEnd(6)} ${r.latency}мс${bge}  ${r.question.slice(0, 55)}`,
    );
  }
}

function printSummaryTable(results) {
  console.log(`\n${hr("═")}`);
  console.log("СВОДНАЯ ТАБЛИЦА");
  console.log(hr("═"));
  console.log(
    `${"Режим".padEnd(14)} ${"Hit@K".padStart(6)} ${"Позиция".padStart(8)} ${"Латентность".padStart(12)} ${"BGE".padStart(4)}`,
  );
  console.log(hr());
  for (const r of results) {
    const bge = ["rerank", "full"].includes(r.mode) ? "да" : "нет";
    console.log(
      `${r.mode.padEnd(14)} ${(r.hitRate + "%").padStart(6)} ${String(r.meanPos).padStart(8)} ${(r.avgLatency + " мс").padStart(12)} ${bge.padStart(4)}`,
    );
  }
  console.log(hr());

  // ADR-вывод
  const best = results.reduce((a, b) =>
    parseInt(a.hitRate) >= parseInt(b.hitRate) ? a : b,
  );
  const fastest = results.reduce((a, b) =>
    a.avgLatency <= b.avgLatency ? a : b,
  );
  console.log(`\nЛучший hit rate:  ${best.mode} (${best.hitRate}%)`);
  console.log(`Самый быстрый:    ${fastest.mode} (${fastest.avgLatency} мс)`);
}

async function main() {
  const modeArg = process.argv[2] || "all";
  const modes = modeArg === "all" ? PIPELINE_MODES : [modeArg];

  if (!PIPELINE_MODES.includes(modes[0])) {
    console.error(`Неизвестный режим: ${modes[0]}`);
    console.error(`Доступные: all, ${PIPELINE_MODES.join(", ")}`);
    process.exit(1);
  }

  const evalData = JSON.parse(await readFile(EVAL_PATH, "utf-8"));
  const questions = evalData.questions;

  const rag = new RagService();
  const initResult = await rag.initialize();
  if (!initResult.ok) {
    console.error(`RAG не инициализирован: ${initResult.error}`);
    process.exit(1);
  }

  console.log(
    `RAG: ${initResult.chunks} чанков | BGE: ${initResult.bgeAvailable ? "доступен" : "недоступен (fallback на эвристику)"}`,
  );
  console.log(
    `Вопросов: ${questions.length} | Режимы: ${modes.join(", ")} | retrieveN: ${rag.retrieveN} | finalK: ${rag.finalK} | threshold: ${rag.threshold}`,
  );

  const llm = new LlmService({
    apiKey: process.env.DEEPSEEK_KEY || process.env.OPENAI_API_KEY,
    baseURL: process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com",
    model: agentConfig.model,
    maxOutputTokens: agentConfig.maxOutputTokens,
  });

  const results = [];
  for (const mode of modes) {
    console.log(`\nЗапускаю режим: ${mode}...`);
    const r = await evalMode(rag, questions, mode, llm);
    printModeResult(r);
    results.push(r);
  }

  if (results.length > 1) {
    printSummaryTable(results);
  }

  rag.close();
}

main().catch((err) => {
  console.error(`Ошибка: ${err.message}`);
  process.exit(1);
});
