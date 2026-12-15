import fs from "node:fs/promises";
import path from "node:path";
import { randomBytes, createCipheriv, createDecipheriv } from "node:crypto";

const PROVIDERS = new Set([
  "groq",
  "openai",
  "anthropic",
  "gemini",
  "openrouter",
  "mistral",
  "cerebras",
]);
const MASTER_KEY_ENV = "LLM_VAULT_KEY";

export function createSecretVault({
  directory,
  masterKey = process.env[MASTER_KEY_ENV],
} = {}) {
  if (!directory) throw new Error("Vault directory is required.");
  const vaultPath = path.join(directory, "llm-vault.json");
  const masterPath = path.join(directory, "llm-vault.master");

  async function keyBytes() {
    if (masterKey)
      return Buffer.from(masterKey, "base64").length === 32
        ? Buffer.from(masterKey, "base64")
        : Buffer.from(masterKey, "utf8").length === 32
          ? Buffer.from(masterKey, "utf8")
          : (() => {
              throw new Error(
                "LLM_VAULT_KEY must be a 32-byte UTF-8 value or base64 encoding of 32 bytes.",
              );
            })();
    await fs.mkdir(directory, { recursive: true });
    try {
      return Buffer.from(
        (await fs.readFile(masterPath, "utf8")).trim(),
        "base64",
      );
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      const generated = randomBytes(32);
      await fs.writeFile(masterPath, generated.toString("base64"), {
        mode: 0o600,
        flag: "wx",
      });
      return generated;
    }
  }

  async function readVault() {
    try {
      return JSON.parse(await fs.readFile(vaultPath, "utf8"));
    } catch (error) {
      if (error.code === "ENOENT") return { keys: [] };
      throw error;
    }
  }

  async function writeVault(value) {
    await fs.mkdir(directory, { recursive: true });
    const tmp = `${vaultPath}.${randomBytes(6).toString("hex")}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(value, null, 2), {
      encoding: "utf8",
      mode: 0o600,
      flag: "wx",
    });
    await fs.rename(tmp, vaultPath);
  }

  function metadata(item) {
    return {
      id: item.id,
      provider: item.provider,
      label: item.label,
      last4: item.last4,
      createdAt: item.createdAt,
      disabled: Boolean(item.disabled),
    };
  }

  return {
    async list() {
      return (await readVault()).keys.map(metadata);
    },
    async add({ provider, label = "", secret }) {
      provider = String(provider || "").toLowerCase();
      secret = String(secret || "").trim();
      if (!PROVIDERS.has(provider))
        throw new Error("Choose a supported hosted provider.");
      if (secret.length < 8 || secret.length > 4096)
        throw new Error("Provider key must contain 8 to 4096 characters.");
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", await keyBytes(), iv);
      const encrypted = Buffer.concat([
        cipher.update(secret, "utf8"),
        cipher.final(),
      ]);
      const record = {
        id: randomBytes(12).toString("hex"),
        provider,
        label: String(label).slice(0, 80),
        last4: secret.slice(-4),
        createdAt: new Date().toISOString(),
        iv: iv.toString("base64"),
        tag: cipher.getAuthTag().toString("base64"),
        encrypted: encrypted.toString("base64"),
      };
      const vault = await readVault();
      vault.keys.push(record);
      await writeVault(vault);
      return metadata(record);
    },
    async remove(id) {
      const vault = await readVault();
      const next = vault.keys.filter((item) => item.id !== id);
      if (next.length === vault.keys.length) return false;
      await writeVault({ ...vault, keys: next });
      return true;
    },
    async disable(id) {
      const vault = await readVault();
      const item = vault.keys.find((record) => record.id === id);
      if (!item) return false;
      item.disabled = true;
      await writeVault(vault);
      return true;
    },
    async getSecret(id) {
      const item = (await readVault()).keys.find((record) => record.id === id);
      if (!item || item.disabled) return null;
      const decipher = createDecipheriv(
        "aes-256-gcm",
        await keyBytes(),
        Buffer.from(item.iv, "base64"),
      );
      decipher.setAuthTag(Buffer.from(item.tag, "base64"));
      return Buffer.concat([
        decipher.update(Buffer.from(item.encrypted, "base64")),
        decipher.final(),
      ]).toString("utf8");
    },
  };
}
