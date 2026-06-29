export const TASK_STATUSES = [
  "новая",
  "в работе",
  "ожидает данных",
  "заблокирована",
  "выполнена",
  "отменена",
];

export const TASK_STAGES = [
  "planning",
  "execution",
  "validation",
  "completion",
];

export const WORKFLOW_STAGE_STATUSES = [
  "idle",
  "ready",
  "awaiting_approval",
  "completed",
];

function createDefaultProjectPolicy() {
  return {
    invariants: [],
    constraints: [],
  };
}

export function createDefaultMemoryState() {
  return {
    version: 4,
    updatedAt: null,
    workingMemory: {
      currentStage: "",
      taskSummary: "",
      currentTask: "",
      taskStatus: "",
      usedTools: [],
      agentTasks: [],
      constraints: [],
      openQuestions: [],
      artifacts: [],
      workflow: {
        activeTaskId: "",
        currentStage: "",
        awaitingApproval: false,
        awaitingStageStartApproval: false,
        updatedAt: "",
      },
    },
    longTermMemory: {
      memoryDocument: "",
      projectPolicy: createDefaultProjectPolicy(),
    },
  };
}

export function sanitizeString(value) {
  return typeof value === "string" ? value.trim() : "";
}

export function sanitizeList(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return [
    ...new Set(value.map((item) => String(item || "").trim()).filter(Boolean)),
  ];
}

function slugify(value) {
  const text = sanitizeString(value).toLowerCase();
  const normalized = text
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return normalized || "task";
}

function normalizePolicyRuleId(rule, fallbackPrefix, index) {
  const explicitId = sanitizeString(rule?.id);
  if (explicitId) {
    return slugify(explicitId);
  }

  const title = sanitizeString(rule?.title || rule?.summary);
  return `${fallbackPrefix}-${slugify(title || String(index + 1))}`;
}

function normalizePolicyRules(value, fallbackPrefix) {
  if (!Array.isArray(value)) {
    return [];
  }

  const rules = value
    .map((rule, index) => ({
      id: normalizePolicyRuleId(rule, fallbackPrefix, index),
      title: sanitizeString(rule?.title || rule?.summary),
      summary: sanitizeString(rule?.summary),
      matchAny: sanitizeList(rule?.matchAny),
      violationMessage: sanitizeString(rule?.violationMessage),
    }))
    .filter((rule) => {
      return (
        rule.title ||
        rule.summary ||
        rule.matchAny.length > 0 ||
        rule.violationMessage
      );
    });

  const filtered = rules.filter((rule) => {
    const text = [
      sanitizeString(rule.id),
      sanitizeString(rule.title),
      sanitizeString(rule.summary),
      sanitizeString(rule.violationMessage),
      ...sanitizeList(rule.matchAny),
    ]
      .join("\n")
      .toLowerCase();

    const isLegacyPythonPreference =
      /python scripts with stdlib only/.test(text) &&
      /(пиши на python|скрипт на python|python скрипт|на пайтон|напиши скрипт)/.test(
        text,
      );

    return !isLegacyPythonPreference;
  });

  const unique = new Map();
  for (const rule of filtered) {
    unique.set(rule.id, rule);
  }

  return [...unique.values()];
}

function normalizeProjectPolicy(value) {
  return {
    invariants: normalizePolicyRules(value?.invariants, "invariant"),
    constraints: normalizePolicyRules(value?.constraints, "constraint"),
  };
}

