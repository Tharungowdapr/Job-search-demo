import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createSecretVault } from "../llm/vault.mjs";

function fakeProtector() {
  return {
    name: "fake-dpapi",
    available: true,
    async protect(plain) {
      return Buffer.from(`protected:${plain}`).toString("base64");
    },
    async unprotect(cipher) {
      const decoded = Buffer.from(cipher, "base64").toString("utf8");
      if (!decoded.startsWith("protected:")) throw new Error("bad token");
      return decoded.slice("protected:".length);
    },
  };
}

test("vault keeps the master key behind the OS protector, not next to ciphertext", async () => {
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "northstar-dpapi-"),
  );
  try {
    const vault = createSecretVault({
      directory,
      masterKey: "",
      protector: fakeProtector(),
    });
    const entry = await vault.add({
      provider: "groq",
      secret: "gsk_secret_1234",
    });
    const protectedFile = await fs.readFile(
      path.join(directory, "llm-vault.master.protected"),
      "utf8",
    );
    assert.ok(protectedFile.length > 0);
    await assert.rejects(fs.stat(path.join(directory, "llm-vault.master")), {
      code: "ENOENT",
    });
    const again = createSecretVault({
      directory,
      masterKey: "",
      protector: fakeProtector(),
    });
    assert.equal(await again.getSecret(entry.id), "gsk_secret_1234");
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("vault migrates a legacy plaintext master key into OS protection", async () => {
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "northstar-dpapi-"),
  );
  try {
    const legacyVault = createSecretVault({
      directory,
      masterKey: "legacy-master-key-32-bytes-long!",
    });
    const entry = await legacyVault.add({
      provider: "openai",
      secret: "sk-legacy-secret",
    });
    await fs.writeFile(
      path.join(directory, "llm-vault.master"),
      Buffer.from("legacy-master-key-32-bytes-long!").toString("base64"),
    );
    const migrated = createSecretVault({
      directory,
      masterKey: "",
      protector: fakeProtector(),
    });
    assert.equal(await migrated.getSecret(entry.id), "sk-legacy-secret");
    await assert.rejects(fs.stat(path.join(directory, "llm-vault.master")), {
      code: "ENOENT",
    });
    await fs.stat(path.join(directory, "llm-vault.master.protected"));
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});
