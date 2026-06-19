export const TASK_STATUSES = [
  "новая",
  "в работе",
  "ожидает данных",
  "заблокирована",
  "выполнена",
  "отменена",
];

export function createDefaultMemoryState() {
  return {
    version: 3,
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
    },
    longTermMemory: {
      memoryDocument: "",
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

export function normalizeLegacyProjectContext(projectContext, longTermMemory) {
  const normalized = {};
  const source =
    projectContext &&
    typeof projectContext === "object" &&
    !Array.isArray(projectContext)
      ? projectContext
      : {};

  for (const [key, value] of Object.entries(source)) {
    const sanitizedKey = sanitizeString(key);
    const sanitizedValue = normalizeProjectValue(value);

    if (sanitizedKey && sanitizedValue !== null) {
      normalized[sanitizedKey] = sanitizedValue;
    }
  }

  const legacyKeys = [
    "stack",
    "equipment",
    "protocols",
    "constraints",
    "implementationPlan",
    "implementationStatus",
  ];

  for (const key of legacyKeys) {
    const value = normalizeProjectValue(longTermMemory?.[key]);

    if (!(key in normalized) && value !== null) {
      normalized[key] = value;
    }
  }

  return normalized;
}

export function migrateLegacyLongTermDocument(longTermMemory) {
  if (!longTermMemory || typeof longTermMemory !== "object") {
    return "";
  }

  const sections = [];
  const profile = sanitizeList(longTermMemory.profile);
  const preferences = sanitizeList(longTermMemory.preferences);
  const decisions = sanitizeList(longTermMemory.decisions);
  const knowledge = sanitizeList(longTermMemory.knowledge);
  const projectContext = normalizeLegacyProjectContext(
    longTermMemory.projectContext,
    longTermMemory,
  );

  if (profile.length > 0) {
    sections.push(["## Пользователь", ...profile].join("\n"));
  }

  if (preferences.length > 0) {
    sections.push(["## Предпочтения", ...preferences].join("\n"));
  }

  if (Object.keys(projectContext).length > 0) {
    sections.push(
      [
        "## Проектный контекст",
        ...Object.entries(projectContext).map(([key, value]) => {
          const rendered = Array.isArray(value) ? value.join("; ") : value;
          return `${key}: ${rendered}`;
        }),
      ].join("\n"),
    );
  }

  if (decisions.length > 0) {
    sections.push(["## Решения", ...decisions].join("\n"));
  }

  if (knowledge.length > 0) {
    sections.push(["## Знания", ...knowledge].join("\n"));
  }

  return sections.join("\n\n");
}

export function buildLongTermDocument(longTermMemory) {
  const document = sanitizeString(longTermMemory?.memoryDocument);
  return document || migrateLegacyLongTermDocument(longTermMemory);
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
    },
    longTermMemory: {
      memoryDocument: buildLongTermDocument(state?.longTermMemory),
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
    },
    longTermMemory: {
      memoryDocument: sanitizeString(parsed?.longTermMemory?.memoryDocument),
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
      longTermMemory.memoryDocument,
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
      working.artifacts.length,
    longTermItems: Number(Boolean(longTerm.memoryDocument)),
    hasTaskSummary: Boolean(working.taskSummary),
    updatedAt: state.updatedAt,
  };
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
      return `- ${item.id} | ${item.title} | status: ${item.status || "-"}${source}${result}`;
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
    formatMemoryList("Used tools", workingMemory.usedTools),
    formatMemoryList("Open questions", workingMemory.openQuestions),
    formatMemoryList("Artifacts", workingMemory.artifacts),
  ];

  return sections.join("\n");
}

export function buildMemoryContextMessages(state) {
  if (!hasMemoryState(state)) {
    return [];
  }

  const { workingMemory, longTermMemory } = state;
  const parsedSections = parseLongTermDocument(longTermMemory.memoryDocument);
  const projectMemory = buildProjectMemoryBlock(parsedSections);
  const openTasks = buildOpenTasksBlock(workingMemory.agentTasks);
  const globalConstraints = buildGlobalConstraintsBlock(state, parsedSections);
  const workingState = buildWorkingStateBlock(workingMemory);
  const messages = [];

  if (projectMemory) {
    messages.push({
      role: "system",
      content: [
        "Project memory from long-term state. Use this as stable project context before reading recent dialogue.",
        "",
        projectMemory,
      ].join("\n"),
    });
  }

  if (openTasks) {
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

  if (globalConstraints) {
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

  if (workingState || workingMemory.agentTasks.length > 0) {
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

export function buildMemoryContextMessage(state) {
  const messages = buildMemoryContextMessages(state);

  if (messages.length === 0) {
    return null;
  }

  return {
    role: "system",
    content: messages.map((message) => message.content).join("\n\n"),
  };
}
