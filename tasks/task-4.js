#!/usr/bin/env node

import OpenAI from "openai";
import dotenv from "dotenv";
import readline from "readline";

dotenv.config();

const client = new OpenAI({
  apiKey: process.env.PROXYAPI_KEY,
  baseURL: "https://api.proxyapi.ru/openai/v1",
});

/**
* =====================================
* CONFIG
* =====================================
*/

const systemPrompt = `
`;

const analyzerPrompt = `
  Ты опытный проджект-менеджер. Тебе нужно проанализировать три варианта решения проблемы, сравнить их по точности, креативности и разнообразию. Сделай вывод по каждому из трех ответов для какой из задач подходит каждый вариант. Формат ответа: заголовки, списки, по каждому варианту 3-4 предложения анализа и 1-2 предложения с выводами.
`;

const temperatures = {
  temp1: 0.0,
  temp2: 0.7,
  temp3: 1.2,
};

/**

* =====================================
* STATE
* =====================================
    */

let lastUserPrompt = "";

const answers = {
  temp1: null,
  temp2: null,
  temp3: null,
};

/**
 * =====================================
 * MAIN
 * =====================================
 */

async function initializePrompt() {
  const prompt = await askQuestion(
    "Введите пользовательский запрос:\n> "
  );

  if (!prompt.trim()) {
    console.log("Запрос не может быть пустым.");
    process.exit(1);
  }

  lastUserPrompt = prompt;
}

/**
 * =====================================
 * HELP
 * =====================================
 */

function printHelp() {
  console.log(`
    Команды:
    temp1     Выполнить запрос с температурой ${temperatures.temp1}
    temp2     Выполнить запрос с температурой ${temperatures.temp2}
    temp3     Выполнить запрос с температурой ${temperatures.temp3}
    analyze   Проанализировать все ответы
    status    Показать состояние
    clear     Очистить сохраненные ответы
    help      Показать справку
    exit      Выход
  `);
}

/**
* =====================================
* UTILITIES
* =====================================
*/

function countStats(text) {
  const chars = text.length;
  const words = text.trim().split(/\s+/).filter(Boolean).length;

  return {
    chars,
    words,
  };
}

function printAnswerStats(text) {
  const stats = countStats(text);

  console.log(`[words: ${stats.words} | chars: ${stats.chars}]`);
}

function printStatus() {
  console.log(`
    === СОСТОЯНИЕ ===

    Запрос:   ${lastUserPrompt || "(не задан)"}
    temp1 (${temperatures.temp1}):${answers.temp1 ? "ГОТОВО" : "НЕТ ОТВЕТА"}
    temp2 (${temperatures.temp2}):${answers.temp2 ? "ГОТОВО" : "НЕТ ОТВЕТА"}
    temp3 (${temperatures.temp3}):${answers.temp3 ? "ГОТОВО" : "НЕТ ОТВЕТА"}

    =================
  `);
}

function clearAnswers() {
  answers.temp1 = null;
  answers.temp2 = null;
  answers.temp3 = null;
  lastUserPrompt = "";

  console.log("Ответы очищены.");
}

/**
* =====================================
* OPENAI
* =====================================
*/

async function executePrompt(userPrompt, temperature) {
  const response = await client.responses.create({
    model: "gpt-4o",
    temperature,
    input: [
      {
        role: "system",
        content: systemPrompt,
      },
      {
        role: "user",
        content: userPrompt,
      },
      ],
  });

  return response.output_text;
}

async function analyzeResponses() {
  if (
    !answers.temp1 ||
    !answers.temp2 ||
    !answers.temp3
  ) {
    console.log(
    "Сначала получите ответы temp1, temp2 и temp3."
  );
    return null;
  }

// Формирование строки с данными для передачи на анализ ИИ-ассистенту
const analysisInput = `
Исходный запрос пользователя:

${lastUserPrompt}

==================================
ОБЩИЙ СИСТЕМНЫЙ ПРОМПТ

${systemPrompt}

==================================
ОТВЕТ №1

Температура:
${temperatures.temp1}

Ответ:
${answers.temp1}

==================================
ОТВЕТ №2

Температура:
${temperatures.temp2}

Ответ:
${answers.temp2}

==================================
ОТВЕТ №3

Температура:
${temperatures.temp3}

Ответ:
${answers.temp3}

Проанализируй, как температура повлияла на:

* креативность (творческий подход)
* точность
* полноту ответа
* последовательность / связность

Для каждого ответа:

1. Поставь оценку от 1 до 10
2. Объясни сильные стороны
3. Объясни слабые стороны

Затем ранжируй все ответы по качеству.

В конце порекомендуй оптимальную температуру
для данной задачи.
`;

const response = await client.responses.create({
model: "gpt-4o",
input: [
{
role: "system",
content: analyzerPrompt,
},
{
role: "user",
content: analysisInput,
},
],
});

return response.output_text;
}

/**
* =====================================
* CLI
* =====================================
*/

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  prompt: "temperature> ",
});

function askQuestion(question) {
  return new Promise((resolve) => {
    rl.question(question, resolve);
  });
}

async function runTemperature(name) {
  const userPrompt = await askQuestion(
    "\nВведите пользовательский промпт:\n> "
);

if (!userPrompt.trim()) {
  console.log("Промпт не может быть пустым.");
  return;
}

lastUserPrompt = userPrompt;

const temperature = temperatures[name];

console.log(
  `\nВыполняется запрос с temperature=${temperature}...\n`
);

try {
  const answer = await executePrompt(
  userPrompt,
  temperature
);

answers[name] = answer;
printAnswerStats(answer);
console.log(answer);
console.log(
  `\nОтвет сохранен как ${name}\n`
);

} catch (err) {
  console.error(
    "Ошибка:",
    err.message
  );
}
}

/**
* =====================================
* MAIN LOOP
* =====================================
*/

console.log(`
  Инструмент сравнения температур

  Введите 'help' для списка команд.
`);

rl.prompt();

rl.on("line", async (input) => {
const command = input.trim();

try {
switch (command) {
  case "help":
  printHelp();
break;

  case "status":
    printStatus();
    break;
  case "clear":
    clearAnswers();
    break;
  case "temp1":
    await runTemperature("temp1");
    break;
  case "temp2":
    await runTemperature("temp2");
    break;
  case "temp3":
    await runTemperature("temp3");
    break;
  case "analyze": {
    console.log(
      "\nAnalyzing responses...\n"
    );
    const analysis =
      await analyzeResponses();
    if (!analysis) {
      break;
    }
    printAnswerStats(analysis);
    console.log(analysis);
    console.log();
    break;
  }
  case "exit":
    rl.close();
    return;
  case "":
    break;
  default:
    console.log(
      "Неизвестная команда. Введите 'help'."
    );
}

} catch (err) {
  console.error(
    "Ошибка:",
    err.message
  );
}

rl.prompt();
});

rl.on("close", () => {
  console.log("\nПока 👋");
  process.exit(0);
});
