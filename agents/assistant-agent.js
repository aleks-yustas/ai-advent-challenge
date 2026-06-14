export class AssistantAgent {
  constructor({ config, systemPrompt, history, llm }) {
    this.config = config;
    this.systemPrompt = systemPrompt;
    this.history = history;
    this.llm = llm;
  }

  async chat(prompt) {
    this.history.addUser(prompt);
    await this.history.save();

    const messages = this.buildContext();
    const answer = await this.llm.generate(messages);

    this.history.addAssistant(answer);
    await this.history.save();

    return answer;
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
