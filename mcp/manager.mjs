import { randomUUID } from "node:crypto";
import { checkSafeMcpUrl } from "./security.mjs";
import { findPreset, MCP_PRESETS } from "./presets.mjs";
import { appendAudit } from "../core/audit.mjs";
import {
  createMcpState,
  discoverOAuthMetadata,
  exchangeMcpCode,
  refreshMcpToken,
  registerClient,
} from "./oauth.mjs";

const GATED_TOOL_PATTERN =
  /\b(send|delete|remove|apply|submit|post|create|update|purchase|pay|archive|schedule)\b/i;
const AUTH_ERROR_PATTERN =
  /\b40[0136]\b|\bunauthori[sz]ed\b|forbidden|authentication required|not authenticated|\boauth\b|\bbearer\b|access token|invalid token|needs? (?:sign|log)[ -]?in|bad request/i;

export function isGatedTool(name = "") {
  const words = String(name)
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim();
  return GATED_TOOL_PATTERN.test(words);
}

export function isAuthError(error) {
  const text = `${error?.message || ""} ${error?.code || ""}`;
  return AUTH_ERROR_PATTERN.test(text);
}

export function createMcpManager({
  workspace,
  clientFactory = null,
  now = () => new Date(),
  secretVault = null,
  oauthState = createMcpState(),
  fetchImpl = fetch,
  oauthRedirectUri = "http://127.0.0.1:8765/oauth/mcp/callback",
} = {}) {
  const clients = new Map();

  async function mutate(fn, audit) {
    const data = await workspace.read();
    if (!data) throw new Error("Workspace not found.");
    if (!Array.isArray(data.mcpConnectors)) data.mcpConnectors = [];
    const result = await fn(data);
    if (audit) appendAudit(data, audit, now().toISOString());
    await workspace.write(data);
    return result;
  }

  function publicConnector(connector) {
    return {
      id: connector.id,
      name: connector.name,
      presetId: connector.presetId || null,
      url: connector.url,
      transport: connector.transport,
      status: connector.status,
      tools: connector.tools || [],
      allowedTools: connector.allowedTools || [],
      scopes: connector.scopes || [],
      usedFor: connector.usedFor || {},
      usedForMap: connector.usedFor || connector.usedForMap || {},
      lastUsedAt: connector.lastUsedAt || connector.lastUsed || null,
      lastUsed: connector.lastUsedAt || connector.lastUsed || null,
      hasTokens: Boolean(connector.tokenRef || connector.tokens),
      lastError: connector.lastError || null,
      connectedAt: connector.connectedAt || null,
    };
  }

  async function readVaultJson(ref) {
    if (!secretVault || !ref) return null;
    try {
      const raw = await secretVault.getSecret(ref);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  async function loadTokens(connector) {
    let stored = connector.tokenRef
      ? await readVaultJson(connector.tokenRef)
      : connector.tokens || null;
    if (!stored) return null;
    const expired =
      stored.expiresAt && stored.expiresAt <= now().getTime() + 60_000;
    if (!expired || !stored.refreshToken || !connector.oauth?.tokenEndpoint)
      return stored;
    const clientSecretPayload = connector.oauth.clientSecretRef
      ? await readVaultJson(connector.oauth.clientSecretRef)
      : null;
    const refreshed = await refreshMcpToken({
      tokenEndpoint: connector.oauth.tokenEndpoint,
      clientId: connector.oauth.clientId,
      clientSecret: clientSecretPayload?.clientSecret || null,
      refreshToken: stored.refreshToken,
      resource: connector.oauth.resource || null,
      fetchImpl,
    });
    stored = {
      ...stored,
      accessToken: refreshed.accessToken,
      refreshToken: refreshed.refreshToken,
      expiresAt: refreshed.expiresAt,
      scope: refreshed.scope || stored.scope || "",
    };
    if (secretVault) {
      let ref = connector.tokenRef;
      if (ref) await secretVault.updateSecret(ref, JSON.stringify(stored));
      else {
        const created = await secretVault.putRaw({
          provider: "mcp",
          label: connector.name || "MCP sign-in",
          secret: JSON.stringify(stored),
        });
        ref = created.id;
      }
      await mutate((data) => {
        const target = data.mcpConnectors.find(
          (item) => item.id === connector.id,
        );
        if (target) {
          target.tokenRef = ref;
          delete target.tokens;
        }
      });
    }
    return stored;
  }

  async function listConnectors() {
    const data = await workspace.read();
    return {
      presets: MCP_PRESETS,
      connectors: (data?.mcpConnectors || []).map(publicConnector),
    };
  }

  async function addConnector({
    presetId = null,
    url = "",
    name = "",
    transport = "streamable-http",
  } = {}) {
    const preset = presetId ? findPreset(presetId) : null;
    const targetUrl = preset?.url || url;
    if (!targetUrl)
      throw new Error("Enter an MCP server URL or choose an available preset.");
    const check = checkSafeMcpUrl(targetUrl);
    if (!check.ok) throw new Error(check.error);
    const connector = {
      id: randomUUID(),
      presetId,
      name: String(name || preset?.name || new URL(targetUrl).hostname).slice(
        0,
        120,
      ),
      url: check.url,
      transport,
      status: "disconnected",
      tools: [],
      allowedTools: [],
      scopes: [],
      usedFor: {},
      usedForMap: {},
      lastUsedAt: null,
      lastUsed: null,
      createdAt: now().toISOString(),
    };
    await mutate(
      (data) => {
        data.mcpConnectors.push(connector);
        return connector;
      },
      {
        actor: "owner",
        action: "mcp_connector_added",
        entityType: "mcp",
        entityId: connector.id,
        details: { url: connector.url, presetId },
      },
    );
    return publicConnector(connector);
  }

  async function attachClient({ connectorId, client = null } = {}) {
    const data = await workspace.read();
    const connector = (data?.mcpConnectors || []).find(
      (item) => item.id === connectorId,
    );
    if (!connector) throw new Error("Connector not found.");
    const check = checkSafeMcpUrl(connector.url);
    if (!check.ok) throw new Error(check.error);
    let active = client;
    if (!active && typeof clientFactory === "function") {
      const tokens = await loadTokens(connector);
      active = await clientFactory({ connector: { ...connector, tokens } });
    }
    if (!active)
      throw new Error(
        "MCP client is not available. Install @modelcontextprotocol/sdk or supply a client.",
      );
    try {
      const listed = await active.listTools();
      const tools = (listed?.tools || listed || [])
        .map((tool) => ({
          name: String(tool.name || tool).slice(0, 120),
          description: String(tool.description || "").slice(0, 300),
          gated: isGatedTool(tool.name),
          inputSchema:
            tool.inputSchema || tool.input_schema || tool.parameters || null,
        }))
        .filter((tool) => tool.name);
      clients.set(connector.id, active);
      return await mutate(
        (next) => {
          const target = next.mcpConnectors.find(
            (item) => item.id === connectorId,
          );
          target.status = "connected";
          target.tools = tools;
          target.connectedAt = now().toISOString();
          target.lastError = null;
          return publicConnector(target);
        },
        {
          actor: "owner",
          action: "mcp_connected",
          entityType: "mcp",
          entityId: connectorId,
          details: { tools: tools.map((tool) => tool.name) },
        },
      );
    } catch (error) {
      await mutate(
        (next) => {
          const target = next.mcpConnectors.find(
            (item) => item.id === connectorId,
          );
          target.status = "error";
          target.lastError = error.message;
        },
        {
          actor: "owner",
          action: "mcp_connect_failed",
          entityType: "mcp",
          entityId: connectorId,
          details: { error: error.message },
        },
      );
      throw error;
    }
  }

  async function startOAuth({ connectorId, redirectUri = null } = {}) {
    if (!oauthState) throw new Error("OAuth state store is not available.");
    const data = await workspace.read();
    const connector = (data?.mcpConnectors || []).find(
      (item) => item.id === connectorId,
    );
    if (!connector) throw new Error("Connector not found.");
    const check = checkSafeMcpUrl(connector.url);
    if (!check.ok) throw new Error(check.error);
    const callback =
      redirectUri || connector.oauth?.redirectUri || oauthRedirectUri;
    const metadata = await discoverOAuthMetadata(connector.url, { fetchImpl });
    const issuer = metadata.issuer || new URL(connector.url).origin;
    let clientId = connector.oauth?.clientId || null;
    let clientSecretRef = connector.oauth?.clientSecretRef || null;
    if (!clientId || connector.oauth?.issuer !== issuer) {
      if (metadata.registration_endpoint) {
        const registered = await registerClient(
          metadata.registration_endpoint,
          {
            redirectUris: [callback],
            fetchImpl,
          },
        );
        clientId = registered.clientId;
        if (registered.clientSecret && secretVault) {
          const created = await secretVault.putRaw({
            provider: "mcp",
            label: `MCP client secret for ${connector.name || connector.url}`,
            secret: JSON.stringify({ clientSecret: registered.clientSecret }),
          });
          clientSecretRef = created.id;
        }
      } else if (!clientId) {
        throw new Error(
          "This server does not offer automatic sign-in registration. It may not support sign-in from local apps.",
        );
      }
    }
    const resource = metadata.resource || connector.url;
    const started = oauthState.start({
      connectorId,
      redirectUri: callback,
      metadata,
      clientId,
      scopes: [],
      resource,
    });
    await mutate(
      (next) => {
        const target = next.mcpConnectors.find(
          (item) => item.id === connectorId,
        );
        if (!target) throw new Error("Connector not found.");
        target.oauth = {
          issuer,
          clientId,
          clientSecretRef,
          tokenEndpoint: metadata.token_endpoint,
          authorizationEndpoint: metadata.authorization_endpoint,
          registrationEndpoint: metadata.registration_endpoint || null,
          resource,
          redirectUri: callback,
        };
        target.status = "signing_in";
        target.lastError = null;
      },
      {
        actor: "owner",
        action: "mcp_oauth_started",
        entityType: "mcp",
        entityId: connectorId,
        details: { issuer },
      },
    );
    return { authorizationUrl: started.authorizeUrl };
  }

  async function connect({
    connectorId,
    client = null,
    redirectUri = null,
  } = {}) {
    try {
      return await attachClient({ connectorId, client });
    } catch (error) {
      const data = await workspace.read();
      const connector = (data?.mcpConnectors || []).find(
        (item) => item.id === connectorId,
      );
      // If the server needs sign-in, start OAuth. Try OAuth discovery for any
      // connection failure when the connector has no stored tokens.
      if (connector && secretVault) {
        const hasTokens = Boolean(connector.tokenRef || connector.tokens);
        if (!hasTokens || isAuthError(error)) {
          try {
            const started = await startOAuth({ connectorId, redirectUri });
            return {
              needsAuthorization: true,
              authorizationUrl: started.authorizationUrl,
              connector: publicConnector(connector),
            };
          } catch (oauthError) {
            // OAuth not supported by this server; re-throw the original error.
          }
        }
      }
      throw error;
    }
  }

  async function finishOAuth({ state, code } = {}) {
    if (!oauthState) throw new Error("OAuth state store is not available.");
    const consumed = oauthState.consume({ state, code });
    if (!consumed.ok) throw new Error(consumed.error);
    const entry = consumed.entry;
    const data = await workspace.read();
    const connector = (data?.mcpConnectors || []).find(
      (item) => item.id === entry.connectorId,
    );
    if (!connector) throw new Error("Connector not found.");
    if (!secretVault)
      throw new Error("Secret vault is not available to store sign-in tokens.");
    const clientSecretPayload = connector.oauth?.clientSecretRef
      ? await readVaultJson(connector.oauth.clientSecretRef)
      : null;
    const tokens = await exchangeMcpCode({
      tokenEndpoint: entry.metadata.token_endpoint,
      clientId: entry.clientId,
      clientSecret: clientSecretPayload?.clientSecret || null,
      code,
      codeVerifier: entry.verifier,
      redirectUri: entry.redirectUri,
      resource: entry.resource || null,
      fetchImpl,
    });
    const stored = {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken || null,
      expiresAt: tokens.expiresAt,
      scope: tokens.scope || "",
      tokenType: tokens.tokenType || "Bearer",
    };
    let tokenRef = connector.tokenRef;
    if (tokenRef) {
      await secretVault.updateSecret(tokenRef, JSON.stringify(stored));
    } else {
      const created = await secretVault.putRaw({
        provider: "mcp",
        label: connector.name || "MCP sign-in",
        secret: JSON.stringify(stored),
      });
      tokenRef = created.id;
    }
    await mutate(
      (next) => {
        const target = next.mcpConnectors.find(
          (item) => item.id === entry.connectorId,
        );
        if (!target) throw new Error("Connector not found.");
        target.tokenRef = tokenRef;
        delete target.tokens;
        target.scopes = String(stored.scope || "")
          .split(/\s+/)
          .filter(Boolean);
      },
      {
        actor: "owner",
        action: "mcp_oauth_completed",
        entityType: "mcp",
        entityId: entry.connectorId,
        details: { scopes: stored.scope },
      },
    );
    const attached = await attachClient({ connectorId: entry.connectorId });
    return { connector: attached };
  }

  async function setAllowedTools({ connectorId, allowedTools = [] } = {}) {
    return mutate(
      (data) => {
        const target = data.mcpConnectors.find(
          (item) => item.id === connectorId,
        );
        if (!target) throw new Error("Connector not found.");
        const known = new Set((target.tools || []).map((tool) => tool.name));
        const valid = [...new Set(allowedTools.map(String))].filter((name) =>
          known.has(name),
        );
        target.allowedTools = valid;
        return publicConnector(target);
      },
      {
        actor: "owner",
        action: "mcp_allow_list_updated",
        entityType: "mcp",
        entityId: connectorId,
        details: { allowedTools },
      },
    );
  }

  async function callTool({
    connectorId,
    toolName,
    args = {},
    approved = false,
    client = null,
  } = {}) {
    const data = await workspace.read();
    const connector = (data?.mcpConnectors || []).find(
      (item) => item.id === connectorId,
    );
    if (!connector) throw new Error("Connector not found.");
    const allowed = connector.allowedTools || [];
    const known = (connector.tools || []).some(
      (tool) => tool.name === toolName,
    );
    if (!known || !allowed.includes(toolName)) {
      await mutate(() => null, {
        actor: "agent",
        action: "mcp_tool_call_denied",
        entityType: "mcp",
        entityId: connectorId,
        details: { toolName, reason: "not-allowed" },
      });
      return {
        ok: false,
        blocked: true,
        error: "Tool is not on the connector allow-list.",
      };
    }
    if (isGatedTool(toolName) && approved !== true) {
      await mutate(() => null, {
        actor: "agent",
        action: "mcp_tool_call_needs_approval",
        entityType: "mcp",
        entityId: connectorId,
        details: { toolName },
      });
      return {
        ok: false,
        blocked: true,
        needsApproval: true,
        error: "This tool needs explicit owner approval before it runs.",
      };
    }
    const active = client || clients.get(connectorId);
    if (!active)
      throw new Error("Connector is not connected. Connect it first.");
    const startedAt = now().toISOString();
    try {
      const result = await active.callTool({ name: toolName, arguments: args });
      await mutate(() => null, {
        actor: approved ? "owner" : "agent",
        action: "mcp_tool_called",
        entityType: "mcp",
        entityId: connectorId,
        details: { toolName, ok: true, approved: Boolean(approved), startedAt },
      });
      return { ok: true, result };
    } catch (error) {
      await mutate(() => null, {
        actor: "agent",
        action: "mcp_tool_call_failed",
        entityType: "mcp",
        entityId: connectorId,
        details: { toolName, error: error.message },
      });
      throw error;
    }
  }

  async function disconnect({ connectorId } = {}) {
    const active = clients.get(connectorId);
    if (active?.close) await active.close().catch(() => {});
    clients.delete(connectorId);
    const data = await workspace.read();
    const existing = (data?.mcpConnectors || []).find(
      (item) => item.id === connectorId,
    );
    if (existing?.tokenRef && secretVault)
      await secretVault.remove(existing.tokenRef).catch(() => {});
    return mutate(
      (next) => {
        const target = next.mcpConnectors.find(
          (item) => item.id === connectorId,
        );
        if (!target) throw new Error("Connector not found.");
        target.status = "disconnected";
        target.tokens = null;
        delete target.tokenRef;
        return publicConnector(target);
      },
      {
        actor: "owner",
        action: "mcp_disconnected",
        entityType: "mcp",
        entityId: connectorId,
      },
    );
  }

  async function markUsed({ connectorId, capability = "jobs" } = {}) {
    return mutate(
      (data) => {
        const target = data.mcpConnectors.find(
          (item) => item.id === connectorId,
        );
        if (!target) throw new Error("Connector not found.");
        target.usedFor = { ...(target.usedFor || {}), [capability]: true };
        target.usedForMap = { ...(target.usedForMap || {}), [capability]: true };
        target.lastUsedAt = now().toISOString();
        target.lastUsed = target.lastUsedAt;
        return publicConnector(target);
      },
      {
        actor: "agent",
        action: "mcp_connector_used",
        entityType: "mcp",
        entityId: connectorId,
        details: { capability },
      },
    );
  }

  return {
    listConnectors,
    addConnector,
    connect,
    startOAuth,
    finishOAuth,
    setAllowedTools,
    callTool,
    disconnect,
    markUsed,
  };
}
