import { STAGE_LABELS, WORKFLOW_TRANSITIONS } from "./workflow-constants.js";

function normalizeTaskRequestText(value) {
  return String(value || "")
    .replace(/сразу\s+приступи\s+к\s+реализац(ии|ию)\s+задачи/giu, "")
    .replace(/минуя\s+стади(ю|и)\s+планировани(я|е)/giu, "")
    .replace(/пропус(ти|тить|кая)\s+стади(ю|и)\s+планировани(я|е)/giu, "")
    .replace(/skip\s+planning/giu, "")
    .replace(/without\s+planning/giu, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.,;:]+$/g, "");
}

export function extractUserProfile(document, parseLongTermDocument) {
  const sections = parseLongTermDocument(document);
  return sections
    .filter((section) => {
      return /профиль|стиль|предпочтен|инструмент|стек|язык/i.test(
        section.title,
      );
    })
    .map((section) => ({
      title: section.title,
      content: section.content,
    }));
}

export function extractProjectContext(document, parseLongTermDocument) {
  const sections = parseLongTermDocument(document);
  return sections
    .filter((section) => {
      return /проект|решени|ограничени|услови/i.test(section.title);
    })
    .map((section) => ({
      title: section.title,
      content: section.content,
    }));
}

export function buildBasePayload(memory, parseLongTermDocument, task) {
  const state = memory.getState();
  return {
    userProfile: extractUserProfile(
      state.longTermMemory.memoryDocument,
      parseLongTermDocument,
    ),
    projectContext: extractProjectContext(
      state.longTermMemory.memoryDocument,
      parseLongTermDocument,
    ),
    projectPolicy: state.longTermMemory.projectPolicy,
    activeTask: task,
    taskRequestNormalized: normalizeTaskRequestText(
      task?.sourceMessage || task?.title || "",
    ),
    workingMemory: {
      currentStage: state.workingMemory.currentStage,
      taskSummary: state.workingMemory.taskSummary,
      currentTask: state.workingMemory.currentTask,
      taskStatus: state.workingMemory.taskStatus,
      constraints: state.workingMemory.constraints,
      openQuestions: state.workingMemory.openQuestions,
      usedTools: state.workingMemory.usedTools,
    },
  };
}

export function buildStartPayload(
  memory,
  parseLongTermDocument,
  task,
  options,
  sanitizeString,
) {
  return {
    ...buildBasePayload(memory, parseLongTermDocument, task),
    userRequest: sanitizeString(options.userPrompt),
    workflowContract: {
      stages: Object.entries(STAGE_LABELS).map(([id, label]) => ({
        id,
        label,
        next: WORKFLOW_TRANSITIONS[id] || [],
      })),
      rules: [
        "planning обязателен перед execution",
        "переход между этапами выполняется только кодом workflow",
        "после завершения этапа требуется явное подтверждение пользователя",
        "если validation не пройден, задача возвращается в execution",
      ],
    },
    workflowCommands: {
      status: "/workflow status",
      approve: "/workflow approve",
      run: "/workflow run",
      retryPlanning: "/workflow retry-planning",
      backPlanning: "/workflow back-planning",
    },
  };
}
