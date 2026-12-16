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
import { extractResumeFacts } from "../resume-parser.mjs";
export async function handleResumes(ctx, req, res, url) {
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
  if (url.pathname === "/api/resumes" && req.method === "GET")
    return send(res, 200, {
      resumes: await listResumes({ dataDirectory: DATA_DIR }),
    });
  if (url.pathname === "/api/resumes" && req.method === "POST") {
    const input = await readJson(
      req,
      Math.ceil(RESUME_LIMITS.maxBytes * 1.5) + 100_000,
    );
    if (
      typeof input.dataBase64 !== "string" ||
      input.dataBase64.length > Math.ceil(RESUME_LIMITS.maxBytes * 1.5)
    )
      return send(res, 413, { error: "Resume file is too large." });
    const bytes = Buffer.from(input.dataBase64, "base64");
    const resume = await saveResume({
      bytes,
      filename: input.name,
      dataDirectory: DATA_DIR,
    });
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
  const resumeRoute = url.pathname.match(
    /^\/api\/resumes\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})(?:\/(extract))?$/i,
  );
  if (resumeRoute?.[2] === "extract" && req.method === "POST") {
    const resume = await readResume({
      id: resumeRoute[1],
      dataDirectory: DATA_DIR,
    });
    if (!resume) return send(res, 404, { error: "Resume not found." });
    try {
      const result = await extractResumeFacts({
        bytes: resume.bytes,
        mediaType: resume.mediaType,
      });
      return send(res, 200, {
        resumeId: resume.id,
        originalName: resume.originalName,
        ...result,
      });
    } catch (error) {
      if (
        error.code === "ERR_MODULE_NOT_FOUND" ||
        error.code === "ERR_PACKAGE_PATH_NOT_EXPORTED"
      )
        return send(res, 503, {
          error:
            "Resume parser packages are not installed. From the app folder, run npm install, then restart Northstar.",
        });
      return send(res, 422, {
        error: error.message || "Could not extract resume text.",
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
