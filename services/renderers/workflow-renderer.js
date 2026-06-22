import { fieldLabel, sectionTitle } from "./render-utils.js";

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
  console.log("Автоматически запущен только этап planning.");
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
