#!/usr/bin/env node

import OpenAI from "openai";
import dotenv from "dotenv";
import readline from "readline";

dotenv.config();

const API_KEY = process.env.PROXYAPI_KEY;

if (!API_KEY) {
  throw new Error("PROXYAPI_KEY is missing");
}

/**
 * =====================================
 * CLIENT
 * =====================================
 */

const client = new OpenAI({
  apiKey: API_KEY,
  baseURL: "https://api.proxyapi.ru/openai/v1",
});

/**
 * =====================================
 * MODELS
 * =====================================
 */

const MODELS = [
  {
    key: "m1",
    name: "gpt-5.4-nano",
    model: "gpt-5.4-nano",
    priceIn: 61,
    priceOut: 380,
    url: "https://openai.com",
  },
  {
    key: "m2",
    name: "gpt-5.4-mini",
    model: "gpt-5.4-mini",
    priceIn: 230,
    priceOut: 1370,
    url: "https://openai.com",
  },
  {
    key: "m3",
    name: "gpt-5.4-pro",
    model: "gpt-5.4-pro",
    priceIn: 4740,
    priceOut: 28400,
    url: "https://openai.com",
  },
];

/**
 * =====================================
 * PROMPTS
 * =====================================
 */

const systemPrompt = `
Ты инженер-разработчик.
Отвечай точно и структурно.
`;

const judgePrompt = `
Ты строгий технический судья.

Тебе даны 3 ответа моделей.

Оцени:
- качество ответа
- скорость (по времени выполнения)
- ресурсоёмкость (по токенам и стоимости)

Сравни модели и сделай вывод:
- какая быстрее
- какая качественнее
- какая эффективнее (quality/cost)

В конце дай короткий вывод и рекомендации.
`;

/**
 * =====================================
 * STATE
 * =====================================
 */

let lastPrompt = "";

const answers = {
  m1: null,
  m2: null,
  m3: null,
};

const metrics = {
  m1: null,
  m2: null,
  m3: null,
  judge: null,
};

/**
 * =====================================
 * HELPERS
 * =====================================
 */

function getText(res) {
  return res.output_text || "";
}

function estimateTokens(text) {
  return Math.ceil(text.length / 4);
}

function calcCost(modelCfg, prompt, answer) {
  const tokens =
    estimateTokens(prompt) + estimateTokens(answer);

  return (tokens / 1_000_000) * (modelCfg.priceIn + modelCfg.priceOut);
}

function nowMs() {
  return Date.now();
}

/**
 * =====================================
 * EXEC MODEL
 * =====================================
 */

async function runModel(modelCfg, prompt) {
  const start = nowMs();

  const res = await client.responses.create({
    model: modelCfg.model,
    input: [
      { role: "system", content: systemPrompt },
      { role: "user", content: prompt },
    ],
  });

  const end = nowMs();

  const text = getText(res);

  const tokens =
    estimateTokens(prompt) + estimateTokens(text);

  const cost = calcCost(modelCfg, prompt, text);

  return {
    text,
    tokens,
    cost,
    timeMs: end - start,
  };
}

/**
 * =====================================
 * JUDGE
 * =====================================
 */

async function runJudge(prompt) {
  const start = nowMs();

  const payload = `
USER PROMPT:
${prompt}

================

M1:
${answers.m1}

================

M2:
${answers.m2}

================

M3:
${answers.m3}
`;

  const res = await client.responses.create({
    model: "gpt-5",
    input: [
      { role: "system", content: judgePrompt },
      { role: "user", content: payload },
    ],
  });

  const end = nowMs();

  const text = getText(res);

  const tokens =
    estimateTokens(payload) + estimateTokens(text);

  return {
    text,
    tokens,
    timeMs: end - start,
  };
}

/**
 * =====================================
 * PIPELINE ACTIONS
 * =====================================
 */

async function runModelByKey(key) {
  if (!lastPrompt) {
    console.log("Сначала задайте prompt через start");
    return;
  }

  const model = MODELS.find((m) => m.key === key);

  console.log(`\nRunning ${model.name}...\n`);

  const r = await runModel(model, lastPrompt);

  answers[key] = r.text;
  metrics[key] = r;

  console.log(r.text);

  console.log(`tokens: ${r.tokens}`);
  console.log(`cost: ₽${r.cost.toFixed(6)}`);
  console.log(`time: ${r.timeMs} ms`);
}

/**
 * =====================================
 * JUDGE ACTION
 * =====================================
 */

async function runJudgeAction() {
  if (!answers.m1 || !answers.m2 || !answers.m3) {
    console.log("Сначала выполните m1, m2, m3");
    return;
  }

  console.log("\nRunning judge...\n");

  const r = await runJudge(lastPrompt);

  metrics.judge = r;

  console.log(r.text);

  console.log(`judge tokens: ${r.tokens}`);
  console.log(`judge time: ${r.timeMs} ms`);

  /**
   * SUMMARY
   */

  console.log("\n====================");
  console.log("MODEL COMPARISON SUMMARY");
  console.log("====================\n");

  for (const m of MODELS) {
    const r = metrics[m.key];

    console.log(`${m.name}`);
    console.log(`- time: ${r.timeMs} ms`);
    console.log(`- tokens: ${r.tokens}`);
    console.log(`- cost: ₽${r.cost.toFixed(6)}`);
    console.log(`- link: ${m.url}`);
    console.log("");
  }
}

/**
 * =====================================
 * HELP
 * =====================================
 */

function help() {
  console.log(`
Commands:

start   - задать prompt
m1      - nano model
m2      - mini model
m3      - pro model

judge   - сравнение моделей (качество + скорость + ресурсы)

status  - состояние
clear   - очистить
help    - помощь
exit    - выход
`);
}

/**
 * =====================================
 * STATUS
 * =====================================
 */

function status() {
  console.log(`
=== STATUS ===
prompt: ${lastPrompt || "-"}
m1: ${answers.m1 ? "OK" : "EMPTY"}
m2: ${answers.m2 ? "OK" : "EMPTY"}
m3: ${answers.m3 ? "OK" : "EMPTY"}
==============
`);
}

function clear() {
  lastPrompt = "";
  answers.m1 = answers.m2 = answers.m3 = null;
  metrics.m1 = metrics.m2 = metrics.m3 = metrics.judge = null;
  console.log("cleared");
}

/**
 * =====================================
 * CLI
 * =====================================
 */

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  prompt: "compare> ",
});

function ask(q) {
  return new Promise((r) => rl.question(q, r));
}

async function start() {
  const p = await ask("\nPrompt:\n> ");
  if (!p.trim()) return;

  lastPrompt = p;
  console.log("Prompt saved. Use m1 m2 m3 judge");
}

console.log("Model benchmark tool ready");

rl.on("line", async (cmd) => {
  try {
    switch (cmd.trim()) {
      case "start":
        await start();
        break;

      case "m1":
        await runModelByKey("m1");
        break;

      case "m2":
        await runModelByKey("m2");
        break;

      case "m3":
        await runModelByKey("m3");
        break;

      case "judge":
        await runJudgeAction();
        break;

      case "status":
        status();
        break;

      case "clear":
        clear();
        break;

      case "help":
        help();
        break;

      case "exit":
        rl.close();
        break;

      default:
        console.log("unknown command");
    }
  } catch (e) {
    console.error("ERROR:", e.message);
  }

  rl.prompt();
});

rl.on("close", () => {
  console.log("bye");
  process.exit(0);
});

rl.prompt();
