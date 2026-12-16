import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  calibrate,
  createEvaluationCache,
  evaluationCacheKey,
  extractYears,
  preScoreGate,
  spendTierRoute,
  triageJob,
} from "../sources/triage.mjs";
import {
  evaluateBatch,
  evaluateJob,
  rulesOnlyEvaluation,
} from "../sources/evaluator.mjs";

const profile = {
  skills: ["Python", "FastAPI", "SQL", "React", "PyTorch"],
  yearsExperience: 0,
  preferences: {
    roleFamilies: ["sde-backend", "ml-engineer", "data-analytics"],
    locations: ["Bengaluru", "Remote India"],
    batchYear: "2027",
  },
};

function goldenJobs() {
  return JSON.parse(
    fs.readFileSync("tests/fixtures/golden-jds.json", "utf8"),
  ).map((item) => ({
    ...item,
    id: item.id,
    url: `https://jobs.test/${item.id}`,
    applyUrl: `https://jobs.test/${item.id}`,
    location: /remote/i.test(item.description)
      ? "Remote - India"
      : "Bengaluru, India",
    remote: /remote/i.test(item.description),
    compensation: (item.description.match(/₹[\d,]+(?:\s*LPA)?/) || [""])[0],
    guard: { verdict: "clean", findings: [] },
  }));
}

test("jd-years extraction and zero-token triage score rules", () => {
  assert.deepEqual(extractYears("0-2 years experience"), {
    min: 0,
    max: 2,
    raw: "0-2 years",
  });
  assert.equal(extractYears("5+ years of experience").min, 5);
  assert.equal(extractYears("Fresher welcome").min, 0);
  assert.equal(extractYears("No experience needed").min, null);
  const good = triageJob(goldenJobs()[0], profile, { indiaBase: 15 });
  assert.ok(good.score >= 60, JSON.stringify(good));
  assert.equal(good.zeroTokens, true);
  const senior = triageJob(goldenJobs()[5], profile, { indiaBase: 15 });
  assert.ok(senior.score < good.score);
  assert.ok(senior.reasons.some((reason) => /needs|senior/.test(reason)));
});

test("pre-score gate + evaluation cache cut LLM calls by >=70% on a 200-job fixture", async () => {
  const base = goldenJobs();
  const jobs = Array.from({ length: 200 }, (_, index) => ({
    ...base[index % base.length],
    id: `job-${index}`,
    url: `https://jobs.test/job-${index}`,
    applyUrl: `https://jobs.test/job-${index}`,
    description: `${base[index % base.length].description} Reference ${index}.`,
  }));
  const gate = preScoreGate({
    jobs,
    profile,
    settings: { indiaBase: 15 },
    topSlice: 20,
  });
  assert.equal(gate.total, 200);
  assert.ok(gate.shortlisted <= 20);
  assert.ok(gate.savedPercent >= 70, `saved ${gate.savedPercent}%`);

  const cache = createEvaluationCache();
  let calls = 0;
  const modelCall = async (request) => {
    calls += 1;
    const batch = JSON.parse(
      request.prompt.match(
        /<<<UNTRUSTED_JOB_POSTING_DATA>>>\n([\s\S]*?)\n<<<END_UNTRUSTED_JOB_POSTING_DATA>>>/,
      )[1],
    );
    return JSON.stringify({
      results: batch.map((job) => ({
        id: job.id,
        fitScore: 4.2,
        score: 82,
        verdict: "apply",
        requirements: [
          {
            requirement: "Python",
            weight: 0.4,
            weightSource: "jd-wording",
            evidence: "Python in JD",
            met: "yes",
          },
        ],
        workAuth: "ok",
        yearsGap: 0,
        redFlags: [],
        resumeFamily: "sde-backend",
      })),
    });
  };
  const first = await evaluateBatch({
    jobs: gate.shortlist,
    profile,
    settings: { indiaBase: 15 },
    tier: "economy",
    modelCall,
    cache,
  });
  assert.equal(first.stats.llmCalls, Math.ceil(gate.shortlisted / 8));
  assert.ok(first.stats.savedPercent >= 70);
  const callsAfterFirst = calls;
  const second = await evaluateBatch({
    jobs: gate.shortlist,
    profile,
    settings: { indiaBase: 15 },
    tier: "economy",
    modelCall,
    cache,
  });
  assert.equal(second.stats.llmCalls, 0);
  assert.equal(second.stats.cached, gate.shortlisted);
  assert.equal(calls, callsAfterFirst);
  assert.equal(first.results[0].verdict, "apply");
  assert.equal(first.results[0].fitScore, 4.2);
  assert.equal(
    evaluationCacheKey({
      job: gate.shortlist[0],
      profileVersion: 2,
      model: "m",
    }).includes(":2:m:"),
    true,
  );
});

