import readline from "node:readline";
import http from "node:http";

const TOOLS = [
  {
    name: "check_threshold",
    description:
      "Check a numeric field in weather data against a threshold rule. " +
      "Call this after getting weather data to decide whether an alert is needed. " +
      "Returns { breached, field, actual, threshold, operator, message }.",
    inputSchema: {
      type: "object",
      properties: {
        data: {
          type: "object",
          description: "Weather data object from get_current_weather or get_weather_summary",
        },
        rule: {
          type: "object",
          description: "Threshold rule",
          properties: {
            field: {
              type: "string",
              description: "Dot-notation path to a numeric field, e.g. 'temp', 'feels_like', 'wind_speed'",
            },
            operator: {
              type: "string",
              enum: [">", "<", ">=", "<=", "=="],
              description: "Comparison operator",
            },
            value: {
              type: "number",
              description: "Threshold value to compare against",
            },
          },
          required: ["field", "operator", "value"],
        },
      },
      required: ["data", "rule"],
    },
  },
];

function getNestedValue(obj, path) {
  return path.split(".").reduce((cur, key) => {
    if (cur === null || cur === undefined) return undefined;
    return cur[key];
  }, obj);
}

function evalRule(actual, operator, value) {
  switch (operator) {
    case ">":  return actual > value;
    case "<":  return actual < value;
    case ">=": return actual >= value;
    case "<=": return actual <= value;
    case "==": return actual === value;
    default:   return false;
  }
}

async function handleToolCall(name, args) {
  if (name !== "check_threshold") throw new Error(`Unknown tool: ${name}`);

  const { data, rule } = args;
  const actual = getNestedValue(data, rule.field);

  if (actual === undefined || actual === null || typeof actual !== "number") {
    const topKeys = typeof data === "object" && data !== null ? Object.keys(data) : [];
    return {
      content: [{ type: "text", text: JSON.stringify({
        breached: false, field: rule.field, actual: null,
        threshold: rule.value, operator: rule.operator,
        message: `Field '${rule.field}' not found or not numeric. Top-level keys: ${topKeys.join(", ")}`,
      }) }],
    };
  }

  const breached = evalRule(actual, rule.operator, rule.value);
  return {
    content: [{ type: "text", text: JSON.stringify({
      breached, field: rule.field, actual,
      threshold: rule.value, operator: rule.operator,
      message: breached
        ? `ALERT: ${rule.field} = ${actual} ${rule.operator} ${rule.value}`
        : `OK: ${rule.field} = ${actual} (threshold ${rule.operator} ${rule.value} not exceeded)`,
    }) }],
  };
}

async function handleMessage(msg) {
  const { id, method, params } = msg;
  if (id === undefined || id === null) return null; // notification

  switch (method) {
    case "initialize":
      return { jsonrpc: "2.0", id, result: {
        protocolVersion: "2025-03-26",
        capabilities: { tools: {} },
        serverInfo: { name: "threshold-mcp", version: "1.0.0" },
      }};
    case "tools/list":
      return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
    case "tools/call":
      try {
        const result = await handleToolCall(params.name, params.arguments || {});
        return { jsonrpc: "2.0", id, result };
      } catch (err) {
        return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: err.message }], isError: true } };
      }
    default:
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } };
  }
}

// Transport

if (process.env.MCP_TRANSPORT === "http") {
  const PORT = parseInt(process.env.PORT || "3001");
  http.createServer(async (req, res) => {
    if (req.method !== "POST" || req.url !== "/mcp") {
      res.writeHead(404).end("Not Found");
      return;
    }
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", async () => {
      try {
        const response = await handleMessage(JSON.parse(body));
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(response));
      } catch {
        res.writeHead(400).end("Bad Request");
      }
    });
  }).listen(PORT, () => {
    process.stderr.write(`[threshold-mcp] HTTP on port ${PORT}\n`);
  });
} else {
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  const send = (obj) => process.stdout.write(JSON.stringify(obj) + "\n");
  rl.on("line", async (line) => {
    let msg;
    try { msg = JSON.parse(line.trim()); } catch { return; }
    const response = await handleMessage(msg);
    if (response) send(response);
  });
}
