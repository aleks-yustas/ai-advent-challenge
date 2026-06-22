import {
  buildAnswerUsageReport,
  buildOperationUsageReport,
  buildUsageReport,
  formatUsd,
} from "../usage-reporter.js";
import { fieldLabel, sectionTitle } from "./render-utils.js";

export function printUsage({
  tokenAccounting,
  contextAssembler,
}) {
  const report = buildUsageReport({
    tokenAccounting,
    contextAssembler,
  });
  const {
    summary,
    strategyLabel,
    historyMessagesInPrompt,
    last,
    recentRecords,
  } = report;

  console.log("");
  console.log(sectionTitle("=== Token Usage ==="));
  console.log(`Запросов всего: ${summary.requests}`);
  console.log(`Успешных: ${summary.successfulRequests}`);
  console.log(`С ошибкой: ${summary.failedRequests}`);
  console.log(`Input tokens: ${summary.inputTokens}`);
  console.log(`Output tokens: ${summary.outputTokens}`);
  console.log(`Cached input tokens: ${summary.cachedInputTokens}`);
  console.log(`Total tokens: ${summary.totalTokens}`);
  console.log(`Total cost: ${formatUsd(summary.totalCostUsd)}`);
  console.log("");
  console.log(sectionTitle("=== Current Context ==="));
  console.log(`Context strategy: ${strategyLabel}`);
  console.log(`History messages in prompt: ${historyMessagesInPrompt}`);

  if (!last) {
    console.log("Деталей пока нет: задайте агенту первый вопрос.");
    console.log("");
    return;
  }

  console.log("");
  console.log(sectionTitle("=== Last Request ==="));
  console.log(`Status: ${last.status}`);
  console.log(`Model: ${last.model}`);
  console.log(`Prompt: ${last.promptPreview}`);
  console.log(`Usage source: ${last.usage?.source || "api"}`);
  console.log(`Input tokens: ${last.usage?.inputTokens || 0}`);
  console.log(`Output tokens: ${last.usage?.outputTokens || 0}`);
  console.log(`Total tokens: ${last.usage?.totalTokens || 0}`);
  console.log(`Cost: ${formatUsd(last.cost?.totalUsd || 0)}`);

  if (last.error) {
    console.log(`Error: ${last.error.message}`);
  }

  console.log("");
  console.log(sectionTitle("=== Recent Requests ==="));
  for (const record of recentRecords) {
    console.log(
      `${record.timestamp} | ${record.status} | ${record.usage?.totalTokens || 0} tokens | ${formatUsd(record.cost?.totalUsd || 0)} | ${record.promptPreview}`,
    );
  }
  console.log("");
}

export function printAnswerUsage(lastRecord) {
  const report = buildAnswerUsageReport(lastRecord);

  if (!report) {
    return;
  }

  console.log(
    `LLM запрос: input ${report.inputTokens}, output ${report.outputTokens}, total ${report.totalTokens}. Стоимость запроса: ${formatUsd(report.totalCostUsd)}.`,
  );
}

export function printCompressionUsage(record) {
  const report = buildOperationUsageReport(record, "Сжатие истории");

  if (!report) {
    return;
  }

  console.log(
    `${report.label}: input ${report.inputTokens}, output ${report.outputTokens}, total ${report.totalTokens}. Стоимость операции: ${formatUsd(report.totalCostUsd)}.`,
  );
}

export function printOperationUsage(record, label) {
  const report = buildOperationUsageReport(record, label);

  if (!report) {
    return;
  }

  console.log(
    `${report.label}: input ${report.inputTokens}, output ${report.outputTokens}, total ${report.totalTokens}. Стоимость операции: ${formatUsd(report.totalCostUsd)}.`,
  );
}

export function printRequestLog(record) {
  if (!record) {
    console.log("Логов запросов пока нет.");
    return;
  }

  console.log("");
  console.log(sectionTitle("=== Request Log ==="));
  console.log(`${fieldLabel("Timestamp:")} ${record.timestamp}`);
  console.log(`${fieldLabel("Operation:")} ${record.operation}`);
  console.log(`${fieldLabel("Status:")} ${record.status}`);
  console.log(`${fieldLabel("Model:")} ${record.model}`);
  console.log(
    `${fieldLabel("Agent:")} ${record.agentName || "-"} (${record.agentId || "-"})`,
  );
  console.log(`${fieldLabel("Duration:")} ${record.durationMs} ms`);
  console.log(`${fieldLabel("Prompt:")} ${record.promptPreview || "-"}`);
  console.log("");
  console.log(sectionTitle("=== Request Parts ==="));
  for (const part of record.parts || []) {
    console.log(
      `${part.label} | ${part.role} | ${part.category} | ${part.chars} chars`,
    );
    console.log(part.preview);
    console.log("");
  }

  if (record.error) {
    console.log(sectionTitle("=== Error ==="));
    console.log(`${record.error.name}: ${record.error.message}`);
    console.log("");
  }
}

export function printRequestLogList(records) {
  console.log("");
  console.log(sectionTitle("=== Request Logs ==="));

  if (!records || records.length === 0) {
    console.log("Логов запросов пока нет.");
    console.log("");
    return;
  }

  for (const record of records) {
    console.log(
      `${record.timestamp} | ${record.status} | ${record.operation} | ${record.promptPreview}`,
    );
  }

  console.log("");
}
