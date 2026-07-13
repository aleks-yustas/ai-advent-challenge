import Database from "better-sqlite3";
import { resolve } from "node:path";

const OLLAMA_URL = process.env.OLLAMA_URL || "http://127.0.0.1:11434";
const RERANKER_URL = process.env.RERANKER_URL || "http://127.0.0.1:5001";
const EMBED_MODEL = process.env.RAG_EMBED_MODEL || "nomic-embed-text";
const DB_PATH =
  process.env.RAG_DB_PATH ||
  "/Users/ustinov/projects/rag-indexer/data/index.db";
const STRATEGY = process.env.RAG_STRATEGY || "elements";

// Параметры двухэтапной схемы retrieve → rerank → top-K
const RETRIEVE_TOP_N = parseInt(process.env.RAG_RETRIEVE_TOP_N || "20"); // широкий охват
const FINAL_TOP_K = parseInt(process.env.RAG_FINAL_TOP_K || "5"); // в LLM
const SIM_THRESHOLD = parseFloat(process.env.RAG_SIM_THRESHOLD || "0.60"); // для nomic-embed-text
const BGE_BLEND_ALPHA = parseFloat(process.env.RAG_BGE_BLEND_ALPHA || "0.15");

// Режимы пайплайна
// baseline      — только retrieve
// rewrite_only  — retrieve + query rewrite
// filter        — retrieve + rewrite + similarity-фильтр
// rerank        — retrieve + rewrite + bge-reranker
// full          — retrieve + rewrite + фильтр + bge-reranker
export const PIPELINE_MODES = [
  "baseline",
  "rewrite_only",
  "filter",
  "rerank",
  "full",
];

