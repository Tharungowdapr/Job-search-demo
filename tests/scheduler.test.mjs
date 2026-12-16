import test from "node:test";
import assert from "node:assert/strict";
import { computeDue, latestOccurrence } from "../services/scheduler.mjs";

const settings = {
  scheduleEnabled: true,
  time: "08:00",
  timezone: "UTC",
  frequency: "daily",
};

test("scheduler fires once after the scheduled time, not on other minutes", () => {
  const now = new Date("2026-12-16T08:00:30Z");
  const first = computeDue({ settings, now });
  assert.equal(first.due, true);
  assert.equal(first.reason, "scheduled");
  const second = computeDue({
    settings,
    now: new Date("2026-12-16T08:05:00Z"),
    lastRunAt: "2026-12-16T08:01:00Z",
  });
  assert.equal(second.due, false);
  assert.equal(second.reason, "done");
});

test("late start catches up a missed daily run and reports sleep gap", () => {
  const due = computeDue({
    settings,
    now: new Date("2026-12-16T15:30:00Z"),
    lastRunAt: "2026-12-15T08:00:10Z",
    lastSeenAt: new Date("2026-12-16T06:00:00Z"),
  });
  assert.equal(due.due, true);
  assert.equal(due.reason, "catch-up");
  assert.equal(due.catchUp, true);
  assert.ok(due.sleptMs >= 9 * 3600_000);
});

test("missed previous day still runs once on wake before today's time", () => {
  const due = computeDue({
    settings,
    now: new Date("2026-12-16T06:00:00Z"),
    lastRunAt: "2026-12-14T08:01:00Z",
  });
  assert.equal(due.due, true);
  assert.equal(due.occurrenceKey, "2026-12-15");
});

test("weekday and weekly frequencies skip non-matching days", () => {
  const saturday = new Date("2026-12-19T10:00:00Z");
  const weekday = computeDue({
    settings: { ...settings, frequency: "weekdays" },
    now: saturday,
    lastRunAt: "2026-12-18T08:01:00Z",
  });
  assert.equal(weekday.due, false);
  assert.equal(weekday.occurrenceKey, "2026-12-18");
  const weekly = latestOccurrence({
    settings: { ...settings, frequency: "weekly" },
    now: saturday,
  });
  assert.equal(weekly.occurrenceKey, "2026-12-14");
});

test("disabled schedule never fires and timezone affects local schedule", () => {
  assert.equal(
    computeDue({ settings: { ...settings, scheduleEnabled: false } }).due,
    false,
  );
  const ist = { ...settings, timezone: "Asia/Kolkata" };
  // 08:00 IST is 02:30 UTC.
  assert.equal(
    computeDue({
      settings: ist,
      now: new Date("2026-12-16T02:20:00Z"),
      lastRunAt: "2026-12-15T02:31:00Z",
    }).due,
    false,
  );
  assert.equal(
    computeDue({
      settings: ist,
      now: new Date("2026-12-16T02:35:00Z"),
      lastRunAt: "2026-12-15T02:31:00Z",
    }).due,
    true,
  );
});
