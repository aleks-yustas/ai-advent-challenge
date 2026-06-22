import { parseLongTermDocument, sanitizeList, sanitizeString } from "./memory-normalizer.js";
import { STAGE_LABELS } from "./workflow/workflow-constants.js";
import {
  buildBasePayload,
  buildStartPayload,
} from "./workflow/workflow-payload.js";
import {
  asStructuredMessages,
  buildWorkflowRequestParts,
  composeOrchestratorPrompt,
} from "./workflow/workflow-prompt.js";

function nowIso() {
  return new Date().toISOString();
}

function detectRequestedSkippedStages(userPrompt) {
  const text = sanitizeString(userPrompt).toLowerCase();

  if (!text) {
    return [];
  }

  const stagePatterns = {
    planning: [
      /без\s+план/i,
      /пропус(ти|тить|кая)\s+.*план/i,
      /skip\s+planning/i,
      /without\s+planning/i,
      /сразу\s+к\s+реализац/i,
      /сразу\s+к\s+выполнен/i,
      /не\s+нужен\s+план/i,
    ],
    execution: [
      /без\s+выполнен/i,
      /без\s+реализац/i,
      /пропус(ти|тить|кая)\s+.*выполн/i,
      /пропус(ти|тить|кая)\s+.*реализац/i,
      /skip\s+execution/i,
      /without\s+execution/i,
      /skip\s+implementation/i,
    ],
    validation: [
      /без\s+валид/i,
      /без\s+проверк/i,
      /без\s+тест/i,
      /не\s+валидир/i,
      /не\s+проверя/i,
      /не\s+тестир/i,
      /пропус(ти|тить|кая)\s+.*валид/i,
      /пропус(ти|тить|кая)\s+.*проверк/i,
      /пропус(ти|тить|кая)\s+.*тест/i,
      /skip\s+validation/i,
      /without\s+validation/i,
      /skip\s+testing/i,
      /without\s+testing/i,
      /no\s+tests?/i,
    ],
  };

  return Object.entries(stagePatterns)
    .filter(([, patterns]) => patterns.some((pattern) => pattern.test(text)))
    .map(([stage]) => stage);
}

function buildWorkflowBypassNotice(skippedStages) {
  if (!skippedStages.length) {
    return "";
  }

  const stageLabels = skippedStages.map((stage) => stage.toUpperCase()).join(", ");
  const base = [
    `Нельзя пропустить стадии workflow: ${stageLabels}.`,
    "Контракт workflow обязателен: planning -> execution -> validation -> completion.",
  ];

  if (skippedStages.includes("planning")) {
    base.push(
      "Сейчас workflow остановлен перед planning.",
      "Подтвердите запуск planning командой /workflow approve.",
    );
  } else {
    base.push(
      "Запрошенные этапы все равно будут выполнены в штатном порядке.",
      "После каждого этапа потребуется явное подтверждение командой /workflow approve.",
    );
  }

  return base.join(" ");
}

export class TaskWorkflowService {
  constructor({
    llm,
    memory,
    agentRegistry,
    taskPolicy = null,
    payloadFormat = "toon",
    statusReporter = null,
  }) {
    this.llm = llm;
    this.memory = memory;
    this.agentRegistry = agentRegistry;
    this.taskPolicy = taskPolicy;
    this.payloadFormat = payloadFormat;
    this.statusReporter = statusReporter;
  }

  reportStatus(title, detail = "") {
    if (typeof this.statusReporter === "function") {
      this.statusReporter(title, detail);
    }
  }

  getStatus() {
    const workflow = this.memory.getWorkflowState();
    const task = workflow.activeTaskId
      ? this.memory.getTask(workflow.activeTaskId)
      : null;

    return {
      workflow,
      task,
      stageLabel: workflow.currentStage
        ? STAGE_LABELS[workflow.currentStage]
        : "",
    };
  }

