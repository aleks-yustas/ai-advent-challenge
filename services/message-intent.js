function normalizeText(value) {
  return String(value || "").trim();
}

function hasAny(text, patterns) {
  return patterns.some((pattern) => pattern.test(text));
}

export function classifyMessageIntent(prompt, { currentTask = null } = {}) {
  const raw = normalizeText(prompt);
  const text = raw.toLowerCase();

  const workflowRequestPatterns = [
    /(задача|workflow|запусти workflow|создай задачу|добавь задачу|планируй|начни задачу)/iu,
    /\b(task|start workflow|create task|add task)\b/i,
  ];

  const taskRequestPatterns = [
    /(напиши|сделай|подготовь|сгенерируй|проверь|создай|добавь|измени|исправь|реализуй|проанализируй|составь|собери|перепиши|обнови|настрой)/iu,
    /\b(write|build|create|implement|generate|check|analyze|update|fix|configure)\b/i,
  ];

  const continuePatterns = [
    /(продолжай|продолжи|дальше|можно дальше|идем дальше|выполняй дальше)/iu,
    /\b(continue|go on|next step)\b/i,
  ];

  const memoryUpdatePatterns = [
    /(запомни|учти|имей в виду|сохрани как правило)/iu,
    /(предпочитаю|обычно предпочитаю|мне удобнее|для меня лучше)/iu,
    /(по возможности|стоит по возможности|лучше не|не стоит|желательно не)/iu,
    /(не используй|используй по возможности|при написании|для простых скриптов)/iu,
  ];

  const isQuestion = raw.endsWith("?");
  const hasWorkflowVerb = hasAny(raw, workflowRequestPatterns);
  const hasTaskVerb = hasAny(raw, taskRequestPatterns);
  const hasContinueVerb = hasAny(raw, continuePatterns);
  const hasMemoryUpdateVerb = hasAny(raw, memoryUpdatePatterns);
  const mentionsCurrentTask =
    currentTask &&
    String(currentTask.title || "")
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
      .some((part) => text.includes(part));

  if (hasWorkflowVerb) {
    return {
      kind: "task_request",
      label: "Task Request",
      reason: "explicit workflow keyword",
    };
  }

  if (hasMemoryUpdateVerb && !hasTaskVerb && !hasContinueVerb) {
    return {
      kind: "memory_update",
      label: "Memory Update",
    };
  }

  if (hasContinueVerb) {
    return {
      kind: "continue_task",
      label: "Continue Task",
    };
  }

  if (hasTaskVerb) {
    return {
      kind: "task_request",
      label: "Task Request",
    };
  }

  if (isQuestion || mentionsCurrentTask) {
    return {
      kind: "clarification",
      label: "Clarification",
    };
  }

  return {
    kind: "general_chat",
    label: "General Chat",
  };
}

export function buildMemoryUpdateAcknowledgement(prompt) {
  const normalized = normalizeText(prompt).replace(/[. ]+$/, "");
  return normalized
    ? `Принял. Сохраняю это как правило работы: ${normalized}.`
    : "Принял. Сохраняю это как правило работы.";
}
