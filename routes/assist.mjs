import { planAssist } from "../apply/assist.mjs";
import { appendAudit } from "../core/audit.mjs";

function tokenFrom(req) {
  return String(req.headers["x-northstar-assist-token"] || "").trim();
}

export function createAssistGuard(tokenProvider) {
  return function isAssistRequest(req, url) {
    if (url.pathname !== "/api/assist/plan" || req.method !== "POST")
      return false;
    const expected = tokenProvider();
    const provided = tokenFrom(req);
    if (!expected || !provided) return false;
    return (
      expected.length === provided.length &&
      Buffer.from(expected).length === Buffer.from(provided).length &&
      // constant-time compare
      (() => {
        let diff = 0;
        const a = Buffer.from(expected);
        const b = Buffer.from(provided);
        for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
        return diff === 0;
      })()
    );
  };
}

export async function handleAssist(ctx, req, res, url) {
  const { send, readJson, readState, writeState, DATA_DIR } = ctx;
  if (url.pathname !== "/api/assist/plan" || req.method !== "POST")
    return false;
  const input = await readJson(req, 200_000);
  const data = await readState();
  if (!data) return send(res, 404, { error: "Workspace not found." });
  const plan = planAssist({
    url: input.url,
    fields: input.fields || [],
    data: {
      ...data,
      structuredProfile: {
        ...(data.structuredProfile || {}),
        resumeFileHint: "resume",
      },
    },
  });
  if (plan.allowed) {
    appendAudit(data, {
      actor: "owner",
      action: "assist_plan",
      details: {
        url: String(input.url || "").slice(0, 300),
        fills: plan.fills.length,
        unresolved: plan.unresolved.length,
      },
    });
    await writeState(data);
  }
  return send(res, plan.allowed ? 200 : 400, plan);
}
