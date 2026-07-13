import { JsonStore } from "./json-store.js";

const PROMPT_TEMPLATES = {
  default:
    "Отвечай по найденному контексту. Не выдумывай данные, которых нет в источниках.",
  concise:
    "Дай короткий практический ответ. Сначала суть, затем 2-4 пункта. Не повторяй контекст.",
  grounded:
    "Опирайся только на найденные фрагменты. Если данных не хватает, явно скажи об этом. Не подставляй общие знания вместо документации.",
  structured:
    "Ответ строй в формате: 1) краткий вывод, 2) шаги/команды, 3) важные ограничения. Используй только найденный контекст.",
};

const PRESETS = {
  baseline: {
    description:
      "Поведение до оптимизации: нейтральный шаблон, умеренный вывод.",
    settings: {
      temperature: 0.2,
      maxTokens: 120,
      numCtx: 32768,
      topP: 0.9,
      topK: 40,
      promptTemplate: "default",
    },
  },
  fast: {
    description: "Быстрые короткие ответы для CLI-справки и точечных вопросов.",
    settings: {
      temperature: 0.1,
      maxTokens: 96,
      numCtx: 8192,
      topP: 0.85,
      topK: 30,
      promptTemplate: "concise",
    },
  },
  balanced: {
    description:
      "Компромисс: меньше токенов, но ответы еще устойчивые для техдоков.",
    settings: {
      temperature: 0.15,
      maxTokens: 160,
      numCtx: 12288,
      topP: 0.9,
      topK: 40,
      promptTemplate: "grounded",
    },
  },
  quality: {
    description:
      "Более подробные ответы и большой контекст для сложных запросов.",
    settings: {
      temperature: 0.2,
      maxTokens: 256,
      numCtx: 24576,
      topP: 0.92,
      topK: 50,
      promptTemplate: "structured",
    },
  },
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function parseNumber(value, fallback, { integer = false } = {}) {
  const parsed = integer
    ? Number.parseInt(value, 10)
    : Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeTemplate(value) {
  return PROMPT_TEMPLATES[value] ? value : "default";
}

function normalizePreset(value) {
  return PRESETS[value] ? value : "balanced";
}

function createDefaultState(defaultModel = null) {
  const preset = "balanced";
  return {
    version: 1,
    activePreset: preset,
    current: {
      model: defaultModel,
      ...clone(PRESETS[preset].settings),
    },
  };
}

function normalizeState(state, defaultModel = null) {
  const fallback = createDefaultState(defaultModel);
  const source = state && typeof state === "object" ? state : fallback;
  const activePreset = normalizePreset(source.activePreset);
  const current =
    source.current && typeof source.current === "object" ? source.current : {};
  const presetSettings = PRESETS[activePreset].settings;

  return {
    version: 1,
    activePreset,
    current: {
      model: current.model || defaultModel || null,
      temperature: parseNumber(current.temperature, presetSettings.temperature),
      maxTokens: parseNumber(current.maxTokens, presetSettings.maxTokens, {
        integer: true,
      }),
      numCtx: parseNumber(current.numCtx, presetSettings.numCtx, {
        integer: true,
      }),
      topP: parseNumber(current.topP, presetSettings.topP),
      topK: parseNumber(current.topK, presetSettings.topK, { integer: true }),
      promptTemplate: normalizeTemplate(
        current.promptTemplate || presetSettings.promptTemplate,
      ),
    },
  };
}

export class LocalLlmOptimizer {
  constructor({ filePath, storage = {}, defaultModel = null }) {
    this.defaultModel = defaultModel;
    this.store = new JsonStore({
      filePath,
      defaultValue: () => createDefaultState(defaultModel),
      format: storage.format,
      pretty: storage.pretty,
    });
    this.state = createDefaultState(defaultModel);
  }

  async load() {
    this.state = await this.store.load({
      warningLabel: "Профиль локальной LLM",
      normalize: (value) => normalizeState(value, this.defaultModel),
    });
  }

  async save() {
    await this.store.save(this.state);
  }

  getState() {
    return clone(this.state);
  }

  getPresets() {
    return Object.entries(PRESETS).map(([name, value]) => ({
      name,
      description: value.description,
      settings: clone(value.settings),
    }));
  }

  getPreset(name) {
    return PRESETS[name] ? { name, ...clone(PRESETS[name]) } : null;
  }

  getActivePreset() {
    return this.state.activePreset;
  }

  getBaselineProfile() {
    return {
      preset: "baseline",
      model: this.state.current.model || this.defaultModel || null,
      ...clone(PRESETS.baseline.settings),
    };
  }

  getCurrentProfile() {
    return {
      preset: this.state.activePreset,
      ...clone(this.state.current),
    };
  }

  getPromptTemplateInstruction(name = null) {
    const templateName = normalizeTemplate(
      name || this.state.current.promptTemplate,
    );
    return PROMPT_TEMPLATES[templateName];
  }

  async usePreset(name) {
    if (!PRESETS[name]) {
      throw new Error(`Неизвестный preset: ${name}`);
    }
    const model = this.state.current.model || this.defaultModel || null;
    this.state = {
      version: 1,
      activePreset: name,
      current: {
        model,
        ...clone(PRESETS[name].settings),
      },
    };
    await this.save();
    return this.getCurrentProfile();
  }

  async setModel(model) {
    this.state.current.model = model || this.defaultModel || null;
    await this.save();
    return this.getCurrentProfile();
  }

  async setTemplate(name) {
    this.state.current.promptTemplate = normalizeTemplate(name);
    await this.save();
    return this.getCurrentProfile();
  }

  async setParam(name, rawValue) {
    const fieldMap = {
      temperature: { integer: false },
      max_tokens: { key: "maxTokens", integer: true },
      maxTokens: { integer: true },
      num_ctx: { key: "numCtx", integer: true },
      numCtx: { integer: true },
      top_p: { key: "topP", integer: false },
      topP: { integer: false },
      top_k: { key: "topK", integer: true },
      topK: { integer: true },
    };
    const rule = fieldMap[name];
    if (!rule) {
      throw new Error(`Нельзя изменить параметр: ${name}`);
    }
    const key = rule.key || name;
    const parsed = parseNumber(rawValue, this.state.current[key], {
      integer: rule.integer,
    });
    this.state.current[key] = parsed;
    await this.save();
    return this.getCurrentProfile();
  }
}

export {
  PRESETS as LOCAL_LLM_PRESETS,
  PROMPT_TEMPLATES as LOCAL_LLM_PROMPT_TEMPLATES,
};
