import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalLlmOptimizer } from "../services/local-llm-optimizer.js";

test("local llm optimizer loads defaults and applies presets", async () => {
  const dir = await mkdtemp(join(tmpdir(), "local-llm-optimizer-"));
  const filePath = join(dir, "optimizer.json");

  const optimizer = new LocalLlmOptimizer({
    filePath,
    storage: { format: "json", pretty: true },
    defaultModel: "qwen2.5:7b",
  });

  await optimizer.load();
  assert.equal(optimizer.getCurrentProfile().preset, "balanced");
  assert.equal(optimizer.getCurrentProfile().model, "qwen2.5:7b");

  await optimizer.usePreset("fast");
  assert.equal(optimizer.getCurrentProfile().preset, "fast");
  assert.equal(optimizer.getCurrentProfile().promptTemplate, "concise");

  await optimizer.setParam("num_ctx", "4096");
  await optimizer.setTemplate("structured");
  await optimizer.setModel("qwen2.5:14b");

  const profile = optimizer.getCurrentProfile();
  assert.equal(profile.numCtx, 4096);
  assert.equal(profile.promptTemplate, "structured");
  assert.equal(profile.model, "qwen2.5:14b");

  const saved = JSON.parse(await readFile(filePath, "utf8"));
  assert.equal(saved.current.model, "qwen2.5:14b");
});