test("evaluation handles invalid JSON with one repair retry, rules fallback, estimated-weight cap and link validation", async () => {
  const job = goldenJobs()[0];
  const cache = createEvaluationCache();
  let calls = 0;
  const repairModel = async (request) => {
    calls += 1;
    if (!request.repair) return "not json";
    return JSON.stringify({
      fitScore: 4.5,
      score: 88,
      verdict: "apply",
      requirements: [
        {
          requirement: "Python",
          weight: 0.5,
          weightSource: "jd-wording",
          evidence: "JD says Python",
          met: "yes",
        },
      ],
      workAuth: "ok",
      yearsGap: 0,
      redFlags: [],
      resumeFamily: "sde-backend",
    });
  };
  const stats = { byModel: {} };
  const repaired = await evaluateJob({
    job,
    profile,
    settings: { indiaBase: 15 },
    modelCall: repairModel,
    cache,
    stats,
  });
  assert.equal(calls, 2);
  assert.equal(repaired.repaired, true);
  assert.equal(repaired.verdict, "apply");
  assert.equal(repaired.score, 88);

  // Always invalid -> fallback to rules-only score.
  const fallback = await evaluateJob({
    job,
    profile,
    settings: { indiaBase: 15 },
    modelCall: async () => "still broken",
    cache: createEvaluationCache(),
    stats,
  });
  assert.equal(fallback.source, "rules_fallback");
  assert.equal(fallback.invalidOutput, true);
  assert.ok(fallback.score >= 0);
  assert.ok(stats.byModel["local:llama3.2:3b"].invalid >= 1);
  assert.ok(stats.byModel["local:llama3.2:3b"].fallback >= 1);

  // Estimated weights cannot produce the top band or an apply verdict.
  const estimated = await evaluateJob({
    job,
    profile,
    settings: { indiaBase: 15, applyLine: 4.0 },
    modelCall: async () =>
      JSON.stringify({
        fitScore: 4.8,
        score: 95,
        verdict: "apply",
        requirements: [
          {
            requirement: "Python",
            weight: 0.5,
            weightSource: "estimated",
            evidence: "",
            met: "yes",
          },
        ],
        workAuth: "ok",
        yearsGap: 0,
        redFlags: [],
        resumeFamily: "sde-backend",
      }),
    cache: createEvaluationCache(),
  });
  assert.ok(estimated.fitScore <= 3.9);
  assert.ok(estimated.score <= 79);
  assert.equal(estimated.verdict, "maybe");

  // Hallucinated URL in model output is rejected -> fallback.
  const hallucinated = await evaluateJob({
    job,
    profile,
    settings: { indiaBase: 15 },
    modelCall: async () =>
      JSON.stringify({
        fitScore: 4.2,
        score: 80,
        verdict: "apply",
        requirements: [
          {
            requirement: "See https://evil.test/apply",
            weight: 1,
            weightSource: "jd-wording",
            evidence: "x",
            met: "yes",
          },
        ],
        workAuth: "ok",
        yearsGap: 0,
        redFlags: [],
        resumeFamily: "sde-backend",
      }),
    cache: createEvaluationCache(),
  });
  assert.equal(hallucinated.source, "rules_fallback");
  assert.ok(hallucinated.linkViolations.some((item) => item.type === "url"));

  // Blocked postings never call the model.
  let blockedCalls = 0;
  const blocked = await evaluateJob({
    job: { ...job, guard: { verdict: "blocked", findings: [] } },
    profile,
    modelCall: async () => {
      blockedCalls += 1;
      return "{}";
    },
  });
  assert.equal(blocked.verdict, "skip");
  assert.equal(blockedCalls, 0);
  assert.equal(spendTierRoute("economy").provider, "local");
  assert.equal(spendTierRoute("premium").provider, "cloud");
  assert.equal(
    rulesOnlyEvaluation(job, profile, { indiaBase: 15 }).source,
    "rules_fallback",
  );
});

