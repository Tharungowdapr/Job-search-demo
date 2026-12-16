import { randomUUID } from "node:crypto";
import { checkSafeMcpUrl } from "./security.mjs";
import { findPreset, MCP_PRESETS } from "./presets.mjs";
import { appendAudit } from "../core/audit.mjs";

const GATED_TOOL_PATTERN =
  /\b(send|delete|remove|apply|submit|post|create|update|purchase|pay|archive|schedule)\b/i;

export function isGatedTool(name = "") {
  const words = String(name)
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim();
  return GATED_TOOL_PATTERN.test(words);
}

export function createMcpManager({
  workspace,
  clientFactory = null,
  now = () => new Date(),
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
      hasTokens: Boolean(connector.tokens),
      lastError: connector.lastError || null,
      connectedAt: connector.connectedAt || null,
    };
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

  async function connect({ connectorId, client = null } = {}) {
    const data = await workspace.read();
    const connector = (data?.mcpConnectors || []).find(
      (item) => item.id === connectorId,
    );
    if (!connector) throw new Error("Connector not found.");
    const check = checkSafeMcpUrl(connector.url);
    if (!check.ok) throw new Error(check.error);
    let active = client;
    if (!active && typeof clientFactory === "function")
      active = await clientFactory({ connector });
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
    return mutate(
      (data) => {
        const target = data.mcpConnectors.find(
          (item) => item.id === connectorId,
        );
        if (!target) throw new Error("Connector not found.");
        target.status = "disconnected";
        target.tokens = null;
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

  return {
    listConnectors,
    addConnector,
    connect,
    setAllowedTools,
    callTool,
    disconnect,
  };
}
