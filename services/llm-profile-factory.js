import { LlmService } from "./llm.js";
import { agentConfig } from "../config/agent-config.js";

function parseFloatOr(value, fallback) {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseIntOr(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function createLlmProfileFactory({ requestLogger = null } = {}) {
  return {
    createLocal(profile = null) {
      const model =
        profile?.model || process.env.LOCAL_LLM_MODEL || "qwen2.5:7b";
      const maxTokens = parseIntOr(
        profile?.maxTokens ?? process.env.LOCAL_LLM_MAX_OUTPUT_TOKENS,
        120,
      );
      return new LlmService({
        apiKey:
          process.env.LOCAL_LLM_API_KEY ||
          process.env.OLLAMA_API_KEY ||
          "ollama",
        baseURL:
          process.env.LOCAL_LLM_BASE_URL ||
          process.env.OLLAMA_URL ||
          "http://127.0.0.1:11434",
        model,
        provider: process.env.LOCAL_LLM_PROVIDER || "ollama-native",
        tokenAccounting: null,
        requestLogger,
        deepseekConfig: {
          stream: false,
          numPredict: parseIntOr(
            profile?.maxTokens ?? process.env.LOCAL_LLM_NUM_PREDICT,
            maxTokens,
          ),
          numCtx: parseIntOr(
            profile?.numCtx ?? process.env.LOCAL_LLM_NUM_CTX,
            12288,
          ),
          temperature: parseFloatOr(
            profile?.temperature ?? process.env.LOCAL_LLM_TEMPERATURE,
            0.2,
          ),
          topP: parseFloatOr(profile?.topP ?? process.env.LOCAL_LLM_TOP_P, 0.9),
          topK: parseIntOr(profile?.topK ?? process.env.LOCAL_LLM_TOP_K, 40),
          thinking: false,
        },
        maxOutputTokens: maxTokens,
      });
    },

    createCloud() {
      const apiKey =
        process.env.CLOUD_LLM_API_KEY ||
        process.env.DEEPSEEK_KEY ||
        process.env.OPENAI_API_KEY;
      if (!apiKey) {
        return null;
      }

      return new LlmService({
        apiKey,
        baseURL:
          process.env.CLOUD_LLM_BASE_URL ||
          process.env.DEEPSEEK_BASE_URL ||
          "https://api.deepseek.com",
        model:
          process.env.CLOUD_LLM_MODEL ||
          process.env.DEEPSEEK_MODEL ||
          agentConfig.model,
        provider: process.env.CLOUD_LLM_PROVIDER || "deepseek",
        tokenAccounting: null,
        requestLogger,
        deepseekConfig: {
          ...agentConfig.deepseek,
          stream: false,
          reasoningEffort: null,
          thinking: null,
        },
        maxOutputTokens: parseIntOr(
          process.env.CLOUD_LLM_MAX_OUTPUT_TOKENS,
          agentConfig.maxOutputTokens,
        ),
      });
    },
  };
}
