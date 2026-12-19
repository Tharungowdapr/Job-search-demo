import { stripSecretsFromState } from "../services/app-secrets.mjs";

export async function handleWorkspace(ctx, req, res, url) {
  const {
    send,
    readJson,
    readState,
    writeState,
    recoverInterruptedSubmissions,
    reviewJob,
    emptyStructuredProfile,
    validateStructuredProfile,
  } = ctx;
  if (url.pathname === "/api/data" && req.method === "GET") {
    const data = await recoverInterruptedSubmissions(await readState());
    if (data) {
      data.structuredProfile ||= emptyStructuredProfile();
      validateStructuredProfile(data.structuredProfile);
    }
    return send(res, 200, { data, revision: ctx.workspaceRevision?.(data) ?? null });
  }
  if (url.pathname === "/api/data" && req.method === "PUT") {
    // The workspace includes the whole job list, which can pass 2 MB after a scan.
    const data = await readJson(req, 25_000_000);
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
    stripSecretsFromState(data);
    const header = req.headers?.["x-workspace-revision"];
    if (ctx.versionedWorkspace && header !== "new" &&
        !(typeof header === "string" && /^\d+$/.test(header) && Number.isSafeInteger(Number(header))))
      return send(res, 428, { error: "Reload Northstar before saving this workspace." });
    const revision = await writeState(data, ctx.versionedWorkspace
      ? { expectedRevision: header === "new" ? null : Number(header) }
      : undefined);
    return send(res, 200, {
      ok: true,
      revision: revision ?? null,
      jobs: data.jobs,
      structuredProfile: data.structuredProfile,
      coverLetterDrafts: data.coverLetterDrafts,
      savedAt: new Date().toISOString(),
    });
  }
  return false;
}
