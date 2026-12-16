import test from "node:test";
import assert from "node:assert/strict";
import { checkSafeMcpUrl } from "../mcp/security.mjs";
import { MCP_PRESETS } from "../mcp/presets.mjs";
import {
  createMcpState,
  discoverOAuthMetadata,
  exchangeMcpCode,
  refreshMcpToken,
  registerClient,
  validateOAuthState,
} from "../mcp/oauth.mjs";
import { createMcpManager, isGatedTool } from "../mcp/manager.mjs";

test("MCP SSRF guard allows only public HTTPS URLs and presets are valid", () => {
  assert.equal(checkSafeMcpUrl("https://mcp.notion.com/mcp").ok, true);
  assert.equal(checkSafeMcpUrl("http://mcp.notion.com/mcp").ok, false);
  assert.equal(checkSafeMcpUrl("https://127.0.0.1:8080/mcp").ok, false);
  assert.equal(checkSafeMcpUrl("https://localhost/mcp").ok, false);
  assert.equal(checkSafeMcpUrl("https://10.0.0.5/mcp").ok, false);
  assert.equal(checkSafeMcpUrl("https://192.168.1.4/mcp").ok, false);
  assert.equal(checkSafeMcpUrl("https://169.254.169.254/latest").ok, false);
  assert.equal(
    checkSafeMcpUrl("https://user:pass@mcp.notion.com/mcp").ok,
    false,
  );
  assert.equal(checkSafeMcpUrl("not a url").ok, false);
  for (const preset of MCP_PRESETS) {
    if (preset.disabled) continue;
    assert.equal(checkSafeMcpUrl(preset.url).ok, true, preset.id);
  }
});

test("MCP OAuth 2.1 discovery, dynamic registration, PKCE state and refresh rotation", async () => {
  const fetchImpl = async (url, init = {}) => {
    const target = String(url);
    if (target.endsWith("/.well-known/oauth-protected-resource")) {
      return new Response(
        JSON.stringify({
          authorization_servers: ["https://auth.example.com"],
        }),
        { status: 200 },
      );
    }
    if (target.endsWith("/.well-known/oauth-authorization-server")) {
      return new Response(
        JSON.stringify({
          authorization_endpoint: "https://auth.example.com/authorize",
          token_endpoint: "https://auth.example.com/token",
          registration_endpoint: "https://auth.example.com/register",
          scopes_supported: ["mcp.read", "mcp.write"],
        }),
        { status: 200 },
      );
    }
    if (target.endsWith("/register")) {
      assert.equal(JSON.parse(init.body).token_endpoint_auth_method, "none");
      return new Response(JSON.stringify({ client_id: "dyn-client-1" }), {
        status: 201,
      });
    }
    if (target.endsWith("/token")) {
      const body = new URLSearchParams(String(init.body));
      if (body.get("grant_type") === "authorization_code") {
        assert.equal(body.get("code_verifier"), "verifier-1");
        return new Response(
          JSON.stringify({
            access_token: "access-1",
            refresh_token: "refresh-1",
            expires_in: 3600,
          }),
          { status: 200 },
        );
      }
      assert.equal(body.get("refresh_token"), "refresh-1");
      return new Response(
        JSON.stringify({
          access_token: "access-2",
          refresh_token: "refresh-2",
          expires_in: 3600,
        }),
        { status: 200 },
      );
    }
    return new Response("{}", { status: 404 });
  };
  const metadata = await discoverOAuthMetadata("https://mcp.example.com/mcp", {
    fetchImpl,
  });
  assert.equal(
    metadata.authorization_endpoint,
    "https://auth.example.com/authorize",
  );
  const registered = await registerClient(metadata.registration_endpoint, {
    redirectUris: ["http://127.0.0.1:8765/oauth/mcp/callback"],
    fetchImpl,
  });
  assert.equal(registered.clientId, "dyn-client-1");

  const store = createMcpState({ now: () => 1000 });
  const started = store.start({
    connectorId: "c1",
    redirectUri: "http://127.0.0.1:8765/oauth/mcp/callback",
    metadata,
    clientId: registered.clientId,
    scopes: ["mcp.read"],
    resource: "https://mcp.example.com/mcp",
  });
  const authUrl = new URL(started.authorizeUrl);
  assert.equal(authUrl.searchParams.get("code_challenge_method"), "S256");
  assert.equal(
    authUrl.searchParams.get("resource"),
    "https://mcp.example.com/mcp",
  );
  assert.equal(validateOAuthState(started.state, started.state), true);
  assert.equal(validateOAuthState(started.state, "wrong"), false);
  assert.equal(store.consume({ state: "wrong", code: "x" }).ok, false);
  const consumed = store.consume({ state: started.state, code: "code-1" });
  assert.equal(consumed.ok, true);
  assert.equal(
    store.consume({ state: started.state, code: "code-1" }).ok,
    false,
  );

  const tokens = await exchangeMcpCode({
    tokenEndpoint: metadata.token_endpoint,
    clientId: registered.clientId,
    code: "code-1",
    codeVerifier: "verifier-1",
    redirectUri: "http://127.0.0.1:8765/oauth/mcp/callback",
    resource: "https://mcp.example.com/mcp",
    fetchImpl,
  });
  assert.equal(tokens.accessToken, "access-1");
  assert.equal(tokens.refreshToken, "refresh-1");
  const refreshed = await refreshMcpToken({
    tokenEndpoint: metadata.token_endpoint,
    clientId: registered.clientId,
    refreshToken: "refresh-1",
    fetchImpl,
  });
  assert.equal(refreshed.accessToken, "access-2");
  assert.equal(refreshed.refreshToken, "refresh-2");
  assert.equal(refreshed.rotated, true);
});

