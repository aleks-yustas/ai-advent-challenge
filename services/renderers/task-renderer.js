import { fieldLabel, sectionTitle } from "./render-utils.js";

export function printAgentTasks(agentTasks) {
  if (!agentTasks || agentTasks.length === 0) {
    console.log(`${fieldLabel("Agent tasks:")} -`);
    return;
  }

  console.log(fieldLabel("Agent tasks:"));
  for (const item of agentTasks) {
    console.log(`- id: ${item.id}`);
    console.log(`  title: ${item.title}`);
    console.log(`  status: ${item.status || "-"}`);
    console.log(`  source: ${item.sourceMessage || "-"}`);
    console.log(`  result: ${item.result || "-"}`);
    console.log(
      `  artifacts: ${item.artifacts?.length ? item.artifacts.join("; ") : "-"}`,
    );
  }
}

export function printPolicyRules(title, rules) {
  if (!rules || rules.length === 0) {
    console.log(`${fieldLabel(title)} -`);
    return;
  }

  console.log(fieldLabel(title));
  for (const rule of rules) {
    console.log(`- id: ${rule.id}`);
    console.log(`  title: ${rule.title || "-"}`);
    console.log(`  summary: ${rule.summary || "-"}`);
    console.log(
      `  matchAny: ${rule.matchAny?.length ? rule.matchAny.join("; ") : "-"}`,
    );
    console.log(`  message: ${rule.violationMessage || "-"}`);
  }
}

function printTaskDetails(task) {
  if (!task) {
    console.log("Задача не найдена.");
    return;
  }

  console.log("");
  console.log(sectionTitle("=== Task ==="));
  console.log(`${fieldLabel("Id:")} ${task.id}`);
  console.log(`${fieldLabel("Title:")} ${task.title}`);
  console.log(`${fieldLabel("Status:")} ${task.status || "-"}`);
  console.log(`${fieldLabel("Source:")} ${task.sourceMessage || "-"}`);
  console.log(`${fieldLabel("Result:")} ${task.result || "-"}`);
  console.log(
    `${fieldLabel("Artifacts:")} ${task.artifacts?.length ? task.artifacts.join("; ") : "-"}`,
  );
  console.log(`${fieldLabel("Updated at:")} ${task.updatedAt || "-"}`);
  if (task.workflow) {
    console.log(`${fieldLabel("Workflow stage:")} ${task.workflow.stage || "-"}`);
    console.log(
      `${fieldLabel("Workflow status:")} ${task.workflow.stageStatus || "-"}`,
    );
    console.log(
      `${fieldLabel("Objective:")} ${task.workflow.objective || "-"}`,
    );
    console.log(
      `${fieldLabel("Success definition:")} ${task.workflow.successDefinition || "-"}`,
    );
    console.log(
      `${fieldLabel("Validation criteria:")} ${task.workflow.validationCriteria?.length ? task.workflow.validationCriteria.join("; ") : "-"}`,
    );
  }
  console.log("");
}

function printTaskList(tasks, title = "=== Tasks ===") {
  console.log("");
  console.log(sectionTitle(title));

  if (!tasks || tasks.length === 0) {
    console.log("Задач нет.");
    console.log("");
    return;
  }

  for (const item of tasks) {
    const result = item.result ? ` | result: ${item.result}` : "";
    console.log(`${item.id} | ${item.title} | ${item.status || "-"}${result}`);
  }

  console.log("");
}

export function printTask(task) {
  printTaskDetails(task);
}

export function printTasks(tasks) {
  printTaskList(tasks);
}

export function printOpenTasks(tasks) {
  printTaskList(tasks, "=== Open Tasks ===");
}

export function printDoneTasks(tasks) {
  printTaskList(tasks, "=== Done Tasks ===");
}

export function printCurrentTask(task) {
  if (!task) {
    console.log("Текущая задача не определена.");
    return;
  }

  printTaskDetails(task);
}

export function printTaskUpdate(task, actionLabel) {
  console.log(`${actionLabel}: ${task.id} | ${task.title} | ${task.status}`);
  if (task.result) {
    console.log(`Результат: ${task.result}`);
  }
}
