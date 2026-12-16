import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  emptyStructuredProfile,
  validateStructuredProfile,
} from "../profile.mjs";
export async function handleWorkspace(ctx, req, res, url) {
  const {
    send,
    readJson,
    readState,
    writeState,
    DATA_DIR,
    GMAIL_CLIENT_ID,
    secretVault,
    modelRouter,
    recoverInterruptedSubmissions,
    reviewJob,
    mergeJobs,
    normalizeSources,
    emptyStructuredProfile,
    validateStructuredProfile,
  } = ctx;
  if (url.pathname === "/api/data" && req.method === "GET") {
    const data = await recoverInterruptedSubmissions(await readState());
    if (data) {
      data.structuredProfile ||= emptyStructuredProfile();
      validateStructuredProfile(data.structuredProfile);
    }
    return send(res, 200, { data });
  }
  if (url.pathname === "/api/data" && req.method === "PUT") {
    const data = await readJson(req);
    if (
      !data ||
      typeof data !== "object" ||
      !Array.isArray(data.jobs) ||
      !data.profile ||
      !data.settings
    )
      return send(res, 400, { error: "Workspace data shape is invalid." });
    data.structuredProfile ||= emptyStructuredProfile();
    try {
      validateStructuredProfile(data.structuredProfile);
    } catch (error) {
      return send(res, 400, {
        error: `Structured profile is invalid: ${error.message}`,
      });
    }
    if (
      data.coverLetterDrafts !== undefined &&
      (!data.coverLetterDrafts ||
        typeof data.coverLetterDrafts !== "object" ||
        Array.isArray(data.coverLetterDrafts))
    )
      return send(res, 400, {
        error: "Cover letter drafts must be an object keyed by job ID.",
      });
    data.coverLetterDrafts ||= {};
    data.jobs = data.jobs.map((job) => reviewJob(job, data));
    await writeState(data);
    return send(res, 200, {
      ok: true,
      jobs: data.jobs,
      structuredProfile: data.structuredProfile,
      coverLetterDrafts: data.coverLetterDrafts,
      savedAt: new Date().toISOString(),
    });
  }
  return false;
}
