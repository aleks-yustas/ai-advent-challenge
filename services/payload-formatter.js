function quoteScalar(value) {
  if (value === null) {
    return "null";
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }

  return JSON.stringify(String(value));
}

function flattenToon(value, prefix = "", lines = []) {
  if (value === undefined) {
    return lines;
  }

  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      const nextPrefix = `${prefix}[${index}]`;
      flattenToon(item, nextPrefix, lines);
    });
    return lines;
  }

  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      const nextPrefix = prefix ? `${prefix}.${key}` : key;
      flattenToon(item, nextPrefix, lines);
    }
    return lines;
  }

  lines.push(`${prefix}=${quoteScalar(value)}`);
  return lines;
}

export function formatToon(value, { rootLabel = "PAYLOAD" } = {}) {
  const lines = flattenToon(value);
  return [
    `# TOON/${rootLabel}`,
    "# Read keys literally. Nested fields use dotted paths and array indexes.",
    ...lines,
  ].join("\n");
}

export function formatStructuredPayload(
  value,
  { format = "json", rootLabel = "PAYLOAD" } = {},
) {
  if (format === "toon") {
    return formatToon(value, { rootLabel });
  }

  return JSON.stringify(value, null, 2);
}
