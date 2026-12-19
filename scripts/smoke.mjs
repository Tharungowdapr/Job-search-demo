#!/usr/bin/env node
// End-to-end offline smoke: PDF resume intake -> profile -> scan -> score ->
// digest -> notify (local ntfy fixture server) -> approve via signed link ->
// prepare (needs_help) -> answer saved -> resume -> live apply with the real
// adapter -> confirmation email -> status -> interview email -> calendar + prep.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  applySelectedExtraction,
  buildReviewGroups,
  extractResumeIntake,
} from "../resume-intake.mjs";
import {
  emptyStructuredProfile,
  validateStructuredProfile,
} from "../profile.mjs";
import { createTaskQueue } from "../agent/queue.mjs";
import { createDaemon } from "../agent/daemon.mjs";
import { createApplyHandlers } from "../apply/runner.mjs";
import { createNotifier } from "../notify/index.mjs";
import { applyDecisions, verifyApprovalToken } from "../core/approvals.mjs";
import { processMailMessage } from "../mail/classifier.mjs";
import { buildPrepPackForEvent } from "../services/gmail-sync.mjs";
import { runAdapterSelfTest } from "../apply/adapter-health.mjs";
import {
  GOOGLE_SCOPES,
  buildGoogleAuthUrl,
  createOAuthStateStore,
  exchangeGoogleCode,
  loopbackRedirectUri,
  refreshGoogleToken,
} from "../services/google-oauth.mjs";
import { createMcpManager } from "../mcp/manager.mjs";
import { handlePrepare } from "../routes/prepare.mjs";
import { handleIntake } from "../routes/intake.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "northstar-smoke-"));
const secret = "smoke-secret";
process.env.APPROVAL_LINK_SECRET = secret;

// Local ntfy fixture server (no external network).
const ntfyRequests = [];
const ntfyServer = http.createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    ntfyRequests.push({ url: req.url, body });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
  });
});
await new Promise((resolve) => ntfyServer.listen(0, "127.0.0.1", resolve));
const ntfyPort = ntfyServer.address().port;

let current = new Date("2026-12-16T08:01:00Z");
const clock = () => new Date(current);
const queue = createTaskQueue({
  databasePath: path.join(tempDir, "agent.db"),
});

