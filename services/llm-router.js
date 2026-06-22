import {
  buildMemoryUpdateAcknowledgement,
  classifyMessageIntent as classifyIntentFallback,
} from "./message-intent.js";

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function normalizeIntent(value) {
  const allowed = new Set([
    "memory_update",
    "task_request",
    "continue_task",
    "clarification",
    "general_chat",
  ]);
  return allowed.has(value) ? value : "general_chat";
}

function normalizeProfile(value) {
  const allowed = new Set(["light", "project", "task", "full"]);
  return allowed.has(value) ? value : "project";
}

function normalizeTaskTitle(value) {
  return String(value || "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 80);
}

function buildRecentHistory(history = [], limit = 3) {
  return (history || []).slice(-limit).map((message) => ({
    role: message.role,
    content: String(message.content || "").slice(0, 400),
  }));
}

export class LlmRouterService {
  constructor({
    llm,
    intentPrompt,
    contextSelectorPrompt,
    taskExtractorPrompt,
    memory,
    fileContext,
  }) {
    this.llm = llm;
    this.intentPrompt = intentPrompt;
    this.contextSelectorPrompt = contextSelectorPrompt;
    this.taskExtractorPrompt = taskExtractorPrompt;
    this.memory = memory;
    this.fileContext = fileContext;
  }

  async classifyIntent({ prompt, history, activeAgent }) {
    const currentTask = this.memory?.getCurrentTask?.() || null;
    const workflow = this.memory?.getWorkflowState?.() || {};

    const messages = [
      {
        role: "system",
        content: this.intentPrompt,
      },
      {
        role: "user",
        content: JSON.stringify(
          {
            userMessage: prompt,
            recentHistory: buildRecentHistory(history, 3),
            activeAgent: activeAgent
              ? {
                  id: activeAgent.id,
                  name: activeAgent.name,
                }
              : null,
            currentTask: currentTask
              ? {
                  id: currentTask.id,
                  title: currentTask.title,
                  status: currentTask.status,
                }
              : null,
            workflow: {
              activeTaskId: workflow.activeTaskId || "",
              currentStage: workflow.currentStage || "",
              awaitingApproval: Boolean(workflow.awaitingApproval),
            },
          },
          null,
          2,
        ),
      },
    ];

    try {
      const response = await this.llm.requestJson({
        messages,
        prompt: `intent router: ${prompt}`,
        operation: "intent-routing",
        options: {
          temperature: 0,
          topP: 1,
          topK: 20,
          maxTokens: 220,
          thinking: { type: "disabled" },
          reasoningEffort: "low",
        },
        requestParts: messages.map((message, index) => ({
          key: `intent-router-${index + 1}`,
          label: index === 0 ? "Intent router prompt" : "Intent router payload",
          category: index === 0 ? "system_prompt" : "routing_payload",
          role: message.role,
          content: message.content,
        })),
        normalize: (data) => ({
          intent: normalizeIntent(String(data?.intent || "")),
          confidence:
            ["high", "medium", "low"].includes(data?.confidence)
              ? data.confidence
              : "low",
          reason: String(data?.reason || "").trim(),
        }),
      });

      return {
        ...response.data,
        accountingRecord: response.accountingRecord,
      };
    } catch {
      const fallback = classifyIntentFallback(prompt, { currentTask });
      return {
        intent: fallback.kind,
        confidence: "low",
        reason: "fallback heuristic",
        accountingRecord: null,
      };
    }
  }

  async selectContextProfile({ prompt, intent, history, activeAgent }) {
    const currentTask = this.memory?.getCurrentTask?.() || null;
    const workflow = this.memory?.getWorkflowState?.() || {};
    const hasFiles = this.fileContext?.hasFiles?.() || false;
    const memoryStats = this.memory?.getStats?.() || null;

    const messages = [
      {
        role: "system",
        content: this.contextSelectorPrompt,
      },
      {
        role: "user",
        content: JSON.stringify(
          {
            userMessage: prompt,
            intent,
            recentHistory: buildRecentHistory(history, 3),
            activeAgent: activeAgent
              ? {
                  id: activeAgent.id,
                  name: activeAgent.name,
                }
              : null,
            currentTask: currentTask
              ? {
                  id: currentTask.id,
                  title: currentTask.title,
                  status: currentTask.status,
                }
              : null,
            workflow: {
              activeTaskId: workflow.activeTaskId || "",
              currentStage: workflow.currentStage || "",
              awaitingApproval: Boolean(workflow.awaitingApproval),
            },
            memoryStats,
            fileContext: {
              hasFiles,
              files: this.fileContext?.getStats?.()?.files || 0,
            },
          },
          null,
          2,
        ),
      },
    ];

    try {
      const response = await this.llm.requestJson({
        messages,
        prompt: `context selector: ${prompt}`,
        operation: "context-selection",
        options: {
          temperature: 0,
          topP: 1,
          topK: 20,
          maxTokens: 220,
          thinking: { type: "disabled" },
          reasoningEffort: "low",
        },
        requestParts: messages.map((message, index) => ({
          key: `context-selector-${index + 1}`,
          label:
            index === 0
              ? "Context selector prompt"
              : "Context selector payload",
          category: index === 0 ? "system_prompt" : "routing_payload",
          role: message.role,
          content: message.content,
        })),
        normalize: (data) => ({
          profile: normalizeProfile(String(data?.profile || "")),
          recentMessagesLimit: clamp(
            Number(data?.recentMessagesLimit) || 4,
            2,
            6,
          ),
          includeFiles: Boolean(data?.includeFiles),
          reason: String(data?.reason || "").trim(),
        }),
      });

      return {
        ...response.data,
        accountingRecord: response.accountingRecord,
      };
    } catch {
      const fallbackProfile =
        intent === "general_chat"
          ? "light"
          : intent === "clarification"
            ? "project"
            : hasFiles
              ? "full"
              : "task";

      return {
        profile: fallbackProfile,
        recentMessagesLimit:
          fallbackProfile === "light"
            ? 3
            : fallbackProfile === "project"
              ? 4
              : 5,
        includeFiles: fallbackProfile === "full",
        reason: "fallback heuristic",
        accountingRecord: null,
      };
    }
  }

  buildMemoryUpdateAcknowledgement(prompt) {
    return buildMemoryUpdateAcknowledgement(prompt);
  }

  async extractTaskCandidate({ prompt, history, activeAgent }) {
    const currentTask = this.memory?.getCurrentTask?.() || null;
    const tasks = (this.memory?.getTasks?.() || []).map((task) => ({
      title: task.title,
      status: task.status,
    }));
    const messages = [
      {
        role: "system",
        content: this.taskExtractorPrompt,
      },
      {
        role: "user",
        content: JSON.stringify(
          {
            userMessage: prompt,
            recentHistory: buildRecentHistory(history, 3),
            activeAgent: activeAgent
              ? {
                  id: activeAgent.id,
                  name: activeAgent.name,
                }
              : null,
            currentTask: currentTask
              ? {
                  title: currentTask.title,
                  status: currentTask.status,
                }
              : null,
            knownTasks: tasks,
          },
          null,
          2,
        ),
      },
    ];

    try {
      const response = await this.llm.requestJson({
        messages,
        prompt: `task extractor: ${prompt}`,
        operation: "task-extraction",
        options: {
          temperature: 0,
          topP: 1,
          topK: 20,
          maxTokens: 220,
          thinking: { type: "disabled" },
          reasoningEffort: "low",
        },
        requestParts: messages.map((message, index) => ({
          key: `task-extractor-${index + 1}`,
          label: index === 0 ? "Task extractor prompt" : "Task extractor payload",
          category: index === 0 ? "system_prompt" : "routing_payload",
          role: message.role,
          content: message.content,
        })),
        normalize: (data) => ({
          shouldCreateTask: Boolean(data?.shouldCreateTask),
          title: normalizeTaskTitle(data?.title),
          sourceMessage: String(data?.sourceMessage || "").trim().slice(0, 160),
          reason: String(data?.reason || "").trim(),
        }),
      });

      return {
        ...response.data,
        accountingRecord: response.accountingRecord,
      };
    } catch {
      return {
        shouldCreateTask: true,
        title: normalizeTaskTitle(prompt.split(/[.!?]/)[0] || "Task Request"),
        sourceMessage: String(prompt || "").trim().slice(0, 160),
        reason: "fallback heuristic",
        accountingRecord: null,
      };
    }
  }
}