function normalizeTaskStatus(value) {
  const raw = sanitizeString(value).toLowerCase();
  const aliases = new Map([
    ["new", "новая"],
    ["новая", "новая"],
    ["не выполнено", "новая"],
    ["not_done", "новая"],
    ["todo", "новая"],
    ["in_progress", "в работе"],
    ["in progress", "в работе"],
    ["в работе", "в работе"],
    ["working", "в работе"],
    ["waiting", "ожидает данных"],
    ["waiting_for_data", "ожидает данных"],
    ["ожидает данных", "ожидает данных"],
    ["needs_input", "ожидает данных"],
    ["blocked", "заблокирована"],
    ["заблокирована", "заблокирована"],
    ["done", "выполнена"],
    ["completed", "выполнена"],
    ["выполнена", "выполнена"],
    ["выполнено", "выполнена"],
    ["cancelled", "отменена"],
    ["canceled", "отменена"],
    ["отменена", "отменена"],
  ]);

  return aliases.get(raw) || raw || "новая";
}

function normalizeTaskArtifacts(value) {
  return sanitizeList(value);
}

function normalizeStage(value) {
  const stage = sanitizeString(value).toLowerCase();
  return TASK_STAGES.includes(stage) ? stage : "";
}

function normalizeWorkflowStageStatus(value) {
  const status = sanitizeString(value).toLowerCase();
  return WORKFLOW_STAGE_STATUSES.includes(status) ? status : "idle";
}

function normalizeStageReport(report, stage) {
  if (!report || typeof report !== "object") {
    return null;
  }

  const normalized = {
    stage,
    summary: sanitizeString(report.summary),
    result: sanitizeString(report.result),
    completedAt: sanitizeString(report.completedAt),
    artifacts: sanitizeList(report.artifacts),
  };

  if (stage === "planning") {
    normalized.executionPrompt = sanitizeString(report.executionPrompt);
    normalized.validationCriteria = sanitizeList(report.validationCriteria);
    normalized.expectedArtifacts = sanitizeList(report.expectedArtifacts);
  }

  if (stage === "execution") {
    normalized.usedTools = sanitizeList(report.usedTools);
    normalized.openQuestions = sanitizeList(report.openQuestions);
    normalized.deliverables = Array.isArray(report.deliverables)
      ? report.deliverables
          .map((item) => ({
            name: sanitizeString(item?.name),
            content: sanitizeString(item?.content),
          }))
          .filter((item) => item.name || item.content)
      : [];
  }

  if (stage === "validation") {
    normalized.passed = Boolean(report.passed);
    normalized.issues = sanitizeList(report.issues);
    normalized.recommendedNextStage = normalizeStage(
      report.recommendedNextStage,
    );
  }

  return normalized;
}

function createDefaultTaskWorkflow() {
  return {
    stage: "",
    stageStatus: "idle",
    objective: "",
    successDefinition: "",
    executionPrompt: "",
    validationCriteria: [],
    expectedArtifacts: [],
    reports: {
      planning: null,
      execution: null,
      validation: null,
    },
    updatedAt: "",
  };
}

function normalizeTaskWorkflow(value) {
  const defaults = createDefaultTaskWorkflow();

  return {
    stage: normalizeStage(value?.stage),
    stageStatus: normalizeWorkflowStageStatus(value?.stageStatus),
    objective: sanitizeString(value?.objective),
    successDefinition: sanitizeString(value?.successDefinition),
    executionPrompt: sanitizeString(value?.executionPrompt),
    validationCriteria: sanitizeList(value?.validationCriteria),
    expectedArtifacts: sanitizeList(value?.expectedArtifacts),
    reports: {
      planning: normalizeStageReport(value?.reports?.planning, "planning"),
      execution: normalizeStageReport(value?.reports?.execution, "execution"),
      validation: normalizeStageReport(value?.reports?.validation, "validation"),
    },
    updatedAt: sanitizeString(value?.updatedAt || defaults.updatedAt),
  };
}

function normalizeWorkingWorkflow(value) {
  return {
    activeTaskId: sanitizeString(value?.activeTaskId),
    currentStage: normalizeStage(value?.currentStage),
    awaitingApproval: Boolean(value?.awaitingApproval),
    awaitingStageStartApproval: Boolean(value?.awaitingStageStartApproval),
    updatedAt: sanitizeString(value?.updatedAt),
  };
}

