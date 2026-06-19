import { JsonSerializer } from "./json-serializer.js";

export function createSerializer({
  format = "json",
  pretty = true,
} = {}) {
  switch (format) {
    case "json":
      return new JsonSerializer({ pretty });
    default:
      throw new Error(`Неподдерживаемый формат сериализации: ${format}`);
  }
}
