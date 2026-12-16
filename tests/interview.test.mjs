import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPrepPack,
  exportPrepPack,
  prepPackToHtml,
  prepPackToMarkdown,
} from "../interview/prep.mjs";
import {
  heuristicScoreAnswer,
  mockSummary,
  scoreMockAnswer,
  startMockInterview,
} from "../interview/mock.mjs";
import {
  completeStudyBlock,
  createStudyPlan,
  rebalanceStudyPlan,
  studyCalendarBlocks,
  studyCoverage,
} from "../interview/study-plan.mjs";
import {
  compareOffers,
  negotiationDraft,
  offerDeadlineReminders,
  parseOfferEmail,
} from "../interview/offer.mjs";

const profile = {
  fullName: "Asha Rao",
  skills: ["Python", "FastAPI", "PostgreSQL"],
};
const projects = [
  {
    name: "Resume Ranker",
    oneLiner: "RAG pipeline",
    tags: ["python", "rag"],
    link: "https://github.com/asha/ranker",
  },
  {
    name: "Campus Queue",
    oneLiner: "Realtime queue",
    tags: ["react", "node.js"],
  },
  { name: "Notes Search", oneLiner: "Vector search", tags: ["python"] },
];

test("prep pack generation uses a mock model and exports PDF-ready and Word-ready files", async () => {
  let promptSeen = "";
  const model = async ({ task, prompt }) => {
    promptSeen = `${task} ${prompt}`;
    return {
      topics: ["dsa", "backend", "rag"],
      questions: {
        coding: ["Implement an LRU cache."],
        system_ml: ["Design a RAG service."],
      },
      questionsToAsk: ["How is the on-call rotation?"],
    };
  };
  const pack = await buildPrepPack({
    company: "Acme",
    role: "Backend Engineer",
    jobDescription: "Python FastAPI backend with RAG search.",
    profile,
    projects,
    model,
    approvedUrls: ["https://acme.test/about"],
    fetchPage: async () => "Acme builds hiring tools.",
    now: new Date("2026-12-16T09:00:00Z"),
  });
  assert.match(promptSeen, /prep_pack/);
  assert.deepEqual(pack.topics, ["dsa", "backend", "rag"]);
  assert.deepEqual(pack.rounds.coding, ["Implement an LRU cache."]);
  assert.ok(pack.rounds.recruiter.length >= 3);
  assert.deepEqual(pack.questionsToAsk, ["How is the on-call rotation?"]);
  assert.equal(pack.starStories.length, 3);
  assert.equal(pack.starStories[0].title, "Resume Ranker");
  assert.ok(pack.starStories.every((story) => story.sourceProject));
  assert.equal(pack.publicPages.length, 1);
  assert.match(pack.cheatSheet, /Acme — Backend Engineer/);

  const md = prepPackToMarkdown(pack);
  assert.match(md, /Interview prep: Acme/);
  assert.match(md, /Implement an LRU cache/);
  const html = prepPackToHtml(pack);
  assert.match(html, /<h1>Interview prep/);
  const pdfReady = exportPrepPack(pack, "html");
  assert.match(pdfReady.filename, /\.html$/);
  assert.match(pdfReady.note, /print to PDF/i);
  const word = exportPrepPack(pack, "docx");
  assert.match(word.filename, /\.docx$/);
  assert.equal(word.mime, "application/msword");
});

test("mock interview scores answers against rubric and schedules spaced re-asks", async () => {
  const now = new Date("2026-12-16T09:00:00Z");
  const data = {};
  const session = startMockInterview({
    data,
    role: "Backend Engineer",
    round: "coding",
    difficulty: "medium",
    question: "Solve two-sum and explain complexity and edge cases.",
    now,
  });
  const good = await scoreMockAnswer({
    session,
    answer:
      "I would use a hash map in one pass. For example, in my project I checked each value and stored the index. Time complexity is O(n), space O(n). Edge cases: empty array and duplicate values.",
    now,
  });
  assert.ok(good.total >= 70, `expected >=70, got ${good.total}`);
  assert.ok(good.scores.correctness >= 3);
  assert.equal(session.answers.length, 1);
  assert.equal(session.nextReaskAt, "2026-12-17T09:00:00.000Z");

  const modelGrader = async () => ({
    scores: { clarity: 2, correctness: 3, depth: 2, examples: 1 },
    feedback: ["Be more concise."],
    weakTopics: ["trade-off"],
  });
  const weak = await scoreMockAnswer({
    session: { ...session, answers: [], question: "Design a cache." },
    answer: "A cache stores things.",
    model: modelGrader,
    now,
  });
  assert.deepEqual(weak.scores, {
    clarity: 2,
    correctness: 3,
    depth: 2,
    examples: 1,
  });
  assert.equal(weak.total, 40);
  assert.deepEqual(weak.feedback, ["Be more concise."]);
  assert.ok(weak.weakTopics.includes("trade-off"));

  const heuristic = heuristicScoreAnswer({
    answer: "short",
    question: "Explain trade-offs",
    round: "hr",
  });
  assert.ok(heuristic.total < good.total);
  const summary = mockSummary(data);
  assert.equal(summary.sessions, 1);
  assert.equal(summary.answers, 1);
  assert.ok(summary.weakTopics.length > 0);
});

