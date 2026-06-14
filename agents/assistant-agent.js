export class AssistantAgent {
  constructor({ config, systemPrompt, history, llm, tokenAccounting }) {
    this.config = config;
    this.systemPrompt = systemPrompt;
    this.history = history;
    this.llm = llm;
    this.tokenAccounting = tokenAccounting;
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
    return [
      {
        role: "system",
        content: this.systemPrompt,
      },
      ...this.history.getMessages(),
    ];
  }
}