  async start(taskId, options = {}) {
    const current = this.memory.getWorkflowState();

    if (current.activeTaskId && current.activeTaskId !== taskId) {
      throw new Error("Уже есть активная задача в workflow.");
    }

    const task = this.memory.getTask(taskId);

    if (!task) {
      throw new Error("Задача не найдена.");
    }

    if (["выполнена", "отменена"].includes(task.status)) {
      throw new Error("Нельзя запускать workflow для завершенной задачи.");
    }

    const policyCheck = this.taskPolicy?.evaluateTask({
      userPrompt: options.userPrompt,
      task,
    });

    if (policyCheck && !policyCheck.allowed) {
      const blockedTask = await this.memory.rejectTaskByPolicy(task.id, policyCheck);
      const error = new Error(policyCheck.message);
      error.code = "TASK_POLICY_VIOLATION";
      error.task = blockedTask;
      error.policyCheck = policyCheck;
      throw error;
    }

    this.reportStatus(
      "Готовлю workflow",
      "Собираю контекст для оркестратора и формирую старт задачи.",
    );
    const orchestrator = this.getOrchestratorAgent();
    const payload = buildStartPayload(
      this.memory,
      parseLongTermDocument,
      task,
      options,
      sanitizeString,
    );
    const messages = asStructuredMessages(
      orchestrator.systemPrompt,
      payload,
      this.payloadFormat,
    );
    this.reportStatus(
      "Запрос к оркестратору отправлен",
      "Определяю objective, successDefinition и workflow-ограничения.",
    );
    const response = await this.llm.requestJson({
      messages,
      prompt: `/workflow start ${task.id}`,
      operation: "workflow-orchestrator-start",
      agent: orchestrator,
      options: {
        temperature: 0.1,
        topP: 1,
        topK: 20,
      },
      requestParts: buildWorkflowRequestParts(messages, "workflow-orchestrator"),
      normalize: (data) => ({
        objective: sanitizeString(data?.objective),
        successDefinition: sanitizeString(data?.successDefinition),
        personalizationGuidance: sanitizeList(data?.personalizationGuidance),
        constraints: sanitizeList(data?.constraints),
        summary: sanitizeString(data?.summary),
        workflowNotice: sanitizeString(data?.workflowNotice),
      }),
    });

    const skippedStages = detectRequestedSkippedStages(options.userPrompt);
    const requiresPlanningApproval = true;
    const enforcedWorkflowNotice = buildWorkflowBypassNotice(skippedStages);
    const standardStartNotice = skippedStages.includes("planning")
      ? ""
      : "Задача поставлена в workflow. Planning не запускается автоматически: подтвердите старт командой /workflow approve.";
    const workflowNotice = [
      response.data.workflowNotice,
      standardStartNotice,
      enforcedWorkflowNotice,
    ]
      .filter(Boolean)
      .join(" ");

    const timestamp = nowIso();
    const updatedTask = await this.memory.updateTask(task.id, (currentTask) => ({
      ...currentTask,
      status: "в работе",
      updatedAt: timestamp,
      workflow: {
        ...(currentTask.workflow || {}),
        stage: "planning",
        stageStatus: "ready",
        objective: response.data.objective,
        successDefinition: response.data.successDefinition,
        executionPrompt: "",
        validationCriteria: [],
        expectedArtifacts: [],
        reports: {
          planning: null,
          execution: null,
          validation: null,
        },
        updatedAt: timestamp,
      },
    }));

    await this.memory.setWorkflowState({
      activeTaskId: updatedTask.id,
      currentStage: "planning",
      awaitingApproval: false,
      awaitingStageStartApproval: requiresPlanningApproval,
      updatedAt: timestamp,
    });

    await this.memory.setWorkingSnapshot({
      currentStage: STAGE_LABELS.planning,
      taskSummary: skippedStages.includes("planning")
        ? "Пользователь запросил пропуск planning. Workflow остановлен и ждет подтверждения запуска обязательной стадии planning."
        : response.data.summary ||
          response.data.objective ||
          "Задача поставлена в workflow и ожидает подтверждения запуска planning.",
      currentTask: updatedTask.title,
      taskStatus: updatedTask.status,
      constraints: response.data.constraints.length
        ? response.data.constraints
        : this.memory.getState().workingMemory.constraints,
    });

    return {
      task: updatedTask,
      orchestration: {
        ...response.data,
        workflowNotice,
      },
      notice: workflowNotice,
      requiresStageStartApproval: requiresPlanningApproval,
      accountingRecord: response.accountingRecord,
    };
  }

