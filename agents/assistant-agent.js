import { classifyMessageIntent } from "../services/message-intent.js";

function buildFallbackTaskTitle(prompt) {
  const raw = String(prompt || "")
    .trim()
    .split(/[.!?\n]/)[0]
    .trim();

  const dictionary = [
    [/snmp/i, "SNMP"],
    [/prometheus/i, "Prometheus"],
    [/ansible/i, "Ansible"],
    [/grafana/i, "Grafana"],
    [/script|скрипт/i, "Script"],
    [/config|конфиг|configuration/i, "Config"],
    [/service|systemd|служб/i, "Service"],
    [/deploy|развер|install|установ/i, "Deploy"],
    [/monitor|монитор/i, "Monitoring"],
    [/workflow/i, "Workflow"],
  ];

  const parts = [];
  for (const [pattern, token] of dictionary) {
    if (pattern.test(raw) && !parts.includes(token)) {
      parts.push(token);
    }
    if (parts.length >= 3) {
      break;
    }
  }

  if (parts.length) {
    return parts.join(" ");
  }

  return "Task Request";
}

function resolveIntent({ routedIntent, heuristicIntent }) {
  if (!routedIntent) {
    return heuristicIntent;
  }

  const routedKind = routedIntent.intent;
  const heuristicKind = heuristicIntent.kind;

  if (heuristicKind === "continue_task") {
    return {
      kind: "continue_task",
      label: "Continue Task",
      reason: routedIntent.reason || "heuristic override",
    };
  }

  if (heuristicKind === "task_request") {
    return {
      kind: "task_request",
      label: "Task Request",
      reason: routedKind === "task_request"
        ? routedIntent.reason
        : "heuristic override",
    };
  }

  if (
    heuristicKind === "memory_update" &&
    ["general_chat", "clarification"].includes(routedKind)
  ) {
    return {
      kind: "memory_update",
      label: "Memory Update",
      reason: routedIntent.reason || "heuristic override",
    };
  }

  return {
    kind: routedKind,
    label: routedKind,
    reason: routedIntent.reason,
  };
}

export class AssistantAgent {
  constructor({
    config,
    llm,
    tokenAccounting,
    memory,
    contextAssembler,
    agentRegistry,
    taskWorkflow,
    taskPolicy,
    llmRouter,
    statusReporter = null,
  }) {
    this.config = config;
    this.llm = llm;
    this.tokenAccounting = tokenAccounting;
    this.memory = memory;
    this.contextAssembler = contextAssembler;
    this.agentRegistry = agentRegistry;
    this.taskWorkflow = taskWorkflow;
    this.taskPolicy = taskPolicy;
    this.llmRouter = llmRouter;
    this.statusReporter = statusReporter;
    this.history = contextAssembler.history;
  }

  reportStatus(title, detail = "") {
    if (typeof this.statusReporter === "function") {
      this.statusReporter(title, detail);
    }
  }

