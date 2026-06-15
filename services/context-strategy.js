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
      conversationHistory: [], // Новая: история всего диалога
      topicTransitions: [], // Новая: история переходов между темами
    };
    this.messageBuffer = []; // Буфер для анализа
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
        conversationHistory: state.conversationHistory || [],
        topicTransitions: state.topicTransitions || [],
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

  // ОСНОВНОЙ МЕТОД С НОВОЙ ЛОГИКОЙ
  async routeUserMessage(content, defaultMessages) {
    if (!this.isBranching() || !this.isAutoBranching()) {
      return {
        action: "inactive",
        branch: this.getActiveBranch()?.name || null,
        topic: this.getCurrentTopicLabel(),
      };
    }

    // Добавляем сообщение в историю диалога
    this.addToConversationHistory(content);

    const keywords = this.extractTopicKeywords(content);
    const broadTopics = this.extractBroadTopic(content);

    // Анализируем весь диалог для определения реальной темы
    const dialogAnalysis = this.analyzeFullDialogContext();

    // Проверяем, не является ли текущее сообщение возвратом к предыдущей теме
    const returnToTopic = this.detectTopicReturn(content, dialogAnalysis);

    if (returnToTopic) {
      // Возвращаемся к предыдущей ветке
      const targetBranch = this.state.branches[returnToTopic.branchName];
      if (targetBranch) {
        // Обновляем активную ветку
        this.state.activeBranch = returnToTopic.branchName;

        // Записываем переход
        this.recordTopicTransition(
          returnToTopic.branchName,
          returnToTopic.reason,
          returnToTopic.confidence
        );

        // Обогащаем ветку новыми ключевыми словами
        targetBranch.keywords = this.mergeKeywords(targetBranch.keywords, keywords);
        targetBranch.updatedAt = new Date().toISOString();
        targetBranch.returnCount = (targetBranch.returnCount || 0) + 1;

        await this.save();

        return {
          action: "return",
          branch: targetBranch.name,
          topic: this.formatTopicLabel(targetBranch.topic),
          previousTopic: this.getCurrentTopicLabel(),
          confidence: returnToTopic.confidence,
        };
      }
    }

    // Анализируем стабильность темы на основе всего диалога
    const isTopicStable = this.isTopicStableGlobally();
    const shouldCreateNewBranch = this.shouldCreateBranchGlobal(keywords, broadTopics);

    // Поиск наиболее подходящей существующей ветки
    const bestMatch = this.findBestBranchGlobal(keywords, broadTopics);

    // Если есть хорошее совпадение и тема стабильна
    if (bestMatch && bestMatch.score >= this.config.autoBranchSimilarity) {
      // Если это не текущая ветка, переключаемся
      if (bestMatch.branch.name !== this.state.activeBranch) {
        // Проверяем, не было ли это временным отвлечением
        const wasDistraction = this.wasTemporaryDistraction(bestMatch.branch.name);

        if (!wasDistraction) {
          this.state.activeBranch = bestMatch.branch.name;
          this.recordTopicTransition(bestMatch.branch.name, "similarity_match", bestMatch.score);

          // Обновляем ветку
          bestMatch.branch.keywords = this.mergeKeywords(bestMatch.branch.keywords, keywords);
          bestMatch.branch.lastActive = new Date().toISOString();
          bestMatch.branch.updatedAt = new Date().toISOString();

          await this.save();

          return {
            action: "switch",
            branch: bestMatch.branch.name,
            topic: this.formatTopicLabel(bestMatch.branch.topic),
            score: bestMatch.score,
          };
        }
      }

      // Остаемся в текущей ветке, просто обновляем её
      const currentBranch = this.getActiveBranch();
      if (currentBranch) {
        currentBranch.keywords = this.mergeKeywords(currentBranch.keywords, keywords);
        currentBranch.updatedAt = new Date().toISOString();
        await this.save();
      }

      return {
        action: "keep",
        branch: this.state.activeBranch,
        topic: this.getCurrentTopicLabel(),
      };
    }

    // Проверяем, нужно ли создать новую ветку
    if (shouldCreateNewBranch && !this.isTemporaryTopic(keywords, broadTopics)) {
      const branch = await this.createAutoBranchWithContext(
        content,
        defaultMessages,
        keywords,
        broadTopics,
        dialogAnalysis
      );

      this.recordTopicTransition(branch.name, "new_topic", 1.0);

      return {
        action: "create",
        branch: branch.name,
        parent: branch.parent,
        topic: this.formatTopicLabel(branch.topic),
      };
    }

    // Если ничего не изменилось, остаемся в текущей ветке
    return {
      action: "keep",
      branch: this.state.activeBranch,
      topic: this.getCurrentTopicLabel(),
    };
  }

  // НОВЫЕ МЕТОДЫ ДЛЯ АНАЛИЗА ВСЕГО ДИАЛОГА

  addToConversationHistory(content) {
    this.state.conversationHistory.push({
      content: content.substring(0, 500), // Ограничиваем длину
      timestamp: new Date().toISOString(),
      branch: this.state.activeBranch,
      keywords: this.extractTopicKeywords(content),
      broadTopics: this.extractBroadTopic(content),
    });

    // Храним последние 20 сообщений для анализа
    if (this.state.conversationHistory.length > 20) {
      this.state.conversationHistory.shift();
    }
  }

  analyzeFullDialogContext() {
    if (this.state.conversationHistory.length === 0) {
      return { mainTopics: [], topicFrequency: {}, recentTrend: null };
    }

    // Анализируем частоту тем во всем диалоге
    const topicFrequency = new Map();
    const branchFrequency = new Map();

    for (const entry of this.state.conversationHistory) {
      // Считаем широкие темы
      for (const topic of entry.broadTopics) {
        topicFrequency.set(topic, (topicFrequency.get(topic) || 0) + 1);
      }

      // Считаем ветки
      if (entry.branch) {
        branchFrequency.set(entry.branch, (branchFrequency.get(entry.branch) || 0) + 1);
      }
    }

    // Определяем основные темы диалога
    const mainTopics = Array.from(topicFrequency.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([topic]) => topic);

    // Определяем тренд последних сообщений
    const recentEntries = this.state.conversationHistory.slice(-5);
    const recentTopics = new Map();
    for (const entry of recentEntries) {
      for (const topic of entry.broadTopics) {
        recentTopics.set(topic, (recentTopics.get(topic) || 0) + 1);
      }
    }

    const recentTrend = recentTopics.size > 0
      ? Array.from(recentTopics.entries()).sort((a, b) => b[1] - a[1])[0][0]
      : null;

    return {
      mainTopics,
      topicFrequency: Object.fromEntries(topicFrequency),
      branchFrequency: Object.fromEntries(branchFrequency),
      recentTrend,
      totalMessages: this.state.conversationHistory.length,
    };
  }

  detectTopicReturn(content, dialogAnalysis) {
    const currentKeywords = this.extractTopicKeywords(content);
    const currentBroadTopics = this.extractBroadTopic(content);

    // Если текущая тема очень общая или пустая - не возвращаемся
    if (currentBroadTopics.length === 0 && currentKeywords.length < 2) {
      return null;
    }

    // Анализируем историю веток
    const branchScores = new Map();

    for (const [branchName, branch] of Object.entries(this.state.branches)) {
      // Пропускаем текущую ветку
      if (branchName === this.state.activeBranch) continue;

      let score = 0;

      // Проверяем схожесть с ключевыми словами ветки
      const keywordSimilarity = this.similarity(currentKeywords, branch.keywords || []);
      score += keywordSimilarity * 0.4;

      // Проверяем схожесть с широкими темами ветки
      const branchBroadTopics = branch.broadTopics || this.extractBroadTopic(branch.topic || branch.name);
      const broadSimilarity = this.similarity(currentBroadTopics, branchBroadTopics);
      score += broadSimilarity * 0.3;

      // Учитываем, как давно использовалась ветка (свежие ветки имеют приоритет)
      const lastActive = branch.lastActive || branch.updatedAt || branch.createdAt;
      if (lastActive) {
        const daysSinceActive = (Date.now() - new Date(lastActive).getTime()) / (1000 * 60 * 60 * 24);
        const recencyBonus = Math.max(0, 0.3 * (1 - daysSinceActive / 7)); // Затухание за неделю
        score += recencyBonus;
      }

      // Учитываем частоту использования ветки в истории
      const usageCount = dialogAnalysis.branchFrequency[branchName] || 0;
      const usageBonus = Math.min(0.2, usageCount * 0.05);
      score += usageBonus;

      branchScores.set(branchName, score);
    }

    // Находим лучшую кандидатуру
    let bestMatch = null;
    let bestScore = 0;

    for (const [branchName, score] of branchScores) {
      if (score > bestScore && score >= 0.5) { // Порог для возврата
        bestScore = score;
        bestMatch = branchName;
      }
    }

    if (bestMatch) {
      return {
        branchName: bestMatch,
        confidence: bestScore,
        reason: "topic_return_detected"
      };
    }

    return null;
  }

  isTopicStableGlobally() {
    if (this.state.conversationHistory.length < 3) return true;

    // Анализируем последние 5 сообщений
    const recentMessages = this.state.conversationHistory.slice(-5);
    const topics = [];

    for (const msg of recentMessages) {
      if (msg.broadTopics && msg.broadTopics.length > 0) {
        topics.push(msg.broadTopics[0]); // Берем основную тему
      }
    }

    if (topics.length < 2) return true;

    // Проверяем, сколько уникальных тем в последних сообщениях
    const uniqueTopics = new Set(topics);

    // Если тема меняется каждое сообщение - она нестабильна
    return uniqueTopics.size <= 2;
  }

  shouldCreateBranchGlobal(keywords, broadTopics) {
    // Минимальные требования для новой ветки
    if (keywords.length < 3 && broadTopics.length === 0) return false;

    // Проверяем, не является ли это просто уточнением текущей ветки
    const currentBranch = this.getActiveBranch();
    if (currentBranch) {
      const similarityToCurrent = this.similarity(
        keywords,
        currentBranch.keywords || []
      );

      // Если похоже на текущую ветку больше чем на 30% - не создаем новую
      if (similarityToCurrent >= 0.3) return false;
    }

    // Анализируем историю - если тема уже была, не создаем новую ветку
    for (const [branchName, branch] of Object.entries(this.state.branches)) {
      const branchBroadTopics = branch.broadTopics || this.extractBroadTopic(branch.topic);
      const topicOverlap = this.similarity(broadTopics, branchBroadTopics);

      if (topicOverlap >= 0.6) {
        return false; // Тема уже существует
      }
    }

    // Проверяем, не является ли это временным отвлечением
    if (this.isTemporaryTopic(keywords, broadTopics)) {
      return false;
    }

    return true;
  }

  isTemporaryTopic(keywords, broadTopics) {
    // Временные темы (например, неработающий кондиционер) имеют признаки:
    // 1. Мало ключевых слов
    // 2. Нет широких категорий
    // 3. Не связаны с основными темами диалога

    if (keywords.length < 2 && broadTopics.length === 0) return true;

    // Проверяем связь с основными темами диалога
    const mainTopics = this.getMainDialogTopics();

    if (mainTopics.length > 0 && broadTopics.length > 0) {
      const isRelated = broadTopics.some(topic =>
        mainTopics.some(main => this.similarity([topic], [main]) > 0.3)
      );

      // Если тема не связана с основными - возможно временная
      if (!isRelated) return true;
    }

    return false;
  }

  getMainDialogTopics() {
    const topicFrequency = new Map();

    for (const entry of this.state.conversationHistory) {
      for (const topic of entry.broadTopics) {
        topicFrequency.set(topic, (topicFrequency.get(topic) || 0) + 1);
      }
    }

    return Array.from(topicFrequency.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([topic]) => topic);
  }

  wasTemporaryDistraction(branchName) {
    // Проверяем, не было ли переключение на эту ветку временным отвлечением
    const transitions = this.state.topicTransitions.filter(
      t => t.toBranch === branchName
    );

    if (transitions.length === 0) return false;

    const lastTransition = transitions[transitions.length - 1];

    // Если переключение было недавно и быстро вернулись - считаем отвлечением
    if (lastTransition) {
      const timeSinceTransition = Date.now() - new Date(lastTransition.timestamp).getTime();
      const returnToPrevious = this.state.topicTransitions.some(
        t => t.fromBranch === branchName &&
             t.timestamp > lastTransition.timestamp &&
             (Date.now() - new Date(t.timestamp).getTime()) < 5 * 60 * 1000 // 5 минут
      );

      return timeSinceTransition < 10 * 60 * 1000 && returnToPrevious; // 10 минут
    }

    return false;
  }

  findBestBranchGlobal(keywords, broadTopics) {
    let best = null;

    for (const branch of Object.values(this.state.branches)) {
      let score = 0;

      // Сравнение по ключевым словам
      const keywordScore = this.similarity(keywords, branch.keywords || []);
      score += keywordScore * 0.5;

      // Сравнение по широким темам
      const branchBroadTopics = branch.broadTopics || this.extractBroadTopic(branch.topic || branch.name);
      const broadScore = this.similarity(broadTopics, branchBroadTopics);
      score += broadScore * 0.3;

      // Бонус за недавнюю активность
      if (branch.lastActive) {
        const hoursSinceActive = (Date.now() - new Date(branch.lastActive).getTime()) / (1000 * 60 * 60);
        if (hoursSinceActive < 1) {
          score += 0.2; // Бонус за активность в последний час
        }
      }

      if (!best || score > best.score) {
        best = {
          branch,
          score,
        };
      }
    }

    return best;
  }

  recordTopicTransition(toBranch, reason, confidence) {
    this.state.topicTransitions.push({
      fromBranch: this.state.activeBranch,
      toBranch: toBranch,
      reason: reason,
      confidence: confidence,
      timestamp: new Date().toISOString(),
    });

    // Храним последние 50 переходов
    if (this.state.topicTransitions.length > 50) {
      this.state.topicTransitions.shift();
    }
  }

  async createAutoBranchWithContext(content, fallbackMessages, keywords, broadTopics, dialogAnalysis) {
    const parent = this.state.activeBranch;
    const parentBranch = this.getActiveBranch();
    const sourceMessages = parentBranch
      ? parentBranch.messages
      : fallbackMessages;

    // Генерируем более осмысленное имя для ветки
    let topic = this.makeTopic(keywords);
    if (broadTopics.length > 0) {
      topic = `${broadTopics[0]}-${topic}`;
    }

    const branchName = this.nextAutoBranchName(topic);

    this.state.branches[branchName] = {
      name: branchName,
      parent,
      children: [],
      topic,
      keywords,
      broadTopics: broadTopics.length > 0 ? broadTopics : null,
      isParent: broadTopics.length > 1 || (broadTopics.length > 0 && keywords.length < 3),
      trustScore: 0,
      returnCount: 0,
      lastActive: new Date().toISOString(),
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

  // ВСПОМОГАТЕЛЬНЫЕ МЕТОДЫ (оставляем без изменений)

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
    const dialogAnalysis = this.analyzeFullDialogContext();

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
      bufferSize: this.messageBuffer?.length || 0,
      autoBranchSimilarity: this.config.autoBranchSimilarity,
      conversationLength: this.state.conversationHistory.length,
      mainTopics: dialogAnalysis.mainTopics,
      recentTrend: dialogAnalysis.recentTrend,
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
      conversationHistory: [],
      topicTransitions: [],
    };
    this.messageBuffer = [];
    await this.save();
  }

  // ОСТАЛЬНЫЕ МЕТОДЫ (extractFacts, extractTopicKeywords, similarity, mergeKeywords,
  // makeTopic, createBranchSystemPrompt, formatTopicLabel, nextAutoBranchName,
  // normalizeBranchName, ensureActiveAutoBranch, extractBroadTopic,
  // findParentBranch, refineBranchContext, isTopicStable, shouldCreateBranch)
  // ОСТАЮТСЯ ТАКИМИ ЖЕ, КАК В ПРЕДЫДУЩЕЙ ВЕРСИИ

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
      "это", "как", "что", "для", "или", "про", "при", "без",
      "надо", "нужно", "хочу", "давай", "сделай", "расскажи",
      "поясни", "пожалуйста", "можно", "будет", "еще", "вот",
      "нужно", "необходимо", "требуется", "следует", "должен",
      "будет", "является", "находится", "имеет", "обеспечить",
      "реализовать", "настроить", "развернуть", "использовать",
      "применить", "сделать", "выполнить", "провести", "организовать"
    ]);

    let text = String(content).toLowerCase();

    text = text.replace(/\b(необходимо|требуется|должен|следует|нужно)\s+/g, '');
    text = text.replace(/\b(обеспечить|реализовать|настроить|развернуть|использовать)\s+/g, '');
    text = text.replace(/\b(пожалуйста|будьте добры|можно|давайте)\s+/g, '');

    const words = text.match(/[\p{L}\p{N}_-]{5,}/gu) || [];

    const weightedWords = new Map();

    for (const word of words) {
      if (stopWords.has(word)) continue;

      let weight = 1;
      if (word.match(/(prometheus|grafana|мониторинг|метрика|alert|nginx|docker|k8s|kubernetes)/i)) {
        weight = 3;
      } else if (word.match(/(мониторинг|развертывание|настройка|конфигурация)/i)) {
        weight = 2;
      }

      weightedWords.set(word, (weightedWords.get(word) || 0) + weight);
    }

    return [...weightedWords.entries()]
      .sort((a, b) => b[1] - a[1])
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

  extractBroadTopic(content) {
    const text = String(content).toLowerCase();
    const broadTopics = [];

    const broadPatterns = {
      monitoring: /мониторинг|monitoring|prometheus|grafana|alert/i,
      deployment: /развертывани|депло|deploy|установк|install/i,
      configuration: /настройк|конфигурац|config|parameter/i,
      security: /безопасн|security|auth|authentication/i,
      database: /база данных|database|postgres|mysql|redis/i,
      networking: /сеть|network|nginx|traefik|load balancer/i,
      performance: /производител|performance|optimization/i,
      logging: /логировани|log|logging|elastic/i,
      maintenance: /обслуживан|maintenance|repair|fix/i,
      climate: /кондиционер|climate|ac|cooling|temperature/i,
    };

    for (const [topic, pattern] of Object.entries(broadPatterns)) {
      if (pattern.test(text)) {
        broadTopics.push(topic);
      }
    }

    return broadTopics;
  }

  findParentBranch(broadTopics) {
    if (!broadTopics || broadTopics.length === 0) return null;

    let best = null;

    for (const branch of Object.values(this.state.branches)) {
      if (branch.isParent || (branch.parent === null && branch.children?.length > 0)) {
        const branchTopics = branch.broadTopics || this.extractBroadTopic(branch.topic || branch.name);
        const score = this.similarity(broadTopics, branchTopics);

        if ((!best || score > best.score) && score >= 0.5) {
          best = {
            branch,
            score,
          };
        }
      }
    }

    return best;
  }

  async refineBranchContext(branch, keywords) {
    if (!branch || !keywords || keywords.length === 0) return;

    branch.keywords = this.mergeKeywords(branch.keywords || [], keywords);
    branch.broadTopics = branch.broadTopics || [];

    const currentTopics = this.extractBroadTopic(branch.topic || branch.name);
    for (const topic of currentTopics) {
      if (!branch.broadTopics.includes(topic)) {
        branch.broadTopics.push(topic);
      }
    }

    branch.updatedAt = new Date().toISOString();
    await this.save();
  }

  isTopicStable() {
    if (!this.messageBuffer || this.messageBuffer.length < 2) return false;

    const lastKeywords = this.messageBuffer[this.messageBuffer.length - 1].keywords;
    const prevKeywords = this.messageBuffer[this.messageBuffer.length - 2].keywords;

    const similarity = this.similarity(lastKeywords, prevKeywords);
    return similarity >= 0.3;
  }

  shouldCreateBranch(currentKeywords) {
    if (!this.messageBuffer || this.messageBuffer.length < 3) return false;
    if (currentKeywords.length < 3) return false;

    const currentBranch = this.getActiveBranch();
    if (!currentBranch) return true;

    const avgSimilarity = this.messageBuffer.reduce((sum, msg) => {
      return sum + this.similarity(msg.keywords, currentBranch.keywords || []);
    }, 0) / this.messageBuffer.length;

    const threshold = this.config.autoBranchSimilarity * 0.8;
    return avgSimilarity < threshold;
  }
}
