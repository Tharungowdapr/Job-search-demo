import { createMcpManager } from "../mcp/manager.mjs";
import { createSdkMcpClient } from "../mcp/sdk-client.mjs";

export async function handleMcp(ctx, req, res, url) {
  const { send, readJson, readState, writeState } = ctx;
  const workspace = {
    read: readState,
    write: writeState,
  };
  const manager = createMcpManager({
    workspace,
    clientFactory: createSdkMcpClient,
  });
  if (url.pathname === "/api/mcp" && req.method === "GET") {
    try {
      return send(res, 200, await manager.listConnectors());
    } catch (error) {
      return send(res, 500, { error: error.message });
    }
  }
  if (url.pathname === "/api/mcp/connectors" && req.method === "POST") {
    const input = await readJson(req, 10_000);
    try {
      return send(res, 201, {
        connector: await manager.addConnector({
          presetId: input.presetId || null,
          url: input.url || "",
          name: input.name || "",
          transport: input.transport || "streamable-http",
        }),
      });
    } catch (error) {
      return send(res, 400, { error: error.message });
    }
  }
  const actionRoute = url.pathname.match(
    /^\/api\/mcp\/connectors\/([0-9a-f-]{36})\/(connect|disconnect|tools|call)$/i,
  );
  if (actionRoute && req.method === "POST") {
    const [, id, action] = actionRoute;
    const input = await readJson(req, 50_000).catch(() => ({}));
    try {
      if (action === "connect")
        return send(res, 200, {
          connector: await manager.connect({ connectorId: id }),
        });
      if (action === "disconnect")
        return send(res, 200, {
          connector: await manager.disconnect({ connectorId: id }),
        });
      if (action === "tools")
        return send(res, 200, {
          connector: await manager.setAllowedTools({
            connectorId: id,
            allowedTools: Array.isArray(input.allowedTools)
              ? input.allowedTools
              : [],
          }),
        });
      if (action === "call")
        return send(
          res,
          200,
          await manager.callTool({
            connectorId: id,
            toolName: String(input.toolName || ""),
            args: input.args || {},
            approved: input.approved === true,
          }),
        );
    } catch (error) {
      return send(res, 502, { error: error.message });
    }
  }
  return false;
}
