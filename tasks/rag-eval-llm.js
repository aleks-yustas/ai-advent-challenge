#!/usr/bin/env node
import dotenv from "dotenv";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { RagService } from "../services/rag-service.js";
import { RagAnswerService } from "../services/rag-answer-service.js";
import { createLlmProfileFactory } from "../services/llm-profile-factory.js";

dotenv.config({ quiet: true });

function hr(ch = "═", n = 72) {
  return ch.repeat(n);
}

function preview(text, max = 140) {
  const value = String(text || "").replace(/\s+/g, " ").trim();
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

async function main() {
  const evalData = JSON.parse(await readFile(resolve("tasks/rag-eval.json"), "utf-8"));
  const rag = new RagService();
  const init = await rag.initialize();
  if (!init.ok) {
    throw new Error(`RAG не инициализирован: ${init.error}`);
  }

  const factory = createLlmProfileFactory();
  const localLlm = factory.createLocal();
  const cloudLlm = factory.createCloud();
  const answerService = new RagAnswerService({ ragService: rag });

  console.log(hr());
  console.log(`RAG LLM eval | local=${localLlm.getRuntimeInfo().model} | cloud=${cloudLlm?.getRuntimeInfo().model || "нет"}`);
  console.log(hr());

  const summary = {
    local: { ok: 0, totalLatency: 0 },
    cloud: { ok: 0, totalLatency: 0 },
  };

  for (const q of evalData.questions) {
    console.log(`\n[${q.id}/10] ${q.question}`);
    const result = await answerService.compare(q.question, localLlm, cloudLlm);

    if (result.local?.ok) {
      summary.local.ok += 1;
      summary.local.totalLatency += result.local.totalLatencyMs;
      console.log(`LOCAL ${result.local.model} | ${result.local.totalLatencyMs} ms`);
      console.log(preview(result.local.answer));
    } else {
      console.log(`LOCAL ERROR: ${result.local?.error}`);
    }

    if (result.cloud) {
      if (result.cloud.ok) {
        summary.cloud.ok += 1;
        summary.cloud.totalLatency += result.cloud.totalLatencyMs;
        console.log(`CLOUD ${result.cloud.model} | ${result.cloud.totalLatencyMs} ms`);
        console.log(preview(result.cloud.answer));
      } else {
        console.log(`CLOUD ERROR: ${result.cloud.error}`);
      }
    }
  }

  console.log(`\n${hr()}`);
  console.log(`Local success: ${summary.local.ok}/10 | avg latency: ${summary.local.ok ? Math.round(summary.local.totalLatency / summary.local.ok) : 0} ms`);
  if (cloudLlm) {
    console.log(`Cloud success: ${summary.cloud.ok}/10 | avg latency: ${summary.cloud.ok ? Math.round(summary.cloud.totalLatency / summary.cloud.ok) : 0} ms`);
  }
  console.log(hr());

  rag.close();
}

main().catch((error) => {
  console.error(`Ошибка: ${error.message}`);
  process.exit(1);
});
