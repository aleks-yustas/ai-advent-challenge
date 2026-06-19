import { readdir, readFile, stat } from "node:fs/promises";
import { basename, extname, relative, resolve } from "node:path";

const SKIPPED_DIRECTORIES = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "coverage",
]);

export class FileContextService {
  constructor({ cwd, config, tokenAccounting }) {
    this.cwd = cwd;
    this.config = config;
    this.tokenAccounting = tokenAccounting;
    this.files = [];
  }

  async attachFile(filePath) {
    const absolutePath = resolve(this.cwd, filePath);
    const file = await this.readTextFile(absolutePath);
    this.upsertFile(file);
    return file;
  }

  async attachFolder(folderPath) {
    const absolutePath = resolve(this.cwd, folderPath);
    const paths = await this.collectFiles(absolutePath);
    const attached = [];

    for (const path of paths) {
      if (this.files.length + attached.length >= this.config.maxFiles) {
        break;
      }

      attached.push(await this.readTextFile(path));
    }

    for (const file of attached) {
      this.upsertFile(file);
    }

    return attached;
  }

  getFiles() {
    return [...this.files];
  }

  clear() {
    this.files = [];
  }

  hasContext() {
    return this.hasFiles();
  }

  hasFiles() {
    return this.files.length > 0;
  }

  getContextMessage() {
    if (!this.hasFiles()) {
      return null;
    }

    const content = [
      "Ниже подключены внешние файлы. Используй их как дополнительный контекст для ответа.",
      "",
      ...this.files.map((file) => {
        return [
          `--- FILE: ${file.relativePath} (${file.bytes} bytes, ~${file.estimatedTokens} tokens) ---`,
          file.content,
          `--- END FILE: ${file.relativePath} ---`,
        ].join("\n");
      }),
    ].join("\n");

    return {
      role: "user",
      content,
    };
  }

  getStats() {
    return this.files.reduce(
      (stats, file) => {
        stats.files += 1;
        stats.bytes += file.bytes;
        stats.estimatedTokens += file.estimatedTokens;
        return stats;
      },
      {
        files: 0,
        bytes: 0,
        estimatedTokens: 0,
      },
    );
  }

  upsertFile(file) {
    const index = this.files.findIndex((item) => item.path === file.path);

    if (index === -1) {
      this.files.push(file);
      return;
    }

    this.files[index] = file;
  }

  async collectFiles(folderPath) {
    const paths = [];
    await this.walk(folderPath, paths);
    return paths;
  }

  async walk(currentPath, paths) {
    const entries = await readdir(currentPath, { withFileTypes: true });

    for (const entry of entries) {
      if (paths.length >= this.config.maxFiles) {
        return;
      }

      const entryPath = resolve(currentPath, entry.name);

      if (entry.isDirectory()) {
        if (!SKIPPED_DIRECTORIES.has(entry.name)) {
          await this.walk(entryPath, paths);
        }
        continue;
      }

      if (entry.isFile() && this.isSupported(entryPath)) {
        paths.push(entryPath);
      }
    }
  }

  async readTextFile(path) {
    if (!this.isSupported(path)) {
      throw new Error(
        `Неподдерживаемый тип файла: ${extname(path) || basename(path)}`,
      );
    }

    const fileStat = await stat(path);

    if (!fileStat.isFile()) {
      throw new Error(`Это не файл: ${path}`);
    }

    if (fileStat.size > this.config.maxFileBytes) {
      throw new Error(
        `Файл слишком большой: ${path}. Лимит ${this.config.maxFileBytes} bytes.`,
      );
    }

    const content = await readFile(path, "utf8");

    return {
      path,
      relativePath: relative(this.cwd, path) || basename(path),
      bytes: fileStat.size,
      estimatedTokens: this.tokenAccounting.estimateTextTokens(content),
      content,
    };
  }

  isSupported(path) {
    return this.config.supportedExtensions.includes(
      extname(path).toLowerCase(),
    );
  }
}
