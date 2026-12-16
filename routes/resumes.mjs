import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  saveResume,
  listResumes,
  deleteResume,
  readResume,
  RESUME_LIMITS,
} from "../resume-store.mjs";
import {
  applySelectedExtraction,
  buildReviewGroups,
  extractResumeIntake,
  mapResumeError,
  missingFactQuestions,
} from "../resume-intake.mjs";
import {
  emptyStructuredProfile,
  validateStructuredProfile,
} from "../profile.mjs";
import { addAnswer } from "../core/answer-bank.mjs";
import { appendAudit } from "../core/audit.mjs";

const pendingReviews = new Map();
const REVIEW_TTL_MS = 30 * 60_000;
const MAX_PENDING_REVIEWS = 20;

function prunePendingReviews(now = Date.now()) {
  for (const [id, entry] of pendingReviews)
    if (now - entry.createdAt > REVIEW_TTL_MS) pendingReviews.delete(id);
  while (pendingReviews.size > MAX_PENDING_REVIEWS)
    pendingReviews.delete(pendingReviews.keys().next().value);
}

async function logResumeError(DATA_DIR, error, context = {}) {
  const errorId = `R-${randomUUID().slice(0, 8)}`;
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.appendFile(
      path.join(DATA_DIR, "resume-errors.log"),
      `${JSON.stringify({
        time: new Date().toISOString(),
        errorId,
        ...context,
        message: error?.message || String(error),
        name: error?.name || "Error",
        stack: String(error?.stack || "")
          .split("\n")
          .slice(0, 6)
          .join(" | "),
      })}\n`,
      { mode: 0o600 },
    );
  } catch {
    // Diagnostics logging must never hide the friendly user message.
  }
  return errorId;
}

async function loadModelRoutes(DATA_DIR) {
  try {
    const routes = JSON.parse(
      await fs.readFile(path.join(DATA_DIR, "llm-routes.json"), "utf8"),
    );
    if (!Array.isArray(routes)) return [];
    // Local models first, then cloud routes in the owner's fallback order.
    return [
      ...routes.filter((route) => route?.provider === "ollama"),
      ...routes.filter((route) => route?.provider !== "ollama"),
    ].filter((route) => route && route.provider && route.model);
  } catch (error) {
    if (error.code === "ENOENT") return [];
    return [];
  }
}

