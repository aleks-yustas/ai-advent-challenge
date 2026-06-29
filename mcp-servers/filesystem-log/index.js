import readline from "node:readline";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const LOG_DIR = path.resolve(__dirname, "../../logs");

function assertInLogDir(filePath) {
  const resolved = path.isAbsolute(filePath)
    ? path.resolve(filePath)
    : path.resolve(LOG_DIR, filePath);
  if (!resolved.startsWith(LOG_DIR + path.sep) && resolved !== LOG_DIR) {
    throw new Error(`Access denied: path must be inside ${LOG_DIR}`);
  }
  return resolved;
}

const TOOLS = [
  {
    name: "read_file",
    description:
      "Read the contents of a file from the logs directory. " +
      "Use to get current log content before appending a new entry. " +
      `Pass filename (e.g. 'weather-runs.log') or absolute path inside ${LOG_DIR}.`,
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: `Filename or absolute path inside ${LOG_DIR}` },
      },
      required: ["path"],
    },
  },
  {
    name: "write_file",
    description:
      "Write (create or overwrite) a file in the logs directory. " +
      "Use to save the updated weather monitoring run log.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: `Filename or absolute path inside ${LOG_DIR}` },
        content: { type: "string", description: "File content to write" },
      },
      required: ["path", "content"],
    },
  },
];

async function handleToolCall(name, args) {
  switch (name) {
    case "read_file": {
      const resolved = assertInLogDir(args.path);
      try {
        const content = await fs.readFile(resolved, "utf8");
        return { content: [{ type: "text", text: content }] };
      } catch (err) {
        if (err.code === "ENOENT") return { content: [{ type: "text", text: "" }] };
        throw err;
      }
    }
    case "write_file": {
      const resolved = assertInLogDir(args.path);
      await fs.mkdir(path.dirname(resolved), { recursive: true });
      await fs.writeFile(resolved, args.content, "utf8");
      return { content: [{ type: "text", text: `Written ${resolved}` }] };
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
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
        serverInfo: { name: "filesystem-log-mcp", version: "1.0.0" },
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

const rl = readline.createInterface({ input: process.stdin, terminal: false });
const send = (obj) => process.stdout.write(JSON.stringify(obj) + "\n");
rl.on("line", async (line) => {
  let msg;
  try { msg = JSON.parse(line.trim()); } catch { return; }
  const response = await handleMessage(msg);
  if (response) send(response);
});