function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export class RagService {
  constructor({
    dbPath = DB_PATH,
    strategy = STRATEGY,
    retrieveN = RETRIEVE_TOP_N,
    finalK = FINAL_TOP_K,
    threshold = SIM_THRESHOLD,
  } = {}) {
    this.dbPath = resolve(dbPath);
    this.strategy = strategy;
    this.retrieveN = retrieveN;
    this.finalK = finalK;
    this.threshold = threshold;

    // Активные флаги
    this.active = false;
    this.pipelineMode = "filter"; // текущий режим по итогам eval
    this.queryRewriteEnabled = false;
    this.rerankEnabled = false;
    this.rerankMode = "bge"; // "bge" | "heuristic"
    this.bgeAvailable = false;

    this.db = null;
    this.index = [];
    this.enabled = false;
  }

  // ── Инициализация ────────────────────────────────────────────────────────────

  async initialize() {
    try {
      this.db = new Database(this.dbPath, { readonly: true });
      await this._checkOllama();

      const rows = this.db
        .prepare(
          "SELECT chunk_id, title, section, chunk_type, source, text, embedding FROM chunks WHERE strategy = ? AND embedding IS NOT NULL",
        )
        .all(this.strategy);

      this.index = rows.map((r) => ({
        ...r,
        embedding: JSON.parse(r.embedding),
      }));
      this.enabled = true;

      // Проверяем BGE-сервис (не критично если недоступен)
      this.bgeAvailable = await this._checkBge();

      return {
        ok: true,
        chunks: this.index.length,
        bgeAvailable: this.bgeAvailable,
      };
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

  async _checkBge() {
    try {
      const res = await fetch(`${RERANKER_URL}/health`, {
        signal: AbortSignal.timeout(3000),
      });
      if (!res.ok) return false;
      const data = await res.json();
      return data.ok === true;
    } catch {
      return false;
    }
  }

  // ── Эмбеддинг запроса ────────────────────────────────────────────────────────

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

  // ── Query Rewriting ───────────────────────────────────────────────────────────

  async rewriteQuery(query, llm) {
    if (!llm) return query;
    try {
      const result = await llm.request({
        messages: [
          {
            role: "system",
            content:
              "Перепиши запрос для поиска по технической документации Infinet Wireless. " +
              "Сохрани смысл запроса, уточни ключевые термины. Добавляй синонимы только если они точно относятся к теме. " +
              "Не раздувай запрос лишними стандартами и аббревиатурами — это ухудшает поиск. " +
              "Верни только переписанный запрос, без пояснений.",
          },
          { role: "user", content: query },
        ],
        prompt: query,
        operation: "rag-query-rewrite",
      });
      return result.text.trim() || query;
    } catch {
      return query;
    }
  }

  // ── Векторный поиск (retrieve) ────────────────────────────────────────────────

  async _retrieve(query, n) {
    const qVec = await this._embed(query);
    if (!qVec) return [];

    const scored = this.index.map((chunk) => ({
      ...chunk,
      cosineScore: dot(qVec, chunk.embedding),
      score: dot(qVec, chunk.embedding),
    }));

    scored.sort((a, b) => b.cosineScore - a.cosineScore);
    return scored.slice(0, n).map(({ embedding, ...rest }) => rest);
  }

  // ── Similarity-фильтр ─────────────────────────────────────────────────────────

  filterByThreshold(chunks) {
    const filtered = chunks.filter((c) => c.cosineScore >= this.threshold);
    return filtered.length ? filtered : chunks; // fallback на raw если всё отсеклось
  }

  // ── BGE Cross-encoder reranker ────────────────────────────────────────────────

  async rerankWithBge(chunks, query) {
    if (!chunks.length) return { chunks: [], latencyMs: 0, fallback: true };
    if (this.rerankMode === "heuristic") {
      return {
        chunks: this._rerankHeuristic(chunks, query),
        latencyMs: 0,
        fallback: true,
      };
    }
    if (!this.bgeAvailable) {
      return {
        chunks: this._rerankHeuristic(chunks, query),
        latencyMs: 0,
        fallback: true,
      };
    }
    try {
      const t0 = Date.now();
      const res = await fetch(`${RERANKER_URL}/rerank`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query,
          texts: chunks.map((c) => c.text.slice(0, 512)),
          normalize: true,
        }),
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) throw new Error(`BGE reranker HTTP ${res.status}`);
      const { scores } = await res.json();
      const latencyMs = Date.now() - t0;

      const baselineTop1 = chunks[0] || null;
      const reranked = chunks.map((c, i) => {
        const bgeScore = scores[i] ?? 0;
        const cosineScore = c.cosineScore ?? 0;
        const hybridScore =
          BGE_BLEND_ALPHA * bgeScore + (1 - BGE_BLEND_ALPHA) * cosineScore;
        return {
          ...c,
          bgeScore,
          hybridScore,
          score: hybridScore,
        };
      });
      reranked.sort((a, b) => b.hybridScore - a.hybridScore);

      // Safe hybrid: keep the strongest cosine leader first so BGE can refine
      // the tail of the ranking without damaging the best lexical/semantic hit.
      const stabilized = baselineTop1
        ? [
            baselineTop1,
            ...reranked.filter(
              (chunk) => chunk.chunk_id !== baselineTop1.chunk_id,
            ),
          ]
        : reranked;
      return { chunks: stabilized, latencyMs };
    } catch (err) {
      // Fallback на эвристику
      return {
        chunks: this._rerankHeuristic(chunks, query),
        latencyMs: 0,
        fallback: true,
      };
    }
  }

  // ── Heuristic reranker (запасной) ────────────────────────────────────────────

  _rerankHeuristic(chunks, query) {
    const terms = query
      .toLowerCase()
      .split(/\W+/)
      .filter((w) => w.length >= 3);
    return chunks
      .map((c) => {
        const lower = (
          c.text +
          " " +
          (c.section || "") +
          " " +
          (c.title || "")
        ).toLowerCase();
        const kw = terms.length
          ? terms.filter((t) => lower.includes(t)).length / terms.length
          : 0;
        const typeBoost =
          { code: 0.04, warning: 0.03, note: 0.02, figure: -0.02 }[
            c.chunk_type
          ] ?? 0;
        return {
          ...c,
          kwScore: kw,
          score: 0.65 * c.cosineScore + 0.25 * kw + 0.1 * typeBoost,
        };
      })
      .sort((a, b) => b.score - a.score);
  }

  // ── Основной пайплайн ─────────────────────────────────────────────────────────

  async searchFull(
    query,
    {
      mode = this.pipelineMode,
      llm = null,
      finalK = this.finalK,
      enableRewrite = null,
      enableRerank = null,
    } = {},
  ) {
    if (!this.enabled || !this.index.length) {
      return {
        mode,
        query,
        rewrittenQuery: query,
        candidates: [],
        result: [],
        stats: {},
      };
    }

    const rewriteEnabled =
      enableRewrite === null ? this.queryRewriteEnabled : enableRewrite;
    const rerankEnabled =
      enableRerank === null ? this.rerankEnabled : enableRerank;

    const useRewrite = mode !== "baseline" && rewriteEnabled;
    const useFilter = mode === "filter" || mode === "full";
    const useReranker = (mode === "rerank" || mode === "full") && rerankEnabled;

    const t0 = Date.now();

    // 1. Query rewriting
    const rewrittenQuery =
      useRewrite && llm ? await this.rewriteQuery(query, llm) : query;
    const tRewrite = Date.now() - t0;

    // 2. Retrieve top-N
    const tR0 = Date.now();
    const candidates = await this._retrieve(rewrittenQuery, this.retrieveN);
    const tRetrieve = Date.now() - tR0;

    // 3. Similarity-фильтр
    let pool = useFilter ? this.filterByThreshold(candidates) : candidates;
    const filteredOut = candidates.length - pool.length;

    // 4. Reranker
    let bgeLatency = 0;
    let bgeUsed = false;
    if (useReranker) {
      const {
        chunks: reranked,
        latencyMs,
        fallback,
      } = await this.rerankWithBge(pool, query);
      pool = reranked;
      bgeLatency = latencyMs;
      bgeUsed = !fallback;
    }

    const finalPool = pool.length ? pool : candidates;
    const result = finalPool.slice(0, finalK);

    return {
      mode,
      query,
      rewrittenQuery,
      candidates, // все top-N после retrieve
      result, // финальный top-K
      stats: {
        retrieveN: candidates.length,
        filteredOut,
        finalK: result.length,
        bgeUsed,
        latency: {
          rewriteMs: useRewrite ? tRewrite : 0,
          retrieveMs: tRetrieve,
          bgeMs: bgeLatency,
          totalMs: Date.now() - t0,
        },
      },
    };
  }

  // ── Упрощённый поиск для обычного чата ───────────────────────────────────────

  async search(query, llm = null) {
    const { result } = await this.searchFull(query, { llm });
    return result;
  }

  // ── Форматирование контекста для LLM ─────────────────────────────────────────

  buildContext(chunks) {
    if (!chunks.length) return "";
    return chunks
      .map((c, i) => {
        const header = [
          `[${i + 1}] ${c.title}`,
          c.section ? `Раздел: ${c.section}` : null,
          c.chunk_type !== "text" ? `Тип: ${c.chunk_type}` : null,
          `Score: ${(c.score * 100).toFixed(1)}%`,
        ]
          .filter(Boolean)
          .join(" | ");
        return `${header}\n${c.text}`;
      })
      .join("\n\n---\n\n");
  }

  // ── Citations (Day 24) ────────────────────────────────────────────────────────

  _citationSystemPrompt(chunks, lowConfidence) {
    if (lowConfidence) {
      return (
        "Ты помощник по технической документации Infinet Wireless.\n" +
        "В предоставленном контексте нет достаточно релевантной информации.\n" +
        'Верни JSON: {"answer": "Недостаточно информации в базе знаний. Уточните вопрос.", "sources": [], "quotes": []}\n' +
        "Никакого текста кроме JSON."
      );
    }
    const seen = new Set();
    const docs = chunks.filter((c) => {
      if (seen.has(c.title)) return false;
      seen.add(c.title);
      return true;
    });
    const sourceList = docs.map((c, i) => `[${i + 1}] "${c.title}"`).join("\n");
    return (
      "Ты помощник по технической документации Infinet Wireless.\n\n" +
      "Доступные источники:\n" +
      sourceList +
      "\n\nЗадача: ответить на вопрос пользователя, используя только предоставленный контекст.\n\n" +
      "Правила:\n" +
      "1. Всегда формируй ответ из контекста — даже если информация частичная или косвенная.\n" +
      "2. Укажи sources — названия документов из которых взята информация (из списка выше).\n" +
      "3. Укажи quotes — 1-3 дословных фрагмента из контекста подтверждающих ответ.\n" +
      "4. Верни ТОЛЬКО валидный JSON без лишнего текста:\n" +
      '{"answer": "...", "sources": ["название документа"], "quotes": ["..."]}'
    );
  }

  async searchWithCitations(query, llm, { finalK = this.finalK } = {}) {
    if (!this.enabled || !this.index.length)
      return { ok: false, error: "RAG не инициализирован" };

    const { result, candidates, stats } = await this.searchFull(query, {
      llm,
      finalK,
    });
    const maxCosine = candidates[0]?.cosineScore ?? 0;
    const lowConfidence = maxCosine < this.threshold;
    const chunks = result;
    const context = this.buildContext(chunks);
    const systemPrompt = this._citationSystemPrompt(chunks, lowConfidence);

    let raw_response = "";
    try {
      const r = await llm.request({
        messages: [
          {
            role: "system",
            content:
              systemPrompt + (lowConfidence ? "" : `\n\nКонтекст:\n${context}`),
          },
          { role: "user", content: query },
        ],
        prompt: query,
        operation: "rag-cite",
      });
      raw_response = r.text.trim();
    } catch (err) {
      return { ok: false, error: err.message };
    }

    let parsed;
    try {
      const jsonStr = raw_response
        .replace(/^```json\s*/i, "")
        .replace(/```\s*$/, "")
        .trim();
      parsed = JSON.parse(jsonStr);
    } catch {
      return {
        ok: true,
        lowConfidence,
        chunks,
        stats,
        answer: raw_response,
        sources: [],
        quotes: [],
        parseError: true,
      };
    }

    const titleToSource = new Map(chunks.map((c) => [c.title, c.source]));
    const sources = (parsed.sources ?? []).map((t) => ({
      title: typeof t === "string" ? t : t.title,
      path: titleToSource.get(typeof t === "string" ? t : t.title) ?? null,
    }));
    const allDocSources = chunks.reduce((acc, c) => {
      if (!acc.find((d) => d.title === c.title))
        acc.push({ title: c.title, path: c.source });
      return acc;
    }, []);

    return {
      ok: true,
      lowConfidence,
      chunks,
      stats,
      answer: parsed.answer ?? "",
      sources,
      allDocSources,
      quotes: parsed.quotes ?? [],
    };
  }

  isEnabled() {
    return this.enabled;
  }

  close() {
    this.db?.close();
  }
}
