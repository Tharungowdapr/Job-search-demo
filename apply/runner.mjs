import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { selectAdapter } from "./adapters.mjs";
import { checkApplyPolicy } from "./policy.mjs";
import { addAnswer, findAnswer, suggestAnswer } from "../core/answer-bank.mjs";
import { appendAudit } from "../core/audit.mjs";
import { selectedResumeIdForJob } from "../application-resume.mjs";

export function buildFieldPlan(data, job, fields = []) {
  const adapter = selectAdapter(job?.url || "", data.settings || {});
  return fields.map((field) => {
    const label = String(field.label || field.name || "").slice(0, 200);
    const answer = suggestAnswer(label, data, {
      company: job?.company || null,
      ats: adapter.name,
    });
    return {
      label,
      name: field.name || null,
      type: field.type || "text",
      required: field.required !== false,
      value: answer.answer ?? "",
      source: answer.source || "unanswered",
      needsConfirm: Boolean(answer.needsConfirm),
    };
  });
}

async function savePreviewArtifact(dataDir, application) {
  if (!dataDir) return null;
  const dir = path.join(dataDir, "screenshots");
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, `${application.id}.html`);
  const rows = (application.fields || [])
    .map(
      (field) =>
        `<tr><td>${escapeHtml(field.label)}</td><td>${escapeHtml(field.value || "(needs help)")}</td><td>${escapeHtml(field.source)}</td></tr>`,
    )
    .join("");
  await fs.writeFile(
    file,
    `<!doctype html><meta charset="utf-8"><title>Dry-run form preview</title><h1>${escapeHtml(application.jobTitle || "")} — ${escapeHtml(application.company || "")}</h1><table border="1" cellpadding="6">${rows}</table><p>Dry-run preview. No form was submitted.</p>`,
    { mode: 0o600 },
  );
  return file;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Default prepare step: turns digest-approved jobs into application records,
 * fills known fields from confirmed profile/Answer Bank, and asks for help on
 * unknown required fields. Never invents answers.
 */
