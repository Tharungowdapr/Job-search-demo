import fs from "node:fs/promises";
import path from "node:path";

export function createJsonStore({ statePath }) {
  const resolved = path.resolve(statePath);
  return {
    kind: "json",
    dialect: "json",
    async init() {
      return { dialect: "json" };
    },
    async load() {
      try {
        return JSON.parse(await fs.readFile(resolved, "utf8"));
      } catch (error) {
        if (error.code === "ENOENT") return null;
        throw error;
      }
    },
    async save(state) {
      await fs.mkdir(path.dirname(resolved), { recursive: true });
      const tmp = `${resolved}.${process.pid}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(state, null, 2), {
        encoding: "utf8",
        mode: 0o600,
      });
      await fs.rename(tmp, resolved);
    },
    async clear() {
      await fs.rm(resolved, { force: true });
    },
    async close() {},
    get path() {
      return resolved;
    },
  };
}
