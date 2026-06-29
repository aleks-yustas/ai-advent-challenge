const TOOLS = [
  {
    name: "schedule_weather",
    description:
      "Запустить периодический сбор погоды для места. " +
      "Передай address ИЛИ lat+lon. Первое наблюдение будет сделано сразу. " +
      "Возвращает id задачи для использования в get_weather_report и unschedule_weather.",
    inputSchema: {
      type: "object",
      properties: {
        address: { type: "string", description: "Название города — будет геокодирован автоматически" },
        lat: { type: "number", description: "Широта (если уже известна)" },
        lon: { type: "number", description: "Долгота (если уже известна)" },
        interval_minutes: { type: "integer", minimum: 1, maximum: 1440, description: "Интервал сбора в минутах" },
        name: { type: "string", description: "Удобное название для задачи" },
      },
    },
  },
  {
    name: "list_scheduled_weather",
    description:
      "Показать список активных задач периодического сбора погоды " +
      "с количеством собранных наблюдений и временем последнего сбора.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_weather_report",
    description:
      "Получить агрегированную сводку по собранным наблюдениям: " +
      "кол-во, min/max/avg температуры, последнее значение. " +
      "Если task_id не указан — сводка по всем задачам.",
    inputSchema: {
      type: "object",
      properties: {
        task_id: { type: "string", description: "ID конкретной задачи (опционально)" },
        period: { type: "string", enum: ["15m", "1h", "6h", "24h", "7d"], description: "Временное окно (по умолчанию 1h)" },
      },
    },
  },
  {
    name: "unschedule_weather",
    description: "Остановить и удалить задачу периодического сбора погоды.",
    inputSchema: {
      type: "object",
      properties: {
        task_id: { type: "string", description: "ID задачи из schedule_weather или list_scheduled_weather" },
      },
      required: ["task_id"],
    },
  },
];

export class SchedulerMcpAdapter {
  constructor(scheduler) {
    this.scheduler = scheduler;
  }

  isEnabled() {
    return Boolean(this.scheduler);
  }

  async listTools() {
    return { tools: TOOLS };
  }

  async callTool(name, args = {}) {
    switch (name) {
      case "schedule_weather":
        return this.scheduler.addTask({
          address: args.address,
          lat: args.lat,
          lon: args.lon,
          intervalMin: args.interval_minutes ?? 30,
          name: args.name,
        });
      case "list_scheduled_weather":
        return this.scheduler.listTasks();
      case "get_weather_report":
        return this.scheduler.getSummary(args.task_id || null, args.period || "1h");
      case "unschedule_weather":
        return this.scheduler.removeTask(args.task_id);
      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  }

  async close() {}
}
