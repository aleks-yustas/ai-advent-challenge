export const STAGE_LABELS = {
  planning: "Планирование задачи",
  execution: "Выполнение задачи",
  validation: "Проверка выполнения задачи",
  completion: "Завершение задачи",
};

export const WORKFLOW_TRANSITIONS = {
  planning: ["execution"],
  execution: ["validation"],
  validation: ["completion", "execution"],
  completion: [],
};
