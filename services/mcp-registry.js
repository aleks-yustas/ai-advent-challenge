import fs from "node:fs/promises";
import path from "node:path";
import { McpService } from "./mcp-service.js";

export class McpRegistry {
  constructor({ configPath, cwd = process.cwd() }) {
    this.configPath = path.resolve(configPath);
    this.cwd = cwd;
    this.entries = []; // [{ name, config, service }]
  }

  async load() {
    try {
      const raw = await fs.readFile(this.configPath, "utf8");
      const defs = JSON.parse(raw);
      this.entries = defs.map((def) => ({
        name: def.name,
        config: { ...def },
        service: this._createService(def),
      }));
    } catch (err) {
      if (err.code === "ENOENT") {
        this.entries = [];
      } else {
        throw err;
      }
    }
  }

  async save() {
    const defs = this.entries.map((e) => e.config);
    await fs.writeFile(this.configPath, JSON.stringify(defs, null, 2) + "\n", "utf8");
  }

  _createService(def) {
    return new McpService({
      url: def.url || "",
      command: def.enabled ? (def.command || "") : "",
      args: def.enabled ? (def.args || []) : [],
      cwd: this.cwd,
      env: process.env,
    });
  }

  // Returns [{ name, service }] for enabled entries — for ToolExecutor
  getEnabledServices() {
    return this.entries
      .filter((e) => e.config.enabled)
      .map((e) => ({ name: e.name, service: e.service }));
  }

  // Returns all entries with status info — for /mcp list
  list() {
    return this.entries.map((e) => ({
      name: e.name,
      enabled: e.config.enabled,
      transport: e.config.url ? "http" : "stdio",
      url: e.config.url || null,
      command: e.config.command || null,
    }));
  }

  get(name) {
    return this.entries.find((e) => e.name === name) || null;
  }

  async add(def) {
    if (this.get(def.name)) {
      throw new Error(`Сервер '${def.name}' уже существует`);
    }
    const entry = {
      name: def.name,
      config: { name: def.name, enabled: true, ...def },
      service: this._createService({ enabled: true, ...def }),
    };
    this.entries.push(entry);
    await this.save();
    return entry;
  }

  async remove(name) {
    const idx = this.entries.findIndex((e) => e.name === name);
    if (idx === -1) throw new Error(`Сервер '${name}' не найден`);
    const [removed] = this.entries.splice(idx, 1);
    await removed.service.close().catch(() => {});
    await this.save();
  }

  async setEnabled(name, enabled) {
    const entry = this.get(name);
    if (!entry) throw new Error(`Сервер '${name}' не найден`);
    entry.config.enabled = enabled;
    // Recreate service with updated enabled state
    await entry.service.close().catch(() => {});
    entry.service = this._createService(entry.config);
    await this.save();
    return entry;
  }

  async reload(toolExecutor) {
    // Close all current services
    for (const e of this.entries) {
      await e.service.close().catch(() => {});
      e.service = this._createService(e.config);
    }
    // Re-initialize tool executor if provided
    if (toolExecutor) {
      toolExecutor.services = [
        ...toolExecutor.services.filter((s) => !this.entries.find((e) => e.name === s.name)),
        ...this.getEnabledServices(),
      ];
      await toolExecutor.initialize();
    }
  }

  async close() {
    for (const e of this.entries) {
      await e.service.close().catch(() => {});
    }
  }
}
