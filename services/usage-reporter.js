function formatUsd(value) {
  return `$${value.toFixed(6)}`;
}

export function buildStatusLine(tokenAccounting) {
  const summary = tokenAccounting.getSummary();

  return [
    `Диалог: ${summary.totalTokens} tokens`,
    `запросы: ${summary.currentRequestTokens} tokens`,
    `стоимость: ${formatUsd(summary.totalCostUsd)}`,
  ].join(" | ");
}

export function buildUsageReport({
  tokenAccounting,
  contextAssembler,
}) {
  const summary = tokenAccounting.getSummary();
  const records = tokenAccounting.getRecords();
  const last = tokenAccounting.getLastRecord();
  const context = contextAssembler.assemble();
  const currentContext = tokenAccounting.inspectRequest({
    prompt: "",
    systemPrompt: context.systemPrompt,
    historyMessages: context.historyMessages,
    fileContextMessage: context.fileContextMessage,
    memoryContextMessage: context.memoryContextMessage,
    messages: context.messages,
    parts: context.parts,
  });

  return {
    summary,
    currentContext,
    strategyLabel: context.strategyLabel,
    historyMessagesInPrompt: context.historyMessages.length,
    last,
    recentRecords: records.slice(-5),
  };
}

export function buildAnswerUsageReport(preflight, lastRecord) {
  if (!lastRecord) {
    return null;
  }

  return {
    warning: preflight.isLikelyOverflow
      ? `Предупреждение: оценка контекста ${preflight.estimatedInputTokens} токенов выше лимита ${preflight.contextLimitTokens}. API может вернуть ошибку переполнения.`
      : "",
    userRequestTokens:
      lastRecord.usage?.currentRequestTokens || preflight.currentRequestTokens,
    userRequestCostUsd: lastRecord.cost?.currentRequestUsd || 0,
    inputTokens: lastRecord.usage?.inputTokens || 0,
    outputTokens: lastRecord.usage?.outputTokens || 0,
    totalTokens: lastRecord.usage?.totalTokens || 0,
    totalCostUsd: lastRecord.cost?.totalUsd || 0,
  };
}

export function buildOperationUsageReport(record, label) {
  if (!record) {
    return null;
  }

  return {
    label,
    inputTokens: record.usage?.inputTokens || 0,
    outputTokens: record.usage?.outputTokens || 0,
    totalTokens: record.usage?.totalTokens || 0,
    totalCostUsd: record.cost?.totalUsd || 0,
  };
}

export { formatUsd };
