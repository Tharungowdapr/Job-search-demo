import { applyDecisions, verifyApprovalToken } from "../core/approvals.mjs";
import { appendAudit } from "../core/audit.mjs";
import { addAnswer, suggestAnswer } from "../core/answer-bank.mjs";
import { createNotifier } from "../notify/index.mjs";
import { createTaskQueue } from "../agent/queue.mjs";
import path from "node:path";

function html(res, status, title, message) {
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title></head><body style="font-family:system-ui;max-width:560px;margin:4rem auto;padding:0 1rem"><h1>${title}</h1><p>${message}</p><p><a href="/">Open Northstar</a></p></body></html>`,
  );
}

export async function handleApprovals(ctx, req, res, url) {
  const { send, readJson, readState, writeState, DATA_DIR } = ctx;
  if (url.pathname === "/api/jobs/decide" && req.method === "POST") {
    const input = await readJson(req, 50_000);
    const jobIds = Array.isArray(input.jobIds)
      ? input.jobIds.map(String)
      : input.jobId
        ? [String(input.jobId)]
        : [];
    if (!jobIds.length)
      return send(res, 400, { error: "Choose at least one job." });
    const data = await readState();
    if (!data) return send(res, 404, { error: "Workspace not found." });
    const result = applyDecisions(data, {
      jobIds,
      decision: input.decision,
      actor: "owner",
      source: input.source || "ui",
    });
    if (!result.ok) return send(res, 409, { error: result.error });
    await writeState(data);
    return send(res, 200, result);
  }
  if (url.pathname === "/api/approvals/confirm" && req.method === "GET") {
    const token = url.searchParams.get("token") || "";
    const secret = process.env.APPROVAL_LINK_SECRET || "";
    const verified = verifyApprovalToken(token, { secret });
    if (!verified.ok) return html(res, 400, "Link not valid", verified.error);
    const data = await readState();
    if (!data)
      return html(res, 404, "Workspace not found", "No workspace data.");
    const result = applyDecisions(data, {
      jobIds: verified.payload.jobIds,
      decision: verified.payload.action,
      actor: "owner",
      source: "signed-link",
      tokenId: verified.payload.jti,
    });
    if (!result.ok) return html(res, 409, "Link already used", result.error);
    await writeState(data);
    return html(
      res,
      200,
      result.decision === "approve" ? "Jobs approved" : "Jobs skipped",
      `${result.updated.length} job(s) updated. You can close this tab.`,
    );
  }
  if (url.pathname === "/api/digest" && req.method === "GET") {
    const data = await readState();
    return send(res, 200, {
      digest: data?.digest || null,
      digests: (data?.digests || []).slice(0, 10),
    });
  }
  if (url.pathname === "/api/notify/test" && req.method === "POST") {
    const data = await readState();
    const notifier = createNotifier({
      settings: data?.settings?.notifications || {},
      env: process.env,
    });
    const results = await notifier.send({
      title: "Northstar test notification",
      message: "If you see this, notifications are configured.",
      force: true,
      skipQuietHours: true,
    });
    return send(res, 200, { results });
  }
  if (url.pathname === "/api/answer-bank" && req.method === "GET") {
    const data = await readState();
    return send(res, 200, { answers: data?.answerBank || [] });
  }
  if (url.pathname === "/api/answer-bank" && req.method === "POST") {
    const input = await readJson(req, 20_000);
    const data = await readState();
    if (!data) return send(res, 404, { error: "Workspace not found." });
    try {
      const entry = addAnswer(data, {
        question: input.question,
        answer: input.answer,
        scope: input.scope || "global",
        company: input.company || null,
        ats: input.ats || null,
        source: "owner",
        confirmed: input.confirmed !== false,
      });
      await writeState(data);
      return send(res, 201, { answer: entry });
    } catch (error) {
      return send(res, 400, { error: error.message });
    }
  }
  const answerRoute = url.pathname.match(
    /^\/api\/answer-bank\/([0-9a-f-]{36})$/i,
  );
  if (answerRoute && req.method === "DELETE") {
    const data = await readState();
    if (!data) return send(res, 404, { error: "Workspace not found." });
    const before = (data.answerBank || []).length;
    data.answerBank = (data.answerBank || []).filter(
      (entry) => entry.id !== answerRoute[1],
    );
    if (data.answerBank.length === before)
      return send(res, 404, { error: "Answer not found." });
    await writeState(data);
    return send(res, 200, { ok: true });
  }
  if (answerRoute && req.method === "PUT") {
    const input = (await readJson(req, 20_000)) || {};
    const data = await readState();
    if (!data) return send(res, 404, { error: "Workspace not found." });
    const entry = (data.answerBank || []).find(
      (item) => item.id === answerRoute[1],
    );
    if (!entry) return send(res, 404, { error: "Answer not found." });
    if (typeof input.question === "string" && input.question.trim())
      entry.question = input.question.trim().slice(0, 500);
    if (typeof input.answer === "string" && input.answer.trim())
      entry.answer = input.answer.trim().slice(0, 4000);
    if (["global", "company", "ats"].includes(input.scope))
      entry.scope = input.scope;
    if (input.company !== undefined) entry.company = input.company || null;
    if (input.ats !== undefined) entry.ats = input.ats || null;
    if (typeof input.confirmed === "boolean") entry.confirmed = input.confirmed;
    entry.updatedAt = new Date().toISOString();
    appendAudit(data, {
      actor: "owner",
      action: "answer_updated",
      entityType: "answer",
      entityId: entry.id,
    });
    await writeState(data);
    return send(res, 200, { answer: entry });
  }
  if (url.pathname === "/api/agent/needs-help" && req.method === "GET") {
    const queue = createTaskQueue({
      databasePath: path.join(DATA_DIR, "agent.db"),
    });
    try {
      const tasks = queue
        .getStatus()
        .upcoming.filter((task) => task.status === "needs_help");
      const data = await readState();
      return send(res, 200, {
        tasks: tasks.map((task) => ({
          ...task,
          suggested: suggestAnswer(task.last_error || "", data || {}),
        })),
      });
    } finally {
      queue.close();
    }
  }
  return false;
}
