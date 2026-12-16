import test from "node:test";
import assert from "node:assert/strict";
import { createNotifier, withinQuietHours } from "../notify/index.mjs";

test("ntfy channel posts title, message and action buttons to the topic", async () => {
  const calls = [];
  const notifier = createNotifier({
    env: { NTFY_TOPIC: "my-secret-topic", NTFY_SERVER: "https://ntfy.sh" },
    settings: { channels: { toast: false } },
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(init.body) });
      return new Response("{}", { status: 200 });
    },
    now: () => new Date("2026-12-16T10:00:00Z"),
  });
  const results = await notifier.send({
    title: "Digest",
    message: "3 jobs",
    actions: [{ label: "Approve", url: "https://example.test/approve" }],
  });
  assert.deepEqual(results, [{ channel: "ntfy", ok: true }]);
  assert.equal(calls[0].url, "https://ntfy.sh/my-secret-topic");
  assert.equal(calls[0].body.title, "Digest");
  assert.equal(calls[0].body.actions[0].label, "Approve");
  assert.equal(calls[0].body.actions[0].action, "view");
});

test("telegram, slack and quiet hours/rate limits are respected", async () => {
  const urls = [];
  const notifier = createNotifier({
    env: {
      TELEGRAM_BOT_TOKEN: "123:abc",
      TELEGRAM_CHAT_ID: "42",
      SLACK_WEBHOOK_URL: "https://hooks.slack.test/x",
    },
    settings: { channels: { toast: false }, rateLimitPerHour: 1 },
    fetchImpl: async (url) => {
      urls.push(String(url));
      return new Response("{}", { status: 200 });
    },
    now: () => new Date("2026-12-16T10:00:00Z"),
  });
  const result = await notifier.send({ title: "Hi", message: "There" });
  assert.ok(result.every((item) => item.ok));
  assert.ok(urls.some((url) => url.includes("api.telegram.org/bot123:abc")));
  assert.ok(urls.includes("https://hooks.slack.test/x"));
  const limited = await notifier.send({ title: "Again", message: "x" });
  assert.equal(limited[0].skipped, "rate-limit");

  assert.equal(
    withinQuietHours(new Date("2026-12-16T23:00:00Z"), {
      quietStart: "22:00",
      quietEnd: "07:00",
      timezone: "UTC",
    }),
    true,
  );
  assert.equal(
    withinQuietHours(new Date("2026-12-16T12:00:00Z"), {
      quietStart: "22:00",
      quietEnd: "07:00",
      timezone: "UTC",
    }),
    false,
  );
  const quietNotifier = createNotifier({
    env: { NTFY_TOPIC: "t" },
    settings: {
      quietStart: "09:00",
      quietEnd: "18:00",
      timezone: "UTC",
      channels: { toast: false },
    },
    now: () => new Date("2026-12-16T10:00:00Z"),
  });
  const skipped = await quietNotifier.send({ title: "x", message: "y" });
  assert.equal(skipped[0].skipped, "quiet-hours");
});
