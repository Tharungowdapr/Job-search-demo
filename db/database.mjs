import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import postgres from "postgres";
import { drizzle as drizzleSqlite } from "drizzle-orm/better-sqlite3";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";

const here = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.join(here, "migrations");

function splitStatements(source) {
  return source
    .split(";")
    .map((statement) => statement.trim())
    .filter(Boolean);
}

async function migrationFiles() {
  const names = (await fs.readdir(MIGRATIONS_DIR))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  return Promise.all(
    names.map(async (name) => ({
      name,
      sql: await fs.readFile(path.join(MIGRATIONS_DIR, name), "utf8"),
    })),
  );
}

export async function openDatabase({
  databaseUrl = process.env.DATABASE_URL,
  sqlitePath = path.resolve("data/northstar.db"),
} = {}) {
  const migrations = await migrationFiles();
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
      for (const migration of migrations) {
        for (const statement of splitStatements(migration.sql))
          await client.unsafe(statement);
      }
    } catch (error) {
      await client.end();
      throw error;
    }
    const query = async (sql, params = []) => {
      let text = sql;
      const ordered = [];
      text = text.replace(/\?/g, () => {
        ordered.push(params[ordered.length]);
        return `$${ordered.length}`;
      });
      return client.unsafe(text, ordered);
    };
    return {
      dialect: "postgres",
      db: drizzlePostgres(client),
      query,
      run: query,
      close: () => client.end(),
    };
  }
  await fs.mkdir(path.dirname(sqlitePath), { recursive: true });
  const client = new Database(sqlitePath);
  client.pragma("foreign_keys = ON");
  client.pragma("journal_mode = WAL");
  client.transaction(() => {
    for (const migration of migrations) client.exec(migration.sql);
  })();
  const query = async (sql, params = []) => client.prepare(sql).all(...params);
  const run = async (sql, params = []) => client.prepare(sql).run(...params);
  return {
    dialect: "sqlite",
    db: drizzleSqlite(client),
    query,
    run,
    close: () => client.close(),
  };
}

export { splitStatements };
