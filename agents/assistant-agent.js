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
  }) {
    this.config = config;
    this.llm = llm;
    this.tokenAccounting = tokenAccounting;
    this.memory = memory;
    this.contextAssembler = contextAssembler;
    this.agentRegistry = agentRegistry;
    this.taskWorkflow = taskWorkflow;
    this.taskPolicy = taskPolicy;
    this.history = contextAssembler.history;
  }

  async chat(prompt) {
    const tasksBeforeUpdate = this.memory ? this.memory.getTasks() : [];
    this.history.addUser(prompt);
    await this.history.save();

    let memoryUpdateResult = null;

    if (this.memory) {
      try {
        memoryUpdateResult = await this.memory.updateFromUserMessage({
          userPrompt: prompt,
        });
      } catch (memoryError) {
        console.warn(`Память не обновлена до запроса: ${memoryError.message}`);
      }
    }

    if (this.taskWorkflow) {
      const workflowStatus = this.taskWorkflow.getStatus();

      if (workflowStatus.workflow.activeTaskId) {
        return {
          type: "workflow-blocked",
          message:
            "Сейчас активен workflow задачи. Подтвердите переход командой /workflow approve или запустите следующий этап через /workflow run.",
        };
      }

      const workflowTask = this.resolveWorkflowTask({
        tasksBeforeUpdate,
        memoryUpdateResult,
      });

      if (workflowTask) {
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
        const stageResult = await this.taskWorkflow.runCurrentStage();

        return {
          type: "workflow-stage",
          task: workflowTask,
          workflowNotice: startResult.notice,
          startResult,
          stageResult,
          workflowStatus: this.taskWorkflow.getStatus(),
        };
      }
    }

    const context = this.contextAssembler.assemble();

    try {
      const activeAgent = this.agentRegistry.getActiveAgent();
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
