import { withinQuietHours } from "../notify/index.mjs";

export const DEFAULT_CAPS = Object.freeze({
  maxPerDay: 15,
  duplicateWindowDays: 30,
  maxAttempts: 2,
});

export function sameCompanyRole(a, b) {
  return (
    String(a.company || "")
      .trim()
      .toLowerCase() ===
      String(b.company || "")
        .trim()
        .toLowerCase() &&
    String(a.title || "")
      .trim()
      .toLowerCase() ===
      String(b.title || "")
        .trim()
        .toLowerCase()
  );
}

/**
 * Guardrails for hands-off submission. Approval comes from the digest
 * (job.status === "approved"); unknown required fields always route to help.
 */
export function checkApplyPolicy({
  data,
  job,
  application = {},
  fields = [],
  now = new Date(),
  settings = data?.settings || {},
  adapter = null,
  rng: _rng = Math.random,
}) {
  const caps = { ...DEFAULT_CAPS, ...(settings.applyCaps || {}) };
  const block = (reason) => ({
    allowed: false,
    decision: "blocked",
    reasons: [reason],
  });
  if (settings.paused) return block("paused");
  if (settings.autoSubmitApproved !== true)
    return block("auto-submit-disabled");
  if (!job) return block("not-approved");
  if (
    application.finalReview?.confirmedAt == null ||
    application.finalReview?.revision !== application.revision ||
    application.state !== "approved_to_submit"
  )
    return block("application-review-required");
  if (job.demo || job.fixture || job.sample) return block("demo-job-blocked");
  if (job.status !== "approved") return block("not-approved");
  if (job.eligibilityReview?.decision === "fail" || job.excludeFromAutoApply)
    return block("ineligible");
  if (!adapter || !adapter.supported) return block("unsupported-ats");
  if (adapter.mode !== "auto") return block("fill-review-required");
  if (Number(application.attempts || 0) >= caps.maxAttempts)
    return block("max-attempts");
  if (
    withinQuietHours(now, {
      quietStart: settings.quietStart || "",
      quietEnd: settings.quietEnd || "",
      timezone: settings.timezone || "UTC",
    })
  )
    return block("quiet-hours");
  const applied = (data?.applications || []).filter(
    (item) => item.state === "submitted" || item.submittedAt,
  );
  const dayKey = now.toISOString().slice(0, 10);
  const today = applied.filter((item) =>
    String(item.submittedAt || "").startsWith(dayKey),
  );
  if (today.length >= caps.maxPerDay) return block("daily-cap");
  const windowStart = now.getTime() - caps.duplicateWindowDays * 86_400_000;
  const duplicate = applied.some((item) => {
    const priorJob =
      (data?.jobs || []).find((entry) => entry.id === item.jobId) || item;
    return (
      sameCompanyRole(priorJob, job) &&
      new Date(item.submittedAt || 0).getTime() >= windowStart
    );
  });
  if (duplicate) return block("duplicate-company-role");
  const barriers = Array.isArray(application.humanBarriers)
    ? application.humanBarriers
    : [];
  if (
    application.captchaDetected ||
    application.mfaRequired ||
    barriers.some((item) =>
      /captcha|mfa|verification|account/i.test(
        `${item?.type || ""} ${item?.label || ""}`,
      ),
    )
  )
    return {
      allowed: false,
      decision: "needs_help",
      reasons: ["captcha-or-mfa"],
      question:
        "The employer form shows a CAPTCHA or sign-in check. Open the form manually to finish.",
    };
  const unknown = fields.filter(
    (field) =>
      field.required !== false &&
      !field.optional &&
      !field.value &&
      !field.answered &&
      field.type !== "file" &&
      field.type !== "checkbox" &&
      field.type !== "hidden",
  );
  if (unknown.length)
    return {
      allowed: false,
      decision: "needs_help",
      reasons: ["unknown-required-fields"],
      question: `Unknown required field: ${unknown[0].label || unknown[0].name}`,
      fields: unknown.map((field) => field.label || field.name),
    };
  return { allowed: true, decision: "allowed", reasons: [] };
}

export function randomDelayMs(rng = Math.random, min = 2500, max = 9000) {
  const value = Math.min(Math.max(rng(), 0), 0.9999);
  return Math.round(min + value * (max - min));
}