function buildTaskId(item, title) {
  const explicitId = sanitizeString(item?.id);
  if (explicitId) {
    return slugify(explicitId);
  }

  return slugify(title);
}

export function normalizeAgentTasks(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  const tasks = [];

  for (const item of value) {
    const title = sanitizeString(item?.title || item?.task);
    const status = normalizeTaskStatus(item?.status);
    const result = sanitizeString(item?.result);
    const sourceMessage = sanitizeString(item?.sourceMessage);
    const updatedAt = sanitizeString(item?.updatedAt);
    const artifacts = normalizeTaskArtifacts(item?.artifacts);

    if (!title) {
      continue;
    }

    tasks.push({
      id: buildTaskId(item, title),
      title,
      status,
      result,
      sourceMessage,
      updatedAt,
      artifacts,
      workflow: normalizeTaskWorkflow(item?.workflow),
    });
  }

  const unique = new Map();
  for (const task of tasks) {
    unique.set(task.id, task);
  }

  return [...unique.values()];
}

export function normalizeProjectValue(value) {
  if (Array.isArray(value)) {
    const list = sanitizeList(value);
    return list.length > 0 ? list : null;
  }

  if (typeof value === "string") {
    const text = value.trim();
    return text || null;
  }

  return null;
}

export function normalizeMemoryState(state) {
  const defaults = createDefaultMemoryState();

  return {
    version: Number(state?.version) || defaults.version,
    updatedAt: state?.updatedAt || null,
    workingMemory: {
      currentStage: sanitizeString(state?.workingMemory?.currentStage),
      taskSummary: sanitizeString(state?.workingMemory?.taskSummary),
      currentTask: sanitizeString(state?.workingMemory?.currentTask),
      taskStatus: normalizeTaskStatus(state?.workingMemory?.taskStatus),
      usedTools: sanitizeList(state?.workingMemory?.usedTools),
      agentTasks: normalizeAgentTasks(state?.workingMemory?.agentTasks),
      constraints: sanitizeList(state?.workingMemory?.constraints),
      openQuestions: sanitizeList(state?.workingMemory?.openQuestions),
      artifacts: sanitizeList(state?.workingMemory?.artifacts),
      workflow: normalizeWorkingWorkflow(state?.workingMemory?.workflow),
    },
    longTermMemory: {
      memoryDocument: sanitizeString(state?.longTermMemory?.memoryDocument),
      projectPolicy: normalizeProjectPolicy(state?.longTermMemory?.projectPolicy),
    },
  };
}

export function normalizeMemoryAnalysis(parsed) {
  return {
    workingMemory: {
      currentStage: sanitizeString(parsed?.workingMemory?.currentStage),
      taskSummary: sanitizeString(parsed?.workingMemory?.taskSummary),
      currentTask: sanitizeString(parsed?.workingMemory?.currentTask),
      taskStatus: normalizeTaskStatus(parsed?.workingMemory?.taskStatus),
      usedTools: sanitizeList(parsed?.workingMemory?.usedTools),
      agentTasks: normalizeAgentTasks(parsed?.workingMemory?.agentTasks),
      constraints: sanitizeList(parsed?.workingMemory?.constraints),
      openQuestions: sanitizeList(parsed?.workingMemory?.openQuestions),
      artifacts: sanitizeList(parsed?.workingMemory?.artifacts),
      workflow: normalizeWorkingWorkflow(parsed?.workingMemory?.workflow),
    },
    longTermMemory: {
      memoryDocument: sanitizeString(parsed?.longTermMemory?.memoryDocument),
      projectPolicy: normalizeProjectPolicy(parsed?.longTermMemory?.projectPolicy),
    },
  };
}

