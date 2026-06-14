import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const STRATEGIES = new Set(["full", "sliding", "facts", "branching"]);

export class ContextStrategyService {
  constructor({ statePath, config }) {
    this.statePath = statePath;
    this.config = config;
    this.state = {
      strategy: config.defaultStrategy,
      facts: {},
      checkpoint: null,
      activeBranch: null,
      branches: {},
    };
  }

  async load() {
    try {
      const rawState = await readFile(this.statePath, "utf8");
      const state = JSON.parse(rawState);

      this.state = {
        strategy: STRATEGIES.has(state.strategy)
          ? state.strategy
          : this.config.defaultStrategy,
        facts:
          state.facts && typeof state.facts === "object" ? state.facts : {},
        checkpoint: state.checkpoint || null,
        activeBranch: state.activeBranch || null,
        branches:
          state.branches && typeof state.branches === "object"
            ? state.branches
            : {},
      };
    } catch (error) {
      if (error.code !== "ENOENT") {
        console.warn(`Стратегии контекста не загружены: ${error.message}`);
      }

      await this.save();
    }
  }

  async save() {
    await mkdir(dirname(this.statePath), { recursive: true });
    await writeFile(
      this.statePath,
      `${JSON.stringify(this.state, null, 2)}\n`,
      "utf8",
    );
  }

  getStrategy() {
    return this.state.strategy;
  }

  async setStrategy(strategy) {
    if (!STRATEGIES.has(strategy)) {
      throw new Error(`Неизвестная стратегия: ${strategy}`);
    }

    this.state.strategy = strategy;
    await this.save();
  }

  usesCompression() {
    return this.state.strategy === "full";
  }

  isBranching() {
    return this.state.strategy === "branching";
  }

  getActiveMessages(defaultMessages) {
    if (!this.isBranching()) {
      return defaultMessages;
    }

    const branch = this.getActiveBranch();
    return branch ? [...branch.messages] : defaultMessages;
  }

  getContextMessages(messages) {
    if (this.state.strategy === "sliding") {
      return messages.slice(-this.config.slidingWindowMessages);
    }

    if (this.state.strategy === "facts") {
      const factsMessage = this.getFactsMessage();
      const recentMessages = messages.slice(-this.config.factsWindowMessages);
      return factsMessage ? [factsMessage, ...recentMessages] : recentMessages;
    }

    return messages;
  }

  async addMessage(role, content) {
    if (!this.isBranching()) {
      return;
    }

    const branch = this.getActiveBranch();

    if (!branch) {
      throw new Error(
        "Нет активной ветки. Создайте ветку командой /branch create <name>.",
      );
    }

    branch.messages.push({ role, content });
    branch.updatedAt = new Date().toISOString();
    await this.save();
  }

  async updateFactsFromUser(content) {
    const updates = this.extractFacts(content);

    for (const [key, value] of Object.entries(updates)) {
      this.state.facts[key] = value;
    }

    if (Object.keys(updates).length > 0) {
      await this.save();
    }

    return updates;
  }

  async setFact(key, value) {
    this.state.facts[key] = value;
    await this.save();
  }

  async clearFacts() {
    this.state.facts = {};
    await this.save();
  }

  getFacts() {
    return { ...this.state.facts };
  }

  getFactsMessage() {
    const entries = Object.entries(this.state.facts);

    if (entries.length === 0) {
      return null;
    }

    return {
      role: "user",
      content: [
        "Sticky facts / key-value memory. Используй эти факты как устойчивую память диалога.",
        "",
        ...entries.map(([key, value]) => `${key}: ${value}`),
      ].join("\n"),
    };
  }

  async createCheckpoint(messages) {
    this.state.checkpoint = {
      createdAt: new Date().toISOString(),
      messages: [...messages],
    };
    await this.save();
  }

  async createBranch(name) {
    const branchName = this.normalizeBranchName(name);

    if (!branchName) {
      throw new Error("Укажите имя ветки.");
    }

    if (!this.state.checkpoint) {
      throw new Error(
        "Сначала сохраните checkpoint командой /branch checkpoint.",
      );
    }

    const sourceMessages = this.state.checkpoint.messages;
    this.state.branches[branchName] = {
      name: branchName,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      messages: [...sourceMessages],
    };
    this.state.activeBranch = branchName;
    await this.save();
    return this.state.branches[branchName];
  }