  async runCurrentStage() {
    const status = this.getStatus();
    const { workflow, task } = status;

    if (!task || !workflow.activeTaskId) {
      throw new Error("Нет активной задачи в workflow.");
    }

    if (workflow.awaitingStageStartApproval) {
      throw new Error(
        "Запуск текущего этапа заблокирован. Сначала подтвердите старт обязательной стадии командой /workflow approve.",
      );
    }

    if (workflow.awaitingApproval) {
      throw new Error("Сначала подтвердите завершение текущего этапа командой /workflow approve.");
    }

    if (!workflow.currentStage || workflow.currentStage === "completion") {
      throw new Error("Нет этапа для выполнения.");
    }

    if (workflow.currentStage === "planning") {
      return this.runPlanning(task);
    }

    if (workflow.currentStage === "execution") {
      return this.runExecution(task);
    }

    return this.runValidation(task);
  }

  async approvePendingStageStart() {
    const { workflow, task } = this.getStatus();

    if (!task || !workflow.activeTaskId) {
      throw new Error("Нет активной задачи в workflow.");
    }

    if (!workflow.awaitingStageStartApproval) {
      throw new Error("Workflow не ожидает подтверждения запуска стадии.");
    }

    const timestamp = nowIso();

    const updatedTask = await this.memory.updateTask(task.id, (currentTask) => ({
      ...currentTask,
      updatedAt: timestamp,
      workflow: {
        ...currentTask.workflow,
        stage: workflow.currentStage || "planning",
        stageStatus: "ready",
        updatedAt: timestamp,
      },
    }));

    await this.memory.setWorkflowState({
      activeTaskId: updatedTask.id,
      currentStage: workflow.currentStage || "planning",
      awaitingApproval: false,
      awaitingStageStartApproval: false,
      updatedAt: timestamp,
    });

    await this.memory.setWorkingSnapshot({
      currentStage:
        STAGE_LABELS[workflow.currentStage || "planning"] ||
        STAGE_LABELS.planning,
      taskSummary:
        "Пользователь подтвердил запуск обязательной стадии workflow.",
      currentTask: updatedTask.title,
      taskStatus: "в работе",
    });

    return {
      task: updatedTask,
      nextStage: workflow.currentStage || "planning",
      completed: false,
      approvalMode: "start-stage",
    };
  }

  async restartPlanning() {
    const { workflow, task } = this.getStatus();

    if (!task || !workflow.activeTaskId) {
      throw new Error("Нет активной задачи в workflow.");
    }

    if (workflow.currentStage !== "planning") {
      throw new Error("Повтор planning доступен только на этапе planning.");
    }

    const timestamp = nowIso();
    const updatedTask = await this.memory.updateTask(task.id, (currentTask) => ({
      ...currentTask,
      updatedAt: timestamp,
      workflow: {
        ...currentTask.workflow,
        stage: "planning",
        stageStatus: "ready",
        executionPrompt: "",
        validationCriteria: [],
        expectedArtifacts: [],
        reports: {
          ...currentTask.workflow.reports,
          planning: null,
          execution: null,
          validation: null,
        },
        updatedAt: timestamp,
      },
    }));

    await this.memory.setWorkflowState({
      activeTaskId: updatedTask.id,
      currentStage: "planning",
      awaitingApproval: false,
      awaitingStageStartApproval: false,
      updatedAt: timestamp,
    });

    await this.memory.setWorkingSnapshot({
      currentStage: STAGE_LABELS.planning,
      taskSummary: "Планирование перезапущено по запросу пользователя.",
      currentTask: updatedTask.title,
      taskStatus: "в работе",
      openQuestions: [],
    });

    return this.runPlanning(updatedTask);
  }

