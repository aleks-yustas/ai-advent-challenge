import Database from "better-sqlite3";
import { resolve } from "node:path";

const OLLAMA_URL = process.env.OLLAMA_URL || "http://127.0.0.1:11434";
const EMBED_MODEL = process.env.RAG_EMBED_MODEL || "nomic-embed-text";
const DB_PATH = process.env.RAG_DB_PATH || "/Users/ustinov/projects/rag-indexer/data/index.db";
const TOP_K = parseInt(process.env.RAG_TOP_K || "5");
const STRATEGY = process.env.RAG_STRATEGY || "elements";

function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function cosineSimilarity(a, b) {
  // nomic-embed-text возвращает нормализованные векторы — dot product = cosine
  return dot(a, b);
}

export class RagService {
  constructor({ dbPath = DB_PATH, topK = TOP_K, strategy = STRATEGY } = {}) {
    this.dbPath = resolve(dbPath);
    this.topK = topK;
    this.strategy = strategy;
    this.db = null;
    this.index = []; // [{chunk_id, title, section, chunk_type, source, text, embedding}]
    this.enabled = false;
  }

  async initialize() {
    try {
      this.db = new Database(this.dbPath, { readonly: true });

      // Проверка доступности Ollama
      await this._checkOllama();

      // Загружаем все чанки с эмбеддингами в память
      const rows = this.db.prepare(
        "SELECT chunk_id, title, section, chunk_type, source, text, embedding FROM chunks WHERE strategy = ? AND embedding IS NOT NULL"
      ).all(this.strategy);

      this.index = rows.map((r) => ({
        ...r,
        embedding: JSON.parse(r.embedding),
      }));

      this.enabled = true;
      return { ok: true, chunks: this.index.length };
    } catch (err) {
      this.enabled = false;
      return { ok: false, error: err.message };
    }
  }

  async _checkOllama() {
    const res = await fetch(`${OLLAMA_URL}/api/tags`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
  }

  async _embed(text) {
    const res = await fetch(`${OLLAMA_URL}/api/embed`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: EMBED_MODEL, input: text }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`Ollama embed error: ${res.status}`);
    const data = await res.json();
    return data.embeddings?.[0];
  }

  async search(query, topK = this.topK) {
    if (!this.enabled || !this.index.length) return [];

    const qVec = await this._embed(query);
    if (!qVec) return [];

    const scored = this.index.map((chunk) => ({
      ...chunk,
      score: cosineSimilarity(qVec, chunk.embedding),
    }));

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topK).map(({ embedding, ...rest }) => rest);
  }

  buildContext(chunks) {
    if (!chunks.length) return "";
    const parts = chunks.map((c, i) => {
      const header = [
        `[${i + 1}] ${c.title}`,
        c.section ? `Раздел: ${c.section}` : null,
        c.chunk_type !== "text" ? `Тип: ${c.chunk_type}` : null,
        `Релевантность: ${(c.score * 100).toFixed(1)}%`,
      ]
        .filter(Boolean)
        .join(" | ");
      return `${header}\n${c.text}`;
    });
    return parts.join("\n\n---\n\n");
  }

  isEnabled() { return this.enabled; }

  close() {
    this.db?.close();
  }
}
