export const agentConfig = {
  name: "Учебный агент",
  version: "1.0",
  model: "deepseek-v4-flash",
  promptFile: "config/system-prompt.md",
  activeAgentFile: "data/active-agent.json",
  memoryPromptFile: "config/memory-system-prompt.md",
  intentRouterPromptFile: "config/intent-router-system-prompt.md",
  contextSelectorPromptFile: "config/context-selector-system-prompt.md",
  taskExtractorPromptFile: "config/task-extractor-system-prompt.md",
  historyFile: "data/history.json",
  usageFile: "data/usage.json",
  requestLogFile: "data/request-log.json",
  memoryFile: "data/memory.json",
  localLlmOptimizationFile: "data/local-llm-optimization.json",
  storage: {
    format: "json",
    pretty: true,
  },
  requestLog: {
    maxPreviewChars: 1500,
  },
  payloadFormat: {
    workflow: "toon",
    memory: "toon",
  },
  routing: {
    enabled: true,
  },
  maxOutputTokens: 384_000,
  deepseek: {
    stream: false,
    reasoningEffort: "high",
    temperature: 0.2,
    topP: 1,
    topK: 40,
    thinking: {
      type: "enabled",
    },
  },
  agents: [
    {
      id: "sysadmin",
      name: "SysAdmin",
      promptFile: "config/system-prompt.md",
    },
    {
      id: "developer",
      name: "Developer",
      promptFile: "config/developer-system-prompt.md",
    },
    {
      id: "architect",
      name: "Architect",
      promptFile: "config/architect-system-prompt.md",
    },
    {
      id: "orchestrator",
      name: "Orchestrator",
      promptFile: "config/orchestrator-system-prompt.md",
    },
    {
      id: "planner",
      name: "Planner",
      promptFile: "config/planner-system-prompt.md",
    },
    {
      id: "executor",
      name: "Executor",
      promptFile: "config/executor-system-prompt.md",
    },
    {
      id: "validator",
      name: "Validator",
      promptFile: "config/validator-system-prompt.md",
    },
  ],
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
    // DeepSeek pricing, USD per 1M tokens: https://api-docs.deepseek.com/quick_start/pricing
    "deepseek-v4-flash": {
      inputUsdPerMillion: 0.14,
      outputUsdPerMillion: 0.28,
      cachedInputUsdPerMillion: 0.0028,
    },
    "deepseek-v4-pro": {
      inputUsdPerMillion: 0.435,
      outputUsdPerMillion: 0.87,
      cachedInputUsdPerMillion: 0.003625,
    },
    "deepseek-chat": {
      inputUsdPerMillion: 0.14,
      outputUsdPerMillion: 0.28,
      cachedInputUsdPerMillion: 0.0028,
    },
    "deepseek-reasoner": {
      inputUsdPerMillion: 0.14,
      outputUsdPerMillion: 0.28,
      cachedInputUsdPerMillion: 0.0028,
    },
  },
};
