import { applyDecisions, verifyApprovalToken } from "../core/approvals.mjs";
import { appendAudit } from "../core/audit.mjs";
import { addAnswer, suggestAnswer } from "../core/answer-bank.mjs";
import { createNotifier } from "../notify/index.mjs";
import { createTaskQueue } from "../agent/queue.mjs";
import { getNotificationsConfig } from "../services/app-secrets.mjs";
import { listResumes } from "../resume-store.mjs";
import {
  prepareAndApplyNow,
  queueApplicationWork,
} from "../services/agent-run.mjs";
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
  const notifyOwner = async (payload) => {
    try {
      const current = await readState();
      const notifier = createNotifier({
        settings: await getNotificationsConfig(
          ctx.secretVault,
          current || { settings: {} },
        ),
        env: process.env,
      });
      await notifier.send(payload);
    } catch {
      // A notification failure must never fail the request.
    }
  };
  const runPrepare = (jobIds) =>
    prepareAndApplyNow({
      DATA_DIR,
      readState,
      writeState,
      jobIds,
      notify: notifyOwner,
    });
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
    let queued = null;
    if (result.decision === "approve" && result.updated.length) {
      appendAudit(data, {
        actor: "agent",
        action: "application_work_queued",
        details: { jobs: result.updated.length },
      });
      await writeState(data);
      try {
        queued = await runPrepare(result.updated);
      } catch (error) {
        queued = {
          error: String(error?.message || error).slice(0, 200),
        };
        try {
          queueApplicationWork({ DATA_DIR, jobIds: result.updated });
        } catch {
          // The queue keeps the work for the next daemon tick.
        }
      }
    } else {
      await writeState(data);
    }
    return send(res, 200, { ...result, queued });
  }
  if (url.pathname === "/api/applications/prepare" && req.method === "POST") {
    const input = (await readJson(req, 10_000).catch(() => ({}))) || {};
    const jobId = String(input.jobId || "").trim();
    if (!jobId) return send(res, 400, { error: "Choose a job first." });
    const data = await readState();
    if (!data) return send(res, 404, { error: "Workspace not found." });
    const job = (data.jobs || []).find((item) => item.id === jobId);
    if (!job) return send(res, 404, { error: "Job not found." });
    if (job.status !== "approved") {
      const result = applyDecisions(data, {
        jobIds: [jobId],
        decision: "approve",
        actor: "owner",
        source: "prepare-button",
      });
      if (!result.ok) return send(res, 409, { error: result.error });
    }
    appendAudit(data, {
      actor: "agent",
      action: "application_work_queued",
      entityType: "job",
      entityId: jobId,
    });
    await writeState(data);
    let queued = null;
    try {
      queued = await runPrepare([jobId]);
    } catch (error) {
      queued = { error: String(error?.message || error).slice(0, 200) };
      try {
        queueApplicationWork({ DATA_DIR, jobIds: [jobId] });
      } catch {
        // The queue keeps the work for the next daemon tick.
      }
    }
    return send(res, 200, { ok: true, queued });
  }
  const appAnswersRoute = url.pathname.match(
    /^\/api\/applications\/([0-9a-zA-Z-]+)\/answers$/,
  );
  if (appAnswersRoute && req.method === "POST") {
    const input = (await readJson(req, 50_000).catch(() => ({}))) || {};
    const data = await readState();
    if (!data) return send(res, 404, { error: "Workspace not found." });
    const application = (data.applications || []).find(
      (item) => item.id === appAnswersRoute[1],
    );
    if (!application)
      return send(res, 404, { error: "Application not found." });
    const list = Array.isArray(input.answers) ? input.answers : [];
    if (!list.length)
      return send(res, 400, { error: "Provide at least one answer." });
    application.answers = application.answers || {};
    for (const item of list) {
      const fieldId = String(item.fieldId || item.id || "").trim();
      const value = String(item.value || "").trim().slice(0, 4000);
      if (!fieldId || !value)
        return send(res, 400, { error: "Each answer needs a field and a value." });
      const field = (application.fields || []).find(
        (entry) => entry.id === fieldId || entry.label === fieldId,
      );
      if (field?.options?.length) {
        const allowed = field.options.some(
          (option) =>
            String(option.value || option.label) === value ||
            String(option.label || option.value) === value,
        );
        if (!allowed)
          return send(res, 400, {
            error: `Answer for “${field.label}” must be one of the listed options.`,
          });
      }
      application.answers[fieldId] = {
        value,
        source: "owner",
        savedAt: new Date().toISOString(),
      };
      if (field) {
        field.value = value;
        field.source = "owner-answer";
        field.needsConfirm = false;
      }
      if (item.remember !== false) {
        try {
          addAnswer(data, {
            question: field?.label || fieldId,
            answer: value,
            scope: item.scope || "global",
            company:
              item.scope === "company" ? application.company || null : null,
            ats: item.scope === "ats" ? application.adapter || null : null,
            source: "application-answer",
          });
        } catch {
          // Existing answer is fine.
        }
      }
    }
    application.unknownFields = (application.unknownFields || []).filter(
      (label) =>
        !(application.fields || []).some(
          (field) =>
            (field.id === label || field.label === label) &&
            application.answers?.[field.id || field.label]?.value,
        ),
    );
    const remaining = (application.fields || []).filter(
      (field) => field.required && !field.value,
    );
    if (!remaining.length) application.state = "queued";
    application.updatedAt = new Date().toISOString();
    await writeState(data);
    return send(res, 200, {
      ok: true,
      application,
      remainingFields: remaining.map((field) => field.label),
    });
  }
  const appAnswerRoute = url.pathname.match(
    /^\/api\/applications\/([0-9a-zA-Z-]+)\/answer$/,
  );
  if (appAnswerRoute && req.method === "POST") {
    const input = (await readJson(req, 20_000).catch(() => ({}))) || {};
    const data = await readState();
    if (!data) return send(res, 404, { error: "Workspace not found." });
    const application = (data.applications || []).find(
      (item) => item.id === appAnswerRoute[1],
    );
    if (!application)
      return send(res, 404, { error: "Application not found." });
    const answer = String(input.answer || "")
      .trim()
      .slice(0, 4000);
    if (!answer) return send(res, 400, { error: "Type an answer first." });
    const fields = application.fields || [];
    const label = String(input.label || "").trim();
    const target =
      fields.find((field) => field.label === label) ||
      fields.find(
        (field) =>
          field.required &&
          !field.value &&
          (application.unknownFields || []).includes(field.label),
      );
    if (!target)
      return send(res, 409, {
        error: "This application has no unanswered field.",
      });
    target.value = answer;
    target.source = "owner-answer";
    target.needsConfirm = false;
    application.unknownFields = (application.unknownFields || []).filter(
      (item) => item !== target.label,
    );
    if (input.remember !== false) {
      const scope = ["global", "company", "ats"].includes(input.scope)
        ? input.scope
        : "global";
      try {
        addAnswer(data, {
          question: target.label,
          answer,
          scope,
          company: scope === "company" ? application.company || null : null,
          ats: scope === "ats" ? application.adapter || null : null,
          source: "application-answer",
        });
      } catch {
        // Existing answer is fine.
      }
    }
    const remaining = fields.filter((field) => field.required && !field.value);
    let queued = null;
    if (!remaining.length && application.state === "needs_help") {
      application.state = "prepared";
      application.updatedAt = new Date().toISOString();
      await writeState(data);
      try {
        queued = await runPrepare(application.jobId ? [application.jobId] : []);
      } catch (error) {
        queued = { error: String(error?.message || error).slice(0, 200) };
      }
    }
    appendAudit(data, {
      actor: "owner",
      action: "application_answer_saved",
      entityType: "application",
      entityId: application.id,
    });
    await writeState(data);
    return send(res, 200, {
      ok: true,
      application,
      remainingFields: remaining.map((field) => field.label),
      queued,
    });
  }
  const appHelpRoute = url.pathname.match(
    /^\/api\/applications\/([0-9a-zA-Z-]+)\/help$/,
  );
  if (appHelpRoute && req.method === "GET") {
    const data = await readState();
    if (!data) return send(res, 404, { error: "Workspace not found." });
    const application = (data.applications || []).find(
      (item) => item.id === appHelpRoute[1],
    );
    if (!application)
      return send(res, 404, { error: "Application not found." });
    const job = (data.jobs || []).find((item) => item.id === application.jobId);
    const resumes = await listResumes({ dataDirectory: DATA_DIR });
    const adapter = application.adapter && application.adapter !== "unsupported"
      ? application.adapter
      : null;
    const fields = application.fields || [];
    const missing = [
      ...new Set([
        ...(application.unknownFields || []),
        ...fields
          .filter(
            (field) =>
              field.required &&
              !field.value &&
              !["file", "checkbox", "hidden"].includes(field.type),
          )
          .map((field) => field.label),
      ]),
    ];
    const suggestions = missing.map((label) => {
      const suggested = suggestAnswer(label, data, {
        company: application.company || job?.company || null,
        ats: adapter,
      });
      const source = suggested.source || "none";
      return {
        label,
        answer: suggested.answer || "",
        source,
        confidence: suggested.answer
          ? String(source).startsWith("answer-bank")
            ? "high"
            : "medium"
          : "none",
        needsConfirm: Boolean(suggested.needsConfirm),
      };
    });
    return send(res, 200, {
      application,
      resumes: resumes.map((item) => ({
        id: item.id,
        originalName: item.originalName,
      })),
      suggestions,
      job: job
        ? {
            id: job.id,
            url: job.url || "",
            applyUrl: job.applyUrl || job.url || "",
          }
        : null,
    });
  }
  if (appHelpRoute && req.method === "POST") {
    const input = (await readJson(req, 20_000).catch(() => ({}))) || {};
    const data = await readState();
    if (!data) return send(res, 404, { error: "Workspace not found." });
    const application = (data.applications || []).find(
      (item) => item.id === appHelpRoute[1],
    );
    if (!application)
      return send(res, 404, { error: "Application not found." });
    const action = String(input.action || "note").trim();
    const now = new Date().toISOString();
    const history = Array.isArray(application.history)
      ? application.history
      : [];
    if (action === "manual_applied") {
      application.state = "submitted";
      application.appliedAt = input.date
        ? new Date(`${input.date}T09:00:00`).toISOString()
        : now;
      application.submittedAt = application.appliedAt;
      application.manual = true;
      application.manualNote = String(input.note || "").slice(0, 2000);
      history.push({
        state: "submitted",
        at: now,
        note: `Marked applied manually${application.manualNote ? `: ${application.manualNote}` : ""}`,
      });
      const job = (data.jobs || []).find((j) => j.id === application.jobId);
      if (job) {
        job.status = "applied";
        job.appliedAt = application.appliedAt;
      }
      application.updatedAt = now;
    } else if (action === "skip") {
      application.state = "skipped";
      application.skipReason = String(input.reason || "").slice(0, 1000);
      history.push({ state: "skipped", at: now, note: application.skipReason || "Closed as not applying" });
      application.updatedAt = now;
    } else if (action === "note") {
      application.notes = `${application.notes ? `${application.notes}\n` : ""}${String(input.text || "").slice(0, 4000)}`;
      history.push({ state: application.state, at: now, note: "Owner added information" });
      application.updatedAt = now;
    } else if (action === "override") {
      const resumeId = String(input.resumeId || "").trim();
      if (resumeId) {
        const resumes = await listResumes({ dataDirectory: DATA_DIR });
        if (!resumes.some((item) => item.id === resumeId))
          return send(res, 404, { error: "Resume not found." });
        application.resumeId = resumeId;
      }
      const text =
        typeof input.coverLetterText === "string"
          ? input.coverLetterText.trim().slice(0, 6000)
          : "";
      if (text) {
        application.overrideCoverLetter = text;
        application.coverLetter = {
          ...(application.coverLetter || {}),
          text,
          source: "owner-override",
          wordCount: text.split(/\s+/).filter(Boolean).length,
        };
        for (const field of application.fields || []) {
          if (
            field.value &&
            /why|motivat|cover letter|about you|interest/i.test(field.label || "")
          ) {
            field.value = text;
            field.source = "owner-override";
            field.needsConfirm = false;
          }
        }
      }
      if (input.alternativeApplyUrl !== undefined) {
        const link = String(input.alternativeApplyUrl || "").trim().slice(0, 500);
        if (link && !/^https?:\/\//i.test(link))
          return send(res, 400, {
            error: "The apply link must start with http:// or https://.",
          });
        application.alternativeApplyUrl = link || null;
      }
      application.updatedAt = now;
      history.push({
        state: application.state,
        at: now,
        note: "Owner updated the resume, cover letter or apply link",
      });
    } else if (action === "attachment") {
      const name = String(input.name || "").trim().slice(0, 120);
      const link = String(input.url || "").trim().slice(0, 500);
      if (!name) return send(res, 400, { error: "Give the file or link a name." });
      if (!/^https?:\/\//i.test(link))
        return send(res, 400, {
          error: "The attachment link must start with http:// or https://.",
        });
      const attachment = {
        id: `att-${Date.now().toString(36)}`,
        name,
        url: link,
        addedAt: now,
      };
      application.attachments = [
        ...(application.attachments || []),
        attachment,
      ].slice(0, 20);
      application.updatedAt = now;
      history.push({
        state: application.state,
        at: now,
        note: `Attachment added: ${name}`,
      });
    } else if (action === "continue") {
      const remaining = (application.fields || []).filter(
        (field) => field.required && !field.value,
      );
      if (remaining.length)
        return send(res, 409, {
          error: `Still missing: ${remaining.map((f) => f.label).join(", ")}`,
        });
      application.state = "prepared";
      application.updatedAt = now;
    } else {
      return send(res, 400, { error: "Unknown help action." });
    }
    application.history = history.slice(-40);
    appendAudit(data, {
      actor: "owner",
      action: `application_help_${action}`,
      entityType: "application",
      entityId: application.id,
    });
    await writeState(data);
    let queued = null;
    if (action === "continue") {
      try {
        queued = await runPrepare(application.jobId ? [application.jobId] : []);
      } catch (error) {
        queued = { error: String(error?.message || error).slice(0, 200) };
      }
    }
    return send(res, 200, { ok: true, application, queued });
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
    if (result.decision === "approve" && result.updated.length) {
      try {
        await runPrepare(result.updated);
      } catch {
        try {
          queueApplicationWork({ DATA_DIR, jobIds: result.updated });
        } catch {
          // The queue keeps working on the next tick.
        }
      }
    }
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
      settings: await getNotificationsConfig(
        ctx.secretVault,
        data || { settings: {} },
      ),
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
