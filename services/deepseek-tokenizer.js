import { readFileSync } from "node:fs";

const BYTE_ENCODER = createByteToUnicodeMap();

function createByteToUnicodeMap() {
  const bytes = [];
  const chars = [];

  for (let i = 33; i <= 126; i += 1) {
    bytes.push(i);
  }
  for (let i = 161; i <= 172; i += 1) {
    bytes.push(i);
  }
  for (let i = 174; i <= 255; i += 1) {
    bytes.push(i);
  }

  for (const value of bytes) {
    chars.push(String.fromCodePoint(value));
  }

  let extra = 0;
  for (let i = 0; i < 256; i += 1) {
    if (!bytes.includes(i)) {
      bytes.push(i);
      chars.push(String.fromCodePoint(256 + extra));
      extra += 1;
    }
  }

  const map = new Map();
  for (let i = 0; i < bytes.length; i += 1) {
    map.set(bytes[i], chars[i]);
  }

  return map;
}

function toByteLevel(text) {
  const bytes = Buffer.from(text, "utf8");
  let result = "";

  for (const value of bytes) {
    result += BYTE_ENCODER.get(value);
  }

  return result;
}

export class DeepSeekTokenizer {
  constructor(tokenizerPath) {
    const raw = readFileSync(tokenizerPath, "utf8");
    const data = JSON.parse(raw);

    this.vocab = new Map(Object.entries(data.model?.vocab || {}));
    this.mergeRanks = new Map();
    this.cache = new Map();
    this.specialTokens = new Map();

    for (const token of data.added_tokens || []) {
      this.specialTokens.set(token.content, token.id);
    }

    for (let index = 0; index < (data.model?.merges || []).length; index += 1) {
      const merge = data.model.merges[index];
      this.mergeRanks.set(merge, index);
    }

    this.numberRegex = /\p{N}{1,3}/gu;
    this.cjkRegex = /[一-龥぀-ゟ゠-ヿ]+/gu;
    this.mainRegex =
      /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~][A-Za-z]+|[^\r\n\p{L}\p{P}\p{S}]?[\p{L}\p{M}]+| ?[\p{P}\p{S}]+[\r\n]*|\s*[\r\n]+|\s+(?!\S)|\s+/gu;

    this.sortedSpecialTokens = [...this.specialTokens.keys()].sort(
      (left, right) => right.length - left.length,
    );
  }

  encode(text) {
    const parts = this.splitSpecialTokens(String(text || ""));
    const tokens = [];

    for (const part of parts) {
      if (part.special) {
        tokens.push(part.value);
        continue;
      }

      const pretokenized = this.pretokenize(part.value);
      for (const token of pretokenized) {
        const bpeTokens = this.applyBpe(token);
        for (const bpeToken of bpeTokens) {
          tokens.push(bpeToken);
        }
      }
    }

    return tokens;
  }

  count(text) {
    return this.encode(text).length;
  }

  countMessage(message) {
    return this.count(this.renderSingleMessage(message));
  }

  countMessages(messages, { addGenerationPrompt = false } = {}) {
    return this.count(
      this.renderChat(messages, {
        addGenerationPrompt,
      }),
    );
  }

  renderSingleMessage(message) {
    const content = String(message?.content || "");

    switch (message?.role) {
      case "system":
        return content;
      case "user":
        return `<｜User｜>${content}`;
      case "assistant":
        return `<｜Assistant｜>${content}<｜end▁of▁sentence｜>`;
      case "tool":
        return `<｜tool▁output▁begin｜>${content}<｜tool▁output▁end｜>`;
      default:
        return content;
    }
  }

  renderChat(messages, { addGenerationPrompt = false } = {}) {
    const allMessages = Array.isArray(messages) ? messages : [];
    const systemPrompt = allMessages
      .filter((message) => message.role === "system")
      .map((message) => String(message.content || ""))
      .join("\n\n");

    let rendered = `<｜begin▁of▁sentence｜>${systemPrompt}`;

    for (const message of allMessages) {
      if (message.role === "system") {
        continue;
      }

      rendered += this.renderSingleMessage(message);
    }

    if (addGenerationPrompt) {
      rendered += "<｜Assistant｜>";
    }

    return rendered;
  }

  splitSpecialTokens(text) {
    const parts = [];
    let index = 0;

    while (index < text.length) {
      let matched = null;

      for (const token of this.sortedSpecialTokens) {
        if (text.startsWith(token, index)) {
          matched = token;
          break;
        }
      }

      if (matched) {
        parts.push({ special: true, value: matched });
        index += matched.length;
        continue;
      }

      let nextIndex = text.length;
      for (const token of this.sortedSpecialTokens) {
        const found = text.indexOf(token, index);
        if (found !== -1 && found < nextIndex) {
          nextIndex = found;
        }
      }

      parts.push({
        special: false,
        value: text.slice(index, nextIndex),
      });
      index = nextIndex;
    }

    return parts.filter((part) => part.value.length > 0);
  }

  pretokenize(text) {
    let segments = [text];
    segments = this.applyIsolatedSplit(segments, this.numberRegex);
    segments = this.applyIsolatedSplit(segments, this.cjkRegex);
    segments = this.applyIsolatedSplit(segments, this.mainRegex);

    return segments
      .map((segment) => toByteLevel(segment))
      .filter((segment) => segment.length > 0);
  }

  applyIsolatedSplit(segments, regex) {
    const result = [];

    for (const segment of segments) {
      regex.lastIndex = 0;
      let lastIndex = 0;

      for (const match of segment.matchAll(regex)) {
        const start = match.index ?? 0;
        const value = match[0];

        if (start > lastIndex) {
          result.push(segment.slice(lastIndex, start));
        }

        result.push(value);
        lastIndex = start + value.length;
      }

      if (lastIndex < segment.length) {
        result.push(segment.slice(lastIndex));
      }
    }

    return result.filter((segment) => segment.length > 0);
  }

  applyBpe(token) {
    if (this.cache.has(token)) {
      return this.cache.get(token);
    }

    if (this.vocab.has(token) || this.specialTokens.has(token)) {
      const result = [token];
      this.cache.set(token, result);
      return result;
    }

    let word = [...token];

    while (word.length > 1) {
      let bestRank = Number.POSITIVE_INFINITY;
      let bestIndex = -1;

      for (let index = 0; index < word.length - 1; index += 1) {
        const pair = `${word[index]} ${word[index + 1]}`;
        const rank = this.mergeRanks.get(pair);

        if (rank !== undefined && rank < bestRank) {
          bestRank = rank;
          bestIndex = index;
        }
      }

      if (bestIndex === -1) {
        break;
      }

      const merged = [];
      for (let index = 0; index < word.length; index += 1) {
        if (index === bestIndex) {
          merged.push(word[index] + word[index + 1]);
          index += 1;
        } else {
          merged.push(word[index]);
        }
      }

      word = merged;
    }

    this.cache.set(token, word);
    return word;
  }
}
