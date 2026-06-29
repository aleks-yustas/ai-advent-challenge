import { fieldLabel, sectionTitle } from "./render-utils.js";

export function printWorkflowProgress(title, detail = "") {
  const text = detail ? `${title}: ${detail}` : title;
  process.stdout.write(`\x1b[2K\r⏳ ${text}`);
}

export function clearStatusLine() {
  process.stdout.write("\x1b[2K\r");
}

export function printWorkflowStatus(status) {
  console.log("");
  console.log(sectionTitle("=== Workflow Status ==="));

  if (!status?.workflow?.activeTaskId) {
    console.log("Активного workflow нет.");
    console.log("");
    return;
  }

  console.log(
    `${fieldLabel("Active task:")} ${status.task?.title || "-"} (${status.workflow.activeTaskId})`,
  );
  console.log(
    `${fieldLabel("Current stage:")} ${status.stageLabel || status.workflow.currentStage || "-"}`,
  );
  console.log(
    `${fieldLabel("Awaiting approval:")} ${String(Boolean(status.workflow.awaitingApproval))}`,
  );
  console.log(
    `${fieldLabel("Awaiting stage start approval:")} ${String(Boolean(status.workflow.awaitingStageStartApproval))}`,
  );

  if (status.task?.workflow?.reports) {
    console.log(fieldLabel("Reports:"));
    for (const stage of ["planning", "execution", "validation"]) {
      const report = status.task.workflow.reports[stage];
      if (!report) {
        continue;
      }

      const suffix =
        stage === "validation" && "passed" in report
          ? ` | passed: ${String(Boolean(report.passed))}`
          : "";
      console.log(`- ${stage}: ${report.summary || "-"}${suffix}`);
    }
  }

  console.log("");
}

export function printWorkflowStageResult(result) {
  console.log("");
  console.log(sectionTitle(result.stageLabel || result.stage));
  if (result.report?.summary) {
    console.log(`Summary: ${result.report.summary}`);
  }
  if (result.report?.executionTaskSpec) {
    console.log("");
    console.log(sectionTitle("=== Execution Task Spec ==="));
    console.log(result.report.executionTaskSpec);
  }
  if (result.report?.validationTaskSpec) {
    console.log("");
    console.log(sectionTitle("=== Validation Task Spec ==="));
    console.log(result.report.validationTaskSpec);
  }
  if (result.report?.executionPrompt) {
    console.log("");
    console.log(sectionTitle("=== Execution Prompt ==="));
    console.log(result.report.executionPrompt);
  }
  if (result.report?.result) {
    console.log(`Result: ${result.report.result}`);
  }
  if (result.report?.validationCriteria?.length) {
    console.log(`Validation: ${result.report.validationCriteria.join("; ")}`);
  }
  if (result.report?.issues?.length) {
    console.log(`Issues: ${result.report.issues.join("; ")}`);
  }
  if (result.report?.deliverables?.length) {
    console.log("");
    console.log(sectionTitle("=== Deliverables ==="));
    for (const item of result.report.deliverables) {
      console.log(`${item.name || "artifact"}:`);
      console.log(item.content || "-");
      console.log("");
    }
  }
  console.log("Этап завершен.");
  console.log("Ожидаю вашего разрешения на переход к следующему этапу.");
  console.log("Команда: /workflow approve");
  console.log("");
}

export function printWorkflowTransition(result) {
  console.log("");
  console.log(sectionTitle("=== Workflow Transition ==="));
  console.log(`Task: ${result.task?.title || "-"}`);
  console.log(`Next stage: ${result.nextStage || "-"}`);
  if (result.completed) {
    console.log("Workflow completed.");
  } else if (result.approvalMode === "start-stage") {
    console.log("Запуск стадии подтвержден.");
    console.log("Сейчас будет выполнен текущий обязательный этап workflow.");
  } else {
    console.log("Переход подтвержден.");
    console.log("Следующий этап запускается сразу после подтверждения.");
  }
  console.log("");
}

export function printWorkflowStageStart(status) {
  console.log("");
  console.log(
    sectionTitle(
      status.stageLabel || status.workflow?.currentStage || "Workflow Stage",
    ),
  );
  console.log(
    `Task: ${status.task?.title || "-"} | Stage: ${status.stageLabel || status.workflow?.currentStage || "-"}`,
  );
  console.log(
    "Запускаю только текущий этап. Следующие этапы автоматически выполняться не будут.",
  );
  console.log("Выполняется этап, пожалуйста подождите...");
  console.log("");
}

export function printWorkflowAutoStart(taskTitle) {
  console.log("");
  console.log(sectionTitle("=== Workflow Started ==="));
  console.log(`Распознана задача: ${taskTitle}`);
  console.log("Задача добавлена в список задач.");
  console.log("Запускаю workflow.");
  console.log("Planning не запускается автоматически.");
  console.log(
    "После результата этапа агент остановится и будет ждать вашего подтверждения.",
  );
  console.log("");
}

export function printWorkflowBlocked() {
  console.log("");
  console.log(sectionTitle("=== Workflow Locked ==="));
  console.log("Сейчас есть активная задача в workflow.");
  console.log(
    "Новый запрос не будет выполняться, пока вы явно не продолжите или не завершите текущий workflow.",
  );
  console.log("Доступные действия:");
  console.log("- /workflow status");
  console.log("- /workflow approve");
  console.log("- /workflow run");
  console.log("");
}

export function printWorkflowRejected(result) {
  console.log("");
  console.log(sectionTitle("=== Task Rejected ==="));
  console.log(`Задача не запущена: ${result.task?.title || "-"}`);
  if (result.policyCheck?.ruleType) {
    console.log(`Причина: нарушение ${result.policyCheck.ruleType}.`);
  }
  console.log(result.policyCheck?.message || "Задача нарушает правила проекта.");
  console.log("Workflow для этой задачи не создан.");
  console.log("");
}
