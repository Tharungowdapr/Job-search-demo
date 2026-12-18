import {
  aggregateRoleSkills,
  buildStudyPlan,
  computeGaps,
  listInterviews,
  roleFamiliesFor,
} from "../core/prepare.mjs";
import { appendAudit } from "../core/audit.mjs";

export async function handlePrepare(ctx, req, res, url) {
  const { send, readJson, readState, writeState } = ctx;
  if (url.pathname === "/api/prepare/roles" && req.method === "GET") {
    const data = (await readState()) || {};
    return send(res, 200, { roles: roleFamiliesFor(data) });
  }
  if (url.pathname === "/api/prepare/role-skills" && req.method === "GET") {
    const role = String(url.searchParams.get("role") || "").trim();
    const days = Number(url.searchParams.get("days") || 90);
    const data = (await readState()) || {};
    const skills = aggregateRoleSkills({
      jobs: data.jobs || [],
      role,
      days: [30, 90].includes(days) ? days : 90,
      profile: data.structuredProfile || {},
      now: new Date(),
    });
    return send(res, 200, skills);
  }
  if (url.pathname === "/api/prepare/gaps" && req.method === "GET") {
    const role = String(url.searchParams.get("role") || "").trim();
    const days = Number(url.searchParams.get("days") || 90);
    const data = (await readState()) || {};
    const skills = aggregateRoleSkills({
      jobs: data.jobs || [],
      role,
      days: [30, 90].includes(days) ? days : 90,
      profile: data.structuredProfile || {},
      now: new Date(),
    });
    return send(res, 200, { ...skills, gaps: computeGaps(skills) });
  }
  if (url.pathname === "/api/prepare/plan" && req.method === "GET") {
    const role = String(url.searchParams.get("role") || "").trim();
    const data = (await readState()) || {};
    const minutes =
      Number(url.searchParams.get("minutes")) ||
      Number(data.settings?.studyMinutesPerDay) ||
      60;
    const skills = aggregateRoleSkills({
      jobs: data.jobs || [],
      role,
      days: 90,
      profile: data.structuredProfile || {},
      now: new Date(),
    });
    const gaps = computeGaps(skills);
    const saved = (data.prepareProgress?.plan) || null;
    return send(res, 200, {
      ...buildStudyPlan({
        gaps,
        minutesPerDay: minutes,
        days: 7,
        topicsPerDay: Math.max(1, Math.round(minutes / 60)),
      }),
      saved,
      progress: data.prepareProgress || {},
    });
  }
  if (url.pathname === "/api/prepare/interviews" && req.method === "GET") {
    const data = (await readState()) || {};
    return send(res, 200, {
      interviews: listInterviews(data, new Date()),
      calendarConnected: Boolean(data.settings?.googleConnected),
    });
  }
  if (url.pathname === "/api/prepare/interviews" && req.method === "POST") {
    const input = (await readJson(req, 10_000).catch(() => ({}))) || {};
    const company = String(input.company || "").trim().slice(0, 160);
    const role = String(input.role || "").trim().slice(0, 160);
    const at = String(input.at || input.date || "").trim();
    if (!at || Number.isNaN(new Date(at).getTime()))
      return send(res, 400, { error: "Give a valid interview date and time." });
    const data = (await readState()) || {};
    const entry = {
      id: `int-${Date.now().toString(36)}`,
      company,
      role,
      round: String(input.round || "Interview").slice(0, 60),
      at: new Date(at).toISOString(),
      note: String(input.note || "").slice(0, 1000),
      createdAt: new Date().toISOString(),
    };
    data.interviews = [entry, ...(data.interviews || [])].slice(0, 100);
    appendAudit(data, {
      actor: "owner",
      action: "interview_added",
      entityType: "interview",
      entityId: entry.id,
    });
    await writeState(data);
    return send(res, 201, { ok: true, interview: entry });
  }
  if (url.pathname === "/api/prepare/progress" && req.method === "POST") {
    const input = (await readJson(req, 20_000).catch(() => ({}))) || {};
    const data = (await readState()) || {};
    data.prepareProgress ||= {};
    if (Array.isArray(input.doneTopics)) {
      data.prepareProgress.doneTopics = input.doneTopics
        .map(String)
        .slice(0, 100);
    }
    if (input.minutesPerDay) {
      data.settings ||= {};
      data.settings.studyMinutesPerDay = Math.max(
        15,
        Math.min(480, Number(input.minutesPerDay) || 60),
      );
    }
    if (input.preparedInterviewId) {
      data.prepareProgress.prepared ||= {};
      data.prepareProgress.prepared[String(input.preparedInterviewId)] =
        new Date().toISOString();
    }
    data.prepareProgress.updatedAt = new Date().toISOString();
    appendAudit(data, { actor: "owner", action: "prepare_progress_saved" });
    await writeState(data);
    return send(res, 200, { ok: true, progress: data.prepareProgress });
  }
  return false;
}
