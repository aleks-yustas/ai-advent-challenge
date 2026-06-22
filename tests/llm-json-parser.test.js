import test from "node:test";
import assert from "node:assert/strict";
import { LlmService } from "../services/llm.js";

function createLlmService() {
  return new LlmService({
    apiKey: "test-key",
    baseURL: "https://example.com",
    model: "test-model",
    tokenAccounting: null,
    requestLogger: null,
    deepseekConfig: {},
    maxOutputTokens: 1024,
  });
}

test("extractJson parses fenced json", () => {
  const llm = createLlmService();
  const parsed = llm.extractJson('```json\n{"summary":"ok"}\n```');
  assert.deepEqual(parsed, { summary: "ok" });
});

test("extractJson repairs raw newlines inside string values", () => {
  const llm = createLlmService();
  const parsed = llm.extractJson(`{
    "summary": "line 1
line 2",
    "executionPrompt": "first
second"
  }`);

  assert.equal(parsed.summary, "line 1\nline 2");
  assert.equal(parsed.executionPrompt, "first\nsecond");
});
