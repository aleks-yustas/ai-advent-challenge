import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const STRATEGIES = new Set(["full", "sliding", "facts", "branching"]);

export class ContextStrategyService {
  constructor({ statePath, config, llm }) {
    this.statePath = statePath;
    this.config = config;
    this.llm = llm;
    this.state = this.createDefaultState();
  }

  createDefaultState() {
    return {
      strategy: this.config.defaultStrategy,
      facts: {},
      activeBranch: null,
      autoBranching: false,
      branchCounter: 0,
      branches: {},
      conversationHistory: [],
      topicTransitions: [],
    };
  }

  async load() {
    try {
      const rawState = await readFile(this.statePath, "utf8");
      const state = JSON.parse(rawState);
      const branches =
        state.branches && typeof state.branches === "object"
          ? Object.fromEntries(
              Object.entries(state.branches).map(([name, branch]) => {
                return [name, this.normalizeBranchState(name, branch)];
              }),
            )
          : {};

      this.state = {
        strategy: STRATEGIES.has(state.strategy)
          ? state.strategy
          : this.config.defaultStrategy,
        facts:
          state.facts && typeof state.facts === "object" ? state.facts : {},
        activeBranch: state.activeBranch || null,
        autoBranching: Boolean(state.autoBranching),
        branchCounter: Number(state.branchCounter) || 0,
        branches,
        conversationHistory: Array.isArray(state.conversationHistory)
          ? state.conversationHistory
          : [],
        topicTransitions: Array.isArray(state.topicTransitions)
          ? state.topicTransitions
          : [],
      };
    } catch (error) {
      if (error.code !== "ENOENT") {
        console.warn(`Стратегии контекста не загружены: ${error.message}`);
      }

      await this.save();
    }
  }

  normalizeBranchState(name, branch) {
    const topic = branch?.topic || name;

    return {
      name,
      parent: branch?.parent || null,
      children: Array.isArray(branch?.children) ? branch.children : [],
      topic,
      summary:
        typeof branch?.summary === "string" && branch.summary.trim()
          ? branch.summary.trim()
          : this.formatTopicLabel(topic) || "общий диалог",
      keywords: this.sanitizeKeywords(branch?.keywords),
      systemPrompt:
        typeof branch?.systemPrompt === "string" && branch.systemPrompt.trim()
          ? branch.systemPrompt
          : this.createBranchSystemPrompt({
              topic,
              summary: branch?.summary || "",
              keywords: this.sanitizeKeywords(branch?.keywords),
              trigger: branch?.trigger || "",
            }),
      createdAt: branch?.createdAt || new Date().toISOString(),
      updatedAt: branch?.updatedAt || new Date().toISOString(),
      lastActive:
        branch?.lastActive || branch?.updatedAt || new Date().toISOString(),
      messages: Array.isArray(branch?.messages) ? branch.messages : [],
      trigger: branch?.trigger || "",
      returnCount: Number(branch?.returnCount) || 0,
    };
  }

  async save() {
    await mkdir(dirname(this.statePath), { recursive: true });
    await writeFile(
      this.statePath,
      `${JSON.stringify(this.state, null, 2)}\n`,
      "utf8",
    );
  }

  async routeUserMessage(content, defaultMessages) {
    if (!this.isBranching() || !this.isAutoBranching()) {
      return {
        action: "inactive",
        branch: this.getActiveBranch()?.name || null,
        topic: this.getCurrentTopicLabel(),
      };
    }

    if (!this.getActiveBranch()) {
      const initialDecision = await this.decideBranchRoute(content);
      const createdBranch = await this.createBranchFromDecision({
        decision: initialDecision,
        content,
        defaultMessages,
      });

      this.recordTopicTransition(null, createdBranch.name, "initial_branch", 1);

      return {
        action: "create",
        branch: createdBranch.name,
        parent: createdBranch.parent,
        topic: this.formatTopicLabel(createdBranch.topic),
      };
    }

    const decision = await this.decideBranchRoute(content);
    return this.applyRouteDecision(decision, content, defaultMessages);
  }

  async decideBranchRoute(content) {
    try {
      const routerMessages = this.buildRouterMessages(content);
      const result = await this.llm.generate(routerMessages);
      const decision = this.parseRouterDecision(result.text);

      if (decision) {
        return decision;
      }
    } catch (error) {
      console.warn(`LLM router fallback: ${error.message}`);
    }

    return this.buildFallbackDecision(content);
  }