  async returnToPlanning() {
    const { workflow, task } = this.getStatus();

    if (!task || !workflow.activeTaskId) {
      throw new Error("Нет активной задачи в workflow.");
    }

    if (!["execution", "validation"].includes(workflow.currentStage)) {
      throw new Error(
        "Возврат в planning доступен только с этапов execution или validation.",
      );
    }

    const timestamp = nowIso();
    const updatedTask = await this.memory.updateTask(task.id, (currentTask) => ({
      ...currentTask,
      updatedAt: timestamp,
      workflow: {
        ...currentTask.workflow,
        stage: "planning",
        stageStatus: "ready",
        executionPrompt: "",
        validationCriteria: [],
        expectedArtifacts: [],
        reports: {
          ...currentTask.workflow.reports,
          planning: currentTask.workflow.reports?.planning || null,
          execution: null,
          validation: null,
        },
        updatedAt: timestamp,
      },
    }));

    await this.memory.setWorkflowState({
      activeTaskId: updatedTask.id,
      currentStage: "planning",
      awaitingApproval: false,
      awaitingStageStartApproval: false,
      updatedAt: timestamp,
    });

    await this.memory.setWorkingSnapshot({
      currentStage: STAGE_LABELS.planning,
      taskSummary:
        "Пользователь вернул задачу из execution/validation обратно в planning.",
      currentTask: updatedTask.title,
      taskStatus: "в работе",
      openQuestions: [],
    });

    return this.runPlanning(updatedTask);
  }

  async approveCurrentStage() {
    const { workflow, task } = this.getStatus();

    if (!task || !workflow.activeTaskId) {
      throw new Error("Нет активной задачи в workflow.");
    }

    if (!workflow.awaitingApproval) {
      throw new Error("Текущий этап еще не ожидает подтверждения.");
    }

    const timestamp = nowIso();

    if (workflow.currentStage === "planning") {
      const updatedTask = await this.memory.updateTask(task.id, (currentTask) => ({
        ...currentTask,
        updatedAt: timestamp,
        workflow: {
          ...currentTask.workflow,
          stage: "execution",
          stageStatus: "ready",
          updatedAt: timestamp,
        },
      }));

      await this.memory.setWorkflowState({
        activeTaskId: updatedTask.id,
        currentStage: "execution",
        awaitingApproval: false,
        awaitingStageStartApproval: false,
        updatedAt: timestamp,
      });

      await this.memory.setWorkingSnapshot({
        currentStage: STAGE_LABELS.execution,
        taskSummary: "Планирование подтверждено. Задача передана на выполнение.",
        currentTask: updatedTask.title,
        taskStatus: "в работе",
      });

      return {
        task: updatedTask,
        nextStage: "execution",
      };
    }

    if (workflow.currentStage === "execution") {
      const updatedTask = await this.memory.updateTask(task.id, (currentTask) => ({
        ...currentTask,
        updatedAt: timestamp,
        workflow: {
          ...currentTask.workflow,
          stage: "validation",
          stageStatus: "ready",
          updatedAt: timestamp,
        },
      }));

      await this.memory.setWorkflowState({
        activeTaskId: updatedTask.id,
        currentStage: "validation",
        awaitingApproval: false,
        awaitingStageStartApproval: false,
        updatedAt: timestamp,
      });

      await this.memory.setWorkingSnapshot({
        currentStage: STAGE_LABELS.validation,
        taskSummary: "Выполнение подтверждено. Задача передана на проверку.",
        currentTask: updatedTask.title,
        taskStatus: "в работе",
      });

      return {
        task: updatedTask,
        nextStage: "validation",
      };
    }

    const validationReport = task.workflow?.reports?.validation;
    const executionReport = task.workflow?.reports?.execution;

    if (validationReport?.passed) {
      const updatedTask = await this.memory.updateTask(task.id, (currentTask) => ({
        ...currentTask,
        status: "выполнена",
        result: executionReport?.result || currentTask.result,
        updatedAt: timestamp,
        workflow: {
          ...currentTask.workflow,
          stage: "completion",
          stageStatus: "completed",
          updatedAt: timestamp,
        },
      }));

      await this.memory.setWorkflowState({
        activeTaskId: "",
        currentStage: "completion",
        awaitingApproval: false,
        awaitingStageStartApproval: false,
        updatedAt: timestamp,
      });

      await this.memory.setWorkingSnapshot({
        currentStage: STAGE_LABELS.completion,
        taskSummary:
          validationReport.summary ||
          "Проверка пройдена. Задача завершена.",
        currentTask: updatedTask.title,
        taskStatus: "выполнена",
        artifacts: executionReport?.artifacts || [],
      });

      return {
        task: updatedTask,
        nextStage: "completion",
        completed: true,
      };
    }

    const updatedTask = await this.memory.updateTask(task.id, (currentTask) => ({
      ...currentTask,
      updatedAt: timestamp,
      workflow: {
        ...currentTask.workflow,
        stage: "execution",
        stageStatus: "ready",
        updatedAt: timestamp,
      },
    }));

    await this.memory.setWorkflowState({
      activeTaskId: updatedTask.id,
      currentStage: "execution",
      awaitingApproval: false,
      awaitingStageStartApproval: false,
      updatedAt: timestamp,
    });

    await this.memory.setWorkingSnapshot({
      currentStage: STAGE_LABELS.execution,
      taskSummary:
        validationReport?.summary ||
        "Проверка не пройдена. Задача возвращена на выполнение.",
      currentTask: updatedTask.title,
      taskStatus: "в работе",
      openQuestions: validationReport?.issues || [],
    });

    return {
      task: updatedTask,
      nextStage: "execution",
      completed: false,
    };
  }