export function createApplyHandlers({
  workspace,
  dataDir = null,
  now = () => new Date(),
  liveSubmit = null,
} = {}) {
  async function prepare({ payload = {} } = {}) {
    const data = await workspace.read();
    if (!data) return { summary: { skipped: "no-workspace" } };
    const current = now();
    const existing = Array.isArray(data.applications) ? data.applications : [];
    const pendingHelp = existing.find((app) => app.state === "needs_help");
    if (pendingHelp && payload.answer) {
      const target = (pendingHelp.fields || []).find(
        (field) =>
          field.required &&
          !field.value &&
          (pendingHelp.unknownFields || []).includes(field.label),
      );
      if (target) {
        target.value = String(payload.answer);
        target.source = "owner-help-reply";
        pendingHelp.unknownFields = (pendingHelp.unknownFields || []).filter(
          (label) => label !== target.label,
        );
        addAnswer(data, {
          question: target.label,
          answer: String(payload.answer),
          source: "owner-help-reply",
          now: current,
        });
      }
      const remaining = (pendingHelp.fields || []).filter(
        (field) => field.required && !field.value,
      );
      if (!remaining.length) {
        pendingHelp.state = "prepared_dry_run";
        pendingHelp.resolvedAt = current.toISOString();
        data.applications = existing;
        appendAudit(data, {
          actor: "agent",
          action: "application_prepared",
          entityType: "application",
          entityId: pendingHelp.id,
          details: {
            dryRun: Boolean(pendingHelp.dryRun),
            resumedFromHelp: true,
          },
        });
        await workspace.write(data);
        return { summary: { prepared: 1, resumed: pendingHelp.id } };
      }
    }
    const settings = data.settings || {};
    const candidates = (data.jobs || []).filter(
      (job) =>
        !job.demo &&
        job.status === "approved" &&
        !existing.some(
          (app) =>
            app.jobId === job.id &&
            !["rejected", "skipped"].includes(app.state),
        ),
    );
    if (!candidates.length)
      return { summary: { prepared: 0, skipped: "no-approved-jobs" } };
    const fields = data.applicationFields?.[candidates[0].id] ||
      data.settings?.defaultApplicationFields || [
        { label: "Full name", name: "name", required: true },
        { label: "Email", name: "email", required: true },
        { label: "Phone", name: "phone", required: true },
        { label: "LinkedIn profile", name: "linkedin", required: false },
        { label: "Why do you want this role?", name: "why", required: true },
      ];
    const created = [];
    let help = null;
    for (const job of candidates) {
      const adapter = selectAdapter(job.url || "", settings);
      const plan = buildFieldPlan(data, job, fields);
      const unknown = plan.filter(
        (field) =>
          field.required &&
          !field.value &&
          !["file", "checkbox"].includes(field.type),
      );
      const dryRun = settings.applyMode !== "live";
      const application = {
        id: randomUUID(),
        jobId: job.id,
        jobTitle: job.title,
        company: job.company,
        adapter: adapter.name,
        resumeId: selectedResumeIdForJob(
          job.id,
          data.structuredProfile || {},
          data.resumeSelections || {},
        ),
        fields: plan,
        unknownFields: unknown.map((field) => field.label),
        state: unknown.length
          ? "needs_help"
          : dryRun
            ? "prepared_dry_run"
            : "prepared",
        dryRun,
        attempts: 0,
        createdAt: current.toISOString(),
        updatedAt: current.toISOString(),
      };
      application.previewPath = await savePreviewArtifact(dataDir, application);
      existing.push(application);
      created.push(application.id);
      appendAudit(data, {
        actor: "agent",
        action: "application_prepared",
        entityType: "application",
        entityId: application.id,
        details: {
          jobId: job.id,
          adapter: adapter.name,
          dryRun,
          unknownFields: application.unknownFields.length,
        },
      });
      if (unknown.length && !help)
        help = {
          question: `Unknown required field: ${unknown[0].label}`,
          applicationId: application.id,
        };
    }
    data.applications = existing;
    await workspace.write(data);
    if (help)
      return {
        summary: { prepared: created.length, needsHelp: true },
        needsHelp: help,
      };
    return { summary: { prepared: created.length, ids: created } };
  }

  async function apply({ payload = {} } = {}) {
    const data = await workspace.read();
    if (!data) return { summary: { skipped: "no-workspace" } };
    const current = now();
    const settings = data.settings || {};
    const applications = data.applications || [];
    const ready = applications.filter((app) =>
      ["prepared", "prepared_dry_run"].includes(app.state),
    );
    if (!ready.length)
      return { summary: { applied: 0, skipped: "nothing-ready" } };
    const results = [];
    for (const app of ready) {
      const job = (data.jobs || []).find((item) => item.id === app.jobId);
      const adapter = selectAdapter(job?.url || "", settings);
      const policy = checkApplyPolicy({
        data,
        job,
        application: app,
        fields: app.fields || [],
        now: current,
        settings,
        adapter,
      });
      if (!policy.allowed) {
        results.push({
          id: app.id,
          outcome: policy.decision,
          reasons: policy.reasons,
        });
        if (policy.decision === "needs_help") app.state = "needs_help";
        appendAudit(data, {
          actor: "agent",
          action: "application_apply_blocked",
          entityType: "application",
          entityId: app.id,
          details: { reasons: policy.reasons },
        });
        if (policy.decision === "needs_help") {
          data.applications = applications;
          await workspace.write(data);
          return {
            summary: { applied: results.length, needsHelp: true },
            needsHelp: { question: policy.question, applicationId: app.id },
          };
        }
        continue;
      }
      if (app.dryRun) {
        app.state = "dry_run_ready";
        app.dryRunAt = current.toISOString();
        results.push({ id: app.id, outcome: "dry_run_ready" });
        appendAudit(data, {
          actor: "agent",
          action: "application_dry_run",
          entityType: "application",
          entityId: app.id,
          details: { adapter: adapter.name },
        });
        continue;
      }
      if (app.adapter === "workable" || app.adapter === "generic") {
        app.state = "needs_manual";
        app.note = "Fill-only adapter: owner must review and submit.";
        results.push({ id: app.id, outcome: "needs_manual" });
        continue;
      }
      app.attempts = Number(app.attempts || 0) + 1;
      if (typeof liveSubmit === "function") {
        try {
          const submitted = await liveSubmit({ app, job, data });
          app.state = submitted?.ok ? "submitted" : "needs_manual";
          app.submittedAt = submitted?.ok ? current.toISOString() : null;
          app.screenshot = submitted?.screenshot || null;
          results.push({ id: app.id, outcome: app.state });
          appendAudit(data, {
            actor: "agent",
            action: "application_submitted",
            entityType: "application",
            entityId: app.id,
            details: { adapter: adapter.name, ok: Boolean(submitted?.ok) },
          });
        } catch (error) {
          app.state = "needs_manual";
          app.note = error.message;
          results.push({ id: app.id, outcome: "error", error: error.message });
        }
      } else {
        app.state = "needs_manual";
        app.note =
          "Live submission requires the live Playwright runner (not configured).";
        results.push({ id: app.id, outcome: "needs_manual" });
      }
    }
    data.applications = applications;
    await workspace.write(data);
    return { summary: { applied: results.length, results } };
  }

  return { prepare, apply };
}
