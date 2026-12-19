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
  RUBRIC,
  mockSummary,
  scoreMockAnswer,
  startMockInterview,
} from "../interview/mock.mjs";
import {
  PRACTICE_DIFFICULTIES,
  PRACTICE_ROUNDS,
  questionsFor,
} from "../interview/questions.mjs";
import {
  compareOffers,
  negotiationDraft,
  offerDeadlineReminders,
  parseOfferEmail,
} from "../interview/offer.mjs";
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
  if (url.pathname === "/api/practice/questions" && req.method === "GET") {
    const data = (await readState()) || {};
    const round = PRACTICE_ROUNDS.includes(url.searchParams.get("round"))
      ? url.searchParams.get("round")
      : "coding";
    const difficulty = PRACTICE_DIFFICULTIES.includes(
      url.searchParams.get("difficulty"),
    )
      ? url.searchParams.get("difficulty")
      : "medium";
    return send(res, 200, {
      rounds: PRACTICE_ROUNDS,
      difficulties: PRACTICE_DIFFICULTIES,
      rubric: RUBRIC,
      questions: questionsFor({ round, difficulty, count: 3 }),
      summary: mockSummary(data),
    });
  }
  if (url.pathname === "/api/practice/start" && req.method === "POST") {
    const input = await readJson(req, 10_000);
    const data = (await readState()) || {};
    const round = PRACTICE_ROUNDS.includes(input.round) ? input.round : "coding";
    const difficulty = PRACTICE_DIFFICULTIES.includes(input.difficulty)
      ? input.difficulty
      : "medium";
    const role =
      String(input.role || "Software Engineer").trim().slice(0, 120) ||
      "Software Engineer";
    const question =
      String(input.question || "").trim().slice(0, 500) ||
      questionsFor({ round, difficulty, count: 1 })[0];
    const session = startMockInterview({
      data,
      role,
      round,
      difficulty,
      question,
      now: new Date(),
    });
    appendAudit(data, {
      actor: "owner",
      action: "practice_session_started",
      entityType: "practice",
      entityId: session.id,
      details: { round, difficulty },
    });
    await writeState(data);
    return send(res, 200, {
      sessionId: session.id,
      session,
      question,
      rubric: RUBRIC,
    });
  }
  if (url.pathname === "/api/practice/answer" && req.method === "POST") {
    const input = await readJson(req, 20_000);
    const data = (await readState()) || {};
    const session = (data.mockInterviews || []).find(
      (item) => item.id === input.sessionId,
    );
    if (!session)
      return send(res, 404, { error: "Practice session not found. Start a new one." });
    const answer = String(input.answer || "").trim();
    if (answer.length < 5)
      return send(res, 400, { error: "Type the answer you would give out loud (at least 5 characters)." });
    if (answer.length > 4000)
      return send(res, 400, { error: "Keep the answer under 4000 characters." });
    const record = await scoreMockAnswer({ session, answer, now: new Date() });
    appendAudit(data, {
      actor: "owner",
      action: "practice_answer_scored",
      entityType: "practice",
      entityId: session.id,
      details: { total: record.total },
    });
    await writeState(data);
    const nextQuestion =
      questionsFor({
        round: session.round,
        difficulty: session.difficulty,
        count: 1,
        exclude: (session.answers || []).map((item) => item.question),
      })[0] || null;
    return send(res, 200, {
      record,
      session,
      summary: mockSummary(data),
      nextQuestion,
    });
  }
  if (url.pathname === "/api/practice/summary" && req.method === "GET") {
    const data = (await readState()) || {};
    return send(res, 200, {
      summary: mockSummary(data),
      sessions: (data.mockInterviews || [])
        .slice(-8)
        .reverse()
        .map((session) => ({
          id: session.id,
          role: session.role,
          round: session.round,
          difficulty: session.difficulty,
          question: session.question || "",
          lastScore: session.lastScore ?? null,
          nextReaskAt: session.nextReaskAt || null,
          answers: (session.answers || []).length,
          weakTopics: session.weakTopics || [],
        })),
    });
  }
  if (url.pathname === "/api/offers" && req.method === "GET") {
    const data = (await readState()) || {};
    const offers = data.offers || [];
    return send(res, 200, {
      offers,
      reminders: offerDeadlineReminders(offers, new Date()),
      note: "Offers are stored from the text you paste. Check every number against the real offer letter.",
    });
  }
  if (url.pathname === "/api/offers/parse" && req.method === "POST") {
    const input = await readJson(req, 60_000);
    const data = (await readState()) || {};
    const body = String(input.body || input.text || "").trim();
    if (body.length < 10)
      return send(res, 400, { error: "Paste the offer email text first." });
    const offer = parseOfferEmail({
      company: String(input.company || "").slice(0, 120),
      subject: String(input.subject || "").slice(0, 200),
      body: body.slice(0, 20_000),
      now: new Date(),
    });
    data.offers ||= [];
    data.offers.push(offer);
    data.offers = data.offers.slice(-20);
    appendAudit(data, {
      actor: "owner",
      action: "offer_parsed",
      entityType: "offer",
      entityId: offer.id,
      details: { company: offer.company },
    });
    await writeState(data);
    return send(res, 200, {
      offer,
      offers: data.offers,
      reminders: offerDeadlineReminders(data.offers, new Date()),
    });
  }
  if (url.pathname === "/api/offers/compare" && req.method === "POST") {
    const input = await readJson(req, 60_000);
    const data = (await readState()) || {};
    const offers = Array.isArray(input.offers) ? input.offers : data.offers || [];
    if (!offers.length)
      return send(res, 400, { error: "Add at least one offer first." });
    return send(res, 200, compareOffers(offers));
  }
  if (url.pathname === "/api/offers/negotiation" && req.method === "POST") {
    const input = await readJson(req, 10_000);
    const data = (await readState()) || {};
    const offers = data.offers || [];
    const offer = offers.find((item) => item.id === input.offerId);
    if (!offer) return send(res, 404, { error: "Offer not found." });
    const draft = negotiationDraft({
      offer,
      otherOffers: offers.filter((item) => item.id !== offer.id),
      profile: data.structuredProfile || {},
      projects: data.structuredProfile?.projects || [],
    });
    appendAudit(data, {
      actor: "owner",
      action: "offer_negotiation_drafted",
      entityType: "offer",
      entityId: offer.id,
      details: { autoSend: false },
    });
    await writeState(data);
    return send(res, 200, draft);
  }
  if (url.pathname === "/api/offers/remove" && req.method === "POST") {
    const input = await readJson(req, 5_000);
    const data = (await readState()) || {};
    data.offers = (data.offers || []).filter((item) => item.id !== input.id);
    await writeState(data);
    return send(res, 200, { offers: data.offers });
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
