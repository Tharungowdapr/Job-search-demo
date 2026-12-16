import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  emptyStructuredProfile,
  validateStructuredProfile,
} from "../profile.mjs";
import {
  buildResumeCacheKey,
  generateResumeDocx,
  generateResumePdf,
} from "../resume-export.mjs";
export async function handleProfile(ctx, req, res, url) {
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
  if (url.pathname === "/api/profile" && req.method === "GET") {
    const data = await readState();
    const profile = data?.structuredProfile || emptyStructuredProfile();
    validateStructuredProfile(profile);
    return send(res, 200, { profile, revision: data?.profileRevision || 0 });
  }
  if (url.pathname === "/api/profile" && req.method === "PUT") {
    const input = await readJson(req, 500_000);
    try {
      validateStructuredProfile(input.profile);
    } catch (error) {
      return send(res, 400, {
        error: `Structured profile is invalid: ${error.message}`,
      });
    }
    const data = await readState();
    if (!data)
      return send(res, 404, {
        error: "Save the workspace before updating the structured profile.",
      });
    const previous = data.structuredProfile || emptyStructuredProfile();
    if (JSON.stringify(previous) !== JSON.stringify(input.profile)) {
      const history = Array.isArray(data.profileHistory)
        ? data.profileHistory
        : [];
      const revision = Number(data.profileRevision || 0) + 1;
      const current = { ...input.profile, updatedAt: new Date().toISOString() };
      validateStructuredProfile(current);
      data.profileHistory = [
        ...history,
        { revision: Number(data.profileRevision || 0), profile: previous },
      ].slice(-20);
      data.profileRevision = revision;
      data.structuredProfile = current;
      await writeState(data);
    }
    return send(res, 200, {
      profile: data.structuredProfile,
      revision: data.profileRevision || 0,
    });
  }
  if (url.pathname === "/api/profile/history" && req.method === "GET") {
    const data = await readState();
    return send(res, 200, {
      revisions: (data?.profileHistory || []).map(({ revision, profile }) => ({
        revision,
        updatedAt: profile.updatedAt,
      })),
    });
  }
  if (url.pathname === "/api/profile/restore" && req.method === "POST") {
    const input = await readJson(req, 5_000);
    if (!Number.isInteger(input.revision) || input.revision < 0)
      return send(res, 400, {
        error: "Choose a valid profile revision number.",
      });
    const data = await readState();
    const target = data?.profileHistory?.find(
      (item) => item.revision === input.revision,
    );
    if (!data || !target)
      return send(res, 404, {
        error: "That profile revision is not available.",
      });
    const currentRevision = Number(data.profileRevision || 0);
    data.profileHistory = [
      ...data.profileHistory,
      {
        revision: currentRevision,
        profile: data.structuredProfile || emptyStructuredProfile(),
      },
    ].slice(-20);
    data.profileRevision = currentRevision + 1;
    data.structuredProfile = {
      ...structuredClone(target.profile),
      updatedAt: new Date().toISOString(),
    };
    validateStructuredProfile(data.structuredProfile);
    await writeState(data);
    return send(res, 200, {
      profile: data.structuredProfile,
      revision: data.profileRevision,
    });
  }
  const resumeExportRoute = url.pathname.match(
    /^\/api\/profile\/resume\.(docx|pdf)$/i,
  );
  if (resumeExportRoute && req.method === "POST") {
    const format = resumeExportRoute[1].toLowerCase();
    const input = await readJson(req, 10_000);
    if (!["sde", "ml", "data"].includes(input.variant))
      return send(res, 400, {
        error: "Choose the SDE, ML or Data resume template.",
      });
    const keywords = Array.isArray(input.jobKeywords)
      ? input.jobKeywords
          .slice(0, 50)
          .map((value) => String(value).slice(0, 80))
      : [];
    const data = await readState();
    if (!data?.structuredProfile)
      return send(res, 404, {
        error: "Save your structured profile before exporting a resume.",
      });
    const job = input.jobId
      ? data.jobs.find((item) => item.id === input.jobId && !item.demo)
      : null;
    if (input.jobId && !job)
      return send(res, 404, {
        error: "Selected real job was not found in the workspace.",
      });
    try {
      const revision = Number(data.profileRevision || 0);
      const cacheKey = buildResumeCacheKey({
        profileRevision: revision,
        jobId: job?.id,
        jobUpdatedAt: job?.updatedAt || "",
        variant: input.variant,
        jobKeywords: keywords,
        profile: data.structuredProfile,
      });
      const cacheDirectory = path.join(DATA_DIR, "resume-exports");
      const cachePath = path.join(cacheDirectory, `${cacheKey}.${format}`);
      await fs.mkdir(cacheDirectory, { recursive: true, mode: 0o700 });
      let bytes;
      try {
        bytes = await fs.readFile(cachePath);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        const generator =
          format === "pdf" ? generateResumePdf : generateResumeDocx;
        bytes = await generator({
          profile: data.structuredProfile,
          variant: input.variant,
          jobKeywords: keywords,
        });
        await fs
          .writeFile(cachePath, bytes, { mode: 0o600, flag: "wx" })
          .catch(async (writeError) => {
            if (writeError.code !== "EEXIST") throw writeError;
            bytes = await fs.readFile(cachePath);
          });
      }
      const mediaType =
        format === "pdf"
          ? "application/pdf"
          : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      res.writeHead(200, {
        "Content-Type": mediaType,
        "Content-Length": bytes.length,
        "Content-Disposition": `attachment; filename="northstar-${input.variant}-resume.${format}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      return res.end(bytes);
    } catch (error) {
      return send(res, 400, {
        error: `Resume export failed: ${error.message}`,
      });
    }
  }
  return false;
}
