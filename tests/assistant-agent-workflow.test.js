import test from "node:test";
import assert from "node:assert/strict";
import { AssistantAgent } from "../agents/assistant-agent.js";

function createHistoryStub() {
  const messages = [];

  return {
    messages,
    getMessages() {
      return [...messages];
    },
    addUser(content) {
      messages.push({ role: "user", content });
    },
    addAssistant(content, meta = {}) {
      messages.push({ role: "assistant", content, ...meta });
    },
    async save() {},
  };
}

test("task-like request always enters workflow pending instead of chat fallback", async () => {
  const history = createHistoryStub();
  let createTaskCalls = 0;
  let chatCalls = 0;

  const memory = {
    getCurrentTask() {
      return null;
    },
    getTasks() {
      return [];
    },
    async updateFromUserMessage() {
      return { workingMemory: {} };
    },
    async createTask({ title, sourceMessage, status }) {
      createTaskCalls += 1;
      return {
        id: "snmp-script",
        title,
        sourceMessage,
        status,
      };
    },
  };

  const taskWorkflow = {
    getStatus() {
      return {
        workflow: {
          activeTaskId: "",
          currentStage: "planning",
          awaitingApproval: false,
          awaitingStageStartApproval: true,
        },
        task: {
          id: "snmp-script",
          title: "SNMP Script",
        },
        stageLabel: "Planning",
      };
    },
    async start() {
      return {
        notice:
          "Задача поставлена в workflow. Planning не запускается автоматически: подтвердите старт командой /workflow approve.",
        requiresStageStartApproval: true,
        accountingRecord: null,
      };
    },
  };

  const agent = new AssistantAgent({
    config: {},
    llm: {
      async request() {
        chatCalls += 1;
        throw new Error("chat fallback must not be called");
      },
    },
    tokenAccounting: null,
    memory,
    contextAssembler: {
      history,
      assemble() {
        throw new Error("context assembly must not be called");
      },
    },
    agentRegistry: {
      getActiveAgent() {
        return { id: "sysadmin", name: "SysAdmin" };
      },
    },
    taskWorkflow,
    taskPolicy: {
      evaluateTask() {
        return { allowed: true };
      },
    },
    llmRouter: {
      async classifyIntent() {
        return {
          intent: "clarification",
          reason: "simulated misclassification",
        };
      },
      async extractTaskCandidate() {
        return {
          shouldCreateTask: false,
          title: "",
          sourceMessage: "",
          reason: "simulated extractor failure",
        };
      },
      async selectContextProfile() {
        return {
          profile: "light",
          recentMessagesLimit: 3,
          includeFiles: false,
          reason: "must not be used",
        };
      },
    },
  });

  const result = await agent.chat(
    "Напиши скрипт для массовой настройки snmp на коммутаторах NEC",
  );

  assert.equal(result.type, "workflow-start-pending");
  assert.equal(createTaskCalls, 1);
  assert.equal(chatCalls, 0);
});

test("russian imperative is classified as task_request", async () => {
  const { classifyMessageIntent } = await import("../services/message-intent.js");
  const result = classifyMessageIntent(
    "Напиши скрипт для массовой настройки snmp на коммутаторах NEC",
  );

  assert.equal(result.kind, "task_request");
});
