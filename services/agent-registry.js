import { resolve } from "node:path";
import { extractRole, loadSystemPrompt } from "./prompt-loader.js";
import { JsonStore } from "./json-store.js";

export class AgentRegistry {
  constructor({ agents, activeAgentPath, storage = {} }) {
    this.agentConfigs = agents || [];
    this.activeAgentStore = new JsonStore({
      filePath: activeAgentPath,
      defaultValue: {
        activeAgentId: this.agentConfigs[0]?.id || null,
      },
      format: storage.format,
      pretty: storage.pretty,
    });
    this.agents = [];
    this.activeAgentId = this.agentConfigs[0]?.id || null;
  }

  async load() {
    this.agents = await Promise.all(
      this.agentConfigs.map(async (agent) => {
        const promptFile = resolve(agent.promptFile);
        const systemPrompt = await loadSystemPrompt(promptFile);
        return {
          id: agent.id,
          name: agent.name,
          promptFile,
          systemPrompt,
          role: extractRole(systemPrompt),
        };
      }),
    );

    const state = await this.activeAgentStore.load({
      warningLabel: "Активный агент",
      normalize: (value) => {
        return {
          activeAgentId:
            typeof value?.activeAgentId === "string"
              ? value.activeAgentId
              : this.agents[0]?.id || null,
        };
      },
    });

    this.activeAgentId = this.findAgent(state.activeAgentId)
      ? state.activeAgentId
      : this.agents[0]?.id || null;

    if (this.activeAgentId !== state.activeAgentId) {
      await this.saveActiveAgent();
    }
  }

  getAgents() {
    return [...this.agents];
  }

  findAgent(agentId) {
    return this.agents.find((agent) => agent.id === agentId) || null;
  }

  getActiveAgent() {
    return this.findAgent(this.activeAgentId) || this.agents[0] || null;
  }

  async setActiveAgent(agentId) {
    const agent = this.findAgent(agentId);

    if (!agent) {
      throw new Error(`Агент не найден: ${agentId}`);
    }

    this.activeAgentId = agent.id;
    await this.saveActiveAgent();
    return agent;
  }

  async saveActiveAgent() {
    await this.activeAgentStore.save({
      activeAgentId: this.activeAgentId,
    });
  }
}
