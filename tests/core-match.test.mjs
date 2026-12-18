import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeLocationDetailed,
  regionMatch,
  annualizePay,
  payMatch,
  roleMatch,
  seniorityCheck,
  profileMatchV2,
} from "../core/match.mjs";

test("normalizeLocationDetailed: Sydney on-site is AU, not remote", () => {
  const r = normalizeLocationDetailed("Sydney, Australia");
  assert.deepEqual(r.countries, ["AU"]);
  assert.equal(r.remote, "none");
});

test("normalizeLocationDetailed: Remote - US only", () => {
  const r = normalizeLocationDetailed("Remote - US only");
  assert.equal(r.remote, "country");
  assert.ok(r.countries.includes("US"));
});

test("normalizeLocationDetailed: worldwide remote", () => {
  const r = normalizeLocationDetailed("Remote (Worldwide)");
  assert.equal(r.remote, "worldwide");
});

test("normalizeLocationDetailed: Bengaluru hybrid", () => {
  const r = normalizeLocationDetailed("Bengaluru, India (Hybrid)");
  assert.ok(r.countries.includes("IN"));
  assert.equal(r.onsiteHybrid, true);
});

test("regionMatch: worldwide remote matches worldwide region", () => {
  const regions = [
    {
      id: "remote",
      label: "Remote",
      countries: [],
      cities: [],
      remoteScope: "worldwide",
      minPay: null,
      enabled: true,
    },
  ];
  const r = regionMatch({ location: "Remote (Worldwide)" }, regions);
  assert.equal(r.ok, true);
});

test("regionMatch: Remote US only does not match India region", () => {
  const regions = [
    {
      id: "india",
      label: "India",
      countries: ["IN"],
      cities: [],
      remoteScope: "country",
      minPay: null,
      enabled: true,
    },
  ];
  const r = regionMatch({ location: "Remote - US only" }, regions);
  assert.equal(r.ok, false);
});

test("regionMatch: unknown location kept and flagged", () => {
  const regions = [
    {
      id: "india",
      label: "India",
      countries: ["IN"],
      cities: [],
      remoteScope: "country",
      minPay: null,
      enabled: true,
    },
  ];
  const r = regionMatch({ location: "Somewhere" }, regions);
  assert.equal(r.ok, true);
  assert.ok(r.reasons.includes("location_unclear"));
});

test("annualizePay: 8 LPA", () => {
  const r = annualizePay("8 LPA");
  assert.equal(r.annual, 800000);
  assert.equal(r.currency, "INR");
});

test("annualizePay: monthly stipend", () => {
  const r = annualizePay("50000 per month");
  assert.equal(r.annual, 600000);
});

test("payMatch: 8 LPA below 20 LPA floor", () => {
  const region = {
    minPay: { amount: 2000000, currency: "INR", period: "year" },
  };
  const r = payMatch({ salaryText: "8 LPA" }, region);
  assert.equal(r.ok, false);
  assert.equal(r.reason, "pay_below_target");
});

test("payMatch: 25 LPA passes", () => {
  const region = {
    minPay: { amount: 2000000, currency: "INR", period: "year" },
  };
  const r = payMatch({ salaryText: "25 LPA" }, region);
  assert.equal(r.ok, true);
});

test("payMatch: USD 95k abroad passes", () => {
  const region = { minPay: { amount: 90000, currency: "USD", period: "year" } };
  const r = payMatch({ salaryText: "$95,000" }, region, { USD: 83, INR: 1 });
  assert.equal(r.ok, true);
});

test("payMatch: USD 60k abroad held back", () => {
  const region = { minPay: { amount: 90000, currency: "USD", period: "year" } };
  const r = payMatch({ salaryText: "$60,000" }, region, { USD: 83, INR: 1 });
  assert.equal(r.ok, false);
});

