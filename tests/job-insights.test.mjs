import test from "node:test";
import assert from "node:assert/strict";
import {
  locationChips,
  payInsight,
  fresherFit,
  employmentTypeOf,
  applyMethodOf,
  postedAge,
  rankJobs,
  whyRank,
  jobInsights,
} from "../core/job-insights.mjs";

test("location chips: remote worldwide, country-limited, hybrid, on-site, unclear", () => {
  assert.equal(locationChips({ location: "Remote - Worldwide" }).chips[0], "Remote (worldwide)");
  const us = locationChips({ location: "Remote - US only" });
  assert.equal(us.chips[0], "Remote (US)");
  assert.equal(locationChips({ location: "Bengaluru, India (Hybrid)" }).key, "hybrid");
  assert.equal(locationChips({ location: "Pune, India" }).key, "onsite");
  assert.equal(locationChips({ location: "" }).chips[0], "Location unclear");
});

test("pay parsing: LPA, lakh, monthly stipend, USD, missing", () => {
  const lpa = payInsight({ salaryText: "₹12 LPA" });
  assert.equal(lpa.listed, true);
  assert.equal(lpa.annualInr, 1200000);
  const lakh = payInsight({ salaryText: "15 lakh per annum" });
  assert.equal(lakh.annualInr, 1500000);
  const stipend = payInsight(
    { salaryText: "₹25,000 per month", title: "ML Intern" },
  );
  assert.equal(stipend.stipend, true);
  assert.equal(stipend.period, "month");
  const usd = payInsight({ salaryText: "$120,000 per year" });
  assert.equal(usd.currency, "USD");
  assert.equal(usd.annualInr, 120000 * 83);
  const none = payInsight({});
  assert.equal(none.listed, false);
  assert.equal(none.label, "Pay not listed");
});

test("pay target flag uses the matching region rule", () => {
  const prefs = {
    regions: [
      { enabled: true, countries: ["IN"], minPay: { amount: 10, currency: "INR", period: "year" } },
    ],
  };
  // minPay amount is in the same unit as annual; use a low floor (10 INR) to test "meets".
  const meets = payInsight({ location: "Bengaluru, India", salaryText: "₹12 LPA" }, prefs);
  assert.equal(meets.target, "meets");
  const below = payInsight(
    { location: "Bengaluru, India", salaryText: "₹3 LPA" },
    { regions: [{ enabled: true, countries: ["IN"], minPay: { amount: 800000, currency: "INR", period: "year" } }] },
  );
  assert.equal(below.target, "below");
});

test("fresher fit: explicit hints, years required, not stated, batch mismatch", () => {
  assert.equal(
    fresherFit({ title: "Software Engineer", description: "Open to freshers and new grads. 0-2 years." }).badge,
    "Fresher-friendly",
  );
  assert.equal(
    fresherFit({ title: "Backend Engineer", description: "Requires 3+ years of experience with Node." }).badge,
    "Needs 3+ years",
  );
  assert.equal(
    fresherFit({ title: "Platform Engineer", description: "Build reliable systems." }).badge,
    "Not stated",
  );
  const batch = fresherFit(
    { title: "Graduate Engineer", description: "2027 batch only. Graduating in 2027." },
    { batchYear: "2026" },
  );
  assert.equal(batch.batchMismatch, true);
});

test("employment type, apply method, posted age", () => {
  assert.equal(employmentTypeOf({ title: "ML Intern" }), "Internship");
  assert.equal(employmentTypeOf({ title: "Data Engineer", employmentType: "Full-time" }), "Full-time");
  assert.equal(applyMethodOf({ ats: "greenhouse" }, { autoSubmitApproved: true }).key, "auto");
  assert.equal(applyMethodOf({ ats: "greenhouse" }).key, "manual");
  assert.equal(applyMethodOf({ ats: "workable" }).key, "assisted");
  assert.equal(applyMethodOf({ ats: "linkedin" }).key, "manual");
  const now = new Date("2026-12-18T12:00:00Z");
  assert.equal(postedAge({ postedAt: "2026-12-17T12:00:00Z" }, now).label, "1 day ago");
  assert.equal(postedAge({}, now).label, "Date unknown");
});

test("ranking: score desc, ties broken by freshness, stable rank numbers", () => {
  const jobs = [
    { id: "a", score: 70, postedAt: "2026-12-01T00:00:00Z" },
    { id: "b", score: 85, postedAt: "2026-12-02T00:00:00Z" },
    { id: "c", score: 70, postedAt: "2026-12-10T00:00:00Z" },
    { id: "d", score: null, postedAt: "2026-12-03T00:00:00Z" },
  ];
  const ranked = rankJobs(jobs);
  assert.deepEqual(ranked.map((j) => j.id), ["b", "c", "a", "d"]);
  assert.deepEqual(ranked.map((j) => j.rank), [1, 2, 3, 4]);
});

test("whyRank returns seven scored components that sum to the total", () => {
  const profile = {
    preferences: {
      roleFamilies: ["ml-engineer"],
      regions: [{ enabled: true, countries: ["IN"], minPay: { amount: 500000, currency: "INR", period: "year" } }],
    },
    skills: [{ name: "python" }, { name: "pytorch" }],
  };
  const job = {
    title: "Machine Learning Engineer",
    description: "Build models with python and pytorch. 0-2 years. Remote - Worldwide.",
    location: "Remote - Worldwide",
    salaryText: "₹20 LPA",
    postedAt: new Date().toISOString(),
  };
  const why = whyRank(job, profile);
  assert.equal(why.components.length, 7);
  assert.equal(
    why.components.reduce((sum, c) => sum + c.points, 0),
    why.total,
  );
  assert.ok(why.total > 0);
  assert.ok(why.skills.includes("python"));
  const semantic = why.components.find((c) => c.key === "semantic");
  assert.ok(semantic, "semantic component present");
  assert.ok(semantic.points > 0, "semantic match adds points");
});

test("jobInsights returns all card fields", () => {
  const insight = jobInsights(
    { title: "ML Engineer", location: "Remote - Worldwide", salaryText: "$100,000 / year" },
    { preferences: { roleFamilies: ["ml-engineer"] } },
  );
  for (const key of ["location", "pay", "fresher", "employment", "posted", "method", "why"])
    assert.ok(insight[key], key);
});

test("jobInsights uses profile skills and settings passed by the UI", () => {
  const insight = jobInsights(
    {
      title: "ML Engineer",
      description: "Python and PyTorch required.",
      ats: "greenhouse",
    },
    {
      preferences: { roleFamilies: ["ml-engineer"] },
      skills: [{ name: "Python" }, { name: "PyTorch" }],
      settings: { autoSubmitApproved: false },
    },
  );
  const skills = insight.why.components.find((c) => c.key === "skills");
  assert.ok(skills.points > 0, "skills overlap is not zero");
  assert.equal(insight.method.key, "manual");
});
