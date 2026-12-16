import test from "node:test";
import assert from "node:assert/strict";
import {
  parsePay,
  classifyPay,
  refreshFxRates,
  DEFAULT_FX_RATES,
} from "../core/pay.mjs";
import {
  applyQualityGate,
  buildFreshPush,
  detectGhost,
  filterReasons,
  invalidateCacheOnProfileChange,
  pushSchedule,
  qualityScore,
  scoreCacheKey,
  setCachedResult,
  getCachedResult,
  jobHash,
} from "../core/jobs-quality.mjs";
import {
  addWatchlistCompany,
  watchlistAlerts,
  watchlistDue,
} from "../core/watchlist.mjs";

test("pay parser handles LPA, lakhs, crore, monthly, USD and EUR with FX", () => {
  const lpa = parsePay("₹24 LPA total compensation");
  assert.equal(lpa.currency, "INR");
  assert.equal(lpa.annualInr, 2_400_000);

  const lakhs = parsePay("Salary: 18 lakhs per annum");
  assert.equal(lakhs.annualInr, 1_800_000);

  const crore = parsePay("Up to ₹1.2 crore CTC");
  assert.equal(crore.annualInr, 12_000_000);

  const monthly = parsePay("INR 80,000 per month");
  assert.equal(monthly.period, "month");
  assert.equal(monthly.annualInr, 960_000);

  const usd = parsePay("USD 120,000 per year");
  assert.equal(usd.currency, "USD");
  assert.equal(usd.annualInr, 120_000 * DEFAULT_FX_RATES.USD);

  const eur = parsePay("€90,000 annually", { ...DEFAULT_FX_RATES, EUR: 92 });
  assert.equal(eur.annualInr, 90_000 * 92);

  const range = parsePay("₹20–30 LPA");
  assert.equal(range.minAnnualInr, 2_000_000);
  assert.equal(range.maxAnnualInr, 3_000_000);
  assert.equal(parsePay(""), null);
});

test("pay classification flags below floor and unknown separately", () => {
  const below = classifyPay({ compensation: "₹8 LPA" }, { indiaBase: 15 });
  assert.equal(below.status, "below_floor");
  assert.equal(below.belowFloor, true);
  assert.equal(below.payUnknown, false);
  const unknown = classifyPay({ compensation: "" }, { indiaBase: 15 });
  assert.equal(unknown.status, "unknown");
  assert.equal(unknown.payUnknown, true);
  assert.equal(unknown.belowFloor, false);
  const ok = classifyPay({ compensation: "₹25 LPA" }, { indiaBase: 15 });
  assert.equal(ok.status, "ok");
});

test("FX refresh runs weekly and is editable", async () => {
  const now = new Date("2026-12-16T10:00:00Z");
  const fresh = await refreshFxRates({
    lastRefreshedAt: "2026-12-15T10:00:00Z",
    now,
    fetchImpl: async () => {
      throw new Error("should not fetch");
    },
  });
  assert.equal(fresh.refreshed, false);
  const refreshed = await refreshFxRates({
    lastRefreshedAt: "2026-12-01T10:00:00Z",
    now,
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ rates: { USD: 0.012, EUR: 0.011 } }),
    }),
  });
  assert.equal(refreshed.refreshed, true);
  assert.ok(refreshed.rates.USD > 80);
  const failed = await refreshFxRates({
    lastRefreshedAt: null,
    now,
    fetchImpl: async () => {
      throw new Error("offline");
    },
  });
  assert.equal(failed.refreshed, false);
  assert.deepEqual(failed.rates, DEFAULT_FX_RATES);
});

test("fresh-job boost and two pushes per day with fake clock", () => {
  const data = { settings: { freshBoost: 8, timezone: "UTC" } };
  const now = new Date("2026-12-16T08:30:00Z");
  const fresh = {
    id: "j1",
    title: "Junior Backend Engineer",
    company: "A",
    url: "https://x.test/1",
    score: 60,
    postedAt: "2026-12-16T02:00:00Z",
  };
  const old = {
    id: "j2",
    title: "Backend Engineer",
    company: "B",
    url: "https://x.test/2",
    score: 60,
    postedAt: "2026-12-10T02:00:00Z",
  };
  const scored = qualityScore({ job: fresh, baseScore: 60, data, now });
  assert.equal(scored.score, 68);
  assert.equal(scored.fresh, true);
  const oldScored = qualityScore({ job: old, baseScore: 60, data, now });
  assert.equal(oldScored.score, 60);

  const push = buildFreshPush({ jobs: [old, fresh], data, now });
  assert.equal(push.items[0].jobId, "j1");
  assert.equal(push.items[0].fast, true);
  assert.equal(push.freshCount, 1);
  assert.equal(buildFreshPush({ jobs: [], data, now }), null);

  const morning = pushSchedule({ settings: data.settings, now });
  assert.equal(morning.dueSlot, "2026-12-16 08:00");
  assert.equal(morning.nextSlot, "2026-12-16 18:00");
  const beforeMorning = pushSchedule({
    settings: { ...data.settings, pushTimes: ["09:00", "19:00"] },
    now: new Date("2026-12-16T08:30:00Z"),
  });
  assert.equal(beforeMorning.dueSlot, null);
  assert.equal(beforeMorning.nextSlot, "2026-12-16 09:00");
});

