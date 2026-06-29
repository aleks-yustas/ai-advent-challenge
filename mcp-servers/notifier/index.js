import readline from "node:readline";
import http from "node:http";
import { config as loadEnv } from "dotenv";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
loadEnv({ path: resolve(__dirname, "../../.env"), quiet: true });

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";
const CHAT_ID = process.env.TELEGRAM_CHAT_ID || "";

const TOOLS = [
  {
    name: "send_telegram",
    description:
      "Send a text notification to the user via Telegram. " +
      "Call this ONLY when check_threshold returns breached: true. " +
      "Returns { sent: true, message_id } on success.",
    inputSchema: {
      type: "object",
      properties: {
        message: { type: "string", description: "Alert message text to send to the user" },
      },
      required: ["message"],
    },
  },
];

async function handleToolCall(name, args) {
  if (name !== "send_telegram") throw new Error(`Unknown tool: ${name}`);

  const { message } = args;

  if (!BOT_TOKEN || !CHAT_ID) {
    return {
      content: [{ type: "text", text: JSON.stringify({ sent: false, error: "TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not configured" }) }],
      isError: true,
    };
  }

  try {
    const url = `https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`;
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: CHAT_ID, text: message }),
      signal: AbortSignal.timeout(10_000),
    });
    const data = await response.json();
    if (!response.ok || !data.ok) {
      return {
        content: [{ type: "text", text: JSON.stringify({ sent: false, error: data.description || `HTTP ${response.status}` }) }],
        isError: true,
      };
    }
    return {
      content: [{ type: "text", text: JSON.stringify({ sent: true, message_id: data.result?.message_id }) }],
    };
  } catch (err) {
    return {
      content: [{ type: "text", text: JSON.stringify({ sent: false, error: err.message }) }],
      isError: true,
    };
  }
}

async function handleMessage(msg) {
  const { id, method, params } = msg;
  if (id === undefined || id === null) return null;

  switch (method) {
    case "initialize":
      return { jsonrpc: "2.0", id, result: {
        protocolVersion: "2025-03-26",
        capabilities: { tools: {} },
        serverInfo: { name: "notifier-mcp", version: "1.0.0" },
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

if (process.env.MCP_TRANSPORT === "http") {
  const PORT = parseInt(process.env.PORT || "3002");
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
    process.stderr.write(`[notifier-mcp] HTTP on port ${PORT}\n`);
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
