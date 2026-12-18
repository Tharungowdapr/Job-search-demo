import { createMcpManager } from "../mcp/manager.mjs";
import { createSdkMcpClient } from "../mcp/sdk-client.mjs";
import { createMcpState } from "../mcp/oauth.mjs";

const oauthState = createMcpState();

function redirectUriFor(req) {
  const host = String(req.headers.host || "");
  const safeHost = /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host)
    ? host
    : `127.0.0.1:${Number(process.env.PORT) > 0 ? Number(process.env.PORT) : 8765}`;
  return `http://${safeHost}/oauth/mcp/callback`;
}

function buildManager(ctx) {
  return createMcpManager({
    workspace: { read: ctx.readState, write: ctx.writeState },
    clientFactory: createSdkMcpClient,
    secretVault: ctx.secretVault || null,
    oauthState,
  });
}

export async function handleMcpCallback(ctx, req, res, url) {
  const redirect = (query) => {
    res.writeHead(302, {
      Location: `/?${query}#settings`,
      "Cache-Control": "no-store",
    });
    res.end();
    return true;
  };
  try {
    if (url.searchParams.get("error")) return redirect("mcp=error");
    const manager = buildManager(ctx);
    await manager.finishOAuth({
      state: url.searchParams.get("state"),
      code: url.searchParams.get("code"),
    });
    return redirect("mcp=connected");
  } catch {
    return redirect("mcp=error");
  }
}

export async function handleMcp(ctx, req, res, url) {
  const { send, readJson } = ctx;
  const manager = buildManager(ctx);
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
    /^\/api\/mcp\/connectors\/([0-9a-f-]{36})\/(connect|authorize|disconnect|tools|call)$/i,
  );
  if (actionRoute && req.method === "POST") {
    const [, id, action] = actionRoute;
    const input = await readJson(req, 50_000).catch(() => ({}));
    try {
      if (action === "connect") {
        const result = await manager.connect({
          connectorId: id,
          redirectUri: redirectUriFor(req),
        });
        return send(
          res,
          200,
          result.needsAuthorization
            ? { ...result, authUrl: result.authorizationUrl, status: "redirect" }
            : { connector: result },
        );
      }
      if (action === "authorize") {
        const started = await manager.startOAuth({
          connectorId: id,
          redirectUri: redirectUriFor(req),
        });
        return send(res, 200, started);
      }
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