export function hasMemoryState(state) {
  const { workingMemory, longTermMemory } = state;

  return Boolean(
    workingMemory.taskSummary ||
      workingMemory.currentStage ||
      workingMemory.currentTask ||
      workingMemory.taskStatus ||
      workingMemory.usedTools.length ||
      workingMemory.agentTasks.length ||
      workingMemory.constraints.length ||
      workingMemory.openQuestions.length ||
      workingMemory.artifacts.length ||
      workingMemory.workflow.activeTaskId ||
      longTermMemory.memoryDocument ||
      longTermMemory.projectPolicy.invariants.length ||
      longTermMemory.projectPolicy.constraints.length,
  );
}

export function getMemoryStats(state) {
  const working = state.workingMemory;
  const longTerm = state.longTermMemory;

  return {
    workingItems:
      Number(Boolean(working.currentStage)) +
      Number(Boolean(working.currentTask)) +
      Number(Boolean(working.taskStatus)) +
      working.usedTools.length +
      working.agentTasks.length +
      working.constraints.length +
      working.openQuestions.length +
      working.artifacts.length +
      Number(Boolean(working.workflow.activeTaskId)),
    longTermItems:
      Number(Boolean(longTerm.memoryDocument)) +
      longTerm.projectPolicy.invariants.length +
      longTerm.projectPolicy.constraints.length,
    hasTaskSummary: Boolean(working.taskSummary),
    updatedAt: state.updatedAt,
  };
}

function formatPolicyRules(title, rules) {
  if (!rules || rules.length === 0) {
    return `${title}: -`;
  }

  return [
    `${title}:`,
    ...rules.map((rule) => {
      const matchers = rule.matchAny.length
        ? ` | match: ${rule.matchAny.join("; ")}`
        : "";
      const message = rule.violationMessage
        ? ` | message: ${rule.violationMessage}`
        : "";
      return `- ${rule.id} | ${rule.title || rule.summary || "-"}${matchers}${message}`;
    }),
  ].join("\n");
}

export function formatMemoryList(title, items) {
  if (!items || items.length === 0) {
    return `${title}: -`;
  }

  return `${title}: ${items.join("; ")}`;
}

export function formatMemoryAgentTasks(agentTasks) {
  if (!agentTasks || agentTasks.length === 0) {
    return "Agent tasks: -";
  }

  return [
    "Agent tasks:",
    ...agentTasks.map((item) => {
      const source = item.sourceMessage ? ` | source: ${item.sourceMessage}` : "";
      const result = item.result ? ` | result: ${item.result}` : "";
      const workflow = item.workflow?.stage
        ? ` | workflow: ${item.workflow.stage}/${item.workflow.stageStatus}`
        : "";
      return `- ${item.id} | ${item.title} | status: ${item.status || "-"}${workflow}${source}${result}`;
    }),
  ].join("\n");
}