  buildRouterMessages(content) {
    const activeBranch = this.getActiveBranch();
    const branches = this.getBranchesForRouting();
    const recentConversation = this.state.conversationHistory
      .slice(-this.config.branchingRouter.recentConversationMessages)
      .map((entry) => {
        return {
          role: entry.role,
          branch: entry.branch || null,
          content: this.truncate(entry.content, 240),
        };
      });

    const payload = {
      activeBranch: activeBranch
        ? {
            name: activeBranch.name,
            topic: activeBranch.topic,
            summary: activeBranch.summary,
            lastMessages: this.serializeMessages(
              activeBranch.messages,
              this.config.branchingRouter.activeBranchMessages,
            ),
          }
        : null,
      candidateBranches: branches,
      recentConversation,
      newUserMessage: content,
      rules: {
        preferKeepByDefault: true,
        minMessagesBeforeCreate:
          this.config.branchingRouter.minMessagesBeforeCreate,
        createOnlyForDistinctTopicShift: true,
        switchWhenUserClearlyReturnsToExistingTopic: true,
      },
    };

    return [
      {
        role: "system",
        content: [
          "Ты роутер тематических веток диалога.",
          "Твоя задача: решить, оставаться ли в текущей ветке, переключиться на существующую ветку или создать новую.",
          "Нельзя создавать новую ветку из-за каждого уточнения, подзадачи или переформулировки внутри той же темы.",
          "По умолчанию выбирай keep.",
          "Выбирай switch, если новое сообщение явно возвращает пользователя к одной из уже существующих тем.",
          "Выбирай create только если пользователь действительно начал новый устойчивый сюжет разговора, который не покрыт текущей веткой и не совпадает с уже существующей.",
          "Новая ветка должна быть крупной темой, а не атомарным вопросом.",
          "Ответь только JSON без пояснений.",
          'Формат JSON: {"action":"keep|switch|create","targetBranch":"имя-ветки-или-null","topic":"краткая тема 2-4 слова","summary":"1-2 предложения о теме ветки","keywords":["слово1","слово2"],"confidence":0.0,"reason":"краткая причина"}',
        ].join("\n"),
      },
      {
        role: "user",
        content: JSON.stringify(payload, null, 2),
      },
    ];
  }

  parseRouterDecision(text) {
    const match = String(text).match(/\{[\s\S]*\}/);

    if (!match) {
      return null;
    }

    try {
      const parsed = JSON.parse(match[0]);
      const action = ["keep", "switch", "create"].includes(parsed.action)
        ? parsed.action
        : "keep";

      return {
        action,
        targetBranch:
          typeof parsed.targetBranch === "string" && parsed.targetBranch.trim()
            ? parsed.targetBranch.trim()
            : null,
        topic: this.normalizeTopic(parsed.topic),
        summary: this.normalizeSummary(parsed.summary, parsed.topic),
        keywords: this.sanitizeKeywords(parsed.keywords),
        confidence: this.normalizeConfidence(parsed.confidence),
        reason:
          typeof parsed.reason === "string" && parsed.reason.trim()
            ? parsed.reason.trim()
            : "router_decision",
      };
    } catch (error) {
      return null;
    }
  }

  buildFallbackDecision(content) {
    const activeBranch = this.getActiveBranch();
    const keywords = this.extractTopicKeywords(content);
    const bestMatch = this.findClosestBranch(keywords);

    if (
      bestMatch &&
      activeBranch &&
      bestMatch.name !== activeBranch.name &&
      bestMatch.score >= this.config.branchingRouter.switchConfidenceThreshold
    ) {
      return {
        action: "switch",
        targetBranch: bestMatch.name,
        topic: bestMatch.topic,
        summary: bestMatch.summary,
        keywords,
        confidence: bestMatch.score,
        reason: "fallback_switch",
      };
    }

    return {
      action: "keep",
      targetBranch: activeBranch?.name || null,
      topic: activeBranch?.topic || this.buildFallbackTopic(content),
      summary: activeBranch?.summary || this.normalizeSummary(content, content),
      keywords,
      confidence: 0.4,
      reason: "fallback_keep",
    };
  }

