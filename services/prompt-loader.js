import { readFile } from "node:fs/promises";

export async function loadSystemPrompt(promptPath) {
  const prompt = await readFile(promptPath, "utf8");
  return prompt.trim();
}

export function extractRole(systemPrompt) {
  const roleMatch = systemPrompt.match(
    /^#\s*Роль\s*\n([\s\S]*?)(?=\n#\s|\s*$)/im,
  );

  return roleMatch?.[1]?.trim() || systemPrompt.split("\n")[0]?.trim() || "";
}
