export class AssistantAgent {
  constructor({
    config,
    systemPrompt,
    history,
    llm,
    tokenAccounting,
    fileContext,
  }) {
    this.config = config;
    this.systemPrompt = systemPrompt;
    this.history = history;
    this.llm = llm;
    this.tokenAccounting = tokenAccounting;
    this.fileContext = fileContext;
  }

  async chat(prompt) {
    const historyBeforeRequest = this.history.getMessages();
    this.history.addUser(prompt);
    await this.history.save();

    const messages = this.buildContext();
    const preflight = this.tokenAccounting.inspectRequest({
      prompt,
      systemPrompt: this.systemPrompt,
      historyMessages: historyBeforeRequest,
      fileContextMessage: this.fileContext.getContextMessage(),
      messages,
    });

    try {
      const result = await this.llm.generate(messages);

      this.history.addAssistant(result.text);
      await this.history.save();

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
    const messages = [
      {
        role: "system",
        content: this.systemPrompt,
      },
    ];

    if (fileContextMessage) {
      messages.push(fileContextMessage);
    }

    messages.push(...this.history.getMessages());

    return messages;
  }
}