  async chat(prompt) {
    this.reportStatus("Запрос отправлен", "Передаю сообщение в пайплайн агента.");
    const priorHistory = this.history.getMessages();
    const currentTaskBeforeUpdate = this.memory?.getCurrentTask?.() || null;
    const activeAgent = this.agentRegistry.getActiveAgent();
    this.reportStatus("Думаю", "Анализирую запрос и определяю его тип.");
    const heuristicIntent = classifyMessageIntent(prompt, {
      currentTask: currentTaskBeforeUpdate,
    });
    const routedIntent = this.llmRouter
      ? await this.llmRouter.classifyIntent({
          prompt,
          history: priorHistory,
          activeAgent,
        })
      : null;
    const intent = resolveIntent({
      routedIntent,
      heuristicIntent,
    });
    this.reportStatus(
      "Тип запроса определен",
      `Intent: ${intent.kind}${intent.reason ? ` | ${intent.reason}` : ""}`,
    );
    const tasksBeforeUpdate = this.memory ? this.memory.getTasks() : [];
    this.history.addUser(prompt);
    await this.history.save();

    let memoryUpdateResult = null;

    if (this.memory) {
      const memoryMode =
        intent.kind === "memory_update"
          ? "memory-update"
          : ["general_chat", "clarification"].includes(intent.kind)
            ? "non-task-message"
            : "user-message";

      try {
        memoryUpdateResult = await this.memory.updateFromUserMessage({
          userPrompt: prompt,
          mode: memoryMode,
        });
      } catch (memoryError) {
        console.warn(`Память не обновлена до запроса: ${memoryError.message}`);
      }
    }

    if (intent.kind === "memory_update") {
      this.reportStatus(
        "Обновляю память",
        "Сообщение распознано как обновление правил работы.",
      );
      const acknowledgement = this.llmRouter
        ? this.llmRouter.buildMemoryUpdateAcknowledgement(prompt)
        : `Принял. Сохраняю это как правило работы: ${prompt}.`;
      this.history.addAssistant(acknowledgement, {
        agentId: activeAgent.id,
        agentName: activeAgent.name,
      });
      await this.history.save();

      return {
        type: "memory-updated",
        answer: acknowledgement,
        intent,
      };
    }

    if (this.taskWorkflow) {
      const workflowStatus = this.taskWorkflow.getStatus();

      if (
        workflowStatus.workflow.activeTaskId &&
        ["task_request", "continue_task"].includes(intent.kind)
      ) {
        return {
          type: "workflow-blocked",
          message:
            "Сейчас активен workflow задачи. Подтвердите переход командой /workflow approve или запустите следующий этап через /workflow run.",
        };
      }

      let workflowTask = this.resolveWorkflowTask({
        tasksBeforeUpdate,
        memoryUpdateResult,
      });

      if (!workflowTask && intent.kind === "task_request" && this.llmRouter) {
        this.reportStatus(
          "Распознана задача",
          "Пытаюсь создать новую workflow-задачу.",
        );
        const extractedTask = await this.llmRouter.extractTaskCandidate({
          prompt,
          history: priorHistory,
          activeAgent,
        });

        if (extractedTask.shouldCreateTask && extractedTask.title) {
          workflowTask = await this.memory.createTask({
            title: extractedTask.title,
            sourceMessage: extractedTask.sourceMessage || prompt,
            status: "новая",
          });
        }
      }

      if (!workflowTask && intent.kind === "task_request") {
        this.reportStatus(
          "Добавляю задачу в список",
          "LLM extractor не дал готовый task, создаю задачу локально.",
        );
        workflowTask = await this.memory.createTask({
          title: buildFallbackTaskTitle(prompt),
          sourceMessage: prompt,
          status: "новая",
        });
      }

      if (!workflowTask && intent.kind === "task_request") {
        return {
          type: "workflow-routing-error",
          message:
            "Запрос распознан как новая задача, но workflow не смог создать task. Переход в обычный chat запрещен.",
          intent,
        };
      }

      if (!workflowTask && intent.kind === "continue_task") {
        return {
          type: "workflow-routing-error",
          message:
            "Запрос распознан как продолжение задачи, но активная workflow-задача не найдена. Переход в обычный chat запрещен.",
          intent,
        };
      }

      if (workflowTask && ["task_request", "continue_task"].includes(intent.kind)) {
        this.reportStatus(
          "Запускаю workflow",
          `Активирую state machine для задачи: ${workflowTask.title}`,
        );
        const policyCheck = this.taskPolicy?.evaluateTask({
          userPrompt: prompt,
          task: workflowTask,
        });

        if (policyCheck && !policyCheck.allowed) {
          const rejectedTask = await this.memory.rejectTaskByPolicy(
            workflowTask.id,
            policyCheck,
          );

          return {
            type: "workflow-rejected",
            task: rejectedTask,
            policyCheck,
          };
        }

        const startResult = await this.taskWorkflow.start(workflowTask.id, {
          userPrompt: prompt,
        });

        return {
          type: "workflow-start-pending",
          task: workflowTask,
          workflowNotice: startResult.notice,
          startResult,
          workflowStatus: this.taskWorkflow.getStatus(),
        };
      }
    }

    const selectedContext = this.llmRouter
      ? await this.llmRouter.selectContextProfile({
          prompt,
          intent: intent.kind,
          history: priorHistory,
          activeAgent,
        })
      : {
          profile: ["task_request", "continue_task"].includes(intent.kind)
            ? "task"
            : intent.kind === "clarification"
              ? "project"
              : "light",
          recentMessagesLimit: ["task_request", "continue_task"].includes(
            intent.kind,
          )
            ? 5
            : 3,
          includeFiles: ["task_request", "continue_task"].includes(intent.kind),
          reason: "fallback",
        };

    const includeTaskContext =
      selectedContext.profile === "task" || selectedContext.profile === "full";
    const context = this.contextAssembler.assemble({
      includeTaskContext,
      contextProfile: selectedContext.profile,
      recentMessagesLimit: selectedContext.recentMessagesLimit,
      includeFiles: selectedContext.includeFiles,
    });

    try {
      const result = await this.llm.request({
        messages: context.messages,
        prompt,
        operation: "chat",
        agent: activeAgent,
        requestParts: context.parts,
      });

      this.history.addAssistant(result.text, {
        agentId: activeAgent.id,
        agentName: activeAgent.name,
      });
      await this.history.save();

      if (this.memory) {
        try {
          await this.memory.updateFromExchange({
            userPrompt: prompt,
            assistantResponse: result.text,
          });
        } catch (memoryError) {
          console.warn(`Память не обновлена: ${memoryError.message}`);
        }
      }

      return {
        answer: result.text,
        usage: result.usage,
        accountingRecord: result.accountingRecord,
      };
    } catch (error) {
      throw error;
    }
  }

  resolveWorkflowTask({ tasksBeforeUpdate, memoryUpdateResult }) {
    if (!this.memory || !memoryUpdateResult?.workingMemory) {
      return null;
    }

    const beforeIds = new Set((tasksBeforeUpdate || []).map((task) => task.id));
    const tasksAfterUpdate = this.memory.getTasks();
    const currentTask = this.memory.getCurrentTask();

    const newTask = tasksAfterUpdate.find((task) => {
      return (
        !beforeIds.has(task.id) &&
        !["выполнена", "отменена", "заблокирована"].includes(task.status)
      );
    });

    if (newTask) {
      return newTask;
    }

    if (
      !currentTask ||
      ["выполнена", "отменена", "заблокирована"].includes(currentTask.status)
    ) {
      return null;
    }

    const reportedCurrentTask =
      memoryUpdateResult.workingMemory?.currentTask?.toLowerCase?.() || "";

    if (
      reportedCurrentTask &&
      reportedCurrentTask === currentTask.title.toLowerCase()
    ) {
      return currentTask;
    }

    return null;
  }
}
