export class McpHttpClient {
  constructor({ baseUrl }) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.nextId = 1;
  }

  isConfigured() {
    return Boolean(this.baseUrl);
  }

  async _post(body) {
    const res = await fetch(`${this.baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // MCP 2025-03-26 Streamable HTTP: server may respond with JSON or SSE
        "Accept": "application/json, text/event-stream",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) throw new Error(`HTTP ${res.status} from ${this.baseUrl}`);

    const contentType = res.headers.get("content-type") || "";

    if (contentType.includes("text/event-stream")) {
      return this._parseSSE(res);
    }

    const data = await res.json();
    if (data.error) throw new Error(data.error.message || "MCP error");
    return data.result;
  }

  async _parseSSE(res) {
    const text = await res.text();
    // SSE lines look like: "data: {...}"
    for (const line of text.split("\n")) {
      if (!line.startsWith("data:")) continue;
      const json = line.slice(5).trim();
      if (!json || json === "[DONE]") continue;
      try {
        const msg = JSON.parse(json);
        if (msg.error) throw new Error(msg.error.message || "MCP error");
        if (msg.result !== undefined) return msg.result;
      } catch (e) {
        if (e.message.startsWith("MCP error")) throw e;
      }
    }
    throw new Error("No result in SSE response");
  }

  async listTools() {
    return this._post({
      jsonrpc: "2.0",
      id: this.nextId++,
      method: "tools/list",
      params: {},
    });
  }

  async callTool(name, args = {}) {
    return this._post({
      jsonrpc: "2.0",
      id: this.nextId++,
      method: "tools/call",
      params: { name, arguments: args },
    });
  }

  async close() {}
}
