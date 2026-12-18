import fs from "node:fs";
import path from "node:path";

export function loadEnv(filePath = path.join(process.cwd(), ".env")) {
  if (typeof process.loadEnvFile === "function") {
    try {
      process.loadEnvFile(filePath);
      return true;
    } catch {
      // Fall through to manual parser.
    }
  }
  try {
    const text = fs.readFileSync(filePath, "utf8");
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq < 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      )
        value = value.slice(1, -1);
      if (key && process.env[key] === undefined) process.env[key] = value;
    }
    return true;
  } catch {
    return false;
  }
}
EOF;
