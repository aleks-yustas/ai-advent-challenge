import OpenAI from "openai";
import dotenv from "dotenv";

dotenv.config();

const prompt = process.argv.slice(2).join(" ");

if (!prompt) {
    console.error("Использование: node ask.js \"ваш запрос\"");
    process.exit(1);
}

const client = new OpenAI({
    apiKey: process.env.PROXYAPI_KEY,
    baseURL: "https://api.proxyapi.ru/openai/v1",
});

async function main() {
    try {
        const response = await client.responses.create({
            model: "gpt-4o",
            input: prompt
        });

        console.log(response.output_text);
    } catch (error) {
        console.error("Ошибка:", error.message);
    }
}

main();