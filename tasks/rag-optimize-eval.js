#!/usr/bin/env node
import dotenv from "dotenv";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { agentConfig } from "../config/agent-config.js";
import { createLlmProfileFactory } from "../services/llm-profile-factory.js";
import { LocalLlmOptimizer } from "../services/local-llm-optimizer.js";
import { RagOptimizationService } from "../services/rag-optimization-service.js";
import { RagService } from "../services/rag-service.js";

dotenv.config({ quiet: true });

async function main() {
  const rag = new RagService();
  const init = await rag.initialize();
  if (!init.ok) {
    throw new Error(`RAG не инициализирован: ${init.error}`);
  }

  const optimizer = new LocalLlmOptimizer({
    filePath: resolve(agentConfig.localLlmOptimizationFile),
    storage: agentConfig.storage,
    defaultModel: process.env.LOCAL_LLM_MODEL || "qwen2.5:7b",
  });
  await optimizer.load();

  const factory = createLlmProfileFactory();
  const service = new RagOptimizationService({
    ragService: rag,
    profileFactory: factory,
    optimizer,
  });

  const evalData = JSON.parse(
    await readFile(resolve("tasks/rag-eval.json"), "utf-8"),
  );
  const result = await service.evaluateDataset(evalData);

  console.log("Day 29 local optimization eval");
  console.log(
    `BASELINE  latency=${result.summary.baseline.avgLatencyMs} ms | tokens=${result.summary.baseline.avgTokens} | quality=${result.summary.baseline.avgQuality.toFixed(3)}`,
  );
  console.log(
    `OPTIMIZED latency=${result.summary.optimized.avgLatencyMs} ms | tokens=${result.summary.optimized.avgTokens} | quality=${result.summary.optimized.avgQuality.toFixed(3)}`,
  );

  rag.close();
}

main().catch((error) => {
  console.error(`Ошибка: ${error.message}`);
  process.exit(1);
});
