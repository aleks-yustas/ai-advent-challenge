export class JsonSerializer {
  constructor({ pretty = true } = {}) {
    this.pretty = pretty;
  }

  serialize(value) {
    return this.pretty
      ? `${JSON.stringify(value, null, 2)}\n`
      : JSON.stringify(value);
  }

  deserialize(raw) {
    return JSON.parse(raw);
  }
}