function buildCallModel(modelRouter, routes) {
  if (!routes.length || !modelRouter) return null;
  return async ({ system, prompt }) => {
    let lastError = null;
    for (const route of routes) {
      try {
        const result = await modelRouter.completeJson(route, {
          system,
          prompt,
          temperature: 0.1,
        });
        return JSON.stringify(result.value);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new Error("No configured model could read the resume.");
  };
}

async function buildReview({
  data,
  intake,
  resumeId = null,
  resumeName = null,
}) {
  const profile = data?.structuredProfile || emptyStructuredProfile();
  const groups = buildReviewGroups({
    extraction: intake.extraction,
    sourceText: intake.text,
    existingProfile: profile,
  });
  const reviewId = randomUUID();
  prunePendingReviews();
  pendingReviews.set(reviewId, {
    createdAt: Date.now(),
    resumeId,
    resumeName,
    extraction: intake.extraction,
    text: intake.text,
    source: intake.source,
    ocrUsed: intake.ocrUsed,
  });
  const missing = missingFactQuestions({
    structuredProfile: profile,
    profile: data?.profile || {},
  });
  const itemCount = groups.reduce((sum, group) => sum + group.items.length, 0);
  return {
    reviewId,
    resumeId,
    originalName: resumeName,
    text: intake.text,
    textCharacters: intake.textCharacters,
    ocrUsed: intake.ocrUsed,
    source: intake.source,
    warnings: intake.warnings,
    groups,
    itemCount,
    existingConflicts: groups
      .flatMap((group) => group.items)
      .filter((item) => item.conflict)
      .map((item) => ({
        field: item.label,
        existing: item.existing,
        incoming: item.value,
      })),
    missingFacts: missing,
  };
}

function applyMissingAnswers({ data, answers, now = new Date() }) {
  if (!answers || typeof answers !== "object") return [];
  const saved = [];
  const profile = data.structuredProfile || emptyStructuredProfile();
  profile.identity ||= {};
  profile.preferences ||= {};
  data.profile ||= {};
  data.answerBank ||= [];
  const nowIso = now.toISOString();
  const text = (value) =>
    typeof value === "string" ? value.trim().slice(0, 300) : "";
  const storeAnswer = (question, answer, source = "resume-review") => {
    if (!answer) return;
    try {
      addAnswer(data, { question, answer, scope: "global", source, now });
    } catch {
      // An answer that is already stored is fine.
    }
    saved.push({ question, answer });
  };

  const workAuth = text(answers.workAuthorization);
  if (workAuth) {
    if (!profile.identity.workAuthorization) {
      profile.identity.workAuthorization = workAuth;
      profile.factSources = profile.factSources || {};
      profile.factSources["identity.workAuthorization"] = {
        type: "user",
        confirmedAt: nowIso,
        reference: "Answered during resume review",
      };
    }
    storeAnswer(
      "Are you legally authorized to work in your target country?",
      workAuth,
    );
  }
  const notice = text(answers.noticePeriod);
  if (notice) {
    if (!profile.preferences.noticePeriod)
      profile.preferences.noticePeriod = notice;
    storeAnswer("What is your notice period?", notice);
  }
  const expectedCtc = text(answers.expectedCtc);
  if (expectedCtc) {
    if (!data.profile.expectedCtc) data.profile.expectedCtc = expectedCtc;
    storeAnswer("What is your expected CTC or salary?", expectedCtc);
  }
  const relocation = text(answers.relocation).toLowerCase();
  if (relocation) {
    if (["yes", "y", "true", "open", "willing"].includes(relocation))
      profile.preferences.relocation = true;
    else if (["no", "n", "false", "not open"].includes(relocation))
      profile.preferences.relocation = false;
    storeAnswer("Are you open to relocation?", relocation);
  }
  data.structuredProfile = profile;
  return saved;
}

function saveProfileRevision(data, nextProfile) {
  const previous = data.structuredProfile || emptyStructuredProfile();
  if (JSON.stringify(previous) === JSON.stringify(nextProfile)) return false;
  const history = Array.isArray(data.profileHistory) ? data.profileHistory : [];
  const revision = Number(data.profileRevision || 0);
  data.profileHistory = [...history, { revision, profile: previous }].slice(
    -20,
  );
  data.profileRevision = revision + 1;
  data.structuredProfile = {
    ...nextProfile,
    updatedAt: new Date().toISOString(),
  };
  validateStructuredProfile(data.structuredProfile);
  return true;
}

export async function handleResumes(ctx, req, res, url) {
  const { send, readJson, readState, writeState, DATA_DIR, modelRouter } = ctx;
  if (url.pathname === "/api/resumes" && req.method === "GET")
    return send(res, 200, {
      resumes: await listResumes({ dataDirectory: DATA_DIR }),
    });
  if (url.pathname === "/api/resumes" && req.method === "POST") {
    const input = await readJson(
      req,
      Math.ceil(RESUME_LIMITS.maxBytes * 1.5) + 100_000,
    ).catch(() => null);
    if (!input)
      return send(res, 400, {
        error: "The upload is too large. Use a PDF or DOCX up to 10 MB.",
        canPaste: true,
      });
    if (
      typeof input.dataBase64 !== "string" ||
      input.dataBase64.length > Math.ceil(RESUME_LIMITS.maxBytes * 1.5)
    )
      return send(res, 413, {
        error:
          "This file is larger than 10 MB. Upload a smaller PDF or DOCX, or paste your resume text below.",
        code: "file_too_large",
        canPaste: true,
      });
    const bytes = Buffer.from(input.dataBase64, "base64");
    if (bytes.length > RESUME_LIMITS.maxBytes)
      return send(res, 413, {
        error:
          "This file is larger than 10 MB. Upload a smaller PDF or DOCX, or paste your resume text below.",
        code: "file_too_large",
        canPaste: true,
      });
    let resume;
    try {
      resume = await saveResume({
        bytes,
        filename: input.name,
        dataDirectory: DATA_DIR,
      });
    } catch (error) {
      return send(res, 400, {
        error:
          error.message?.includes("exceeds") || error.message?.includes("size")
            ? "This file is larger than 10 MB. Upload a smaller PDF or DOCX, or paste your resume text below."
            : "Upload a PDF or DOCX resume, or paste your resume text below.",
        canPaste: true,
      });
    }
    return send(res, 201, {
      resume: {
        id: resume.id,
        name: resume.originalName,
        size: resume.size,
        mediaType: resume.mediaType,
        uploadedAt: resume.addedAt,
      },
    });
  }

  // Pasted-text fallback: same pipeline, no file needed.
  if (url.pathname === "/api/resumes/extract-text" && req.method === "POST") {
    const input = await readJson(req, 400_000).catch(() => ({}));
    const text = typeof input.text === "string" ? input.text : "";
    if (text.trim().length < 20)
      return send(res, 400, {
        error: "Paste your full resume text (at least a few lines).",
        canPaste: true,
      });
    const data = await readState();
    try {
      const routes = await loadModelRoutes(DATA_DIR);
      const intake = await extractResumeIntake({
        text,
        callModel: buildCallModel(modelRouter, routes),
      });
      const review = await buildReview({
        data,
        intake,
        resumeId: input.resumeId || null,
        resumeName: input.name || "Pasted resume text",
      });
      return send(res, 200, review);
    } catch (error) {
      const friendly = mapResumeError(error);
      const errorId =
        friendly.code === "resume_unreadable"
          ? await logResumeError(DATA_DIR, error, { step: "extract-text" })
          : null;
      return send(res, friendly.status, {
        error: friendly.message,
        code: friendly.code,
        canPaste: true,
        errorId,
      });
    }
  }

  const reviewApplyRoute = url.pathname.match(
    /^\/api\/resume-reviews\/([0-9a-f-]{36})\/apply$/i,
  );
  if (reviewApplyRoute && req.method === "POST") {
    prunePendingReviews();
    const pending = pendingReviews.get(reviewApplyRoute[1]);
    if (!pending)
      return send(res, 404, {
        error:
          "This resume review has expired. Upload the resume again or paste your text.",
      });
    const input = await readJson(req, 100_000).catch(() => ({}));
    const data = await readState();
    if (!data) return send(res, 404, { error: "Workspace not found." });
    const selected = Array.isArray(input.selected)
      ? input.selected.map(String).slice(0, 500)
      : [];
    const existing = data.structuredProfile || emptyStructuredProfile();
    let merged;
    try {
      merged = applySelectedExtraction({
        extraction: pending.extraction,
        selectedIds: selected,
        structuredProfile: existing,
      });
    } catch (error) {
      const errorId = await logResumeError(DATA_DIR, error, {
        step: "apply-review",
      });
      return send(res, 422, {
        error:
          "Those details could not be saved to your profile. Clear one or two fields and try again.",
        errorId,
      });
    }
    const changed = saveProfileRevision(data, merged.profile);
    const savedAnswers = applyMissingAnswers({
      data,
      answers: input.answers,
    });
    if (pending.resumeId) {
      data.profile ||= {};
      data.profile.activeResumeId = pending.resumeId;
      data.profile.resume = pending.resumeName || data.profile.resume || "";
    }
    appendAudit(data, {
      actor: "owner",
      action: "resume_review_saved",
      entityType: "resume",
      entityId: pending.resumeId || reviewApplyRoute[1],
      details: {
        selected: selected.length,
        accepted: merged.accepted.length,
        conflicts: merged.conflicts.length,
        source: pending.source,
        answers: savedAnswers.length,
      },
    });
    await writeState(data);
    pendingReviews.delete(reviewApplyRoute[1]);
    const missing = missingFactQuestions({
      structuredProfile: data.structuredProfile,
      profile: data.profile || {},
    });
    return send(res, 200, {
      ok: true,
      saved: changed,
      profile: data.structuredProfile,
      accepted: merged.accepted,
      conflicts: merged.conflicts,
      lowConfidence: merged.lowConfidence,
      savedAnswers,
      missingFacts: missing,
    });
  }

  const resumeRoute = url.pathname.match(
    /^\/api\/resumes\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})(?:\/(extract))?$/i,
  );
  if (resumeRoute?.[2] === "extract" && req.method === "POST") {
    const resume = await readResume({
      id: resumeRoute[1],
      dataDirectory: DATA_DIR,
    });
    if (!resume) return send(res, 404, { error: "Resume not found." });
    const data = await readState();
    try {
      const routes = await loadModelRoutes(DATA_DIR);
      const intake = await extractResumeIntake({
        bytes: resume.bytes,
        mediaType: resume.mediaType,
        filename: resume.originalName,
        callModel: buildCallModel(modelRouter, routes),
      });
      const review = await buildReview({
        data,
        intake,
        resumeId: resume.id,
        resumeName: resume.originalName,
      });
      return send(res, 200, review);
    } catch (error) {
      const friendly = mapResumeError(error);
      if (
        error.code === "ERR_MODULE_NOT_FOUND" ||
        error.code === "ERR_PACKAGE_PATH_NOT_EXPORTED"
      ) {
        const errorId = await logResumeError(DATA_DIR, error, {
          step: "extract",
          resumeId: resume.id,
        });
        return send(res, 503, {
          error:
            "Resume reading packages are missing. Run npm install in the app folder, restart Northstar, or paste your resume text below.",
          code: "packages_missing",
          canPaste: true,
          errorId,
        });
      }
      const errorId =
        friendly.code === "resume_unreadable"
          ? await logResumeError(DATA_DIR, error, {
              step: "extract",
              resumeId: resume.id,
            })
          : null;
      return send(res, friendly.status, {
        error: friendly.message,
        code: friendly.code,
        canPaste: true,
        errorId,
      });
    }
  }
  if (resumeRoute && !resumeRoute[2] && req.method === "GET") {
    const resume = await readResume({
      id: resumeRoute[1],
      dataDirectory: DATA_DIR,
    });
    if (!resume) return send(res, 404, { error: "Resume not found." });
    res.writeHead(200, {
      "Content-Type": resume.mediaType,
      "Content-Length": resume.bytes.length,
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(resume.originalName)}`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    return res.end(resume.bytes);
  }
  if (resumeRoute && !resumeRoute[2] && req.method === "DELETE") {
    const result = await deleteResume({
      id: resumeRoute[1],
      dataDirectory: DATA_DIR,
    });
    if (!result.deleted) return send(res, 404, { error: "Resume not found." });
    return send(res, 200, { ok: true });
  }
  return false;
}
