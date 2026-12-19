import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { selectAdapter } from "./adapters.mjs";
import { buildFieldPlan } from "./field-plan.mjs";
import { checkApplyPolicy } from "./policy.mjs";
import { addAnswer, suggestAnswer } from "../core/answer-bank.mjs";
import { appendAudit } from "../core/audit.mjs";
import { selectedResumeIdForJob } from "../application-resume.mjs";
import {
  createTailoredVariant,
  resumeTextFromProfile,
  selectResumeForJob,
} from "../core/resume-library.mjs";
import {
  atsCheck,
  checkTitleAgainstMaster,
  verifyCvFacts,
} from "../core/application-quality.mjs";
import { RESUME_TEMPLATES, generateCoverLetter } from "../profile.mjs";
import { readResume } from "../resume-store.mjs";

function variantForProfile(_profile = {}, job = {}) {
  const text = `${job.title || ""} ${job.description || ""}`.toLowerCase();
  if (
    /(data analyst|data engineer|analytics|business intelligence|\bbi\b|sql)/.test(
      text,
    )
  )
    return "data";
  if (
    /(machine learning|\bml\b|\bai\b|deep learning|nlp|computer vision|data scien)/.test(
      text,
    )
  )
    return "ml";
  return "sde";
}

async function buildApplicationPackage({
  profile = {},
  job = {},
  now = new Date(),
}) {
  const result = {
    resumePick: null,
    tailoredResume: null,
    coverLetter: null,
    checks: { facts: null, title: null, ats: null },
  };
  const structured = profile && profile.schemaVersion === 1 ? profile : null;
  if (!structured) return result;
  try {
    const masterText = resumeTextFromProfile(structured);
    const resumes = [{ id: "master", roleFamily: "master", text: masterText }];
    result.resumePick = await selectResumeForJob({
      job,
      resumes,
      threshold: 70,
    });
    if (result.resumePick?.needsTailor) {
      const variant = createTailoredVariant({ profile: structured, job, now });
      result.tailoredResume = {
        ...variant,
        jobId: job.id || null,
        jobTitle: job.title || "",
        company: job.company || "",
      };
    }
    const variant = variantForProfile(structured, job);
    try {
      result.coverLetter = generateCoverLetter({
        profile: structured,
        job: { title: job.title || "Role", company: job.company || "Company" },
        variant: RESUME_TEMPLATES[variant] ? variant : "sde",
      });
    } catch {
      result.coverLetter = null;
    }
    const documentText = [masterText, result.coverLetter?.text || ""].join(
      "\n\n",
    );
    result.checks.facts = verifyCvFacts({
      text: documentText,
      profile: structured,
    });
    result.checks.title = checkTitleAgainstMaster({
      tailoredText: result.tailoredResume
        ? JSON.stringify(result.tailoredResume.selectedBullets || [])
        : "",
      masterText,
      profile: structured,
    });
    result.checks.ats = atsCheck({
      pdfText: documentText,
      profile: structured,
      job,
      contact: structured.identity || {},
    });
  } catch {
    // Quality checks are advisory here; export and submit re-check strictly.
  }
  return result;
}

