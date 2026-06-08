#!/usr/bin/env node

import OpenAI from 'openai';
import dotenv from 'dotenv';
import readline from 'readline';

dotenv.config();

const client = new OpenAI({
  apiKey: process.env.PROXYAPI_KEY,
  baseURL: 'https://api.proxyapi.ru/openai/v1',
});

/**
 * =========================
 * CONFIG
 * =========================
 */

let mode = 'default'; // default | system | system-limit | system-stop

let maxTokens = 300;
let stopSequence = '###END###';

// system prompt (mode 1, 2, 3)
let systemPrompt = `
Ответ в строгой структуре:

1. Определение
2. Пример
3. Вывод

Коротко, без лишнего текста.
Заверши ответ строкой ${stopSequence} и больше ничего не пиши.
`;

/**
 * =========================
 * CLI
 * =========================
 */

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  prompt: 'ask> ',
});

function printHelp() {
  console.log(`
Commands:
  exit                         Exit console
  --help                       Show help
  --mode                       Show current mode settings

Mode switching:
  mode default                 No system prompt, no limits
  mode system                  System prompt only
  mode system-limit            System prompt + max_tokens limit
  mode system-stop             System prompt + stop sequence

Modes summary:
  default       no restrictions applied
  system        only system prompt applied
  system-limit  system prompt + max_tokens
  system-stop   system prompt + stop sequence
`);
}

function printStatus() {
  console.log(`\n=== MODE INFO ===`);

  if (mode === 'default') {
    console.log('Mode: default');
    console.log('Behavior: response without any restrictions');
  }

  if (mode === 'system') {
    console.log('Mode: system');
    console.log('Applied system prompt:');
    console.log(systemPrompt.trim());
  }

  if (mode === 'system-limit') {
    console.log('Mode: system-limit');
    console.log('Applied restrictions:');
    console.log(`maxTokens: ${maxTokens}`);
    console.log('\nSystem prompt:');
    console.log(systemPrompt.trim());
  }

  if (mode === 'system-stop') {
    console.log('Mode: system-stop');
    console.log('Applied restrictions:');
    console.log(`stopSequence: ${stopSequence}`);
    console.log(`maxTokens: ${2000}`);
    console.log('\nSystem prompt:');
    console.log(systemPrompt.trim());
  }

  console.log('=================\n');
}

function countStats(text) {
  const chars = text.length;
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return { chars, words };
}

async function askAI(prompt) {
  let input;

  switch (mode) {
    case 'default':
      input = prompt;
      break;

    case 'system':
      input = [
        {
          role: 'system',
          content: systemPrompt,
        },
        {
          role: 'user',
          content: prompt,
        },
      ];
      break;

    case 'system-limit':
      input = [
        {
          role: 'system',
          content: systemPrompt,
        },
        {
          role: 'user',
          content: prompt,
        },
      ];
      break;

    case 'system-stop':
      input = [
        {
          role: 'system',
          content: `
${systemPrompt}

Заверши ответ строкой "${stopSequence}" и больше ничего не пиши после неё.
          `.trim(),
        },
        {
          role: 'user',
          content: prompt,
        },
      ];
      break;
  }

  const request = {
    model: 'gpt-4o',
    input,
  };

  if (mode === 'system-limit') {
    request.max_output_tokens = maxTokens;
  }

  if (mode === 'system-stop') {
    request.max_output_tokens = 2000;
  }

  const response = await client.responses.create(request);

  let text = response.output_text;

  if (mode === 'system-stop') {
    text = text.replace(stopSequence, '').trim();
  }

  return text;
}

/**
 * =========================
 * INPUT LOOP
 * =========================
 */

rl.prompt();

rl.on('line', async (input) => {
  const trimmed = input.trim();

  if (!trimmed) {
    rl.prompt();
    return;
  }

  if (trimmed === 'exit') {
    rl.close();
    return;
  }

  if (trimmed === '--help') {
    printHelp();
    rl.prompt();
    return;
  }

  if (trimmed === '--mode') {
    printStatus();
    rl.prompt();
    return;
  }

  if (trimmed.startsWith('mode ')) {
    const newMode = trimmed.split(' ')[1];

    if (['default', 'system', 'system-limit', 'system-stop'].includes(newMode)) {
      mode = newMode;
      console.log(`Mode switched to: ${mode}`);
    } else {
      console.log('Unknown mode.');
    }

    rl.prompt();
    return;
  }

  try {
    const answer = await askAI(trimmed);

    const { chars, words } = countStats(answer);

    console.log(`\n[words: ${words} | chars: ${chars}]\n`);
    console.log(answer + '\n');
  } catch (err) {
    console.error('Error:', err.message);
  }

  rl.prompt();
});

rl.on('close', () => {
  console.log('Bye 👋');
  process.exit(0);
});
