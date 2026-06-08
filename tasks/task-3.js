#!/usr/bin/env node

import OpenAI from "openai";
import dotenv from "dotenv";
import readline from "readline";

dotenv.config();

/**
 * =====================================
 * OPENAI
 * =====================================
 */

const client = new OpenAI({
  apiKey: process.env.PROXYAPI_KEY,
  baseURL: "https://api.proxyapi.ru/openai/v1",
});

/**
 * =====================================
 * SYSTEM PROMPTS
 * =====================================
 */

const simplePrompt = `
Ты полезный эксперт. Отвечай кратко и по делу.
`;

const stepPrompt = `
Ты преподаватель. Отвечай строго по шагам:
1. Суть
2. План
3. Ошибки
4. Итог
`;

const promptEngineerPrompt = `
Ты Senior Prompt Engineer.
Создай идеальный промпт для ответа на запрос пользователя.
Верни только промпт.
`;

const expert1Prompt = `
Ты кандидат математических наук в области дискретной математики и теории игр.
`;

const expert2Prompt = `
Ты бывший разработчик с колоссальным опытом, но сейчас ты скандальный блогер и интервьюер, обозреватель IT событий.
`;

const expert3Prompt = `
Ты проект-менеджер с большим опытом, умеешь донести бизнес-ценность и получить финансирование.
`;

const analyzerPrompt = `
Проанализируй ответы и сформируй единый итоговый ответ.
`;

/**
 * =====================================
 * STATE
 * =====================================
 */

let currentPrompt = "";

/**
 * =====================================
 * OPENAI CALL
 * =====================================
 */

async function execute(systemPrompt, userPrompt) {
  const res = await client.responses.create({
    model: "gpt-4o",
    input: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
  });

  return res.output_text;
}

/**
 * =====================================
 * MODES
 * =====================================
 */

async function runSimple(p) {
  return execute(simplePrompt, p);
}

async function runStep(p) {
  return execute(stepPrompt, p);
}

async function runPromptEngineer(p) {
  const generated = await execute(promptEngineerPrompt, p);
  const answer = await execute("", generated);

  return {
    generated,
    answer,
  };
}

async function runExperts(p) {
  const a1 = await execute(expert1Prompt, p);
  const a2 = await execute(expert2Prompt, p);
  const a3 = await execute(expert3Prompt, p);

  const final = await execute(
    analyzerPrompt,
    `
Запрос:
${p}

Ответ 1:
${a1}

Ответ 2:
${a2}

Ответ 3:
${a3}
`
  );

  return { a1, a2, a3, final };
}

/**
 * =====================================
 * MODE RUNNER
 * =====================================
 */

async function runMode(mode, prompt) {
  switch (mode) {
    case "1":
      return runSimple(prompt);

    case "2":
      return runStep(prompt);

    case "3":
      return runPromptEngineer(prompt);

    case "4":
      return runExperts(prompt);

    default:
      throw new Error("Unknown mode");
  }
}

/**
 * =====================================
 * CLI
 * =====================================
 */

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  prompt: "app> ",
});

function ask(q) {
  return new Promise((r) => rl.question(q, r));
}

function printModes() {
  console.log(`
Choose mode:

1 - Simple answer
2 - Step by step
3 - Prompt engineer
4 - Expert panel
`);
}

async function runPromptFlow() {
  const prompt = await ask("\nEnter prompt:\n> ");

  if (!prompt.trim()) {
    console.log("Empty prompt");
    return;
  }

  currentPrompt = prompt;

  while (true) {
    printModes();

    const mode = await ask("Select mode: ");

    console.log("\nGenerating...\n");

    try {
      const result = await runMode(mode.trim(), currentPrompt);

      console.log("\n====================\n");

      switch (mode.trim()) {
        case "3":
          console.log("=== GENERATED PROMPT ===\n");
          console.log(result.generated);

          console.log("\n=== ANSWER ===\n");
          console.log(result.answer);
          break;

        case "4":
          console.log("=== EXPERT #1 ===\n");
          console.log(result.a1);

          console.log("\n=== EXPERT #2 ===\n");
          console.log(result.a2);

          console.log("\n=== EXPERT #3 ===\n");
          console.log(result.a3);

          console.log("\n=== FINAL ANSWER ===\n");
          console.log(result.final);
          break;

        default:
          console.log(result);
      }

      console.log("\n====================\n");
    } catch (e) {
      console.error("Error:", e.message);
    }

    const again = await ask("\nRun same prompt again? (y/n): ");

    if (again.trim().toLowerCase() !== "y") {
      break;
    }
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

ask   - ввести новый промпт и работать в режимах
exit  - выход
help  - помощь
`);
}

/**
 * =====================================
 * MAIN LOOP
 * =====================================
 */

console.log("Multi-mode prompt tool");
console.log('Type "help"');

rl.on("line", async (input) => {
  const cmd = input.trim();

  try {
    switch (cmd) {
      case "ask":
        await runPromptFlow();
        break;

      case "help":
        help();
        break;

      case "exit":
        rl.close();
        return;

      case "":
        break;

      default:
        console.log("Unknown command");
    }
  } catch (e) {
    console.error("Error:", e.message);
  }

  rl.prompt();
});

rl.on("close", () => {
  console.log("\nBye");
  process.exit(0);
});

rl.prompt();