async function saveApplicationArtifacts(
  dataDir,
  application,
  job,
  extras = {},
) {
  if (!dataDir) return;
  const dir = path.join(dataDir, "applications", application.id);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const write = (name, content) =>
    fs.writeFile(path.join(dir, name), String(content || ""), { mode: 0o600 });
  await write(
    "posting.txt",
    `${job?.title || ""}\n${job?.company || ""}\n${job?.url || ""}\n\n${job?.description || ""}`,
  );
  await write(
    "answers.json",
    JSON.stringify(
      (application.fields || []).map((field) => ({
        label: field.label,
        value: field.value,
        source: field.source,
      })),
      null,
      2,
    ),
  );
  if (extras.coverLetter) await write("cover-letter.txt", extras.coverLetter);
  if (extras.resumeText) await write("resume.txt", extras.resumeText);
  if (extras.tailored)
    await write(
      "tailored-resume.json",
      JSON.stringify(extras.tailored, null, 2),
    );
  application.artifactsDir = dir;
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
    `<!doctype html><meta charset="utf-8"><title>Form preview</title><h1>${escapeHtml(application.jobTitle || "")} — ${escapeHtml(application.company || "")}</h1><table border="1" cellpadding="6">${rows}</table><p>Preview only. This step does not submit.</p>`,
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
async function defaultLiveSubmit({ app, job, data, dataDir = null }) {
  const {
    prepareApplicationForm,
    refreshApplicationForm,
    submitApplicationForm,
    updateApplicationForm,
    closeApplicationBrowser,
  } = await import("../browser-agent.mjs");
  let sessionId = app.sessionId || null;
  let snapshot = null;
  let resume = app.resume || null;
  if (!resume && app.resumeId && dataDir) {
    resume = await readResume({
      id: app.resumeId,
      dataDirectory: dataDir,
    }).catch(() => null);
  }
  try {
    if (!sessionId) {
      const prepared = await prepareApplicationForm({
        job,
        profile: data.profile || {},
        resume,
      });
      sessionId = prepared.sessionId;
      snapshot = prepared;
    }
    if (!snapshot) {
      try {
        snapshot = await refreshApplicationForm(sessionId, data.profile || {});
      } catch {
        snapshot = null;
      }
    }
    // Replay saved answers/fields onto the (possibly reopened) form by matching
    // a stable fingerprint instead of DOM indices, which change between opens.
    const normalizeFieldPart = (value) =>
      String(value || "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
    const fieldFingerprint = (field) =>
      [
        normalizeFieldPart(field?.label),
        normalizeFieldPart(field?.name),
        String(field?.type || "text").toLowerCase(),
      ].join("|");
    const liveFields = Array.isArray(snapshot?.fields) ? snapshot.fields : [];
    const savedFields = Array.isArray(app.fields) ? app.fields : [];
    const answers = app.answers || {};
    const usedLive = new Set();
    const proposed = [];
    for (const saved of savedFields) {
      if (!saved) continue;
      const answerValue = answers[saved.id || saved.label]?.value;
      const value = String(answerValue ?? saved.value ?? "").trim();
      if (!value) continue;
      const savedFingerprint = fieldFingerprint(saved);
      const live = liveFields.find((candidate) => {
        const key = `${candidate.frameIndex}:${candidate.index}`;
        if (usedLive.has(key)) return false;
        if (["file", "radio", "hidden"].includes(candidate.type)) return false;
        return fieldFingerprint(candidate) === savedFingerprint;
      });
      if (!live) continue;
      usedLive.add(`${live.frameIndex}:${live.index}`);
      proposed.push({
        frameIndex: live.frameIndex,
        index: live.index,
        type: live.type,
        label: live.label,
        value,
      });
    }
    // Also replay any saved answers whose field metadata is missing from app.fields.
    const proposedKeys = new Set(
      proposed.map((item) => `${item.frameIndex}:${item.index}`),
    );
    for (const [key, entry] of Object.entries(answers)) {
      if (!entry?.value) continue;
      const value = String(entry.value).trim();
      if (!value) continue;
      const live = liveFields.find((candidate) => {
        const liveKey = `${candidate.frameIndex}:${candidate.index}`;
        if (proposedKeys.has(liveKey)) return false;
        if (["file", "radio", "hidden"].includes(candidate.type)) return false;
        return (
          candidate.label === key ||
          candidate.name === key ||
          normalizeFieldPart(candidate.label) === normalizeFieldPart(key)
        );
      });
      if (!live) continue;
      proposedKeys.add(`${live.frameIndex}:${live.index}`);
      proposed.push({
        frameIndex: live.frameIndex,
        index: live.index,
        type: live.type,
        label: live.label,
        value,
      });
    }
    if (proposed.length) {
      try {
        snapshot = await updateApplicationForm(
          sessionId,
          data.profile || {},
          proposed,
        );
      } catch {
        // Keep the prepared snapshot if replay fails.
      }
    }
    const unresolved = snapshot?.unresolvedRequired || [];
    if (unresolved.length)
      throw new Error(
        `Required answers are still missing: ${unresolved.join(", ")}`,
      );
    const result = await submitApplicationForm(sessionId);
    return {
      ok: Boolean(result && result.observedSuccess !== false),
      evidence: result?.evidence || null,
    };
  } finally {
    if (sessionId) await closeApplicationBrowser(sessionId).catch(() => {});
  }
}

export function createApplyHandlers({
  workspace,
  dataDir = null,
  now = () => new Date(),
  liveSubmit = null,
  notify = null,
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
        pendingHelp.state = "prepared";
        pendingHelp.resolvedAt = current.toISOString();
        data.applications = existing;
        appendAudit(data, {
          actor: "agent",
          action: "application_prepared",
          entityType: "application",
          entityId: pendingHelp.id,
          details: {
            resumedFromHelp: true,
          },
        });
        await workspace.write(data);
        return { summary: { prepared: 1, resumed: pendingHelp.id } };
      }
    }
    const settings = data.settings || {};
    const requestedIds =
      Array.isArray(payload.jobIds) && payload.jobIds.length
        ? new Set(payload.jobIds.map(String))
        : null;
    const candidates = (data.jobs || []).filter(
      (job) =>
        job.status === "approved" &&
        (!requestedIds || requestedIds.has(String(job.id))) &&
        !existing.some(
          (app) =>
            app.jobId === job.id &&
            !["rejected", "skipped"].includes(app.state),
        ),
    );
    if (!candidates.length)
      return { summary: { prepared: 0, skipped: "no-approved-jobs" } };
    const defaultFields = data.settings?.defaultApplicationFields || [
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
      if (!adapter.supported) {
        const resumeId = selectedResumeIdForJob(
          job.id,
          data.structuredProfile || {},
          {
            ...(data.resumeSelections || {}),
            ...(data.jobResumeSelections || {}),
          },
        );
        const manualApp = {
          id: randomUUID(),
          jobId: job.id,
          jobTitle: job.title,
          company: job.company,
          adapter: adapter.name,
          resumeId: resumeId || null,
          alternativeApplyUrl: job.applyUrl || job.url || null,
          fields: [],
          unknownFields: [],
          state: "needs_manual",
          note: "This posting is not on a supported job board. Apply manually on the employer site; this record tracks it.",
          createdAt: current.toISOString(),
          updatedAt: current.toISOString(),
          history: [{ state: "needs_manual", at: current.toISOString() }],
        };
        existing.push(manualApp);
        job.applicationId = manualApp.id;
        job.status = "review";
        job.updatedAt = current.toISOString();
        created.push(manualApp.id);
        if (typeof notify === "function") {
          try {
            await notify({
              title: `Manual apply: ${job.title || "job"} at ${job.company || "company"}`,
              message:
                "This posting is not on a supported job board. Apply manually on the employer site.",
              priority: 4,
              force: true,
              url: `${String(
                process.env.NORTHSTAR_PUBLIC_URL || "http://127.0.0.1:8765",
              ).replace(/\/$/, "")}/#applications`,
            });
          } catch {
            // A notification failure must never fail preparation.
          }
        }
        appendAudit(data, {
          actor: "agent",
          action: "application_prepared",
          entityType: "application",
          entityId: manualApp.id,
          details: {
            jobId: job.id,
            adapter: adapter.name,
            manual: true,
          },
        });
        continue;
      }
      const fields = data.applicationFields?.[job.id] || defaultFields;
      const plan = buildFieldPlan(data, job, fields);
      const pkg = await buildApplicationPackage({
        profile: data.structuredProfile || {},
        job,
        now: current,
      });
      // Answer "why this role" style fields from the confirmed cover letter only.
      if (pkg.coverLetter?.text) {
        for (const field of plan) {
          if (
            !field.value &&
            /why|motivat|cover letter|about you|interest/i.test(field.label)
          ) {
            field.value = pkg.coverLetter.text;
            field.source = "generated-from-profile";
          }
        }
      }
      const unknown = plan.filter(
        (field) =>
          field.required &&
          !field.value &&
          !["file", "checkbox"].includes(field.type),
      );
      const application = {
        id: randomUUID(),
        jobId: job.id,
        jobTitle: job.title,
        company: job.company,
        adapter: adapter.name,
        resumeId: selectedResumeIdForJob(job.id, data.structuredProfile || {}, {
          ...(data.resumeSelections || {}),
          ...(data.jobResumeSelections || {}),
        }),
        resumedFromMaster: Boolean(pkg.resumePick),
        tailoredResume: pkg.tailoredResume,
        resumeFitScore: pkg.resumePick?.score ?? null,
        coverLetter: pkg.coverLetter
          ? {
              text: pkg.coverLetter.text,
              factIds: pkg.coverLetter.factIds || [],
              wordCount: pkg.coverLetter.wordCount || 0,
            }
          : null,
        checks: pkg.checks,
        fields: plan,
        unknownFields: unknown.map((field) => field.label),
        state: unknown.length ? "needs_help" : "prepared",
        attempts: 0,
        createdAt: current.toISOString(),
        updatedAt: current.toISOString(),
      };
      application.previewPath = await savePreviewArtifact(dataDir, application);
      await saveApplicationArtifacts(dataDir, application, job, {
        coverLetter: pkg.coverLetter?.text || "",
        resumeText: resumeTextFromProfile(data.structuredProfile || {}),
        tailored: pkg.tailoredResume,
      });
      if (pkg.tailoredResume) {
        data.tailoredResumes = [
          {
            id: pkg.tailoredResume.id,
            applicationId: application.id,
            jobId: job.id,
            jobTitle: job.title,
            company: job.company,
            roleFamily: pkg.tailoredResume.roleFamily,
            createdAt: current.toISOString(),
            valid: pkg.tailoredResume.valid,
            unsupportedClaims: pkg.tailoredResume.unsupportedClaims || [],
            diff: pkg.tailoredResume.diff,
            variant: pkg.tailoredResume,
          },
          ...(data.tailoredResumes || []),
        ].slice(0, 40);
      }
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
          unknownFields: application.unknownFields.length,
          tailored: Boolean(pkg.tailoredResume),
          resumeFitScore: application.resumeFitScore,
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
    if (help && typeof notify === "function") {
      try {
        await notify({
          title: `Needs help: ${help.question}`,
          message:
            "An application needs your answers before it can be prepared.",
          priority: 4,
          force: true,
          url: `${String(
            process.env.NORTHSTAR_PUBLIC_URL || "http://127.0.0.1:8765",
          ).replace(/\/$/, "")}/#applications`,
        });
      } catch {
        // A notification failure must never fail preparation.
      }
    }
    if (help)
      return {
        summary: {
          prepared: created.length,
          needsHelp: true,
        },
        needsHelp: help,
      };
    return {
      summary: {
        prepared: created.length,
        ids: created,
      },
    };
  }

  async function apply({ payload = {} } = {}) {
    const data = await workspace.read();
    if (!data) return { summary: { skipped: "no-workspace" } };
    const current = now();
    const settings = data.settings || {};
    const applications = data.applications || [];
    const applyMode = settings.applyMode || data.applyMode || "test";
    if (applyMode === "test") {
      return { summary: { applied: 0, skipped: "test-mode" } };
    }
    const wantedJobIds =
      Array.isArray(payload.jobIds) && payload.jobIds.length
        ? new Set(payload.jobIds.map(String))
        : null;
    const wantedAppIds =
      Array.isArray(payload.applicationIds) && payload.applicationIds.length
        ? new Set(payload.applicationIds.map(String))
        : null;
    const ready = applications.filter(
      (app) =>
        app.state === "approved_to_submit" &&
        app.finalReview?.confirmedAt &&
        app.finalReview.revision === app.revision &&
        !app.submissionPending &&
        (!wantedJobIds || wantedJobIds.has(String(app.jobId))) &&
        (!wantedAppIds || wantedAppIds.has(String(app.id))),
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
        if (policy.decision === "needs_help") {
          app.state = "needs_help";
          const labels = Array.isArray(policy.fields)
            ? policy.fields.filter(Boolean)
            : [];
          if (labels.length)
            app.unknownFields = [
              ...new Set([...(app.unknownFields || []), ...labels]),
            ];
          else if (policy.question)
            app.unknownFields = [
              ...new Set([...(app.unknownFields || []), policy.question]),
            ];
        }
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
        }
        results.push({
          id: app.id,
          outcome: policy.decision,
          reasons: policy.reasons,
          ...(policy.decision === "needs_help"
            ? { question: policy.question }
            : {}),
        });
        continue;
      }
      if (settings.autoSubmitApproved !== true) {
        app.state = "needs_manual";
        app.note = "Auto-submit not approved by owner.";
        results.push({ id: app.id, outcome: "needs_manual" });
        continue;
      }
      if (app.adapter === "workable" || app.adapter === "generic") {
        app.state = "needs_manual";
        app.note = "Fill-only adapter: owner must review and submit.";
        results.push({ id: app.id, outcome: "needs_manual" });
        continue;
      }
      app.attempts = Number(app.attempts || 0) + 1;
      app.state = "needs_manual";
      app.note =
        "Submission outcome is pending. Check the employer page or inbox before retrying.";
      app.submissionPending = true;
      await workspace.write(data);
      {
        try {
          const submit =
            typeof liveSubmit === "function" ? liveSubmit : defaultLiveSubmit;
          const submitted = await submit({ app, job, data, dataDir });
          app.submissionPending = !submitted?.ok;
          app.state = submitted?.ok ? "submitted" : "needs_manual";
          app.submittedAt = submitted?.ok ? current.toISOString() : null;
          app.screenshot = submitted?.screenshot || null;
          if (!submitted?.ok)
            app.note =
              "The employer page showed no clear confirmation. Check the application before any retry.";
          if (submitted?.ok) {
            delete app.note;
            app.evidence = submitted?.evidence || app.evidence || null;
            if (job) {
              job.status = "applied";
              job.appliedAt = current.toISOString();
              if (!job.applicationId) job.applicationId = app.id;
            }
            app.history = [
              ...(Array.isArray(app.history) ? app.history : []),
              {
                state: "submitted",
                at: current.toISOString(),
                note: submitted?.evidence?.confirmationText
                  ? `Confirmation seen: ${submitted.evidence.confirmationText}`
                  : "Submission confirmed on the employer page",
              },
            ].slice(-30);
          }
          results.push({ id: app.id, outcome: app.state });
          appendAudit(data, {
            actor: "agent",
            action: "application_submitted",
            entityType: "application",
            entityId: app.id,
            details: { adapter: adapter.name, ok: Boolean(submitted?.ok) },
          });
          await workspace.write(data);
          if (typeof notify === "function") {
            try {
              await notify({
                title: submitted?.ok
                  ? `Applied: ${job?.title || app.jobTitle || "job"} at ${job?.company || app.company || "company"}`
                  : `Needs review: ${job?.title || app.jobTitle || "job"}`,
                message: submitted?.ok
                  ? `Northstar submitted your application.${submitted?.evidence?.confirmationText ? ` Confirmation: ${submitted.evidence.confirmationText}` : ""}`
                  : "The form was filled but the site did not confirm the submission. Check the application.",
                priority: submitted?.ok ? 3 : 4,
                force: true,
                url: `${String(
                  process.env.NORTHSTAR_PUBLIC_URL || "http://127.0.0.1:8765",
                ).replace(/\/$/, "")}/#applications`,
              });
            } catch {
              // A notification failure must never fail the submission.
            }
          }
        } catch (error) {
          if (error.code === "WORKSPACE_CONFLICT") throw error;
          app.state = app.submissionPending ? "needs_manual" : "needs_help";
          app.note = error.message;
          const invalidMatch = String(error.message || "").match(
            /invalid or missing fields: (.*)$/i,
          );
          if (invalidMatch) {
            const labels = invalidMatch[1]
              .split(",")
              .map((item) => item.trim())
              .filter(Boolean);
            if (labels.length) {
              app.unknownFields = [
                ...new Set([...(app.unknownFields || []), ...labels]),
              ];
              for (const field of app.fields || []) {
                if (labels.includes(field.label)) {
                  field.required = true;
                  field.value = field.value || "";
                  field.status = "needs answer";
                }
              }
            }
          }
          const missingMatch = String(error.message || "").match(
            /Required answers are still missing: (.*)$/i,
          );
          if (missingMatch) {
            const labels = missingMatch[1]
              .split(",")
              .map((item) => item.trim())
              .filter(Boolean);
            if (labels.length)
              app.unknownFields = [
                ...new Set([...(app.unknownFields || []), ...labels]),
              ];
          }
          results.push({
            id: app.id,
            outcome: "needs_help",
            error: error.message,
          });
          data.applications = applications;
          await workspace.write(data);
          continue;
        }
      }
    }
    data.applications = applications;
    await workspace.write(data);
    return {
      summary: {
        applied: results.filter((item) => item.outcome === "submitted").length,
        results,
      },
    };
  }

  return { prepare, apply };
}
