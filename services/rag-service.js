import Database from "better-sqlite3";
import { resolve } from "node:path";

const OLLAMA_URL = process.env.OLLAMA_URL || "http://127.0.0.1:11434";
const EMBED_MODEL = process.env.RAG_EMBED_MODEL || "nomic-embed-text";
const DB_PATH = process.env.RAG_DB_PATH || "/Users/ustinov/projects/rag-indexer/data/index.db";
const TOP_K = parseInt(process.env.RAG_TOP_K || "10");
const STRATEGY = process.env.RAG_STRATEGY || "elements";

// Увеличиваем topK до 10 чтобы фильтр/реранкер имели из чего выбирать

function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function cosineSimilarity(a, b) {
  // nomic-embed-text возвращает нормализованные векторы — dot product = cosine
  return dot(a, b);
}

// Токены запроса: слова длиной ≥ 3, нижний регистр
function queryTokens(text) {
  return text
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length >= 3);
}

// Доля токенов запроса, встречающихся в тексте чанка
function keywordOverlap(queryTerms, chunkText) {
  if (!queryTerms.length) return 0;
  const lower = chunkText.toLowerCase();
  const hits = queryTerms.filter((t) => lower.includes(t)).length;
  return hits / queryTerms.length;
}

// Бонус за тип чанка: технические запросы лучше матчатся с code/warning/note
const TYPE_BOOST = { code: 0.04, warning: 0.03, note: 0.02, figure: -0.02, text: 0 };

export class RagService {
  constructor({ dbPath = DB_PATH, topK = TOP_K, strategy = STRATEGY } = {}) {
    this.dbPath = resolve(dbPath);
    this.topK = topK;
    this.strategy = strategy;
    this.db = null;
    this.index = [];
    this.enabled = false;
    this.active = false;

    // Параметры фильтрации и реранкинга
    this.threshold = parseFloat(process.env.RAG_THRESHOLD || "0.75");
    this.rerankEnabled = true;
    this.rerankMode = "heuristic"; // "heuristic" | "model"
    this.queryRewriteEnabled = true;

    // Веса для итоговой оценки реранкера
    this.weightCosine = 0.65;
    this.weightKeyword = 0.25;
    this.weightType = 0.10;
  }

