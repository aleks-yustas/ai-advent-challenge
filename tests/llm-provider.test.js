import test from "node:test";
import assert from "node:assert/strict";
import { LlmService } from "../services/llm.js";

test("buildPayload omits DeepSeek-only fields for ollama", () => {
  const service = new LlmService({
    apiKey: "ollama",
    baseURL: "http://127.0.0.1:11434/v1",
    model: "qwen3:8b",
    provider: "ollama",
    tokenAccounting: null,
    requestLogger: null,
    deepseekConfig: {
      reasoningEffort: "high",
      thinking: { type: "enabled" },
      temperature: 0.2,
      topP: 1,
    },
    maxOutputTokens: 4096,
  });

  const payload = service.buildPayload(
    [{ role: "user", content: "hi" }],
    service.resolveOptions(),
  );

  assert.equal(payload.reasoning_effort, undefined);
  assert.equal(payload.extra_body, undefined);
  assert.equal(payload.model, "qwen3:8b");
  assert.equal(payload.max_tokens, 4096);
});

test("buildPayload keeps DeepSeek fields for deepseek provider", () => {
  const service = new LlmService({
    apiKey: "deepseek",
    baseURL: "https://api.deepseek.com",
    model: "deepseek-v4-flash",
    provider: "deepseek",
    tokenAccounting: null,
    requestLogger: null,
    deepseekConfig: {
      reasoningEffort: "high",
      thinking: { type: "enabled" },
      temperature: 0.2,
      topP: 1,
    },
    maxOutputTokens: 4096,
  });

  const payload = service.buildPayload(
    [{ role: "user", content: "hi" }],
    service.resolveOptions(),
  );

  assert.equal(payload.reasoning_effort, "high");
  assert.deepEqual(payload.extra_body, { thinking: { type: "enabled" } });
});

test("configureRuntime switches provider and model at runtime", () => {
  const service = new LlmService({
    apiKey: "deepseek",
    baseURL: "https://api.deepseek.com",
    model: "deepseek-v4-flash",
    provider: "deepseek",
    tokenAccounting: null,
    requestLogger: null,
    deepseekConfig: {
      reasoningEffort: "high",
      thinking: { type: "enabled" },
      temperature: 0.2,
      topP: 1,
    },
    maxOutputTokens: 4096,
  });

  service.configureRuntime({
    apiKey: "ollama",
    baseURL: "http://127.0.0.1:11434/v1",
    model: "qwen3:8b",
    provider: "ollama",
    llmConfig: {
      temperature: 0.2,
      topP: 1,
    },
  });

  assert.deepEqual(service.getRuntimeInfo(), {
    provider: "ollama",
    model: "qwen3:8b",
    baseURL: "http://127.0.0.1:11434/v1",
  });

  const payload = service.buildPayload(
    [{ role: "user", content: "hi" }],
    service.resolveOptions(),
  );

  assert.equal(payload.reasoning_effort, undefined);
  assert.equal(payload.extra_body, undefined);
});

test("ollama-native request uses /api/chat and maps usage", async () => {
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: true,
      async json() {
        return {
          message: { content: "local answer" },
          prompt_eval_count: 12,
          eval_count: 7,
        };
      },
    };
  };

  try {
    const service = new LlmService({
      apiKey: "ollama",
      baseURL: "http://127.0.0.1:11434",
      model: "qwen2.5:7b",
      provider: "ollama-native",
      tokenAccounting: null,
      requestLogger: null,
      deepseekConfig: {
        numPredict: 120,
        numCtx: 8192,
        temperature: 0.2,
        topP: 0.9,
        thinking: false,
      },
      maxOutputTokens: 4096,
    });

    const result = await service.request({
      messages: [{ role: "user", content: "hi" }],
      prompt: "hi",
      operation: "test-native-ollama",
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "http://127.0.0.1:11434/api/chat");
    const body = JSON.parse(calls[0].init.body);
    assert.equal(body.model, "qwen2.5:7b");
    assert.equal(body.options.num_predict, 120);
    assert.equal(body.options.num_ctx, 8192);
    assert.equal(body.think, false);
    assert.equal(result.text, "local answer");
    assert.deepEqual(result.usage, {
      prompt_tokens: 12,
      completion_tokens: 7,
      total_tokens: 19,
    });
  } finally {
    global.fetch = originalFetch;
  }
});

test("ollama-native catalog and running models use native endpoints", async () => {
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url) => {
    calls.push(url);
    return {
      ok: true,
      async json() {
        if (String(url).endsWith("/api/tags")) {
          return {
            models: [
              { name: "qwen2.5:7b", details: { quantization_level: "Q4_K_M" } },
            ],
          };
        }
        return { models: [{ name: "qwen2.5:7b", size_vram: 123 }] };
      },
    };
  };

  try {
    const service = new LlmService({
      apiKey: "ollama",
      baseURL: "http://127.0.0.1:11434",
      model: "qwen2.5:7b",
      provider: "ollama-native",
      tokenAccounting: null,
      requestLogger: null,
      deepseekConfig: {},
      maxOutputTokens: 512,
    });

    const catalog = await service.getModelCatalog();
    const running = await service.getRunningModels();

    assert.equal(catalog[0].name, "qwen2.5:7b");
    assert.equal(running[0].size_vram, 123);
    assert.deepEqual(calls, [
      "http://127.0.0.1:11434/api/tags",
      "http://127.0.0.1:11434/api/ps",
    ]);
  } finally {
    global.fetch = originalFetch;
  }
});