test("golden JDs match expected verdict bands with a mock model and rules fallback", async () => {
  const jobs = goldenJobs();
  const expected = JSON.parse(
    fs.readFileSync("tests/fixtures/golden-jds.json", "utf8"),
  );
  const mockModel = async (request) => {
    const batch = JSON.parse(
      request.prompt.match(
        /<<<UNTRUSTED_JOB_POSTING_DATA>>>\n([\s\S]*?)\n<<<END_UNTRUSTED_JOB_POSTING_DATA>>>/,
      )?.[1] || "[]",
    );
    return JSON.stringify({
      results: batch.map((job) => {
        const triage = triageJob(
          {
            ...job,
            location: /remote/i.test(job.description)
              ? "Remote - India"
              : "Bengaluru, India",
            remote: /remote/i.test(job.description),
            compensation: (job.description.match(/₹[\d,]+(?:\s*LPA)?/) || [
              "",
            ])[0],
          },
          profile,
          { indiaBase: 15 },
        );
        const fit = triage.score >= 60 ? 4.2 : triage.score >= 20 ? 3.2 : 1.5;
        return {
          id: job.id,
          fitScore: fit,
          score: triage.score,
          verdict:
            triage.score >= 60
              ? "apply"
              : triage.score >= 20
                ? "maybe"
                : "skip",
          requirements: [],
          workAuth: "unknown",
          yearsGap: 0,
          redFlags: [],
          resumeFamily: "sde-backend",
        };
      }),
    });
  };
  const out = await evaluateBatch({
    jobs,
    profile,
    settings: { indiaBase: 15 },
    tier: "economy",
    modelCall: mockModel,
    cache: createEvaluationCache(),
  });
  let matched = 0;
  for (const item of out.results) {
    const want = expected.find((row) => row.id === item.jobId).expected;
    if (item.verdict === want) matched += 1;
  }
  assert.ok(matched >= 16, `golden matched ${matched}/20`);
  // Rules-only fallback also produces valid verdicts for all 20.
  for (const job of jobs) {
    const fallback = rulesOnlyEvaluation(job, profile, { indiaBase: 15 });
    assert.ok(["apply", "maybe", "skip"].includes(fallback.verdict));
  }
});

test("calibration is advisory and requires 30 resolved applications", () => {
  const early = calibrate({ data: { applications: [] } });
  assert.equal(early.ready, false);
  assert.equal(early.advisoryOnly, true);
  const jobs = [];
  const applications = [];
  for (let i = 0; i < 32; i += 1) {
    const high = i < 12;
    jobs.push({ id: `j${i}`, score: high ? 85 : 45 });
    applications.push({
      id: `a${i}`,
      jobId: `j${i}`,
      state: i < 10 ? "replied" : "rejected",
    });
  }
  const report = calibrate({ data: { jobs, applications } });
  assert.equal(report.ready, true);
  assert.equal(report.advisoryOnly, true);
  assert.ok(report.bands.length >= 2);
  assert.match(report.recommendation, /Consider raising the threshold/);
});
