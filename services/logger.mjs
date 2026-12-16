import fs from "node:fs/promises";
import path from "node:path";

/**
 * JSON-line logger with size-based rotation. Keeps up to maxFiles older files.
 */
export function createRotatingLogger({
  logDir,
  name = "northstar.log",
  maxBytes = 2_000_000,
  maxFiles = 3,
  console = false,
  now = () => new Date(),
} = {}) {
  if (!logDir) throw new Error("logDir is required.");
  const file = path.join(path.resolve(logDir), name);
  let queue = Promise.resolve();

  async function rotate() {
    for (let index = maxFiles - 1; index >= 1; index -= 1) {
      const from = `${file}.${index}`;
      const to = `${file}.${index + 1}`;
      try {
        await fs.rename(from, to);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
    }
    try {
      await fs.rename(file, `${file}.1`);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }

  async function write(level, event, details = {}) {
    const line = `${JSON.stringify({
      time: now().toISOString(),
      level,
      event,
      ...details,
    })}\n`;
    await fs.mkdir(path.dirname(file), { recursive: true });
    let size = 0;
    try {
      size = (await fs.stat(file)).size;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    if (size + Buffer.byteLength(line) > maxBytes) await rotate();
    await fs.appendFile(file, line, { encoding: "utf8", mode: 0o600 });
    if (console) process.stdout.write(line);
    return line;
  }

  return {
    file,
    log(level, event, details) {
      queue = queue.then(() => write(level, event, details));
      return queue;
    },
    async flush() {
      await queue;
    },
    async files() {
      const dir = path.dirname(file);
      const base = path.basename(file);
      try {
        return (await fs.readdir(dir)).filter((entry) =>
          entry.startsWith(base),
        );
      } catch {
        return [];
      }
    },
  };
}