  async switchBranch(name) {
    const branchName = this.normalizeBranchName(name);

    if (!this.state.branches[branchName]) {
      throw new Error(`Ветка не найдена: ${branchName}`);
    }

    this.state.activeBranch = branchName;
    await this.save();
    return this.state.branches[branchName];
  }

  getBranches() {
    return Object.values(this.state.branches).map((branch) => {
      return {
        name: branch.name,
        messages: branch.messages.length,
        active: branch.name === this.state.activeBranch,
        updatedAt: branch.updatedAt,
      };
    });
  }

  getActiveBranch() {
    if (!this.state.activeBranch) {
      return null;
    }

    return this.state.branches[this.state.activeBranch] || null;
  }

  getStats(defaultMessages) {
    const activeMessages = this.getActiveMessages(defaultMessages);
    const contextMessages = this.getContextMessages(activeMessages);

    return {
      strategy: this.state.strategy,
      slidingWindowMessages: this.config.slidingWindowMessages,
      factsWindowMessages: this.config.factsWindowMessages,
      facts: Object.keys(this.state.facts).length,
      branches: Object.keys(this.state.branches).length,
      activeBranch: this.state.activeBranch,
      checkpointMessages: this.state.checkpoint?.messages.length || 0,
      checkpointCreatedAt: this.state.checkpoint?.createdAt || null,
      sourceMessages: activeMessages.length,
      contextMessages: contextMessages.length,
    };
  }

  async reset() {
    this.state = {
      strategy: this.config.defaultStrategy,
      facts: {},
      checkpoint: null,
      activeBranch: null,
      branches: {},
    };
    await this.save();
  }

  extractFacts(content) {
    const text = String(content).trim();
    const facts = {};

    const nameMatch = text.match(
      /(?:меня зовут|мое имя|моё имя)\s+([А-ЯA-ZЁ][\p{L}-]+)/iu,
    );
    if (nameMatch) {
      facts.name = nameMatch[1];
    }

    const goalMatch = text.match(
      /(?:цель|хочу|нужно|надо)\s*[:\-]?\s+([^.!?\n]+)/iu,
    );
    if (goalMatch) {
      facts.goal = goalMatch[1].trim();
    }

    const preferenceMatch = text.match(
      /(?:предпочитаю|люблю|важно)\s*[:\-]?\s+([^.!?\n]+)/iu,
    );
    if (preferenceMatch) {
      facts.preference = preferenceMatch[1].trim();
    }

    const constraintMatch = text.match(
      /(?:ограничение|лимит|нельзя|без)\s*[:\-]?\s+([^.!?\n]+)/iu,
    );
    if (constraintMatch) {
      facts.constraint = constraintMatch[1].trim();
    }

    const decisionMatch = text.match(
      /(?:решили|договорились|выбрали)\s*[:\-]?\s+([^.!?\n]+)/iu,
    );
    if (decisionMatch) {
      facts.decision = decisionMatch[1].trim();
    }

    const budgetMatch = text.match(
      /(?:бюджет|стоимость|цена)\s*[:\-]?\s+([^.!?\n]+)/iu,
    );
    if (budgetMatch) {
      facts.budget = budgetMatch[1].trim();
    }

    const deadlineMatch = text.match(
      /(?:срок|дедлайн|deadline)\s*[:\-]?\s+([^.!?\n]+)/iu,
    );
    if (deadlineMatch) {
      facts.deadline = deadlineMatch[1].trim();
    }

    const stackMatch = text.match(
      /(?:стек|stack|технологии)\s*[:\-]?\s+([^.!?\n]+)/iu,
    );
    if (stackMatch) {
      facts.stack = stackMatch[1].trim();
    }

    const requirementMatch = text.match(
      /(?:требование|требования)\s*[:\-]?\s+([^.!?\n]+)/iu,
    );
    if (requirementMatch) {
      facts.requirement = requirementMatch[1].trim();
    }

    return facts;
  }

  normalizeBranchName(name) {
    return String(name).trim().replace(/\s+/g, "-");
  }
}
