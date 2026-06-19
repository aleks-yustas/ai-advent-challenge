import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { createSerializer } from "./serializers/serializer-factory.js";

function cloneDefaultValue(value) {
  return JSON.parse(JSON.stringify(value));
}

export class JsonStore {
  constructor({
    filePath,
    defaultValue,
    serializer = null,
    format = "json",
    pretty = true,
  }) {
    this.filePath = filePath;
    this.defaultValue = defaultValue;
    this.serializer = serializer || createSerializer({ format, pretty });
  }

  getDefaultValue() {
    return typeof this.defaultValue === "function"
      ? this.defaultValue()
      : cloneDefaultValue(this.defaultValue);
  }

  async load({ normalize = (value) => value, warningLabel = "Хранилище" } = {}) {
    try {
      const raw = await readFile(this.filePath, "utf8");
      const parsed = this.serializer.deserialize(raw);
      return normalize(parsed);
    } catch (error) {
      if (error.code !== "ENOENT") {
        console.warn(`${warningLabel} не загружено: ${error.message}`);
      }

      const fallback = normalize(this.getDefaultValue());
      await this.save(fallback);
      return fallback;
    }
  }

  async save(value) {
    await mkdir(dirname(this.filePath), { recursive: true });
    await writeFile(this.filePath, this.serializer.serialize(value), "utf8");
  }
}
