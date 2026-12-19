import { SESSION_COOKIE } from "../services/auth.mjs";
import { appendAudit } from "../core/audit.mjs";

export async function handleAuth(ctx, req, res, url) {
  const { send, readJson, readState, writeState, auth } = ctx;
  if (!auth) return false;
  if (url.pathname === "/api/auth/status" && req.method === "GET") {
    return send(res, 200, {
      enabled: auth.enabled,
      authenticated: auth.verifySession(req.headers.cookie),
    });
  }
  if (url.pathname === "/api/auth/login" && req.method === "POST") {
    const input = await readJson(req, 5_000).catch(() => ({}));
    const result = auth.login({ password: input.password, totp: input.totp });
    if (!result.ok) return send(res, 401, { error: result.error });
    if (result.cookie) {
      const cookies = [res.getHeader?.("Set-Cookie"), result.cookie +
        (ctx.isMobileHost?.(req) ? "; Secure" : "")].flat().filter(Boolean);
      res.setHeader("Set-Cookie", cookies);
    }
    const data = await readState().catch(() => null);
    if (data) {
      appendAudit(data, { actor: "owner", action: "login" });
      await writeState(data).catch(() => {});
    }
    return send(res, 200, { ok: true });
  }
  if (url.pathname === "/api/auth/logout" && req.method === "POST") {
    res.setHeader(
      "Set-Cookie",
      `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`,
    );
    return send(res, 200, { ok: true });
  }
  return false;
}
