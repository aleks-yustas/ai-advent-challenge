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
        "reasoningEffort" in options
          ? options.reasoningEffort
          : this.deepseekConfig.reasoningEffort,
      temperature: options.temperature ?? this.deepseekConfig.temperature ?? 0.2,
      topP: options.topP ?? this.deepseekConfig.topP ?? 1,
      topK: options.topK ?? this.deepseekConfig.topK ?? 40,
      thinking: "thinking" in options ? options.thinking : this.deepseekConfig.thinking,
    };
  }

  buildPayload(messages, options, tools = null) {
    const payload = {
      model: options.model,
      messages,
      stream: options.stream,
      max_tokens: options.maxTokens,
      temperature: options.temperature,
      top_p: options.topP,
    };
    if (options.reasoningEffort != null) {
      payload.reasoning_effort = options.reasoningEffort;
    }
    if (options.thinking != null) {
      payload.extra_body = { thinking: options.thinking };
    }
    if (tools?.length) {
      payload.tools = tools;
      payload.tool_choice = "auto";
    }
    return payload;
  }

  async request({
    messages,
    prompt = "",
    operation = "llm-request",
    options = {},
    agent = null,
    requestParts = [],
    tools = null,
  }) {
    const resolvedOptions = this.resolveOptions(options);
    const ignoredOptions = [];

    if (resolvedOptions.topK !== undefined && resolvedOptions.topK !== null) {
      ignoredOptions.push("top_k");
    }

    const startedAt = Date.now();

    try {
      const response = await this.client.chat.completions.create(
        this.buildPayload(messages, resolvedOptions, tools),
      );
      const message = response.choices?.[0]?.message;
      const text = message?.content || "";
      const toolCalls = message?.tool_calls?.length ? message.tool_calls : null;
      // Strip reasoning_content so it doesn't inflate subsequent rounds as input
      const toolCallsMessage = toolCalls
        ? { role: "assistant", content: null, tool_calls: toolCalls }
        : null;
      const usage = response.usage || null;
      const accountingRecord = this.tokenAccounting
        ? await this.tokenAccounting.recordSuccess({
            model: resolvedOptions.model,
            prompt: prompt || operation,
            usage,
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
          options: resolvedOptions,
          status: "success",
          usage,
          durationMs: Date.now() - startedAt,
        });
      }

      return {
        text,
        toolCalls,
        toolCallsMessage,
        usage,
        options: resolvedOptions,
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
      accountingRecord: response.accountingRecord,
      options: response.options,
      ignoredOptions: response.ignoredOptions,
    };
  }

  extractJsonCandidate(text) {
    const value = String(text || "").trim();

    if (!value) {
      throw new Error("Пустой ответ LLM, JSON извлечь нельзя.");
    }

    const fencedMatch = value.match(/```(?:json)?\s*([\s\S]*?)```/i);

    if (fencedMatch?.[1]) {
      return fencedMatch[1].trim();
    }

    const objectStart = value.indexOf("{");
    const objectEnd = value.lastIndexOf("}");

    if (objectStart === -1 || objectEnd === -1 || objectEnd < objectStart) {
      throw new Error("Не удалось извлечь JSON из ответа LLM.");
    }

    return value.slice(objectStart, objectEnd + 1);
  }

  repairJsonCandidate(text) {
    let result = "";
    let inString = false;
    let escapeNext = false;

    for (const char of String(text || "")) {
      if (escapeNext) {
        result += char;
        escapeNext = false;
        continue;
      }

      if (char === "\\") {
        result += char;
        escapeNext = true;
        continue;
      }

      if (char === "\"") {
        inString = !inString;
        result += char;
        continue;
      }

      if (inString) {
        if (char === "\n") {
          result += "\\n";
          continue;
        }

        if (char === "\r") {
          result += "\\r";
          continue;
        }

        if (char === "\t") {
          result += "\\t";
          continue;
        }
      }

      result += char;
    }

    return result;
  }

  extractJson(text) {
    const candidate = this.extractJsonCandidate(text);

    try {
      return JSON.parse(candidate);
    } catch (error) {
      const repaired = this.repairJsonCandidate(candidate);

      try {
        return JSON.parse(repaired);
      } catch {
        const preview = candidate.slice(0, 400);
        throw new Error(
          `Не удалось распарсить JSON из ответа LLM: ${error.message}. Preview: ${preview}`,
        );
      }
    }
  }

  async requestJson({
    messages,
    prompt = "",
    operation = "llm-json-request",
    options = {},
    agent = null,
    normalize = (value) => value,
    requestParts = [],
  }) {
    const response = await this.request({
      messages,
      prompt,
      operation,
      options,
      agent,
      requestParts,
    });
    let parsed;

    try {
      parsed = this.extractJson(response.text);
    } catch (error) {
      if (this.requestLogger) {
        await this.requestLogger.log({
          operation: `${operation}-json-parse`,
          prompt,
          model: response.options.model,
          agent,
          messages,
          parts: [
            ...requestParts,
            {
              key: `${operation}-raw-response`,
              label: "Raw LLM response",
              category: "llm_response",
              role: "assistant",
              content: response.text,
            },
          ],
          options: response.options,
          status: "failure",
          usage: response.usage,
          error,
          durationMs: 0,
        });
      }

      throw error;
    }

    return {
      ...response,
      parsed,
      data: normalize(parsed),
    };
  }
}
