import OpenAI from "openai";

export class LlmService {
  constructor({ apiKey, baseURL, model }) {
    if (!apiKey) {
      throw new Error(
        "API key is missing. Set PROXYAPI_KEY or OPENAI_API_KEY in .env.",
      );
    }

    this.model = model;
    this.client = new OpenAI({
      apiKey,
      baseURL,
    });
  }

  async generate(messages) {
    const response = await this.client.responses.create({
      model: this.model,
      input: messages,
    });

    return {
      text: response.output_text || "",
      usage: response.usage || null,
    };
  }
}