export function parseLongTermDocument(document) {
  const text = sanitizeString(document);

  if (!text) {
    return [];
  }

  const lines = text.split(/\r?\n/);
  const sections = [];
  let current = null;

  for (const line of lines) {
    const heading = line.match(/^##\s+(.+)$/);

    if (heading) {
      current = {
        title: sanitizeString(heading[1]),
        content: [],
      };
      sections.push(current);
      continue;
    }

    if (current) {
      current.content.push(line);
    }
  }

  return sections.map((section) => ({
    title: section.title,
    content: section.content.join("\n").trim(),
  }));
}

function getSectionByPatterns(sections, patterns) {
  return sections.find((section) => {
    return patterns.some((pattern) => pattern.test(section.title));
  });
}

function buildProjectMemoryBlock(sections) {
  const selected = [
    getSectionByPatterns(sections, [/проект/i]),
    getSectionByPatterns(sections, [/инструмент/i, /стек/i, /язык/i]),
    getSectionByPatterns(sections, [/решени/i]),
  ].filter(Boolean);

  if (selected.length === 0) {
    return "";
  }

  return selected
    .map((section) => [`## ${section.title}`, section.content].join("\n"))
    .join("\n\n");
}

function buildPersonaMemoryBlock(sections) {
  const selected = sections.filter((section) => {
    return /профиль|стиль|предпочтен/i.test(section.title);
  });

  if (selected.length === 0) {
    return "";
  }

  return selected
    .map((section) => [`## ${section.title}`, section.content].join("\n"))
    .join("\n\n");
}

function buildLongTermConstraintsBlock(sections) {
  const constraintsSection = getSectionByPatterns(sections, [
    /ограничени/i,
    /услови/i,
  ]);

  return constraintsSection?.content || "";
}

function buildOpenTasksBlock(agentTasks) {
  const openTasks = (agentTasks || []).filter((task) => {
    return !["выполнена", "отменена"].includes(task.status);
  });

  if (openTasks.length === 0) {
    return "";
  }

  return openTasks
    .map((task) => {
      const result = task.result ? ` | result: ${task.result}` : "";
      return `- ${task.id} | ${task.title} | ${task.status}${result}`;
    })
    .join("\n");
}

function buildGlobalConstraintsBlock(state, sections) {
  const values = [
    ...sanitizeList(state?.workingMemory?.constraints),
    ...sanitizeList(
      state?.longTermMemory?.projectPolicy?.constraints.flatMap((rule) => {
        return [rule.title, rule.summary].filter(Boolean);
      }),
    ),
    ...sanitizeString(buildLongTermConstraintsBlock(sections))
      .split(/\r?\n/)
      .map((line) => line.replace(/^[-*]\s*/, "").trim())
      .filter(Boolean),
  ];

  const unique = [...new Set(values)];
  return unique.join("\n");
}

function buildWorkingStateBlock(workingMemory) {
  const sections = [
    `currentStage: ${workingMemory.currentStage || "-"}`,
    `taskSummary: ${workingMemory.taskSummary || "-"}`,
    `currentTask: ${workingMemory.currentTask || "-"}`,
    `taskStatus: ${workingMemory.taskStatus || "-"}`,
    `workflowActiveTaskId: ${workingMemory.workflow?.activeTaskId || "-"}`,
    `workflowCurrentStage: ${workingMemory.workflow?.currentStage || "-"}`,
    `workflowAwaitingApproval: ${String(Boolean(workingMemory.workflow?.awaitingApproval))}`,
    `workflowAwaitingStageStartApproval: ${String(Boolean(workingMemory.workflow?.awaitingStageStartApproval))}`,
    formatMemoryList("Used tools", workingMemory.usedTools),
    formatMemoryList("Open questions", workingMemory.openQuestions),
    formatMemoryList("Artifacts", workingMemory.artifacts),
  ];

  return sections.join("\n");
}

function buildProjectPolicyBlock(projectPolicy) {
  const invariants = formatPolicyRules(
    "Project invariants",
    projectPolicy?.invariants,
  );
  const constraints = formatPolicyRules(
    "Project constraints",
    projectPolicy?.constraints,
  );

  if (
    invariants === "Project invariants: -" &&
    constraints === "Project constraints: -"
  ) {
    return "";
  }

  return [invariants, constraints].join("\n");
}

export function buildMemoryContextMessages(
  state,
  { includeTaskContext = true, contextProfile = "task" } = {},
) {
  if (!hasMemoryState(state)) {
    return [];
  }

  const { workingMemory, longTermMemory } = state;
  const parsedSections = parseLongTermDocument(longTermMemory.memoryDocument);
  const personaMemory = buildPersonaMemoryBlock(parsedSections);
  const projectMemory = buildProjectMemoryBlock(parsedSections);
  const openTasks = buildOpenTasksBlock(workingMemory.agentTasks);
  const globalConstraints = buildGlobalConstraintsBlock(state, parsedSections);
  const workingState = buildWorkingStateBlock(workingMemory);
  const projectPolicy = buildProjectPolicyBlock(longTermMemory.projectPolicy);
  const messages = [];
  const isLight = contextProfile === "light";
  const isProject = contextProfile === "project";
  const isTask = contextProfile === "task";
  const isFull = contextProfile === "full";

  if (personaMemory) {
    messages.push({
      role: "system",
      content: [
        "Persona memory from long-term state. Use this for tone, preferences, and collaboration style.",
        "",
        personaMemory,
      ].join("\n"),
    });
  }

  if (!isLight && projectMemory) {
    messages.push({
      role: "system",
      content: [
        "Project memory from long-term state. Use this as stable project context before reading recent dialogue.",
        "",
        projectMemory,
      ].join("\n"),
    });
  }

  if (includeTaskContext && openTasks) {
    messages.push({
      role: "system",
      content: [
        "Open agent tasks. Compare the current user request against these unfinished tasks before creating a new one.",
        "",
        "## Open Tasks",
        openTasks,
      ].join("\n"),
    });
  }

  if (!isLight && globalConstraints) {
    messages.push({
      role: "system",
      content: [
        "Global constraints from long-term and working memory. Respect them when planning the next response.",
        "",
        "## Global Constraints",
        globalConstraints,
      ].join("\n"),
    });
  }

  if (!isLight && projectPolicy) {
    messages.push({
      role: "system",
      content: [
        "Structured project policy. Invariants are hard rules. Constraints are stable restrictions that must be respected.",
        "",
        "## Project Policy",
        projectPolicy,
      ].join("\n"),
    });
  }

  if (
    includeTaskContext &&
    (isTask || isFull) &&
    (workingState || workingMemory.agentTasks.length > 0)
  ) {
    messages.push({
      role: "system",
      content: [
        "Current working state.",
        "",
        "## Working State",
        workingState,
      ]
        .filter(Boolean)
        .join("\n"),
    });
  }

  return messages;
}

export function buildMemoryContextMessage(state, options = {}) {
  const messages = buildMemoryContextMessages(state, options);

  if (messages.length === 0) {
    return null;
  }

  return {
    role: "system",
    content: messages.map((message) => message.content).join("\n\n"),
  };
}

// --- Memory-on-demand helpers ---

const SECTION_BUILDERS = {
  persona: (state) => {
    const sections = parseLongTermDocument(state.longTermMemory.memoryDocument);
    return buildPersonaMemoryBlock(sections);
  },
  project_memory: (state) => {
    const sections = parseLongTermDocument(state.longTermMemory.memoryDocument);
    return buildProjectMemoryBlock(sections);
  },
  tasks: (state) => buildOpenTasksBlock(state.workingMemory.agentTasks),
  constraints: (state) => {
    const sections = parseLongTermDocument(state.longTermMemory.memoryDocument);
    return buildGlobalConstraintsBlock(state, sections);
  },
  working_state: (state) => buildWorkingStateBlock(state.workingMemory),
  project_policy: (state) => buildProjectPolicyBlock(state.longTermMemory.projectPolicy),
};

function wordCount(str) {
  return str ? str.trim().split(/\s+/).length : 0;
}

export function buildMemoryIndex(state) {
  if (!hasMemoryState(state)) return [];

  return Object.entries(SECTION_BUILDERS)
    .map(([name, builder]) => {
      const content = builder(state);
      if (!content) return null;
      return { name, words: wordCount(content) };
    })
    .filter(Boolean);
}

export function buildMemorySection(state, name) {
  const builder = SECTION_BUILDERS[name];
  if (!builder) return null;
  const content = builder(state);
  return content || null;
}

export function buildMemoryIndexMessage(state, { hasWeatherContext = false } = {}) {
  const index = buildMemoryIndex(state);
  if (!index.length && !hasWeatherContext) return null;

  const lines = index.map((s) => `- ${s.name} (~${s.words} words)`);
  if (hasWeatherContext) lines.push("- weather_context (last collected weather data)");

  return {
    role: "system",
    content: [
      "Available memory sections. Call get_memory with section names to load the full content when needed.",
      "",
      lines.join("\n"),
    ].join("\n"),
  };
}
