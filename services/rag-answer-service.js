export class RagAnswerService {
  constructor({ ragService, systemPrompt = null }) {
    this.ragService = ragService;
    this.systemPrompt =
      systemPrompt ||
      "Ты помощник по технической документации Infinet Wireless. " +
        "Отвечай только на основе найденного контекста. " +
        "Если контекст неполный, так и скажи кратко, но все равно дай максимально полезный ответ по найденным данным.";
  }

  buildAnswerPrompt(chunks, answerStyle = null) {
    return [
      this.systemPrompt,
      answerStyle || null,
      `Контекст:\n${this.ragService.buildContext(chunks)}`,
    ]
      .filter(Boolean)
      .join("\n\n");
  }

  async answer(
    question,
    llm,
    {
      mode = null,
      finalK = null,
      operation = "rag-answer",
      answerStyle = null,
      llmOptions = {},
    } = {},
  ) {
    if (!this.ragService?.isEnabled()) {
      return { ok: false, error: "RAG недоступен." };
    }

    const startedAt = Date.now();
    const search = await this.ragService.searchFull(question, {
      mode: mode || this.ragService.pipelineMode,
      llm,
      finalK: finalK || this.ragService.finalK,
    });

    const chunks = search.result.length
      ? search.result
      : search.candidates.slice(0, this.ragService.finalK);
    const retrievalMs = Date.now() - startedAt;

    const genStartedAt = Date.now();
    const response = await llm.request({
      messages: [
        {
          role: "system",
          content: this.buildAnswerPrompt(chunks, answerStyle),
        },
        { role: "user", content: question },
      ],
      prompt: question,
      operation,
      options: llmOptions,
    });
    const generationMs = Date.now() - genStartedAt;

    return {
      ok: true,
      question,
      answer: response.text.trim(),
      chunks,
      retrieval: search,
      generation: {
        usage: response.usage,
        latencyMs: generationMs,
      },
      totalLatencyMs: Date.now() - startedAt,
      retrievalLatencyMs: retrievalMs,
      provider: llm.getRuntimeInfo?.().provider || "unknown",
      model: llm.getRuntimeInfo?.().model || "unknown",
    };
  }

  async compare(question, localLlm, cloudLlm, options = {}) {
    const local = await this.answer(question, localLlm, {
      ...options,
      ...(options.localOptions || {}),
      operation: "rag-answer-local",
    });
    const cloud = cloudLlm
      ? await this.answer(question, cloudLlm, {
          ...options,
          ...(options.cloudOptions || {}),
          operation: "rag-answer-cloud",
        })
      : null;

    return { question, local, cloud };
  }
}
