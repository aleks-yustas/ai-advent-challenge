import { stdout as output } from "node:process";
import { buildStatusLine } from "../usage-reporter.js";

export const ANSI = {
  reset: "\x1b[0m",
  blue: "\x1b[34m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
};

export function colorize(text, color) {
  return `${color}${text}${ANSI.reset}`;
}

export function sectionTitle(text) {
  return colorize(text, ANSI.yellow);
}

export function fieldLabel(text) {
  return colorize(text, ANSI.yellow);
}

export function formatDate(date) {
  const pad = (value) => String(value).padStart(2, "0");

  return [
    date.getFullYear(),
    "-",
    pad(date.getMonth() + 1),
    "-",
    pad(date.getDate()),
    " ",
    pad(date.getHours()),
    ":",
    pad(date.getMinutes()),
  ].join("");
}

export function clearConsole() {
  output.write("\x1b[2J\x1b[H");
}

function buildWorkflowPromptLabel(workflowStatus = null) {
  if (!workflowStatus?.workflow?.activeTaskId) {
    return null;
  }

  const stage = workflowStatus.workflow.currentStage || "-";
  const waiting = workflowStatus.workflow.awaitingStageStartApproval
    ? "ожидает /workflow approve для старта стадии"
    : workflowStatus.workflow.awaitingApproval
      ? "ожидает /workflow approve"
      : "готов к /workflow run";

  return `workflow: ${stage} | ${waiting}`;
}

export function buildPrompt(
  tokenAccounting,
  activeAgent = null,
  workflowStatus = null,
) {
  const agentLine = activeAgent ? `агент: ${activeAgent.name}` : null;
  const workflowLine = buildWorkflowPromptLabel(workflowStatus);
  const header = agentLine
    ? `${buildStatusLine(tokenAccounting)} | ${agentLine}${workflowLine ? ` | ${workflowLine}` : ""}`
    : workflowLine
      ? `${buildStatusLine(tokenAccounting)} | ${workflowLine}`
      : buildStatusLine(tokenAccounting);
  return colorize(`[${header}]\n> `, ANSI.blue);
}
