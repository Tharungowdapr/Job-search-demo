import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import postgres from "postgres";
import { drizzle as drizzleSqlite } from "drizzle-orm/better-sqlite3";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";

const here = path.dirname(fileURLToPath(import.meta.url));
const MIGRATION = path.join(here, "migrations", "0001_initial.sql");

function splitStatements(source) {
  return source
    .split(";")
    .map((statement) => statement.trim())
    .filter(Boolean);
}

export async function openDatabase({
  databaseUrl = process.env.DATABASE_URL,
  sqlitePath = path.resolve("data/northstar.db"),
} = {}) {
  const migration = await fs.readFile(MIGRATION, "utf8");
  if (databaseUrl) {
    const url = new URL(databaseUrl);
    if (url.protocol !== "postgres:" && url.protocol !== "postgresql:")
      throw new Error("DATABASE_URL must use postgres:// or postgresql://.");
    const client = postgres(databaseUrl, {
      max: 5,
      idle_timeout: 20,
      connect_timeout: 10,
      prepare: false,
    });
    try {
      await client.begin(async (tx) => {
        for (const statement of splitStatements(migration))
          await tx.unsafe(statement);
      });
    } catch (error) {
      await client.end();
      throw error;
    }
    return {
      dialect: "postgres",
      db: drizzlePostgres(client),
      close: () => client.end(),
    };
  }
  await fs.mkdir(path.dirname(sqlitePath), { recursive: true });
  const client = new Database(sqlitePath);
  client.pragma("foreign_keys = ON");
  client.pragma("journal_mode = WAL");
  client.transaction(() => client.exec(migration))();
  return {
    dialect: "sqlite",
    db: drizzleSqlite(client),
    close: () => client.close(),
  };
}

export { splitStatements };