try {
  // 1. Upload PDF resume -> extracted facts -> auto-filled profile.
  const pdf = await fs.readFile(
    path.join(ROOT, "tests", "fixtures", "resume-minimal.pdf"),
  );
  const intake = await extractResumeIntake({
    bytes: pdf,
    mediaType: "application/pdf",
    filename: "resume-minimal.pdf",
  });
  assert.match(intake.text, /Jane Example/);
  const review = buildReviewGroups({
    extraction: intake.extraction,
    sourceText: intake.text,
    existingProfile: emptyStructuredProfile(),
  });
  const selectedIds = review
    .flatMap((group) => group.items)
    .filter((item) => item.supported)
    .map((item) => item.id);
  assert.ok(selectedIds.includes("identity.email"));
  const { profile } = applySelectedExtraction({
    extraction: intake.extraction,
    selectedIds,
    structuredProfile: emptyStructuredProfile(),
  });
  profile.identity = {
    ...profile.identity,
    fullName: "Jane Example",
    phone: "+91 90000 00000",
    city: "Bengaluru",
    country: "India",
    workAuthorization: "Allowed to work in India",
  };
  profile.links = {
    ...profile.links,
    github: "https://github.com/janeexample",
    linkedin: "https://linkedin.com/in/janeexample",
  };
  profile.skills = [
    {
      id: "skill-python",
      name: "Python",
      group: "Languages",
      proficiency: "advanced",
      tags: ["python"],
    },
    {
      id: "skill-sql",
      name: "SQL",
      group: "Databases",
      proficiency: "advanced",
      tags: ["sql"],
    },
  ];
  profile.projects = [
    {
      id: "proj-pipeline",
      name: "Job search pipeline",
      oneLiner: "Python job tracker with SQLite",
      tags: ["python", "sql", "backend"],
      bullets: [
        {
          id: "b1",
          text: "Built a Python backend service with SQLite storage and REST APIs",
          tags: ["python", "sql", "backend"],
          evidence: "repo",
        },
      ],
    },
  ];
  profile.education = [
    {
      id: "edu-1",
      degree: "B.E. CSE",
      institution: "RVCE",
      university: "VTU",
      graduationYear: "2027",
      score: "8.4 CGPA",
      tags: ["cse"],
      bullets: [],
    },
  ];
  profile.preferences = {
    ...profile.preferences,
    roleFamilies: ["sde-backend"],
    locations: ["Bengaluru", "Remote from India"],
    noticePeriod: "30 days",
  };
  profile.updatedAt = clock().toISOString();
  validateStructuredProfile(profile);
  console.log("PASS resume: PDF parsed and profile auto-filled");

  // 2. Workspace + daemon.
  const job = {
    id: "job-1",
    title: "Junior Backend Engineer",
    company: "Acme",
    location: "Remote from India",
    url: "https://boards.greenhouse.io/acme/jobs/123456",
    description:
      "Entry-level backend role. Build Python APIs and SQL services. Open to candidates in India.",
    compensation: "₹25 LPA per year",
    postedAt: "2026-12-16T01:30:00Z",
  };
  let data = {
    settings: {
      scheduleEnabled: true,
      time: "08:00",
      timezone: "UTC",
      frequency: "daily",
      sources: [{ provider: "ashby", board: "example", company: "Acme" }],
      paused: false,
      scanEnabled: true,
      applyMode: "live",
      autoSubmitApproved: true,
      notifications: {
        ntfyTopic: "smoke-topic",
        ntfyServer: `http://127.0.0.1:${ntfyPort}`,
        channels: { toast: false },
      },
    },
    profile: {
      roles: "backend engineering",
      skills: "Python, SQL",
      location: "Bengaluru, India",
    },
    structuredProfile: profile,
    jobs: [],
    applications: [],
    answerBank: [],
    auditLog: [],
    applicationFields: {
      "job-1": [
        { label: "Full name", name: "name", required: true },
        { label: "Email", name: "email", required: true },
        {
          label: "Which team do you prefer?",
          name: "team",
          required: true,
        },
      ],
    },
  };
  const workspace = {
    async read() {
      return structuredClone(data);
    },
    async write(next) {
      data = structuredClone(next);
    },
  };
  const notifier = createNotifier({
    env: {},
    settings: data.settings.notifications,
    now: clock,
  });
  const handlers = createApplyHandlers({
    workspace,
    dataDir: tempDir,
    now: clock,
    liveSubmit: async () => ({
      ok: true,
      screenshot: "data/screenshots/smoke.png",
    }),
  });
  const daemon = createDaemon({
    workspace,
    queue,
    owner: "smoke",
    notifier,
    clock,
    dataDir: tempDir,
    handlers: {
      discoverJobs: async () => ({ jobs: [job], boards: [] }),
      scanProviders: async () => ({
        summary: { checkedBoards: 1, newJobs: 0, failed: 0, blockedByGuard: 0 },
      }),
      prepare: handlers.prepare,
      apply: handlers.apply,
      retryDelayMs: 0,
    },
  });

  // 3. Run the daily chain.
  const first = await daemon.tick();
  assert.ok(first.scheduled, "daily run scheduled");
  const kinds = first.processed.map((item) => item.kind);
  for (const kind of [
    "fetch",
    "dedupe",
    "eligibility",
    "score",
    "digest",
    "notify",
  ])
    assert.ok(kinds.includes(kind), `chain ran ${kind}`);
  assert.equal(data.jobs.length, 1);
  assert.equal(data.jobs[0].status, "digested");
  assert.ok(data.jobs[0].band === "strong" || data.jobs[0].band === "maybe");
  assert.equal(data.digest.items.length, 1);
  console.log(
    `PASS pipeline: scan -> triage -> score ${data.jobs[0].score} -> digest -> notify`,
  );

  // 4. Notification reached the local ntfy fixture server, with approve link.
  assert.ok(ntfyRequests.length >= 1, "ntfy received a message");
  const digestRequest = JSON.parse(ntfyRequests[0].body);
  const approveAction = (digestRequest.actions || []).find((action) =>
    /Approve/.test(action.label || ""),
  );
  assert.ok(approveAction, "approval action present");
  const token = new URL(approveAction.url).searchParams.get("token");
  const verified = verifyApprovalToken(token, { secret, now: clock().getTime() });
  assert.equal(verified.ok, true);
  const decision = applyDecisions(data, {
    jobIds: verified.payload.jobIds,
    decision: verified.payload.action,
    tokenId: verified.payload.jti,
    now: clock(),
  });
  assert.equal(decision.ok, true);
  assert.equal(data.jobs[0].status, "approved");
  console.log("PASS approval: signed link verified and job approved");

  // 5. Prepare: known fields filled, unknown question raised.
  const prepared = await handlers.prepare({ payload: {} });
  assert.ok(prepared.needsHelp, "unknown required field needs help");
  assert.match(prepared.needsHelp.question, /team/i);
  const app = data.applications[0];
  assert.equal(app.state, "needs_help");
  assert.equal(app.adapter, "greenhouse");
  assert.equal(
    app.fields.find((f) => f.label === "Full name").value,
    "Jane Example",
  );
  console.log("PASS prepare: unknown question sent to owner");

  // 6. Owner answer saved to Answer Bank and task resumes to prepared.
  const resumed = await handlers.prepare({
    payload: {
      question: prepared.needsHelp.question,
      answer: "I prefer the backend platform team.",
    },
  });
  assert.equal(resumed.summary.resumed, app.id);
  assert.ok(data.answerBank.length >= 1);
  assert.equal(data.applications[0].state, "prepared");
  assert.ok(data.applications[0].tailoredResume, "tailored resume created");
  assert.ok(data.applications[0].coverLetter?.text, "cover letter created");
  console.log("PASS resume: answer saved and application prepared");

  // 7. Live apply + real adapter checked on saved fixture HTML.
  const applied = await handlers.apply({});
  assert.equal(applied.summary.applied, 1);
  assert.equal(data.applications[0].state, "submitted");
  const adapterCheck = await runAdapterSelfTest({
    fixturesDir: path.join(ROOT, "fixtures", "adapters"),
    liveProbe: false,
  });
  const greenhouse = (adapterCheck.statuses || []).find(
    (item) => item.name === "greenhouse" || item.adapter === "greenhouse",
  );
  assert.ok(greenhouse, "greenhouse adapter checked");
  assert.notEqual(greenhouse.status, "red");
  console.log(
    `PASS apply: first approval submitted; greenhouse fixture ${greenhouse.status}`,
  );

  // 8. Confirmation email -> status updated to tracking.
  const confirmation = await processMailMessage({
    data,
    now: clock(),
    autoApply: true,
    message: {
      id: "msg-confirm",
      threadId: "thread-acme",
      from: "careers@acme.com",
      subject: "Thank you for applying to Acme",
      body: "We received your application for Junior Backend Engineer at Acme.",
      receivedAt: clock().toISOString(),
    },
  });
  assert.equal(confirmation.classification.category, "application_received");
  assert.equal(confirmation.statusUpdated, true);
  assert.equal(data.applications[0].state, "tracking");
  console.log("PASS mail: confirmation email updated status to tracking");

  // 9. Interview email -> status interview + calendar event + prep pack.
  const interview = await processMailMessage({
    data,
    now: clock(),
    autoApply: true,
    message: {
      id: "msg-interview",
      threadId: "thread-acme",
      from: "recruiting@acme.com",
      subject: "Interview Invite: Junior Backend Engineer at Acme",
      body: "We invite you to a technical interview for the Junior Backend Engineer role at Acme on 2026-12-20 at 14:30 IST. It will take 60 minutes. Join: https://meet.google.com/abc-defg-hij",
      receivedAt: clock().toISOString(),
    },
  });
  assert.equal(interview.classification.category, "interview_invite");
  assert.equal(data.applications[0].state, "interview");
  assert.ok(interview.calendar?.event?.startAt, "calendar event created");
  assert.equal(interview.calendar.event.startAt, "2026-12-20T09:00:00.000Z");
  const prep = await buildPrepPackForEvent({
    data,
    application: data.applications[0],
    event: interview.calendar.event,
    category: "interview_invite",
    now: clock(),
  });
  data.prepPacks = [prep];
  assert.ok(prep.pack.rounds?.coding?.length, "prep pack has questions");
  assert.ok(
    (prep.pack.starStories || []).length >= 1,
    "prep pack has STAR story",
  );
  console.log("PASS interview: calendar event and prep pack created");

  // 10. Google sign-in flow with a mock token endpoint.
  const googleStore = createOAuthStateStore();
  const googleState = googleStore.create({ feature: "smoke" });
  const googleUrl = new URL(
    buildGoogleAuthUrl({
      clientId: "123-smoke.apps.googleusercontent.com",
      redirectUri: loopbackRedirectUri(8765),
      scopes: [GOOGLE_SCOPES.gmailRead, GOOGLE_SCOPES.calendar],
      state: googleState.state,
      codeChallenge: googleState.challenge,
    }),
  );
  assert.equal(googleUrl.searchParams.get("code_challenge_method"), "S256");
  assert.equal(googleUrl.searchParams.get("state"), googleState.state);
  const consumedGoogle = googleStore.consume({
    state: googleState.state,
    code: "mock-code",
  });
  assert.equal(consumedGoogle.ok, true);
  const googleFetch = async () =>
    new Response(
      JSON.stringify({
        access_token: "mock-access",
        refresh_token: "mock-refresh",
        expires_in: 3600,
        scope: "gmail.readonly calendar.events",
      }),
      { status: 200 },
    );
  const googleTokens = await exchangeGoogleCode({
    clientId: "123-smoke.apps.googleusercontent.com",
    clientSecret: "mock-secret",
    code: "mock-code",
    codeVerifier: consumedGoogle.entry.verifier,
    redirectUri: consumedGoogle.entry.redirectUri,
    fetchImpl: googleFetch,
  });
  assert.equal(googleTokens.accessToken, "mock-access");
  const googleRefresh = await refreshGoogleToken({
    clientId: "123-smoke.apps.googleusercontent.com",
    refreshToken: googleTokens.refreshToken,
    fetchImpl: googleFetch,
  });
  assert.equal(googleRefresh.accessToken, "mock-access");
  console.log(
    "PASS google mock: PKCE start, state check, token exchange and refresh",
  );

  // 11. MCP sign-in flow with a mock OAuth server.
  const mcpState = { mcpConnectors: [], auditLog: [] };
  const mcpWorkspace = {
    async read() {
      return structuredClone(mcpState);
    },
    async write(next) {
      Object.assign(mcpState, structuredClone(next));
    },
  };
  const mcpVault = {
    entries: new Map(),
    next: 1,
    async getSecret(id) {
      return this.entries.get(id) || "";
    },
    async putRaw({ secret }) {
      const id = `mock-${this.next++}`;
      this.entries.set(id, secret);
      return { id };
    },
    async updateSecret(id, secret) {
      this.entries.set(id, secret);
    },
  };
  const mcpFetch = async (url) => {
    const target = String(url);
    if (target.includes("oauth-protected-resource"))
      return new Response(
        JSON.stringify({
          authorization_servers: ["https://auth.smoke.example"],
        }),
        { status: 200 },
      );
    if (target.includes("oauth-authorization-server"))
      return new Response(
        JSON.stringify({
          authorization_endpoint: "https://auth.smoke.example/authorize",
          token_endpoint: "https://auth.smoke.example/token",
          registration_endpoint: "https://auth.smoke.example/register",
        }),
        { status: 200 },
      );
    if (target.endsWith("/register"))
      return new Response(JSON.stringify({ client_id: "smoke-client" }), {
        status: 201,
      });
    if (target.endsWith("/token"))
      return new Response(
        JSON.stringify({
          access_token: "mcp-access",
          refresh_token: "mcp-refresh",
          expires_in: 3600,
        }),
        { status: 200 },
      );
    return new Response("{}", { status: 404 });
  };
  const mcpManager = createMcpManager({
    workspace: mcpWorkspace,
    fetchImpl: mcpFetch,
    secretVault: mcpVault,
    clientFactory: async () => ({
      async listTools() {
        return { tools: [{ name: "search_jobs" }] };
      },
    }),
  });
  const mcpConnector = await mcpManager.addConnector({
    url: "https://mcp.smoke.example/mcp",
  });
  const mcpStart = await mcpManager.connect({
    connectorId: mcpConnector.id,
    redirectUri: "http://127.0.0.1:8765/oauth/mcp/callback",
    client: {
      async listTools() {
        throw new Error("401 unauthorized");
      },
    },
  });
  assert.equal(mcpStart.needsAuthorization, true);
  const mcpAuth = new URL(mcpStart.authorizationUrl);
  assert.equal(mcpAuth.searchParams.get("code_challenge_method"), "S256");
  const mcpDone = await mcpManager.finishOAuth({
    state: mcpAuth.searchParams.get("state"),
    code: "smoke-code",
  });
  assert.equal(mcpDone.connector.status, "connected");
  assert.ok(
    mcpDone.connector.tools.some((tool) => tool.name === "search_jobs"),
  );
  console.log(
    "PASS mcp mock: discovery, registration, PKCE, callback and tools",
  );

  // New phase-5 surfaces: optimizer, practice, offers, outreach, prep pack.
  let smokeState = {
    structuredProfile: {
      identity: {
        fullName: "Jane Example",
        email: "jane@example.com",
        phone: "+91 90000 00000",
      },
      summary: "Backend engineer building Python services and job tools.",
      links: { github: "https://github.com/jane", linkedin: "https://linkedin.com/in/jane" },
      skills: [{ name: "Python" }],
      projects: [
        {
          name: "Job Tracker",
          stack: ["Python"],
          links: ["https://github.com/jane/tracker"],
          bullets: [{ text: "Built a Python tracker that cut search time by 50%" }],
        },
      ],
      preferences: {},
    },
    jobs: [
      {
        id: "job-smoke-1",
        company: "Acme",
        title: "Backend Engineer",
        description: "Python and SQL backend services",
        score: 82,
        url: "https://acme.example/jobs/1",
      },
    ],
    auditLog: [],
    contacts: [],
    outreachEvents: [],
    offers: [],
    mockInterviews: [],
  };
  const smokeOut = {};
  const smokeCtx = {
    DATA_DIR: tempDir,
    input: {},
    send: (_res, status, payload) => {
      smokeOut.status = status;
      smokeOut.body = payload;
      return true;
    },
    readJson: async () => smokeCtx.input || {},
    readState: async () => smokeState,
    writeState: async (next) => {
      smokeState = next;
    },
  };
  const callRoute = async (handler, urlPath, method, input) => {
    smokeCtx.input = input || {};
    smokeOut.status = undefined;
    smokeOut.body = undefined;
    await handler(
      smokeCtx,
      { method },
      { writeHead() {}, end() {} },
      new URL(`http://127.0.0.1:8765${urlPath}`),
    );
    return { status: smokeOut.status, body: smokeOut.body };
  };
  const optimizeRes = await callRoute(handlePrepare, "/api/profile/optimize", "GET");
  assert.equal(optimizeRes.status, 200);
  assert.equal(typeof optimizeRes.body.score, "number");
  assert.ok(optimizeRes.body.keywordCoverage);

  const practiceStart = await callRoute(handlePrepare, "/api/practice/start", "POST", {
    role: "Backend Engineer",
    round: "coding",
    difficulty: "medium",
  });
  assert.equal(practiceStart.status, 200);
  const practiceAnswer = await callRoute(handlePrepare, "/api/practice/answer", "POST", {
    sessionId: practiceStart.body.sessionId,
    answer:
      "I would use a hash map for O(n) time, for example I built a tracker and tested edge cases like empty input.",
  });
  assert.equal(practiceAnswer.status, 200);
  assert.ok(practiceAnswer.body.record.total > 0);

  const offerRes = await callRoute(handlePrepare, "/api/offers/parse", "POST", {
    company: "Acme",
    body: "Offer for the Backend Engineer role at Acme. CTC 12 LPA. Joining date: 2027-01-10. Deadline: 2026-12-25.",
  });
  assert.equal(offerRes.status, 200);
  assert.equal(offerRes.body.offer.ctcAnnualInr > 0, true);
  const compareRes = await callRoute(handlePrepare, "/api/offers/compare", "POST", {});
  assert.equal(compareRes.status, 200);
  assert.equal(compareRes.body.winner.company, "Acme");

  const outreachPlan = await callRoute(handleIntake, "/api/outreach/plan", "GET");
  assert.equal(outreachPlan.status, 200);
  assert.ok(outreachPlan.body.plan.targets.some((target) => target.company === "Acme"));
  const outreachDraft = await callRoute(handleIntake, "/api/outreach/drafts", "POST", {
    kind: "recruiter",
    jobId: "job-smoke-1",
    contact: { name: "Ravi" },
  });
  assert.equal(outreachDraft.status, 200);
  assert.equal(outreachDraft.body.autoSend, false);
  assert.match(outreachDraft.body.subject, /Acme/);
  const outreachLogged = await callRoute(handleIntake, "/api/outreach/events", "POST", {
    kind: "recruiter",
    template: "recruiter",
    channel: "linkedin",
    type: "sent",
    jobId: "job-smoke-1",
  });
  assert.equal(outreachLogged.status, 200);
  assert.equal(outreachLogged.body.analytics.totals.sent, 1);

  const addedInterview = await callRoute(handlePrepare, "/api/prepare/interviews", "POST", {
    company: "Acme",
    role: "Backend Engineer",
    round: "Technical",
    at: new Date(Date.now() + 4 * 86_400_000).toISOString(),
  });
  assert.equal(addedInterview.status, 201);
  const interviewId = addedInterview.body.interview?.id || addedInterview.body.id;
  const prepRes = await callRoute(
    handlePrepare,
    `/api/prepare/interview/${encodeURIComponent(interviewId)}/prep`,
    "GET",
  );
  assert.equal(prepRes.status, 200);
  assert.ok(prepRes.body.pack.topics.length > 0);
  const calendarRes = await callRoute(
    handlePrepare,
    `/api/prepare/interview/${encodeURIComponent(interviewId)}/calendar`,
    "POST",
    {},
  );
  assert.equal(calendarRes.status, 200);
  assert.ok(calendarRes.body.added > 0);
  console.log(
    "PASS new tools: optimizer, practice, offers, outreach, prep pack + study blocks",
  );

  console.log("SMOKE OK");
} finally {
  queue.close();
  ntfyServer.close();
  await fs.rm(tempDir, { recursive: true, force: true });
}
