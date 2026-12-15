import test from "node:test";
import assert from "node:assert/strict";
import {
  applyPreferenceEdits,
  preferenceSnapshot,
  withPreferenceProvenance,
} from "../preferences.mjs";

test("new defaults and previously saved values have distinct provenance", () => {
  const defaults = withPreferenceProvenance({ usd: 90_000 }, []);
  const legacy = withPreferenceProvenance({ usd: 90_000 }, ["usd"]);
  assert.equal(defaults.preferenceProvenance.usd.source, "default");
  assert.equal(legacy.preferenceProvenance.usd.source, "legacy");
  assert.equal(preferenceSnapshot(defaults).usd.value, 90_000);
});

test("preference changes record user confirmation and retain the prior value", () => {
  const before = withPreferenceProvenance({ usd: 90_000 }, ["usd"]);
  const after = applyPreferenceEdits(
    before,
    { usd: 95_000 },
    "2026-12-16T00:00:00.000Z",
  );
  assert.equal(after.usd, 95_000);
  assert.equal(after.preferenceProvenance.usd.source, "user");
  assert.equal(after.preferenceHistory.length, 1);
  assert.equal(after.preferenceHistory[0].previousValue, 90_000);
  assert.equal(
    applyPreferenceEdits(after, { usd: 95_000 }).preferenceHistory.length,
    1,
  );
});

test("tracked preferences reject invalid values", () => {
  assert.throws(() => applyPreferenceEdits({}, { usd: -1 }), /non-negative/);
  assert.throws(
    () => applyPreferenceEdits({}, { remoteIndia: "yes" }),
    /boolean/,
  );
  assert.throws(
    () => applyPreferenceEdits({}, { targetLocations: "x".repeat(2001) }),
    /2,000/,
  );
});
