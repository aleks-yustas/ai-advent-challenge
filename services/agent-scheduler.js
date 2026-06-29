import fs from "node:fs";
import path from "node:path";

const PERIOD_MS = {
  "15m": 15 * 60_000,
  "1h":  60 * 60_000,
  "6h":  6  * 60 * 60_000,
  "24h": 24 * 60 * 60_000,
  "7d":  7  * 24 * 60 * 60_000,
};

const MAX_OBSERVATION_AGE_MS = 7 * 24 * 60 * 60_000; // 7 days
const TICK_MS = 60_000;

export class AgentScheduler {
  constructor({ weatherService, dataDir = "data", onCollect = null } = {}) {
    this.weatherService = weatherService;
    this.tasksPath = path.resolve(dataDir, "scheduled-tasks.json");
    this.obsPath = path.resolve(dataDir, "observations.json");
    this.onCollect = onCollect; // optional callback(task, observation) for logging

    this.tasks = [];
    this.observations = [];
    this.lastCollected = new Map(); // taskId → ms
    this.timer = null;
  }

  // --- Lifecycle ---

  load() {
    this.tasks = this._readJson(this.tasksPath, []);
    this.observations = this._readJson(this.obsPath, []);
    for (const obs of this.observations) {
      if (!this.lastCollected.has(obs.taskId) ||
          new Date(obs.timestamp).getTime() > this.lastCollected.get(obs.taskId)) {
        this.lastCollected.set(obs.taskId, new Date(obs.timestamp).getTime());
      }
    }
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => { void this._tick(); }, TICK_MS);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  // --- Task management ---

  async addTask({ address, lat, lon, intervalMin = 30, name } = {}) {
    if ((lat == null || lon == null) && address) {
      const geo = await this.weatherService.geocodeAddress(address);
      if (!geo || geo.error) {
        throw new Error(`Геокодирование не удалось для адреса: ${address}`);
      }
      lat = geo.lat;
      lon = geo.lon;
      if (!name) name = geo.name || address;
    }

    if (lat == null || lon == null) {
      throw new Error("Укажите address или lat + lon");
    }

    const existing = this.tasks.find(
      (t) => Math.abs(t.lat - lat) < 0.01 && Math.abs(t.lon - lon) < 0.01,
    );
    if (existing) {
      existing.intervalMin = intervalMin;
      if (name) existing.name = name;
      this._saveTasks();
      // Trigger immediate re-collection
      void this._collect(existing);
      return { ...existing, updated: true };
    }

    const task = {
      id: Date.now().toString(),
      address: address || `${lat},${lon}`,
      name: name || address || `${lat},${lon}`,
      lat,
      lon,
      intervalMin,
      createdAt: new Date().toISOString(),
    };

    this.tasks.push(task);
    this._saveTasks();

    // Collect first observation immediately
    void this._collect(task);
    return task;
  }

  removeTask(id) {
    const before = this.tasks.length;
    this.tasks = this.tasks.filter((t) => t.id !== id);
    if (this.tasks.length === before) {
      throw new Error(`Задача с id=${id} не найдена`);
    }
    this._saveTasks();
    this.lastCollected.delete(id);
    return { removed: id };
  }

  listTasks() {
    return this.tasks.map((t) => {
      const lastMs = this.lastCollected.get(t.id);
      const obsCount = this.observations.filter((o) => o.taskId === t.id).length;
      return {
        ...t,
        lastCollected: lastMs ? new Date(lastMs).toISOString() : null,
        obsCount,
      };
    });
  }

  getSummary(taskId = null, period = "1h") {
    const periodMs = PERIOD_MS[period] || PERIOD_MS["1h"];
    const since = Date.now() - periodMs;

    const tasks = taskId ? this.tasks.filter((t) => t.id === taskId) : this.tasks;

    const summaries = tasks.map((task) => {
      const obs = this.observations.filter(
        (o) => o.taskId === task.id && new Date(o.timestamp).getTime() >= since,
      );

      return {
        id: task.id,
        name: task.name,
        address: task.address,
        intervalMin: task.intervalMin,
        count: obs.length,
        temp: this._stats(obs, "temp"),
        feels_like: this._stats(obs, "feels_like"),
        wind_speed: this._stats(obs, "wind_speed"),
        humidity: this._stats(obs, "humidity"),
        latest: obs.length ? obs[obs.length - 1] : null,
      };
    });

    return {
      period,
      since: new Date(since).toISOString(),
      generatedAt: new Date().toISOString(),
      tasks: summaries,
    };
  }

  // --- Internal ---

  async _tick() {
    if (this.tasks.length === 0) return;
    const now = Date.now();
    for (const task of this.tasks) {
      const last = this.lastCollected.get(task.id) || 0;
      if (now - last >= task.intervalMin * 60_000) {
        await this._collect(task);
      }
    }
  }

  async _collect(task) {
    try {
      const weather = await this.weatherService.getCurrentWeather(task.lat, task.lon, "ru_RU");
      if (!weather || weather.error) return;

      const current = weather.current ?? weather;
      const obs = {
        taskId: task.id,
        timestamp: new Date().toISOString(),
        temp: current.temp ?? null,
        feels_like: current.feels_like ?? null,
        condition: current.condition_text ?? current.condition ?? null,
        wind_speed: current.wind_speed ?? null,
        humidity: current.humidity ?? null,
      };

      this.observations.push(obs);
      this.lastCollected.set(task.id, Date.now());

      // Prune old observations
      const cutoff = Date.now() - MAX_OBSERVATION_AGE_MS;
      this.observations = this.observations.filter(
        (o) => new Date(o.timestamp).getTime() >= cutoff,
      );

      this._saveObs();

      if (this.onCollect) {
        this.onCollect(task, obs);
      }
    } catch {
      // Silent — network errors should not crash the scheduler
    }
  }

  _stats(obs, field) {
    const vals = obs.map((o) => o[field]).filter((v) => v != null && typeof v === "number");
    if (!vals.length) return null;
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const avg = Number((vals.reduce((s, v) => s + v, 0) / vals.length).toFixed(1));
    return { min, max, avg };
  }

  _saveTasks() {
    this._writeJson(this.tasksPath, this.tasks);
  }

  _saveObs() {
    this._writeJson(this.obsPath, this.observations);
  }

  _readJson(filePath, def) {
    try {
      return JSON.parse(fs.readFileSync(filePath, "utf8"));
    } catch {
      return def;
    }
  }

  _writeJson(filePath, data) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
  }
}