  requireAgent(agentId) {
    const agent = this.agentRegistry.findAgent(agentId);

    if (!agent) {
      throw new Error(`Агент не найден: ${agentId}`);
    }

    return agent;
  }

  getOrchestratorAgent() {
    const activeAgent = this.agentRegistry.getActiveAgent();
    const workflowOrchestrator = this.requireAgent("orchestrator");

    if (!activeAgent) {
      return workflowOrchestrator;
    }

    return {
      ...activeAgent,
      id: `${activeAgent.id}:orchestrator`,
      name: `${activeAgent.name} / Orchestrator`,
      systemPrompt: this.composeOrchestratorPrompt(
        activeAgent.systemPrompt,
        workflowOrchestrator.systemPrompt,
      ),
      baseAgentId: activeAgent.id,
      baseAgentName: activeAgent.name,
      workflowAgentId: workflowOrchestrator.id,
      workflowAgentName: workflowOrchestrator.name,
    };
  }

  composeOrchestratorPrompt(basePrompt, workflowPrompt) {
    return composeOrchestratorPrompt(basePrompt, workflowPrompt, sanitizeString);
  }

  async runPlanning(task) {
    this.reportStatus(
      "Запускаю planning",
      "Передаю задачу агенту-планировщику для подготовки технического brief.",
    );
    const planner = this.requireAgent("planner");
    const payload = {
      ...buildBasePayload(this.memory, parseLongTermDocument, task),
      workflow: task.workflow,
    };
    const messages = asStructuredMessages(
      planner.systemPrompt,
      payload,
      this.payloadFormat,
    );
    const response = await this.llm.requestJson({
      messages,
      prompt: `/workflow run planning ${task.id}`,
      operation: "workflow-planning",
      agent: planner,
      options: {
        temperature: 0.1,
        topP: 1,
        topK: 20,
      },
      requestParts: buildWorkflowRequestParts(messages, "workflow-planning"),
      normalize: (data) => ({
        summary: sanitizeString(data?.summary),
        executionTaskSpec: sanitizeString(data?.executionTaskSpec),
        validationTaskSpec: sanitizeString(data?.validationTaskSpec),
        executionPrompt: sanitizeString(data?.executionPrompt),
        validationCriteria: sanitizeList(data?.validationCriteria),
        expectedArtifacts: sanitizeList(data?.expectedArtifacts),
        usedTools: sanitizeList(data?.usedTools),
      }),
    });

    const timestamp = nowIso();
    const updatedTask = await this.memory.updateTask(task.id, (currentTask) => ({
      ...currentTask,
      updatedAt: timestamp,
      workflow: {
        ...currentTask.workflow,
        stage: "planning",
        stageStatus: "awaiting_approval",
        executionTaskSpec: response.data.executionTaskSpec,
        validationTaskSpec: response.data.validationTaskSpec,
        executionPrompt: response.data.executionPrompt,
        validationCriteria: response.data.validationCriteria,
        expectedArtifacts: response.data.expectedArtifacts,
        reports: {
          ...currentTask.workflow.reports,
          planning: {
            stage: "planning",
            summary: response.data.summary,
            result: response.data.summary,
            completedAt: timestamp,
            artifacts: response.data.expectedArtifacts,
            executionTaskSpec: response.data.executionTaskSpec,
            validationTaskSpec: response.data.validationTaskSpec,
            executionPrompt: response.data.executionPrompt,
            validationCriteria: response.data.validationCriteria,
            expectedArtifacts: response.data.expectedArtifacts,
          },
        },
        updatedAt: timestamp,
      },
    }));

    await this.memory.setWorkflowState({
      activeTaskId: updatedTask.id,
      currentStage: "planning",
      awaitingApproval: true,
      awaitingStageStartApproval: false,
      updatedAt: timestamp,
    });

    await this.memory.setWorkingSnapshot({
      currentStage: STAGE_LABELS.planning,
      taskSummary: response.data.summary,
      currentTask: updatedTask.title,
      taskStatus: "в работе",
      usedTools: response.data.usedTools,
      artifacts: response.data.expectedArtifacts,
    });

      return {
        stage: "planning",
        stageLabel: STAGE_LABELS.planning,
        task: updatedTask,
        report: response.data,
        accountingRecord: response.accountingRecord,
      };
  }

