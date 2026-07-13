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

  return parts.length ? parts.join(" ") : "Task Request";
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
    statusReporter = null,
    toolExecutor = null,
    ragService = null,
  }) {
    this.config = config;
    this.llm = llm;
    this.tokenAccounting = tokenAccounting;
    this.memory = memory;
    this.contextAssembler = contextAssembler;
    this.agentRegistry = agentRegistry;
    this.taskWorkflow = taskWorkflow;
    this.taskPolicy = taskPolicy;
    this.statusReporter = statusReporter;
    this.toolExecutor = toolExecutor;
    this.ragService = ragService;
    this.history = contextAssembler.history;
  }

  reportStatus(title, detail = "") {
    if (typeof this.statusReporter === "function") {
      this.statusReporter(title, detail);
    }
  }

  async chat(prompt) {
    this.reportStatus(
      "Запрос отправлен",
      "Передаю сообщение в пайплайн агента.",
    );
    const currentTaskBeforeUpdate = this.memory?.getCurrentTask?.() || null;
    const activeAgent = this.agentRegistry.getActiveAgent();

    const intent = classifyMessageIntent(prompt, {
      currentTask: currentTaskBeforeUpdate,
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
      const acknowledgement = `Принял. Сохраняю это как правило работы: ${prompt}.`;
      this.history.addAssistant(acknowledgement, {
        agentId: activeAgent.id,
        agentName: activeAgent.name,
      });
      await this.history.save();

      return { type: "memory-updated", answer: acknowledgement, intent };
    }

    if (this.taskWorkflow) {
      const workflowStatus = this.taskWorkflow.getStatus();

      const isExplicitWorkflow =
        intent.kind === "task_request" &&
        intent.reason === "explicit workflow keyword";

      if (
        workflowStatus.workflow.activeTaskId &&
        (isExplicitWorkflow || intent.kind === "continue_task")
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

      if (!workflowTask && isExplicitWorkflow) {
        this.reportStatus(
          "Добавляю задачу в список",
          "Создаю задачу по запросу.",
        );
        workflowTask = await this.memory.createTask({
          title: buildFallbackTaskTitle(prompt),
          sourceMessage: prompt,
          status: "новая",
        });
      }

      if (!workflowTask && intent.kind === "continue_task") {
        return {
          type: "workflow-routing-error",
          message:
            "Запрос распознан как продолжение задачи, но активная workflow-задача не найдена.",
          intent,
        };
      }

      if (
        workflowTask &&
        (isExplicitWorkflow || intent.kind === "continue_task")
      ) {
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
          return { type: "workflow-rejected", task: rejectedTask, policyCheck };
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

    const isTaskIntent = ["task_request", "continue_task"].includes(
      intent.kind,
    );
    const hasTools = Boolean(this.toolExecutor?.isEnabled());

    // When tools are available, replace full memory blocks with a compact index.
    // The agent calls get_memory(sections) to load only what it needs.
    const contextProfile = hasTools ? "index" : isTaskIntent ? "task" : "light";
    let context = this.contextAssembler.assemble({
      includeTaskContext: isTaskIntent && !hasTools,
      contextProfile,
      recentMessagesLimit: hasTools ? 2 : isTaskIntent ? 5 : 3,
      includeFiles: isTaskIntent,
      hasWeatherContext: Boolean(
        this.toolExecutor?.weatherService?.lastWeather,
      ),
    });

    // Build slim base messages for tool-result rounds: system prompt + user message only.
    // Memory is loaded on-demand via get_memory; no need to repeat it every round.
    const slimMessages = context.messages.filter(
      (m) => m.role === "system" || m === context.messages.at(-1),
    );

    // Inject RAG context into last system message when RAG is active
    let ragChunks = [];
    if (this.ragService?.isEnabled() && this.ragService?.active) {
      try {
        this.reportStatus(
          "RAG поиск",
          "Ищу релевантные фрагменты документации...",
        );
        ragChunks = await this.ragService.search(prompt, this.llm);
        if (ragChunks.length) {
          const ragContext = this.ragService.buildContext(ragChunks);
          const ragNote = `\n\n---\nРелевантные фрагменты документации (RAG):\n${ragContext}\n---`;
          // Append to system message
          const msgs = [...context.messages];
          const sysIdx = msgs.findIndex((m) => m.role === "system");
          if (sysIdx !== -1) {
            msgs[sysIdx] = {
              ...msgs[sysIdx],
              content: msgs[sysIdx].content + ragNote,
            };
          }
          context = { ...context, messages: msgs };
        }
      } catch (ragErr) {
        console.warn(`RAG search failed: ${ragErr.message}`);
      }
    }

    try {
      const tools = this.toolExecutor?.getToolDefinitions() ?? [];

      // Disable reasoning for chat — it's expensive and not needed for conversational replies
      const chatOptions = { reasoningEffort: null, thinking: null };

      let result = await this.llm.request({
        messages: context.messages,
        prompt,
        operation: "chat",
        agent: activeAgent,
        requestParts: context.parts,
        tools: tools.length ? tools : null,
        options: chatOptions,
      });

      // Agentic tool-calling loop: execute tools and feed results back to LLM
      if (result.toolCalls?.length && this.toolExecutor) {
        // Tool-result rounds: slim base (system + user msg) + growing tool chain.
        // Full history and memory are excluded — agent already saw them in round 0
        // and can load specific memory sections via get_memory if needed.
        const toolChain = [];
        const calledTools = []; // track all tool names for post-loop summary
        const MAX_ROUNDS = 8;

        for (
          let round = 0;
          round < MAX_ROUNDS && result.toolCalls?.length;
          round++
        ) {
          const roundNames = result.toolCalls.map((c) => c.function.name);
          calledTools.push(...roundNames);
          this.reportStatus(
            "Вызываю инструменты",
            `Раунд ${round + 1}: ${roundNames.join(", ")}`,
          );

          toolChain.push(result.toolCallsMessage);

          for (const toolCall of result.toolCalls) {
            let toolContent;
            try {
              const args = JSON.parse(toolCall.function.arguments);
              const toolResult = await this.toolExecutor.execute(
                toolCall.function.name,
                args,
              );
              toolContent = JSON.stringify(toolResult);
            } catch (err) {
              toolContent = JSON.stringify({ error: err.message });
            }
            toolChain.push({
              role: "tool",
              tool_call_id: toolCall.id,
              content: toolContent,
            });
          }

          this.reportStatus("Думаю", "Обрабатываю результаты инструментов.");

          const isLastRound = round === MAX_ROUNDS - 1;
          result = await this.llm.request({
            messages: [...slimMessages, ...toolChain],
            prompt,
            operation: "chat-tool-result",
            agent: activeAgent,
            requestParts: context.parts,
            // Last round: no tools — force text answer, saves ~600 input tokens
            tools: isLastRound ? null : tools.length ? tools : null,
            options: chatOptions,
          });
        }

        result._calledTools = calledTools;
      }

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
        calledTools: result._calledTools ?? [],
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
