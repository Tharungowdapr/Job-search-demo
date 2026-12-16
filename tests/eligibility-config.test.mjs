import test from "node:test";
import assert from "node:assert/strict";
import { buildEligibilityConfig } from "../eligibility-config.mjs";

test("eligibility thresholds preserve explicit zero values and map INR units", () => {
  const config = buildEligibilityConfig({
    indiaTotal: 0,
    indiaBase: 16,
    indiaBaseTarget: 19,
    usd: 0,
    eur: 85_000,
    targetLocations: "India, Germany; Remote US",
    remoteIndia: false,
    relocation: true,
  });
  assert.equal(config.minimumIndiaTotalCompensationINR, 0);
  assert.equal(config.minimumIndiaBaseCompensationINR, 1_600_000);
  assert.equal(config.preferredIndiaBaseCompensationINR, 1_900_000);
  assert.equal(config.minimumOverseasAnnualUSD, 0);
  assert.equal(config.minimumOverseasAnnualEUR, 85_000);
  assert.deepEqual(config.preferredLocations, [
    "India",
    "Germany",
    "Remote US",
  ]);
  assert.equal(config.remoteFromIndiaAllowed, false);
});

test("eligibility flags are settings-driven with safe defaults", () => {
  const defaults = buildEligibilityConfig({});
  assert.equal(defaults.entryLevelOnly, true);
  assert.equal(defaults.indiaAuthorized, true);
  const changed = buildEligibilityConfig({
    entryLevelOnly: false,
    indiaAuthorized: false,
  });
  assert.equal(changed.entryLevelOnly, false);
  assert.equal(changed.indiaAuthorized, false);
});
