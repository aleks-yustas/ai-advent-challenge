function formatUsd(value) {
  return `$${value.toFixed(6)}`;
}

export function buildStatusLine(tokenAccounting) {
  const summary = tokenAccounting.getSummary();

  return [
    `Диалог: ${summary.totalTokens} tokens`,
    `запросов: ${summary.requests}`,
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

  return {
    summary,
    strategyLabel: context.strategyLabel,
    historyMessagesInPrompt: context.historyMessages.length,
    last,
    recentRecords: records.slice(-5),
  };
}

export function buildAnswerUsageReport(lastRecord) {
  if (!lastRecord) {
    return null;
  }

  return {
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
