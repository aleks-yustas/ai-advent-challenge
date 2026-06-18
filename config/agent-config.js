export const agentConfig = {
  name: "Учебный агент",
  version: "1.0",
  model: "gpt-5.4-mini",
  promptFile: "config/system-prompt.md",
  historyFile: "data/history.json",
  usageFile: "data/usage.json",
  compressionFile: "data/compression.json",
  contextStrategyFile: "data/context-strategy.json",
  estimatedContextLimitTokens: 128_000,
  compression: {
    recentMessages: 10,
    chunkSize: 10,
  },
  contextStrategies: {
    defaultStrategy: "full",
    slidingWindowMessages: 10,
    factsWindowMessages: 10,
    autoBranchSimilarity: 0.18,
    branchingRouter: {
      recentConversationMessages: 8,
      activeBranchMessages: 6,
      branchPreviewMessages: 4,
      candidateBranches: 6,
      minMessagesBeforeCreate: 4,
      switchConfidenceThreshold: 0.7,
      createConfidenceThreshold: 0.8,
      historyLimit: 30,
    },
  },
  files: {
    maxFiles: 50,
    maxFileBytes: 2_000_000,
    supportedExtensions: [
      ".txt",
      ".md",
      ".json",
      ".js",
      ".ts",
      ".log",
      ".csv",
      ".yaml",
      ".yml",
    ],
  },
  pricing: {
    // ProxyAPI pricing, RUB per 1M tokens: https://proxyapi.ru/pricing
    "gpt-5.4-mini": {
      inputRubPerMillion: 230,
      outputRubPerMillion: 1370,
      cachedInputRubPerMillion: 23,
    },
    "gpt-5.4-nano": {
      inputRubPerMillion: 61,
      outputRubPerMillion: 380,
      cachedInputRubPerMillion: 6,
    },
    "gpt-5.4": {
      inputRubPerMillion: 760,
      outputRubPerMillion: 4550,
      cachedInputRubPerMillion: 76,
    },
  },
};