test("study plan creates daily blocks and rebalances when the interview date moves", () => {
  const now = new Date("2026-12-16T10:00:00Z");
  const plan = createStudyPlan({
    interviewDate: "2026-12-20T10:00:00Z",
    topics: ["dsa", "backend", "rag"],
    dailyMinutes: 90,
    now,
  });
  assert.equal(plan.blocks.length, 5);
  assert.equal(plan.blocks[0].durationMinutes, 90);
  assert.equal(plan.blocks[0].date, "2026-12-16");
  completeStudyBlock(plan, plan.blocks[0].id);
  let coverage = studyCoverage(plan);
  assert.equal(coverage.blocksDone, 1);
  assert.ok(coverage.percent > 0);
  const moved = rebalanceStudyPlan({
    plan,
    newInterviewDate: "2026-12-24T10:00:00Z",
    now: new Date("2026-12-17T10:00:00Z"),
  });
  assert.equal(moved.blocks[0].done, true);
  assert.ok(moved.blocks.length >= 8);
  assert.equal(moved.interviewDate, "2026-12-24T10:00:00.000Z");
  const blocks = studyCalendarBlocks(moved);
  assert.equal(
    blocks.filter((block) => block.blockId === moved.blocks[0].id).length,
    0,
  );
  assert.ok(blocks.length >= 7);

  const shorter = rebalanceStudyPlan({
    plan,
    newInterviewDate: "2026-12-18T10:00:00Z",
    now: new Date("2026-12-17T10:00:00Z"),
  });
  assert.ok(shorter.blocks.filter((block) => !block.done).length <= 2);
  coverage = studyCoverage(shorter);
  assert.ok(coverage.missing.length >= 1);
});

test("offer parser, comparator math and negotiation draft", () => {
  const offer = parseOfferEmail({
    subject: "Offer from Acme",
    body: "We are pleased to offer the Backend Engineer role. CTC: 24 LPA. Base: 18 LPA. Bonus: 4 LPA. Joining date: January 5, 2027. Deadline: December 20, 2026. Benefits: health insurance, relocation.",
    now: new Date("2026-12-16T09:00:00Z"),
  });
  assert.equal(offer.company, "Acme");
  assert.equal(offer.ctcAnnualInr, 2_400_000);
  assert.equal(offer.baseAnnualInr, 1_800_000);
  assert.equal(offer.bonusAnnualInr, 400_000);
  assert.equal(offer.joiningDate, new Date("January 5, 2027").toISOString());
  assert.equal(offer.deadline, new Date("December 20, 2026").toISOString());
  assert.ok(offer.benefits.includes("health insurance"));
  assert.ok(offer.benefits.includes("relocation"));

  const offers = [
    {
      ...offer,
      id: "o1",
      ctcAnnualInr: 2_400_000,
      growth: 4,
      locationScore: 4,
      risk: 4,
    },
    {
      id: "o2",
      company: "Beta",
      ctcAnnualInr: 3_000_000,
      growth: 3,
      locationScore: 3,
      risk: 2,
    },
    {
      id: "o3",
      company: "Gamma",
      ctcAnnualInr: 1_800_000,
      growth: 5,
      locationScore: 5,
      risk: 5,
    },
  ];
  const cmp = compareOffers(offers, {
    pay: 40,
    growth: 25,
    location: 15,
    risk: 20,
  });
  // o1 raw: pay 1.2, growth 4, loc 4, risk 4 => (48+100+60+80)/100 = 2.88 => 58
  const o1 = cmp.ranked.find((item) => item.offerId === "o1");
  assert.equal(o1.weightedScore, 58);
  const o2 = cmp.ranked.find((item) => item.offerId === "o2");
  // pay 1.5, growth 3, loc 3, risk 2 => (60+75+45+40)/100 = 2.2 => 44
  assert.equal(o2.weightedScore, 44);
  assert.equal(cmp.winner.offerId, "o3"); // strongest weighted balance: 67

  const equalWeights = compareOffers(offers, {
    pay: 100,
    growth: 0,
    location: 0,
    risk: 0,
  });
  assert.equal(equalWeights.winner.offerId, "o2");

  const reminders = offerDeadlineReminders(
    [{ id: "o1", company: "Acme", deadline: "2026-12-18T09:00:00Z" }],
    new Date("2026-12-16T09:00:00Z"),
  );
  assert.equal(reminders.length, 1);
  assert.equal(reminders[0].daysLeft, 2);

  const draft = negotiationDraft({
    offer: offers[0],
    otherOffers: [offers[1]],
    profile,
    projects,
  });
  assert.match(draft.body, /Beta|higher package|30 LPA/);
  assert.equal(draft.autoSend, false);
  assert.deepEqual(draft.issues, []);
});
