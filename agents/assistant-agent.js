export class AssistantAgent {
  constructor({
    config,
    systemPrompt,
    history,
    llm,
    tokenAccounting,
    fileContext,
    compression,
    contextStrategy,
  }) {
    this.config = config;
    this.systemPrompt = systemPrompt;
    this.history = history;
    this.llm = llm;
    this.tokenAccounting = tokenAccounting;
    this.fileContext = fileContext;
    this.compression = compression;
    this.contextStrategy = contextStrategy;
  }

  async chat(prompt) {
    await this.contextStrategy.updateFactsFromUser(prompt);
    const branchRoute = await this.contextStrategy.routeUserMessage(
      prompt,
      this.history.getMessages(),
    );

    if (this.contextStrategy.isBranching()) {
      await this.contextStrategy.addMessage("user", prompt);
    } else {
      this.history.addUser(prompt);
      await this.history.save();
    }

    if (this.contextStrategy.usesCompression()) {
      await this.compression.ensureCompressed(this.history.getMessages());
    }

    const messages = this.buildContext();
    const fullHistoryMessages = this.contextStrategy.getActiveMessages(
      this.history.getMessages(),
    );
    const effectiveSystemPrompt = this.getEffectiveSystemPrompt();
    const contextHistoryMessages =
      this.getContextHistoryMessages(fullHistoryMessages);
    const contextHistoryBeforeRequest = contextHistoryMessages.slice(0, -1);
    const preflight = this.tokenAccounting.inspectRequest({
      prompt,
      systemPrompt: effectiveSystemPrompt,
      historyMessages: contextHistoryBeforeRequest,
      rawHistoryMessages: fullHistoryMessages,
      fileContextMessage: this.fileContext.getContextMessage(),
      messages,
    });

    try {
      const result = await this.llm.generate(messages);

      if (this.contextStrategy.isBranching()) {
        await this.contextStrategy.addMessage("assistant", result.text);
      } else {
        this.history.addAssistant(result.text);
        await this.history.save();
      }

      await this.tokenAccounting.recordSuccess({
        model: this.config.model,
        prompt,
        responseText: result.text,
        usage: result.usage,
        preflight,
      });

      return {
        answer: result.text,
        preflight,
        usage: result.usage,
        branchRoute,
      };
    } catch (error) {
      await this.tokenAccounting.recordFailure({
        model: this.config.model,
        prompt,
        preflight,
        error,
      });

      throw error;
    }
  }

  buildContext() {
    const fileContextMessage = this.fileContext.getContextMessage();
    const activeMessages = this.contextStrategy.getActiveMessages(
      this.history.getMessages(),
    );
    const messages = [
      {
        role: "system",
        content: this.getEffectiveSystemPrompt(),
      },
    ];

    if (fileContextMessage) {
      messages.push(fileContextMessage);
    }

    messages.push(...this.getContextHistoryMessages(activeMessages));

    return messages;
  }

  getEffectiveSystemPrompt() {
    return this.contextStrategy.getActiveSystemPrompt(this.systemPrompt);
  }

  getContextHistoryMessages(messages) {
    if (this.contextStrategy.usesCompression()) {
      return this.compression.getContextMessages(messages);
    }

    return this.contextStrategy.getContextMessages(messages);
  }
}
