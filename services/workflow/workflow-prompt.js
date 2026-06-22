import { formatStructuredPayload } from "../payload-formatter.js";

export function asStructuredMessages(systemPrompt, payload, payloadFormat) {
  return [
    {
      role: "system",
      content: systemPrompt,
    },
    {
      role: "user",
      content: formatStructuredPayload(payload, {
        format: payloadFormat,
        rootLabel: "WORKFLOW",
      }),
    },
  ];
}

export function buildWorkflowRequestParts(messages, labelPrefix) {
  return messages.map((message, index) => ({
    key: `${labelPrefix}-${index + 1}`,
    label:
      message.role === "system"
        ? `${labelPrefix} system prompt`
        : `${labelPrefix} payload`,
    category: message.role === "system" ? "system_prompt" : "workflow_payload",
    role: message.role,
    content: message.content,
  }));
}

export function composeOrchestratorPrompt(basePrompt, workflowPrompt, sanitizeString) {
  const base = sanitizeString(basePrompt);
  const workflow = sanitizeString(workflowPrompt);

  if (base && workflow) {
    return [
      base,
      "## Workflow orchestration mode",
      "Ниже идут дополнительные правила для режима оркестрации задач.",
      "Если есть конфликт, правила workflow-оркестрации приоритетнее обычного чат-режима.",
      workflow,
    ].join("\n\n");
  }

  return workflow || base || "";
}
