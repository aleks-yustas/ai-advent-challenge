import OpenAI from "openai";

export class LlmService {
  constructor({
    apiKey,
    baseURL,
    model,
    tokenAccounting,
    requestLogger = null,
    deepseekConfig = {},
    maxOutputTokens,
  }) {
    if (!apiKey) {
      throw new Error(
        "API key is missing. Set DEEPSEEK_KEY or OPENAI_API_KEY in .env.",
      );
    }

    this.model = model;
    this.tokenAccounting = tokenAccounting;
    this.requestLogger = requestLogger;
    this.deepseekConfig = deepseekConfig;
    this.maxOutputTokens = maxOutputTokens;
    this.client = new OpenAI({
      apiKey,
      baseURL,
    });
  }

  resolveOptions(options = {}) {
    return {
      model: options.model || this.model,
      stream: options.stream ?? this.deepseekConfig.stream ?? false,
      maxTokens: options.maxTokens ?? this.maxOutputTokens,
      reasoningEffort:
        options.reasoningEffort ?? this.deepseekConfig.reasoningEffort,
      temperature: options.temperature ?? this.deepseekConfig.temperature ?? 0.2,
      topP: options.topP ?? this.deepseekConfig.topP ?? 1,
      topK: options.topK ?? this.deepseekConfig.topK ?? 40,
      thinking: options.thinking ?? this.deepseekConfig.thinking,
    };
  }

  buildPayload(messages, options) {
    return {
      model: options.model,
      messages,
      stream: options.stream,
      max_tokens: options.maxTokens,
      reasoning_effort: options.reasoningEffort,
      temperature: options.temperature,
      top_p: options.topP,
      extra_body: {
        thinking: options.thinking,
      },
    };
  }

  async request({
    messages,
    prompt = "",
    operation = "llm-request",
    preflight = null,
    options = {},
    agent = null,
    requestParts = [],
  }) {
    const resolvedOptions = this.resolveOptions(options);
    const ignoredOptions = [];

    if (resolvedOptions.topK !== undefined && resolvedOptions.topK !== null) {
      ignoredOptions.push("top_k");
    }

    const actualPreflight =
      preflight ||
      this.tokenAccounting?.inspectMessages({
        prompt,
        messages,
      }) ||
      null;

    const startedAt = Date.now();

    try {
      const response = await this.client.chat.completions.create(
        this.buildPayload(messages, resolvedOptions),
      );
      const text = response.choices?.[0]?.message?.content || "";
      const usage = response.usage || null;
      const accountingRecord = this.tokenAccounting
        ? await this.tokenAccounting.recordSuccess({
            model: resolvedOptions.model,
            prompt: prompt || operation,
            responseText: text,
            usage,
            preflight: actualPreflight,
            agent,
          })
        : null;

      if (this.requestLogger) {
        await this.requestLogger.log({
          operation,
          prompt: prompt || operation,
          model: resolvedOptions.model,
          agent,
          messages,
          parts:
            requestParts.length > 0
              ? requestParts
              : messages.map((message, index) => ({
                  key: `message-${index + 1}`,
                  label: `Message ${index + 1}`,
                  category: message.role === "system" ? "system" : "message",
                  role: message.role,
                  content: message.content,
                })),
          preflight: actualPreflight,
          options: resolvedOptions,
          status: "success",
          usage,
          durationMs: Date.now() - startedAt,
        });
      }

      return {
        text,
        usage,
        options: resolvedOptions,
        preflight: actualPreflight,
        accountingRecord,
        ignoredOptions,
      };
    } catch (error) {
      if (this.requestLogger) {
        await this.requestLogger.log({
          operation,
          prompt: prompt || operation,
          model: resolvedOptions.model,
          agent,
          messages,
          parts:
            requestParts.length > 0
              ? requestParts
              : messages.map((message, index) => ({
                  key: `message-${index + 1}`,
                  label: `Message ${index + 1}`,
                  category: message.role === "system" ? "system" : "message",
                  role: message.role,
                  content: message.content,
                })),
          preflight: actualPreflight,
          options: resolvedOptions,
          status: "failure",
          error,
          durationMs: Date.now() - startedAt,
        });
      }

      if (this.tokenAccounting) {
        await this.tokenAccounting.recordFailure({
          model: resolvedOptions.model,
          prompt: prompt || operation,
          preflight: actualPreflight,
          error,
          agent,
        });
      }

      throw error;
    }
  }

  async generate(messages, options = {}) {
    const response = await this.request({
      messages,
      options,
    });

    return {
      text: response.text,
      usage: response.usage,
      preflight: response.preflight,
      accountingRecord: response.accountingRecord,
      options: response.options,
      ignoredOptions: response.ignoredOptions,
    };
  }

  extractJson(text) {
    const match = String(text).match(/\{[\s\S]*\}/);

    if (!match) {
      throw new Error("Не удалось извлечь JSON из ответа LLM.");
    }

    return JSON.parse(match[0]);
  }

  async requestJson({
    messages,
    prompt = "",
    operation = "llm-json-request",
    preflight = null,
    options = {},
    agent = null,
    normalize = (value) => value,
    requestParts = [],
  }) {
    const response = await this.request({
      messages,
      prompt,
      operation,
      preflight,
      options,
      agent,
      requestParts,
    });
    const parsed = this.extractJson(response.text);

    return {
      ...response,
      parsed,
      data: normalize(parsed),
    };
  }
}
