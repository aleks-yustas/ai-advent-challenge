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
      activeBranch: null,
      autoBranching: false,
      branchCounter: 0,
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
        activeBranch: state.activeBranch || null,
        autoBranching: Boolean(state.autoBranching),
        branchCounter: Number(state.branchCounter) || 0,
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

  isAutoBranching() {
    return this.state.autoBranching;
  }

  async setAutoBranching(enabled) {
    this.state.autoBranching = enabled;

    if (enabled) {
      this.state.strategy = "branching";
    }

    await this.save();
  }

  async routeUserMessage(content, defaultMessages) {
    if (!this.isBranching() || !this.isAutoBranching()) {
      return {
        action: "inactive",
        branch: this.getActiveBranch()?.name || null,
        topic: this.getCurrentTopicLabel(),
      };
    }

    const keywords = this.extractTopicKeywords(content);

    if (keywords.length === 0) {
      await this.ensureActiveAutoBranch(defaultMessages, "general", keywords);
      return {
        action: "keep",
        branch: this.state.activeBranch,
        topic: this.getCurrentTopicLabel(),
      };
    }

    const match = this.findBestBranch(keywords);

    if (match && match.score >= this.config.autoBranchSimilarity) {
      this.state.activeBranch = match.branch.name;
      match.branch.keywords = this.mergeKeywords(
        match.branch.keywords,
        keywords,
      );
      match.branch.topic = this.makeTopic(match.branch.keywords);
      match.branch.systemPrompt = this.createBranchSystemPrompt({
        topic: match.branch.topic,
        keywords: match.branch.keywords,
        trigger: content,
      });
      match.branch.updatedAt = new Date().toISOString();
      await this.save();

      return {
        action: "switch",
        branch: match.branch.name,
        topic: this.formatTopicLabel(match.branch.topic),
        score: match.score,
      };
    }

    const branch = await this.createAutoBranch(
      content,
      defaultMessages,
      keywords,
    );

    return {
      action: "create",
      branch: branch.name,
      parent: branch.parent,
      topic: this.formatTopicLabel(branch.topic),
    };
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
        "Нет активной тематической ветки. Включите /branch auto on и отправьте сообщение.",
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

  async createAutoBranch(content, fallbackMessages, keywords) {
    const parent = this.state.activeBranch;
    const parentBranch = this.getActiveBranch();
    const sourceMessages = parentBranch
      ? parentBranch.messages
      : fallbackMessages;
    const topic = this.makeTopic(keywords) || "topic";
    const branchName = this.nextAutoBranchName(topic);

    this.state.branches[branchName] = {
      name: branchName,
      parent,
      children: [],
      topic,
      keywords,
      systemPrompt: this.createBranchSystemPrompt({
        topic,
        keywords,
        trigger: content,
      }),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      messages: [...sourceMessages],
      trigger: content,
    };

    if (parent && this.state.branches[parent]) {
      this.state.branches[parent].children = [
        ...new Set([
          ...(this.state.branches[parent].children || []),
          branchName,
        ]),
      ];
    }

    this.state.activeBranch = branchName;
    await this.save();
    return this.state.branches[branchName];
  }

  getBranches() {
    return Object.values(this.state.branches).map((branch) => {
      return {
        name: branch.name,
        parent: branch.parent || null,
        topic: branch.topic || branch.name,
        hasSystemPrompt: Boolean(branch.systemPrompt),
        children: branch.children?.length || 0,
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

  getActiveSystemPrompt(baseSystemPrompt) {
    const branchPrompt = this.getActiveBranchSystemPrompt();

    if (!branchPrompt) {
      return baseSystemPrompt;
    }

    return [
      baseSystemPrompt,
      "",
      "## Активная тематическая ветка",
      branchPrompt,
    ].join("\n");
  }

  getActiveBranchSystemPrompt() {
    if (!this.isBranching() || !this.isAutoBranching()) {
      return null;
    }

    const branch = this.getActiveBranch();

    if (!branch) {
      return null;
    }

    if (!branch.systemPrompt) {
      branch.systemPrompt = this.createBranchSystemPrompt({
        topic: branch.topic || branch.name,
        keywords: branch.keywords || [],
        trigger: branch.trigger || "",
      });
    }

    return branch.systemPrompt;
  }

  getCurrentTopicLabel() {
    if (!this.isBranching() || !this.isAutoBranching()) {
      return null;
    }

    const branch = this.getActiveBranch();
    return this.formatTopicLabel(branch?.topic || branch?.name || null);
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
      currentTopic: this.getCurrentTopicLabel(),
      autoBranching: this.state.autoBranching,
      sourceMessages: activeMessages.length,
      contextMessages: contextMessages.length,
    };
  }

  async reset() {
    this.state = {
      strategy: this.config.defaultStrategy,
      facts: {},
      activeBranch: null,
      autoBranching: false,
      branchCounter: 0,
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

  async ensureActiveAutoBranch(defaultMessages, topic, keywords) {
    if (this.getActiveBranch()) {
      return;
    }

    const branchName = this.nextAutoBranchName(topic);
    this.state.branches[branchName] = {
      name: branchName,
      parent: null,
      children: [],
      topic,
      keywords,
      systemPrompt: this.createBranchSystemPrompt({
        topic,
        keywords,
        trigger: "",
      }),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      messages: [...defaultMessages],
    };
    this.state.activeBranch = branchName;
    await this.save();
  }

  findBestBranch(keywords) {
    let best = null;

    for (const branch of Object.values(this.state.branches)) {
      const score = this.similarity(keywords, branch.keywords || []);

      if (!best || score > best.score) {
        best = {
          branch,
          score,
        };
      }
    }

    return best;
  }

  extractTopicKeywords(content) {
    const stopWords = new Set([
      "это",
      "как",
      "что",
      "для",
      "или",
      "про",
      "при",
      "без",
      "надо",
      "нужно",
      "хочу",
      "давай",
      "сделай",
      "расскажи",
      "поясни",
      "the",
      "and",
      "with",
      "from",
    ]);

    return [
      ...new Set(
        String(content)
          .toLowerCase()
          .match(/[\p{L}\p{N}_-]{4,}/gu)
          ?.filter((word) => !stopWords.has(word)) || [],
      ),
    ].slice(0, 12);
  }

  similarity(left, right) {
    if (left.length === 0 || right.length === 0) {
      return 0;
    }

    const leftSet = new Set(left);
    const rightSet = new Set(right);
    const intersection = [...leftSet].filter((word) => rightSet.has(word));
    const union = new Set([...leftSet, ...rightSet]);
    return intersection.length / union.size;
  }

  mergeKeywords(oldKeywords = [], newKeywords = []) {
    return [...new Set([...oldKeywords, ...newKeywords])].slice(0, 16);
  }

  makeTopic(keywords) {
    return keywords.slice(0, 2).join("-");
  }

  createBranchSystemPrompt({ topic, keywords, trigger }) {
    const topicLabel = this.formatTopicLabel(topic) || "general";
    const keywordLine =
      keywords.length > 0 ? keywords.slice(0, 8).join(", ") : topicLabel;
    const triggerLine = trigger ? `Стартовый запрос ветки: ${trigger}` : null;

    return [
      `Текущая тема диалога: ${topicLabel}.`,
      `Ключевые слова темы: ${keywordLine}.`,
      "Отвечай с учетом контекста этой тематической ветки.",
      "Не смешивай детали из других веток, если пользователь явно не связывает темы.",
      triggerLine,
    ]
      .filter(Boolean)
      .join("\n");
  }

  formatTopicLabel(topic) {
    if (!topic) {
      return null;
    }

    const words = String(topic)
      .toLowerCase()
      .split(/[\s_-]+/u)
      .filter(Boolean)
      .slice(0, 2);

    return words.length > 0 ? words.join(" ") : null;
  }

  nextAutoBranchName(topic) {
    this.state.branchCounter += 1;
    const safeTopic = this.normalizeBranchName(topic || "topic")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}_-]/gu, "")
      .slice(0, 40);
    return `auto-${this.state.branchCounter}-${safeTopic || "topic"}`;
  }
}
