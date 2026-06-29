import { spawn } from "node:child_process";

export class McpStdioClient {
  constructor({ command, args = [], cwd = process.cwd(), env = process.env }) {
    this.command = command;
    this.args = args;
    this.cwd = cwd;
    this.env = env;
    this.proc = null;
    this.buffer = "";
    this.nextId = 1;
    this.pending = new Map();
    this.initialized = false;
  }

  isConfigured() {
    return Boolean(this.command);
  }

  async connect() {
    if (this.proc) {
      return;
    }

    if (!this.isConfigured()) {
      throw new Error("MCP command is not configured.");
    }

    this.proc = spawn(this.command, this.args, {
      cwd: this.cwd,
      env: this.env,
      stdio: ["pipe", "pipe", "pipe"],
    });

    this.proc.stdout.on("data", (chunk) => this.handleStdout(chunk));
    this.proc.stderr.on("data", () => {});
    this.proc.on("exit", (code, signal) => {
      const error = new Error(
        `MCP process exited: code=${code ?? "null"} signal=${signal ?? "null"}`,
      );
      for (const { reject } of this.pending.values()) {
        reject(error);
      }
      this.pending.clear();
      this.proc = null;
      this.initialized = false;
    });

    const init = await this.request("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: {
        name: "ai-advent-agent",
        version: "1.0.0",
      },
    });

    this.notify("notifications/initialized", {});
    this.initialized = true;
    return init;
  }

  async close() {
    if (!this.proc) {
      return;
    }

    const proc = this.proc;

    await new Promise((resolve) => {
      let settled = false;

      const finish = () => {
        if (settled) {
          return;
        }
        settled = true;
        resolve();
      };

      proc.once("exit", finish);
      proc.once("close", finish);

      try {
        proc.stdin?.end();
      } catch {}

      try {
        proc.kill("SIGTERM");
      } catch {
        finish();
        return;
      }

      setTimeout(() => {
        if (settled) {
          return;
        }

        try {
          proc.kill("SIGKILL");
        } catch {}
      }, 300);
    });

    this.proc = null;
    this.initialized = false;
    this.buffer = "";
  }

  handleStdout(chunk) {
    this.buffer += chunk.toString("utf8");

    while (true) {
      const lineEnd = this.buffer.indexOf("\n");
      if (lineEnd === -1) {
        return;
      }

      const line = this.buffer.slice(0, lineEnd).replace(/\r$/, "");
      this.buffer = this.buffer.slice(lineEnd + 1);

      if (!line.trim()) {
        continue;
      }

      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }

      if (parsed.id && this.pending.has(parsed.id)) {
        const { resolve, reject } = this.pending.get(parsed.id);
        this.pending.delete(parsed.id);

        if (parsed.error) {
          reject(
            new Error(parsed.error.message || "MCP request failed."),
          );
        } else {
          resolve(parsed.result);
        }
      }
    }
  }

  writeMessage(message) {
    if (!this.proc?.stdin) {
      throw new Error("MCP process is not connected.");
    }

    const payload = `${JSON.stringify(message)}\n`;
    this.proc.stdin.write(payload);
  }

  notify(method, params = {}) {
    this.writeMessage({
      jsonrpc: "2.0",
      method,
      params,
    });
  }

  async request(method, params = {}) {
    await this.connect();

    const id = this.nextId++;
    const promise = new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });

    this.writeMessage({
      jsonrpc: "2.0",
      id,
      method,
      params,
    });

    return promise;
  }

  async listTools() {
    return this.request("tools/list", {});
  }

  async callTool(name, args = {}) {
    return this.request("tools/call", {
      name,
      arguments: args,
    });
  }
}