test("quality gate enforces threshold and daily cap with held-back reasons", () => {
  const now = new Date("2026-12-16T10:00:00Z");
  const data = {
    settings: {
      scoreThreshold: 60,
      dailyApplyCap: 2,
      indiaBase: 10,
      timezone: "UTC",
      blacklistCompanies: [],
    },
    structuredProfile: {
      preferences: { blacklistCompanies: ["Evil Corp"], batchYear: "2026" },
    },
    applications: [],
  };
  const makeJob = (id, score, extra = {}) => ({
    id,
    title: "Junior Backend Engineer",
    company: `Co ${id}`,
    url: `https://jobs.test/${id}`,
    description:
      "Entry-level Python backend role in India. Compensation 25 LPA.",
    compensation: "₹25 LPA",
    postedAt: "2026-12-16T01:00:00Z",
    firstSeenAt: "2026-12-16T02:00:00Z",
    score,
    eligibilityReview: { gates: {} },
    ...extra,
  });
  const jobs = [
    makeJob("j1", 80),
    makeJob("j2", 75),
    makeJob("j3", 70),
    makeJob("low", 40),
  ];
  const gate = applyQualityGate({ candidates: jobs, data, now });
  assert.deepEqual(
    gate.accepted.map((job) => job.id),
    ["j1", "j2"],
  );
  assert.equal(gate.heldCount, 2);
  const capHeld = gate.heldBack.find((job) => job.id === "j3");
  assert.equal(capHeld.reasons[0].code, "daily_cap");
  const lowHeld = gate.heldBack.find((job) => job.id === "low");
  assert.equal(lowHeld.reasons[0].code, "low_score");

  // Cap resets on the next local day.
  const nextDay = applyQualityGate({
    candidates: jobs.slice(0, 1),
    data: {
      ...data,
      applications: [
        { id: "a", state: "submitted", submittedAt: "2026-12-16T05:00:00Z" },
      ],
    },
    now: new Date("2026-12-17T01:00:00Z"),
  });
  assert.equal(nextDay.appliedToday, 0);
  assert.equal(nextDay.remainingToday, 2);
});

test("duplicate-company guard blocks 30 days unless owner overrides", () => {
  const now = new Date("2026-12-16T10:00:00Z");
  const data = {
    settings: { indiaBase: 10, scoreThreshold: 50 },
    jobs: [{ id: "old", company: "Acme", title: "Backend Engineer" }],
    applications: [
      {
        id: "app-1",
        jobId: "old",
        company: "Acme",
        jobTitle: "Backend Engineer",
        state: "submitted",
        submittedAt: "2026-12-01T05:00:00Z",
      },
    ],
  };
  const job = {
    id: "new",
    title: "Backend Engineer II",
    company: "Acme",
    url: "https://jobs.test/acme-2",
    description: "Entry-level backend role in India.",
    compensation: "₹25 LPA",
    postedAt: "2026-12-16T01:00:00Z",
    score: 75,
    eligibilityReview: { gates: {} },
  };
  const blocked = filterReasons({ job, data, now, score: 75, threshold: 50 });
  const dup = blocked.find((reason) => reason.code === "duplicate_company");
  assert.ok(dup);
  assert.match(dup.detail, /Acme/);
  const overridden = filterReasons({
    job: { ...job, duplicateOverride: true },
    data,
    now,
    score: 75,
    threshold: 50,
  });
  assert.equal(
    overridden.some((reason) => reason.code === "duplicate_company"),
    false,
  );
  // After 30 days the company is allowed again.
  const later = filterReasons({
    job,
    data,
    now: new Date("2027-01-05T10:00:00Z"),
    score: 75,
    threshold: 50,
  });
  assert.equal(
    later.some((reason) => reason.code === "duplicate_company"),
    false,
  );
});