  async applyRouteDecision(decision, content, defaultMessages) {
    const activeBranch = this.getActiveBranch();
    const branchMessageCount = activeBranch?.messages.length || 0;
    const switchThreshold =
      this.config.branchingRouter.switchConfidenceThreshold;
    const createThreshold =
      this.config.branchingRouter.createConfidenceThreshold;

    if (
      decision.action === "switch" &&
      decision.targetBranch &&
      decision.targetBranch !== this.state.activeBranch &&
      this.state.branches[decision.targetBranch] &&
      decision.confidence >= switchThreshold
    ) {
      const previousBranch = this.state.activeBranch;
      const branch = this.state.branches[decision.targetBranch];
      this.state.activeBranch = branch.name;
      branch.updatedAt = new Date().toISOString();
      branch.lastActive = branch.updatedAt;
      branch.returnCount = (branch.returnCount || 0) + 1;
      this.updateBranchMetadata(branch, decision, content);
      this.recordTopicTransition(
        previousBranch,
        branch.name,
        decision.reason || "switch",
        decision.confidence,
      );
      await this.save();

      return {
        action: "switch",
        branch: branch.name,
        topic: this.formatTopicLabel(branch.topic),
        score: decision.confidence,
      };
    }

    if (
      decision.action === "create" &&
      decision.confidence >= createThreshold &&
      branchMessageCount >= this.config.branchingRouter.minMessagesBeforeCreate
    ) {
      const branch = await this.createBranchFromDecision({
        decision,
        content,
        defaultMessages,
      });
      this.recordTopicTransition(
        activeBranch?.name || null,
        branch.name,
        decision.reason || "create",
        decision.confidence,
      );

      return {
        action: "create",
        branch: branch.name,
        parent: branch.parent,
        topic: this.formatTopicLabel(branch.topic),
      };
    }

    if (activeBranch) {
      this.updateBranchMetadata(activeBranch, decision, content);
      await this.save();
    }

    return {
      action: "keep",
      branch: this.state.activeBranch,
      topic: this.getCurrentTopicLabel(),
    };
  }