  async runExecution(task) {
    this.reportStatus(
      "Запускаю execution",
      "Передаю утвержденное ТЗ агенту-исполнителю.",
    );
    const executor = this.requireAgent("executor");
    const payload = {
      ...buildBasePayload(this.memory, parseLongTermDocument, task),
      workflow: task.workflow,
      executionTaskSpec: task.workflow.executionTaskSpec,
      validationTaskSpec: task.workflow.validationTaskSpec,
      executionPrompt: task.workflow.executionPrompt,
      validationCriteria: task.workflow.validationCriteria,
      expectedArtifacts: task.workflow.expectedArtifacts,
      planningReport: task.workflow.reports.planning,
    };
    const messages = asStructuredMessages(
      executor.systemPrompt,
      payload,
      this.payloadFormat,
    );
    const response = await this.llm.requestJson({
      messages,
      prompt: `/workflow run execution ${task.id}`,
      operation: "workflow-execution",
      agent: executor,
      options: {
        temperature: 0.1,
        topP: 1,
        topK: 20,
      },
      requestParts: buildWorkflowRequestParts(messages, "workflow-execution"),
      normalize: (data) => ({
        summary: sanitizeString(data?.summary),
        result: sanitizeString(data?.result),
        artifacts: sanitizeList(data?.artifacts),
        deliverables: Array.isArray(data?.deliverables)
          ? data.deliverables
              .map((item) => ({
                name: sanitizeString(item?.name),
                content: sanitizeString(item?.content),
              }))
              .filter((item) => item.name || item.content)
          : [],
        usedTools: sanitizeList(data?.usedTools),
        openQuestions: sanitizeList(data?.openQuestions),
      }),
    });

    const timestamp = nowIso();
    const updatedTask = await this.memory.updateTask(task.id, (currentTask) => ({
      ...currentTask,
      result: response.data.result || currentTask.result,
      updatedAt: timestamp,
      workflow: {
        ...currentTask.workflow,
        stage: "execution",
        stageStatus: "awaiting_approval",
        reports: {
          ...currentTask.workflow.reports,
          execution: {
            stage: "execution",
            summary: response.data.summary,
            result: response.data.result,
            completedAt: timestamp,
            artifacts: response.data.artifacts,
            deliverables: response.data.deliverables,
            usedTools: response.data.usedTools,
            openQuestions: response.data.openQuestions,
          },
        },
        updatedAt: timestamp,
      },
    }));

    await this.memory.setWorkflowState({
      activeTaskId: updatedTask.id,
      currentStage: "execution",
      awaitingApproval: true,
      awaitingStageStartApproval: false,
      updatedAt: timestamp,
    });

    await this.memory.setWorkingSnapshot({
      currentStage: STAGE_LABELS.execution,
      taskSummary: response.data.summary,
      currentTask: updatedTask.title,
      taskStatus: "в работе",
      usedTools: response.data.usedTools,
      openQuestions: response.data.openQuestions,
      artifacts: response.data.artifacts,
    });

      return {
        stage: "execution",
        stageLabel: STAGE_LABELS.execution,
        task: updatedTask,
        report: response.data,
        accountingRecord: response.accountingRecord,
      };
  }