test("MCP manager stores connectors, allow-lists tools, gates sensitive calls and audits", async () => {
  let state = { mcpConnectors: [], auditLog: [] };
  const workspace = {
    async read() {
      return structuredClone(state);
    },
    async write(next) {
      state = structuredClone(next);
    },
  };
  const manager = createMcpManager({
    workspace,
    now: () => new Date("2026-12-16T10:00:00Z"),
  });
  await assert.rejects(
    manager.addConnector({ url: "http://localhost:1234/mcp" }),
    /HTTPS/,
  );
  const connector = await manager.addConnector({ presetId: "indeed" });
  assert.equal(connector.status, "disconnected");

  const mockClient = {
    async listTools() {
      return {
        tools: [
          { name: "search_jobs", description: "Search jobs" },
          { name: "apply_job", description: "Apply to a job" },
        ],
      };
    },
    async callTool({ name, arguments: args }) {
      return {
        content: [{ type: "text", text: `${name}:${JSON.stringify(args)}` }],
      };
    },
  };
  const connected = await manager.connect({
    connectorId: connector.id,
    client: mockClient,
  });
  assert.equal(connected.status, "connected");
  assert.equal(connected.tools.length, 2);
  assert.equal(isGatedTool("apply_job"), true);
  assert.equal(isGatedTool("search_jobs"), false);

  const denied = await manager.callTool({
    connectorId: connector.id,
    toolName: "search_jobs",
  });
  assert.equal(denied.blocked, true, "not on allow-list yet");

  await manager.setAllowedTools({
    connectorId: connector.id,
    allowedTools: ["search_jobs", "apply_job", "unknown_tool"],
  });
  assert.deepEqual(state.mcpConnectors[0].allowedTools, [
    "search_jobs",
    "apply_job",
  ]);
  const search = await manager.callTool({
    connectorId: connector.id,
    toolName: "search_jobs",
    args: { query: "backend" },
  });
  assert.equal(search.ok, true);
  assert.match(search.result.content[0].text, /backend/);

  const gated = await manager.callTool({
    connectorId: connector.id,
    toolName: "apply_job",
    args: { jobId: "1" },
  });
  assert.equal(gated.blocked, true);
  assert.equal(gated.needsApproval, true);
  const approved = await manager.callTool({
    connectorId: connector.id,
    toolName: "apply_job",
    args: { jobId: "1" },
    approved: true,
  });
  assert.equal(approved.ok, true);
  assert.ok(state.auditLog.some((entry) => entry.action === "mcp_tool_called"));
  assert.ok(
    state.auditLog.some(
      (entry) => entry.action === "mcp_tool_call_needs_approval",
    ),
  );
  const disconnected = await manager.disconnect({ connectorId: connector.id });
  assert.equal(disconnected.status, "disconnected");
});
