import test from "node:test";
import assert from "node:assert/strict";
import { RagAnswerService } from "../services/rag-answer-service.js";

test("rag answer service combines retrieved chunks with llm answer", async () => {
  const ragService = {
    isEnabled() {
      return true;
    },
    pipelineMode: "full",
    finalK: 2,
    async searchFull(question, { mode, llm, finalK }) {
      return {
        mode,
        result: [
          {
            title: "SNMP Guide",
            section: "Communities",
            chunk_type: "text",
            score: 0.91,
            text: "Use read-only community for monitoring.",
          },
        ],
        candidates: [],
      };
    },
    buildContext(chunks) {
      return chunks.map((c) => c.text).join("\n");
    },
  };

  const llm = {
    getRuntimeInfo() {
      return { provider: "ollama-native", model: "qwen2.5:7b" };
    },
    async request({ messages, options }) {
      assert.match(messages[0].content, /Use read-only community/);
      assert.match(messages[0].content, /только на найденные фрагменты/i);
      assert.equal(options.numCtx, 8192);
      return {
        text: "Настройте read-only community для мониторинга.",
        usage: { prompt_tokens: 10, completion_tokens: 8, total_tokens: 18 },
      };
    },
  };

  const service = new RagAnswerService({ ragService });
  const result = await service.answer("Как настроить SNMP?", llm, {
    answerStyle:
      "Опирайся только на найденные фрагменты. Если данных не хватает, явно скажи об этом.",
    llmOptions: {
      numCtx: 8192,
    },
  });

  assert.equal(result.ok, true);
  assert.equal(result.provider, "ollama-native");
  assert.equal(result.model, "qwen2.5:7b");
  assert.match(result.answer, /read-only community/);
  assert.equal(result.chunks.length, 1);
});