test("filter reasons cover visa, experience, pay, location, batch year, blacklist, stale", () => {
  const now = new Date("2026-12-16T10:00:00Z");
  const data = {
    settings: { indiaBase: 15, scoreThreshold: 60 },
    structuredProfile: {
      preferences: { blacklistCompanies: ["Evil Corp"], batchYear: "2027" },
    },
  };
  const job = {
    id: "j",
    title: "Senior Backend Engineer",
    company: "Evil Corp",
    url: "https://jobs.test/j",
    description: "Senior role for 2025 batch. Overseas only.",
    compensation: "",
    postedAt: "2026-10-01T00:00:00Z",
    score: 30,
    eligibilityReview: {
      gates: {
        visaSponsorship: { status: "fail", reason: "No visa sponsorship" },
        seniority: { status: "fail", reason: "Requires 8+ years" },
        location: { status: "fail", reason: "Location not eligible" },
      },
    },
  };
  const reasons = filterReasons({ job, data, now, score: 30, threshold: 60 });
  const codes = new Set(reasons.map((reason) => reason.code));
  for (const code of [
    "blacklist",
    "visa",
    "experience",
    "location",
    "pay_unknown",
    "batch_year",
    "stale",
    "low_score",
  ])
    assert.ok(codes.has(code), `expected reason ${code}`);
  const below = filterReasons({
    job: {
      ...job,
      company: "Ok",
      compensation: "₹5 LPA",
      description: "Entry-level role.",
    },
    data: { ...data, structuredProfile: { preferences: {} } },
    now,
    score: 80,
    threshold: 60,
  });
  assert.ok(below.some((reason) => reason.code === "pay_floor"));
  assert.ok(below.every((reason) => typeof reason.detail === "string"));
});

test("ghost-job flags and penalties are applied", () => {
  const now = new Date("2026-12-16T10:00:00Z");
  const ghost = detectGhost({
    job: {
      id: "g",
      title: "Backend Engineer",
      company: "GhostCo",
      source: "ashby",
      board: "ghostco",
      url: "",
      description: "Same text",
      repostCount: 2,
      postedAt: "2026-09-01T00:00:00Z",
    },
    data: { deadBoards: ["ashby:ghostco"] },
    now,
  });
  const codes = new Set(ghost.flags.map((flag) => flag.code));
  assert.ok(codes.has("open_over_60d"));
  assert.ok(codes.has("reposted_same_text"));
  assert.ok(codes.has("no_apply_link"));
  assert.ok(codes.has("dead_board"));
  assert.equal(ghost.ghost, true);
  assert.ok(ghost.penalty > 0);
  const quality = qualityScore({
    job: { id: "g2", title: "Backend Engineer", company: "GhostCo", url: "" },
    baseScore: 80,
    data: {},
    now,
  });
  assert.ok(quality.score < 80);
});

test("watchlist polls every 6h and alerts only on matching role families", () => {
  const data = {
    watchlist: [],
    watchedRoleFamilies: ["sde-backend"],
    structuredProfile: { preferences: { roleFamilies: ["sde-backend"] } },
  };
  const entry = addWatchlistCompany(data, {
    name: "Acme",
    provider: "ashby",
    board: "acme",
  });
  assert.equal(data.watchlist.length, 1);
  const now = new Date("2026-12-16T10:00:00Z");
  assert.equal(watchlistDue({ data, now }), true);
  data.watchlistLastPolledAt = "2026-12-16T07:00:00Z";
  assert.equal(watchlistDue({ data, now }), false);
  data.watchlistLastPolledAt = "2026-12-16T03:00:00Z";
  assert.equal(watchlistDue({ data, now }), true);
  const alerts = watchlistAlerts({
    data,
    now,
    newlyAddedJobs: [
      {
        id: "j1",
        title: "Backend Engineer",
        company: "Acme",
        url: "https://acme.test/1",
        score: 70,
        postedAt: "2026-12-16T08:00:00Z",
      },
      {
        id: "j2",
        title: "Product Designer",
        company: "Acme",
        url: "https://acme.test/2",
        score: 70,
      },
      {
        id: "j3",
        title: "Backend Engineer",
        company: "Other",
        url: "https://other.test/3",
        score: 70,
      },
    ],
  });
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].jobId, "j1");
  assert.equal(alerts[0].watchedCompany, entry.name);
  assert.match(alerts[0].message, /Acme posted Backend Engineer/);
});

test("result cache key uses job hash, profile revision and model and invalidates on profile change", () => {
  const job = {
    company: "Acme",
    title: "Backend Engineer",
    description: "Entry-level role",
  };
  const key = scoreCacheKey({ job, profileRevision: 3, model: "llama3.2:3b" });
  assert.match(key, new RegExp(`^${jobHash(job)}:3:llama3.2:3b$`));
  assert.notEqual(
    key,
    scoreCacheKey({ job, profileRevision: 4, model: "llama3.2:3b" }),
  );
  const data = { cacheProfileRevision: 3 };
  setCachedResult(data, key, { score: 72 });
  assert.equal(getCachedResult(data, key).score, 72);
  assert.equal(invalidateCacheOnProfileChange(data, 3), false);
  assert.equal(invalidateCacheOnProfileChange(data, 4), true);
  assert.equal(getCachedResult(data, key), null);
});