  async initialize() {
    try {
      this.db = new Database(this.dbPath, { readonly: true });
      await this._checkOllama();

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

  // ── Переписывание запроса ────────────────────────────────────────────────────

  async rewriteQuery(query, llm) {
    if (!llm) return query;
    try {
      const result = await llm.request({
        messages: [
          {
            role: "system",
            content:
              "Ты помогаешь улучшить поисковый запрос по технической документации. " +
              "Перефразируй вопрос в 1-2 конкретных поисковых фразы, " +
              "добавив технические термины и синонимы. " +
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

  // ── Базовый поиск по косинусному сходству ───────────────────────────────────

  async _rawSearch(query, topK) {
    const qVec = await this._embed(query);
    if (!qVec) return [];

    const scored = this.index.map((chunk) => ({
      ...chunk,
      cosineScore: cosineSimilarity(qVec, chunk.embedding),
      score: cosineSimilarity(qVec, chunk.embedding),
    }));

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topK).map(({ embedding, ...rest }) => rest);
  }

  // ── Порог отсечения ──────────────────────────────────────────────────────────

  filterByThreshold(chunks, threshold = this.threshold) {
    return chunks.filter((c) => c.score >= threshold);
  }

  // ── Реранкинг: эвристика ────────────────────────────────────────────────────
  // Итоговая оценка = 65% cosine + 25% keyword overlap + 10% тип чанка

  rerank(chunks, query) {
    const terms = queryTokens(query);
    const maxType = Math.max(...Object.values(TYPE_BOOST).map(Math.abs)) || 1;

    const reranked = chunks.map((c) => {
      const kw = keywordOverlap(terms, c.text + " " + (c.section || "") + " " + (c.title || ""));
      const typeBoost = (TYPE_BOOST[c.chunk_type] ?? 0) / maxType; // нормируем к [-1..1]
      const finalScore =
        this.weightCosine * c.cosineScore +
        this.weightKeyword * kw +
        this.weightType * typeBoost;

      return {
        ...c,
        keywordScore: kw,
        typeBoost: TYPE_BOOST[c.chunk_type] ?? 0,
        score: finalScore,
      };
    });

    reranked.sort((a, b) => b.score - a.score);
    return reranked;
  }

  // ── Модельный реранкинг (LLM-as-reranker) ───────────────────────────────────
  // Для каждого чанка просим LLM оценить релевантность запросу (0–10).
  // Медленнее эвристики (N LLM-вызовов), но понимает смысл, а не только ключевые слова.

  async rerankWithModel(chunks, query, llm) {
    const SCORE_PROMPT =
      "Оцени релевантность фрагмента документации к вопросу.\n" +
      "Ответь ТОЛЬКО одним целым числом от 0 до 10.\n" +
      "0 — совсем не по теме, 10 — точный ответ на вопрос.\n" +
      "Никакого текста кроме числа.";

    const scored = await Promise.all(
      chunks.map(async (chunk) => {
        const excerpt = chunk.text.slice(0, 600);
        try {
          const result = await llm.request({
            messages: [
              { role: "system", content: SCORE_PROMPT },
              { role: "user", content: `Вопрос: ${query}\n\nФрагмент:\n${excerpt}` },
            ],
            prompt: query,
            operation: "rag-rerank-model",
          });
          const modelScore = parseInt(result.text.trim(), 10);
          const normalizedModel = isNaN(modelScore) ? 0 : modelScore / 10;
          // Итог: 50% модельная оценка + 50% cosine (для стабильности)
          const finalScore = 0.5 * normalizedModel + 0.5 * chunk.cosineScore;
          return { ...chunk, modelScore: normalizedModel, score: finalScore };
        } catch {
          return { ...chunk, modelScore: null, score: chunk.cosineScore };
        }
      })
    );

    scored.sort((a, b) => b.score - a.score);
    return scored;
  }

  // ── Полный пайплайн: raw → filter → rerank ──────────────────────────────────

  async searchFull(query, { topK = this.topK, llm = null } = {}) {
    if (!this.enabled || !this.index.length) {
      return { rewrittenQuery: query, raw: [], filtered: [], reranked: [] };
    }

    // 1. Query rewriting
    const rewrittenQuery =
      this.queryRewriteEnabled && llm
        ? await this.rewriteQuery(query, llm)
        : query;

    // 2. Поиск по переписанному запросу (берём больше для последующей фильтрации)
    const fetchK = Math.max(topK * 2, 15);
    const raw = await this._rawSearch(rewrittenQuery, fetchK);

    // 3. Фильтрация по порогу
    const filtered = this.filterByThreshold(raw, this.threshold);

    // 4. Реранкинг
    const rerankSource = filtered.length ? filtered : raw;
    let reranked;
    if (!this.rerankEnabled) {
      reranked = rerankSource.slice(0, topK);
    } else if (this.rerankMode === "model" && llm) {
      reranked = (await this.rerankWithModel(rerankSource, query, llm)).slice(0, topK);
    } else {
      // heuristic — использует оригинальный запрос для keyword overlap
      reranked = this.rerank(rerankSource, query).slice(0, topK);
    }

    return {
      rewrittenQuery,
      raw: raw.slice(0, topK),
      filtered: filtered.slice(0, topK),
      reranked,
    };
  }

  // ── Упрощённый поиск для обычного чата (только реранкинг, без LLM rewrite) ──

  async search(query, topK = this.topK) {
    const result = await this.searchFull(query, { topK });
    return result.reranked;
  }

  // ── Режим с цитатами (Day 24) ────────────────────────────────────────────────

  // Системный промпт для режима цитирования
  _citationSystemPrompt(chunks, lowConfidence) {
    if (lowConfidence) {
      return (
        "Ты помощник по технической документации Infinet Wireless.\n" +
        "В предоставленном контексте нет достаточно релевантной информации для ответа.\n" +
        "Ты ОБЯЗАН ответить в формате JSON:\n" +
        '{"answer": "Недостаточно информации в базе знаний. Уточните вопрос или обратитесь к разделу <раздел>.", "sources": [], "quotes": []}\n' +
        "Никакого текста кроме JSON."
      );
    }

    // Дедuplicate по документу (title), сохраняем порядок
    const seen = new Set();
    const docs = [];
    for (const c of chunks) {
      if (!seen.has(c.title)) { seen.add(c.title); docs.push(c); }
    }
    const sourceList = docs
      .map((c, i) => `[${i + 1}] "${c.title}"`)
      .join("\n");

    return (
      "Ты помощник по технической документации Infinet Wireless.\n\n" +
      "Доступные источники:\n" +
      sourceList +
      "\n\nПравила:\n" +
      "1. Отвечай ТОЛЬКО на основе предоставленного контекста.\n" +
      "2. Если контекст не содержит ответа — верни answer: 'Информация не найдена'.\n" +
      "3. Обязательно укажи sources — названия документов (только поле title) из которых взята информация.\n" +
      "4. Обязательно укажи quotes — дословные фрагменты из контекста, подтверждающие ответ (1-3 цитаты).\n" +
      "5. Верни ТОЛЬКО валидный JSON, без markdown-обёртки:\n" +
      '{"answer": "...", "sources": ["название документа 1", "название документа 2"], "quotes": ["..."]}'
    );
  }

  async searchWithCitations(query, llm, { topK = this.topK } = {}) {
    if (!this.enabled || !this.index.length) {
      return { ok: false, error: "RAG не инициализирован" };
    }

    // Поиск с полным пайплайном (rerank + rewrite)
    const { rewrittenQuery, raw, reranked } = await this.searchFull(query, { topK, llm });

    // Определяем уверенность: есть ли хоть один чанк выше порога по cosine
    const maxCosine = raw[0]?.cosineScore ?? 0;
    const lowConfidence = maxCosine < this.threshold;

    const chunks = reranked.length ? reranked : raw.slice(0, topK);
    const context = this.buildContext(chunks);
    const systemPrompt = this._citationSystemPrompt(chunks, lowConfidence);

    let raw_response = "";
    try {
      const result = await llm.request({
        messages: [
          { role: "system", content: systemPrompt + (lowConfidence ? "" : `\n\nКонтекст:\n${context}`) },
          { role: "user", content: query },
        ],
        prompt: query,
        operation: "rag-cite",
      });
      raw_response = result.text.trim();
    } catch (err) {
      return { ok: false, error: err.message };
    }

    // Парсим JSON из ответа
    let parsed;
    try {
      // Модель иногда оборачивает в ```json ... ```
      const jsonStr = raw_response.replace(/^```json\s*/i, "").replace(/```\s*$/, "").trim();
      parsed = JSON.parse(jsonStr);
    } catch {
      // Если не получилось распарсить — возвращаем raw как answer без источников
      return {
        ok: true,
        lowConfidence,
        rewrittenQuery,
        chunks,
        answer: raw_response,
        sources: [],
        quotes: [],
        parseError: true,
      };
    }

    // Сопоставляем title из ответа модели с source-путями из чанков
    const titleToSource = new Map();
    for (const c of chunks) {
      if (c.title && c.source && !titleToSource.has(c.title)) {
        titleToSource.set(c.title, c.source);
      }
    }

    const rawSources = parsed.sources ?? [];
    const sources = rawSources.map((title) => ({
      title: typeof title === "string" ? title : title.title,
      path: titleToSource.get(typeof title === "string" ? title : title.title) ?? null,
    }));

    // Для документов, на которые модель не сослалась, тоже строим список всех использованных
    const allDocSources = chunks
      .reduce((acc, c) => {
        if (!acc.find((d) => d.title === c.title)) {
          acc.push({ title: c.title, path: c.source });
        }
        return acc;
      }, []);

    return {
      ok: true,
      lowConfidence,
      rewrittenQuery,
      chunks,
      answer: parsed.answer ?? "",
      sources,          // источники на которые сослалась модель (title + path)
      allDocSources,    // все документы из которых взяты чанки
      quotes: parsed.quotes ?? [],
    };
  }

  buildContext(chunks) {
    if (!chunks.length) return "";
    const parts = chunks.map((c, i) => {
      const scores = [`cosine: ${(c.cosineScore ?? c.score * 100 / 100).toFixed ? (c.cosineScore * 100).toFixed(1) : "—"}%`];
      if (c.keywordScore !== undefined) scores.push(`kw: ${(c.keywordScore * 100).toFixed(0)}%`);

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
