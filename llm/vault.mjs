import fs from "node:fs/promises";
import path from "node:path";
import { randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import { createOsProtector } from "../services/key-protection.mjs";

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

function parseMasterKey(masterKey) {
  const asBase64 = Buffer.from(masterKey, "base64");
  if (asBase64.length === 32) return asBase64;
  const asUtf8 = Buffer.from(masterKey, "utf8");
  if (asUtf8.length === 32) return asUtf8;
  throw new Error(
    "LLM_VAULT_KEY must be a 32-byte UTF-8 value or base64 encoding of 32 bytes.",
  );
}

export function createSecretVault({
  directory,
  masterKey = process.env[MASTER_KEY_ENV],
  protector = createOsProtector(),
  providerList,
} = {}) {
  if (!directory) throw new Error("Vault directory is required.");
  const vaultPath = path.join(directory, "llm-vault.json");
  const legacyMasterPath = path.join(directory, "llm-vault.master");
  const protectedMasterPath = path.join(
    directory,
    "llm-vault.master.protected",
  );
  const allowedProviders = providerList ? new Set(providerList) : PROVIDERS;

  const safeProtect = async (plain) => {
    if (!protector?.available) return null;
    try {
      return protector.safeProtect
        ? await protector.safeProtect(plain)
        : await protector.protect(plain);
    } catch {
      return null;
    }
  };
  const safeUnprotect = async (cipher) => {
    if (!protector?.available) return null;
    try {
      return protector.safeUnprotect
        ? await protector.safeUnprotect(cipher)
        : await protector.unprotect(cipher);
    } catch {
      return null;
    }
  };

  async function writeProtectedKey(bytes) {
    const encoded = await safeProtect(bytes.toString("base64"));
    if (!encoded) return false;
    await fs.writeFile(protectedMasterPath, encoded, {
      mode: 0o600,
      flag: "wx",
    });
    await fs.rm(legacyMasterPath, { force: true });
    return true;
  }

  async function _deriveKeyBytes() {
    if (masterKey) return parseMasterKey(masterKey);
    await fs.mkdir(directory, { recursive: true });
    // 1. OS-protected key (DPAPI / Keychain / libsecret).
    if (protector?.available) {
      try {
        const encoded = (await fs.readFile(protectedMasterPath, "utf8")).trim();
        const plain = await safeUnprotect(encoded);
        if (plain) return Buffer.from(plain, "base64");
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
      // 2. Migrate a legacy plaintext key file into OS protection.
      try {
        const legacy = Buffer.from(
          (await fs.readFile(legacyMasterPath, "utf8")).trim(),
          "base64",
        );
        if (legacy.length === 32) {
          await writeProtectedKey(legacy);
          return legacy;
        }
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
      // 3. Generate a new key protected by the OS.
      const generated = randomBytes(32);
      if (await writeProtectedKey(generated)) return generated;
    }
    // Fallback: legacy local key file (hosted/Linux without keychain).
    try {
      return Buffer.from(
        (await fs.readFile(legacyMasterPath, "utf8")).trim(),
        "base64",
      );
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      const generated = randomBytes(32);
      await fs.writeFile(legacyMasterPath, generated.toString("base64"), {
        mode: 0o600,
        flag: "wx",
      });
      return generated;
    }
  }

  let _cachedKeyBytes = null;
  async function keyBytes() {
    if (_cachedKeyBytes) return _cachedKeyBytes;
    _cachedKeyBytes = await _deriveKeyBytes();
    return _cachedKeyBytes;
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

  async function addRaw(provider, secret, label, extra = {}) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", await keyBytes(), iv);
    const encrypted = Buffer.concat([
      cipher.update(secret, "utf8"),
      cipher.final(),
    ]);
    const record = {
      id: randomBytes(12).toString("hex"),
      provider,
      label: String(label || "").slice(0, 80),
      last4: secret.slice(-4),
      createdAt: new Date().toISOString(),
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      encrypted: encrypted.toString("base64"),
      ...extra,
    };
    const vault = await readVault();
    vault.keys.push(record);
    await writeVault(vault);
    return metadata(record);
  }

  async function getDecrypted(id) {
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
  }

  return {
    protector: protector?.name || "none",
    async list() {
      return (await readVault()).keys.map(metadata);
    },
    async add({ provider, label = "", secret }) {
      provider = String(provider || "").toLowerCase();
      secret = String(secret || "").trim();
      if (!allowedProviders.has(provider))
        throw new Error("Choose a supported hosted provider.");
      if (secret.length < 8 || secret.length > 4096)
        throw new Error("Provider key must contain 8 to 4096 characters.");
      return addRaw(provider, secret, label);
    },
    async putRaw({ provider, label = "", secret, extra = {} }) {
      provider = String(provider || "").toLowerCase();
      secret = String(secret || "");
      if (!secret) throw new Error("Secret value is required.");
      return addRaw(provider, secret, label, extra);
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
    async enable(id) {
      const vault = await readVault();
      const item = vault.keys.find((record) => record.id === id);
      if (!item) return false;
      item.disabled = false;
      await writeVault(vault);
      return true;
    },
    async getSecret(id) {
      return getDecrypted(id);
    },
    async updateSecret(id, secret) {
      const vault = await readVault();
      const item = vault.keys.find((record) => record.id === id);
      if (!item) return false;
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", await keyBytes(), iv);
      const encrypted = Buffer.concat([
        cipher.update(String(secret), "utf8"),
        cipher.final(),
      ]);
      item.iv = iv.toString("base64");
      item.tag = cipher.getAuthTag().toString("base64");
      item.encrypted = encrypted.toString("base64");
      item.last4 = String(secret).slice(-4);
      await writeVault(vault);
      return true;
    },
  };
}
