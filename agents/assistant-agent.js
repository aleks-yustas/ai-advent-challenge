export class AssistantAgent {
  constructor({
    config,
    llm,
    tokenAccounting,
    memory,
    contextAssembler,
    agentRegistry,
  }) {
    this.config = config;
    this.llm = llm;
    this.tokenAccounting = tokenAccounting;
    this.memory = memory;
    this.contextAssembler = contextAssembler;
    this.agentRegistry = agentRegistry;
    this.history = contextAssembler.history;
  }

  async chat(prompt) {
    this.history.addUser(prompt);
    await this.history.save();

    if (this.memory) {
      try {
        await this.memory.updateFromUserMessage({
          userPrompt: prompt,
        });
      } catch (memoryError) {
        console.warn(`Память не обновлена до запроса: ${memoryError.message}`);
      }
    }

    const context = this.contextAssembler.assemble();
    const preflight = this.tokenAccounting.inspectRequest({
      prompt,
      systemPrompt: context.systemPrompt,
      historyMessages: context.historyMessages,
      fileContextMessage: context.fileContextMessage,
      memoryContextMessage: context.memoryContextMessage,
      messages: context.messages,
      parts: context.parts,
    });

    try {
      const activeAgent = this.agentRegistry.getActiveAgent();
      const result = await this.llm.request({
        messages: context.messages,
        prompt,
        operation: "chat",
        preflight,
        agent: activeAgent,
        requestParts: context.parts,
      });

      this.history.addAssistant(result.text, {
        agentId: activeAgent.id,
        agentName: activeAgent.name,
      });
      await this.history.save();

      if (this.memory) {
        try {
          await this.memory.updateFromExchange({
            userPrompt: prompt,
            assistantResponse: result.text,
          });
        } catch (memoryError) {
          console.warn(`Память не обновлена: ${memoryError.message}`);
        }
      }

      return {
        answer: result.text,
        preflight: result.preflight || preflight,
        usage: result.usage,
        accountingRecord: result.accountingRecord,
      };
    } catch (error) {
      throw error;
    }
  }
}
