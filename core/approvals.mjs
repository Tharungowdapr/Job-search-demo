import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";

export const APPROVAL_TTL_MS = 72 * 3600_000;

function b64url(value) {
  return Buffer.from(value).toString("base64url");
}

export function signToken(payload, secret) {
  const data = b64url(JSON.stringify(payload));
  const sig = createHmac("sha256", secret).update(data).digest("base64url");
  return `${data}.${sig}`;
}

export function createApprovalToken({
  secret,
  jobIds = [],
  digestId = null,
  action = "approve",
  now = Date.now(),
  ttlMs = APPROVAL_TTL_MS,
  id = randomUUID(),
}) {
  if (!secret) throw new Error("Approval link secret is not configured.");
  if (!Array.isArray(jobIds) || !jobIds.length)
    throw new Error("At least one job is required for an approval token.");
  const payload = {
    jti: id,
    jobIds: jobIds.map(String).slice(0, 50),
    digestId,
    action,
    iat: now,
    exp: now + ttlMs,
  };
  return { token: signToken(payload, secret), payload };
}

export function verifyApprovalToken(token, { secret, now = Date.now() } = {}) {
  if (!secret)
    return { ok: false, error: "Approval secret is not configured." };
  const [data, sig] = String(token || "").split(".");
  if (!data || !sig) return { ok: false, error: "Malformed approval token." };
  const expected = createHmac("sha256", secret)
    .update(data)
    .digest("base64url");
  const left = Buffer.from(sig);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right))
    return { ok: false, error: "Invalid approval token signature." };
  let payload;
  try {
    payload = JSON.parse(Buffer.from(data, "base64url").toString("utf8"));
  } catch {
    return { ok: false, error: "Malformed approval token payload." };
  }
  if (typeof payload.exp !== "number" || payload.exp < now)
    return { ok: false, error: "Approval link expired." };
  if (!["approve", "skip"].includes(payload.action))
    return { ok: false, error: "Unsupported approval action." };
  return { ok: true, payload };
}

export function approvalLinks({
  secret,
  jobIds,
  digestId,
  publicUrl = "http://127.0.0.1:8765",
  now = Date.now(),
}) {
  const base = String(publicUrl).replace(/\/+$/, "");
  const approve = createApprovalToken({
    secret,
    jobIds,
    digestId,
    action: "approve",
    now,
  });
  const skip = createApprovalToken({
    secret,
    jobIds,
    digestId,
    action: "skip",
    now,
  });
  return {
    approveUrl: `${base}/api/approvals/confirm?token=${encodeURIComponent(approve.token)}`,
    skipUrl: `${base}/api/approvals/confirm?token=${encodeURIComponent(skip.token)}`,
    openUrl: `${base}/#digest`,
    approveToken: approve.token,
    skipToken: skip.token,
  };
}

/**
 * Apply approve/skip decisions. A token id (jti) can be used only once.
 */
export function applyDecisions(
  data,
  {
    jobIds = [],
    decision,
    actor = "owner",
    source = "ui",
    tokenId = null,
    now = new Date(),
  },
) {
  if (!["approve", "skip"].includes(decision))
    throw new Error("Decision must be approve or skip.");
  if (!Array.isArray(data.usedApprovalTokens)) data.usedApprovalTokens = [];
  if (tokenId) {
    if (data.usedApprovalTokens.includes(tokenId))
      return { ok: false, error: "This approval link was already used." };
    data.usedApprovalTokens.push(tokenId);
    if (data.usedApprovalTokens.length > 500)
      data.usedApprovalTokens = data.usedApprovalTokens.slice(-500);
  }
  const ids = new Set(jobIds.map(String));
  const updated = [];
  data.jobs = (data.jobs || []).map((job) => {
    if (!ids.has(job.id)) return job;
    if (["applied", "submitted", "tracking", "interview"].includes(job.status))
      return job;
    if (decision === "approve" && job.eligibilityReview?.decision === "fail")
      return job;
    updated.push(job.id);
    return {
      ...job,
      status: decision === "approve" ? "approved" : "skipped",
      decidedAt: now.toISOString(),
      decisionSource: source,
    };
  });
  if (!Array.isArray(data.approvals)) data.approvals = [];
  for (const jobId of updated) {
    data.approvals.push({
      id: randomUUID(),
      jobId,
      decision: decision === "approve" ? "approved" : "skipped",
      actor,
      source,
      tokenId: tokenId || null,
      createdAt: now.toISOString(),
    });
  }
  data.approvals = data.approvals.slice(-1000);
  if (!Array.isArray(data.auditLog)) data.auditLog = [];
  data.auditLog.push({
    id: randomUUID(),
    actor,
    action: `jobs_${decision}_bulk`,
    entityType: "job",
    entityId: null,
    details: { jobIds: updated, source, tokenId: tokenId || null, token: true },
    at: now.toISOString(),
  });
  if (data.auditLog.length > 1000) data.auditLog = data.auditLog.slice(-1000);
  return { ok: true, updated, decision };
}
