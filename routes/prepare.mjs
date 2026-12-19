import {
  aggregateRoleSkills,
  buildStudyPlan,
  computeGaps,
  listInterviews,
  roleFamiliesFor,
} from "../core/prepare.mjs";
import { appendAudit } from "../core/audit.mjs";
import { buildPrepPack, exportPrepPack } from "../interview/prep.mjs";
import { optimizeProfile } from "../core/profile-optimizer.mjs";
import {
  createStudyPlan,
  studyCalendarBlocks,
  studyCoverage,
} from "../interview/study-plan.mjs";

function findInterview(data, id) {
  return (
    listInterviews(data, new Date()).find((item) => String(item.id) === String(id)) ||
    null
  );
}

function relatedJob(data, interview) {
  const company = String(interview.company || "").toLowerCase().trim();
  const role = String(interview.role || interview.title || "")
    .toLowerCase()
    .trim();
  let best = null;
  let bestScore = 0;
  for (const job of data.jobs || []) {
    if (job.demo) continue;
    const jobCompany = String(job.company || "").toLowerCase().trim();
    const title = String(job.title || "").toLowerCase().trim();
    let score = 0;
    if (company && jobCompany && (jobCompany.includes(company) || company.includes(jobCompany)))
      score += 2;
    if (role && title && (role.includes(title) || title.includes(role))) score += 1;
    if (score > bestScore) {
      best = job;
      bestScore = score;
    }
  }
  return best;
}

async function prepFor(data, interview) {
  const job = relatedJob(data, interview);
  const profile = data.structuredProfile || data.profile || {};
  const pack = await buildPrepPack({
    company: interview.company || job?.company || "Company",
    role: interview.role || job?.title || "Software Engineer",
    jobDescription: job?.description || "",
    profile,
    projects: data.structuredProfile?.projects || data.projects || [],
    now: new Date(),
  });
  const plan = createStudyPlan({
    interviewDate: interview.at,
    topics: pack.topics,
    now: new Date(),
  });
  return {
    interview,
    pack,
    plan,
    coverage: studyCoverage(plan),
    calendarBlocks: studyCalendarBlocks(plan),
    jobId: job?.id || null,
    preparedAt: data.prepareProgress?.prepared?.[interview.id] || null,
  };
}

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
  const prepRoute = url.pathname.match(
    /^\/api\/prepare\/interview\/([^/]+)\/prep$/,
  );
  if (prepRoute && req.method === "GET") {
    const data = (await readState()) || {};
    const interview = findInterview(data, decodeURIComponent(prepRoute[1]));
    if (!interview)
      return send(res, 404, { error: "Interview not found." });
    return send(res, 200, await prepFor(data, interview));
  }
  const downloadRoute = url.pathname.match(
    /^\/api\/prepare\/interview\/([^/]+)\/prep\/download$/,
  );
  if (downloadRoute && req.method === "GET") {
    const data = (await readState()) || {};
    const interview = findInterview(data, decodeURIComponent(downloadRoute[1]));
    if (!interview)
      return send(res, 404, { error: "Interview not found." });
    const { pack } = await prepFor(data, interview);
    const format = String(url.searchParams.get("format") || "html").toLowerCase();
    const allowed = ["html", "md", "markdown", "doc", "docx"];
    const file = exportPrepPack(pack, allowed.includes(format) ? format : "html");
    res.writeHead(200, {
      "Content-Type": `${file.mime}; charset=utf-8`,
      "Content-Disposition": `attachment; filename="${file.filename}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(file.content);
    return true;
  }
  const calendarRoute = url.pathname.match(
    /^\/api\/prepare\/interview\/([^/]+)\/calendar$/,
  );
  if (calendarRoute && req.method === "POST") {
    const data = (await readState()) || {};
    const interview = findInterview(
      data,
      decodeURIComponent(calendarRoute[1]),
    );
    if (!interview)
      return send(res, 404, { error: "Interview not found." });
    const { calendarBlocks, plan } = await prepFor(data, interview);
    data.calendarEvents ||= [];
    const existing = new Set(data.calendarEvents.map((event) => event.id));
    let added = 0;
    for (const block of calendarBlocks) {
      const id = `study-${interview.id}-${block.blockId}`;
      if (existing.has(id)) continue;
      const start = new Date(block.startAt);
      data.calendarEvents.push({
        id,
        title: block.title,
        start: block.startAt,
        end: new Date(start.getTime() + block.durationMinutes * 60_000).toISOString(),
        kind: "study",
        source: "northstar-prepare",
        interviewId: interview.id,
      });
      existing.add(id);
      added += 1;
    }
    appendAudit(data, {
      actor: "owner",
      action: "interview_study_blocks_added",
      entityType: "interview",
      entityId: interview.id,
      details: { added },
    });
    await writeState(data);
    return send(res, 200, {
      ok: true,
      added,
      total: calendarBlocks.length,
      plan,
    });
  }
  if (url.pathname === "/api/profile/optimize" && req.method === "GET") {
    const data = (await readState()) || {};
    return send(res, 200, optimizeProfile(data));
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
