import test from "node:test";
import assert from "node:assert/strict";
import { createMcpManager } from "../mcp/manager.mjs";
import { getGoogleConfig, setGoogleConfig } from "../services/app-secrets.mjs";

test("MCP connect returns an authorization redirect when the server needs OAuth", async () => {
  let state = { mcpConnectors: [], auditLog: [] };
  const workspace = {
    async read() {
      return structuredClone(state);
    },
    async write(next) {
      state = structuredClone(next);
    },
  };
  const fetchImpl = async (url) => {
    const target = String(url);
    if (target.endsWith("/.well-known/oauth-protected-resource")) {
      return new Response(
        JSON.stringify({ authorization_servers: ["https://auth.example.com"] }),
        { status: 200 },
      );
    }
    if (target.endsWith("/.well-known/oauth-authorization-server")) {
      return new Response(
        JSON.stringify({
          authorization_endpoint: "https://auth.example.com/authorize",
          token_endpoint: "https://auth.example.com/token",
          registration_endpoint: "https://auth.example.com/register",
        }),
        { status: 200 },
      );
    }
    if (target.endsWith("/register")) {
      return new Response(JSON.stringify({ client_id: "dyn-client-1" }), {
        status: 201,
      });
    }
    return new Response("{}", { status: 404 });
  };
  const manager = createMcpManager({
    workspace,
    fetchImpl,
    secretVault: {
      async putRaw() {
        return { id: "v1" };
      },
    },
  });
  const connector = await manager.addConnector({
    url: "https://mcp.example.com/mcp",
  });
  const needingAuth = {
    async listTools() {
      const error = new Error("401 unauthorized");
      error.code = 401;
      throw error;
    },
  };
  const result = await manager.connect({
    connectorId: connector.id,
    client: needingAuth,
    redirectUri: "http://127.0.0.1:8765/oauth/mcp/callback",
  });
  assert.equal(result.needsAuthorization, true);
  assert.match(
    result.authorizationUrl,
    /^https:\/\/auth\.example\.com\/authorize/,
  );
  assert.match(result.authorizationUrl, /code_challenge_method=S256/);
  assert.equal(state.mcpConnectors[0].status, "signing_in");
});

function memoryVault() {
  const entries = new Map();
  let next = 1;
  return {
    async list() {
      return [...entries.values()].map((entry) => {
        const safe = { ...entry };
        delete safe.secret;
        return safe;
      });
    },
    async getSecret(id) {
      return entries.get(id)?.secret || "";
    },
    async putRaw({ provider, label, secret }) {
      const id = `v${next++}`;
      entries.set(id, { id, provider, label, secret, disabled: false });
      return { id };
    },
    async updateSecret(id, secret) {
      const entry = entries.get(id);
      if (entry) entry.secret = secret;
    },
    async remove(id) {
      entries.delete(id);
    },
  };
}

test("Google config saves in the vault and never returns the client secret", async () => {
  const vault = memoryVault();
  const data = { settings: {} };
  const saved = await setGoogleConfig(vault, data, {
    clientId: "123-abc.apps.googleusercontent.com",
    clientSecret: "GOCSPX-secret-value",
  });
  assert.equal(saved.configured, true);
  assert.equal("clientSecret" in saved, false);
  assert.equal(JSON.stringify(saved).includes("GOCSPX"), false);
  const cfg = await getGoogleConfig(vault, data);
  assert.equal(cfg.clientId, "123-abc.apps.googleusercontent.com");
  assert.equal(cfg.clientSecret, "GOCSPX-secret-value");
  assert.equal(data.settings.googleClientId, undefined);
  assert.equal(data.settings.googleClientSecret, undefined);
});