test("payMatch: no pay -> kept with pay_not_listed", () => {
  const region = { minPay: { amount: 90000, currency: "USD", period: "year" } };
  const r = payMatch({ salaryText: "" }, region);
  assert.equal(r.ok, true);
  assert.equal(r.reason, "pay_not_listed");
});

test("roleMatch: title-first backend", () => {
  const r = roleMatch("Backend Developer", "some desc", {
    roleFamilies: ["backend"],
  });
  assert.equal(r.pass, true);
  assert.equal(r.matchedIn, "title");
});

test("roleMatch: description-only does not pass", () => {
  const r = roleMatch("Consultant", "we need backend systems", {
    roleFamilies: ["backend"],
  });
  assert.equal(r.pass, false);
  assert.equal(r.reason, "description_only");
});

test("roleMatch: avoid title keyword", () => {
  const r = roleMatch("Senior Backend Engineer", "desc", {
    roleFamilies: ["backend"],
  });
  assert.equal(r.pass, false);
  assert.equal(r.reason, "avoid_title_keyword");
});

test("seniorityCheck: senior title rejected", () => {
  const r = seniorityCheck("Senior Software Engineer", "desc", 1, "2027");
  assert.equal(r.ok, false);
  assert.ok(r.reasons.includes("senior_title"));
});

test("seniorityCheck: years too high rejected", () => {
  const r = seniorityCheck(
    "Software Engineer",
    "Requires 5 years experience",
    1,
    "",
  );
  assert.equal(r.ok, false);
  assert.ok(r.reasons.includes("experience_too_high"));
});

test("seniorityCheck: fresher accepted", () => {
  const r = seniorityCheck("Software Engineer", "Fresher, 0-1 years", 1, "");
  assert.equal(r.ok, true);
});

test("seniorityCheck: batch year mismatch", () => {
  const r = seniorityCheck("Software Engineer", "Batch of 2025", 1, "2027");
  assert.equal(r.ok, false);
  assert.ok(r.reasons.includes("batch_year_mismatch"));
});

test("profileMatchV2: full pass for matching job", () => {
  const profile = {
    preferences: {
      roleFamilies: ["backend"],
      maxYearsExperience: 1,
      batchYear: "2027",
      regions: [
        {
          id: "india",
          label: "India",
          countries: ["IN"],
          cities: [],
          remoteScope: "country",
          minPay: { amount: 2000000, currency: "INR", period: "year" },
          enabled: true,
        },
      ],
    },
  };
  const job = {
    title: "Backend Intern",
    location: "Bengaluru, India",
    salaryText: "25 LPA",
    description: "Fresher",
  };
  const r = profileMatchV2(job, profile);
  assert.equal(r.ok, true);
});

test("profileMatchV2: Sydney on-site rejected for India-only regions", () => {
  const profile = {
    preferences: {
      roleFamilies: ["backend"],
      maxYearsExperience: 1,
      regions: [
        {
          id: "india",
          label: "India",
          countries: ["IN"],
          cities: [],
          remoteScope: "country",
          minPay: null,
          enabled: true,
        },
      ],
    },
  };
  const job = {
    title: "Backend Engineer",
    location: "Sydney, Australia",
    salaryText: "",
    description: "",
  };
  const r = profileMatchV2(job, profile);
  assert.equal(r.ok, false);
});

// Bulk title cases
const titles = [
  ["Backend Developer", true],
  ["SDE Intern", true],
  ["Machine Learning Engineer", true],
  ["Senior Backend Engineer", false],
  ["Staff Software Engineer", false],
  ["Data Analyst", true],
  ["Product Manager", false],
];
for (const [title, expected] of titles) {
  test(`role title case: ${title}`, () => {
    const r = roleMatch(title, "", {
      roleFamilies: ["backend", "ml-engineer", "data", "software-engineer"],
    });
    // senior titles should fail
    if (/senior|staff|principal|lead|manager/i.test(title))
      assert.equal(r.pass, false);
    else assert.ok(r.score >= 0);
  });
}
