import test from "node:test";
import assert from "node:assert/strict";
import {
  APPROVAL_TTL_MS,
  applyDecisions,
  approvalLinks,
  createApprovalToken,
  verifyApprovalToken,
} from "../core/approvals.mjs";

const secret = "test-approval-secret";

function workspace() {
  return {
    jobs: [
      { id: "j1", title: "A", status: "digested" },
      { id: "j2", title: "B", status: "digested" },
      { id: "j3", title: "C", status: "new" },
    ],
  };
}

test("signed approval token expires after 72h and rejects tampering", () => {
  const now = 1_800_000_000_000;
  const { token } = createApprovalToken({
    secret,
    jobIds: ["j1", "j2"],
    digestId: "d1",
    action: "approve",
    now,
  });
  assert.equal(APPROVAL_TTL_MS, 72 * 3600_000);
  const ok = verifyApprovalToken(token, { secret, now: now + 1000 });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.payload.jobIds, ["j1", "j2"]);
  const expired = verifyApprovalToken(token, {
    secret,
    now: now + APPROVAL_TTL_MS + 1,
  });
  assert.equal(expired.ok, false);
  assert.match(expired.error, /expired/i);
  const badSecret = verifyApprovalToken(token, { secret: "other", now });
  assert.equal(badSecret.ok, false);
  const tampered = `${token.slice(0, -2)}xx`;
  assert.equal(verifyApprovalToken(tampered, { secret, now }).ok, false);
});

test("approval decisions update jobs, audit, and tokens are single-use", () => {
  const data = workspace();
  const now = new Date("2026-12-16T10:00:00Z");
  const result = applyDecisions(data, {
    jobIds: ["j1", "j2"],
    decision: "approve",
    tokenId: "token-1",
    source: "signed-link",
    now,
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.updated, ["j1", "j2"]);
  assert.equal(data.jobs[0].status, "approved");
  assert.equal(data.jobs[1].status, "approved");
  assert.equal(data.jobs[2].status, "new");
  assert.ok(
    data.auditLog.some((entry) => entry.action === "jobs_approve_bulk"),
  );

  const replay = applyDecisions(data, {
    jobIds: ["j1"],
    decision: "approve",
    tokenId: "token-1",
  });
  assert.equal(replay.ok, false);
  assert.match(replay.error, /already used/i);

  const skip = applyDecisions(data, {
    jobIds: ["j3"],
    decision: "skip",
    source: "ui",
  });
  assert.equal(skip.ok, true);
  assert.equal(data.jobs[2].status, "skipped");
  assert.throws(
    () => applyDecisions(data, { jobIds: ["j1"], decision: "delete" }),
    /Decision must be/,
  );
});

test("approvalLinks builds approve, skip and open URLs", () => {
  const links = approvalLinks({
    secret,
    jobIds: ["j1"],
    digestId: "d1",
    publicUrl: "https://northstar.example/",
    now: 1_800_000_000_000,
  });
  assert.match(
    links.approveUrl,
    /^https:\/\/northstar\.example\/api\/approvals\/confirm\?token=/,
  );
  assert.match(links.skipUrl, /api\/approvals\/confirm\?token=/);
  assert.equal(links.openUrl, "https://northstar.example/#digest");
  const approve = verifyApprovalToken(links.approveToken, {
    secret,
    now: 1_800_000_000_000,
  });
  assert.equal(approve.payload.action, "approve");
  const skip = verifyApprovalToken(links.skipToken, {
    secret,
    now: 1_800_000_000_000,
  });
  assert.equal(skip.payload.action, "skip");
});
