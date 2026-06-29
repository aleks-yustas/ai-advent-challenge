import { McpStdioClient } from "./mcp-stdio-client.js";
import { McpHttpClient } from "./mcp-http-client.js";

function parseArgs(value) {
  const raw = String(value || "").trim();
  if (!raw) return [];
  if (raw.startsWith("[")) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return raw.split(/\s+/).filter(Boolean);
}

function parseStructuredResult(result) {
  if (!result) return null;
  if (result.structuredContent) return result.structuredContent;

  const text = Array.isArray(result.content)
    ? result.content
        .filter((item) => item?.type === "text" && item.text)
        .map((item) => item.text)
        .join("\n")
        .trim()
    : "";

  if (!text) return result;

  try {
    return JSON.parse(text);
  } catch {
    return { text };
  }
}

export class McpService {
  // url takes priority over command — use HTTP client if set, stdio otherwise
  constructor({ url = "", command = "", args = "", cwd = process.cwd(), env = process.env } = {}) {
    if (url) {
      this.client = new McpHttpClient({ baseUrl: url });
    } else {
      this.client = new McpStdioClient({
        command,
        args: Array.isArray(args) ? args : parseArgs(args),
        cwd,
        env,
      });
    }
  }

  isEnabled() {
    return this.client.isConfigured();
  }

  async callTool(name, toolArgs = {}) {
    const result = await this.client.callTool(name, toolArgs);
    return parseStructuredResult(result);
  }

  async listTools() {
    return this.client.listTools();
  }

  async close() {
    await this.client.close();
  }
}
