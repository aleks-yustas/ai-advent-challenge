import { fieldLabel, sectionTitle } from "./render-utils.js";
import { printAgentTasks, printPolicyRules } from "./task-renderer.js";

export function printMemory(memory) {
  const state = memory.getState();

  console.log("");
  console.log(sectionTitle("=== Memory ==="));
  console.log(fieldLabel("Short-term memory:"));
  console.log(
    "Текущий диалог хранится в history.json и выводится через /history.",
  );
  console.log("");
  console.log(fieldLabel("Working memory:"));
  console.log(
    `${fieldLabel("Current stage:")} ${state.workingMemory.currentStage || "-"}`,
  );
  console.log(
    `${fieldLabel("Task summary:")} ${state.workingMemory.taskSummary || "-"}`,
  );
  console.log(
    `${fieldLabel("Current task:")} ${state.workingMemory.currentTask || "-"}`,
  );
  console.log(
    `${fieldLabel("Task status:")} ${state.workingMemory.taskStatus || "-"}`,
  );
  console.log(
    `${fieldLabel("Used tools:")} ${state.workingMemory.usedTools.length ? state.workingMemory.usedTools.join("; ") : "-"}`,
  );
  printAgentTasks(state.workingMemory.agentTasks);
  console.log(
    `${fieldLabel("Constraints:")} ${state.workingMemory.constraints.length ? state.workingMemory.constraints.join("; ") : "-"}`,
  );
  console.log(
    `${fieldLabel("Open questions:")} ${state.workingMemory.openQuestions.length ? state.workingMemory.openQuestions.join("; ") : "-"}`,
  );
  console.log(
    `${fieldLabel("Artifacts:")} ${state.workingMemory.artifacts.length ? state.workingMemory.artifacts.join("; ") : "-"}`,
  );
  console.log(
    `${fieldLabel("Workflow active task:")} ${state.workingMemory.workflow?.activeTaskId || "-"}`,
  );
  console.log(
    `${fieldLabel("Workflow stage:")} ${state.workingMemory.workflow?.currentStage || "-"}`,
  );
  console.log(
    `${fieldLabel("Workflow awaiting approval:")} ${String(Boolean(state.workingMemory.workflow?.awaitingApproval))}`,
  );
  console.log(
    `${fieldLabel("Workflow awaiting stage start approval:")} ${String(Boolean(state.workingMemory.workflow?.awaitingStageStartApproval))}`,
  );
  console.log("");
  console.log(fieldLabel("Long-term memory:"));
  console.log(state.longTermMemory.memoryDocument || "-");
  console.log("");
  printPolicyRules(
    "Project invariants:",
    state.longTermMemory.projectPolicy?.invariants,
  );
  printPolicyRules(
    "Project constraints:",
    state.longTermMemory.projectPolicy?.constraints,
  );
  console.log("");
}

export function printWorkingMemory(memory) {
  const state = memory.getState();

  console.log("");
  console.log(sectionTitle("=== Working Memory ==="));
  console.log(
    `${fieldLabel("Current stage:")} ${state.workingMemory.currentStage || "-"}`,
  );
  console.log(
    `${fieldLabel("Task summary:")} ${state.workingMemory.taskSummary || "-"}`,
  );
  console.log(
    `${fieldLabel("Current task:")} ${state.workingMemory.currentTask || "-"}`,
  );
  console.log(
    `${fieldLabel("Task status:")} ${state.workingMemory.taskStatus || "-"}`,
  );
  console.log(
    `${fieldLabel("Used tools:")} ${state.workingMemory.usedTools.length ? state.workingMemory.usedTools.join("; ") : "-"}`,
  );
  printAgentTasks(state.workingMemory.agentTasks);
  console.log(
    `${fieldLabel("Constraints:")} ${state.workingMemory.constraints.length ? state.workingMemory.constraints.join("; ") : "-"}`,
  );
  console.log(
    `${fieldLabel("Open questions:")} ${state.workingMemory.openQuestions.length ? state.workingMemory.openQuestions.join("; ") : "-"}`,
  );
  console.log(
    `${fieldLabel("Artifacts:")} ${state.workingMemory.artifacts.length ? state.workingMemory.artifacts.join("; ") : "-"}`,
  );
  console.log(
    `${fieldLabel("Workflow active task:")} ${state.workingMemory.workflow?.activeTaskId || "-"}`,
  );
  console.log(
    `${fieldLabel("Workflow stage:")} ${state.workingMemory.workflow?.currentStage || "-"}`,
  );
  console.log(
    `${fieldLabel("Workflow awaiting approval:")} ${String(Boolean(state.workingMemory.workflow?.awaitingApproval))}`,
  );
  console.log(
    `${fieldLabel("Workflow awaiting stage start approval:")} ${String(Boolean(state.workingMemory.workflow?.awaitingStageStartApproval))}`,
  );
  console.log("");
}

export function printLongTermMemory(memory) {
  const state = memory.getState();

  console.log("");
  console.log(sectionTitle("=== Long-Term Memory ==="));
  console.log(state.longTermMemory.memoryDocument || "-");
  console.log("");
  printPolicyRules(
    "Project invariants:",
    state.longTermMemory.projectPolicy?.invariants,
  );
  printPolicyRules(
    "Project constraints:",
    state.longTermMemory.projectPolicy?.constraints,
  );
  console.log("");
}
