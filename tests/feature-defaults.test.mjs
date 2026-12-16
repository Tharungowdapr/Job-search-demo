import test from "node:test";
import assert from "node:assert/strict";
import {
  IMPROVEMENT_DEFAULTS,
  featureEnabled,
  improvementSettings,
  setImprovementToggle,
} from "../core/feature-defaults.mjs";

test("every improvement feature has an on/off setting and honest status label", () => {
  const list = improvementSettings({});
  assert.equal(
    Object.keys(list).length,
    Object.keys(IMPROVEMENT_DEFAULTS).length,
  );
  for (const item of Object.values(list)) {
    assert.equal(item.enabled, true);
    assert.equal(item.status, "on");
    assert.equal(typeof item.label, "string");
    assert.equal(typeof item.note, "string");
  }
  const data = { settings: {} };
  const off = setImprovementToggle(data, "watchlist", false);
  assert.equal(off.enabled, false);
  assert.equal(off.status, "off");
  assert.equal(data.settings.watchlistEnabled, false);
  assert.equal(featureEnabled(data.settings, "watchlist"), false);
  assert.equal(featureEnabled(data.settings, "weeklyReport"), true);
  assert.throws(
    () => setImprovementToggle(data, "unknown", true),
    /Unknown feature/,
  );
});
