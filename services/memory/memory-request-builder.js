import { formatStructuredPayload } from "../payload-formatter.js";

const HISTORY_MODES = ["history-compression"];

function buildCompactAgentTasks(agentTasks = []) {
  return (agentTasks || []).map((task) => ({
    title: task.title || "",
    status: task.status || "",
  }));
}

function buildMemoryInputState(state, mode) {
  if (HISTORY_MODES.includes(mode) || mode === "exchange") {
    return state;
  }

  return {
    version: state.version,
    updatedAt: state.updatedAt,
    workingMemory: {
      currentStage: state.workingMemory?.currentStage || "",
      taskSummary: state.workingMemory?.taskSummary || "",
      currentTask: state.workingMemory?.currentTask || "",
      taskStatus: state.workingMemory?.taskStatus || "",
      constraints: state.workingMemory?.constraints || [],
      openQuestions: state.workingMemory?.openQuestions || [],
      workflow: state.workingMemory?.workflow || {},
      agentTasks: buildCompactAgentTasks(state.workingMemory?.agentTasks),
    },
    longTermMemory: {
      memoryDocument: state.longTermMemory?.memoryDocument || "",
      projectPolicy: state.longTermMemory?.projectPolicy || {
        invariants: [],
        constraints: [],
      },
    },
  };
}

export function buildMemoryAnalysisMessages({
  analysisPrompt,
  payloadFormat,
  state,
  mode,
  userPrompt,
  assistantResponse = "",
  history = [],
}) {
  return [
    {
      role: "system",
      content: analysisPrompt,
    },
    {
      role: "user",
      content: formatStructuredPayload(
        {
          mode,
          currentMemory: buildMemoryInputState(state, mode),
          history: HISTORY_MODES.includes(mode) ? history : undefined,
          exchange:
            mode === "user-message"
              ? {
                  user: userPrompt,
                  assistant: "",
                  note: "assistant response is not available yet; update only facts already known from the user message and existing memory",
                }
              : HISTORY_MODES.includes(mode)
                ? undefined
                : {
                    user: userPrompt,
                    assistant: assistantResponse,
                  },
        },
        {
          format: payloadFormat,
          rootLabel: "MEMORY",
        },
      ),
    },
  ];
}

export function buildMemoryRequestParts(messages, labelPrefix) {
  return messages.map((message, index) => ({
    key: `${labelPrefix}-${index + 1}`,
    label:
      message.role === "system"
        ? `${labelPrefix} system prompt`
        : `${labelPrefix} payload`,
    category: message.role === "system" ? "system_prompt" : "memory_payload",
    role: message.role,
    content: message.content,
  }));
}
