const GET_MEMORY_TOOL = {
  type: "function",
  function: {
    name: "get_memory",
    description:
      "Load specific memory sections when you need context before acting. " +
      "Available sections are listed in the system message. " +
      "Call this before other tools when the task requires stored context (tasks, constraints, project details, etc.).",
    parameters: {
      type: "object",
      properties: {
        sections: {
          type: "array",
          items: {
            type: "string",
            enum: ["persona", "project_memory", "tasks", "constraints", "working_state", "project_policy", "weather_context"],
          },
          description: "Which memory sections to load",
        },
      },
      required: ["sections"],
    },
  },
};

function stripSchema(schema) {
  if (!schema || typeof schema !== "object") return schema;
  // Remove fields that inflate token count but are not needed by the LLM
  const { $schema, additionalProperties, ...rest } = schema;
  if (rest.properties) {
    rest.properties = Object.fromEntries(
      Object.entries(rest.properties).map(([k, v]) => {
        const { description, type, enum: e, items } = v;
        const clean = {};
        if (type !== undefined) clean.type = type;
        if (e !== undefined) clean.enum = e;
        if (items !== undefined) clean.items = stripSchema(items);
        if (description) clean.description = description;
        return [k, clean];
      }),
    );
  }
  return rest;
}

function mcpToolToOpenAI(tool) {
  return {
    type: "function",
    function: {
      name: tool.name,
      description: tool.description || "",
      parameters: stripSchema(tool.inputSchema) || { type: "object", properties: {} },
    },
  };
}

export class ToolExecutor {
  // services: [{ name: string, service: McpService | WeatherService | SchedulerMcpAdapter }]
  constructor(services = [], { memory = null, weatherService = null } = {}) {
    this.services = services;
    this.memory = memory;
    this.weatherService = weatherService;
    this.toolRegistry = new Map(); // toolName → { service, serverName }
    this.cachedDefinitions = [];
  }

  async initialize() {
    this.toolRegistry.clear();
    this.cachedDefinitions = [];

    for (const { name, service } of this.services) {
      if (!service.isEnabled()) continue;
      try {
        const result = await service.listTools();
        const tools = Array.isArray(result) ? result : (result?.tools ?? []);
        for (const tool of tools) {
          this.toolRegistry.set(tool.name, { service, serverName: name });
          this.cachedDefinitions.push(mcpToolToOpenAI(tool));
        }
      } catch (err) {
        process.stderr.write(`[mcp] ${name}: failed to list tools — ${err.message}\n`);
      }
    }
  }

  isEnabled() {
    return this.toolRegistry.size > 0 || Boolean(this.memory);
  }

  getToolDefinitions() {
    const defs = [...this.cachedDefinitions];
    if (this.memory) defs.unshift(GET_MEMORY_TOOL);
    return defs;
  }

  async execute(toolName, args) {
    if (toolName === "get_memory") {
      return this._executeGetMemory(args);
    }
    const entry = this.toolRegistry.get(toolName);
    if (!entry) throw new Error(`Unknown tool: ${toolName}`);
    return entry.service.callTool(toolName, args);
  }

  _executeGetMemory({ sections = [] }) {
    if (!this.memory) return { error: "Memory service not available" };

    const result = {};
    for (const name of sections) {
      if (name === "weather_context") {
        const last = this.weatherService?.lastWeather;
        result[name] = last ? JSON.stringify(last) : "(no weather data yet)";
      } else {
        const content = this.memory.getMemorySection(name);
        result[name] = content ?? "(empty)";
      }
    }
    return result;
  }

  // --- Introspection for CLI ---

  listServers() {
    return this.services.map(({ name, service }) => {
      const toolCount = [...this.toolRegistry.values()].filter((e) => e.serverName === name).length;
      return { name, enabled: service.isEnabled(), toolCount };
    });
  }

  getServerTools(serverName) {
    const tools = [];
    for (const [toolName, entry] of this.toolRegistry) {
      if (entry.serverName === serverName) {
        const def = this.cachedDefinitions.find((d) => d.function.name === toolName);
        tools.push({
          name: toolName,
          description: def?.function?.description || "",
          inputSchema: def?.function?.parameters || {},
        });
      }
    }
    return tools;
  }
}