  async createBranchFromDecision({ decision, content, defaultMessages }) {
    const parent = this.state.activeBranch;
    const parentBranch = this.getActiveBranch();
    const sourceMessages = parentBranch
      ? parentBranch.messages
      : defaultMessages;
    const topic = this.normalizeTopic(
      decision.topic || this.buildFallbackTopic(content),
    );
    const summary = this.normalizeSummary(decision.summary, content);
    const keywords = this.mergeKeywords(
      this.sanitizeKeywords(decision.keywords),
      this.extractTopicKeywords(content),
    );
    const branchName = this.nextAutoBranchName(topic);
    const now = new Date().toISOString();

    this.state.branches[branchName] = {
      name: branchName,
      parent,
      children: [],
      topic,
      summary,
      keywords,
      systemPrompt: this.createBranchSystemPrompt({
        topic,
        summary,
        keywords,
        trigger: content,
      }),
      createdAt: now,
      updatedAt: now,
      lastActive: now,
      messages: [...sourceMessages],
      trigger: content,
      returnCount: 0,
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

  updateBranchMetadata(branch, decision, content) {
    const now = new Date().toISOString();
    const nextKeywords = this.mergeKeywords(
      branch.keywords || [],
      decision.keywords?.length
        ? decision.keywords
        : this.extractTopicKeywords(content),
    );

    branch.keywords = nextKeywords;
    branch.topic = this.normalizeTopic(
      decision.topic || branch.topic || content,
    );
    branch.summary = this.normalizeSummary(
      decision.summary || branch.summary || content,
      branch.topic,
    );
    branch.systemPrompt = this.createBranchSystemPrompt({
      topic: branch.topic,
      summary: branch.summary,
      keywords: branch.keywords,
      trigger: branch.trigger || content,
    });
    branch.updatedAt = now;
    branch.lastActive = now;
  }

  recordTopicTransition(fromBranch, toBranch, reason, confidence) {
    this.state.topicTransitions.push({
      fromBranch: fromBranch || null,
      toBranch: toBranch || null,
      reason,
      confidence,
      timestamp: new Date().toISOString(),
    });

    if (this.state.topicTransitions.length > 50) {
      this.state.topicTransitions.shift();
    }
  }

  getBranchesForRouting() {
    return Object.values(this.state.branches)
      .sort((left, right) => {
        return (
          new Date(right.lastActive).getTime() -
          new Date(left.lastActive).getTime()
        );
      })
      .slice(0, this.config.branchingRouter.candidateBranches)
      .map((branch) => {
        return {
          name: branch.name,
          topic: branch.topic,
          summary: branch.summary,
          keywords: branch.keywords || [],
          lastMessages: this.serializeMessages(
            branch.messages,
            this.config.branchingRouter.branchPreviewMessages,
          ),
          lastActive: branch.lastActive,
          active: branch.name === this.state.activeBranch,
        };
      });
  }

  serializeMessages(messages, limit) {
    return messages.slice(-limit).map((message) => {
      return {
        role: message.role,
        content: this.truncate(message.content, 220),
      };
    });
  }

  truncate(text, maxLength) {
    const value = String(text || "").trim();

    if (value.length <= maxLength) {
      return value;
    }

    return `${value.slice(0, maxLength - 1)}...`;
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
    branch.lastActive = branch.updatedAt;
    this.addToConversationHistory({
      role,
      content,
      branch: branch.name,
    });
    await this.save();
  }

  addToConversationHistory(entry) {
    this.state.conversationHistory.push({
      role: entry.role,
      branch: entry.branch || null,
      content: this.truncate(entry.content, 500),
      timestamp: new Date().toISOString(),
    });

    if (
      this.state.conversationHistory.length >
      this.config.branchingRouter.historyLimit
    ) {
      this.state.conversationHistory.shift();
    }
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

  getBranches() {
    return Object.values(this.state.branches).map((branch) => {
      return {
        name: branch.name,
        parent: branch.parent || null,
        topic: branch.topic || branch.name,
        summary: branch.summary || "",
        hasSystemPrompt: Boolean(branch.systemPrompt),
        children: branch.children?.length || 0,
        messages: branch.messages.length,
        active: branch.name === this.state.activeBranch,
        updatedAt: branch.updatedAt,
        returnCount: branch.returnCount || 0,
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
        summary: branch.summary || "",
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
      autoBranchSimilarity:
        this.config.branchingRouter.switchConfidenceThreshold,
      conversationLength: this.state.conversationHistory.length,
      recentTransitions: this.state.topicTransitions.slice(-5),
    };
  }

  async reset() {
    this.state = this.createDefaultState();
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
      "пожалуйста",
      "можно",
      "будет",
      "еще",
      "вот",
      "необходимо",
      "требуется",
      "следует",
      "должен",
      "является",
      "находится",
      "имеет",
      "обеспечить",
      "реализовать",
      "настроить",
      "развернуть",
      "использовать",
      "применить",
      "сделать",
      "выполнить",
      "провести",
      "организовать",
    ]);

    const words =
      String(content)
        .toLowerCase()
        .match(/[\p{L}\p{N}_-]{4,}/gu) || [];
    const weightedWords = new Map();

    for (const word of words) {
      if (stopWords.has(word)) {
        continue;
      }

      weightedWords.set(word, (weightedWords.get(word) || 0) + 1);
    }

    return [...weightedWords.entries()]
      .sort((left, right) => right[1] - left[1])
      .slice(0, 8)
      .map(([word]) => word);
  }

  similarity(left, right) {
    if (!left || !right || left.length === 0 || right.length === 0) {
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

  createBranchSystemPrompt({ topic, summary, keywords, trigger }) {
    const topicLabel = this.formatTopicLabel(topic) || "general";
    const keywordLine =
      keywords.length > 0 ? keywords.slice(0, 8).join(", ") : topicLabel;
    const triggerLine = trigger ? `Стартовый запрос ветки: ${trigger}` : null;

    return [
      `Текущая тема диалога: ${topicLabel}.`,
      `Краткое описание ветки: ${summary || topicLabel}.`,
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

  normalizeBranchName(name) {
    return String(name).trim().replace(/\s+/g, "-");
  }

  normalizeTopic(topic) {
    const value = String(topic || "").trim();

    if (!value) {
      return "Общая тема";
    }

    return value.replace(/\s+/g, " ").slice(0, 80);
  }

  normalizeSummary(summary, fallback) {
    const value = String(summary || "").trim();

    if (value) {
      return value.replace(/\s+/g, " ").slice(0, 280);
    }

    return this.truncate(fallback, 180);
  }

  normalizeConfidence(value) {
    const numeric = Number(value);

    if (!Number.isFinite(numeric)) {
      return 0;
    }

    return Math.max(0, Math.min(1, numeric));
  }

  sanitizeKeywords(keywords) {
    if (!Array.isArray(keywords)) {
      return [];
    }

    return keywords
      .map((keyword) =>
        String(keyword || "")
          .trim()
          .toLowerCase(),
      )
      .filter(Boolean)
      .slice(0, 10);
  }

  buildFallbackTopic(content) {
    const keywords = this.extractTopicKeywords(content).slice(0, 3);

    if (keywords.length === 0) {
      return "Общая тема";
    }

    return keywords.join(" ");
  }

  findClosestBranch(keywords) {
    let best = null;

    for (const branch of Object.values(this.state.branches)) {
      const score = Math.max(
        this.similarity(keywords, branch.keywords || []),
        this.similarity(
          keywords,
          this.extractTopicKeywords(branch.topic || ""),
        ),
      );

      if (!best || score > best.score) {
        best = {
          name: branch.name,
          topic: branch.topic,
          summary: branch.summary,
          score,
        };
      }
    }

    return best;
  }
}
