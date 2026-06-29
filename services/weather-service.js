import { McpStdioClient } from "./mcp-stdio-client.js";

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

function stringifyCompact(value) {
  if (!value) return "";
  if (typeof value === "string") return value;
  return JSON.stringify(value, null, 2);
}

export class WeatherService {
  constructor({ command = "", args = "", cwd = process.cwd(), env = process.env } = {}) {
    this.client = new McpStdioClient({
      command,
      args: Array.isArray(args) ? args : parseArgs(args),
      cwd,
      env,
    });
    this.lastWeather = null;
  }

  isEnabled() {
    return this.client.isConfigured();
  }

  hasContext() {
    return this.isEnabled() && Boolean(this.lastWeather);
  }

  getStats() {
    return {
      enabled: this.isEnabled(),
      hasWeather: Boolean(this.lastWeather),
    };
  }

  getContextMessages() {
    if (!this.hasContext()) return [];
    return [
      {
        role: "system",
        content: [
          "Weather MCP context. Use this as current weather data when answering questions.",
          stringifyCompact(this.lastWeather),
        ].join("\n\n"),
      },
    ];
  }

  async listTools() {
    return this.client.listTools();
  }

  async callTool(name, args = {}) {
    const result = await this.client.callTool(name, args);
    const parsed = parseStructuredResult(result);
    // Cache if response looks like weather data (has temp or condition fields)
    if (parsed && (parsed.temp !== undefined || parsed.condition !== undefined || parsed.current)) {
      this.lastWeather = parsed;
    }
    return parsed;
  }

  async geocodeAddress(address) {
    const result = await this.client.callTool("geocode_address", { address });
    return parseStructuredResult(result);
  }

  async getCurrentWeather(lat, lon, lang) {
    const result = await this.client.callTool("get_current_weather", {
      lat,
      lon,
      ...(lang && { lang }),
    });
    const parsed = parseStructuredResult(result);
    this.lastWeather = parsed;
    return parsed;
  }

  async getWeatherForecast(lat, lon, { lang, days } = {}) {
    const result = await this.client.callTool("get_weather_forecast", {
      lat,
      lon,
      ...(lang && { lang }),
      ...(days !== undefined && { days }),
    });
    return parseStructuredResult(result);
  }

  async getWeatherSummary(lat, lon, lang) {
    const result = await this.client.callTool("get_weather_summary", {
      lat,
      lon,
      ...(lang && { lang }),
    });
    const parsed = parseStructuredResult(result);
    this.lastWeather = parsed;
    return parsed;
  }

  async compareWeather(first, second, lang) {
    const result = await this.client.callTool("compare_weather", {
      first,
      second,
      ...(lang && { lang }),
    });
    return parseStructuredResult(result);
  }

  async close() {
    await this.client.close();
  }
}