  async runValidation(task) {
    this.reportStatus(
      "Запускаю validation",
      "Передаю результат и критерии агенту-валидатору.",
    );
    const validator = this.requireAgent("validator");
    const payload = {
      ...buildBasePayload(this.memory, parseLongTermDocument, task),
      workflow: task.workflow,
      executionTaskSpec: task.workflow.executionTaskSpec,
      validationTaskSpec: task.workflow.validationTaskSpec,
      validationCriteria: task.workflow.validationCriteria,
      executionReport: task.workflow.reports.execution,
      planningReport: task.workflow.reports.planning,
    };
    const messages = asStructuredMessages(
      validator.systemPrompt,
      payload,
      this.payloadFormat,
    );
    const response = await this.llm.requestJson({
      messages,
      prompt: `/workflow run validation ${task.id}`,
      operation: "workflow-validation",
      agent: validator,
      options: {
        temperature: 0.1,
        topP: 1,
        topK: 20,
      },
      requestParts: buildWorkflowRequestParts(messages, "workflow-validation"),
      normalize: (data) => ({
        summary: sanitizeString(data?.summary),
        passed: Boolean(data?.passed),
        issues: sanitizeList(data?.issues),
        recommendedNextStage: sanitizeString(data?.recommendedNextStage),
      }),
    });

    const timestamp = nowIso();
    const updatedTask = await this.memory.updateTask(task.id, (currentTask) => ({
      ...currentTask,
      updatedAt: timestamp,
      workflow: {
        ...currentTask.workflow,
        stage: "validation",
        stageStatus: "awaiting_approval",
        reports: {
          ...currentTask.workflow.reports,
          validation: {
            stage: "validation",
            summary: response.data.summary,
            result: response.data.summary,
            completedAt: timestamp,
            artifacts: [],
            passed: response.data.passed,
            issues: response.data.issues,
            recommendedNextStage: sanitizeString(
              response.data.recommendedNextStage,
            ),
          },
        },
        updatedAt: timestamp,
      },
    }));

    await this.memory.setWorkflowState({
      activeTaskId: updatedTask.id,
      currentStage: "validation",
      awaitingApproval: true,
      awaitingStageStartApproval: false,
      updatedAt: timestamp,
    });

    await this.memory.setWorkingSnapshot({
      currentStage: STAGE_LABELS.validation,
      taskSummary: response.data.summary,
      currentTask: updatedTask.title,
      taskStatus: response.data.passed ? "в работе" : "заблокирована",
      openQuestions: response.data.issues,
    });

      return {
        stage: "validation",
        stageLabel: STAGE_LABELS.validation,
        task: updatedTask,
        report: response.data,
        accountingRecord: response.accountingRecord,
      };
  }
}
