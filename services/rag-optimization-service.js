import { RagAnswerService } from "./rag-answer-service.js";

function words(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-zа-я0-9]+/gi, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 3);
}

function overlapScore(answer, expected) {
  const expectedTokens = [...new Set(words(expected))];
  if (!expectedTokens.length) {
    return 0;
  }
  const answerTokens = new Set(words(answer));
  const hits = expectedTokens.filter((token) => answerTokens.has(token)).length;
  return hits / expectedTokens.length;
}

function sourceHitScore(chunks, expectedSources = []) {
  if (!expectedSources.length) {
    return 0;
  }
  const haystack = chunks
    .map((chunk) =>
      [chunk.title, chunk.section, chunk.source, chunk.text]
        .filter(Boolean)
        .join(" "),
    )
    .join("\n")
    .toLowerCase();
  const hits = expectedSources.filter((source) =>
    haystack.includes(String(source).toLowerCase()),
  ).length;
  return hits / expectedSources.length;
}

function chunkTypeScore(chunks, expectedTypes = []) {
  if (!expectedTypes.length || !chunks.length) {
    return 0;
  }
  const types = new Set(chunks.map((chunk) => chunk.chunk_type));
  const hits = expectedTypes.filter((type) => types.has(type)).length;
  return hits / expectedTypes.length;
}

function buildQualityMetrics(answerResult, questionSpec = null) {
  if (!questionSpec) {
    return null;
  }

  const overlap = overlapScore(answerResult.answer, questionSpec.expected);
  const sourceHit = sourceHitScore(
    answerResult.chunks,
    questionSpec.expected_sources || [],
  );
  const chunkTypeHit = chunkTypeScore(
    answerResult.chunks,
    questionSpec.chunk_types || [],
  );
  const score = 0.5 * overlap + 0.35 * sourceHit + 0.15 * chunkTypeHit;

  return {
    overlap,
    sourceHit,
    chunkTypeHit,
    score,
  };
}

function summarizeUsage(result) {
  return {
    promptTokens: result?.generation?.usage?.prompt_tokens || 0,
    completionTokens: result?.generation?.usage?.completion_tokens || 0,
    totalTokens: result?.generation?.usage?.total_tokens || 0,
  };
}

function average(sum, count) {
  return count ? sum / count : 0;
}

export class RagOptimizationService {
  constructor({ ragService, profileFactory, optimizer }) {
    this.ragService = ragService;
    this.profileFactory = profileFactory;
    this.optimizer = optimizer;
    this.answerService = new RagAnswerService({ ragService });
  }

  async _loadModelMeta(modelName) {
    const llm = this.profileFactory.createLocal();
    const [catalog, running] = await Promise.all([
      llm.getModelCatalog().catch(() => []),
      llm.getRunningModels().catch(() => []),
    ]);

    const meta = catalog.find((item) => item.name === modelName) || null;
    const runtime =
      running.find(
        (item) => item.model === modelName || item.name === modelName,
      ) || null;

    return {
      name: modelName,
      size: meta?.size || null,
      parameterSize: meta?.details?.parameter_size || null,
      quantization: meta?.details?.quantization_level || null,
      contextLength:
        meta?.details?.context_length ||
        runtime?.details?.context_length ||
        null,
      sizeVram: runtime?.size_vram || null,
    };
  }

  async _answerWithProfile(
    question,
    profile,
    questionSpec = null,
    operation = "rag-optimize-run",
  ) {
    const llm = this.profileFactory.createLocal(profile);
    const result = await this.answerService.answer(question, llm, {
      operation,
      llmOptions: {
        maxTokens: profile.maxTokens,
        numPredict: profile.maxTokens,
        numCtx: profile.numCtx,
        temperature: profile.temperature,
        topP: profile.topP,
        topK: profile.topK,
      },
      answerStyle: this.optimizer.getPromptTemplateInstruction(
        profile.promptTemplate,
      ),
    });

    return {
      ...result,
      profile,
      profileMeta: await this._loadModelMeta(
        profile.model || llm.getRuntimeInfo().model,
      ),
      quality: buildQualityMetrics(result, questionSpec),
      usageSummary: summarizeUsage(result),
    };
  }

  async compareQuestion(question, questionSpec = null) {
    const baselineProfile = this.optimizer.getBaselineProfile();
    const optimizedProfile = this.optimizer.getCurrentProfile();

    const baseline = await this._answerWithProfile(
      question,
      baselineProfile,
      questionSpec,
      "rag-optimize-baseline",
    );
    const optimized = await this._answerWithProfile(
      question,
      optimizedProfile,
      questionSpec,
      "rag-optimize-optimized",
    );

    return {
      question,
      baseline,
      optimized,
    };
  }

  async evaluateDataset(evalData) {
    const summary = {
      baseline: {
        questions: 0,
        totalLatencyMs: 0,
        totalTokens: 0,
        totalQuality: 0,
      },
      optimized: {
        questions: 0,
        totalLatencyMs: 0,
        totalTokens: 0,
        totalQuality: 0,
      },
    };

    const details = [];

    for (const item of evalData.questions) {
      const comparison = await this.compareQuestion(item.question, item);
      details.push({ item, comparison });

      for (const key of ["baseline", "optimized"]) {
        const result = comparison[key];
        summary[key].questions += 1;
        summary[key].totalLatencyMs += result.totalLatencyMs || 0;
        summary[key].totalTokens += result.usageSummary.totalTokens;
        summary[key].totalQuality += result.quality?.score || 0;
      }
    }

    return {
      details,
      summary: {
        baseline: {
          avgLatencyMs: Math.round(
            average(
              summary.baseline.totalLatencyMs,
              summary.baseline.questions,
            ),
          ),
          avgTokens: Math.round(
            average(summary.baseline.totalTokens, summary.baseline.questions),
          ),
          avgQuality: average(
            summary.baseline.totalQuality,
            summary.baseline.questions,
          ),
          profile: this.optimizer.getBaselineProfile(),
        },
        optimized: {
          avgLatencyMs: Math.round(
            average(
              summary.optimized.totalLatencyMs,
              summary.optimized.questions,
            ),
          ),
          avgTokens: Math.round(
            average(summary.optimized.totalTokens, summary.optimized.questions),
          ),
          avgQuality: average(
            summary.optimized.totalQuality,
            summary.optimized.questions,
          ),
          profile: this.optimizer.getCurrentProfile(),
        },
      },
    };
  }
}
